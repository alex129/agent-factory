import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import {
	assertTokensResolved,
	environmentSectionOrder,
	environmentsByTasksRank,
	HARNESS_ENVIRONMENT_ID,
	HARNESS_ENVIRONMENT_PATHS,
	indentBlock,
	loadProjectBinding,
	PROJECT_BINDING_FILE,
	renderProjectBlocks,
	renderProjectTokens,
	resolveProjectKey,
} from './project-binding.mjs';
import { applyRolesOverlay, fillSlots, loadOverrides, withRoleDescriptions } from './overrides.mjs';
import {
	assertNoNameCollisions,
	listHooks,
	listSkills,
	PACKAGE_ROOT,
	PROJECT_RULES_ROOT,
	projectLayerPaths,
	RELEASE_TAG_PREFIX,
	RUNTIME_DIR,
	RUNTIME_VERSION_FILE,
	SOURCE_FOLDERS,
	skillRootOf,
	sourceRoots,
} from './source-roots.mjs';

export { PACKAGE_ROOT, RUNTIME_DIR };

const REVIEW_PANEL_ROLES = ['reviewer-correctness', 'reviewer-conventions', 'reviewer-security', 'reviewer-tests', 'finding-verifier'];

const AGENT_ROLES = ['leader', 'implementer', 'test-writer', 'reviewer', ...REVIEW_PANEL_ROLES, 'curator', 'revert-planner'];

const CLAUDE_SKILLS_DIR = '.claude/skills';
const CODEX_SKILLS_DIR = '.codex/skills';
const CLAUDE_MODES_DIR = '.claude/agent-modes';
const CODEX_MODES_DIR = '.codex/agent-modes';
const MODE_SOURCES_DIR = 'modes';
const ROLE_SOURCES_DIR = 'roles';
const RUNTIME_HOOKS_DIR = `${RUNTIME_DIR}/hooks`;
const RUNTIME_SCRIPTS_DIR = `${RUNTIME_DIR}/scripts`;
export const RUNTIME_SCRIPTS = [
	'binding-text-reader.mjs',
	'burn-in.mjs',
	'ctx.mjs',
	'diff-size.mjs',
	'openspec-check.mjs',
	'otel-receiver.mjs',
	'project-root.mjs',
	'red-evidence.mjs',
	'review-consolidate.mjs',
	'review-seal.mjs',
	'run-metrics.mjs',
	'watch-run.mjs',
];
export const RUNTIME_BUNDLES_DIR = 'runtime/scripts';
const MODEL_PRICES_FILE = 'model-prices.json';
const MIT_NOTICE_FILE = 'LICENSE.rsc-harness';

const CLAUDE_ROLE_TOKENS = {
	'{{explore}}': 'Explore',
	'{{agents-dir}}': '.claude/agents',
	'{{skills-dir}}': CLAUDE_SKILLS_DIR,
	'{{modes-dir}}': CLAUDE_MODES_DIR,
	'{{continue-agent}}': "`SendMessage` addressed to that agent's id (the id returned when you launched it)",
	'{{runtime-dir}}': RUNTIME_DIR,
};

const CODEX_ROLE_TOKENS = {
	'{{explore}}': 'explore',
	'{{agents-dir}}': '.codex/agents',
	'{{skills-dir}}': CODEX_SKILLS_DIR,
	'{{modes-dir}}': CODEX_MODES_DIR,
	'{{continue-agent}}': '`followup_task` addressed to that same agent',
	'{{runtime-dir}}': RUNTIME_DIR,
};

function renderRoleBody(body, tokens) {
	let rendered = body;
	for (const [token, value] of Object.entries(tokens)) {
		rendered = rendered.split(token).join(value);
	}
	return rendered;
}

const INCLUDE_LINE = /^\{\{include:(.*)\}\}$/;
const INCLUDE_NAME = /^[a-z0-9-]+$/;

function includeNameOf(line) {
	const match = line.trim().match(INCLUDE_LINE);
	return match ? match[1] : null;
}

function hasIncludeLine(text) {
	return text.split('\n').some((line) => includeNameOf(line) !== null);
}

export function resolveRoleIncludes(body, readInclude) {
	return body
		.split('\n')
		.map((line) => {
			const name = includeNameOf(line);
			if (name === null) return line;
			if (!INCLUDE_NAME.test(name)) throw new Error(`invalid role include name "${name}"`);
			const included = readInclude(name);
			if (hasIncludeLine(included)) throw new Error(`nested include: ${ROLE_SOURCES_DIR}/${name}.md contains an include line`);
			return included.replace(/^\n+/, '').replace(/\s+$/, '');
		})
		.join('\n');
}

export function roleIncludeReader(rolesDir) {
	return (name) => {
		const file = path.join(rolesDir, `${name}.md`);
		if (!fs.existsSync(file)) throw new Error(`unknown include "${name}": ${ROLE_SOURCES_DIR}/${name}.md does not exist`);
		return fs.readFileSync(file, 'utf8');
	};
}

function readRoleBody(coreRoot, file) {
	return resolveRoleIncludes(fs.readFileSync(path.join(coreRoot, file), 'utf8'), roleIncludeReader(path.join(coreRoot, ROLE_SOURCES_DIR)));
}

const ENVIRONMENTS_TOKEN = /\{\{environments:([a-z-]+)\}\}/g;
const NO_UI_SOURCE = 'a UI source (none declared in the binding)';
const NO_UNIT_PROJECTS = 'none declared in the binding';

function codeAlternatives(values) {
	const quoted = values.map((value) => `\`${value}\``);
	if (quoted.length <= 1) return quoted.join('');
	return `${quoted.slice(0, -1).join(', ')} or ${quoted[quoted.length - 1]}`;
}

export function renderUiSources(binding) {
	const sources = binding.environments
		.filter((environment) => environment.ui?.evidence === true && typeof environment.ui.source === 'string')
		.map((environment) => environment.ui.source);
	return sources.length === 0 ? NO_UI_SOURCE : codeAlternatives(sources);
}

export function renderUnitProjects(binding) {
	const rows = environmentsByTasksRank(binding)
		.filter((environment) => Array.isArray(environment.tests?.unit_projects) && environment.tests.unit_projects.length > 0)
		.map((environment) => `${environment.id} \`${environment.tests.unit_projects.join(', ')}\``);
	return rows.length === 0 ? NO_UNIT_PROJECTS : rows.join(', ');
}

const NO_SCOPED_CHECKS = 'none declared in the binding';
const SCOPED_CHECKS_SEPARATOR = '; ';

