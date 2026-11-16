import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { buildManifest } from './build.mjs';

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = join(PACKAGE_ROOT, 'bin', 'agent-factory.mjs');
const BINDING_FILE = 'harness/project.yaml';
const OVERLAY_FILE = 'harness/overrides/roles.yaml';
const PROJECT_HOOKS_DIR = 'harness/overrides/hooks';
const SLOTS_DIR = 'harness/overrides/slots';
const ROLE = 'implementer';
const CORE_ROLE_HOOK = 'block-unscoped-verification';
const DOMAIN_SKILL = 'zz-domain-skill';
const EXTRA_HOOK = 'check-locale';
const EXTRA_HOOK_TEXT = '#!/usr/bin/env bash\ncat >/dev/null\nexit 0\n';
const REJECTED_COMMAND = 'LC_ALL=C sort zz.txt';
const REJECTING_HOOK_TEXT = '#!/usr/bin/env bash\ncase "$(cat)" in\n  *LC_ALL=C*) echo "Blocked: run the command with the project locale." >&2; exit 2 ;;\nesac\nexit 0\n';
const NON_EXECUTABLE_MODE = 0o644;
const OVERLAY_TIER = 'support';
const OVERLAY_EFFORT = 'swift';
const CLAUDE_ROLE = `.claude/agents/${ROLE}.md`;
const CODEX_ROLE = `.codex/agents/${ROLE}.toml`;
const CODEX_DISPATCH = '.codex/hooks/dispatch.sh';
const RUNTIME_HOOKS_DIR = '.agent-factory/hooks';
const CLAUDE_HOOK_COMMAND_PREFIX = '$CLAUDE_PROJECT_DIR/.agent-factory/hooks';
const CORE_ENTRIES = ['roles', 'modes', 'providers', 'hooks', 'skills', 'skill-evals', 'scripts', 'bin', 'runtime', 'roles.yaml', 'instructions.md', 'term-check.yaml', 'LICENSE.rsc-harness', 'package.json'];
const SLOT = 'zz-extra';
const SLOT_BEFORE = 'ZZ-SLOT-BEFORE';
const SLOT_AFTER = 'ZZ-SLOT-AFTER';
const SLOT_TEXT = 'Zz project rule from the slot.';
const INSTRUCTION_OUTPUTS = ['CLAUDE.md', 'AGENTS.md'];
const GENERATED_OUTPUTS = ['CLAUDE.md', 'AGENTS.md', '.claude', '.codex', '.agent-factory', 'openspec/config.yaml'];
const MANAGED_BEGIN_PREFIX = '# BEGIN harness-generated';
const LEGACY_MANAGED_BEGIN = `${MANAGED_BEGIN_PREFIX} (managed by x)`;
const MANAGED_END = '# END harness-generated';

const roots = [];

after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function tempDir(prefix) {
	const root = mkdtempSync(join(tmpdir(), prefix));
	roots.push(root);
	return root;
}

function writeProjectFile(root, relativePath, content) {
	const file = join(root, relativePath);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, content);
}

function packageBindingProject() {
	const root = tempDir('overrides-project-');
	mkdirSync(join(root, 'harness'), { recursive: true });
	copyFileSync(join(PACKAGE_ROOT, BINDING_FILE), join(root, BINDING_FILE));
	writeProjectFile(root, `.agents/skills/${DOMAIN_SKILL}/SKILL.md`, `---\nname: ${DOMAIN_SKILL}\ndescription: Use when a zz task reshapes a domain model.\n---\n\n# ${DOMAIN_SKILL}\n`);
	return root;
}

function coreCopy() {
	const root = tempDir('overrides-core-');
	for (const entry of CORE_ENTRIES) {
		if (existsSync(join(PACKAGE_ROOT, entry))) cpSync(join(PACKAGE_ROOT, entry), join(root, entry), { recursive: true });
	}
	return root;
}

function runBuild(args) {
	const result = spawnSync(process.execPath, [CLI, 'build', ...args], { cwd: PACKAGE_ROOT, encoding: 'utf8' });
	return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
}

function buildOut(project) {
	const out = tempDir('overrides-out-');
	const result = runBuild(['--project', project, '--out', out]);
	assert.equal(result.status, 0, result.output);
	return (relative) => {
		const file = join(out, relative);
		assert.ok(existsSync(file), `${relative} was not generated`);
		return readFileSync(file, 'utf8');
	};
}

function providerConfig(provider) {
	return parseYaml(readFileSync(join(PACKAGE_ROOT, 'providers', `${provider}.yaml`), 'utf8'));
}

function frontmatterOf(text) {
	return text.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';
}

