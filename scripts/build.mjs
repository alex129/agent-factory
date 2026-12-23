// biome-ignore lint/style/noExcessiveLinesPerFile: pre-existing: removed by the refactor issue
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { repositoryRoot } from '../hooks/lib/project-root.mjs';
import {
	assertTokensResolved,
	environmentsByTasksRank,
	findMissingProjectKeys,
	HARNESS_ENVIRONMENT_ID,
	HARNESS_ENVIRONMENT_PATHS,
	harnessCommandWithoutTest,
	loadProjectBinding,
	renderProjectBlocks,
	renderProjectSlots,
	renderProjectTokens,
	resolveProjectKey,
	retiredKeyHint,
} from './project-binding.mjs';
import { isMissingSkillLeftToCheck } from './check/security-skill.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

export function getRepoRoot() {
	return path.resolve(SCRIPT_DIR, '..', '..');
}

export const CORE_DIR_NAME = 'agent-factory';
export const INSTALLED_CORE_DIR = '.agent-factory/core';
export const CORE_MANIFEST_FILE = '.agent-factory/core.sha256';
const PROJECT_HOOKS_DIR = path.join('harness', 'hooks');
const PROJECT_SKILLS_DIR = path.join('.agents', 'skills');
const PROJECT_SLOTS_DIR = path.join('harness', 'slots');
const PROJECT_HOOK_PATH = '$CLAUDE_PROJECT_DIR/harness/hooks';
const PROJECT_HOOKS_ORIGIN = 'harness/project.yaml › hooks';
const HOOK_EXTENSION = '.sh';

export function coreDirOf(repoRoot) {
	const installed = path.join(repoRoot, INSTALLED_CORE_DIR);
	return fs.existsSync(installed) ? installed : path.join(repoRoot, CORE_DIR_NAME);
}

export function markdownFilesIn(dir) {
	return fs.existsSync(dir) ? readDirFiles(dir, '').filter((entry) => entry.path.endsWith('.md')) : [];
}

export function coreTextDirectories(rolesDir, skillsDir, join = path.join) {
	return [rolesDir, ...PROCESS_SKILLS.map((name) => join(skillsDir, name))];
}

function placeholderSources(repoRoot) {
	const coreDir = coreDirOf(repoRoot);
	const directories = [
		...coreTextDirectories(path.join(coreDir, 'roles'), path.join(coreDir, 'skills')),
		path.join(repoRoot, 'harness', 'rules'),
		path.join(repoRoot, PROJECT_SLOTS_DIR),
	];
	const instructions = path.join(repoRoot, 'harness', 'instructions.md');
	const files = [
		...directories.flatMap((dir) => markdownFilesIn(dir).map((entry) => path.join(dir, entry.path))),
		...(fs.existsSync(instructions) ? [instructions] : []),
	];
	return files.map((file) => ({ file: path.relative(repoRoot, file).split(path.sep).join('/'), text: fs.readFileSync(file, 'utf8') }));
}

export function checkBindingPlaceholders(repoRoot, binding) {
	return placeholderSources(repoRoot)
		.flatMap(({ file, text }) => findMissingProjectKeys(text, binding, file, PROJECT_BLOCK_RENDERERS))
		.map(({ file, key }) =>
			retiredKeyHint(key) === undefined
				? `${file}: cannot resolve {{project:${key}}}: add \`${key}\` to harness/project.yaml, or guard the line with {{project-if:${key}}}`
				: `${file}: cannot resolve {{project:${key}}}: \`${key}\` is ${retiredKeyHint(key)}`,
		);
}

function collisionError(kind, names) {
	return new Error(`${kind} name collision: ${names.join(', ')} exists in both the core and the project\nFix: rename the project ${kind}`);
}

export function assertNoSourceCollision(kind, coreNames, projectNames) {
	const shared = coreNames.filter((name) => projectNames.includes(name));
	if (shared.length > 0) throw collisionError(kind, shared);
}

function hookNamesIn(dir) {
	if (!fs.existsSync(dir)) return [];
	return fs
		.readdirSync(dir)
		.filter((file) => file.endsWith(HOOK_EXTENSION))
		.map((file) => file.slice(0, -HOOK_EXTENSION.length));
}

function skillNamesIn(dir) {
	if (!fs.existsSync(dir)) return [];
	return fs.readdirSync(dir).filter((name) => fs.existsSync(path.join(dir, name, 'SKILL.md')));
}

export function sourceCollisions(repoRoot) {
	const coreDir = coreDirOf(repoRoot);
	const kinds = [
		{ kind: 'skill', coreNames: skillNamesIn(path.join(coreDir, 'skills')), projectDir: PROJECT_SKILLS_DIR, namesIn: skillNamesIn, suffix: '' },
		{
			kind: 'hook',
			coreNames: hookNamesIn(path.join(coreDir, 'hooks')),
			projectDir: PROJECT_HOOKS_DIR,
			namesIn: hookNamesIn,
			suffix: HOOK_EXTENSION,
		},
	];
	return kinds.flatMap(({ kind, coreNames, projectDir, namesIn, suffix }) =>
		namesIn(path.join(repoRoot, projectDir))
			.filter((name) => coreNames.includes(name))
			.map((name) => ({ kind, name, path: path.join(projectDir, `${name}${suffix}`) })),
	);
}

function assertSourceRootsDisjoint(repoRoot) {
	const collisions = sourceCollisions(repoRoot);
	if (collisions.length === 0) return;
	const { kind } = collisions[0];
	throw collisionError(
		kind,
		collisions.filter((collision) => collision.kind === kind).map((collision) => collision.name),
	);
}

export function readCoreHashes(projectRoot) {
	const entries = readDirFiles(path.join(projectRoot, INSTALLED_CORE_DIR), '')
		.map((entry) => [entry.path, createHash('sha256').update(entry.content).digest('hex')])
		.sort(([first], [second]) => (first < second ? -1 : 1));
	return new Map(entries);
}

export function writeCoreManifest(projectRoot) {
	const lines = [...readCoreHashes(projectRoot)].map(([file, hash]) => `${hash}  ${file}`);
	fs.writeFileSync(path.join(projectRoot, CORE_MANIFEST_FILE), `${lines.join('\n')}\n`);
}

function skillRoots(repoRoot) {
	return [path.join(coreDirOf(repoRoot), 'skills'), path.join(repoRoot, PROJECT_SKILLS_DIR)];
}

function findSkillDir(roots, name) {
	return [roots].flat().find((root) => fs.existsSync(path.join(root, name, 'SKILL.md')));
}

function findSkillFile(repoRoot, name) {
	const root = findSkillDir(skillRoots(repoRoot), name);
	return root === undefined ? path.join(repoRoot, PROJECT_SKILLS_DIR, name, 'SKILL.md') : path.join(root, name, 'SKILL.md');
}

function hookNameOf(hook) {
	return hook.trim().split(/\s+/)[0];
}

function hookFileOf(repoRoot, projectHooks, name) {
	const dir = projectHooks.has(name) ? path.join(repoRoot, PROJECT_HOOKS_DIR) : path.join(coreDirOf(repoRoot), 'hooks');
	const file = path.join(dir, `${name}${HOOK_EXTENSION}`);
	return fs.existsSync(file) ? file : undefined;
}

function hookOrigin(projectHooks, name) {
	return projectHooks.has(name) ? PROJECT_HOOKS_ORIGIN : '.agent-factory/core/roles.yaml';
}

function hookDirLabel(projectHooks, name) {
	return projectHooks.has(name) ? 'harness/hooks' : `${INSTALLED_CORE_DIR}/hooks`;
}

function hookCommandPath(name, claude) {
	return claude.project_hooks?.has(name) ? PROJECT_HOOK_PATH : claude.hook_path;
}

function mergeHookList(core, project) {
	return core === undefined || Array.isArray(core) ? [...(core ?? []), ...(project ?? [])] : core;
}

function withProjectHooks(neutral, binding) {
	const declared = binding.hooks ?? {};
	const roleHooks = declared.roles ?? {};
	for (const role of Object.keys(roleHooks)) {
		if (neutral.roles[role] === undefined) throw new Error(`${PROJECT_HOOKS_ORIGIN} › roles names role "${role}", which roles.yaml does not declare`);
	}
	const projectHooks = new Set(
		[...(declared.global ?? []), ...(declared.session_start ?? []), ...(declared.stop ?? []), ...Object.values(roleHooks).flat()].map(hookNameOf),
	);
	const roles = Object.fromEntries(
		Object.entries(neutral.roles).map(([role, config]) => [role, { ...config, hooks: [...(config.hooks ?? []), ...(roleHooks[role] ?? [])] }]),
	);
	return {
		...neutral,
		roles,
		global_hooks: mergeHookList(neutral.global_hooks, declared.global),
		global_start_hooks: mergeHookList(neutral.global_start_hooks, declared.session_start),
		project_stop_hooks: mergeHookList(neutral.global_stop_hooks, declared.stop),
		project_global_hooks: declared.global ?? [],
		project_role_hooks: roleHooks,
		project_hooks: projectHooks,
	};
}