export function renderScopedChecks(binding) {
	const rows = environmentsByTasksRank(binding)
		.filter((environment) => environment.scoped_checks.length > 0)
		.map((environment) => `${environment.id} ${environment.scoped_checks.map((check) => `\`${check}\``).join(', ')}`);
	return rows.length === 0 ? NO_SCOPED_CHECKS : rows.join(SCOPED_CHECKS_SEPARATOR);
}

const ENVIRONMENTS_TOKEN_RENDERERS = {
	'harness-build': (binding) => renderHarnessCommand(binding, 'build'),
	'harness-check': (binding) => renderHarnessCommand(binding, 'check'),
	'harness-test': (binding) => renderHarnessCommand(binding, 'test'),
	'harness-docs': renderHarnessDocs,
	'scoped-checks': renderScopedChecks,
	'ui-sources': renderUiSources,
	'unit-projects': renderUnitProjects,
};

function renderEnvironmentsTokens(text, binding, file) {
	return text.replace(ENVIRONMENTS_TOKEN, (token, name) => {
		if (!Object.hasOwn(ENVIRONMENTS_TOKEN_RENDERERS, name)) throw new Error(`${file}: unknown environments token ${token}`);
		return ENVIRONMENTS_TOKEN_RENDERERS[name](binding);
	});
}

function renderProjectText(text, binding, file) {
	const withBlocks = renderProjectBlocks(text, binding, PROJECT_BLOCK_RENDERERS, file);
	return renderProjectTokens(renderEnvironmentsTokens(withBlocks, binding, file), binding, file);
}

const INLINE_INCLUDE_TOKEN = /\{\{include:[a-z0-9-]+\}\}/g;

function renderRole(coreRoot, file, binding, providerTokens, slots) {
	const rendered = renderRoleBody(renderProjectText(fillSlots(readRoleBody(coreRoot, file), slots), binding, file), providerTokens);
	assertTokensResolved(rendered.replace(INLINE_INCLUDE_TOKEN, ''), file);
	return rendered;
}

function buildModeFiles(coreRoot, binding, providerTokens, modesDir, slots) {
	const sourcesDir = path.join(coreRoot, MODE_SOURCES_DIR);
	if (!fs.existsSync(sourcesDir)) return [];
	return readDirFiles(sourcesDir, MODE_SOURCES_DIR)
		.filter((entry) => entry.path.endsWith('.md'))
		.map((entry) => ({
			path: `${modesDir}${entry.path.slice(MODE_SOURCES_DIR.length)}`,
			content: Buffer.from(renderRole(coreRoot, entry.path, binding, providerTokens, slots), 'utf8'),
		}));
}

function skillTokens(provider, roleTokens) {
	const skill = {
		'{{attribution}}': provider.attribution,
		'{{agent_name}}': provider.agent_name,
	};
	return { skill, process: { ...roleTokens, ...skill } };
}

function renderSkillText(entry, skill, tokens, binding, slots) {
	const source = entry.content.toString('utf8');
	const text = skill.origin === 'core' ? fillSlots(source, slots) : source;
	if (!PROCESS_SKILLS.includes(skill.name)) return renderRoleBody(text, tokens.skill);
	const rendered = renderRoleBody(renderProjectText(text, binding, entry.path), tokens.process);
	assertTokensResolved(rendered, entry.path);
	return rendered;
}

function buildSkillFiles(skill, outputDir, tokens, binding, slots) {
	return readDirFiles(skill.dir, skill.relDir).map((entry) => ({
		path: `${outputDir}/${skill.name}${entry.path.slice(skill.relDir.length)}`,
		content: Buffer.from(renderSkillText(entry, skill, tokens, binding, slots), 'utf8'),
	}));
}

function listGeneratedSkills(roots, binding) {
	return listSkills(roots).filter((skill) => !binding.skills.external.includes(skill.name));
}

function renderInstructions(coreRoot, binding, slots) {
	const text = renderRoleBody(fillSlots(readText(path.join(coreRoot, 'instructions.md')), slots).replace(/^\n+/, ''), { '{{runtime-dir}}': RUNTIME_DIR });
	return renderProjectText(text, binding, 'instructions.md');
}

function renderRule(projectRoot, app, binding) {
	const file = `${PROJECT_RULES_ROOT}/${app}.md`;
	return renderProjectText(readText(path.join(projectRoot, file)), binding, file);
}

const SETTINGS_PLANS_DIRECTORY = '.claude/plans';
const SETTINGS_MAIN_AGENT = 'leader';

function productLine(binding) {
	return `${binding.product.name}: ${binding.product.description}`;
}

export function renderClaudeInstructionsAppendix(binding) {
	return `# CLAUDE.md

${productLine(binding)}

${binding.instructions.main_thread_appendix.replace(/\s+$/, '')}

`;
}

function agentsFiles(binding) {
	return ruleAppsFromBinding(binding)
		.map((id) => binding.environments.find((environment) => environment.id === id))
		.filter((environment) => environment.agents_file !== undefined)
		.map((environment) => ({ id: environment.id, file: environment.agents_file }));
}

export function ruleAppsFromBinding(binding) {
	return binding.environments
		.filter((environment) => environment.rules_app !== false)
		.sort((first, second) => first.rules_app - second.rules_app)
		.map((environment) => environment.id);
}

export const PROCESS_SKILLS = [
	'task',
	'deliver-pr',
	'curate-learnings',
	'code-review-pr',
	'proposer-routine-procedure',
	'openspec-archive-change',
	'openspec-audit-proposal',
	'openspec-explore',
	'openspec-propose',
	'openspec-review-proposal',
	'openspec-to-linear',
	'create-branch',
	'create-pr',
	'create-issue',
	'enrich-issue',
	'test-impact',
];

const HARNESS_GATE_COMMANDS = ['build', 'check', 'test'];

function pinnedCliCommand(command) {
	const { repository } = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8'));
	return `pnpm dlx ${repository}#$(cat ${RUNTIME_VERSION_FILE}) ${command}`;
}

function pinnedCliGate() {
	return HARNESS_GATE_COMMANDS.map(pinnedCliCommand).join(' && ');
}

const PACKAGE_DOCS_REFERENCE = 'the agent-factory documentation (`docs/README.md` of the package)';

function harnessEnvironmentOf(binding) {
	return environmentsWithHarness(binding).find((environment) => environment.id === HARNESS_ENVIRONMENT_ID);
}

export function renderHarnessCommand(binding, command) {
	return harnessEnvironmentOf(binding)?.harness_commands?.[command] ?? pinnedCliCommand(command);
}

export function renderHarnessDocs(binding) {
	const docs = harnessEnvironmentOf(binding)?.docs;
	return typeof docs?.conventions === 'string' ? `\`${docs.path}${docs.conventions}\`` : PACKAGE_DOCS_REFERENCE;
}
const PROJECT_LAYER_ROOT = 'harness/';

export const HARNESS_ENVIRONMENT = {
	id: HARNESS_ENVIRONMENT_ID,
	label: 'Harness',
	docs: { path: PROJECT_LAYER_ROOT, read_in_full: [] },
	skills: [
		{ topic: 'artifact work (proposal, design, specs, tasks)', names: ['openspec-propose', 'openspec-explore'] },
		{ topic: 'light proposal audit of the spec flow (leader only)', names: ['openspec-audit-proposal'] },
	],
	get test_command() {
		return pinnedCliGate();
	},
	batch: {
		green_batches: 'one per coherent area',
		strategy:
			"Harness prose: green batches → review panel (no red rows, no close); harness code (the project's own hooks under `harness/overrides/hooks/`): red rows in that code's tests → one batch per `## N. Harness: <area>` area → close",
		parallel: 'No (sequential)',
	},
	paths: HARNESS_ENVIRONMENT_PATHS,
	security_review: false,
	domain_design_paths: [],
	domain_design_skills: [],
};

const ENVIRONMENT_CONFIG_HEADER = [
	'| Env | Harness Path | Harness Docs (read in full) | Skills (by topic, loaded on demand) | Test Command | Paths | Domain design (paths → skills) | Security lens |',
	'|-----|-------------|-------------|--------------|--------------|-------|--------------|---------------|',
];

const EMPTY_CELL = '—';
const SECURITY_LENS_ON = 'yes';

const BATCH_STRATEGIES_HEADER = [
	"The green batches of each environment, framed by the entry's contract and red phases before them and its close phase after them (step 7):",
	'',
	'| Env | Green batches | Strategy | Parallel? |',
	'|-----|---------|----------|-----------|',
];

const TEST_COMMANDS_HEADER = ['| Entorno | Comando |', '|---------|---------|'];

const SKILL_TOPIC_SEPARATOR = ' · ';
const ENVIRONMENT_ORDER_PLACEHOLDER = '{{environment-order}}';

export function environmentsWithHarness(binding) {
	if (binding.environments.some((environment) => environment.id === HARNESS_ENVIRONMENT_ID)) return binding.environments;
	return [...binding.environments, HARNESS_ENVIRONMENT];
}

function skillsCell(skills) {
	return skills.map(({ topic, names }) => `${topic}: ${names.join(', ')}`).join(SKILL_TOPIC_SEPARATOR);
}

function codeList(values) {
	return values.map((value) => `\`${value}\``).join(', ');
}

function domainDesignCell(environment) {
	if (environment.domain_design_paths.length === 0) return EMPTY_CELL;
	return `${codeList(environment.domain_design_paths)} → ${environment.domain_design_skills.join(', ')}`;
}

function securityLensCell(environment) {
	return environment.security_review ? SECURITY_LENS_ON : EMPTY_CELL;
}

export function renderEnvironmentConfigBlock(binding) {
	const rows = environmentsWithHarness(binding).map(
		(environment) =>
			`| ${environment.id} | \`${environment.docs.path}\` | ${environment.docs.read_in_full.join(', ')} | ${skillsCell(environment.skills)} | \`${environment.test_command}\` | ${codeList(environment.paths)} | ${domainDesignCell(environment)} | ${securityLensCell(environment)} |`,
	);
	return [...ENVIRONMENT_CONFIG_HEADER, ...rows].join('\n');
}

function bindingTextBlock(dottedKey) {
	return (binding) => resolveProjectKey(binding, dottedKey).replace(/\s+$/, '');
}