function projectSkillsSection(text) {
	const start = text.indexOf('## Project skills (load on demand)');
	return start === -1 ? '' : text.slice(start);
}

function dispatchCase(dispatch, role) {
	const start = dispatch.search(new RegExp(`^\\s*${role}\\)\\s*$`, 'm'));
	if (start === -1) return '';
	const end = dispatch.indexOf(';;', start);
	return end === -1 ? dispatch.slice(start) : dispatch.slice(start, end);
}

function manifestTexts(run) {
	try {
		return new Map(run().files.map((file) => [file.path, file.content.toString('utf8')]));
	} catch (error) {
		return new Map([['error', String(error?.message ?? error)]]);
	}
}

function writtenOutputs(project) {
	return GENERATED_OUTPUTS.filter((relative) => existsSync(join(project, relative)));
}

function assertBuildFailsNaming(project, parts) {
	const result = runBuild(['--project', project]);
	assert.notEqual(result.status, 0, `build succeeded: ${result.output}`);
	assert.deepEqual(
		parts.filter((part) => !result.output.includes(part)),
		[],
		result.output,
	);
	assert.deepEqual(writtenOutputs(project), []);
}

describe('roles overlay', () => {
	test("should set the implementer's project skills, model tier and effort tier on every provider when the overlay sets them", () => {
		const project = packageBindingProject();
		writeProjectFile(
			project,
			OVERLAY_FILE,
			`${ROLE}:\n  skills:\n    - ${DOMAIN_SKILL}\n  model_tier: ${OVERLAY_TIER}\n  effort_tier: ${OVERLAY_EFFORT}\n`,
		);
		const read = buildOut(project);
		const claude = providerConfig('claude');
		const codex = providerConfig('codex');
		const claudeRole = read(CLAUDE_ROLE);
		const codexRole = read(CODEX_ROLE);
		assert.deepEqual(
			{
				claudeModel: frontmatterOf(claudeRole).includes(`\nmodel: ${claude.tiers[OVERLAY_TIER]}\n`),
				claudeEffort: frontmatterOf(claudeRole).includes(`\neffort: ${claude.effort[OVERLAY_EFFORT]}\n`),
				claudeSkills: projectSkillsSection(claudeRole).includes(`- \`${DOMAIN_SKILL}\` — `),
				codexModel: codexRole.includes(`model = "${codex.tiers[OVERLAY_TIER]}"`),
				codexEffort: codexRole.includes(`model_reasoning_effort = "${codex.effort[OVERLAY_EFFORT]}"`),
				codexSkills: projectSkillsSection(codexRole).includes(`- \`${DOMAIN_SKILL}\` — `),
			},
			{ claudeModel: true, claudeEffort: true, claudeSkills: true, codexModel: true, codexEffort: true, codexSkills: true },
		);
		assert.equal(readFileSync(join(PACKAGE_ROOT, 'roles', `${ROLE}.md`), 'utf8').includes(DOMAIN_SKILL), false);
	});

	test('should vendor an overlay hook under .agent-factory/hooks and register it for its role on every provider next to the core hooks', () => {
		const project = packageBindingProject();
		writeProjectFile(project, OVERLAY_FILE, `${ROLE}:\n  hooks:\n    - ${EXTRA_HOOK}\n`);
		writeProjectFile(project, `${PROJECT_HOOKS_DIR}/${EXTRA_HOOK}.sh`, EXTRA_HOOK_TEXT);
		const read = buildOut(project);
		const claudeFrontmatter = frontmatterOf(read(CLAUDE_ROLE));
		const implementerCase = dispatchCase(read(CODEX_DISPATCH), ROLE);
		assert.deepEqual(
			{
				vendored: read(`${RUNTIME_HOOKS_DIR}/${EXTRA_HOOK}.sh`),
				claudeExtra: claudeFrontmatter.includes(`command: "${CLAUDE_HOOK_COMMAND_PREFIX}/${EXTRA_HOOK}.sh"`),
				claudeCore: claudeFrontmatter.includes(`command: "${CLAUDE_HOOK_COMMAND_PREFIX}/${CORE_ROLE_HOOK}.sh"`),
				codexExtra: implementerCase.includes(`run_hook ${EXTRA_HOOK}.sh`),
				codexCore: implementerCase.includes(`run_hook ${CORE_ROLE_HOOK}.sh`),
			},
			{ vendored: EXTRA_HOOK_TEXT, claudeExtra: true, claudeCore: true, codexExtra: true, codexCore: true },
		);
	});

	test('should vendor a project hook committed without the executable bit so its Claude hook command runs and blocks a payload the hook rejects', () => {
		const project = packageBindingProject();
		writeProjectFile(project, OVERLAY_FILE, `${ROLE}:\n  hooks:\n    - ${EXTRA_HOOK}\n`);
		writeProjectFile(project, `${PROJECT_HOOKS_DIR}/${EXTRA_HOOK}.sh`, REJECTING_HOOK_TEXT);
		chmodSync(join(project, PROJECT_HOOKS_DIR, `${EXTRA_HOOK}.sh`), NON_EXECUTABLE_MODE);
		const out = tempDir('overrides-out-');
		const build = runBuild(['--project', project, '--out', out]);
		assert.equal(build.status, 0, build.output);
		const command = `${CLAUDE_HOOK_COMMAND_PREFIX}/${EXTRA_HOOK}.sh`;
		assert.ok(frontmatterOf(readFileSync(join(out, CLAUDE_ROLE), 'utf8')).includes(`command: "${command}"`), `${CLAUDE_ROLE} does not register ${command}`);
		const run = spawnSync('sh', ['-c', command], {
			cwd: out,
			input: JSON.stringify({ tool_input: { command: REJECTED_COMMAND } }),
			env: { ...process.env, CLAUDE_PROJECT_DIR: out },
			encoding: 'utf8',
		});
		assert.equal(run.status, 2, `${command} exited ${run.status}: ${run.stderr}`);
		assert.match(run.stderr, /^Blocked:/);
	});

	test("should register a leader overlay hook in the codex dispatch fallback arm next to the leader's core hooks", () => {
		const project = packageBindingProject();
		writeProjectFile(project, OVERLAY_FILE, `leader:\n  hooks:\n    - ${EXTRA_HOOK}\n`);
		writeProjectFile(project, `${PROJECT_HOOKS_DIR}/${EXTRA_HOOK}.sh`, EXTRA_HOOK_TEXT);
		const read = buildOut(project);
		const fallbackCase = dispatchCase(read(CODEX_DISPATCH), '\\*');
		assert.deepEqual(
			{
				extra: fallbackCase.includes(`run_hook ${EXTRA_HOOK}.sh`),
				core: fallbackCase.includes('run_hook block-leader-writes.sh'),
				implementerArm: dispatchCase(read(CODEX_DISPATCH), ROLE).includes(`run_hook ${EXTRA_HOOK}.sh`),
			},
			{ extra: true, core: true, implementerArm: false },
			fallbackCase,
		);
	});
});

