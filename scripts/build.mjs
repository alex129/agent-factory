import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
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

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

export function getRepoRoot() {
	return path.resolve(SCRIPT_DIR, '..', '..');
}

const EXTERNAL_SKILLS = ['terraform-specialist', 'vercel-react-best-practices'];

const REVIEW_PANEL_ROLES = ['reviewer-correctness', 'reviewer-conventions', 'reviewer-security', 'reviewer-tests', 'finding-verifier'];

const AGENT_ROLES = ['leader', 'implementer', 'test-writer', 'reviewer', ...REVIEW_PANEL_ROLES, 'curator', 'revert-planner'];

const CLAUDE_SKILLS_DIR = '.claude/skills';
const CODEX_SKILLS_DIR = '.codex/skills';
const CLAUDE_MODES_DIR = '.claude/agent-modes';
const CODEX_MODES_DIR = '.codex/agent-modes';
const MODE_SOURCES_DIR = 'modes';

const CLAUDE_ROLE_TOKENS = {
	'{{explore}}': 'Explore',
	'{{agents-dir}}': '.claude/agents',
	'{{skills-dir}}': CLAUDE_SKILLS_DIR,
	'{{modes-dir}}': CLAUDE_MODES_DIR,
	'{{continue-agent}}': "`SendMessage` addressed to that agent's id (the id returned when you launched it)",
};

const CODEX_ROLE_TOKENS = {
	'{{explore}}': 'explore',
	'{{agents-dir}}': '.codex/agents',
	'{{skills-dir}}': CODEX_SKILLS_DIR,
	'{{modes-dir}}': CODEX_MODES_DIR,
	'{{continue-agent}}': '`followup_task` addressed to that same agent',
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
			if (hasIncludeLine(included)) throw new Error(`nested include: harness/roles/${name}.md contains an include line`);
			return included.replace(/^\n+/, '').replace(/\s+$/, '');
		})
		.join('\n');
}

export function roleIncludeReader(rolesDir) {
	return (name) => {
		const file = path.join(rolesDir, `${name}.md`);
		if (!fs.existsSync(file)) throw new Error(`unknown include "${name}": harness/roles/${name}.md does not exist`);
		return fs.readFileSync(file, 'utf8');
	};
}

function readRoleBody(harnessDir, role) {
	const rolesDir = path.join(harnessDir, 'roles');
	return resolveRoleIncludes(fs.readFileSync(path.join(rolesDir, `${role}.md`), 'utf8'), roleIncludeReader(rolesDir));
}

function renderProjectText(text, binding, file) {
	return renderProjectTokens(renderProjectBlocks(text, binding, PROJECT_BLOCK_RENDERERS, file), binding, file);
}

const INLINE_INCLUDE_TOKEN = /\{\{include:[a-z0-9-]+\}\}/g;

function renderRole(harnessDir, role, binding, providerTokens) {
	const file = `harness/roles/${role}.md`;
	const rendered = renderRoleBody(renderProjectText(readRoleBody(harnessDir, role), binding, file), providerTokens);
	assertTokensResolved(rendered.replace(INLINE_INCLUDE_TOKEN, ''), file);
	return rendered;
}

function buildModeFiles(harnessDir, binding, providerTokens, modesDir) {
	const sourcesDir = path.join(harnessDir, 'roles', MODE_SOURCES_DIR);
	if (!fs.existsSync(sourcesDir)) return [];
	return readDirFiles(sourcesDir, MODE_SOURCES_DIR)
		.filter((entry) => entry.path.endsWith('.md'))
		.map((entry) => ({
			path: `${modesDir}${entry.path.slice(MODE_SOURCES_DIR.length)}`,
			content: Buffer.from(renderRole(harnessDir, entry.path.slice(0, -'.md'.length), binding, providerTokens), 'utf8'),
		}));
}

function skillTokens(provider, roleTokens) {
	const skill = {
		'{{attribution}}': provider.attribution,
		'{{agent_name}}': provider.agent_name,
	};
	return { skill, process: { ...roleTokens, ...skill } };
}