const OPENSPEC_ENVIRONMENTS_HEADER = ['| Signal in the idea | Environment |', '|---|---|'];
const ENVIRONMENT_PATHS_HEADER = ['| Path prefix | Environment |', '|---|---|'];
const TRACKER_SCOPE_LABELS_HEADER = ['| Environment | Scope Label |', '|---|---|'];
const HARNESS_SCOPE_SECTION = '"Harness"';

function withoutTrailingSlash(value) {
	return value.replace(/\/$/, '');
}

export function renderOpenspecEnvironmentsBlock(binding) {
	const rows = environmentsByTasksRank(binding).map(
		(environment) => `| ${environment.explore_signal} | ${environment.label} (\`${withoutTrailingSlash(environment.paths[0])}\`) |`,
	);
	return [...OPENSPEC_ENVIRONMENTS_HEADER, ...rows].join('\n');
}

export function renderEnvironmentPathsBlock(binding) {
	const rows = environmentsWithHarness(binding).map((environment) => `| ${codeList(environment.paths)} | ${environment.id} |`);
	return [...ENVIRONMENT_PATHS_HEADER, ...rows].join('\n');
}

export function renderTrackerScopeLabelsBlock(binding) {
	const scopeLabels = binding.tracker.scope_labels;
	if (!Array.isArray(scopeLabels)) throw new Error('unknown project key "tracker.scope_labels"');
	const rows = scopeLabels.map(({ section, labels }) => `| ${section} | ${labels} |`);
	const harnessRow = `| ${HARNESS_SCOPE_SECTION} | "${resolveProjectKey(binding, 'tracker.labels.harness')}" |`;
	return [...TRACKER_SCOPE_LABELS_HEADER, ...rows, harnessRow].join('\n');
}

export function renderBatchStrategiesBlock(binding) {
	const rows = environmentsWithHarness(binding).map(({ id, batch }) => `| ${id} | ${batch.green_batches} | ${batch.strategy} | ${batch.parallel} |`);
	return [...BATCH_STRATEGIES_HEADER, ...rows].join('\n');
}

export function renderEnvironmentDocsBlock(binding) {
	return binding.environments.map((environment) => `- \`${environment.docs.path}\` — ${environment.label}`).join('\n');
}

export function renderTestCommandsBlock(binding) {
	const rows = binding.test_commands.map(({ label, command }) => `| ${label} | \`${command}\` |`);
	return [...TEST_COMMANDS_HEADER, ...rows].join('\n');
}

const ENVIRONMENT_VERIFICATION_HEADER = [
	'| Env | Unit | Integration | Typecheck + lint | E2E | E2E full suite (min) | E2E port | Burn-in |',
	'|-----|------|-------------|------------------|-----|----------------------|----------|---------|',
];
const COMMAND_VERIFICATION_KEYS = ['unit', 'integration', 'typecheck_lint', 'e2e'];
const NUMBER_VERIFICATION_KEYS = ['e2e_full_suite_minutes', 'e2e_port'];
const NO_BURN_IN_COMMAND = '- None: no environment of the binding declares a burn-in command';

function commandCell(value) {
	return value === undefined ? EMPTY_CELL : `\`${value}\``;
}

function numberCell(value) {
	return value === undefined ? EMPTY_CELL : String(value);
}

export function renderEnvironmentVerificationBlock(binding) {
	const rows = environmentsByTasksRank(binding).map(({ id, verification }) => {
		const cells = [
			...COMMAND_VERIFICATION_KEYS.map((key) => commandCell(verification[key])),
			...NUMBER_VERIFICATION_KEYS.map((key) => numberCell(verification[key])),
			commandCell(verification.burn_in),
		];
		return `| ${id} | ${cells.join(' | ')} |`;
	});
	return [...ENVIRONMENT_VERIFICATION_HEADER, ...rows].join('\n');
}

export function renderEnvironmentBurnInBlock(binding) {
	const lines = environmentsByTasksRank(binding)
		.filter(({ verification }) => verification.burn_in !== undefined)
		.map(({ label, verification }) => `- ${label}: \`${verification.burn_in}\``);
	return lines.length === 0 ? NO_BURN_IN_COMMAND : lines.join('\n');
}

export const PROJECT_BLOCK_RENDERERS = {
	'environment-config': renderEnvironmentConfigBlock,
	'batch-strategies': renderBatchStrategiesBlock,
	'test-commands': renderTestCommandsBlock,
	'environment-verification': renderEnvironmentVerificationBlock,
	'environment-burn-in': renderEnvironmentBurnInBlock,
	'report-summary-template': bindingTextBlock('reports.templates.summary'),
	'report-follow-up-template': bindingTextBlock('reports.templates.follow_up'),
	'openspec-environments': renderOpenspecEnvironmentsBlock,
	'environment-paths': renderEnvironmentPathsBlock,
	'environment-docs': renderEnvironmentDocsBlock,
	'tracker-scope-labels': renderTrackerScopeLabelsBlock,
	'ci-local-hook-coverage': bindingTextBlock('ci.templates.local_hook_coverage'),
};

const OPENSPEC_RULE_ITEM = '    - ';

function yamlListItem(value) {
	const serialised = stringifyYaml(value, { lineWidth: 0 }).replace(/\n$/, '');
	return `${OPENSPEC_RULE_ITEM}${indentBlock(serialised, ' '.repeat(OPENSPEC_RULE_ITEM.length)).trimStart()}`;
}

export function renderOpenspecConfig(binding) {
	const { schema, context, rules } = binding.openspec;
	const order = environmentSectionOrder(binding);
	const lines = [
		`schema: ${schema}`,
		'',
		'context: |',
		indentBlock(context.replace(/\s+$/, ''), '  '),
		'',
		'  Conventions:',
		...binding.conventions.map((convention) => `    - ${convention}`),
		'',
		'rules:',
	];
	for (const [artifact, artifactRules] of Object.entries(rules)) {
		lines.push(`  ${artifact}:`);
		for (const rule of artifactRules) lines.push(yamlListItem(rule.split(ENVIRONMENT_ORDER_PLACEHOLDER).join(order)));
	}
	const rendered = `${lines.join('\n')}\n`;
	assertTokensResolved(rendered, PROJECT_BINDING_FILE);
	return rendered;
}

const GITATTRIBUTES_BEGIN = '# BEGIN harness-generated (managed by agent-factory build)';
const GITATTRIBUTES_END = '# END harness-generated';

function gitattributesEntries(agentFiles) {
	return [
		'.claude/agents/** linguist-generated=true',
		`${CLAUDE_MODES_DIR}/** linguist-generated=true`,
		'.claude/skills/** linguist-generated=true',
		'.claude/rules/** linguist-generated=true',
		'.claude/settings.json linguist-generated=true',
		'CLAUDE.md linguist-generated=true',
		'.codex/agents/** linguist-generated=true',
		`${CODEX_MODES_DIR}/** linguist-generated=true`,
		'.codex/hooks/** linguist-generated=true',
		'.codex/skills/** linguist-generated=true',
		'.codex/config.toml linguist-generated=true',
		'.codex/hooks.json linguist-generated=true',
		'AGENTS.md linguist-generated=true',
		...agentFiles.map(({ file }) => `${file} linguist-generated=true`),
		`${OPENSPEC_CONFIG_OUTPUT} linguist-generated=true`,
		`${RUNTIME_DIR}/** linguist-generated=true`,
	];
}

const GITIGNORE_BEGIN = '# BEGIN harness-generated (managed by agent-factory build)';
const GITIGNORE_END = '# END harness-generated';
const GITIGNORE_ENTRIES = [
	'.codex/sessions/',
	'.codex/history/',
	'.codex/history.jsonl',
	'.codex/log/',
	'.codex/logs/',
	'.codex/*.log',
	'.codex/trust.json',
];

function readText(absPath) {
	return fs.readFileSync(absPath, 'utf8');
}

function readOptionalText(absPath) {
	return fs.existsSync(absPath) ? readText(absPath) : '';
}