describe('provider description overrides', () => {
	test("should give the implementer each provider's override description on that provider only", () => {
		const project = packageBindingProject();
		writeProjectFile(project, 'harness/overrides/providers/claude.yaml', `roles:\n  ${ROLE}:\n    description: '"Zz claude ${ROLE} description."'\n`);
		writeProjectFile(project, 'harness/overrides/providers/codex.yaml', `roles:\n  ${ROLE}:\n    description: Zz codex ${ROLE} description.\n`);
		const read = buildOut(project);
		assert.deepEqual(
			{
				claude: frontmatterOf(read(CLAUDE_ROLE)).includes(`description: "Zz claude ${ROLE} description."`),
				codexRole: read(CODEX_ROLE).includes(`description = "Zz codex ${ROLE} description."`),
				codexConfig: read('.codex/config.toml').includes(`description = "Zz codex ${ROLE} description."`),
				claudeLeaksIntoCodex: read(CODEX_ROLE).includes('Zz claude'),
				codexLeaksIntoClaude: read(CLAUDE_ROLE).includes('Zz codex'),
			},
			{ claude: true, codexRole: true, codexConfig: true, claudeLeaksIntoCodex: false, codexLeaksIntoClaude: false },
		);
	});
});

describe('overlay failures', () => {
	test('should fail naming the overlay file and the role when the overlay names a role the core does not define', () => {
		const project = packageBindingProject();
		writeProjectFile(project, OVERLAY_FILE, 'zz-ghost-role:\n  skills: []\n');
		assertBuildFailsNaming(project, [OVERLAY_FILE, 'zz-ghost-role']);
	});

	test('should fail naming the overlay file and the key when the overlay sets the tools of a role', () => {
		const project = packageBindingProject();
		writeProjectFile(project, OVERLAY_FILE, `${ROLE}:\n  tools:\n    - Bash\n`);
		assertBuildFailsNaming(project, [OVERLAY_FILE, 'tools']);
	});

	test('should fail naming the overlay file and the hook when an overlay hooks entry has no file', () => {
		const project = packageBindingProject();
		writeProjectFile(project, OVERLAY_FILE, `${ROLE}:\n  hooks:\n    - zz-missing-hook\n`);
		assertBuildFailsNaming(project, [OVERLAY_FILE, 'zz-missing-hook']);
	});

	test('should fail naming the slot file when no core source declares its slot', () => {
		const project = packageBindingProject();
		writeProjectFile(project, `${SLOTS_DIR}/zz-undeclared-slot.md`, 'Text for a slot nobody declares.\n');
		assertBuildFailsNaming(project, [`${SLOTS_DIR}/zz-undeclared-slot.md`]);
	});
});