function renderSkillText(entry, name, tokens, binding) {
	const text = entry.content.toString('utf8');
	if (!PROCESS_SKILLS.includes(name)) return renderRoleBody(text, tokens.skill);
	const rendered = renderRoleBody(renderProjectText(text, binding, entry.path), tokens.process);
	assertTokensResolved(rendered, entry.path);
	return rendered;
}

function buildSkillFiles(skillsRoot, name, outputDir, tokens, binding) {
	const sourceDir = `.agents/skills/${name}`;
	return readDirFiles(path.join(skillsRoot, name), sourceDir).map((entry) => ({
		path: `${outputDir}/${name}${entry.path.slice(sourceDir.length)}`,
		content: Buffer.from(renderSkillText(entry, name, tokens, binding), 'utf8'),
	}));
}

function listGeneratedSkills(skillsRoot) {
	return fs
		.readdirSync(skillsRoot)
		.filter((name) => fs.statSync(path.join(skillsRoot, name)).isDirectory() && !EXTERNAL_SKILLS.includes(name))
		.sort();
}

function renderInstructions(harnessDir, binding) {
	return renderProjectText(readText(path.join(harnessDir, 'instructions.md')), binding, 'harness/instructions.md');
}

function renderRule(harnessDir, app, binding) {
	return renderProjectText(readText(path.join(harnessDir, 'rules', `${app}.md`)), binding, `harness/rules/${app}.md`);
}

const SETTINGS_PLANS_DIRECTORY = '.claude/plans';
const SETTINGS_MAIN_AGENT = 'leader';

function productLine(binding) {
	return `${binding.product.name}: ${binding.product.description}`;
}

export function renderClaudeInstructionsAppendix(binding) {
	return `# CLAUDE.md

${productLine(binding)}

## Rol obligatorio: leader

En este repositorio actúas siempre como el agente \`leader\`.

`;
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
];