const REVIEW_PANEL_ROLES = ['reviewer', 'reviewer-security', 'design-reviewer', 'finding-verifier'];

const AGENT_ROLES = ['orchestrator', 'developer', ...REVIEW_PANEL_ROLES, 'proposal-reviewer', 'revert-planner', 'deliverer', 'verify-runner'];

const CLAUDE_SKILLS_DIR = '.claude/skills';
const CODEX_SKILLS_DIR = '.codex/skills';
const CLAUDE_MODES_DIR = '.claude/agent-modes';
const CODEX_MODES_DIR = '.codex/agent-modes';
const MODE_SOURCES_DIR = 'modes';

const CLAUDE_MODEL_ALIAS = /^claude-([a-z]+)-/;

const CLAUDE_EXPLORE = 'Explore';

const LAUNCHED_ROLES = [...AGENT_ROLES.filter((role) => role !== 'orchestrator'), 'explore'];

function claudeModelAlias(neutral, claude, role) {
	const slug = claude.tiers[neutral.roles[role].tier];
	const alias = slug?.match(CLAUDE_MODEL_ALIAS)?.[1];
	if (alias === undefined)
		throw new Error(`.agent-factory/core/providers/claude.yaml maps the ${role} tier to "${slug}", which names no Agent model alias`);
	return alias;
}

function claudeLaunchModels(neutral, claude) {
	return Object.fromEntries(LAUNCHED_ROLES.map((role) => [role, claudeModelAlias(neutral, claude, role)]));
}

const claudeExploreLaunch = (exploreModel) =>
	`an \`Agent\` call to the built-in \`${CLAUDE_EXPLORE}\` with \`model: "${exploreModel}"\` and \`run_in_background: false\`; that model is the explore role's \`roles.yaml\` tier (the built-in agent has no agent file and so no tier of its own: without that model it runs on the session model)`;

function claudeLaunchModelRule(launchModels) {
	const lines = LAUNCHED_ROLES.map((role) => `  - \`${role === 'explore' ? CLAUDE_EXPLORE : role}\`: \`model: "${launchModels[role]}"\``);
	const rule = `ALWAYS pass the \`Agent\` tool's \`model\` on every sub-agent launch, set to the launched role's alias below (its \`roles.yaml\` tier mapped through \`.agent-factory/core/providers/claude.yaml\` › \`tiers\`), and NEVER pass an effort override. \`${CLAUDE_EXPLORE}\` is launched with ${claudeExploreLaunch(launchModels.explore)}.`;
	return [rule, ...lines].join('\n');
}

const claudeRoleTokens = (launchModels) => ({
	'{{launch-model-rule}}': claudeLaunchModelRule(launchModels),
	'{{explore}}': CLAUDE_EXPLORE,
	'{{explore-launch}}': claudeExploreLaunch(launchModels.explore),
	'{{agents-dir}}': '.claude/agents',
	'{{skills-dir}}': CLAUDE_SKILLS_DIR,
	'{{modes-dir}}': CLAUDE_MODES_DIR,
	'{{continue-agent}}': "`SendMessage` addressed to that agent's id (the id returned when you launched it)",
	'{{foreground-launch}}': "an `Agent` call with its role's `model` (your role body › Rules) and `run_in_background: false`",
	'{{reuse-agent}}':
		'launch a fresh agent of the same role and environment in the foreground with its template, the `Digest: <path>` line and a handover (the report paths of the batches done, the files they changed, the Decisions that bear on its work), never a continuation: a `SendMessage` returns at once and its reply arrives only after you end your turn',
	'{{token-log}}':
		"Run `.agent-factory/core/hooks/start-otel-receiver.sh </dev/null` as a plain foreground command, never with the shell tool's background option; it starts nothing when this project's receiver already answers. Never pass `--no-tokens` to `init`.",
	'{{explicit-model}}':
		"For every sub-agent, pass its role's alias as the orchestrator's Rules list it (`.claude/agents/orchestrator.md` › Rules) as the Agent tool's `model`, never the frontmatter `model` of its agent file (a full model ID, which the Agent tool does not take). State in the run output the model of each role.",
});

const CODEX_EXPLORE_LAUNCH = '`spawn_agent` of the `explore` agent followed by `wait_agent` on it, on its `roles.yaml` tier with no model argument';

const CODEX_ROLE_TOKENS = {
	'{{launch-model-rule}}': `NEVER pass a \`model\`, tier or effort override when launching a sub-agent: every role runs on its \`roles.yaml\` tier. The one exception is \`explore\`, launched with ${CODEX_EXPLORE_LAUNCH}.`,
	'{{explore}}': 'explore',
	'{{explore-launch}}': CODEX_EXPLORE_LAUNCH,
	'{{agents-dir}}': '.codex/agents',
	'{{skills-dir}}': CODEX_SKILLS_DIR,
	'{{modes-dir}}': CODEX_MODES_DIR,
	'{{continue-agent}}': '`followup_task` addressed to that same agent',
	'{{foreground-launch}}': '`spawn_agent` followed by `wait_agent` on it',
	'{{reuse-agent}}':
		"continue it with `followup_task` addressed to that same agent and `wait_agent` for its reply, sending the next template's prompt and only the digest sections that changed, never the whole digest",
	'{{token-log}}':
		'This run has no telemetry: start no receiver and pass `--no-tokens` to `init`, which then creates no `tokens.md` (its tokens are null with the reason `Codex`).',
	'{{explicit-model}}':
		"For every sub-agent, read `.claude/agents/<role>.md` from the working tree and pass its frontmatter `model` as the Agent tool's `model` (definitions registered at session start may be stale). State in the run output the model of each role.",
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
			if (hasIncludeLine(included)) throw new Error(`nested include: .agent-factory/core/roles/${name}.md contains an include line`);
			return included.replace(/^\n+/, '').replace(/\s+$/, '');
		})
		.join('\n');
}

export function roleIncludeReader(rolesDir) {
	return (name) => {
		const file = path.join(rolesDir, `${name}.md`);
		if (!fs.existsSync(file)) throw new Error(`unknown include "${name}": .agent-factory/core/roles/${name}.md does not exist`);
		return fs.readFileSync(file, 'utf8');
	};
}

function readRoleBody(coreDir, role) {
	const rolesDir = path.join(coreDir, 'roles');
	return resolveRoleIncludes(fs.readFileSync(path.join(rolesDir, `${role}.md`), 'utf8'), roleIncludeReader(rolesDir));
}

function renderProjectText(text, binding, file, slotsDir) {
	const renderSlot = (slot, name) => renderProjectText(slot, binding, `harness/slots/${name}.md`);
	const withSlots = slotsDir === undefined ? text : renderProjectSlots(text, slotsDir, renderSlot);
	return renderProjectTokens(renderProjectBlocks(withSlots, binding, PROJECT_BLOCK_RENDERERS, file), binding, file);
}

const INLINE_INCLUDE_TOKEN = /\{\{include:[a-z0-9-]+\}\}/g;

// biome-ignore lint/complexity/useMaxParams: pre-existing: removed by the refactor issue
function renderRole(coreDir, role, binding, providerTokens, batch) {
	const file = `.agent-factory/core/roles/${role}.md`;
	const rendered = renderBatchText(
		renderRoleBody(renderProjectText(readRoleBody(coreDir, role), binding, file, batch.slotsDir), providerTokens),
		batch,
	);
	assertTokensResolved(rendered.replace(INLINE_INCLUDE_TOKEN, ''), file);
	return rendered;
}

// biome-ignore lint/complexity/useMaxParams: pre-existing: removed by the refactor issue
function buildModeFiles(coreDir, binding, providerTokens, modesDir, batch) {
	const sourcesDir = path.join(coreDir, 'roles', MODE_SOURCES_DIR);
	if (!fs.existsSync(sourcesDir)) return [];
	return readDirFiles(sourcesDir, MODE_SOURCES_DIR)
		.filter((entry) => entry.path.endsWith('.md'))
		.map((entry) => ({
			path: `${modesDir}${entry.path.slice(MODE_SOURCES_DIR.length)}`,
			content: Buffer.from(renderRole(coreDir, entry.path.slice(0, -'.md'.length), binding, providerTokens, batch), 'utf8'),
		}));
}

function skillTokens(provider, roleTokens) {
	const skill = {
		'{{attribution}}': provider.attribution,
		'{{agent_name}}': provider.agent_name,
	};
	return { skill, process: { ...roleTokens, ...skill } };
}

// biome-ignore lint/complexity/useMaxParams: pre-existing: removed by the refactor issue
function renderSkillText(entry, name, tokens, binding, batch) {
	const text = entry.content.toString('utf8');
	if (!PROCESS_SKILLS.includes(name)) return renderRoleBody(text, tokens.skill);
	const rendered = renderBatchText(renderRoleBody(renderProjectText(text, binding, entry.path, batch.slotsDir), tokens.process), batch);
	assertTokensResolved(rendered, entry.path);
	return rendered;
}