describe('extension slots', () => {
	function coreWithSlot() {
		const core = coreCopy();
		appendFileSync(join(core, 'instructions.md'), `\n${SLOT_BEFORE}\n{{slot:${SLOT}}}\n${SLOT_AFTER}\n`);
		return core;
	}

	test('should put the slot file text at the slot line of every instruction file when the project fills the slot', () => {
		const core = coreWithSlot();
		const project = packageBindingProject();
		writeProjectFile(project, `${SLOTS_DIR}/${SLOT}.md`, `${SLOT_TEXT}\n`);
		const texts = manifestTexts(() => buildManifest(project, core));
		assert.deepEqual(
			INSTRUCTION_OUTPUTS.filter((output) => !(texts.get(output) ?? '').includes(`${SLOT_BEFORE}\n${SLOT_TEXT}\n${SLOT_AFTER}`)),
			[],
			texts.get('error') ?? 'the filled slot is not rendered in place',
		);
	});

	test('should put the slot file text at the slot line of a core mode and a core skill in every provider output when the project fills the slot', () => {
		const core = coreCopy();
		const slotLines = `\n${SLOT_BEFORE}\n{{slot:${SLOT}}}\n${SLOT_AFTER}\n`;
		appendFileSync(join(core, 'modes', 'test-writer', 'close.md'), slotLines);
		appendFileSync(join(core, 'skills', 'create-pr', 'SKILL.md'), slotLines);
		const project = packageBindingProject();
		writeProjectFile(project, `${SLOTS_DIR}/${SLOT}.md`, `${SLOT_TEXT}\n`);
		const texts = manifestTexts(() => buildManifest(project, core));
		const outputs = [
			'.claude/agent-modes/test-writer/close.md',
			'.codex/agent-modes/test-writer/close.md',
			'.claude/skills/create-pr/SKILL.md',
			'.codex/skills/create-pr/SKILL.md',
		];
		assert.deepEqual(
			outputs.filter((output) => !(texts.get(output) ?? '').includes(`${SLOT_BEFORE}\n${SLOT_TEXT}\n${SLOT_AFTER}`)),
			[],
			texts.get('error') ?? 'the filled slot is not rendered in place',
		);
	});

	test('should leave no line at the slot when the project gives no slot file', () => {
		const core = coreWithSlot();
		const project = packageBindingProject();
		const texts = manifestTexts(() => buildManifest(project, core));
		assert.deepEqual(
			INSTRUCTION_OUTPUTS.filter((output) => !(texts.get(output) ?? '').includes(`${SLOT_BEFORE}\n${SLOT_AFTER}`)),
			[],
			texts.get('error') ?? 'the empty slot left a line',
		);
	});
});

describe('overlay tiers and legacy managed blocks', () => {
	test('should fail the build naming the overlay key, the value, the provider file and its allowed tiers when the overlay sets a model tier that provider has no tier for', () => {
		const project = packageBindingProject();
		writeProjectFile(project, OVERLAY_FILE, `${ROLE}:\n  model_tier: zz\n`);
		const allowed = Object.keys(providerConfig('claude').tiers).join(', ');
		assertBuildFailsNaming(project, [`harness/overrides/roles.yaml: "${ROLE}.model_tier" is "zz", not a key of tiers in providers/claude.yaml (allowed: ${allowed})`]);
		assert.equal(allowed, 'prime, orchestrator, builder, support');
	});

	test('should replace a legacy managed block of .gitignore in place so the output holds exactly one begin line', () => {
		const project = packageBindingProject();
		writeProjectFile(project, '.gitignore', `node_modules/\n${LEGACY_MANAGED_BEGIN}\nlegacy-entry/\n${MANAGED_END}\n`);
		const gitignore = buildOut(project)('.gitignore');
		assert.deepEqual(
			gitignore.split('\n').filter((line) => line.startsWith(MANAGED_BEGIN_PREFIX)),
			['# BEGIN harness-generated (managed by agent-factory build)'],
		);
		assert.doesNotMatch(gitignore, /legacy-entry/);
	});
});