export const HARNESS_ENVIRONMENT = {
	id: HARNESS_ENVIRONMENT_ID,
	label: 'Harness',
	docs: { path: 'docs/harness/', read_in_full: ['README.md'] },
	skills: [
		{ topic: 'artifact work (proposal, design, specs, tasks)', names: ['openspec-propose', 'openspec-explore'] },
		{ topic: 'light proposal audit of the spec flow (leader only)', names: ['openspec-audit-proposal'] },
	],
	test_command: 'pnpm harness:build && pnpm harness:check && pnpm harness:test',
	batch: {
		green_batches: 'one per coherent area',
		strategy:
			"Harness prose: green batches → review panel (no red rows, no close); harness code (hook or script code): red rows in that code's `scripts/harness/*.test.mjs` → one batch per `## N. Harness: <area>` area → close",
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

function environmentsWithHarness(binding) {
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

export function renderTestCommandsBlock(binding) {
	const rows = binding.test_commands.map(({ label, command }) => `| ${label} | \`${command}\` |`);
	return [...TEST_COMMANDS_HEADER, ...rows].join('\n');
}

export const PROJECT_BLOCK_RENDERERS = {
	'environment-config': renderEnvironmentConfigBlock,
	'batch-strategies': renderBatchStrategiesBlock,
	'test-commands': renderTestCommandsBlock,
	'report-summary-template': bindingTextBlock('reports.templates.summary'),
	'report-follow-up-template': bindingTextBlock('reports.templates.follow_up'),
	'openspec-environments': renderOpenspecEnvironmentsBlock,
	'environment-paths': renderEnvironmentPathsBlock,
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

const GITATTRIBUTES_BEGIN = '# BEGIN harness-generated (managed by scripts/harness/build.mjs)';
const GITATTRIBUTES_END = '# END harness-generated';

function gitattributesEntries(ruleApps) {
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
		...ruleApps.map((app) => `apps/${app}/AGENTS.md linguist-generated=true`),
		`${OPENSPEC_CONFIG_OUTPUT} linguist-generated=true`,
	];
}

const GITIGNORE_BEGIN = '# BEGIN harness-generated (managed by scripts/harness/build.mjs)';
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

export function escapeRegExp(value) {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function readDirFiles(absDir, relBase) {
	const entries = [];
	for (const name of fs.readdirSync(absDir).sort()) {
		const abs = path.join(absDir, name);
		const rel = path.posix.join(relBase, name);
		if (fs.statSync(abs).isDirectory()) {
			entries.push(...readDirFiles(abs, rel));
		} else {
			entries.push({ path: rel, content: fs.readFileSync(abs) });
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
	'Registered for your role in `harness/roles.yaml`; none is preloaded. Read a `SKILL.md` in full when the `## Skills` section of your context digest lists it or your protocol above tells you to; do not load the others.';
const PROJECT_SKILLS_NONE = 'None registered for this role in `harness/roles.yaml`.';

function readSkillDescription(repoRoot, name, binding) {
	const skillFile = path.join(repoRoot, '.agents', 'skills', name, 'SKILL.md');
	if (!fs.existsSync(skillFile)) {
		throw new Error(`harness/roles.yaml registers skill "${name}" but .agents/skills/${name}/SKILL.md does not exist`);
	}
	const relPath = `.agents/skills/${name}/SKILL.md`;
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

function renderProjectSkillsSection(repoRoot, skills, skillsDir, binding) {
	if (skills.length === 0) return `${PROJECT_SKILLS_HEADING}\n\n${PROJECT_SKILLS_NONE}\n`;
	const lines = skills.map((name) => `- \`${name}\` — ${readSkillDescription(repoRoot, name, binding)} — \`${skillsDir}/${name}/SKILL.md\``);
	return `${PROJECT_SKILLS_HEADING}\n\n${PROJECT_SKILLS_INTRO}\n\n${lines.join('\n')}\n`;
}

function appendProjectSkills(body, section) {
	return `${body.replace(/\s+$/, '')}\n\n${section}`;
}

function readHookList(neutral, repoRoot, key, label) {
	const hooks = neutral[key] ?? [];
	if (!Array.isArray(hooks) || hooks.some((name) => typeof name !== 'string' || name.trim() === '')) {
		throw new Error(`harness/roles.yaml \`${key}\` must be a list of hook names`);
	}
	for (const name of hooks) {
		if (!fs.existsSync(path.join(repoRoot, 'harness', 'hooks', `${name}.sh`))) {
			throw new Error(`harness/roles.yaml lists ${label} "${name}" but harness/hooks/${name}.sh does not exist`);
		}
	}
	return hooks;
}

const readGlobalHooks = (neutral, repoRoot) => readHookList(neutral, repoRoot, 'global_hooks', 'global hook');

const readGlobalPostHooks = (neutral, repoRoot) => readHookList(neutral, repoRoot, 'global_post_hooks', 'global post hook');

const CODEX_DISPATCH_SOURCE = 'harness/hooks/codex-dispatch.sh';
const CODEX_DISPATCH_CASE = /^\s*case\s/m;

function codexDispatchRunsHook(dispatch, name) {
	const caseStart = dispatch.search(CODEX_DISPATCH_CASE);
	const beforeCase = caseStart < 0 ? dispatch : dispatch.slice(0, caseStart);
	const hookLine = new RegExp(`^\\s*(?:[A-Za-z_]\\w*=\\S*\\s+)*run_hook\\s+${escapeRegExp(name)}\\.sh\\s*$`, 'm');
	return hookLine.test(beforeCase);
}

function assertCodexDispatchRunsGlobalHooks(globalHooks, dispatch) {
	for (const name of globalHooks) {
		if (!codexDispatchRunsHook(dispatch, name)) {
			throw new Error(
				`harness/roles.yaml lists global hook "${name}" but ${CODEX_DISPATCH_SOURCE} (codex-dispatch) does not run \`run_hook ${name}.sh\` before its \`case\``,
			);
		}
	}
}

const readGlobalSessionHooks = (neutral, repoRoot) => readHookList(neutral, repoRoot, 'global_session_hooks', 'global session hook');

const readGlobalStartHooks = (neutral, repoRoot) => readHookList(neutral, repoRoot, 'global_start_hooks', 'global start hook');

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
		throw new Error('harness/providers/claude.yaml `env` must be a mapping of variable names to string values');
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

function applyGitattributes(current, ruleApps) {
	const marker = new RegExp(`\\n?${escapeRegExp(GITATTRIBUTES_BEGIN)}[\\s\\S]*?${escapeRegExp(GITATTRIBUTES_END)}\\n?`);
	let base = current.replace(marker, '');
	if (!base.endsWith('\n')) base += '\n';
	const block = `${[GITATTRIBUTES_BEGIN, ...gitattributesEntries(ruleApps), GITATTRIBUTES_END].join('\n')}\n`;
	return `${base}\n${block}`;
}

function applyGitignore(current) {
	const marker = new RegExp(`\\n?${escapeRegExp(GITIGNORE_BEGIN)}[\\s\\S]*?${escapeRegExp(GITIGNORE_END)}\\n?`);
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
		'Orchestrator. Reads the Linear task, detects the environment, plans batches, delegates to implementer and reviewer, and never writes code directly.',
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
		"Security lens of the review panel: reviews every block that touches backend, with every touched environment's digest, for tenant isolation, authorization, input bounds, raw queries, secrets, webhooks and outbound calls, and personal data; never edits code, never runs verification.",
	'reviewer-tests':
		'Tests lens of the review panel: maps criteria to tests across every touched environment and flags missing coverage, tests that cannot fail, test smells, unstable tests and missing UI evidence; never edits code, never runs verification.',
	'finding-verifier':
		'Read-only verifier of the review panel: takes one consolidated CRITICAL finding, assumes it is false, traces the code and replies CONFIRMED, REFUTED or UNPROVEN with file:line proof; never edits code, never runs anything.',
	curator:
		'Queues the generalizable learnings of an APPROVED block as openspec/learnings/pending/<issue>.md with their proposed destination (conventions or skill); the nightly learnings-curator routine applies them. Launched by the leader once per APPROVED round. NEVER edits docs or skills, NEVER writes code, NEVER asks questions, NEVER runs verification.',
	'revert-planner':
		'Assesses how reversible the database migrations a block or pull request adds or modifies are (🟢/🟡/🔴) and writes the Spanish Rollback section the leader copies into its final result and the PR body. Launched by the leader only when migration folders are added or modified. Writes only openspec/progress/revert_<change>.md; NEVER edits code or migrations, NEVER asks questions, NEVER runs verification, NEVER blocks.',
	explore:
		'Read-only broad exploration. Answers a focused question at a stated breadth with file:line citations; never writes source, never runs verification.',
};

function sourceRootsList(binding) {
	return binding.code_roots.map((root) => `\`${root}\``).join(', ');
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

- You are spawned by the leader with \`agent_type = "implementer"\`. Write files with \`apply_patch\`. A PreToolUse hook allows only two scoped checks, each with exactly one \`--filter <pkg>\`: \`pnpm --filter <pkg> exec vitest run [--project=unit] <test-file-path>…\`, where every path is a \`.test.*\`/\`.spec.*\` file (not a directory, not under \`integration/\` or \`e2e/\`), and \`pnpm --filter <pkg> ts-check\`. It blocks every other verification command: the root \`pnpm ts-check\`, package \`test\`/\`test:*\` scripts in any spelling, integration suites, \`e2e\`, \`node_modules/.bin/*\` runners and any unscoped run. Scoped checks are feedback for you; the leader runs the full verification gate. In a \`## N. Harness: <area>\` batch you may also run \`pnpm harness:build\`, \`pnpm harness:check\` and \`pnpm harness:test\`: a harness red row runs only through \`pnpm harness:test\`, so that is how a harness green batch runs its red rows. In a green batch the scoped vitest paths are the red files the leader lists: run them, never edit them.
- In a contract batch (the leader's prompt says \`contract batch\`), follow the contract mode file \`${CODEX_MODES_DIR}/implementer/contract.md\`: signatures, stubs throwing \`new Error('not implemented: <Symbol>')\`, DI registrations, routes with their guards replying 501 and empty components with their \`data-testid\`s, no business rule; \`pnpm --filter <pkg> ts-check\` must pass before you reply.
- On a high-risk batch you reply \`intent -> <path>\` and stop; the leader continues you with \`followup_task\` carrying \`OK\` or a correction, and you then proceed and reply \`done\` or \`blocked\`.
- In an artifact batch (the leader's prompt says \`artifact batch\`), follow the artifact mode file \`${CODEX_MODES_DIR}/implementer/artifact.md\`: write with \`apply_patch\` only under \`openspec/changes/<change>/\` and your report under \`openspec/progress/\`, never code, tests or any other path. There you may also run \`openspec status --change <change> --json\`, \`openspec instructions <artifact> --change <change> --json\` and \`openspec validate <change> --strict\`, and you run \`openspec validate <change> --strict\` before replying \`done -> <path>\` or \`blocked -> <path>\`.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. \`apply_patch\` is the edit tool.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read the \`SKILL.md\` file directly. MCP tool ids match the skills when you name your own connectors ${namedConnectors(binding)}.`,
		'test-writer': `## Platform notes (Codex)

- You are spawned by the leader with \`agent_type = "test-writer"\` in the mode its \`Mode:\` line names: red (unit tests only, after the contract batch and before the green batches), close (integration, e2e, UI evidence and remaining coverage, after them), restore or fix round. Write files with \`apply_patch\`; in restore mode read each recorded red file with \`git cat-file -p <blob-id>\` and check it with \`git hash-object <file>\`. A PreToolUse hook allows only scoped runs of explicit test files, each with exactly one \`--filter <pkg>\` and no chaining: \`pnpm --filter <pkg> exec playwright test [--retries=0] e2e/…/<flow>.integration.test.ts…\`, \`pnpm --filter <pkg> exec vitest run --config vitest.config.integration.mts [--retry=0] tests/integration/…/<name>.integration.test.ts…\`, the implementer's unit shapes and \`pnpm --filter <pkg> ts-check\`. Whole suites, directories, shards and package test/e2e scripts are blocked. On a harness test task you may also run \`pnpm harness:test\`.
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

- You are spawned by the leader with \`agent_type = "curator"\`, once per \`APPROVED\` block. Write with \`apply_patch\` only your learnings queue file \`openspec/learnings/pending/<issue>.md\` and your report under \`openspec/progress/\`: a PreToolUse hook blocks \`apply_patch\` and shell writes to every other path (docs, skills and \`harness/roles.yaml\` included), and blocks every verification command, \`pnpm harness:build\` included.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.`,
		'revert-planner': `## Platform notes (Codex)

- You are spawned by the leader with \`agent_type = "revert-planner"\`, only when the block or pull request adds or modifies migration folders under \`${binding.migrations.folder}\`. Write with \`apply_patch\` only your report \`openspec/progress/revert_<change>.md\`: a PreToolUse hook blocks \`apply_patch\` and shell writes to every other path, and blocks every verification command, \`pnpm harness:build\` included.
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
		lines.push(`description = ${tomlString(CODEX_ROLE_DESCRIPTIONS[role])}`);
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

function buildCodexRoleBody(role, neutral, repoRoot, binding) {
	const harnessDir = path.join(repoRoot, 'harness');
	const body = renderRole(harnessDir, role, binding, CODEX_ROLE_TOKENS);
	const skills = neutral.roles[role].skills ?? [];
	return appendProjectSkills(body, renderProjectSkillsSection(repoRoot, skills, CODEX_SKILLS_DIR, binding));
}

function buildCodexAgentToml(role, neutral, codex, repoRoot, binding, appendices) {
	const model = codex.tiers[neutral.roles[role].tier];
	const effort = codex.effort[neutral.roles[role].effort];
	const lines = [];
	const sandboxMode = CODEX_READ_ONLY_ROLES.includes(role) ? CODEX_READ_ONLY_SANDBOX_MODE : CODEX_SANDBOX_MODE;
	lines.push(`description = ${tomlString(CODEX_ROLE_DESCRIPTIONS[role])}`);
	lines.push(`model = ${tomlString(model)}`);
	lines.push(`model_reasoning_effort = ${tomlString(effort)}`);
	lines.push(`sandbox_mode = ${tomlString(sandboxMode)}`);
	if (role !== CODEX_MAIN_AGENT) {
		const body = buildCodexRoleBody(role, neutral, repoRoot, binding);
		const instructions = composeRoleInstructions(body, renderCodexAppendix(role, neutral, appendices));
		lines.push(`developer_instructions = ${tomlMultiline(instructions)}`);
	}
	return `${lines.join('\n')}\n`;
}

export function buildCodexManifest(repoRoot, binding = loadProjectBinding(repoRoot)) {
	const harnessDir = path.join(repoRoot, 'harness');
	const neutral = parseYaml(readText(path.join(harnessDir, 'roles.yaml')));
	const codex = parseYaml(readText(path.join(harnessDir, 'providers', 'codex.yaml')));
	const appendices = renderCodexRoleAppendices(binding);
	const files = [];

	files.push({
		path: '.codex/config.toml',
		content: Buffer.from(buildCodexConfig(neutral, codex), 'utf8'),
	});

	for (const role of CODEX_AGENT_ROLES) {
		files.push({
			path: `.codex/agents/${role}.toml`,
			content: Buffer.from(buildCodexAgentToml(role, neutral, codex, repoRoot, binding, appendices), 'utf8'),
		});
	}

	const leaderBody = buildCodexRoleBody(CODEX_MAIN_AGENT, neutral, repoRoot, binding);
	files.push({
		path: '.codex/agents/leader.md',
		content: Buffer.from(composeRoleInstructions(leaderBody, appendices.leader), 'utf8'),
	});

	files.push(...buildModeFiles(harnessDir, binding, CODEX_ROLE_TOKENS, CODEX_MODES_DIR));

	files.push({
		path: '.codex/hooks.json',
		content: Buffer.from(CODEX_HOOKS_JSON, 'utf8'),
	});

	const dispatch = readText(path.join(harnessDir, 'hooks', 'codex-dispatch.sh'));
	assertCodexDispatchRunsGlobalHooks(readGlobalHooks(neutral, repoRoot), dispatch);
	files.push({
		path: '.codex/hooks/dispatch.sh',
		content: Buffer.from(dispatch, 'utf8'),
		mode: CODEX_EXECUTABLE_MODE,
	});

	const skillsRoot = path.join(repoRoot, '.agents', 'skills');
	const codexSkillTokens = skillTokens(codex, CODEX_ROLE_TOKENS);
	for (const name of listGeneratedSkills(skillsRoot)) {
		files.push(...buildSkillFiles(skillsRoot, name, CODEX_SKILLS_DIR, codexSkillTokens, binding));
	}

	files.push({
		path: 'AGENTS.md',
		content: Buffer.from(renderCodexAgentsAppendix(binding) + renderInstructions(harnessDir, binding), 'utf8'),
	});

	for (const app of ruleAppsFromBinding(binding)) {
		files.push({
			path: `apps/${app}/AGENTS.md`,
			content: Buffer.from(stripFrontmatter(renderRule(harnessDir, app, binding)), 'utf8'),
		});
	}

	files.push({
		path: '.gitignore',
		content: Buffer.from(applyGitignore(readText(path.join(repoRoot, '.gitignore'))), 'utf8'),
	});

	return {
		files,
		deletions: [],
		managedDirs: ['.codex/agents', CODEX_MODES_DIR, '.codex/hooks', '.codex/skills'],
	};
}

export function buildClaudeManifest(repoRoot, binding = loadProjectBinding(repoRoot)) {
	const harnessDir = path.join(repoRoot, 'harness');
	const neutral = parseYaml(readText(path.join(harnessDir, 'roles.yaml')));
	const claude = parseYaml(readText(path.join(harnessDir, 'providers', 'claude.yaml')));
	const ruleApps = ruleAppsFromBinding(binding);
	const files = [];

	const builtinRoles = claude.builtin_roles ?? [];
	for (const role of AGENT_ROLES) {
		if (builtinRoles.includes(role)) continue;
		const frontmatter = buildAgentFrontmatter(role, neutral.roles[role], claude);
		const body = renderRole(harnessDir, role, binding, CLAUDE_ROLE_TOKENS);
		const skillsSection = renderProjectSkillsSection(repoRoot, neutral.roles[role].skills ?? [], CLAUDE_SKILLS_DIR, binding);
		files.push({
			path: `.claude/agents/${role}.md`,
			content: Buffer.from(frontmatter + appendProjectSkills(body, skillsSection), 'utf8'),
		});
	}

	files.push(...buildModeFiles(harnessDir, binding, CLAUDE_ROLE_TOKENS, CLAUDE_MODES_DIR));

	const skillsRoot = path.join(repoRoot, '.agents', 'skills');
	const claudeSkillTokens = skillTokens(claude, CLAUDE_ROLE_TOKENS);
	for (const name of listGeneratedSkills(skillsRoot)) {
		files.push(...buildSkillFiles(skillsRoot, name, CLAUDE_SKILLS_DIR, claudeSkillTokens, binding));
	}

	for (const app of ruleApps) {
		files.push({
			path: `.claude/rules/${app}.md`,
			content: Buffer.from(renderRule(harnessDir, app, binding), 'utf8'),
		});
	}

	files.push({
		path: '.claude/settings.json',
		content: Buffer.from(
			buildSettings(
				neutral.roles,
				{
					globalHooks: readGlobalHooks(neutral, repoRoot),
					postHooks: readGlobalPostHooks(neutral, repoRoot),
					sessionHooks: readGlobalSessionHooks(neutral, repoRoot),
					startHooks: readGlobalStartHooks(neutral, repoRoot),
				},
				claude,
			),
			'utf8',
		),
	});

	files.push({
		path: 'CLAUDE.md',
		content: Buffer.from(renderClaudeInstructionsAppendix(binding) + renderInstructions(harnessDir, binding), 'utf8'),
	});

	files.push({
		path: '.gitattributes',
		content: Buffer.from(applyGitattributes(readText(path.join(repoRoot, '.gitattributes')), ruleApps), 'utf8'),
	});

	return {
		files,
		deletions: ['.claude/commands', '.claude/hooks'],
		managedDirs: ['.claude/agents', CLAUDE_MODES_DIR, '.claude/skills', '.claude/rules'],
	};
}

const OPENSPEC_CONFIG_OUTPUT = 'openspec/config.yaml';

export function buildManifest(repoRoot) {
	const binding = loadProjectBinding(repoRoot);
	const claude = buildClaudeManifest(repoRoot, binding);
	const codex = buildCodexManifest(repoRoot, binding);
	const openspecConfig = { path: OPENSPEC_CONFIG_OUTPUT, content: Buffer.from(renderOpenspecConfig(binding), 'utf8') };
	return {
		files: [...claude.files, ...codex.files, openspecConfig],
		deletions: [...claude.deletions, ...codex.deletions],
		managedDirs: [...claude.managedDirs, ...codex.managedDirs],
	};
}

export function writeManifest(repoRoot, manifest) {
	for (const relDir of [...manifest.deletions, ...manifest.managedDirs]) {
		fs.rmSync(path.join(repoRoot, relDir), { recursive: true, force: true });
	}
	for (const file of manifest.files) {
		const abs = path.join(repoRoot, file.path);
		fs.mkdirSync(path.dirname(abs), { recursive: true });
		fs.writeFileSync(abs, file.content);
		if (file.mode !== undefined) fs.chmodSync(abs, file.mode);
	}
}

export function checkManifest(repoRoot, manifest) {
	const problems = [];
	for (const file of manifest.files) {
		const abs = path.join(repoRoot, file.path);
		if (!fs.existsSync(abs)) {
			problems.push(`missing: ${file.path}`);
			continue;
		}
		if (!fs.readFileSync(abs).equals(file.content)) {
			problems.push(`differs: ${file.path}`);
		}
	}
	for (const relDir of manifest.deletions) {
		if (fs.existsSync(path.join(repoRoot, relDir))) {
			problems.push(`not retired: ${relDir}`);
		}
	}
	const expected = new Set(manifest.files.map((file) => file.path));
	for (const relDir of manifest.managedDirs) {
		const absDir = path.join(repoRoot, relDir);
		if (!fs.existsSync(absDir)) continue;
		for (const entry of readDirFiles(absDir, relDir)) {
			if (!expected.has(entry.path)) problems.push(`stale: ${entry.path}`);
		}
	}
	return problems;
}

function isMain() {
	return process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
}

if (isMain()) {
	const repoRoot = getRepoRoot();
	const manifest = buildManifest(repoRoot);
	writeManifest(repoRoot, manifest);
	console.log(`harness:build -> ${manifest.files.length} files written, retired ${manifest.deletions.join(', ')}`);
}