// biome-ignore lint/complexity/useMaxParams: pre-existing: removed by the refactor issue
function buildSkillFiles(skillsRoots, name, outputDir, tokens, binding, batch) {
	const sourceDir = `.agents/skills/${name}`;
	const skillsRoot = findSkillDir(skillsRoots, name);
	return readDirFiles(path.join(skillsRoot, name), sourceDir).map((entry) => ({
		path: `${outputDir}/${name}${entry.path.slice(sourceDir.length)}`,
		content: Buffer.from(renderSkillText(entry, name, tokens, binding, batch), 'utf8'),
	}));
}

function listGeneratedSkills(skillsRoots) {
	return [...new Set(skillsRoots.flatMap(skillNamesIn))].sort();
}

function renderInstructions(harnessDir, binding) {
	return renderProjectText(readText(path.join(harnessDir, 'instructions.md')), binding, 'harness/instructions.md');
}

function renderRule(harnessDir, app, binding) {
	return renderProjectText(readText(path.join(harnessDir, 'rules', `${app}.md`)), binding, `harness/rules/${app}.md`);
}

const SETTINGS_PLANS_DIRECTORY = '.claude/plans';
const SETTINGS_MAIN_AGENT = 'orchestrator';

function productLine(binding) {
	return `${binding.product.name}: ${binding.product.description}`;
}

export function renderClaudeInstructionsAppendix(binding) {
	return `# CLAUDE.md

${productLine(binding)}

## Mandatory role: orchestrator

In this repository you always act as the \`orchestrator\` agent.

`;
}

export function ruleAppsFromBinding(binding) {
	return binding.environments
		.filter((environment) => environment.rules_app !== false)
		.sort((first, second) => first.rules_app - second.rules_app)
		.map((environment) => environment.id);
}

const ROLES_ORIGIN = '.agent-factory/core/roles.yaml';
const PROJECT_SKILLS_ORIGIN = 'harness/project.yaml › role_skills';
const PROJECT_BATCH_SKILLS_ORIGIN = 'harness/project.yaml › role_batch_skills';

function unionOf(...lists) {
	return [...new Set(lists.flat())];
}

export function mergeRoleSkills(rolesYamlRole, binding, role) {
	const skills = unionOf(rolesYamlRole.skills ?? [], binding.role_skills?.[role] ?? []);
	const batchSkills = {};
	const sources = [
		[ROLES_ORIGIN, rolesYamlRole.batch_skills ?? {}],
		[PROJECT_BATCH_SKILLS_ORIGIN, binding.role_batch_skills?.[role] ?? {}],
	];
	for (const [origin, declared] of sources) {
		for (const [batch, names] of Object.entries(declared)) {
			for (const name of names) {
				if (!skills.includes(name)) {
					throw new Error(`${origin} role "${role}" batch "${batch}" names skill "${name}", which is not in the role's skills`);
				}
			}
			batchSkills[batch] = unionOf(batchSkills[batch] ?? [], names);
		}
	}
	return { skills, batchSkills };
}

function findSkillsLeftToCheck(binding, repoRoot) {
	const leftToCheck = new Set();
	for (const [role, names] of Object.entries(binding.role_skills ?? {})) {
		for (const name of names) {
			if (findSkillDir(skillRoots(repoRoot), name) !== undefined) continue;
			if (!isMissingSkillLeftToCheck(name, binding)) {
				throw new Error(`${PROJECT_SKILLS_ORIGIN} role "${role}" registers skill "${name}" but .agents/skills/${name}/SKILL.md does not exist`);
			}
			leftToCheck.add(name);
		}
	}
	return leftToCheck;
}

function withProjectRoleSkills(neutral, binding, repoRoot) {
	for (const [origin, declared] of [
		[PROJECT_SKILLS_ORIGIN, binding.role_skills],
		[PROJECT_BATCH_SKILLS_ORIGIN, binding.role_batch_skills],
	]) {
		for (const role of Object.keys(declared ?? {})) {
			if (neutral.roles[role] === undefined) throw new Error(`${origin} names role "${role}", which .agent-factory/core/roles.yaml does not declare`);
		}
	}
	const leftToCheck = findSkillsLeftToCheck(binding, repoRoot);
	const present = (names) => names.filter((name) => !leftToCheck.has(name));
	const roles = Object.fromEntries(
		Object.entries(neutral.roles).map(([role, config]) => {
			const { skills, batchSkills } = mergeRoleSkills(config, binding, role);
			const presentBatchSkills = Object.fromEntries(Object.entries(batchSkills).map(([batch, names]) => [batch, present(names)]));
			return [role, { ...config, skills: present(skills), batch_skills: presentBatchSkills }];
		}),
	);
	return { ...neutral, roles };
}

export const PROCESS_SKILLS = ['task', 'deliver-pr', 'code-review-pr', 'plan-audit', 'explore', 'create-issue', 'setup'];