export function escapeRegExp(value) {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function readDirFiles(absDir, relBase) {
	const entries = [];
	for (const name of fs.readdirSync(absDir).sort()) {
		const abs = path.join(absDir, name);
		const rel = path.posix.join(relBase, name);
		if (fs.statSync(abs).isDirectory()) {
			entries.push(...readDirFiles(abs, rel));
		} else {
			entries.push({ path: rel, content: fs.readFileSync(abs), mode: fs.statSync(abs).mode & 0o777 });
		}
	}
	return entries;
}

function buildAgentFrontmatter(role, neutral, claude) {
	const roleConfig = claude.roles[role];
	const model = claude.tiers[neutral.tier];
	const effortValue = claude.effort[neutral.effort];
	const lines = [];
	lines.push(`name: ${role}`);
	lines.push(`description: ${roleConfig.description}`);
	lines.push(`model: ${model}`);
	lines.push(`color: ${roleConfig.color}`);
	if (roleConfig.permission_mode) lines.push(`permissionMode: ${roleConfig.permission_mode}`);
	lines.push(`maxTurns: ${roleConfig.max_turns}`);
	if (effortValue !== undefined) lines.push(`effort: ${effortValue}`);
	if (roleConfig.disallowed_tools) lines.push(`disallowedTools: ${roleConfig.disallowed_tools}`);
	lines.push('hooks:');
	lines.push('  PreToolUse:');
	lines.push(`    - matcher: "${claude.hook_matchers[0]}"`);
	lines.push('      hooks:');
	for (const hook of neutral.hooks) {
		lines.push('        - type: command');
		lines.push(`          command: "${claude.hook_path}/${hook}.sh"`);
	}
	return `---\n${lines.join('\n')}\n---\n`;
}

const PROJECT_SKILLS_HEADING = '## Project skills (load on demand)';
const PROJECT_SKILLS_INTRO =
	'Registered for your role in `harness/overrides/roles.yaml`; none is preloaded. Read a `SKILL.md` in full when the `## Skills` section of your context digest lists it or your protocol above tells you to; do not load the others.';
const PROJECT_SKILLS_NONE = 'None registered for this role in `harness/overrides/roles.yaml`.';

function findSkillFile(roots, name) {
	const found = listSkills(roots).find((skill) => skill.name === name && fs.existsSync(path.join(skill.dir, 'SKILL.md')));
	if (found === undefined) {
		const candidates = [`${SOURCE_FOLDERS.core.skills}/${name}/SKILL.md`, `${skillRootOf(roots, 'project')}/${name}/SKILL.md`];
		throw new Error(`harness/overrides/roles.yaml registers skill "${name}" but neither ${candidates.join(' nor ')} exists`);
	}
	return { skillFile: path.join(found.dir, 'SKILL.md'), relPath: `${found.relDir}/SKILL.md` };
}

function readSkillDescription(roots, name, binding) {
	const { skillFile, relPath } = findSkillFile(roots, name);
	const frontmatter = readText(skillFile).match(/^---\n([\s\S]*?)\n---\n/);
	if (!frontmatter) throw new Error(`${relPath} has no frontmatter block`);
	let metadata;
	try {
		metadata = parseYaml(frontmatter[1]);
	} catch (error) {
		throw new Error(`${relPath} has invalid YAML frontmatter: ${error.message}`);
	}
	for (const field of ['name', 'description']) {
		const value = metadata?.[field];
		if (typeof value !== 'string' || value.trim() === '') {
			throw new Error(`${relPath} frontmatter needs a non-empty \`${field}\``);
		}
	}
	const description = PROCESS_SKILLS.includes(name) ? renderProjectTokens(metadata.description, binding, relPath) : metadata.description;
	return description.replace(/\s+/g, ' ').trim();
}

function renderProjectSkillsSection(roots, skills, skillsDir, binding) {
	if (skills.length === 0) return `${PROJECT_SKILLS_HEADING}\n\n${PROJECT_SKILLS_NONE}\n`;
	const lines = skills.map((name) => `- \`${name}\` — ${readSkillDescription(roots, name, binding)} — \`${skillsDir}/${name}/SKILL.md\``);
	return `${PROJECT_SKILLS_HEADING}\n\n${PROJECT_SKILLS_INTRO}\n\n${lines.join('\n')}\n`;
}

function appendProjectSkills(body, section) {
	return `${body.replace(/\s+$/, '')}\n\n${section}`;
}

function readHookList(neutral, coreRoot, key, label) {
	const hooks = neutral[key] ?? [];
	if (!Array.isArray(hooks) || hooks.some((name) => typeof name !== 'string' || name.trim() === '')) {
		throw new Error(`roles.yaml \`${key}\` must be a list of hook names`);
	}
	for (const name of hooks) {
		if (!fs.existsSync(path.join(coreRoot, 'hooks', `${name}.sh`))) {
			throw new Error(`roles.yaml lists ${label} "${name}" but hooks/${name}.sh does not exist`);
		}
	}
	return hooks;
}

const readGlobalHooks = (neutral, coreRoot) => readHookList(neutral, coreRoot, 'global_hooks', 'global hook');

const readGlobalPostHooks = (neutral, coreRoot) => readHookList(neutral, coreRoot, 'global_post_hooks', 'global post hook');

const CODEX_DISPATCH_SOURCE = 'hooks/codex-dispatch.sh';
const CODEX_DISPATCH_CASE = /^\s*case\s/m;

function codexDispatchRunsHook(dispatch, name) {
	const caseStart = dispatch.search(CODEX_DISPATCH_CASE);
	const beforeCase = caseStart < 0 ? dispatch : dispatch.slice(0, caseStart);
	const hookLine = new RegExp(`^\\s*(?:[A-Za-z_]\\w*=\\S*\\s+)*run_hook\\s+${escapeRegExp(name)}\\.sh\\s*$`, 'm');
	return hookLine.test(beforeCase);
}

function codexDispatchArmLabel(role) {
	return role === CODEX_MAIN_AGENT ? '*' : role;
}

function dispatchWithRoleHooks(dispatch, rolesOverlay) {
	let rendered = dispatch;
	for (const [role, entry] of Object.entries(rolesOverlay)) {
		const hooks = entry.hooks ?? [];
		if (hooks.length === 0) continue;
		const armStart = rendered.search(new RegExp(`^\\s*${escapeRegExp(codexDispatchArmLabel(role))}\\)\\s*$`, 'm'));
		const armEnd = armStart === -1 ? -1 : rendered.indexOf(';;', armStart);
		if (armEnd === -1) throw new Error(`${CODEX_DISPATCH_SOURCE} has no case arm for role "${role}", so its overlay hooks cannot run on Codex`);
		const insertAt = rendered.lastIndexOf('\n', armEnd) + 1;
		const hookLines = hooks.map((hook) => `    run_hook ${hook}.sh\n`).join('');
		rendered = `${rendered.slice(0, insertAt)}${hookLines}${rendered.slice(insertAt)}`;
	}
	return rendered;
}

function assertCodexDispatchRunsGlobalHooks(globalHooks, dispatch) {
	for (const name of globalHooks) {
		if (!codexDispatchRunsHook(dispatch, name)) {
			throw new Error(
				`roles.yaml lists global hook "${name}" but ${CODEX_DISPATCH_SOURCE} (codex-dispatch) does not run \`run_hook ${name}.sh\` before its \`case\``,
			);
		}
	}
}

const readGlobalSessionHooks = (neutral, coreRoot) => readHookList(neutral, coreRoot, 'global_session_hooks', 'global session hook');

const readGlobalStartHooks = (neutral, coreRoot) => readHookList(neutral, coreRoot, 'global_start_hooks', 'global start hook');

const SETTINGS_SESSION_EVENTS = ['UserPromptSubmit', 'Stop', 'SubagentStop'];
const SETTINGS_START_EVENT = 'SessionStart';

function commandHooks(hookNames, claude) {
	return hookNames.map((hook) => ({
		type: 'command',
		command: `${claude.hook_path}/${hook}.sh`,
	}));
}

function settingsHookEntry(hookNames, claude) {
	return { matcher: claude.hook_matchers[0], hooks: commandHooks(hookNames, claude) };
}

function sessionHookEvents(sessionHooks, claude) {
	if (sessionHooks.length === 0) return {};
	return Object.fromEntries(SETTINGS_SESSION_EVENTS.map((event) => [event, [{ hooks: commandHooks(sessionHooks, claude) }]]));
}

function startHookEvent(startHooks, claude) {
	if (startHooks.length === 0) return {};
	return { [SETTINGS_START_EVENT]: [{ hooks: commandHooks(startHooks, claude) }] };
}

function postToolHookEvent(postToolHooks, claude) {
	if (postToolHooks.length === 0) return {};
	return { PostToolUse: [settingsHookEntry(postToolHooks, claude)] };
}

function readSettingsEnv(claude) {
	const env = claude.env ?? {};
	const isMapping = typeof env === 'object' && env !== null && !Array.isArray(env);
	if (!isMapping || Object.values(env).some((value) => typeof value !== 'string')) {
		throw new Error('providers/claude.yaml `env` must be a mapping of variable names to string values');
	}
	return env;
}

function buildSettings(neutralRoles, { globalHooks, postHooks, sessionHooks, startHooks }, claude) {
	const preToolHooks = [...globalHooks, ...(neutralRoles[SETTINGS_MAIN_AGENT].session_hooks ?? [])];
	const env = readSettingsEnv(claude);
	const settings = {
		plansDirectory: SETTINGS_PLANS_DIRECTORY,
		agent: SETTINGS_MAIN_AGENT,
		...(Object.keys(env).length > 0 ? { env } : {}),
		hooks: {
			PreToolUse: [settingsHookEntry(preToolHooks, claude)],
			...postToolHookEvent([...postHooks, ...sessionHooks], claude),
			...sessionHookEvents(sessionHooks, claude),
			...startHookEvent(startHooks, claude),
		},
	};
	return `${JSON.stringify(settings, null, '\t')}\n`;
}

const MANAGED_BLOCK_BEGIN_PREFIX = '# BEGIN harness-generated';

function managedBlockPattern(end) {
	return new RegExp(`\\n?${escapeRegExp(MANAGED_BLOCK_BEGIN_PREFIX)}[^\\n]*\\n[\\s\\S]*?${escapeRegExp(end)}\\n?`);
}

function applyGitattributes(current, agentFiles) {
	const marker = managedBlockPattern(GITATTRIBUTES_END);
	let base = current.replace(marker, '');
	if (!base.endsWith('\n')) base += '\n';
	const block = `${[GITATTRIBUTES_BEGIN, ...gitattributesEntries(agentFiles), GITATTRIBUTES_END].join('\n')}\n`;
	return `${base}\n${block}`;
}

function applyGitignore(current) {
	const marker = managedBlockPattern(GITIGNORE_END);
	let base = current.replace(marker, '');
	if (!base.endsWith('\n')) base += '\n';
	const block = `${[GITIGNORE_BEGIN, ...GITIGNORE_ENTRIES, GITIGNORE_END].join('\n')}\n`;
	return `${base}\n${block}`;
}

const CODEX_AGENT_ROLES = ['implementer', 'test-writer', 'reviewer', ...REVIEW_PANEL_ROLES, 'curator', 'revert-planner', 'explore'];
const CODEX_MAIN_AGENT = 'leader';
const CODEX_SANDBOX_MODE = 'workspace-write';
const CODEX_READ_ONLY_SANDBOX_MODE = 'read-only';
const CODEX_READ_ONLY_ROLES = ['explore'];
const CODEX_AGENTS_MAX_DEPTH = 1;
const CODEX_DISPATCH_COMMAND = 'bash "$(git rev-parse --show-toplevel)/.codex/hooks/dispatch.sh"';
const CODEX_DISPATCH_TIMEOUT = 30;
const CODEX_EXECUTABLE_MODE = 0o755;

const CODEX_ROLE_DESCRIPTIONS = {
	leader:
		'Orchestrator. Reads the tracker task, detects the environment, plans batches, delegates to implementer and reviewer, and never writes code directly.',
	implementer:
		"Implements exactly one batch of tasks from the leader's context digest — a contract batch before the test-writer's red unit tests, or a green batch that makes them pass without ever editing them — and reports to openspec/progress/.",
	'test-writer':
		"Writes the red unit tests of an entry before the implementer's green batches and its integration, e2e and UI evidence tests after them, with their support; restores changed red files and writes fix-round Repro tests; runs what it writes and reports to openspec/progress/.",
	reviewer:
		'Reviews the artifacts of one OpenSpec change in PROPOSAL mode; code review of a block or pull request belongs to the review panel lenses; never edits artifacts or code, never runs verification.',
	'reviewer-correctness':
		"Correctness lens of the review panel: hunts bugs, edge cases and runtime-safety defects in one environment's diff, audits removed or changed behaviour and requirements conformance, and sketches a Repro test per bug; never edits code, never runs verification.",
	'reviewer-conventions':
		"Conventions lens of the review panel: checks one environment's diff against its conventions and skills, code smells, accessibility and domain design; never edits code, never runs verification.",
	'reviewer-security':
		"Security lens of the review panel: reviews every block that touches an environment with the security lens on, with every touched environment's digest, for tenant isolation, authorization, input bounds, raw queries, secrets, webhooks and outbound calls, and personal data; never edits code, never runs verification.",
	'reviewer-tests':
		'Tests lens of the review panel: maps criteria to tests across every touched environment and flags missing coverage, tests that cannot fail, test smells, unstable tests and missing UI evidence; never edits code, never runs verification.',
	'finding-verifier':
		'Read-only verifier of the review panel: takes one consolidated CRITICAL finding, assumes it is false, traces the code and replies CONFIRMED, REFUTED or UNPROVEN with file:line proof; never edits code, never runs anything.',
	curator:
		'Queues the generalizable learnings of an APPROVED block as openspec/learnings/pending/<issue>.md with their proposed destination (conventions or skill); the nightly learnings-curator routine applies them. Launched by the leader once per APPROVED round. NEVER edits docs or skills, NEVER writes code, NEVER asks questions, NEVER runs verification.',
	'revert-planner':
		'Assesses how reversible the database migrations a block or pull request adds or modifies are (🟢/🟡/🔴) and writes the Rollback section, in the project\'s report language, the leader copies into its final result and the PR body. Launched by the leader only when migration folders are added or modified. Writes only openspec/progress/revert_<change>.md; NEVER edits code or migrations, NEVER asks questions, NEVER runs verification, NEVER blocks.',
	explore:
		'Read-only broad exploration. Answers a focused question at a stated breadth with file:line citations; never writes source, never runs verification.',
};

function sourceRootsList(binding) {
	return binding.code.roots.map((root) => `\`${root}\``).join(', ');
}

function namedConnectors(binding) {
	return `\`${binding.tracker.connector}\` and \`${binding.ci.forge_connector}\``;
}

function perDeveloperConnectors(binding) {
	return binding.product.per_developer_connectors.join(', ');
}

function connectorsNote(binding) {
	const { tracker, ci } = binding;
	const connectors = [tracker.name, ci.forge, ...binding.product.per_developer_connectors].join(', ');
	return `Connect your own MCP connectors (${connectors}) in Codex — the harness declares none. Name the ${tracker.name} connector \`${tracker.connector}\` and the ${ci.forge} connector \`${ci.forge_connector}\` so their tool ids match the skills (\`mcp__${tracker.connector}__…\`, \`mcp__${ci.forge_connector}__…\`); ${perDeveloperConnectors(binding)} is configured per developer.`;
}

function reviewPanelLensAppendix(role, binding) {
	return `## Platform notes (Codex)

- You are spawned by the leader with \`agent_type = "${role}"\` as a lens of the review panel. You never edit code and never run verification: a PreToolUse hook blocks both \`apply_patch\` writes to source (${sourceRootsList(binding)}) and verification commands. You may write only to \`openspec/progress/\`.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Read-only \`git diff\`/\`log\`/\`show\` are fine.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read directly the \`SKILL.md\` of each skill your digest's \`## Skills\` section names — {{role-skills}}.`;
}

export function renderCodexRoleAppendices(binding) {
	return {
		leader: `## Platform notes (Codex)

- You run on the main thread as the leader. Delegate with the \`spawn_agent\` tool, ALWAYS passing \`agent_type\` ∈ {\`"implementer"\`, \`"test-writer"\`, \`"reviewer"\`, \`"reviewer-correctness"\`, \`"reviewer-conventions"\`, \`"reviewer-security"\`, \`"reviewer-tests"\`, \`"finding-verifier"\`, \`"curator"\`, \`"revert-planner"\`, \`"explore"\`} — never role-less. Use \`"reviewer-correctness"\`, \`"reviewer-conventions"\`, \`"reviewer-security"\` and \`"reviewer-tests"\` for the lenses of the review panel (step 8) and \`"finding-verifier"\` for its verifiers; \`"reviewer"\` only for PROPOSAL-mode review. Use \`"test-writer"\` for an entry's red unit tests after its contract batch and before its green batches, for its close batch (integration, e2e, UI evidence) after them (step 7), and for restore and fix-round batches. Use \`"explore"\` for the read-only broad-exploration step before planning (the equivalent of a built-in explorer): it reads across the repo and returns findings with \`file:line\`, never writing source or running verification. Use \`"curator"\` once per \`APPROVED\` block (step 9.5), and \`"revert-planner"\` when the block adds or modifies migration folders and a pull request will be opened (step 9.6). A sub-agent spawned without a role runs unrestricted, and the PreToolUse dispatcher treats a missing role as the leader (the most write-restricted policy). Wait with \`wait_agent\` and read the report file each sub-agent names, never its inline chat text.
- When a high-risk implementer replies \`intent -> <path>\`, it has stopped and is waiting: after judging the intent report, continue that **same** agent with \`followup_task\`, sending \`OK\` or your correction, then \`wait_agent\` again for its \`done\`/\`blocked\` reply. Never spawn a new implementer to continue a pending intent.
- There is no \`AskUserQuestion\` tool: ask the user directly in chat and wait for the answer — the chat substitute for every skill that asks the user. From the issue to the final result of \`$task\`, the only question asked in chat is the relay of the destructive-command guard's deny in an attended session, as leader step 5 words it.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read the \`SKILL.md\` file directly when the protocol calls for one. The pipeline is invoked as \`$task\`.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Editing goes through \`apply_patch\`, and the source-write and verification hooks apply exactly as on Claude.
- ${connectorsNote(binding)}`,
		implementer: `## Platform notes (Codex)

- You are spawned by the leader with \`agent_type = "implementer"\`. Write files with \`apply_patch\`. A PreToolUse hook allows only the scoped checks of the binding (${renderScopedChecks(binding)}), each placeholder filled with explicit \`.test.*\`/\`.spec.*\` files (not a directory, not an integration or e2e file), and the formatter \`${binding.ci.format_files}\` on explicit files. It blocks every other verification command: the root \`${binding.tests.verification.root_typecheck}\`, package \`test\`/\`test:*\` scripts in any spelling, integration suites, \`e2e\`, \`node_modules/.bin/*\` runners and any unscoped run. Scoped checks are feedback for you; the leader runs the full verification gate. In a \`## N. Harness: <area>\` batch you may also run \`${renderHarnessCommand(binding, 'build')}\`, \`${renderHarnessCommand(binding, 'check')}\` and \`${renderHarnessCommand(binding, 'test')}\`: a harness red row runs only through \`${renderHarnessCommand(binding, 'test')}\`, so that is how a harness green batch runs its red rows. In a green batch the scoped test paths are the red files the leader lists: run them, never edit them.
- In a contract batch (the leader's prompt says \`contract batch\`), follow the contract mode file \`${CODEX_MODES_DIR}/implementer/contract.md\`: signatures, stubs throwing \`new Error('not implemented: <Symbol>')\`, DI registrations, routes with their guards replying 501 and empty components with their \`data-testid\`s, no business rule; the scoped checks that take no test file must pass before you reply.
- On a high-risk batch you reply \`intent -> <path>\` and stop; the leader continues you with \`followup_task\` carrying \`OK\` or a correction, and you then proceed and reply \`done\` or \`blocked\`.
- In an artifact batch (the leader's prompt says \`artifact batch\`), follow the artifact mode file \`${CODEX_MODES_DIR}/implementer/artifact.md\`: write with \`apply_patch\` only under \`openspec/changes/<change>/\` and your report under \`openspec/progress/\`, never code, tests or any other path. There you may also run \`openspec status --change <change> --json\`, \`openspec instructions <artifact> --change <change> --json\` and \`openspec validate <change> --strict\`, and you run \`openspec validate <change> --strict\` before replying \`done -> <path>\` or \`blocked -> <path>\`.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. \`apply_patch\` is the edit tool.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read the \`SKILL.md\` file directly. MCP tool ids match the skills when you name your own connectors ${namedConnectors(binding)}.`,
		'test-writer': `## Platform notes (Codex)

- You are spawned by the leader with \`agent_type = "test-writer"\` in the mode its \`Mode:\` line names: red (unit tests only, after the contract batch and before the green batches), close (integration, e2e, UI evidence and remaining coverage, after them), restore or fix round. Write files with \`apply_patch\`; in restore mode read each recorded red file with \`git cat-file -p <blob-id>\` and check it with \`git hash-object <file>\`. A PreToolUse hook allows only the commands the binding declares, as single commands with no chaining and each placeholder filled with explicit files: the scoped checks, the environments' integration, e2e and burn-in commands, the burn-in runner on one file, \`${binding.ci.format_files}\` and \`${binding.ci.lint_files}\`. Whole suites, directories, shards and package test/e2e scripts are blocked. On a harness test task you may also run \`${renderHarnessCommand(binding, 'test')}\`.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. \`apply_patch\` is the edit tool.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read directly the \`SKILL.md\` of each skill your digest's \`## Skills\` section names — {{role-skills}}.`,
		reviewer: `## Platform notes (Codex)

- You are spawned by the leader with \`agent_type = "reviewer"\`. You never edit code and never run verification: a PreToolUse hook blocks both \`apply_patch\` writes to source (${sourceRootsList(binding)}) and verification commands. You may write only to \`openspec/progress/\`.
- You review OpenSpec change artifacts in PROPOSAL mode (a \`--- PROPOSAL REVIEW ---\` block in your prompt); code review of a block or pull request belongs to the review panel lenses. There you may also run \`openspec validate <change> --strict\` and \`openspec status --change <change> --json\`; every other verification command stays forbidden, and you never edit an artifact.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Read-only \`git diff\`/\`log\`/\`show\` are fine.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read the \`SKILL.md\` file directly. MCP tool ids match the skills when you name your own connectors ${namedConnectors(binding)}.`,
		'reviewer-correctness': reviewPanelLensAppendix('reviewer-correctness', binding),
		'reviewer-conventions': reviewPanelLensAppendix('reviewer-conventions', binding),
		'reviewer-security': reviewPanelLensAppendix('reviewer-security', binding),
		'reviewer-tests': reviewPanelLensAppendix('reviewer-tests', binding),
		'finding-verifier': `## Platform notes (Codex)

- You are spawned by the leader with \`agent_type = "finding-verifier"\`, once per finding to verify. You never edit code and never run verification or anything else that executes the code: a PreToolUse hook blocks both \`apply_patch\` writes to source (${sourceRootsList(binding)}) and verification commands. You may write only your report under \`openspec/progress/\`.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Read-only \`git diff\`/\`log\`/\`show\` are fine.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read directly the \`SKILL.md\` of each skill your digest's \`## Skills\` section names — {{role-skills}}.`,
		curator: `## Platform notes (Codex)

- You are spawned by the leader with \`agent_type = "curator"\`, once per \`APPROVED\` block. Write with \`apply_patch\` only your learnings queue file \`openspec/learnings/pending/<issue>.md\` and your report under \`openspec/progress/\`: a PreToolUse hook blocks \`apply_patch\` and shell writes to every other path (docs, skills and \`harness/roles.yaml\` included), and blocks every verification command, \`${renderHarnessCommand(binding, 'build')}\` included.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.`,
		'revert-planner': `## Platform notes (Codex)

- You are spawned by the leader with \`agent_type = "revert-planner"\`, only when the block or pull request adds or modifies migration folders under \`${binding.migrations.folder}\`. Write with \`apply_patch\` only your report \`openspec/progress/revert_<change>.md\`: a PreToolUse hook blocks \`apply_patch\` and shell writes to every other path, and blocks every verification command, \`${renderHarnessCommand(binding, 'build')}\` included.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Read-only \`git diff\`/\`show\`/\`ls-tree\`/\`merge-base\` are fine.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read directly the \`SKILL.md\` of each skill your digest's \`## Skills\` section names — {{role-skills}}.`,
		explore: `## Platform notes (Codex)

- You are spawned by the leader with \`agent_type = "explore"\` for a read-only broad-exploration step. Read with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines; never write source and never run verification (tests, typecheck, linters, builds) — a PreToolUse hook blocks both \`apply_patch\` writes to source and every verification command. Return your findings as conclusions with \`file:line\`, and state the breadth you searched.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.`,
	};
}

export function renderCodexAgentsAppendix(binding) {
	return `# AGENTS.md — ${binding.product.agents_title}

${productLine(binding)}

## Agent harness — main-thread bootstrap (Codex)

You are running on the main thread, which is the **leader** role. Before doing any work, read \`.codex/agents/leader.md\` — it is the full leader Orchestration Protocol — and follow it step by step without skipping steps.

- Present and record the batch plan (leader step 5) and proceed without waiting. From the issue to the final result of \`$task\`, the only question in chat is the relay of the destructive-command guard's deny in an attended session (leader step 5). There is no \`AskUserQuestion\` tool: where a skill asks the user outside that run (for example \`openspec-propose\`), ask in chat and wait for the answer.
- Delegate with the \`spawn_agent\` tool, ALWAYS passing \`agent_type\` ∈ {\`"implementer"\`, \`"test-writer"\`, \`"reviewer"\`, \`"reviewer-correctness"\`, \`"reviewer-conventions"\`, \`"reviewer-security"\`, \`"reviewer-tests"\`, \`"finding-verifier"\`, \`"curator"\`, \`"revert-planner"\`, \`"explore"\`} — never role-less. Use the four \`"reviewer-…"\` lens types for the review panel (step 8) and \`"finding-verifier"\` for its verifiers; \`"reviewer"\` only for PROPOSAL-mode review. Use \`"test-writer"\` for an entry's red unit tests after its contract batch and before its green batches, for its close batch (integration, e2e, UI evidence) after them (step 7), and for restore and fix-round batches. Use \`"explore"\` for the read-only broad-exploration step before planning, \`"curator"\` once per \`APPROVED\` block, and \`"revert-planner"\` when the block adds or modifies migration folders and a pull request will be opened. Continue an implementer that replied \`intent -> <path>\` with \`followup_task\` to that same agent. A role-less sub-agent runs unrestricted, and the PreToolUse dispatcher treats a missing role as the leader. Wait with \`wait_agent\` and read the report file each sub-agent names, never its inline chat text.
- You never write source yourself: a PreToolUse hook blocks writes to ${sourceRootsList(binding)} on the main thread. Delegate every code change to the implementer.
- The repository root is \`$(git rev-parse --show-toplevel)\` (\`$CLAUDE_PROJECT_DIR\` does not exist on Codex). Skills live under \`.codex/skills/\`; the pipeline is invoked as \`$task\`.
- Each role's model and reasoning effort are fixed in \`.codex/config.toml\` and \`.codex/agents/*.toml\`. Connect your own MCP connectors and name them ${namedConnectors(binding)} so their tool ids match the skills; ${perDeveloperConnectors(binding)} is configured per developer.

`;
}

const CODEX_HOOKS_JSON = `{
	"hooks": {
		"PreToolUse": [
			{
				"matcher": "Bash",
				"hooks": [
					{
						"type": "command",
						"command": ${JSON.stringify(CODEX_DISPATCH_COMMAND)},
						"timeout": ${CODEX_DISPATCH_TIMEOUT},
						"statusMessage": "Evaluating Bash command against harness policy"
					}
				]
			},
			{
				"matcher": "apply_patch",
				"hooks": [
					{
						"type": "command",
						"command": ${JSON.stringify(CODEX_DISPATCH_COMMAND)},
						"timeout": ${CODEX_DISPATCH_TIMEOUT},
						"statusMessage": "Evaluating apply_patch target against harness policy"
					}
				]
			}
		]
	}
}
`;

function stripFrontmatter(text) {
	if (!text.startsWith('---\n')) return text;
	const end = text.indexOf('\n---\n', 4);
	if (end === -1) return text;
	return text.slice(end + 5).replace(/^\n+/, '');
}

function composeRoleInstructions(body, appendix) {
	return `${body.replace(/^\n+/, '').replace(/\s+$/, '')}\n\n${appendix}\n`;
}

function tomlString(value) {
	return `"${value.split('\\').join('\\\\').split('"').join('\\"')}"`;
}

function tomlMultiline(value) {
	return `'''\n${value}'''`;
}

function codexRoleDescription(codex, role) {
	return codex.roles?.[role]?.description ?? CODEX_ROLE_DESCRIPTIONS[role];
}

function loadRegistry(roots) {
	const coreRegistry = parseYaml(readText(path.join(roots.core, 'roles.yaml')));
	const overrides = loadOverrides(roots, Object.keys(coreRegistry.roles));
	return { neutral: applyRolesOverlay(coreRegistry, overrides.roles), overrides };
}

function readProvider(roots, name, overrides) {
	const providerConfig = parseYaml(readText(path.join(roots.core, 'providers', `${name}.yaml`)));
	return withRoleDescriptions(providerConfig, overrides.descriptions[name] ?? {});
}

function buildCodexConfig(neutral, codex) {
	const lines = [];
	lines.push(`model = ${tomlString(codex.tiers[neutral.roles[CODEX_MAIN_AGENT].tier])}`);
	lines.push(`model_reasoning_effort = ${tomlString(codex.effort[neutral.roles[CODEX_MAIN_AGENT].effort])}`);
	lines.push('');
	lines.push('[agents]');
	lines.push(`max_depth = ${CODEX_AGENTS_MAX_DEPTH}`);
	for (const role of CODEX_AGENT_ROLES) {
		lines.push('');
		lines.push(`[agents.${role}]`);
		lines.push(`description = ${tomlString(codexRoleDescription(codex, role))}`);
		lines.push(`model = ${tomlString(codex.tiers[neutral.roles[role].tier])}`);
		lines.push(`model_reasoning_effort = ${tomlString(codex.effort[neutral.roles[role].effort])}`);
		lines.push(`config_file = "./agents/${role}.toml"`);
	}
	return `${lines.join('\n')}\n`;
}

function listSkillsAsAlternatives(skills) {
	const quoted = skills.map((skill) => `\`${skill}\``);
	if (quoted.length <= 1) return quoted.join('');
	return `${quoted.slice(0, -1).join(', ')} or ${quoted[quoted.length - 1]}`;
}

function renderCodexAppendix(role, neutral, appendices) {
	const skills = neutral.roles[role].skills ?? [];
	return renderRoleBody(appendices[role], { '{{role-skills}}': listSkillsAsAlternatives(skills) });
}

function buildCodexRoleBody(role, neutral, roots, binding, slots) {
	const body = renderRole(roots.core, `${ROLE_SOURCES_DIR}/${role}.md`, binding, CODEX_ROLE_TOKENS, slots);
	const skills = neutral.roles[role].skills ?? [];
	return appendProjectSkills(body, renderProjectSkillsSection(roots, skills, CODEX_SKILLS_DIR, binding));
}

function buildCodexAgentToml(role, neutral, codex, roots, binding, appendices, slots) {
	const model = codex.tiers[neutral.roles[role].tier];
	const effort = codex.effort[neutral.roles[role].effort];
	const lines = [];
	const sandboxMode = CODEX_READ_ONLY_ROLES.includes(role) ? CODEX_READ_ONLY_SANDBOX_MODE : CODEX_SANDBOX_MODE;
	lines.push(`description = ${tomlString(codexRoleDescription(codex, role))}`);
	lines.push(`model = ${tomlString(model)}`);
	lines.push(`model_reasoning_effort = ${tomlString(effort)}`);
	lines.push(`sandbox_mode = ${tomlString(sandboxMode)}`);
	if (role !== CODEX_MAIN_AGENT) {
		const body = buildCodexRoleBody(role, neutral, roots, binding, slots);
		const instructions = composeRoleInstructions(body, renderCodexAppendix(role, neutral, appendices));
		lines.push(`developer_instructions = ${tomlMultiline(instructions)}`);
	}
	return `${lines.join('\n')}\n`;
}

export function buildCodexManifest(projectRoot, binding = loadProjectBinding(projectRoot), coreRoot = PACKAGE_ROOT) {
	const roots = sourceRoots(projectRoot, coreRoot);
	const { neutral, overrides } = loadRegistry(roots);
	const codex = readProvider(roots, 'codex', overrides);
	const appendices = renderCodexRoleAppendices(binding);
	const files = [];

	files.push({
		path: '.codex/config.toml',
		content: Buffer.from(buildCodexConfig(neutral, codex), 'utf8'),
	});

	for (const role of CODEX_AGENT_ROLES) {
		files.push({
			path: `.codex/agents/${role}.toml`,
			content: Buffer.from(buildCodexAgentToml(role, neutral, codex, roots, binding, appendices, overrides.slots), 'utf8'),
		});
	}

	const leaderBody = buildCodexRoleBody(CODEX_MAIN_AGENT, neutral, roots, binding, overrides.slots);
	files.push({
		path: '.codex/agents/leader.md',
		content: Buffer.from(composeRoleInstructions(leaderBody, appendices.leader), 'utf8'),
	});

	files.push(...buildModeFiles(coreRoot, binding, CODEX_ROLE_TOKENS, CODEX_MODES_DIR, overrides.slots));

	files.push({
		path: '.codex/hooks.json',
		content: Buffer.from(CODEX_HOOKS_JSON, 'utf8'),
	});

	const dispatch = readText(path.join(coreRoot, CODEX_DISPATCH_SOURCE));
	assertCodexDispatchRunsGlobalHooks(readGlobalHooks(neutral, coreRoot), dispatch);
	files.push({
		path: '.codex/hooks/dispatch.sh',
		content: Buffer.from(dispatchWithRoleHooks(dispatch, overrides.roles), 'utf8'),
		mode: CODEX_EXECUTABLE_MODE,
	});

	const codexSkillTokens = skillTokens(codex, CODEX_ROLE_TOKENS);
	for (const skill of listGeneratedSkills(roots, binding)) {
		files.push(...buildSkillFiles(skill, CODEX_SKILLS_DIR, codexSkillTokens, binding, overrides.slots));
	}

	files.push({
		path: 'AGENTS.md',
		content: Buffer.from(renderCodexAgentsAppendix(binding) + renderInstructions(coreRoot, binding, overrides.slots), 'utf8'),
	});

	for (const { id, file } of agentsFiles(binding)) {
		files.push({
			path: file,
			content: Buffer.from(stripFrontmatter(renderRule(projectRoot, id, binding)), 'utf8'),
		});
	}

	files.push({
		path: '.gitignore',
		content: Buffer.from(applyGitignore(readOptionalText(path.join(projectRoot, '.gitignore'))), 'utf8'),
	});

	return {
		files,
		deletions: [],
		managedDirs: ['.codex/agents', CODEX_MODES_DIR, '.codex/hooks', '.codex/skills'],
	};
}

export function buildClaudeManifest(projectRoot, binding = loadProjectBinding(projectRoot), coreRoot = PACKAGE_ROOT) {
	const roots = sourceRoots(projectRoot, coreRoot);
	const { neutral, overrides } = loadRegistry(roots);
	const claude = readProvider(roots, 'claude', overrides);
	const ruleApps = ruleAppsFromBinding(binding);
	const files = [];

	const builtinRoles = claude.builtin_roles ?? [];
	for (const role of AGENT_ROLES) {
		if (builtinRoles.includes(role)) continue;
		const frontmatter = buildAgentFrontmatter(role, neutral.roles[role], claude);
		const body = renderRole(coreRoot, `${ROLE_SOURCES_DIR}/${role}.md`, binding, CLAUDE_ROLE_TOKENS, overrides.slots);
		const skillsSection = renderProjectSkillsSection(roots, neutral.roles[role].skills ?? [], CLAUDE_SKILLS_DIR, binding);
		files.push({
			path: `.claude/agents/${role}.md`,
			content: Buffer.from(frontmatter + appendProjectSkills(body, skillsSection), 'utf8'),
		});
	}

	files.push(...buildModeFiles(coreRoot, binding, CLAUDE_ROLE_TOKENS, CLAUDE_MODES_DIR, overrides.slots));

	const claudeSkillTokens = skillTokens(claude, CLAUDE_ROLE_TOKENS);
	for (const skill of listGeneratedSkills(roots, binding)) {
		files.push(...buildSkillFiles(skill, CLAUDE_SKILLS_DIR, claudeSkillTokens, binding, overrides.slots));
	}

	for (const app of ruleApps) {
		files.push({
			path: `.claude/rules/${app}.md`,
			content: Buffer.from(renderRule(projectRoot, app, binding), 'utf8'),
		});
	}

	files.push({
		path: '.claude/settings.json',
		content: Buffer.from(
			buildSettings(
				neutral.roles,
				{
					globalHooks: readGlobalHooks(neutral, coreRoot),
					postHooks: readGlobalPostHooks(neutral, coreRoot),
					sessionHooks: readGlobalSessionHooks(neutral, coreRoot),
					startHooks: readGlobalStartHooks(neutral, coreRoot),
				},
				claude,
			),
			'utf8',
		),
	});

	files.push({
		path: 'CLAUDE.md',
		content: Buffer.from(renderClaudeInstructionsAppendix(binding) + renderInstructions(coreRoot, binding, overrides.slots), 'utf8'),
	});

	files.push({
		path: '.gitattributes',
		content: Buffer.from(applyGitattributes(readOptionalText(path.join(projectRoot, '.gitattributes')), agentsFiles(binding)), 'utf8'),
	});

	return {
		files,
		deletions: ['.claude/commands', '.claude/hooks'],
		managedDirs: ['.claude/agents', CLAUDE_MODES_DIR, '.claude/skills', '.claude/rules'],
	};
}

const VENDORED_HOOK_MODE = 0o755;

function projectHookFiles(roots) {
	return listHooks(roots)
		.filter((hook) => hook.origin === 'project')
		.map((hook) => ({
			path: `${RUNTIME_HOOKS_DIR}/${hook.name}.sh`,
			content: fs.readFileSync(hook.file),
			mode: VENDORED_HOOK_MODE,
		}));
}

function releaseTagOf(coreRoot) {
	const manifest = JSON.parse(fs.readFileSync(path.join(coreRoot, 'package.json'), 'utf8'));
	return `${RELEASE_TAG_PREFIX}${manifest.version}`;
}

export function buildRuntimeManifest(roots) {
	const hooks = readDirFiles(path.join(roots.core, 'hooks'), RUNTIME_HOOKS_DIR);
	const sources = [
		...RUNTIME_SCRIPTS.map((name) => [name, path.join(roots.core, RUNTIME_BUNDLES_DIR, name)]),
		[MODEL_PRICES_FILE, path.join(roots.core, 'scripts', MODEL_PRICES_FILE)],
		[MIT_NOTICE_FILE, path.join(roots.core, MIT_NOTICE_FILE)],
	];
	const scripts = sources.map(([name, source]) => ({ path: `${RUNTIME_SCRIPTS_DIR}/${name}`, content: fs.readFileSync(source) }));
	const version = { path: RUNTIME_VERSION_FILE, content: Buffer.from(`${releaseTagOf(roots.core)}\n`, 'utf8') };
	return { files: [...hooks, ...projectHookFiles(roots), ...scripts, version], deletions: [], managedDirs: [RUNTIME_DIR] };
}

const OPENSPEC_CONFIG_OUTPUT = 'openspec/config.yaml';

export function buildManifest(projectRoot, coreRoot = PACKAGE_ROOT) {
	const roots = sourceRoots(projectRoot, coreRoot);
	assertNoNameCollisions(roots);
	const binding = loadProjectBinding(projectRoot);
	const claude = buildClaudeManifest(projectRoot, binding, coreRoot);
	const codex = buildCodexManifest(projectRoot, binding, coreRoot);
	const runtime = buildRuntimeManifest(roots);
	const openspecConfig = { path: OPENSPEC_CONFIG_OUTPUT, content: Buffer.from(renderOpenspecConfig(binding), 'utf8') };
	return {
		files: [...claude.files, ...codex.files, ...runtime.files, openspecConfig],
		deletions: [...claude.deletions, ...codex.deletions],
		managedDirs: [...claude.managedDirs, ...codex.managedDirs, ...runtime.managedDirs],
	};
}

export function writeManifest(targetRoot, manifest) {
	for (const relDir of [...manifest.deletions, ...manifest.managedDirs]) {
		fs.rmSync(path.join(targetRoot, relDir), { recursive: true, force: true });
	}
	for (const file of manifest.files) {
		const abs = path.join(targetRoot, file.path);
		fs.mkdirSync(path.dirname(abs), { recursive: true });
		fs.writeFileSync(abs, file.content);
		if (file.mode !== undefined) fs.chmodSync(abs, file.mode);
	}
}

export function checkManifest(targetRoot, manifest) {
	const problems = [];
	for (const file of manifest.files) {
		const abs = path.join(targetRoot, file.path);
		if (!fs.existsSync(abs)) {
			problems.push(`missing: ${file.path}`);
			continue;
		}
		if (!fs.readFileSync(abs).equals(file.content)) {
			problems.push(`differs: ${file.path}`);
		}
	}
	for (const relDir of manifest.deletions) {
		if (fs.existsSync(path.join(targetRoot, relDir))) {
			problems.push(`not retired: ${relDir}`);
		}
	}
	const expected = new Set(manifest.files.map((file) => file.path));
	for (const relDir of manifest.managedDirs) {
		const absDir = path.join(targetRoot, relDir);
		if (!fs.existsSync(absDir)) continue;
		for (const entry of readDirFiles(absDir, relDir)) {
			if (!expected.has(entry.path)) problems.push(`stale: ${entry.path}`);
		}
	}
	return problems;
}