export const HARNESS_ENVIRONMENT = {
	id: HARNESS_ENVIRONMENT_ID,
	label: 'Harness',
	skills: [{ topic: 'plan review of the exploration note (orchestrator only)', names: ['plan-audit'] }],
	batch: {
		green_batches: 'one per coherent area',
		strategy:
			"Harness prose: green batches → review panel (no red rows, no close); harness code (hook or script code): red rows in that code's `*.test.mjs` → one batch per harness area → close when a close task is left",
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
	"The green batches of each environment are ordered steps of the entry's one `cycle` developer, after its contract and red tests and before its close work when a close task is left; `Parallel?` applies only across environments, never within one:",
	'',
	'| Env | Green batches | Strategy | Parallel? |',
	'|-----|---------|----------|-----------|',
];

const TEST_COMMANDS_HEADER = ['| Entorno | Comando |', '|---------|---------|'];

const CELL_ITEM_SEPARATOR = ' · ';
const LINT_FILES_PLACEHOLDER = '<file> <file> …';

export function harnessEnvironmentOf(binding) {
	if (binding.harness === undefined) return undefined;
	return { ...HARNESS_ENVIRONMENT, docs: binding.harness.docs };
}

function environmentsWithHarness(binding) {
	const { harness } = binding.tests.verification;
	if (harness === undefined) return binding.environments;
	const environment = harnessEnvironmentOf(binding);
	const lint = binding.ci.lint_files.replace(LINT_FILES_PLACEHOLDER, 'harness scripts');
	const checks = binding.ci.lint_files === 'none' ? [harness] : [harness, lint];
	return [...binding.environments, { ...environment, test_command: harness, checks }];
}

function skillsCell(skills) {
	return skills.map(({ topic, names }) => `${topic}: ${names.join(', ')}`).join(CELL_ITEM_SEPARATOR);
}

function codeList(values, separator = ', ') {
	return values.map((value) => `\`${value}\``).join(separator);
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

const EXPLORE_ENVIRONMENTS_HEADER = ['| Signal in the idea | Environment |', '|---|---|'];
const ENVIRONMENT_PATHS_HEADER = ['| Path prefix | Environment |', '|---|---|'];

function withoutTrailingSlash(value) {
	return value.replace(/\/$/, '');
}

export function renderExploreEnvironmentsBlock(binding) {
	const rows = environmentsByTasksRank(binding).map(
		(environment) => `| ${environment.explore_signal} | ${environment.label} (\`${withoutTrailingSlash(environment.paths[0])}\`) |`,
	);
	return [...EXPLORE_ENVIRONMENTS_HEADER, ...rows].join('\n');
}

export function renderEnvironmentPathsBlock(binding) {
	const rows = environmentsWithHarness(binding).map((environment) => `| ${codeList(environment.paths)} | ${environment.id} |`);
	return [...ENVIRONMENT_PATHS_HEADER, ...rows].join('\n');
}

export function renderBatchStrategiesBlock(binding) {
	const rows = environmentsWithHarness(binding).map(({ id, batch }) => `| ${id} | ${batch.green_batches} | ${batch.strategy} | ${batch.parallel} |`);
	return [...BATCH_STRATEGIES_HEADER, ...rows].join('\n');
}

export function renderTestCommandsBlock(binding) {
	const rows = binding.test_commands.map(({ label, command }) => `| ${label} | \`${command}\` |`);
	return [...TEST_COMMANDS_HEADER, ...rows].join('\n');
}

const ENVIRONMENT_CHECKS_HEADER = ['| Env | Unit projects | UI root | Checks |', '|-----|---------------|---------|--------|'];
const TEST_KINDS_HEADER = [
	'| Kind | Environment | Files | Skill | Before | Checks | Run | Dir | In session | Captures | UI |',
	'|------|-------------|-------|-------|--------|--------|-----|-----|------------|----------|----|',
];
const NO_TEST_KIND = 'No test kind is declared in this project.';

function codeCell(values) {
	return values.length === 0 ? EMPTY_CELL : codeList(values, CELL_ITEM_SEPARATOR);
}

function yesNo(value) {
	return value ? 'yes' : 'no';
}

export function renderEnvironmentChecksBlock(binding) {
	const rows = environmentsWithHarness(binding).map((environment) => {
		const unitProjects = environment.tests?.unit_projects ?? [];
		const uiRoot = environment.ui?.source === undefined ? EMPTY_CELL : `\`${environment.ui.source}\``;
		return `| ${environment.id} | ${unitProjects.length === 0 ? EMPTY_CELL : unitProjects.join(', ')} | ${uiRoot} | ${codeCell(environment.checks ?? [])} |`;
	});
	return [...ENVIRONMENT_CHECKS_HEADER, ...rows].join('\n');
}

export function renderTestKindsBlock(binding) {
	const { kinds } = binding.tests;
	if (kinds.length === 0) return NO_TEST_KIND;
	const rows = kinds.map(
		(kind) =>
			`| ${kind.id} | ${kind.environment} | ${codeCell(kind.files)} | ${kind.skill} | ${codeCell(kind.before ?? [])} | ${codeCell(kind.checks ?? [])} | \`${kind.run}\` | ${kind.dir === undefined ? EMPTY_CELL : `\`${kind.dir}\``} | ${yesNo(kind.in_session)} | ${yesNo(kind.captures)} | ${yesNo(binding.environments.find(({ id }) => id === kind.environment)?.ui?.source !== undefined)} |`,
	);
	return [...TEST_KINDS_HEADER, ...rows].join('\n');
}

export const PROJECT_BLOCK_RENDERERS = {
	'environment-checks': renderEnvironmentChecksBlock,
	'test-kinds': renderTestKindsBlock,
	'environment-config': renderEnvironmentConfigBlock,
	'batch-strategies': renderBatchStrategiesBlock,
	'test-commands': renderTestCommandsBlock,
	'report-summary-template': bindingTextBlock('reports.templates.summary'),
	'report-follow-up-template': bindingTextBlock('reports.templates.follow_up'),
	'report-doubt-template': bindingTextBlock('reports.templates.doubt'),
	'explore-environments': renderExploreEnvironmentsBlock,
	'environment-paths': renderEnvironmentPathsBlock,
	'ci-local-hook-coverage': bindingTextBlock('ci.templates.local_hook_coverage'),
};

const GITATTRIBUTES_BEGIN = '# BEGIN harness-generated (managed by .agent-factory/bin/build.mjs)';
const GITATTRIBUTES_END = '# END harness-generated';

function gitattributesEntries(ruleApps) {
	return [
		'.claude/agents/** linguist-generated=true',
		`${CLAUDE_MODES_DIR}/** linguist-generated=true`,
		'.claude/skills/** linguist-generated=true',
		'.claude/rules/** linguist-generated=true',
		'.claude/settings.json linguist-generated=true',
		'.agent-factory/binding.json linguist-generated=true',
		'.agent-factory/core/** linguist-generated=true',
		'.agent-factory/bin/** linguist-generated=true',
		'.agent-factory/core.sha256 linguist-generated=true',
		'.agent-factory/version linguist-generated=true',
		'CLAUDE.md linguist-generated=true',
		'.codex/agents/** linguist-generated=true',
		`${CODEX_MODES_DIR}/** linguist-generated=true`,
		'.codex/hooks/** linguist-generated=true',
		'.codex/skills/** linguist-generated=true',
		'.codex/config.toml linguist-generated=true',
		'.codex/hooks.json linguist-generated=true',
		'AGENTS.md linguist-generated=true',
		...ruleApps.map((app) => `apps/${app}/AGENTS.md linguist-generated=true`),
	];
}

const GITIGNORE_BEGIN = '# BEGIN harness-generated (managed by .agent-factory/bin/build.mjs)';
const GITIGNORE_END = '# END harness-generated';
const GITIGNORE_ENTRIES = [
	'.agent-factory/previous/',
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

function roleHookCommand(hook, claude, repoRoot) {
	const [name, ...args] = hook.trim().split(/\s+/);
	if (hookFileOf(repoRoot, claude.project_hooks, name) === undefined) {
		throw new Error(
			`${hookOrigin(claude.project_hooks, name)} lists role hook "${name}" but ${hookDirLabel(claude.project_hooks, name)}/${name}.sh does not exist`,
		);
	}
	return [`${hookCommandPath(name, claude)}/${name}.sh`, ...args].join(' ');
}

function buildAgentFrontmatter(role, neutral, claude, repoRoot) {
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
	if (roleConfig.tools) lines.push(`tools: ${roleConfig.tools}`);
	if (roleConfig.disallowed_tools) lines.push(`disallowedTools: ${roleConfig.disallowed_tools}`);
	lines.push('hooks:');
	lines.push('  PreToolUse:');
	lines.push(`    - matcher: "${claude.hook_matchers.join('|')}"`);
	lines.push('      hooks:');
	for (const hook of neutral.hooks) {
		lines.push('        - type: command');
		lines.push(`          command: "${roleHookCommand(hook, claude, repoRoot)}"`);
	}
	return `---\n${lines.join('\n')}\n---\n`;
}

const PROJECT_SKILLS_HEADING = '## Project skills (load on demand)';
const PROJECT_SKILLS_INTRO =
	'Registered for your role in `.agent-factory/core/roles.yaml` and `harness/project.yaml`; none is preloaded. Read a `SKILL.md` in full when the `## Skills` section of your context digest lists it or your protocol above tells you to; do not load the others.';
const PROJECT_SKILLS_NONE = 'None registered for this role in `.agent-factory/core/roles.yaml` or `harness/project.yaml`.';

function readSkillDescription(repoRoot, name, binding) {
	const skillFile = findSkillFile(repoRoot, name);
	if (!fs.existsSync(skillFile)) {
		throw new Error(`.agent-factory/core/roles.yaml registers skill "${name}" but .agents/skills/${name}/SKILL.md does not exist`);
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

const NO_BATCH_SKILLS = 'None';
const BATCH_SKILLS_TOKEN = /\{\{batch-skills:([^.{}]*)\.([^{}]*)\}\}/g;

function isPlainMapping(value) {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readRoleBatchSkills(role, roleConfig, skillsSourceDirs) {
	const declared = roleConfig.batch_skills ?? {};
	if (!isPlainMapping(declared))
		throw new Error(`.agent-factory/core/roles.yaml role "${role}" \`batch_skills\` must map each batch to a list of skill names`);
	const registered = roleConfig.skills ?? [];
	const batches = {};
	for (const [batch, skills] of Object.entries(declared)) {
		if (!Array.isArray(skills) || skills.some((name) => typeof name !== 'string' || name.trim() === '')) {
			throw new Error(`.agent-factory/core/roles.yaml role "${role}" batch_skills "${batch}" must be a list of skill names`);
		}
		for (const name of skills) {
			if (!registered.includes(name)) {
				throw new Error(
					`.agent-factory/core/roles.yaml role "${role}" batch_skills "${batch}" names skill "${name}", which is not in the role's \`skills:\``,
				);
			}
			if (findSkillDir(skillsSourceDirs, name) === undefined) {
				throw new Error(
					`.agent-factory/core/roles.yaml role "${role}" batch_skills "${batch}" names skill "${name}" but .agents/skills/${name}/SKILL.md does not exist`,
				);
			}
		}
		batches[batch] = [...skills];
	}
	return batches;
}

export function readBatchSkills(neutral, skillsSourceDirs) {
	return Object.fromEntries(
		Object.entries(neutral.roles).map(([role, roleConfig]) => [role, readRoleBatchSkills(role, roleConfig, skillsSourceDirs)]),
	);
}

function lineIndentBefore(text, offset) {
	const linePrefix = text.slice(text.lastIndexOf('\n', offset - 1) + 1, offset);
	return /^[ \t]*$/.test(linePrefix) ? linePrefix : '';
}

export function renderBatchSkillsTokens(text, batchSkills, skillsDir, referencedBatches) {
	return text.replace(BATCH_SKILLS_TOKEN, (token, role, batch, offset) => {
		if (!Object.hasOwn(batchSkills, role)) throw new Error(`${token} names role "${role}", which .agent-factory/core/roles.yaml does not declare`);
		if (!Object.hasOwn(batchSkills[role], batch)) {
			throw new Error(`${token} names batch "${batch}", which role "${role}" does not declare in its batch_skills`);
		}
		referencedBatches.add(`${role}.${batch}`);
		const names = batchSkills[role][batch];
		if (names.length === 0) return NO_BATCH_SKILLS;
		return names.map((name) => `\`${skillsDir}/${name}/SKILL.md\``).join(`\n${lineIndentBefore(text, offset)}`);
	});
}

function assertBatchesReferenced(batchSkills, referencedBatches) {
	for (const [role, batches] of Object.entries(batchSkills)) {
		for (const batch of Object.keys(batches)) {
			if (!referencedBatches.has(`${role}.${batch}`)) {
				throw new Error(
					`.agent-factory/core/roles.yaml role "${role}" declares batch_skills "${batch}" but no source references {{batch-skills:${role}.${batch}}}`,
				);
			}
		}
	}
}

function batchSkillsContext(neutral, repoRoot, skillsDir) {
	return {
		skills: readBatchSkills(neutral, skillRoots(repoRoot)),
		skillsDir,
		referenced: new Set(),
		slotsDir: path.join(repoRoot, PROJECT_SLOTS_DIR),
	};
}

function renderBatchText(text, batch) {
	return renderBatchSkillsTokens(text, batch.skills, batch.skillsDir, batch.referenced);
}

function appendProjectSkills(body, section) {
	return `${body.replace(/\s+$/, '')}\n\n${section}`;
}

function readHookList(neutral, repoRoot, key, label) {
	const hooks = neutral[key] ?? [];
	if (!Array.isArray(hooks) || hooks.some((name) => typeof name !== 'string' || name.trim() === '')) {
		throw new Error(`.agent-factory/core/roles.yaml \`${key}\` must be a list of hook names`);
	}
	for (const name of hooks) {
		if (hookFileOf(repoRoot, neutral.project_hooks, name) === undefined) {
			throw new Error(
				`${hookOrigin(neutral.project_hooks, name)} lists ${label} "${name}" but ${hookDirLabel(neutral.project_hooks, name)}/${name}.sh does not exist`,
			);
		}
	}
	return hooks;
}

const readGlobalHooks = (neutral, repoRoot) => readHookList(neutral, repoRoot, 'global_hooks', 'global hook');

const readGlobalPostHooks = (neutral, repoRoot) => readHookList(neutral, repoRoot, 'global_post_hooks', 'global post hook');

const CODEX_DISPATCH_SOURCE = `${INSTALLED_CORE_DIR}/hooks/codex-dispatch.sh`;
const CODEX_DISPATCH_CASE = /^\s*case\s/m;
const CODEX_DISPATCH_GLOBAL_MARKER = '# project-global-hooks\n';
const CODEX_DISPATCH_ROLE_MARKER = '# project-role-hooks\n';

function dispatchProjectHookLine(hook) {
	const [name, ...args] = hook.trim().split(/\s+/);
	return ['run_project_hook', `${name}${HOOK_EXTENSION}`, ...args].join(' ');
}

function dispatchRoleArms(roleHooks) {
	const arms = Object.entries(roleHooks)
		.filter(([, hooks]) => hooks.length > 0)
		.map(([role, hooks]) => [`  ${role})`, ...hooks.map((hook) => `    ${dispatchProjectHookLine(hook)}`), '    ;;'].join('\n'));
	return arms.length === 0 ? '' : `case "$agent_type" in\n${arms.join('\n')}\nesac\n`;
}

function renderCodexDispatch(dispatch, neutral) {
	const globalLines = neutral.project_global_hooks.map((hook) => `${dispatchProjectHookLine(hook)}\n`).join('');
	const roleArms = dispatchRoleArms(neutral.project_role_hooks);
	for (const [marker, content] of [
		[CODEX_DISPATCH_GLOBAL_MARKER, globalLines],
		[CODEX_DISPATCH_ROLE_MARKER, roleArms],
	]) {
		if (content !== '' && !dispatch.includes(marker)) {
			throw new Error(`${CODEX_DISPATCH_SOURCE} has no \`${marker.trim()}\` line where the project hooks of ${PROJECT_HOOKS_ORIGIN} are dispatched`);
		}
	}
	return dispatch.replace(CODEX_DISPATCH_GLOBAL_MARKER, () => globalLines).replace(CODEX_DISPATCH_ROLE_MARKER, () => roleArms);
}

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
				`.agent-factory/core/roles.yaml lists global hook "${name}" but ${CODEX_DISPATCH_SOURCE} (codex-dispatch) does not run \`run_hook ${name}.sh\` before its \`case\``,
			);
		}
	}
}

const readGlobalSessionHooks = (neutral, repoRoot) => readHookList(neutral, repoRoot, 'global_session_hooks', 'global session hook');

const readGlobalStartHooks = (neutral, repoRoot) => readHookList(neutral, repoRoot, 'global_start_hooks', 'global start hook');

const readProjectStopHooks = (neutral, repoRoot) => readHookList(neutral, repoRoot, 'project_stop_hooks', 'stop hook');

const readGlobalHandbackHooks = (neutral, repoRoot) => readHookList(neutral, repoRoot, 'global_handback_hooks', 'global handback hook');

const SETTINGS_HANDBACK_MATCHER = 'SubagentHandback';
const SETTINGS_SESSION_EVENTS = ['UserPromptSubmit', 'Stop', 'SubagentStart', 'SubagentStop'];
const SETTINGS_START_EVENT = 'SessionStart';
const SETTINGS_STOP_EVENT = 'Stop';

function commandHooks(hookNames, claude) {
	return hookNames.map((hook) => ({
		type: 'command',
		command: `${hookCommandPath(hook, claude)}/${hook}.sh`,
	}));
}

function settingsHookEntry(hookNames, claude) {
	return { matcher: claude.hook_matchers[0], hooks: commandHooks(hookNames, claude) };
}

function sessionHookEvents(sessionHooks, claude) {
	if (sessionHooks.length === 0) return {};
	return Object.fromEntries(SETTINGS_SESSION_EVENTS.map((event) => [event, [{ hooks: commandHooks(sessionHooks, claude) }]]));
}

function handbackHookEntries(handbackHooks, claude) {
	if (handbackHooks.length === 0) return [];
	return [{ matcher: SETTINGS_HANDBACK_MATCHER, hooks: commandHooks(handbackHooks, claude) }];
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
		throw new Error('.agent-factory/core/providers/claude.yaml `env` must be a mapping of variable names to string values');
	}
	return env;
}

function readSettingsPermissionsAllow(claude) {
	const allow = claude.permissions_allow ?? [];
	if (!Array.isArray(allow) || allow.some((rule) => typeof rule !== 'string' || rule.trim() === '')) {
		throw new Error('.agent-factory/core/providers/claude.yaml `permissions_allow` must be a list of permission rules');
	}
	return allow;
}

function readSettingsPermissionsDeny(claude) {
	const deny = claude.permissions_deny ?? [];
	if (!Array.isArray(deny) || deny.some((rule) => typeof rule !== 'string' || rule.trim() === '')) {
		throw new Error('.agent-factory/core/providers/claude.yaml `permissions_deny` must be a list of permission rules');
	}
	return deny;
}

function settingsPermissionsDeny(claude, binding) {
	const forgeRule = binding.ci.forge.toLowerCase() === 'github' ? [`mcp__${binding.ci.forge_connector}__merge_pull_request`] : [];
	return [...readSettingsPermissionsDeny(claude), ...(binding.permissions?.deny ?? []), ...forgeRule];
}

function withStopHooks(events, stopHooks, claude) {
	if (stopHooks.length === 0) return events;
	return { ...events, [SETTINGS_STOP_EVENT]: [...(events[SETTINGS_STOP_EVENT] ?? []), { hooks: commandHooks(stopHooks, claude) }] };
}

function buildSettings(neutralRoles, { globalHooks, postHooks, sessionHooks, handbackHooks = [], startHooks, stopHooks = [] }, claude, binding) {
	const preToolHooks = [...globalHooks, ...(neutralRoles[SETTINGS_MAIN_AGENT].session_hooks ?? [])];
	const env = readSettingsEnv(claude);
	const allow = readSettingsPermissionsAllow(claude);
	const deny = settingsPermissionsDeny(claude, binding);
	const events = {
		PreToolUse: [settingsHookEntry(preToolHooks, claude), ...handbackHookEntries(handbackHooks, claude)],
		...postToolHookEvent([...postHooks, ...sessionHooks], claude),
		...sessionHookEvents(sessionHooks, claude),
		...startHookEvent(startHooks, claude),
	};
	const settings = {
		plansDirectory: SETTINGS_PLANS_DIRECTORY,
		agent: SETTINGS_MAIN_AGENT,
		...(Object.keys(env).length > 0 ? { env } : {}),
		...(allow.length > 0 || deny.length > 0 ? { permissions: { ...(allow.length > 0 ? { allow } : {}), ...(deny.length > 0 ? { deny } : {}) } } : {}),
		hooks: withStopHooks(events, stopHooks, claude),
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

const CODEX_AGENT_ROLES = ['developer', ...REVIEW_PANEL_ROLES, 'proposal-reviewer', 'revert-planner', 'deliverer', 'explore', 'verify-runner'];
const CODEX_MAIN_AGENT = 'orchestrator';
const CODEX_SANDBOX_MODE = 'workspace-write';
const CODEX_READ_ONLY_SANDBOX_MODE = 'read-only';
const CODEX_READ_ONLY_ROLES = ['explore'];
const CODEX_NETWORK_ROLES = ['deliverer'];
const CODEX_AGENTS_MAX_DEPTH = 1;
const CODEX_DISPATCH_COMMAND = 'bash "$(git rev-parse --show-toplevel)/.codex/hooks/dispatch.sh"';
const CODEX_DISPATCH_TIMEOUT = 30;
const CODEX_EXECUTABLE_MODE = 0o755;

const CODEX_ROLE_DESCRIPTIONS = {
	orchestrator:
		'Orchestrator. Reads the task, detects the environment, plans batches, delegates to developer and reviewer, and never writes code directly.',
	developer:
		"Develops one queue entry in one environment from the orchestrator's context digest in one cycle launch (the contract, then the red unit tests it commits, then every green batch in order without editing the red files, then the close work); also does review fix rounds, and reports to .agent-runs/.",
	reviewer:
		"Reviews one environment's diff of a block or pull request with three checklists: correctness and requirements; conventions, accessibility, domain and reuse; tests and stability; never edits code, never runs verification.",
	'proposal-reviewer':
		'Reviews the plan of one exploration note before any issue or code depends on it; never edits the note or code, never runs verification.',
	'reviewer-security':
		"Security reviewer of the review panel: reviews every block that touches backend, with every touched environment's digest, for tenant isolation, authorization, input bounds, raw queries, secrets, webhooks and outbound calls, and personal data; never edits code, never runs verification.",
	'design-reviewer':
		'Design reviewer of the review panel: compares each close capture with its design artboard at every width of the design index and records the differences a user notices as CRITICAL Design findings, minor ones as WARNING, and every missing capture as CRITICAL; never edits code, never runs verification.',
	'finding-verifier':
		'Read-only verifier of one review round: takes every finding the consolidation lists for verification, assumes each is false, traces the code and records CONFIRMED, REFUTED or UNPROVEN with a file:line reason; never edits code, never runs anything.',
	'revert-planner':
		'Assesses how reversible the database migrations a block or pull request adds or modifies are (🟢/🟡/🔴) and writes the Rollback section, in the report language of the project, the orchestrator copies into its final result and the PR body. Launched by the orchestrator only when migration folders are added or modified. Writes only .agent-runs/revert_<change>.md; NEVER edits code or migrations, NEVER asks questions, NEVER runs verification, NEVER blocks.',
	deliverer:
		"Delivers a block the orchestrator has finished: runs deliver-pr from the commits to a watched pull request from the orchestrator's result file, and hands back every failure that needs a code change. Writes only .agent-runs/; never edits code, tests or artifacts, never runs verification.",
	explore:
		'Read-only broad exploration. Answers a focused question at a stated breadth with file:line citations; never writes source, never runs verification.',
	'verify-runner':
		'Runs the verification commands of the environments the orchestrator names for one block and writes per command its PASS/FAIL and output tail to .agent-runs/; replies with the report path and a short PASS/FAIL block with the first failures. Never edits code, tests or artifacts, never fixes a failure, never asks.',
};

function sourceRootsList(binding) {
	return binding.code_roots.map((root) => `\`${root}\``).join(', ');
}

function namedConnectors(binding) {
	if (binding.tracker.connector === 'none') return `\`${binding.ci.forge_connector}\``;
	return `\`${binding.tracker.connector}\` and \`${binding.ci.forge_connector}\``;
}

function perDeveloperConnectors(binding) {
	return binding.product.per_developer_connectors.join(', ');
}

function perDeveloperClause(binding) {
	return binding.product.per_developer_connectors.length === 0 ? '' : `; ${perDeveloperConnectors(binding)} is configured per developer`;
}

function connectorsNote(binding) {
	const { tracker, ci } = binding;
	const hasTracker = tracker.connector !== 'none';
	const connectors = [...(hasTracker ? [tracker.name] : []), ci.forge, ...binding.product.per_developer_connectors].join(', ');
	const trackerNaming = hasTracker ? `the ${tracker.name} connector \`${tracker.connector}\` and ` : '';
	const trackerIds = hasTracker ? `\`mcp__${tracker.connector}__…\`, ` : '';
	return `Connect your own MCP connectors (${connectors}) in Codex — the harness declares none. Name ${trackerNaming}the ${ci.forge} connector \`${ci.forge_connector}\` so their tool ids match the skills (${trackerIds}\`mcp__${ci.forge_connector}__…\`)${perDeveloperClause(binding)}.`;
}

function reviewPanelLensAppendix(role, binding) {
	return `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "${role}"\` as a reviewer of the review panel. You never edit code and never run verification: PreToolUse hooks block \`apply_patch\` writes outside \`.agent-runs/\`, shell writes to source (${sourceRootsList(binding)}) and verification commands. You may write only to \`.agent-runs/\`.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Read-only \`git diff\`/\`log\`/\`show\` are fine.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read directly the \`SKILL.md\` of each skill your digest's \`## Skills\` section names — {{role-skills}}.`;
}

function sessionKindRuns(binding) {
	return binding.tests.kinds.filter((kind) => kind.in_session === true || kind.captures === true).map((kind) => kind.run);
}

function developerHarnessRunsNote(binding) {
	const { harness_build: build, harness_check: check, harness_test: test } = binding.tests.verification;
	const commands = [build, check, test].filter((command) => command !== undefined).map((command) => `\`${command}\``);
	if (commands.length === 0) return '';
	const list = commands.length === 1 ? commands[0] : `${commands.slice(0, -1).join(', ')} and ${commands.at(-1)}`;
	const redRows =
		test === undefined ? '' : `: a harness red row runs only through \`${test}\`, so that is how a harness green batch runs its red rows`;
	return ` In a batch of the \`harness\` environment you may also run ${list}${redRows}.`;
}

function allowedRunsList(runFile, packageTypecheck, kindRuns, extra = []) {
	return [runFile, packageTypecheck, ...kindRuns, ...extra].map((form) => `\`${form}\``).join(', ');
}

export function renderCodexRoleAppendices(binding) {
	return {
		orchestrator: `## Platform notes (Codex)

- You run on the main thread as the orchestrator. Delegate with the \`spawn_agent\` tool, ALWAYS passing \`agent_type\` ∈ {\`"developer"\`, \`"reviewer"\`, \`"reviewer-security"\`, \`"design-reviewer"\`, \`"finding-verifier"\`, \`"proposal-reviewer"\`, \`"revert-planner"\`, \`"deliverer"\`, \`"verify-runner"\`, \`"explore"\`} — never role-less. Use \`"reviewer"\` (one per touched environment) and \`"reviewer-security"\` for the review panel, \`"finding-verifier"\` for its one verifier per round, and \`"proposal-reviewer"\` for the proposal audit. Use \`"developer"\` once per entry and environment for its \`cycle\` launch (the contract, the red unit tests, every green batch in order, then the close work), and use it for fix-round batches. Use \`"verify-runner"\` for the verification, one per touched environment. The orchestrator body's loop names each launch. Use \`"explore"\` for the read-only broad-exploration step before planning (the equivalent of a built-in explorer): it reads across the repo and returns findings with \`file:line\`, never writing source or running verification. Use \`"revert-planner"\` when the block adds or modifies migration folders and a pull request will be opened, and \`"deliverer"\` for the delivery: when it replies \`blocked\`, run its handback and spawn a new deliverer. A sub-agent spawned without a role runs unrestricted, and the PreToolUse dispatcher treats a missing role as the orchestrator (the most write-restricted policy). Wait with \`wait_agent\` and read the status block each sub-agent replies with, opening its report only when your role body › Rules says, never any other inline chat text.
- When a high-risk developer replies \`intent -> <path>\`, it has stopped and is waiting: after judging the intent report, continue that **same** agent with \`followup_task\`, sending \`OK\` or your correction, then \`wait_agent\` again for its \`done\`/\`blocked\` reply. Never spawn a new developer to continue a pending intent.
- There is no \`AskUserQuestion\` tool: ask the user directly in chat and wait for the answer — the chat substitute for every skill that asks the user. From the issue to the final result of \`$task\`, the only question asked in chat is the relay of the destructive-command guard's deny in an attended session, as \`steps/plan.md\` of the orchestrator words it.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read the \`SKILL.md\` file directly when the protocol calls for one. The pipeline is invoked as \`$task\`.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Editing goes through \`apply_patch\`, and the source-write and verification hooks apply exactly as on Claude.
- ${connectorsNote(binding)}`,
		developer: `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "developer"\`, once per queue entry and environment, and continued with \`followup_task\` for the next launch. Write files with \`apply_patch\`. A PreToolUse hook allows only these scoped runs, each one simple command with no chaining: ${allowedRunsList(
			binding.tests.unit.run_file,
			binding.tests.verification.package_typecheck,
			sessionKindRuns(binding),
			[binding.ci.lint_files, binding.ci.format_files].filter((command) => command !== 'none'),
		)}. Whole suites, directories, shards and package test/e2e scripts are blocked. Scoped checks are feedback for you; the orchestrator runs the full verification gate.${developerHarnessRunsNote(binding)}
- In a \`cycle\` launch (the launch file's first line is \`cycle\`), follow the cycle mode file \`${CODEX_MODES_DIR}/developer/cycle.md\`: the contract (stubs throwing \`new Error('not implemented: <Symbol>')\`), the red unit tests committed with the \`red\` op, every green batch in order with the red files never edited (a PreToolUse hook blocks the files listed in the red lock file), then the close work when a close task is left.
- On a high-risk batch you reply \`intent -> <path>\` and stop; the orchestrator continues you with \`followup_task\` carrying \`OK\` or a correction, and you then proceed and reply \`done\` or \`blocked\`.
- In an artifact batch (the orchestrator's prompt says \`artifact batch\`), follow the artifact mode file \`${CODEX_MODES_DIR}/developer/artifact.md\`: write with \`apply_patch\` only the exploration note \`.agent-runs/explorations/<slug>.md\` and your report under \`.agent-runs/\`, never code, tests or any other path.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. \`apply_patch\` is the edit tool.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read the \`SKILL.md\` file directly. MCP tool ids match the skills when you name your own connectors ${namedConnectors(binding)}.`,
		reviewer: reviewPanelLensAppendix('reviewer', binding),
		'proposal-reviewer': `## Platform notes (Codex)

- You are spawned with \`agent_type = "proposal-reviewer"\`. You never edit code or artifacts and never run verification: PreToolUse hooks block \`apply_patch\` writes outside \`.agent-runs/\`, shell writes to source (${sourceRootsList(binding)}) and verification commands. You may write only to \`.agent-runs/\`.
- You review the plan of an exploration note (a \`--- PROPOSAL REVIEW ---\` block in your prompt); every verification command stays forbidden.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Read-only \`git diff\`/\`log\`/\`show\` are fine.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read the \`SKILL.md\` file directly. MCP tool ids match the skills when you name your own connectors ${namedConnectors(binding)}.`,
		'reviewer-security': reviewPanelLensAppendix('reviewer-security', binding),
		'design-reviewer': reviewPanelLensAppendix('design-reviewer', binding),
		'finding-verifier': `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "finding-verifier"\`, once per review round, for every finding to verify. You never edit code and never run verification or anything else that executes the code: PreToolUse hooks block \`apply_patch\` writes outside \`.agent-runs/\`, shell writes to source (${sourceRootsList(binding)}) and verification commands. You may write only your report under \`.agent-runs/\`.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Read-only \`git diff\`/\`log\`/\`show\` are fine.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read directly the \`SKILL.md\` of each skill your digest's \`## Skills\` section names — {{role-skills}}.`,
		'revert-planner': `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "revert-planner"\`, only when the block or pull request adds or modifies migration folders${binding.migrations.folder === 'none' ? '' : ` under \`${binding.migrations.folder}\``}. Write with \`apply_patch\` only your report \`.agent-runs/revert_<change>.md\`: PreToolUse hooks block \`apply_patch\` writes outside \`.agent-runs/\`, shell writes to source (${sourceRootsList(binding)}) and every verification command, \`pnpm harness:build\` included.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Read-only \`git diff\`/\`show\`/\`ls-tree\`/\`merge-base\` are fine.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read directly the \`SKILL.md\` of each skill your digest's \`## Skills\` section names — {{role-skills}}.`,
		deliverer: `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "deliverer"\` to deliver a finished block. Write with \`apply_patch\` only under \`.agent-runs/\`: PreToolUse hooks block \`apply_patch\` writes outside it, shell writes to source (${sourceRootsList(binding)}) and every verification command; \`git add\`, \`git commit\` and \`git push\` pass.
- Run the watcher in the foreground in chunks, as your role body states: no shell command outlives your turn.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read the \`SKILL.md\` file directly. MCP tool ids match the skills when you name your own connectors ${namedConnectors(binding)}.`,
		explore: `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "explore"\` for a read-only broad-exploration step. Read with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines; never write source and never run verification (tests, typecheck, linters, builds) — PreToolUse hooks block \`apply_patch\` writes outside \`.agent-runs/\`, shell writes to source and every verification command. Return your findings as conclusions with \`file:line\`, and state the breadth you searched.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.`,
		'verify-runner': `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "verify-runner"\` to run the verification of one block. Write with \`apply_patch\` only your report under \`.agent-runs/\`: PreToolUse hooks block \`apply_patch\` writes outside it and shell writes to source (${sourceRootsList(binding)}); verification commands pass.
- Run every command in the foreground: no shell command outlives your turn.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.`,
	};
}

export function renderCodexAgentsAppendix(binding) {
	return `# AGENTS.md — ${binding.product.agents_title}

${productLine(binding)}

## Agent harness — main-thread bootstrap (Codex)

You are running on the main thread, which is the **orchestrator** role. Before doing any work, read \`.codex/agents/orchestrator.md\` — it is the full orchestrator Orchestration Protocol — and follow it step by step without skipping steps.

- Record the batch plan, write in chat only its one short plan-ready line, and proceed without waiting. From the issue to the final result of \`$task\`, the only question in chat is the relay of the destructive-command guard's deny in an attended session. There is no \`AskUserQuestion\` tool: where a skill asks the user outside that run (for example \`explore\`), ask in chat and wait for the answer.
- Delegate with the \`spawn_agent\` tool, ALWAYS passing \`agent_type\` ∈ {\`"developer"\`, \`"reviewer"\`, \`"reviewer-security"\`, \`"design-reviewer"\`, \`"finding-verifier"\`, \`"proposal-reviewer"\`, \`"revert-planner"\`, \`"deliverer"\`, \`"verify-runner"\`, \`"explore"\`} — never role-less. Use \`"reviewer"\` (one per touched environment) and \`"reviewer-security"\` for the review panel, \`"finding-verifier"\` for its one verifier per round, and \`"proposal-reviewer"\` for the proposal audit. Use \`"developer"\` once per entry and environment for its \`cycle\` launch, and use it for fix-round batches. Use \`"verify-runner"\` for the verification, one per touched environment, \`"explore"\` for the read-only broad-exploration step before planning, \`"revert-planner"\` when the block adds or modifies migration folders and a pull request will be opened, and \`"deliverer"\` for the delivery. Continue a developer that replied \`intent -> <path>\` with \`followup_task\` to that same agent. A role-less sub-agent runs unrestricted, and the PreToolUse dispatcher treats a missing role as the orchestrator. Wait with \`wait_agent\` and read the status block each sub-agent replies with, opening its report only when the orchestrator body › Rules says, never any other inline chat text.
- You never write source yourself: a PreToolUse hook blocks writes to ${sourceRootsList(binding)} on the main thread. Delegate every code change to the developer.
- The repository root is \`$(git rev-parse --show-toplevel)\` (\`$CLAUDE_PROJECT_DIR\` does not exist on Codex). Skills live under \`.codex/skills/\`; the pipeline is invoked as \`$task\`.
- Each role's model and reasoning effort are fixed in \`.codex/config.toml\` and \`.codex/agents/*.toml\`. Connect your own MCP connectors and name them ${namedConnectors(binding)} so their tool ids match the skills${perDeveloperClause(binding)}.

`;
}

const CODEX_REQUIRE_END_COMMAND = 'bash "$(git rev-parse --show-toplevel)/.agent-factory/core/hooks/require-end.sh"';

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
		],
		"Stop": [
			{
				"hooks": [
					{
						"type": "command",
						"command": ${JSON.stringify(CODEX_REQUIRE_END_COMMAND)}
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

// biome-ignore lint/complexity/useMaxParams: pre-existing: removed by the refactor issue
function buildCodexRoleBody(role, neutral, repoRoot, binding, batch) {
	const body = renderRole(coreDirOf(repoRoot), role, binding, CODEX_ROLE_TOKENS, batch);
	const skills = neutral.roles[role].skills ?? [];
	return appendProjectSkills(body, renderProjectSkillsSection(repoRoot, skills, CODEX_SKILLS_DIR, binding));
}

// biome-ignore lint/complexity/useMaxParams: pre-existing: removed by the refactor issue
function buildCodexAgentToml(role, neutral, codex, repoRoot, binding, appendices, batch) {
	const model = codex.tiers[neutral.roles[role].tier];
	const effort = codex.effort[neutral.roles[role].effort];
	const lines = [];
	const sandboxMode = CODEX_READ_ONLY_ROLES.includes(role) ? CODEX_READ_ONLY_SANDBOX_MODE : CODEX_SANDBOX_MODE;
	lines.push(`description = ${tomlString(CODEX_ROLE_DESCRIPTIONS[role])}`);
	lines.push(`model = ${tomlString(model)}`);
	lines.push(`model_reasoning_effort = ${tomlString(effort)}`);
	lines.push(`sandbox_mode = ${tomlString(sandboxMode)}`);
	if (role !== CODEX_MAIN_AGENT) {
		const body = buildCodexRoleBody(role, neutral, repoRoot, binding, batch);
		const instructions = composeRoleInstructions(body, renderCodexAppendix(role, neutral, appendices));
		lines.push(`developer_instructions = ${tomlMultiline(instructions)}`);
	}
	if (CODEX_NETWORK_ROLES.includes(role)) {
		lines.push('', '[sandbox_workspace_write]', 'network_access = true');
	}
	return `${lines.join('\n')}\n`;
}

function readTextOrEmpty(absPath) {
	return fs.existsSync(absPath) ? readText(absPath) : '';
}

function loadNeutralRoles(repoRoot, binding) {
	assertSourceRootsDisjoint(repoRoot);
	const core = parseYaml(readText(path.join(coreDirOf(repoRoot), 'roles.yaml')));
	return withProjectHooks(withProjectRoleSkills(core, binding, repoRoot), binding);
}

// biome-ignore lint/complexity/noExcessiveLinesPerFunction: pre-existing: removed by the refactor issue
export function buildCodexManifest(repoRoot, binding = loadProjectBinding(repoRoot)) {
	const harnessDir = path.join(repoRoot, 'harness');
	const coreDir = coreDirOf(repoRoot);
	const neutral = loadNeutralRoles(repoRoot, binding);
	const codex = parseYaml(readText(path.join(coreDir, 'providers', 'codex.yaml')));
	const appendices = renderCodexRoleAppendices(binding);
	const batch = batchSkillsContext(neutral, repoRoot, CODEX_SKILLS_DIR);
	const files = [];

	files.push({
		path: '.codex/config.toml',
		content: Buffer.from(buildCodexConfig(neutral, codex), 'utf8'),
	});

	for (const role of CODEX_AGENT_ROLES) {
		files.push({
			path: `.codex/agents/${role}.toml`,
			content: Buffer.from(buildCodexAgentToml(role, neutral, codex, repoRoot, binding, appendices, batch), 'utf8'),
		});
	}

	const orchestratorBody = buildCodexRoleBody(CODEX_MAIN_AGENT, neutral, repoRoot, binding, batch);
	files.push({
		path: '.codex/agents/orchestrator.md',
		content: Buffer.from(composeRoleInstructions(orchestratorBody, appendices.orchestrator), 'utf8'),
	});

	files.push(...buildModeFiles(coreDir, binding, CODEX_ROLE_TOKENS, CODEX_MODES_DIR, batch));

	files.push({
		path: '.codex/hooks.json',
		content: Buffer.from(CODEX_HOOKS_JSON, 'utf8'),
	});

	const dispatch = readText(path.join(coreDir, 'hooks', 'codex-dispatch.sh'));
	assertCodexDispatchRunsGlobalHooks(
		readGlobalHooks(neutral, repoRoot).filter((name) => !neutral.project_hooks.has(name)),
		dispatch,
	);
	files.push({
		path: '.codex/hooks/dispatch.sh',
		content: Buffer.from(renderCodexDispatch(dispatch, neutral), 'utf8'),
		mode: CODEX_EXECUTABLE_MODE,
	});

	const skillsRoots = skillRoots(repoRoot);
	const codexSkillTokens = skillTokens(codex, CODEX_ROLE_TOKENS);
	for (const name of listGeneratedSkills(skillsRoots)) {
		files.push(...buildSkillFiles(skillsRoots, name, CODEX_SKILLS_DIR, codexSkillTokens, binding, batch));
	}
	assertBatchesReferenced(batch.skills, batch.referenced);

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
		content: Buffer.from(applyGitignore(readTextOrEmpty(path.join(repoRoot, '.gitignore'))), 'utf8'),
	});

	return {
		files,
		deletions: [],
		managedDirs: ['.codex/agents', CODEX_MODES_DIR, '.codex/hooks', '.codex/skills'],
	};
}

// biome-ignore lint/complexity/noExcessiveLinesPerFunction: pre-existing: removed by the refactor issue
export function buildClaudeManifest(repoRoot, binding = loadProjectBinding(repoRoot)) {
	const harnessDir = path.join(repoRoot, 'harness');
	const coreDir = coreDirOf(repoRoot);
	const neutral = loadNeutralRoles(repoRoot, binding);
	const claude = {
		...parseYaml(readText(path.join(coreDir, 'providers', 'claude.yaml'))),
		project_hooks: neutral.project_hooks,
	};
	const ruleApps = ruleAppsFromBinding(binding);
	const batch = batchSkillsContext(neutral, repoRoot, CLAUDE_SKILLS_DIR);
	const files = [];
	const roleTokens = claudeRoleTokens(claudeLaunchModels(neutral, claude));

	const builtinRoles = claude.builtin_roles ?? [];
	for (const role of AGENT_ROLES) {
		if (builtinRoles.includes(role)) continue;
		const frontmatter = buildAgentFrontmatter(role, neutral.roles[role], claude, repoRoot);
		const body = renderRole(coreDir, role, binding, roleTokens, batch);
		const skillsSection = renderProjectSkillsSection(repoRoot, neutral.roles[role].skills ?? [], CLAUDE_SKILLS_DIR, binding);
		files.push({
			path: `.claude/agents/${role}.md`,
			content: Buffer.from(frontmatter + appendProjectSkills(body, skillsSection), 'utf8'),
		});
	}

	files.push(...buildModeFiles(coreDir, binding, roleTokens, CLAUDE_MODES_DIR, batch));

	const skillsRoots = skillRoots(repoRoot);
	const claudeSkillTokens = skillTokens(claude, roleTokens);
	for (const name of listGeneratedSkills(skillsRoots)) {
		files.push(...buildSkillFiles(skillsRoots, name, CLAUDE_SKILLS_DIR, claudeSkillTokens, binding, batch));
	}
	assertBatchesReferenced(batch.skills, batch.referenced);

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
					handbackHooks: readGlobalHandbackHooks(neutral, repoRoot),
					startHooks: readGlobalStartHooks(neutral, repoRoot),
					stopHooks: readProjectStopHooks(neutral, repoRoot),
				},
				claude,
				binding,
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
		content: Buffer.from(applyGitattributes(readTextOrEmpty(path.join(repoRoot, '.gitattributes')), ruleApps), 'utf8'),
	});

	return {
		files,
		deletions: ['.claude/commands', '.claude/hooks'],
		managedDirs: ['.claude/agents', CLAUDE_MODES_DIR, '.claude/skills', '.claude/rules'],
	};
}

const GENERATED_CONVENTION_PATHS = [
	`${CLAUDE_SKILLS_DIR}/`,
	`${CODEX_SKILLS_DIR}/`,
	'.claude/rules/',
	'CLAUDE.md',
	'AGENTS.md',
	'harness/project.yaml',
];

function conventionSources(binding) {
	const docs = binding.environments
		.filter((environment) => environment.docs.conventions !== 'none')
		.map((environment) => path.posix.join(environment.docs.path, environment.docs.conventions));
	const designConventions = binding.design?.conventions;
	const design = designConventions === undefined || designConventions === 'none' ? [] : [path.posix.normalize(designConventions)];
	const linters = [binding.ci.lint_config ?? 'none']
		.flat()
		.filter((file) => file !== 'none')
		.map((file) => path.posix.normalize(file));
	return [...docs, ...design, ...linters, '.agents/skills/'];
}

function declaredHarnessChecks(binding) {
	const { verification } = binding.tests;
	if (verification.harness === undefined) return [];
	const { checks } = environmentsWithHarness(binding).at(-1);
	const reduced = harnessCommandWithoutTest(verification);
	return reduced === undefined ? checks : [...checks, reduced];
}

export function buildAgentFactoryBinding(binding) {
	const output = {
		conventions: {
			sources: conventionSources(binding),
			generated: [...GENERATED_CONVENTION_PATHS, ...ruleAppsFromBinding(binding).map((app) => `apps/${app}/AGENTS.md`)],
		},
		code_roots: binding.code_roots,
		environments: binding.environments.map((environment) => ({
			id: environment.id,
			paths: environment.paths,
			unit_projects: environment.tests.unit_projects,
			checks: environment.checks,
			test_command: environment.test_command,
		})),
		tracker: { name: binding.tracker.name },
		harness_checks: declaredHarnessChecks(binding),
		tests: {
			unit: { files: binding.tests.unit.files, run_file: binding.tests.unit.run_file },
			support: binding.tests.support,
			ui_evidence_dir: binding.tests.ui_evidence_dir,
			kinds: binding.tests.kinds.map((kind) => ({
				id: kind.id,
				files: kind.files,
				dir: kind.dir,
				run: kind.run,
				checks: kind.checks,
				in_session: kind.in_session,
				captures: kind.captures,
			})),
			verification: { package_typecheck: binding.tests.verification.package_typecheck },
		},
		ci: {
			base_branch: binding.ci.base_branch,
			main_branch: binding.ci.main_branch,
			lint_files: binding.ci.lint_files,
			format_files: binding.ci.format_files,
		},
	};
	return `${JSON.stringify(output, null, '\t')}\n`;
}

export function buildManifest(repoRoot) {
	const binding = loadProjectBinding(repoRoot);
	const claude = buildClaudeManifest(repoRoot, binding);
	const codex = buildCodexManifest(repoRoot, binding);
	return {
		files: [
			...claude.files,
			...codex.files,
			{ path: '.agent-factory/binding.json', content: Buffer.from(buildAgentFactoryBinding(binding), 'utf8') },
		],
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

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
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

const ENTRY_FILE_NAME = 'build.mjs';

function isMain() {
	return (
		process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href && path.basename(process.argv[1]) === ENTRY_FILE_NAME
	);
}

if (isMain()) {
	const repoRoot = repositoryRoot(process.cwd());
	const manifest = buildManifest(repoRoot);
	writeManifest(repoRoot, manifest);
	console.log(`harness:build -> ${manifest.files.length} files written, retired ${manifest.deletions.join(', ')}`);
}
