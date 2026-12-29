import assert from 'node:assert/strict';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import {
	buildAgentFactoryBinding,
	buildClaudeManifest,
	buildCodexManifest,
	buildManifest,
	checkManifest,
	mergeRoleSkills,
	PROJECT_BLOCK_RENDERERS,
	readBatchSkills,
	renderBatchSkillsTokens,
	renderCodexRoleAppendices,
	renderEnvironmentChecksBlock,
	renderTestKindsBlock,
	resolveRoleIncludes,
	roleIncludeReader,
	writeManifest,
} from './build/index.ts';
import { FIXTURE_DIR, PACKAGE_DIR } from './fixture-project.mjs';
import { loadProjectBinding, renderProjectBlocks, renderProjectTokens, testKinds } from './project-binding.ts';

const FIXTURE_ROOT = FIXTURE_DIR;
const REVIEW_CORE_SOURCE = 'agent-factory/roles/review-core.md';
const REVIEW_ROLES = ['reviewer', 'reviewer-security', 'design-reviewer'];
const DELETED_REVIEW_ROLES = ['reviewer-correctness', 'reviewer-conventions', 'reviewer-tests'];
const CLAUDE_AGENTS_DIR = '.claude/agents';
const CODEX_AGENTS_DIR = '.codex/agents';
const CLAUDE_EXPLORE = 'Explore';
const CODEX_EXPLORE = 'explore';
const NEW_SYMBOL_MARKER = 'any new public method added to an existing class';
const CLAUDE_MODES_DIR = '.claude/agent-modes';
const CODEX_MODES_DIR = '.codex/agent-modes';
const MODE_FILES = {
	developer: ['artifact', 'ui', 'cycle', 'stability', 'fix'],
	'review-core': ['delta'],
	'orchestrator/steps': [
		'plan',
		'decide-developer',
		'verify-fail',
		'decide-findings',
		'blast-radius',
		'summary',
		'deliver',
		'design',
		'migrations',
		'epic',
		'pr-events',
	],
	'orchestrator/launch': [
		'cycle',
		'fix',
		'fix-tests',
		'verify-runner',
		'reviewer',
		'reviewer-security',
		'design-reviewer',
		'finding-verifier',
		'revert-planner',
		'deliverer',
		'final-run',
	],
};
const REMOVED_MODE_FILES = [
	'implementer/artifact',
	'implementer/contract',
	'implementer/ui',
	'test-writer/red',
	'test-writer/close',
	'test-writer/fix',
	'developer/contract-red',
	'developer/green-close',
	'orchestrator/plan',
	'orchestrator/implement',
	'orchestrator/verify',
	'orchestrator/review',
	'orchestrator/panel',
	'orchestrator/deliver',
].flatMap((mode) => [`${CLAUDE_MODES_DIR}/${mode}.md`, `${CODEX_MODES_DIR}/${mode}.md`]);
const MODE_INDEX_BODIES = {
	developer: ['developer'],
	'review-core': REVIEW_ROLES,
};

const roots = [];

after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function createSkillsDir(names) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'build-include-skills-')));
	roots.push(root);
	for (const name of names) {
		mkdirSync(join(root, name), { recursive: true });
		writeFileSync(join(root, name, 'SKILL.md'), `---\nname: ${name}\ndescription: Probe skill ${name}.\n---\n\nBody.\n`);
	}
	return root;
}

function declareBatchSkills(root, role, batches, registered = Object.values(batches).flat()) {
	const rolesPath = join(root, 'agent-factory', 'roles.yaml');
	const roles = parseYaml(readFileSync(rolesPath, 'utf8'));
	assert.ok(roles.roles[role] !== undefined, `fixture roles.yaml declares ${role}`);
	roles.roles[role].batch_skills = batches;
	roles.roles[role].skills = [...new Set([...(roles.roles[role].skills ?? []), ...registered])];
	writeFileSync(rolesPath, stringifyYaml(roles, { lineWidth: 0 }));
}

function appendToSource(root, relativePath, text) {
	const file = join(root, relativePath);
	writeFileSync(file, `${readFileSync(file, 'utf8').replace(/\s+$/, '')}\n\n${text}\n`);
}

function thrownMessage(action) {
	try {
		action();
	} catch (error) {
		return error instanceof Error ? error.message : String(error);
	}
	return '';
}

function contentOrError(action) {
	try {
		return action();
	} catch (error) {
		return `build threw: ${error instanceof Error ? error.message : String(error)}`;
	}
}

function missingNames(message, names) {
	return names.filter((name) => !new RegExp(`(?<![\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`).test(message));
}

function skillLines(skillsDir, names) {
	return names.map((name) => `\`${skillsDir}/${name}/SKILL.md\``).join('\n');
}

function createRolesDir(files) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'build-include-roles-')));
	roots.push(root);
	for (const [name, content] of Object.entries(files)) writeFileSync(join(root, `${name}.md`), content);
	return root;
}

function createRepoCopy() {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'build-include-repo-')));
	roots.push(root);
	cpSync(join(FIXTURE_ROOT, 'harness'), join(root, 'harness'), { recursive: true });
	cpSync(PACKAGE_DIR, join(root, 'agent-factory'), { recursive: true, filter: (source) => !source.includes('node_modules') });
	cpSync(join(FIXTURE_ROOT, '.agents', 'skills'), join(root, '.agents', 'skills'), { recursive: true });
	cpSync(join(FIXTURE_ROOT, '.gitignore'), join(root, '.gitignore'));
	cpSync(join(FIXTURE_ROOT, '.gitattributes'), join(root, '.gitattributes'));
	return root;
}

const REPO_ROOT = createRepoCopy();

const STOCKROOM_KINDS = [
	{
		id: 'api-integration',
		environment: 'backend',
		files: ['apps/api/tests/integration/**/*.integration.test.ts'],
		skill: 'api-handlers',
		run: 'pnpm exec vitest run --config vitest.config.integration.mts <file>',
		captures: false,
		in_session: false,
	},
	{
		id: 'web-e2e',
		environment: 'web',
		files: ['apps/web/e2e/**/*.e2e.test.ts'],
		skill: 'web-views',
		before: ['pnpm build'],
		checks: ['pnpm biome lint <files>'],
		run: 'pnpm exec playwright test <file>',
		captures: false,
		in_session: false,
	},
	{
		id: 'web-evidence',
		environment: 'web',
		files: ['apps/web/e2e/**/*.evidence.test.ts'],
		skill: 'web-views',
		run: 'pnpm e2e:evidence <file>',
		dir: 'apps/web',
		captures: true,
		in_session: true,
	},
	{
		id: 'mobile-e2e',
		environment: 'mobile',
		files: ['apps/mobile/e2e/**/*.e2e.test.ts'],
		skill: 'web-views',
		run: 'pnpm exec playwright test <file>',
		captures: false,
		in_session: false,
	},
];
const STOCKROOM_KIND_IDS = STOCKROOM_KINDS.map((kind) => kind.id);

function declareKinds(binding, kinds) {
	for (const environment of binding.environments) environment.tests = environment.tests.filter((entry) => entry.id === 'unit');
	for (const { environment, run, ...kind } of kinds) {
		binding.environments.find((entry) => entry.id === environment).tests.push({ ...kind, run_file: run });
	}
}

function createRepoCopyWithKinds() {
	const root = createRepoCopy();
	const file = join(root, 'harness', 'project.yaml');
	const binding = parseYaml(readFileSync(file, 'utf8'));
	declareKinds(binding, STOCKROOM_KINDS);
	writeFileSync(file, stringifyYaml(binding, { lineWidth: 0 }));
	return root;
}

const KINDS_ROOT = createRepoCopyWithKinds();

function writeHarnessRole(root, name, content) {
	const file = join(root, 'agent-factory', 'roles', `${name}.md`);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, content);
}

function modeEntries() {
	return Object.entries(MODE_FILES).flatMap(([role, modes]) => modes.map((mode) => ({ role, mode })));
}

function modesIndexOf(body) {
	const start = body.indexOf('\n## Modes\n');
	if (start === -1) return '';
	const end = body.indexOf('\n## ', start + 1);
	return end === -1 ? body.slice(start) : body.slice(start, end);
}

function fileOf(manifest, path) {
	const file = manifest.files.find((entry) => entry.path === path);
	assert.ok(file, `manifest has no file ${path}`);
	return file.content.toString('utf8');
}

function descriptionOf(content) {
	const match = content.match(/^description(?::| =) "(.*)"$/m);
	assert.ok(match, 'generated role file has no description line');
	return match[1];
}

function assertFragmentInsideSection(label, body, sectionStart) {
	const marker = body.indexOf(NEW_SYMBOL_MARKER, sectionStart);
	assert.ok(marker > sectionStart, `${label} lacks the search-before-create fragment text after ## Search Before Create`);
	const nextSection = body.indexOf('\n## ', sectionStart + 1);
	assert.ok(nextSection === -1 || marker < nextSection, `${label} places the fragment text outside ## Search Before Create`);
}

function readReviewCore(root) {
	const binding = loadProjectBinding(root);
	const core = readFileSync(join(root, REVIEW_CORE_SOURCE), 'utf8');
	return renderProjectTokens(renderProjectBlocks(core, binding, PROJECT_BLOCK_RENDERERS, REVIEW_CORE_SOURCE), binding, REVIEW_CORE_SOURCE);
}

function renderCore(core, explore, agentsDir) {
	return core.split('{{explore}}').join(explore).split('{{agents-dir}}').join(agentsDir).replace(/^\n+/, '').replace(/\s+$/, '');
}

describe('resolveRoleIncludes', () => {
	test('replaces an include line by the body of the named file', () => {
		const body = 'Intro line\n{{include:shared-core}}\nOutro line\n';
		const resolved = resolveRoleIncludes(body, () => 'Core line one\nCore line two\n');
		assert.equal(resolved, 'Intro line\nCore line one\nCore line two\nOutro line\n');
	});

	test('reads the named file from the roles directory', () => {
		const rolesDir = createRolesDir({ 'shared-core': '## Core\n\nBody of the core.\n' });
		const resolved = resolveRoleIncludes('Head\n{{include:shared-core}}\nTail\n', roleIncludeReader(rolesDir));
		assert.equal(resolved, 'Head\n## Core\n\nBody of the core.\nTail\n');
	});

	test('throws naming the file when the include name is unknown', () => {
		const rolesDir = createRolesDir({ 'shared-core': 'Core\n' });
		assert.throws(() => resolveRoleIncludes('{{include:missing-core}}\n', roleIncludeReader(rolesDir)), /unknown include "missing-core"/);
	});

	test('throws when the included file itself contains an include line', () => {
		const rolesDir = createRolesDir({ outer: 'Outer text\n{{include:inner}}\n', inner: 'Inner text\n' });
		assert.throws(() => resolveRoleIncludes('{{include:outer}}\n', roleIncludeReader(rolesDir)), /nested include/);
	});

	test('throws when the include name is not a plain file name', () => {
		assert.throws(() => resolveRoleIncludes('{{include:../secret}}\n', () => 'x'), /invalid role include name/);
	});

	test('leaves an include token written inline inside a sentence unchanged', () => {
		let reads = 0;
		const body = 'Write {{include:review-core}} on its own line to include a file.\nSecond {{include:other}} mention.\n';
		const resolved = resolveRoleIncludes(body, () => {
			reads += 1;
			return 'SHOULD NOT APPEAR';
		});
		assert.equal(resolved, body);
		assert.equal(reads, 0);
	});

	test('leaves an inline token unchanged next to a resolved include line', () => {
		const body = 'Mentions {{include:core}} inline.\n{{include:core}}\n';
		const resolved = resolveRoleIncludes(body, () => 'Core body\n');
		assert.equal(resolved, 'Mentions {{include:core}} inline.\nCore body\n');
	});

	test('leaves an inline token inside an included file unchanged', () => {
		const resolved = resolveRoleIncludes('{{include:core}}\n', () => 'Core mentions {{include:other}} inline.\n');
		assert.equal(resolved, 'Core mentions {{include:other}} inline.\n');
	});
});

describe('generated role bodies', () => {
	test('render the tokens of an included file for each provider', () => {
		const root = createRepoCopy();
		writeHarnessRole(root, 'review-core', 'Core reads {{agents-dir}}/orchestrator.md and uses {{explore}} fan-out.\n');
		writeHarnessRole(root, 'reviewer', 'Reviewer intro\n{{include:review-core}}\nReviewer outro\n');

		const claude = fileOf(buildClaudeManifest(root), '.claude/agents/reviewer.md');
		assert.ok(claude.includes('Core reads .claude/agents/orchestrator.md and uses Explore fan-out.'));
		assert.ok(claude.includes('Reviewer intro\nCore reads'));
		assert.ok(claude.includes('fan-out.\nReviewer outro'));
		assert.ok(!claude.includes('{{include:'));
		assert.ok(!claude.includes('{{agents-dir}}'));
		assert.ok(!claude.includes('{{explore}}'));

		const codex = fileOf(buildCodexManifest(root), '.codex/agents/reviewer.toml');
		assert.ok(codex.includes('Core reads .codex/agents/orchestrator.md and uses explore fan-out.'));
		assert.ok(!codex.includes('{{include:'));
		assert.ok(!codex.includes('{{agents-dir}}'));
		assert.ok(!codex.includes('{{explore}}'));
	});

	test('fail the build when a role includes an unknown file', () => {
		const root = createRepoCopy();
		writeHarnessRole(root, 'reviewer', 'Reviewer intro\n{{include:no-such-core}}\n');
		assert.throws(() => buildClaudeManifest(root), /unknown include "no-such-core"/);
		assert.throws(() => buildCodexManifest(root), /unknown include "no-such-core"/);
	});

	test('fail the build when an included file includes another file', () => {
		const root = createRepoCopy();
		writeHarnessRole(root, 'second-core', 'Second\n');
		writeHarnessRole(root, 'review-core', 'First\n{{include:second-core}}\n');
		writeHarnessRole(root, 'reviewer', '{{include:review-core}}\n');
		assert.throws(() => buildClaudeManifest(root), /nested include/);
		assert.throws(() => buildCodexManifest(root), /nested include/);
	});

	test('leave an inline include token in a role body unchanged', () => {
		const root = createRepoCopy();
		writeHarnessRole(root, 'reviewer', 'Reviewer says {{include:review-core}} inline in a sentence.\n');
		const claude = fileOf(buildClaudeManifest(root), '.claude/agents/reviewer.md');
		const codex = fileOf(buildCodexManifest(root), '.codex/agents/reviewer.toml');
		assert.ok(claude.includes('Reviewer says {{include:review-core}} inline in a sentence.'));
		assert.ok(codex.includes('Reviewer says {{include:review-core}} inline in a sentence.'));
	});

	test('carry the same review core text in the Claude and Codex reviewer', () => {
		const core = readReviewCore(REPO_ROOT);
		const claude = fileOf(buildClaudeManifest(REPO_ROOT), '.claude/agents/reviewer.md');
		const codex = fileOf(buildCodexManifest(REPO_ROOT), '.codex/agents/reviewer.toml');

		assert.ok(claude.includes(renderCore(core, CLAUDE_EXPLORE, CLAUDE_AGENTS_DIR)));
		assert.ok(codex.includes(renderCore(core, CODEX_EXPLORE, CODEX_AGENTS_DIR)));

		const headings = core.split('\n').filter((line) => /^#{2,3} /.test(line));
		assert.ok(headings.length > 0);
		for (const heading of headings) {
			assert.ok(claude.includes(`${heading}\n`), `Claude reviewer lacks ${heading}`);
			assert.ok(codex.includes(`${heading}\n`), `Codex reviewer lacks ${heading}`);
		}
		assert.ok(!claude.includes('{{include:'));
		assert.ok(!codex.includes('{{include:'));
	});

	function reviewCoreProblems([label, body, explore, agentsDir], core, rendered) {
		return [
			...(body.includes(rendered) ? [] : [`${label} lacks the rendered project tokens`]),
			...(body.includes(renderCore(core, explore, agentsDir)) ? [] : [`${label} lacks the rendered review core text`]),
			...(body.includes('{{project:') ? [`${label} keeps a project token`] : []),
		];
	}

	function reviewBodies(role, claude, codex) {
		return [
			[`Claude ${role}`, fileOf(claude, `${CLAUDE_AGENTS_DIR}/${role}.md`), CLAUDE_EXPLORE, CLAUDE_AGENTS_DIR],
			[`Codex ${role}`, fileOf(codex, `${CODEX_AGENTS_DIR}/${role}.toml`), CODEX_EXPLORE, CODEX_AGENTS_DIR],
		];
	}

	test('render the project tokens of the included review core in the reviewer and every lens on both providers', () => {
		const root = createRepoCopy();
		const source = readFileSync(join(root, REVIEW_CORE_SOURCE), 'utf8');
		writeHarnessRole(
			root,
			'review-core',
			`${source.replace(/\s+$/, '')}\n\nCore issues look like {{project:tracker.issue_prefix}}123; backend docs live in {{project:environments.backend.docs.path}}.\n`,
		);
		const binding = loadProjectBinding(root);
		const backend = binding.environments.find((environment) => environment.id === 'backend');
		const rendered = `Core issues look like ${binding.tracker.issue_prefix}123; backend docs live in ${backend?.docs.path}.`;
		const core = readReviewCore(root);
		const claude = buildClaudeManifest(root);
		const codex = buildCodexManifest(root);
		const bodies = REVIEW_ROLES.flatMap((role) => reviewBodies(role, claude, codex));
		assert.deepEqual(
			bodies.flatMap((entry) => reviewCoreProblems(entry, core, rendered)),
			[],
		);
	});

	test('generate one developer agent with a description and no implementer or test-writer agent on both providers', () => {
		const claude = buildClaudeManifest(REPO_ROOT);
		const codex = buildCodexManifest(REPO_ROOT);
		assert.notEqual(descriptionOf(fileOf(claude, `${CLAUDE_AGENTS_DIR}/developer.md`)), '');
		assert.notEqual(descriptionOf(fileOf(codex, `${CODEX_AGENTS_DIR}/developer.toml`)), '');
		const paths = [...claude.files, ...codex.files].map((entry) => entry.path);
		for (const retired of ['implementer', 'test-writer']) {
			assert.deepEqual(
				paths.filter((path) => path.includes(`/${retired}.`) || path.includes(`/${retired}/`)),
				[],
				`${retired} files are still generated`,
			);
		}
	});

	test('build a role body holding two top-level include lines', () => {
		const root = createRepoCopy();
		writeHarnessRole(root, 'first-core', 'First core text {{explore}}\n');
		writeHarnessRole(root, 'second-core', 'Second core text {{agents-dir}}\n');
		writeHarnessRole(root, 'reviewer', 'Intro\n{{include:first-core}}\nMiddle\n{{include:second-core}}\nOutro\n');

		const claude = fileOf(buildClaudeManifest(root), '.claude/agents/reviewer.md');
		assert.ok(claude.includes('Intro\nFirst core text Explore\nMiddle\nSecond core text .claude/agents\nOutro'));
		assert.ok(!claude.includes('{{include:'));

		const codex = fileOf(buildCodexManifest(root), '.codex/agents/reviewer.toml');
		assert.ok(codex.includes('Intro\nFirst core text explore\nMiddle\nSecond core text .codex/agents\nOutro'));
		assert.ok(!codex.includes('{{include:'));
	});

	test('carry the search-before-create fragment text in the developer on both providers', () => {
		const claude = buildClaudeManifest(REPO_ROOT);
		const codex = buildCodexManifest(REPO_ROOT);
		const bodies = [
			['Claude developer', fileOf(claude, `${CLAUDE_AGENTS_DIR}/developer.md`)],
			['Codex developer', fileOf(codex, `${CODEX_AGENTS_DIR}/developer.toml`)],
		];
		for (const [label, body] of bodies) {
			assert.ok(body.includes(NEW_SYMBOL_MARKER), `${label} lacks the search-before-create fragment text`);
			assert.ok(!body.includes('{{include:'), `${label} keeps an include token`);
		}
	});

	test('place the search-before-create section after Pattern Authority in the developer on both providers', () => {
		const bodies = [
			['Claude developer', fileOf(buildClaudeManifest(REPO_ROOT), `${CLAUDE_AGENTS_DIR}/developer.md`)],
			['Codex developer', fileOf(buildCodexManifest(REPO_ROOT), `${CODEX_AGENTS_DIR}/developer.toml`)],
		];
		for (const [label, body] of bodies) {
			const patternAuthority = body.indexOf('\n## Pattern Authority\n');
			const searchBeforeCreate = body.indexOf('\n## Search Before Create\n');
			assert.ok(patternAuthority >= 0, `${label} lacks ## Pattern Authority`);
			assert.ok(searchBeforeCreate > patternAuthority, `${label} places ## Search Before Create before ## Pattern Authority`);
			assertFragmentInsideSection(label, body, searchBeforeCreate);
		}
	});

	test('list New symbols right after Behaviour removed/changed in the developer Report Format on both providers', () => {
		const bodies = [
			['Claude developer', fileOf(buildClaudeManifest(REPO_ROOT), `${CLAUDE_AGENTS_DIR}/developer.md`)],
			['Codex developer', fileOf(buildCodexManifest(REPO_ROOT), `${CODEX_AGENTS_DIR}/developer.toml`)],
		];
		for (const [label, body] of bodies) {
			const reportFormat = body.indexOf('\n## Report Format\n');
			assert.ok(reportFormat >= 0, `${label} lacks ## Report Format`);
			const behaviour = body.indexOf('\n### Behaviour removed/changed\n', reportFormat);
			assert.ok(behaviour > reportFormat, `${label} Report Format lacks ### Behaviour removed/changed`);
			const nextSubheading = body.indexOf('\n### ', behaviour + 1);
			assert.ok(
				body.startsWith('\n### New symbols\n', nextSubheading),
				`${label} Report Format does not list ### New symbols right after ### Behaviour removed/changed`,
			);
		}
	});

	test('carry both the review core text and the search-before-create fragment text in the reviewer on both providers', () => {
		const core = readReviewCore(REPO_ROOT);
		const bodies = [
			['Claude reviewer', fileOf(buildClaudeManifest(REPO_ROOT), `${CLAUDE_AGENTS_DIR}/reviewer.md`), CLAUDE_EXPLORE, CLAUDE_AGENTS_DIR],
			['Codex reviewer', fileOf(buildCodexManifest(REPO_ROOT), `${CODEX_AGENTS_DIR}/reviewer.toml`), CODEX_EXPLORE, CODEX_AGENTS_DIR],
		];
		for (const [label, body, explore, agentsDir] of bodies) {
			assert.ok(body.includes(renderCore(core, explore, agentsDir)), `${label} lacks the review core text`);
			assert.ok(body.includes(NEW_SYMBOL_MARKER), `${label} lacks the search-before-create fragment text`);
			assert.ok(!body.includes('{{include:'), `${label} keeps an include token`);
		}
	});

	test('carry the review core text with its Orchestrator Claims section in the reviewer and the security reviewer on both providers', () => {
		const core = readReviewCore(REPO_ROOT);
		const claude = buildClaudeManifest(REPO_ROOT);
		const codex = buildCodexManifest(REPO_ROOT);
		for (const role of REVIEW_ROLES) {
			const bodies = [
				[`Claude ${role}`, fileOf(claude, `${CLAUDE_AGENTS_DIR}/${role}.md`), CLAUDE_EXPLORE, CLAUDE_AGENTS_DIR],
				[`Codex ${role}`, fileOf(codex, `${CODEX_AGENTS_DIR}/${role}.toml`), CODEX_EXPLORE, CODEX_AGENTS_DIR],
			];
			for (const [label, body, explore, agentsDir] of bodies) {
				assert.ok(body.includes(renderCore(core, explore, agentsDir)), `${label} lacks the review core text`);
				assert.ok(body.includes('\n## Orchestrator Claims\n'), `${label} lacks ## Orchestrator Claims`);
				assert.ok(body.includes('`--- ORCHESTRATOR CLAIMS ---`'), `${label} lacks the ORCHESTRATOR CLAIMS rule`);
				assert.ok(!body.includes('{{include:'), `${label} keeps an include token`);
			}
		}
	});

	test('place the search-before-create fragment text inside its own section in the reviewer on both providers', () => {
		const bodies = [
			['Claude reviewer', fileOf(buildClaudeManifest(REPO_ROOT), `${CLAUDE_AGENTS_DIR}/reviewer.md`)],
			['Codex reviewer', fileOf(buildCodexManifest(REPO_ROOT), `${CODEX_AGENTS_DIR}/reviewer.toml`)],
		];
		for (const [label, body] of bodies) {
			const searchBeforeCreate = body.indexOf('\n## Search Before Create\n');
			assert.ok(searchBeforeCreate >= 0, `${label} lacks ## Search Before Create`);
			assertFragmentInsideSection(label, body, searchBeforeCreate);
		}
	});

	test('keep the search-before-create fragment text out of the proposal reviewer, the security reviewer and the finding verifier on both providers', () => {
		const claude = buildClaudeManifest(REPO_ROOT);
		const codex = buildCodexManifest(REPO_ROOT);
		for (const role of ['proposal-reviewer', 'reviewer-security', 'finding-verifier']) {
			const claudeBody = fileOf(claude, `${CLAUDE_AGENTS_DIR}/${role}.md`);
			const codexBody = fileOf(codex, `${CODEX_AGENTS_DIR}/${role}.toml`);
			assert.ok(!claudeBody.includes(NEW_SYMBOL_MARKER), `Claude ${role} carries the search-before-create fragment text`);
			assert.ok(!codexBody.includes(NEW_SYMBOL_MARKER), `Codex ${role} carries the search-before-create fragment text`);
		}
	});

	test('should generate the proposal reviewer without the review core and no agent for a deleted review lens on both providers when the harness builds', () => {
		const core = readReviewCore(REPO_ROOT);
		const claude = buildClaudeManifest(REPO_ROOT);
		const codex = buildCodexManifest(REPO_ROOT);
		const problems = [];
		for (const [label, manifest, agentPath, explore, agentsDir] of [
			['Claude', claude, (role) => `${CLAUDE_AGENTS_DIR}/${role}.md`, CLAUDE_EXPLORE, CLAUDE_AGENTS_DIR],
			['Codex', codex, (role) => `${CODEX_AGENTS_DIR}/${role}.toml`, CODEX_EXPLORE, CODEX_AGENTS_DIR],
		]) {
			const proposal = manifest.files.find((entry) => entry.path === agentPath('proposal-reviewer'));
			if (proposal === undefined) problems.push(`${label} lacks ${agentPath('proposal-reviewer')}`);
			else if (proposal.content.toString('utf8').includes(renderCore(core, explore, agentsDir)))
				problems.push(`${label} proposal-reviewer carries the review core text`);
			for (const role of DELETED_REVIEW_ROLES) {
				if (manifest.files.some((entry) => entry.path === agentPath(role))) problems.push(`${label} still generates ${agentPath(role)}`);
			}
		}
		assert.deepEqual(problems, []);
	});

	test('should name the security-review skill under each provider skills folder when the harness builds the security reviewer', () => {
		const claude = fileOf(buildClaudeManifest(REPO_ROOT), `${CLAUDE_AGENTS_DIR}/reviewer-security.md`);
		const codex = fileOf(buildCodexManifest(REPO_ROOT), `${CODEX_AGENTS_DIR}/reviewer-security.toml`);
		assert.deepEqual(
			[claude.includes('.claude/skills/security-review/SKILL.md'), codex.includes('.codex/skills/security-review/SKILL.md')],
			[true, true],
		);
	});

	test('generate no agent for the review core itself', () => {
		const claude = buildClaudeManifest(REPO_ROOT);
		const codex = buildCodexManifest(REPO_ROOT);
		assert.ok(!claude.files.some((file) => file.path.startsWith('.claude/agents/review-core')));
		assert.ok(!codex.files.some((file) => file.path.startsWith('.codex/agents/review-core')));
	});
});

describe('generated mode files', () => {
	function modeFileProblems([label, manifest, modesDir], { role, mode }) {
		const path = `${modesDir}/${role}/${mode}.md`;
		const file = manifest.files.find((entry) => entry.path === path);
		if (file === undefined) return [`${label} manifest lacks ${path}`];
		const text = file.content.toString('utf8');
		if (text.trim() === '') return [`${label} ${path} is empty`];
		return text.includes('{{') ? [`${label} ${path} keeps a token`] : [];
	}

	function nestedAgentProblems([label, manifest, agentsDir]) {
		return manifest.files
			.filter((entry) => entry.path.startsWith(`${agentsDir}/`) && entry.path.slice(agentsDir.length + 1).includes('/'))
			.map((entry) => `${label} writes ${entry.path} inside the agents directory`);
	}

	test('should generate every mode file under each provider modes directory and none under the agents directory when the harness builds', () => {
		const claude = buildClaudeManifest(REPO_ROOT);
		const codex = buildCodexManifest(REPO_ROOT);
		const modeDirs = [
			['Claude', claude, CLAUDE_MODES_DIR],
			['Codex', codex, CODEX_MODES_DIR],
		];
		const agentDirs = [
			['Claude', claude, CLAUDE_AGENTS_DIR],
			['Codex', codex, CODEX_AGENTS_DIR],
		];
		const problems = [
			...modeEntries().flatMap((entry) => modeDirs.flatMap((provider) => modeFileProblems(provider, entry))),
			...agentDirs.flatMap(nestedAgentProblems),
		];
		assert.deepEqual(problems, []);
	});

	test('should generate no implementer or test-writer mode file on either provider when the harness builds', () => {
		const generated = [...buildClaudeManifest(REPO_ROOT).files, ...buildCodexManifest(REPO_ROOT).files].map((entry) => entry.path);
		const problems = [];
		for (const path of REMOVED_MODE_FILES) {
			if (generated.includes(path)) problems.push(`manifest still generates ${path}`);
			if (existsSync(join(REPO_ROOT, path))) problems.push(`${path} still exists`);
		}
		assert.deepEqual(problems, []);
	});

	test('should leave the text of each mode file out of the role bodies that index it when the harness builds', () => {
		const claude = buildClaudeManifest(REPO_ROOT);
		const problems = [];
		for (const { role, mode } of modeEntries()) {
			const path = `${CLAUDE_MODES_DIR}/${role}/${mode}.md`;
			const file = claude.files.find((entry) => entry.path === path);
			if (file === undefined) {
				problems.push(`Claude manifest lacks ${path}`);
				continue;
			}
			const modeText = file.content.toString('utf8').trim();
			for (const bodyRole of MODE_INDEX_BODIES[role] ?? []) {
				if (fileOf(claude, `${CLAUDE_AGENTS_DIR}/${bodyRole}.md`).includes(modeText))
					problems.push(`Claude ${bodyRole} still carries the text of ${path}`);
			}
		}
		assert.deepEqual(problems, []);
	});

	test('should write byte-identical mode files for every provider when a mode source holds no provider token', () => {
		const root = createRepoCopy();
		for (const { role, mode } of modeEntries()) {
			writeHarnessRole(root, `modes/${role}/${mode}`, `${role} ${mode} rules for {{project:tracker.issue_prefix}}123.\n`);
		}
		const prefix = loadProjectBinding(root).tracker.issue_prefix;
		const claude = buildClaudeManifest(root);
		const codex = buildCodexManifest(root);
		const problems = [];
		for (const { role, mode } of modeEntries()) {
			const claudeFile = claude.files.find((entry) => entry.path === `${CLAUDE_MODES_DIR}/${role}/${mode}.md`);
			const codexFile = codex.files.find((entry) => entry.path === `${CODEX_MODES_DIR}/${role}/${mode}.md`);
			if (claudeFile === undefined || codexFile === undefined) {
				problems.push(`${role}/${mode}.md is not generated for every provider`);
				continue;
			}
			if (!claudeFile.content.equals(codexFile.content)) problems.push(`${role}/${mode}.md differs between providers`);
			if (!claudeFile.content.toString('utf8').includes(`${role} ${mode} rules for ${prefix}123.`))
				problems.push(`${role}/${mode}.md lacks its rendered text`);
		}
		assert.deepEqual(problems, []);
	});

	test('should render the provider tokens of a mode source for each provider when the harness builds', () => {
		const root = createRepoCopy();
		writeHarnessRole(root, 'modes/developer/fix', 'Green reads {{modes-dir}}/developer/ui.md and {{agents-dir}}/orchestrator.md with {{explore}}.\n');
		const claude = buildClaudeManifest(root).files.find((entry) => entry.path === `${CLAUDE_MODES_DIR}/developer/fix.md`);
		const codex = buildCodexManifest(root).files.find((entry) => entry.path === `${CODEX_MODES_DIR}/developer/fix.md`);
		assert.equal(
			claude?.content.toString('utf8'),
			'Green reads .claude/agent-modes/developer/ui.md and .claude/agents/orchestrator.md with Explore.\n',
		);
		assert.equal(codex?.content.toString('utf8'), 'Green reads .codex/agent-modes/developer/ui.md and .codex/agents/orchestrator.md with explore.\n');
	});

	test('should fail the build naming the mode source when it holds an unresolved token', () => {
		const root = createRepoCopy();
		writeHarnessRole(root, 'modes/developer/fix', 'Fix rules {{no-such-token}}\n');
		assert.throws(() => buildClaudeManifest(root), /\.agent-factory\/core\/roles\/modes\/developer\/fix\.md/);
		assert.throws(() => buildCodexManifest(root), /\.agent-factory\/core\/roles\/modes\/developer\/fix\.md/);
	});

	test('should report a hand-edited or stale mode file when the drift check runs', () => {
		const root = createRepoCopy();
		writeManifest(root, buildManifest(root));
		assert.deepEqual(checkManifest(root, buildManifest(root)), []);
		const edited = [`${CLAUDE_MODES_DIR}/developer/cycle.md`, `${CODEX_MODES_DIR}/developer/cycle.md`];
		const stale = `${CODEX_MODES_DIR}/developer/retired.md`;
		for (const path of [...edited, stale]) {
			mkdirSync(dirname(join(root, path)), { recursive: true });
			appendFileSync(join(root, path), 'Hand-edited line.\n');
		}
		const problems = checkManifest(root, buildManifest(root));
		assert.deepEqual([...problems].sort(), [...edited.map((path) => `differs: ${path}`), `stale: ${stale}`].sort());
	});

	function modeIndexProblems([label, body, modesDir], role, modes) {
		const index = modesIndexOf(body);
		const missing = modes
			.filter((mode) => !index.includes(`${modesDir}/${role}/${mode}.md`))
			.map((mode) => `${label} ## Modes does not name ${modesDir}/${role}/${mode}.md`);
		return [...(index === '' ? [`${label} lacks a ## Modes index`] : []), ...missing];
	}

	function modeIndexBodies(bodyRole, claude, codex) {
		return [
			[`Claude ${bodyRole}`, fileOf(claude, `${CLAUDE_AGENTS_DIR}/${bodyRole}.md`), CLAUDE_MODES_DIR],
			[`Codex ${bodyRole}`, fileOf(codex, `${CODEX_AGENTS_DIR}/${bodyRole}.toml`), CODEX_MODES_DIR],
		];
	}

	test('should name every mode file of the role in the ## Modes index of each role body on both providers', () => {
		const claude = buildClaudeManifest(REPO_ROOT);
		const codex = buildCodexManifest(REPO_ROOT);
		const problems = Object.entries(MODE_FILES).flatMap(([role, modes]) =>
			(MODE_INDEX_BODIES[role] ?? [])
				.flatMap((bodyRole) => modeIndexBodies(bodyRole, claude, codex))
				.flatMap((entry) => modeIndexProblems(entry, role, modes)),
		);
		assert.deepEqual(problems, []);
	});

	test('should state in the ## Modes index of each role body that the agent reads a mode file in full only when its prompt names that mode and reads no other mode file on both providers', () => {
		const claude = buildClaudeManifest(REPO_ROOT);
		const codex = buildCodexManifest(REPO_ROOT);
		const problems = [];
		for (const bodyRoles of Object.values(MODE_INDEX_BODIES)) {
			for (const bodyRole of bodyRoles) {
				for (const [label, body] of [
					[`Claude ${bodyRole}`, fileOf(claude, `${CLAUDE_AGENTS_DIR}/${bodyRole}.md`)],
					[`Codex ${bodyRole}`, fileOf(codex, `${CODEX_AGENTS_DIR}/${bodyRole}.toml`)],
				]) {
					const onDemand = modesIndexOf(body)
						.split('\n')
						.find(
							(line) =>
								/\bprompt\b/.test(line) &&
								line.split(/(?<=[.:])\s+/).some((clause) => /\bin full\b/.test(clause) && /\bread no other mode file\b/.test(clause)),
						);
					if (onDemand === undefined)
						problems.push(`${label} ## Modes does not read a mode file in full only when its prompt names that mode, and no other mode file`);
				}
			}
		}
		assert.deepEqual(problems, []);
	});

	test('should leave the review core mode index out of the finding verifier on both providers when the harness builds', () => {
		const bodies = [
			['Claude finding-verifier', fileOf(buildClaudeManifest(REPO_ROOT), `${CLAUDE_AGENTS_DIR}/finding-verifier.md`), CLAUDE_MODES_DIR],
			['Codex finding-verifier', fileOf(buildCodexManifest(REPO_ROOT), `${CODEX_AGENTS_DIR}/finding-verifier.toml`), CODEX_MODES_DIR],
		];
		const problems = [];
		for (const [label, body, modesDir] of bodies) {
			if (modesIndexOf(body) !== '') problems.push(`${label} carries a ## Modes index`);
			if (body.includes(`${modesDir}/review-core/delta.md`)) problems.push(`${label} names ${modesDir}/review-core/delta.md`);
		}
		assert.deepEqual(problems, []);
	});

	function reviewIndexProblems([label, body]) {
		const count = body.split('\n## Modes\n').length - 1;
		const carried = count === 1 ? [] : [`${label} carries ${count} ## Modes indexes`];
		const modes = body.indexOf('\n## Modes\n');
		const coreRules = body.lastIndexOf('\n## Rules\n', modes);
		if (coreRules === -1) return [...carried, `${label} places ## Modes before the review core`];
		if (!body.slice(coreRules + 1, modes).includes('\n## ')) return carried;
		return [...carried, `${label} places a section between the review core and ## Modes`];
	}

	test('should carry the review core mode index exactly once, right after the review core, in the reviewer and every lens on both providers', () => {
		const claude = buildClaudeManifest(REPO_ROOT);
		const codex = buildCodexManifest(REPO_ROOT);
		const bodies = REVIEW_ROLES.flatMap((role) => [
			[`Claude ${role}`, fileOf(claude, `${CLAUDE_AGENTS_DIR}/${role}.md`)],
			[`Codex ${role}`, fileOf(codex, `${CODEX_AGENTS_DIR}/${role}.toml`)],
		]);
		assert.deepEqual(bodies.flatMap(reviewIndexProblems), []);
	});

	test('should point the Codex developer platform notes at the mode files rather than at sections of its body', () => {
		const body = fileOf(buildCodexManifest(REPO_ROOT), `${CODEX_AGENTS_DIR}/developer.toml`);
		const start = body.indexOf('\n## Platform notes (Codex)\n');
		assert.ok(start >= 0, 'Codex developer lacks ## Platform notes (Codex)');
		const end = body.indexOf('\n## ', start + 1);
		const notes = end === -1 ? body.slice(start) : body.slice(start, end);
		for (const mode of ['cycle', 'artifact']) {
			assert.ok(notes.includes(`${CODEX_MODES_DIR}/developer/${mode}.md`), `the platform notes do not name the ${mode} mode file`);
		}
		assert.ok(!notes.includes('of your body'), 'the platform notes still point at a section of the developer body');
	});

	test('should confine the Codex developer artifact batch to the exploration note when planning lives in Linear', () => {
		const body = fileOf(buildCodexManifest(REPO_ROOT), `${CODEX_AGENTS_DIR}/developer.toml`);
		const start = body.indexOf('\n## Platform notes (Codex)\n');
		const end = body.indexOf('\n## ', start + 1);
		const notes = end === -1 ? body.slice(start) : body.slice(start, end);
		const line = notes.split('\n').find((candidate) => candidate.includes(`${CODEX_MODES_DIR}/developer/artifact.md`)) ?? '';
		assert.deepEqual(
			[line.includes('.agent-runs/explorations/'), line.includes('openspec'), line.includes('openspec/progress/explorations/')],
			[true, false, false],
		);
	});

	test('should not tell the Codex proposal-reviewer it reviews OpenSpec change artifacts or runs openspec validate', () => {
		const body = fileOf(buildCodexManifest(REPO_ROOT), `${CODEX_AGENTS_DIR}/proposal-reviewer.toml`);
		assert.deepEqual(
			[body.includes('You review OpenSpec change artifacts'), body.includes('openspec validate'), body.includes('OpenSpec')],
			[false, false, false],
		);
	});

	test('should name the cycle mode in the cycle launch template and no retired developer mode in the orchestrator on both providers', () => {
		const builds = [
			['Claude', buildClaudeManifest(REPO_ROOT), `${CLAUDE_AGENTS_DIR}/orchestrator.md`, CLAUDE_MODES_DIR],
			['Codex', buildCodexManifest(REPO_ROOT), `${CODEX_AGENTS_DIR}/orchestrator.md`, CODEX_MODES_DIR],
		];
		const problems = [];
		for (const [label, manifest, orchestrator, modesDir] of builds) {
			const launch = manifest.files.find((entry) => entry.path === `${modesDir}/orchestrator/launch/cycle.md`);
			if (launch === undefined) problems.push(`${label} generates no cycle launch template`);
			else if (!/\bcycle\b/.test(launch.content.toString('utf8'))) problems.push(`${label} cycle launch template does not name the cycle mode`);
			const body = fileOf(manifest, orchestrator);
			for (const retired of ['contract-red', 'green-close', 'implementer', 'test-writer']) {
				if (body.includes(`/${retired}`)) problems.push(`${label} orchestrator still names a ${retired} mode file`);
			}
		}
		assert.deepEqual(problems, []);
	});
});

describe('status block and verify-runner', () => {
	const STATUS_BLOCK_ROLES = [
		'developer',
		'reviewer',
		'reviewer-security',
		'design-reviewer',
		'finding-verifier',
		'proposal-reviewer',
		'revert-planner',
		'deliverer',
		'verify-runner',
	];

	function statusBlockLines() {
		const fragment = readFileSync(join(PACKAGE_DIR, 'roles', 'status-block.md'), 'utf8');
		const lines = fragment.split('\n').filter((line) => /^(?:Files|Tests|Problems): /.test(line));
		assert.equal(lines.length, 3, 'agent-factory/roles/status-block.md lacks its Files, Tests and Problems lines');
		return lines;
	}

	function environmentCheckCommands() {
		const binding = loadProjectBinding(REPO_ROOT);
		const commands = binding.environments.flatMap((environment) => environment.checks ?? []);
		assert.ok(commands.length > 0, 'the binding declares no environment checks');
		return commands;
	}

	function riskRuleOf(body) {
		return body.split('\n').find((line) => line.startsWith('- **Risk.**')) ?? '';
	}

	function statusBodies(role, claude, codex) {
		return [
			[`Claude ${role}`, fileOf(claude, `${CLAUDE_AGENTS_DIR}/${role}.md`)],
			[`Codex ${role}`, fileOf(codex, `${CODEX_AGENTS_DIR}/${role}.toml`)],
		];
	}

	function lacking(lines, [label, body]) {
		return lines.filter((line) => !body.includes(line)).map((line) => `${label} lacks the status block line ${line}`);
	}

	function carrying(lines, [label, body]) {
		return lines.filter((line) => body.includes(line)).map((line) => `${label} carries the status block line ${line}`);
	}

	test('should carry the status block lines in every replying sub-agent and not in the orchestrator when the harness builds on both providers', () => {
		const claude = buildClaudeManifest(REPO_ROOT);
		const codex = buildCodexManifest(REPO_ROOT);
		const lines = statusBlockLines();
		const orchestrators = [
			['Claude orchestrator', fileOf(claude, `${CLAUDE_AGENTS_DIR}/orchestrator.md`)],
			['Codex orchestrator', fileOf(codex, `${CODEX_AGENTS_DIR}/orchestrator.md`)],
		];
		const problems = [
			...STATUS_BLOCK_ROLES.flatMap((role) => statusBodies(role, claude, codex)).flatMap((entry) => lacking(lines, entry)),
			...orchestrators.flatMap((entry) => carrying(lines, entry)),
		];
		assert.deepEqual(problems, []);
	});

	function carriedCommands(commands, [label, body]) {
		return commands.filter((command) => body.includes(command)).map((command) => `${label} carries the verification command ${command}`);
	}

	function lackedTables(tables, [label, body]) {
		return tables.filter((table) => !body.includes(table)).map((table) => `${label} lacks the rendered table ${table.split('\n')[0]}`);
	}

	test('should launch verify-runner with no environment check in the verify-runner launch template and carry the environment-checks and test-kinds tables in the verify-runner agent when the harness builds on both providers', () => {
		const claude = buildClaudeManifest(REPO_ROOT);
		const codex = buildCodexManifest(REPO_ROOT);
		const commands = environmentCheckCommands();
		const binding = loadProjectBinding(REPO_ROOT);
		const tables = [renderEnvironmentChecksBlock(binding), renderTestKindsBlock(binding)];
		const launches = [
			['Claude verify-runner launch', fileOf(claude, `${CLAUDE_MODES_DIR}/orchestrator/launch/verify-runner.md`)],
			['Codex verify-runner launch', fileOf(codex, `${CODEX_MODES_DIR}/orchestrator/launch/verify-runner.md`)],
		];
		const agents = [
			['Claude verify-runner', fileOf(claude, `${CLAUDE_AGENTS_DIR}/verify-runner.md`)],
			['Codex verify-runner', fileOf(codex, `${CODEX_AGENTS_DIR}/verify-runner.toml`)],
		];
		const problems = [...launches.flatMap((entry) => carriedCommands(commands, entry)), ...agents.flatMap((entry) => lackedTables(tables, entry))];
		assert.deepEqual(problems, []);
	});

	const flat = (body) => body.replace(/\s+/g, ' ');

	const cells = (line) =>
		line
			.split('|')
			.slice(1, -1)
			.map((cell) => cell.trim());

	function uiCellProblems(provider, deliver, uiExpected) {
		const header = deliver.split('\n').find((line) => line.startsWith('| Kind |'));
		const uiIndex = header === undefined ? -1 : cells(header).indexOf('UI');
		if (uiIndex === -1) return [`${provider} deliver.md test-kinds table has no UI column`];
		return Object.entries(uiExpected).flatMap(([id, expected]) => {
			const row = deliver.split('\n').find((line) => line.startsWith(`| ${id} |`));
			const actual = row === undefined ? undefined : cells(row)[uiIndex];
			return actual === expected ? [] : [`${provider} deliver.md ${id} UI is ${actual}, expected ${expected}`];
		});
	}

	function definesByOtherColumn(body) {
		return (
			/\bUI kinds? (is|are|means|=)\b[^.]{0,80}(\bIn session\b[^.]{0,20}\bno\b|environment[^.]{0,60}UI (root|source))/i.test(body) ||
			/\bUI kinds? \((the kinds )?[^)]{0,80}(\bIn session\b[^)]{0,20}\bno\b|environment[^)]{0,60}UI (root|source))/i.test(body)
		);
	}

	function uiModeProblems(provider, name, body) {
		return [
			...(name === 'steps/deliver.md' && !/UI kinds?/.test(body) ? [`${provider} ${name} does not mention the UI kind`] : []),
			...(definesByOtherColumn(body) ? [`${provider} ${name} defines the UI kind by In session or by an environment UI root`] : []),
			...(/UI root/i.test(body) ? [`${provider} ${name} still defines the UI kind by an environment UI root`] : []),
		];
	}

	function uiProviderProblems([provider, manifest, modesDir], table, uiExpected) {
		const deliver = fileOf(manifest, `${modesDir}/orchestrator/steps/deliver.md`);
		const defined = /`UI` column[^.]{0,80}\byes\b|\bUI\b column[^.]{0,80}\byes\b/i.test(flat(deliver));
		return [
			...(deliver.includes(table) ? [] : [`${provider} deliver.md does not render the test-kinds table`]),
			...uiCellProblems(provider, deliver, uiExpected),
			...MODE_FILES['orchestrator/steps']
				.map((step) => `steps/${step}.md`)
				.flatMap((name) => uiModeProblems(provider, name, flat(fileOf(manifest, `${modesDir}/orchestrator/${name}`)))),
			...(defined ? [] : [`${provider} deliver.md does not define the UI kind by its UI column being yes`]),
		];
	}

	test('should render the test-kinds table with its UI column and define the UI kind by that column in every rendered orchestrator mode when the harness builds on both providers', () => {
		const binding = loadProjectBinding(KINDS_ROOT);
		const table = renderTestKindsBlock(binding);
		const uiExpected = {
			'api-integration': 'no',
			'web-e2e': 'yes',
			'web-evidence': 'yes',
			'mobile-e2e': 'yes',
		};
		const providers = [
			['Claude', buildClaudeManifest(KINDS_ROOT), CLAUDE_MODES_DIR],
			['Codex', buildCodexManifest(KINDS_ROOT), CODEX_MODES_DIR],
		];
		assert.deepEqual(
			providers.flatMap((provider) => uiProviderProblems(provider, table, uiExpected)),
			[],
		);
	});

	function riskRuleProblems([label, body]) {
		const rule = riskRuleOf(body);
		if (rule === '') return [`${label} has no Risk rule`];
		const lacked = ['`risk: high`', 'database migration', 'shared or public contract'].filter((marker) => !rule.includes(marker));
		const named = ['deletes code', 'refactor', 'simplification', 'domain design', 'domain rule'].filter((marker) => rule.includes(marker));
		return [...lacked.map((marker) => `${label} Risk rule lacks ${marker}`), ...named.map((marker) => `${label} Risk rule still names ${marker}`)];
	}

	test('should mark only migrations and shared or public contracts as risk high in the orchestrator plan mode when the harness builds on both providers', () => {
		const plans = [
			['Claude orchestrator plan mode', fileOf(buildClaudeManifest(REPO_ROOT), `${CLAUDE_MODES_DIR}/orchestrator/steps/plan.md`)],
			['Codex orchestrator plan mode', fileOf(buildCodexManifest(REPO_ROOT), `${CODEX_MODES_DIR}/orchestrator/steps/plan.md`)],
		];
		assert.deepEqual(plans.flatMap(riskRuleProblems), []);
	});
});

describe('project.yaml verification and CI bindings', () => {
	function projectYaml() {
		return parseYaml(readFileSync(join(FIXTURE_ROOT, 'harness', 'project.yaml'), 'utf8'));
	}

	test('should list the biome check on apps/web among the web checks when the project binds the session verification', () => {
		const web = projectYaml().environments.find((environment) => environment.id === 'web');
		assert.ok((web?.checks ?? []).includes('pnpm biome check apps/web'));
	});

	test('should lint explicit files with biome lint when the project binds ci.lint_files', () => {
		assert.ok(projectYaml().ci.lint_files.startsWith('pnpm biome lint'));
	});

	test('should bind no draft gate reason when the CI check is skipped on drafts', () => {
		assert.equal('draft' in projectYaml().ci.gate_reasons, false);
	});
});

describe('environment-checks and test-kinds blocks', () => {
	const HARNESS_COMMAND = 'zz-build && zz-check';
	const HARNESS_CHECKS = [HARNESS_COMMAND, 'pnpm biome lint harness scripts'];

	function rowOf(block, id) {
		return block.split('\n').find((line) => line.startsWith(`| ${id} |`));
	}

	function bindingWithoutHarness() {
		const binding = structuredClone(loadProjectBinding(KINDS_ROOT));
		delete binding.tests.verification.harness;
		return binding;
	}

	test('should register the environment-checks and test-kinds renderers', () => {
		assert.deepEqual(
			['environment-checks', 'test-kinds'].filter((name) => !Object.hasOwn(PROJECT_BLOCK_RENDERERS, name)),
			[],
		);
	});

	function environmentRowProblems(block, environment) {
		const row = rowOf(block, environment.id);
		if (row === undefined) return [`no row for ${environment.id}`];
		const expected = [
			...(environment.tests.find((entry) => entry.id === 'unit')?.unit_projects ?? []),
			...(environment.ui?.source === undefined ? [] : [environment.ui.source]),
			...(environment.checks ?? []),
		];
		return expected.filter((value) => !row.includes(value)).map((value) => `${environment.id} row lacks ${value}`);
	}

	test('should give each environment of the binding a row with its unit projects, its ui root and every check when the block renders the repository binding', () => {
		const binding = loadProjectBinding(KINDS_ROOT);
		const block = renderEnvironmentChecksBlock(binding);
		assert.deepEqual(
			binding.environments.flatMap((environment) => environmentRowProblems(block, environment)),
			[],
		);
	});

	test('should give the harness row the harness command and the explicit-file lint of harness scripts when the binding has tests.verification.harness', () => {
		const binding = structuredClone(loadProjectBinding(KINDS_ROOT));
		binding.tests.verification.harness = HARNESS_COMMAND;
		binding.harness = { docs: { path: '.agent-factory/core/', read_in_full: ['README.md'] } };
		const block = renderEnvironmentChecksBlock(binding);
		const row = rowOf(block, 'harness');
		assert.ok(row !== undefined, 'the block has no harness row');
		assert.deepEqual(
			HARNESS_CHECKS.filter((command) => !row.includes(command)),
			[],
		);
	});

	test('Repro F1 should export the harness row checks of environment-checks as harness_checks when the binding has tests.verification.harness', () => {
		const binding = structuredClone(loadProjectBinding(KINDS_ROOT));
		binding.tests.verification.harness = HARNESS_COMMAND;
		binding.harness = { docs: { path: '.agent-factory/core/', read_in_full: ['README.md'] } };

		const exported = JSON.parse(buildAgentFactoryBinding(binding));

		assert.deepEqual(exported.harness_checks, HARNESS_CHECKS);
		assert.deepEqual(
			exported.environments.map((environment) => environment.id),
			binding.environments.map((environment) => environment.id),
		);
	});

	function exportedHarnessChecks(harness, harnessTest) {
		const binding = structuredClone(loadProjectBinding(KINDS_ROOT));
		Object.assign(binding.tests.verification, { harness, harness_test: harnessTest });
		binding.harness = { docs: { path: '.agent-factory/core/', read_in_full: ['README.md'] } };
		return JSON.parse(buildAgentFactoryBinding(binding)).harness_checks;
	}

	test('should also declare the harness command without its trailing test when the harness command ends with it', () => {
		const checks = exportedHarnessChecks(`${HARNESS_COMMAND} && zz-test`, 'zz-test');

		assert.deepEqual([...checks].sort(), [`${HARNESS_COMMAND} && zz-test`, HARNESS_COMMAND, 'pnpm biome lint harness scripts'].sort());
	});

	for (const [title, harnessTest] of [
		['the binding declares no harness test', undefined],
		['the harness test is not the last command', 'zz-build'],
	]) {
		test(`should declare the harness row checks unchanged when ${title}`, () => {
			assert.deepEqual(exportedHarnessChecks(HARNESS_COMMAND, harnessTest), HARNESS_CHECKS);
		});
	}

	test('should export no harness_checks when the binding has no tests.verification.harness', () => {
		assert.deepEqual(JSON.parse(buildAgentFactoryBinding(bindingWithoutHarness())).harness_checks, []);
	});

	test('should give the block no harness row when the binding has no tests.verification.harness', () => {
		const block = renderEnvironmentChecksBlock(bindingWithoutHarness());
		assert.equal(rowOf(block, 'harness'), undefined);
	});

	function kindRowProblems(block, kind) {
		const row = rowOf(block, kind.id);
		if (row === undefined) return [`no row for ${kind.id}`];
		const expected = [
			kind.environment,
			...kind.files,
			kind.skill,
			...(kind.before ?? []),
			...(kind.checks ?? []),
			kind.run_file,
			...(kind.dir === undefined ? [] : [kind.dir]),
		];
		return expected.filter((value) => !row.includes(value)).map((value) => `${kind.id} row lacks ${value}`);
	}

	test('should render the Stockroom test kinds with their environment, files, skill, before, checks, run and dir when the block renders the repository binding', () => {
		const binding = loadProjectBinding(KINDS_ROOT);
		const block = renderTestKindsBlock(binding);
		assert.deepEqual(
			testKinds(binding).map((kind) => kind.id),
			STOCKROOM_KIND_IDS,
		);
		assert.deepEqual(
			testKinds(binding).flatMap((kind) => kindRowProblems(block, kind)),
			[],
		);
	});

	test('should mark in session and captures only on the evidence kind when the binding declares the Stockroom kinds', () => {
		const binding = loadProjectBinding(KINDS_ROOT);
		assert.deepEqual(
			testKinds(binding)
				.filter((kind) => kind.in_session === true || kind.captures === true)
				.map((kind) => kind.id),
			['web-evidence'],
		);
	});

	test('should render a UI column that is yes only for the kinds whose environment declares ui.source when the block renders the repository binding', () => {
		const binding = loadProjectBinding(KINDS_ROOT);
		const block = renderTestKindsBlock(binding);
		const lines = block.split('\n');
		const cells = (line) =>
			line
				.split('|')
				.slice(1, -1)
				.map((cell) => cell.trim());
		const uiIndex = cells(lines[0]).indexOf('UI');
		assert.notEqual(uiIndex, -1, 'the header has no UI column');
		const problems = [];
		for (const kind of testKinds(binding)) {
			const environment = binding.environments.find((candidate) => candidate.id === kind.environment);
			const expected = environment?.ui?.source === undefined ? 'no' : 'yes';
			const row = rowOf(block, kind.id);
			const actual = row === undefined ? undefined : cells(row)[uiIndex];
			if (actual !== expected) problems.push(`${kind.id} UI is ${actual}, expected ${expected}`);
		}
		assert.deepEqual(problems, []);
	});

	test('should render no in the UI column for a kind whose environment has no ui when the binding drops the ui of that environment', () => {
		const binding = structuredClone(loadProjectBinding(KINDS_ROOT));
		const web = binding.environments.find((environment) => environment.id === 'web');
		delete web.ui;
		const block = renderTestKindsBlock(binding);
		const uiIndex = block
			.split('\n')[0]
			.split('|')
			.slice(1, -1)
			.map((cell) => cell.trim())
			.indexOf('UI');
		const row = rowOf(block, 'web-e2e');
		assert.ok(row !== undefined, 'no web-e2e row');
		assert.equal(
			row
				.split('|')
				.slice(1, -1)
				.map((cell) => cell.trim())[uiIndex],
			'no',
		);
	});

	test('should state that there is no test kind when the binding declares kinds: []', () => {
		const binding = structuredClone(loadProjectBinding(KINDS_ROOT));
		for (const environment of binding.environments) environment.tests = environment.tests.filter((entry) => entry.id === 'unit');
		const block = renderTestKindsBlock(binding);
		assert.match(block, /no test kind/i);
		assert.equal(
			STOCKROOM_KIND_IDS.some((id) => block.includes(id)),
			false,
		);
	});
});

describe('generated skills', () => {
	test('keep an include token written in a SKILL.md unchanged for both providers', () => {
		const root = createRepoCopy();
		const skillDir = join(root, '.agents', 'skills', 'fake-include-skill');
		mkdirSync(skillDir, { recursive: true });
		const skill = [
			'---',
			'name: fake-include-skill',
			'description: Skill that mentions the include token.',
			'---',
			'',
			'Write {{include:review-core}} inline in a sentence.',
			'{{include:review-core}}',
			'{{include:no-such-core}}',
			'',
		].join('\n');
		writeFileSync(join(skillDir, 'SKILL.md'), skill);

		const claude = fileOf(buildClaudeManifest(root), '.claude/skills/fake-include-skill/SKILL.md');
		const codex = fileOf(buildCodexManifest(root), '.codex/skills/fake-include-skill/SKILL.md');
		assert.equal(claude, skill);
		assert.equal(codex, skill);
	});
});

describe('continue-agent token', () => {
	const claudeContinuation = "`SendMessage` addressed to that agent's id (the id returned when you launched it)";
	const codexContinuation = '`followup_task` addressed to that same agent';
	const claudeForegroundLaunch = "an `Agent` call with its role's `model` (your role body › Rules) and `run_in_background: false`";
	const roleNames = /\b(?:orchestrator|developer|reviewer|lens|verifier|revert-planner)\b/;

	test('render a continuation that names no role, with each provider keeping its own mechanism', () => {
		const root = createRepoCopy();
		writeHarnessRole(root, 'reviewer', 'Continue it with [{{continue-agent}}] now.\n');
		const rendered = [
			['Claude', fileOf(buildClaudeManifest(root), `${CLAUDE_AGENTS_DIR}/reviewer.md`), claudeContinuation],
			['Codex', fileOf(buildCodexManifest(root), `${CODEX_AGENTS_DIR}/reviewer.toml`), codexContinuation],
		];
		for (const [label, body, expected] of rendered) {
			const match = body.match(/Continue it with \[(.*)\] now\./);
			assert.ok(match, `${label} lacks the rendered continuation`);
			assert.equal(match[1], expected, `${label} renders another continuation mechanism`);
			assert.doesNotMatch(match[1], roleNames, `${label} continuation names a role`);
		}
	});

	const AGENT_TOKENS = ['{{continue-agent}}', '{{reuse-agent}}', '{{foreground-launch}}'];

	function keptTokens([label, body]) {
		return AGENT_TOKENS.filter((token) => body.includes(token)).map((token) => `${label} orchestrator keeps the ${token} token`);
	}

	function agentProblems([label, body, foregroundLaunch]) {
		const retired = ['implementer', 'test-writer'].filter((role) => body.includes(role));
		const launch = `Do not end your turn to wait for a sub-agent: every launch is ${foregroundLaunch},`;
		return [
			...keptTokens([label, body]),
			...(body.includes('developer') ? [] : [`${label} orchestrator does not name the developer`]),
			...retired.map((role) => `${label} orchestrator still names the ${role}`),
			...(body.includes(launch) ? [] : [`${label} orchestrator does not render its foreground launch`]),
		];
	}

	test('should render the agent tokens and name the developer and no retired role when the generated orchestrator is built on both providers', () => {
		const orchestrators = [
			['Claude', fileOf(buildClaudeManifest(REPO_ROOT), `${CLAUDE_AGENTS_DIR}/orchestrator.md`), claudeForegroundLaunch],
			['Codex', fileOf(buildCodexManifest(REPO_ROOT), `${CODEX_AGENTS_DIR}/orchestrator.md`), '`spawn_agent` followed by `wait_agent` on it'],
		];
		assert.deepEqual(orchestrators.flatMap(agentProblems), []);
	});

	test('should state the tracker tool resolution rule and the later-turn pull request sentence when the generated orchestrator is built on both providers', () => {
		const orchestrators = [
			['Claude', fileOf(buildClaudeManifest(REPO_ROOT), `${CLAUDE_AGENTS_DIR}/orchestrator.md`)],
			['Codex', fileOf(buildCodexManifest(REPO_ROOT), `${CODEX_AGENTS_DIR}/orchestrator.md`)],
		];
		const problems = [];
		for (const [label, body] of orchestrators) {
			if (!body.includes('Tracker: <issue> not moved to <state>')) problems.push(`${label} orchestrator lacks the not moved report`);
			if (!body.includes('the tool whose name ends with the same operation')) problems.push(`${label} orchestrator lacks the tool resolution rule`);
			if (!body.includes('Review comments in later turns')) problems.push(`${label} orchestrator lacks the later-turn pull request sentence`);
		}
		assert.deepEqual(problems, []);
	});

	function orchestratorText(manifest, agentsDir, modesDir) {
		const steps = manifest.files.filter((entry) => entry.path.startsWith(`${modesDir}/orchestrator/steps/`));
		return [fileOf(manifest, `${agentsDir}/orchestrator.md`), ...steps.map((entry) => entry.content.toString('utf8'))].join('\n');
	}

	function claudeReuseProblems(reuse) {
		const fresh =
			'launch a fresh agent of the same role and environment in the foreground with its template, the `Digest: <path>` line and a handover';
		return [
			...(reuse.startsWith(fresh) ? [] : [`Claude Agent reuse does not launch a fresh foreground agent with a handover: ${reuse}`]),
			...(reuse.includes(claudeContinuation) || reuse.includes('`followup_task`') ? ['Claude Agent reuse still continues the agent'] : []),
		];
	}

	function codexReuseProblems(reuse) {
		const continued = 'continue it with `followup_task` addressed to that same agent and `wait_agent` for its reply';
		return [
			...(reuse.startsWith(continued) ? [] : [`Codex Agent reuse does not continue the agent and wait on it: ${reuse}`]),
			...(reuse.includes('fresh agent') ? ['Codex Agent reuse launches a fresh agent'] : []),
		];
	}

	test('should render Agent reuse as a fresh foreground agent on Claude and as a waited continuation on Codex when the orchestrator body and its steps are built', () => {
		const modes = [
			['Claude', orchestratorText(buildClaudeManifest(REPO_ROOT), CLAUDE_AGENTS_DIR, CLAUDE_MODES_DIR)],
			['Codex', orchestratorText(buildCodexManifest(REPO_ROOT), CODEX_AGENTS_DIR, CODEX_MODES_DIR)],
		];
		const reuseOf = (body) => body.match(/To reuse it, (.*?)\. A new entry/)?.[1] ?? '';
		const [[, claude], [, codex]] = modes;
		const problems = [...modes.flatMap(keptTokens), ...claudeReuseProblems(reuseOf(claude)), ...codexReuseProblems(reuseOf(codex))];
		assert.deepEqual(problems, []);
	});

	test('should keep the provider continuation for the risk high intent reply when the developer decision step is built on both providers', () => {
		const modes = [
			['Claude', fileOf(buildClaudeManifest(REPO_ROOT), `${CLAUDE_MODES_DIR}/orchestrator/steps/decide-developer.md`), claudeContinuation],
			['Codex', fileOf(buildCodexManifest(REPO_ROOT), `${CODEX_MODES_DIR}/orchestrator/steps/decide-developer.md`), codexContinuation],
		];
		const problems = [];
		for (const [label, body, expected] of modes)
			if (!body.includes(`then continue the **same** agent with ${expected}, sending \`OK\` or a concrete correction`))
				problems.push(`${label} intent reply does not continue the same agent with its provider mechanism`);
		assert.deepEqual(problems, []);
	});

	function launchReuseProblems([label, body, launch, reuse]) {
		const launchMatch = body.match(/Launch with \[(.*)\] now\./);
		const reuseMatch = body.match(/To reuse it, \[(.*)\] now\./);
		const named = [launchMatch, reuseMatch].filter((match) => match && roleNames.test(match[1]));
		return [
			...(launchMatch?.[1] === launch ? [] : [`${label} renders another foreground launch: ${launchMatch?.[1]}`]),
			...(reuseMatch && reuse.test(reuseMatch[1]) ? [] : [`${label} renders another agent reuse: ${reuseMatch?.[1]}`]),
			...named.map((match) => `${label} rendered token names a role: ${match[1]}`),
		];
	}

	test('should render the foreground launch and the agent reuse of each provider when any role body carries the tokens', () => {
		const root = createRepoCopy();
		writeHarnessRole(root, 'reviewer', 'Launch with [{{foreground-launch}}] now.\nTo reuse it, [{{reuse-agent}}] now.\n');
		const rendered = [
			[
				'Claude',
				fileOf(buildClaudeManifest(root), `${CLAUDE_AGENTS_DIR}/reviewer.md`),
				claudeForegroundLaunch,
				/^launch a fresh agent of the same role and environment in the foreground with its template, the `Digest: <path>` line and a handover/,
			],
			[
				'Codex',
				fileOf(buildCodexManifest(root), `${CODEX_AGENTS_DIR}/reviewer.toml`),
				'`spawn_agent` followed by `wait_agent` on it',
				/^continue it with `followup_task` addressed to that same agent and `wait_agent` for its reply/,
			],
		];
		assert.deepEqual(rendered.flatMap(launchReuseProblems), []);
	});

	test('should leave no agent launch token unrendered in any generated file when the real harness is built on both providers', () => {
		const tokens = ['{{continue-agent}}', '{{reuse-agent}}', '{{foreground-launch}}'];
		const problems = [];
		for (const [label, manifest] of [
			['Claude', buildClaudeManifest(REPO_ROOT)],
			['Codex', buildCodexManifest(REPO_ROOT)],
		])
			for (const file of manifest.files) {
				const content = file.content.toString('utf8');
				for (const token of tokens) if (content.includes(token)) problems.push(`${label} ${file.path} keeps ${token}`);
			}
		assert.deepEqual(problems, []);
	});
});

describe('explore-launch token', () => {
	const exploreLaunchToken = '{{explore-launch}}';
	const launchOf = (body) => body.match(/Launch Explore with \[(.*)\] now\./)?.[1] ?? '';

	function renderedLaunches() {
		const root = createRepoCopy();
		writeHarnessRole(root, 'reviewer', `Launch Explore with [${exploreLaunchToken}] now.\n`);
		return {
			claude: contentOrError(() => fileOf(buildClaudeManifest(root), `${CLAUDE_AGENTS_DIR}/reviewer.md`)),
			codex: contentOrError(() => fileOf(buildCodexManifest(root), `${CODEX_AGENTS_DIR}/reviewer.toml`)),
		};
	}

	function claudeExploreProblems(launch, body) {
		return [
			...(launch.includes(CLAUDE_EXPLORE) ? [] : [`Claude launch does not name ${CLAUDE_EXPLORE}: ${launch || body.slice(0, 200)}`]),
			...(launch.includes('`Agent`') ? [] : [`Claude launch does not name the Agent call: ${launch}`]),
			...(launch.includes('model: "haiku"') ? [] : [`Claude launch lacks model: "haiku": ${launch}`]),
		];
	}

	function codexExploreProblems(launch, body) {
		return [
			...(launch.includes(CODEX_EXPLORE) ? [] : [`Codex launch does not name ${CODEX_EXPLORE}: ${launch || body.slice(0, 200)}`]),
			...(/model\s*[:=]/.test(launch) ? [`Codex launch carries a model argument: ${launch}`] : []),
		];
	}

	function keptExploreToken([label, body]) {
		const kept = !body.startsWith('build threw:') && body.includes(exploreLaunchToken);
		return kept ? [`${label} reviewer keeps the explore-launch token`] : [];
	}

	test('should render an Explore launch on the haiku model on Claude and the explore agent with no model argument on Codex when a role body carries the token', () => {
		const { claude, codex } = renderedLaunches();
		const problems = [
			...claudeExploreProblems(launchOf(claude), claude),
			...codexExploreProblems(launchOf(codex), codex),
			...[
				['Claude', claude],
				['Codex', codex],
			].flatMap(keptExploreToken),
		];
		assert.deepEqual(problems, []);
	});

	function exploreStepProblems([label, launch, manifest, paths]) {
		const missing =
			launch === ''
				? [`${label} renders no Explore launch for the token`]
				: paths.filter((path) => !fileOf(manifest, path).includes(launch)).map((path) => `${label} ${path} lacks the rendered Explore launch`);
		const kept = manifest.files
			.filter((file) => file.content.toString('utf8').includes(exploreLaunchToken))
			.map((file) => `${label} ${file.path} keeps ${exploreLaunchToken}`);
		return [...missing, ...kept];
	}

	test('should carry the provider Explore launch in the orchestrator plan step and leave no explore-launch token unrendered when the real harness is built on both providers', () => {
		const { claude, codex } = renderedLaunches();
		const providers = [
			['Claude', launchOf(claude), buildClaudeManifest(REPO_ROOT), [`${CLAUDE_MODES_DIR}/orchestrator/steps/plan.md`]],
			['Codex', launchOf(codex), buildCodexManifest(REPO_ROOT), [`${CODEX_MODES_DIR}/orchestrator/steps/plan.md`]],
		];
		assert.deepEqual(providers.flatMap(exploreStepProblems), []);
	});
});

describe('launch models', () => {
	const launchedRoles = [
		['developer', 'developer'],
		['reviewer', 'reviewer'],
		['reviewer-security', 'reviewer-security'],
		['design-reviewer', 'design-reviewer'],
		['finding-verifier', 'finding-verifier'],
		['proposal-reviewer', 'proposal-reviewer'],
		['revert-planner', 'revert-planner'],
		['deliverer', 'deliverer'],
		['verify-runner', 'verify-runner'],
		[CLAUDE_EXPLORE, 'explore'],
	];
	const claudeOrchestratorPath = `${CLAUDE_AGENTS_DIR}/orchestrator.md`;
	const codexOrchestratorPath = `${CODEX_AGENTS_DIR}/orchestrator.md`;
	const codeReviewSkill = 'skills/code-review-pr/SKILL.md';
	const frontmatterModel = 'pass its frontmatter `model`';
	const codexNeverOverride = 'NEVER pass a `model`, tier or effort override when launching a sub-agent';

	function expectedAliases(root) {
		const neutral = parseYaml(readFileSync(join(root, 'agent-factory', 'roles.yaml'), 'utf8'));
		const claude = parseYaml(readFileSync(join(root, 'agent-factory', 'providers', 'claude.yaml'), 'utf8'));
		return Object.fromEntries(
			launchedRoles.map(([name, role]) => [name, claude.tiers[neutral.roles[role].tier]?.match(/^claude-([a-z]+)-/)?.[1] ?? '']),
		);
	}

	function launchModelOf(body, name) {
		const named = `\`${name}\``;
		for (const line of body.split('\n')) {
			const at = line.indexOf(named);
			if (at === -1) continue;
			const model = line.slice(at + named.length).match(/model: "([^"]*)"/);
			if (model) return model[1];
		}
		return '';
	}

	function launchModelProblems(body, aliases) {
		const problems = [];
		for (const [name] of launchedRoles) {
			const found = launchModelOf(body, name);
			if (found !== aliases[name]) problems.push(`${name}: expected model: "${aliases[name]}", found "${found}"`);
		}
		return problems;
	}

	test('should name each launched role with its tier model alias on the same line when the real Claude orchestrator is built', () => {
		const orchestrator = fileOf(buildClaudeManifest(REPO_ROOT), claudeOrchestratorPath);
		assert.deepEqual(launchModelProblems(orchestrator, expectedAliases(REPO_ROOT)), []);
	});

	test('should launch builders on sonnet, prime roles on opus, the design-reviewer on sonnet and light roles on haiku when the Claude orchestrator is built from the current tiers', () => {
		const orchestrator = fileOf(buildClaudeManifest(REPO_ROOT), claudeOrchestratorPath);
		const found = Object.fromEntries(launchedRoles.map(([name]) => [name, launchModelOf(orchestrator, name)]));
		assert.deepEqual(found, {
			developer: 'sonnet',
			reviewer: 'opus',
			'reviewer-security': 'opus',
			'design-reviewer': 'sonnet',
			'finding-verifier': 'sonnet',
			'proposal-reviewer': 'opus',
			'revert-planner': 'haiku',
			deliverer: 'haiku',
			'verify-runner': 'haiku',
			[CLAUDE_EXPLORE]: 'haiku',
		});
	});

	test('should launch the developer on haiku and keep the other roles when the Claude builder tier maps to a haiku slug', () => {
		const root = createRepoCopy();
		const providerPath = join(root, 'agent-factory', 'providers', 'claude.yaml');
		const provider = readFileSync(providerPath, 'utf8');
		assert.match(provider, /^ {2}builder: claude-sonnet-5-5$/m, 'fixture claude.yaml maps builder to sonnet');
		writeFileSync(providerPath, provider.replace(/^ {2}builder: claude-sonnet-5-5$/m, '  builder: claude-haiku-5-5'));
		const orchestrator = contentOrError(() => fileOf(buildClaudeManifest(root), claudeOrchestratorPath));
		const aliases = expectedAliases(root);
		assert.equal(aliases.developer, 'haiku');
		assert.equal(aliases.reviewer, 'opus');
		assert.deepEqual(launchModelProblems(orchestrator, aliases), []);
	});

	test('should throw naming the launched role and its slug when its Claude tier maps to a slug with no Agent model alias', () => {
		const root = createRepoCopy();
		const providerPath = join(root, 'agent-factory', 'providers', 'claude.yaml');
		const provider = readFileSync(providerPath, 'utf8');
		assert.match(provider, /^ {2}builder: claude-sonnet-5-5$/m, 'fixture claude.yaml maps builder to sonnet');
		writeFileSync(providerPath, provider.replace(/^ {2}builder: claude-sonnet-5-5$/m, '  builder: gpt-5-codex'));
		assert.throws(() => buildClaudeManifest(root), /developer tier to "gpt-5-codex", which names no Agent model alias/);
	});

	test('should drop the model override ban and keep the effort ban when the real Claude orchestrator is built', () => {
		const orchestrator = fileOf(buildClaudeManifest(REPO_ROOT), claudeOrchestratorPath);
		const problems = [];
		if (orchestrator.includes('NEVER pass a `model`, tier or effort override')) problems.push('Claude orchestrator still bans every model override');
		if (orchestrator.includes('is the only model override')) problems.push('Claude orchestrator still calls the Explore model the only override');
		if (!orchestrator.split('\n').some((line) => /never pass .*effort/i.test(line)))
			problems.push('Claude orchestrator no longer forbids an effort override');
		assert.deepEqual(problems, []);
	});

	test('should name the model in the Claude foreground launch when a role body carries the token', () => {
		const root = createRepoCopy();
		writeHarnessRole(root, 'reviewer', 'Launch with [{{foreground-launch}}] now.\n');
		const body = contentOrError(() => fileOf(buildClaudeManifest(root), `${CLAUDE_AGENTS_DIR}/reviewer.md`));
		const launch = body.match(/Launch with \[(.*)\] now\./)?.[1] ?? '';
		assert.match(launch, /model/);
	});

	test('should not pass the agent file frontmatter model on Claude and keep it on Codex when the code-review-pr skill is built', () => {
		const claude = fileOf(buildClaudeManifest(REPO_ROOT), `.claude/${codeReviewSkill}`);
		const codex = fileOf(buildCodexManifest(REPO_ROOT), `.codex/${codeReviewSkill}`);
		const problems = [];
		if (claude.includes(frontmatterModel)) problems.push('Claude code-review-pr still passes the frontmatter model');
		if (!codex.includes(frontmatterModel)) problems.push('Codex code-review-pr lost its frontmatter model paragraph');
		assert.deepEqual(problems, []);
	});

	test('should keep the Codex orchestrator model override ban and no model launch line when the real Codex orchestrator is built', () => {
		const orchestrator = fileOf(buildCodexManifest(REPO_ROOT), codexOrchestratorPath);
		const problems = [];
		if (!orchestrator.includes(codexNeverOverride)) problems.push('Codex orchestrator lost its model override ban');
		const modelLines = orchestrator.split('\n').filter((line) => line.includes('model: "'));
		if (modelLines.length > 0) problems.push(`Codex orchestrator carries model launch lines: ${modelLines.join(' | ')}`);
		assert.deepEqual(problems, []);
	});

	test('should leave no launch token unrendered in any generated file when the real harness is built on both providers', () => {
		const problems = [];
		for (const [label, manifest] of [
			['Claude', buildClaudeManifest(REPO_ROOT)],
			['Codex', buildCodexManifest(REPO_ROOT)],
		])
			for (const file of manifest.files)
				if (file.content.toString('utf8').includes('{{launch')) problems.push(`${label} ${file.path} keeps a {{launch token`);
		assert.deepEqual(problems, []);
	});
});

describe('token log instruction of the orchestrator', () => {
	test('should forbid --no-tokens and carry no Codex run sentence when the real Claude orchestrator is built', () => {
		const orchestrator = fileOf(buildClaudeManifest(REPO_ROOT), `${CLAUDE_AGENTS_DIR}/orchestrator.md`);
		assert.deepEqual([orchestrator.includes('Never pass `--no-tokens` to `init`'), orchestrator.includes('A Codex run')], [true, false]);
	});

	test('should pass --no-tokens to init and carry no receiver script when the real Codex orchestrator is built', () => {
		const orchestrator = fileOf(buildCodexManifest(REPO_ROOT), `${CODEX_AGENTS_DIR}/orchestrator.md`);
		assert.deepEqual([orchestrator.includes('pass `--no-tokens` to `init`'), orchestrator.includes('start-otel-receiver')], [true, false]);
	});
});

describe('readBatchSkills', () => {
	const neutralWith = (testWriter) => ({
		roles: {
			orchestrator: { skills: ['alpha-skill'] },
			developer: { skills: ['alpha-skill', 'beta-skill', 'ghost-skill'], ...testWriter },
		},
	});

	test('should return the skill names of each declared batch per role when every skill is registered and exists', () => {
		const skillsDir = createSkillsDir(['alpha-skill', 'beta-skill']);
		const neutral = neutralWith({ batch_skills: { close: ['alpha-skill', 'beta-skill'], contract: ['beta-skill'] } });
		const result = contentOrError(() => readBatchSkills(neutral, skillsDir));
		assert.deepEqual(result?.developer, { close: ['alpha-skill', 'beta-skill'], contract: ['beta-skill'] });
	});

	test('should declare no batch for a role when it has no batch_skills key', () => {
		const skillsDir = createSkillsDir(['alpha-skill', 'beta-skill']);
		const neutral = neutralWith({ batch_skills: { close: ['alpha-skill'] } });
		const result = contentOrError(() => readBatchSkills(neutral, skillsDir));
		assert.deepEqual(result, { orchestrator: {}, developer: { close: ['alpha-skill'] } });
	});

	test('should throw naming the role, batch and skill when a batch skill is not in the role skills list', () => {
		const skillsDir = createSkillsDir(['alpha-skill', 'beta-skill', 'outsider-skill']);
		const neutral = neutralWith({ batch_skills: { close: ['alpha-skill', 'outsider-skill'] } });
		const message = thrownMessage(() => readBatchSkills(neutral, skillsDir));
		assert.deepEqual(missingNames(message, ['developer', 'close', 'outsider-skill']), [], `message: ${message}`);
		assert.deepEqual(missingNames(message, ['alpha-skill']), ['alpha-skill'], `message names the registered skill: ${message}`);
	});

	test('should accept a batch declared with an empty list when the role declares other batches', () => {
		const skillsDir = createSkillsDir(['alpha-skill', 'beta-skill']);
		const neutral = neutralWith({ batch_skills: { close: ['alpha-skill'], artifact: [] } });
		const result = contentOrError(() => readBatchSkills(neutral, skillsDir));
		assert.deepEqual(result?.developer, { close: ['alpha-skill'], artifact: [] });
	});

	test('should throw naming the role, batch and skill when the batch skill has no SKILL.md source', () => {
		const skillsDir = createSkillsDir(['alpha-skill', 'beta-skill']);
		const neutral = neutralWith({ batch_skills: { contract: ['ghost-skill'] } });
		const message = thrownMessage(() => readBatchSkills(neutral, skillsDir));
		assert.deepEqual(missingNames(message, ['developer', 'contract', 'ghost-skill']), [], `message: ${message}`);
	});

	test('should throw naming the role when batch_skills is a list instead of a mapping', () => {
		const skillsDir = createSkillsDir(['alpha-skill', 'beta-skill']);
		const neutral = neutralWith({ batch_skills: ['alpha-skill'] });
		const message = thrownMessage(() => readBatchSkills(neutral, skillsDir));
		assert.notEqual(message, '');
		assert.deepEqual(missingNames(message, ['developer']), [], `message: ${message}`);
	});

	test('should throw naming the role when batch_skills is a scalar instead of a mapping', () => {
		const skillsDir = createSkillsDir(['alpha-skill', 'beta-skill']);
		const neutral = neutralWith({ batch_skills: 'alpha-skill' });
		const message = thrownMessage(() => readBatchSkills(neutral, skillsDir));
		assert.notEqual(message, '');
		assert.deepEqual(missingNames(message, ['developer']), [], `message: ${message}`);
	});

	test('should throw naming the role and batch when a batch maps to a single name instead of a list', () => {
		const skillsDir = createSkillsDir(['alpha-skill', 'beta-skill']);
		const neutral = neutralWith({ batch_skills: { close: 'alpha-skill' } });
		const message = thrownMessage(() => readBatchSkills(neutral, skillsDir));
		assert.notEqual(message, '');
		assert.deepEqual(missingNames(message, ['developer', 'close']), [], `message: ${message}`);
	});

	test('should throw naming the role and batch when a batch lists a skill that is not a string', () => {
		const skillsDir = createSkillsDir(['alpha-skill', 'beta-skill']);
		const neutral = neutralWith({ batch_skills: { contract: ['alpha-skill', 42] } });
		const message = thrownMessage(() => readBatchSkills(neutral, skillsDir));
		assert.notEqual(message, '');
		assert.deepEqual(missingNames(message, ['developer', 'contract']), [], `message: ${message}`);
	});

	test('should throw naming the role and batch when a batch lists a blank skill name', () => {
		const skillsDir = createSkillsDir(['alpha-skill', 'beta-skill']);
		const neutral = neutralWith({ batch_skills: { contract: ['  '] } });
		const message = thrownMessage(() => readBatchSkills(neutral, skillsDir));
		assert.notEqual(message, '');
		assert.deepEqual(missingNames(message, ['developer', 'contract']), [], `message: ${message}`);
	});

	test('should declare no batch for a role when its batch_skills is an empty mapping', () => {
		const skillsDir = createSkillsDir(['alpha-skill', 'beta-skill']);
		const neutral = neutralWith({ batch_skills: {} });
		const result = contentOrError(() => readBatchSkills(neutral, skillsDir));
		assert.deepEqual(result, { orchestrator: {}, developer: {} });
	});
});

describe('renderBatchSkillsTokens', () => {
	const batchSkills = { developer: { close: ['alpha-skill', 'beta-skill'], contract: ['beta-skill'] }, orchestrator: { plan: ['alpha-skill'] } };

	test('should replace the token by one skill path line per batch skill under the Claude skills directory', () => {
		const rendered = contentOrError(() =>
			renderBatchSkillsTokens('Before\n{{batch-skills:developer.close}}\nAfter\n', batchSkills, '.claude/skills', new Set()),
		);
		assert.equal(rendered, `Before\n${skillLines('.claude/skills', ['alpha-skill', 'beta-skill'])}\nAfter\n`);
	});

	test('should replace the token by one skill path line per batch skill under the Codex skills directory', () => {
		const rendered = contentOrError(() =>
			renderBatchSkillsTokens('Before\n{{batch-skills:developer.close}}\nAfter\n', batchSkills, '.codex/skills', new Set()),
		);
		assert.equal(rendered, `Before\n${skillLines('.codex/skills', ['alpha-skill', 'beta-skill'])}\nAfter\n`);
	});

	test('should render every token of the text and record each referenced batch when the text names several batches', () => {
		const referenced = new Set();
		const rendered = contentOrError(() =>
			renderBatchSkillsTokens(
				'{{batch-skills:developer.contract}}\nMiddle\n{{batch-skills:orchestrator.plan}}\n',
				batchSkills,
				'.claude/skills',
				referenced,
			),
		);
		assert.equal(rendered, `${skillLines('.claude/skills', ['beta-skill'])}\nMiddle\n${skillLines('.claude/skills', ['alpha-skill'])}\n`);
		assert.deepEqual([...referenced].sort(), ['developer.contract', 'orchestrator.plan']);
	});

	test('should return the text unchanged and record no batch when the text holds no token', () => {
		const referenced = new Set();
		const text = 'Plain text naming {{agents-dir}} and no batch.\n';
		const rendered = contentOrError(() => renderBatchSkillsTokens(text, batchSkills, '.claude/skills', referenced));
		assert.equal(rendered, text);
		assert.deepEqual([...referenced], []);
	});

	test('should throw naming the role when the token names an unknown role', () => {
		const message = thrownMessage(() => renderBatchSkillsTokens('{{batch-skills:ghost-role.close}}\n', batchSkills, '.claude/skills', new Set()));
		assert.deepEqual(missingNames(message, ['ghost-role']), [], `message: ${message}`);
		assert.doesNotMatch(message, /not implemented/);
	});

	test('should throw naming the role and batch when the token names a batch the role does not declare', () => {
		const message = thrownMessage(() => renderBatchSkillsTokens('{{batch-skills:developer.ghost}}\n', batchSkills, '.claude/skills', new Set()));
		assert.deepEqual(missingNames(message, ['developer', 'ghost']), [], `message: ${message}`);
	});

	test('should keep the indent of the token line on every rendered skill line when the token stands alone on an indented line', () => {
		const rendered = contentOrError(() =>
			renderBatchSkillsTokens('- Step:\n   {{batch-skills:developer.close}}\nAfter\n', batchSkills, '.claude/skills', new Set()),
		);
		assert.equal(rendered, '- Step:\n   `.claude/skills/alpha-skill/SKILL.md`\n   `.claude/skills/beta-skill/SKILL.md`\nAfter\n');
	});

	test('should keep a tab indent on every rendered skill line when the token line is indented with a tab', () => {
		const rendered = contentOrError(() => renderBatchSkillsTokens('\t{{batch-skills:developer.close}}\n', batchSkills, '.codex/skills', new Set()));
		assert.equal(rendered, '\t`.codex/skills/alpha-skill/SKILL.md`\n\t`.codex/skills/beta-skill/SKILL.md`\n');
	});

	test('should start the following skill lines at column zero when text precedes the token on its line', () => {
		const rendered = contentOrError(() =>
			renderBatchSkillsTokens('  Read: {{batch-skills:developer.close}}\n', batchSkills, '.claude/skills', new Set()),
		);
		assert.equal(rendered, '  Read: `.claude/skills/alpha-skill/SKILL.md`\n`.claude/skills/beta-skill/SKILL.md`\n');
	});
});

describe('batch skills in the generated harness', () => {
	const batchToken = '{{batch-skills:developer.close}}';
	const batchNames = ['api-handlers', 'web-views'];

	test('should render the batch skill paths in a role body, a mode file and a process skill on both providers when sources use the token', () => {
		const root = createRepoCopy();
		declareBatchSkills(root, 'developer', { close: batchNames, artifact: ['explore'] });
		appendToSource(root, 'agent-factory/roles/developer.md', `Batch skills:\n${batchToken}`);
		appendToSource(root, 'agent-factory/roles/modes/developer/fix.md', `Batch skills:\n${batchToken}`);
		appendToSource(root, 'agent-factory/skills/task/SKILL.md', `Batch skills:\n${batchToken}`);
		const outputs = [
			['Claude role body', () => fileOf(buildClaudeManifest(root), `${CLAUDE_AGENTS_DIR}/developer.md`), '.claude/skills'],
			['Claude mode file', () => fileOf(buildClaudeManifest(root), `${CLAUDE_MODES_DIR}/developer/fix.md`), '.claude/skills'],
			['Claude process skill', () => fileOf(buildClaudeManifest(root), '.claude/skills/task/SKILL.md'), '.claude/skills'],
			['Codex role body', () => fileOf(buildCodexManifest(root), `${CODEX_AGENTS_DIR}/developer.toml`), '.codex/skills'],
			['Codex mode file', () => fileOf(buildCodexManifest(root), `${CODEX_MODES_DIR}/developer/fix.md`), '.codex/skills'],
			['Codex process skill', () => fileOf(buildCodexManifest(root), '.codex/skills/task/SKILL.md'), '.codex/skills'],
		];
		const problems = [];
		for (const [label, read, skillsDir] of outputs) {
			const content = contentOrError(read);
			if (!content.includes(`Batch skills:\n${skillLines(skillsDir, batchNames)}`))
				problems.push(`${label} lacks the batch skill lines: ${content.slice(0, 200)}`);
			if (!content.startsWith('build threw:') && content.includes('{{batch-skills:')) problems.push(`${label} keeps the batch skills token`);
		}
		assert.deepEqual(problems, []);
	});

	test('should fail the build naming the role and batch when a declared batch is referenced by no source', () => {
		const root = createRepoCopy();
		declareBatchSkills(root, 'developer', { close: batchNames, artifact: ['explore'] });
		for (const build of [buildClaudeManifest, buildCodexManifest]) {
			const message = thrownMessage(() => build(root));
			assert.deepEqual(missingNames(message, ['developer', 'close']), [], `${build.name} message: ${message}`);
		}
	});

	test('should fail the build naming the role, batch and skill when a batch skill is not in the role skills list', () => {
		const root = createRepoCopy();
		declareBatchSkills(root, 'developer', { close: ['api-handlers', 'test-impact'], artifact: ['explore'] }, ['api-handlers', 'explore']);
		appendToSource(root, 'agent-factory/roles/modes/developer/fix.md', batchToken);
		for (const build of [buildClaudeManifest, buildCodexManifest]) {
			const message = thrownMessage(() => build(root));
			assert.deepEqual(missingNames(message, ['developer', 'close', 'test-impact']), [], `${build.name} message: ${message}`);
		}
	});

	test('should fail the build naming the role and batch when a source token names a batch the role does not declare', () => {
		const root = createRepoCopy();
		declareBatchSkills(root, 'developer', { close: batchNames, artifact: ['explore'] });
		appendToSource(root, 'agent-factory/roles/modes/developer/fix.md', batchToken);
		appendToSource(root, 'agent-factory/roles/modes/developer/ui.md', '{{batch-skills:developer.ghost}}');
		for (const build of [buildClaudeManifest, buildCodexManifest]) {
			const message = thrownMessage(() => build(root));
			assert.deepEqual(missingNames(message, ['developer', 'ghost']), [], `${build.name} message: ${message}`);
			assert.doesNotMatch(message, /unresolved/i, `${build.name} message: ${message}`);
		}
	});

	test('should fail the build naming the role and batch when a declared batch maps to a single name instead of a list', () => {
		const root = createRepoCopy();
		const rolesPath = join(root, 'agent-factory', 'roles.yaml');
		const roles = readFileSync(rolesPath, 'utf8');
		const artifactLine = /\n {6}artifact: \[[^\]\n]*\]\n/;
		assert.match(roles, artifactLine, 'fixture roles.yaml declares developer.batch_skills.artifact');
		writeFileSync(rolesPath, roles.replace(artifactLine, '\n      artifact: api-handlers\n'));
		for (const build of [buildClaudeManifest, buildCodexManifest]) {
			const message = thrownMessage(() => build(root));
			assert.notEqual(message, '', `${build.name} built without error`);
			assert.deepEqual(missingNames(message, ['developer', 'artifact']), [], `${build.name} message: ${message}`);
		}
	});

	test('should indent every batch skill line of a generated mode file when the source token stands alone on an indented line', () => {
		const root = createRepoCopy();
		declareBatchSkills(root, 'developer', { close: batchNames, artifact: ['explore'] });
		appendToSource(root, 'agent-factory/roles/modes/developer/fix.md', `- Batch skills:\n  ${batchToken}`);
		const problems = [];
		for (const [label, read, skillsDir] of [
			['Claude', () => fileOf(buildClaudeManifest(root), `${CLAUDE_MODES_DIR}/developer/fix.md`), '.claude/skills'],
			['Codex', () => fileOf(buildCodexManifest(root), `${CODEX_MODES_DIR}/developer/fix.md`), '.codex/skills'],
		]) {
			const content = contentOrError(read);
			const expected = `- Batch skills:\n${batchNames.map((name) => `  \`${skillsDir}/${name}/SKILL.md\``).join('\n')}`;
			if (!content.includes(expected)) problems.push(`${label} mode file lacks the indented batch skill lines: ${content.slice(0, 200)}`);
		}
		assert.deepEqual(problems, []);
	});

	test('should render None in the mode files of both providers when a referenced batch is declared with an empty list', () => {
		const root = createRepoCopy();
		const rolesPath = join(root, 'agent-factory', 'roles.yaml');
		const roles = readFileSync(rolesPath, 'utf8');
		const artifactLine = /\n {6}artifact: \[[^\]\n]*\]\n/;
		assert.match(roles, artifactLine, 'fixture roles.yaml declares developer.batch_skills.artifact');
		writeFileSync(rolesPath, roles.replace(artifactLine, '\n      artifact: []\n'));
		const artifactMode = readFileSync(join(root, 'agent-factory/roles/modes/developer/artifact.md'), 'utf8');
		assert.ok(artifactMode.includes('{{batch-skills:developer.artifact}}'), 'fixture artifact.md keeps the token');
		for (const [build, modesDir] of [
			[buildClaudeManifest, CLAUDE_MODES_DIR],
			[buildCodexManifest, CODEX_MODES_DIR],
		]) {
			const content = contentOrError(() => fileOf(build(root), `${modesDir}/developer/artifact.md`));
			assert.ok(content.includes('Skills` lists every skill an artifact batch needs'), `${build.name} mode file: ${content.slice(0, 200)}`);
			assert.match(content, /below[^\n]*:\nNone\n/, `${build.name} lists None for the empty batch`);
		}
	});
});

describe('agent-factory binding', () => {
	const BINDING_PATH = '.agent-factory/binding.json';
	const KIND_KEYS = ['id', 'files', 'dir', 'run', 'checks', 'in_session', 'captures'];

	function projectYaml() {
		return parseYaml(readFileSync(join(FIXTURE_ROOT, 'harness', 'project.yaml'), 'utf8'));
	}

	function asObject(built) {
		return typeof built === 'string' || Buffer.isBuffer(built) ? JSON.parse(built.toString('utf8')) : built;
	}

	let fixtureCopy;
	const fixtureRoot = () => {
		fixtureCopy ??= createRepoCopy();
		return fixtureCopy;
	};

	test('should write the binding with its exact key set when the manifest is built', () => {
		const manifest = buildManifest(fixtureRoot());
		const written = JSON.parse(fileOf(manifest, BINDING_PATH));
		assert.deepEqual(Object.keys(written).sort(), ['ci', 'code_roots', 'conventions', 'environments', 'harness_checks', 'tests', 'tracker']);
		assert.deepEqual(Object.keys(written.tracker), ['name']);
		assert.deepEqual(Object.keys(written.tests).sort(), ['kinds', 'support', 'ui_evidence_dir', 'verification']);
		assert.deepEqual(Object.keys(written.tests.verification), ['package_typecheck']);
		assert.deepEqual(Object.keys(written.ci).sort(), ['base_branch', 'format_files', 'lint_files', 'main_branch']);
		for (const environment of written.environments) {
			assert.ok(
				Object.keys(environment).every((key) => ['id', 'paths', 'unit', 'checks'].includes(key)),
				`environment ${environment.id} keys ${Object.keys(environment)}`,
			);
			for (const key of ['id', 'paths', 'unit', 'checks']) assert.ok(Object.hasOwn(environment, key), `environment ${environment.id} has ${key}`);
		}
		for (const kind of written.tests.kinds) {
			assert.ok(
				Object.keys(kind).every((key) => KIND_KEYS.includes(key)),
				`kind ${kind.id} keys ${Object.keys(kind)}`,
			);
			for (const key of ['id', 'files', 'run', 'in_session', 'captures']) {
				assert.ok(Object.hasOwn(kind, key), `kind ${kind.id} has ${key}`);
			}
		}
	});

	test('should copy the values of harness/project.yaml when the binding is built', () => {
		const yaml = projectYaml();
		const written = JSON.parse(fileOf(buildManifest(fixtureRoot()), BINDING_PATH));
		assert.deepEqual(written.code_roots, yaml.code_roots);
		const unitOf = (environment) => environment.tests.find((entry) => entry.id === 'unit');
		assert.deepEqual(written.tests.support, yaml.tests.support);
		assert.equal(written.tests.ui_evidence_dir, yaml.tests.ui_evidence_dir);
		assert.equal(written.tests.verification.package_typecheck, yaml.tests.verification.package_typecheck);
		assert.equal(written.ci.lint_files, yaml.ci.lint_files);
		assert.equal(written.ci.format_files, yaml.ci.format_files);
		assert.equal(written.ci.base_branch, yaml.ci.base_branch);
		assert.equal(written.ci.main_branch, yaml.ci.main_branch);
		assert.deepEqual(
			written.environments.map(({ checks: _checks, ...environment }) => environment),
			yaml.environments.map((environment) => ({
				id: environment.id,
				paths: environment.paths,
				unit: JSON.parse(
					JSON.stringify({
						files: unitOf(environment).files,
						run_file: unitOf(environment).run_file,
						unit_projects: unitOf(environment).unit_projects,
					}),
				),
			})),
		);
		assert.deepEqual(written.tracker, { name: yaml.tracker.name });
		assert.deepEqual(
			written.environments.map((environment) => environment.checks),
			yaml.environments.map((environment) => [...(environment.checks ?? []), ...[unitOf(environment).run ?? []].flat()]),
		);
		assert.deepEqual(
			written.tests.kinds.map((kind) => [kind.id, kind.files, kind.dir, kind.run, kind.checks, kind.in_session, kind.captures]),
			testKinds(yaml).map((kind) => [kind.id, kind.files, kind.dir, kind.run_file, kind.checks, kind.in_session, kind.captures]),
		);
	});

	test('should list the conventions docs of every environment and the skills folder as grantable sources when the binding is built', () => {
		const written = JSON.parse(fileOf(buildManifest(fixtureRoot()), BINDING_PATH));
		const expected = [
			...projectYaml().environments.map((environment) => `${environment.docs.path}${environment.docs.conventions}`),
			'biome.json',
			'.agents/skills/',
		];
		assert.deepEqual([...written.conventions.sources].sort(), expected.sort());
		assert.ok(written.conventions.sources.includes('apps/api/docs/conventions.md'));
	});

	test('should list the generated copies and harness/project.yaml as never-grantable entries when the binding is built', () => {
		const written = JSON.parse(fileOf(buildManifest(fixtureRoot()), BINDING_PATH));
		assert.deepEqual(
			[...written.conventions.generated].sort(),
			[
				'.claude/rules/',
				'.claude/skills/',
				'.codex/skills/',
				'AGENTS.md',
				'CLAUDE.md',
				'apps/backend/AGENTS.md',
				'apps/web/AGENTS.md',
				'harness/project.yaml',
			].sort(),
		);
	});

	test('should list every generated rules AGENTS.md of an app as a generated entry when the binding is built', () => {
		const manifest = buildManifest(fixtureRoot());
		const rulesAgents = manifest.files.map((entry) => entry.path).filter((path) => /^apps\/.+\/AGENTS\.md$/.test(path));
		const written = JSON.parse(fileOf(manifest, BINDING_PATH));
		assert.ok(rulesAgents.length > 0, 'the fixture generates no app AGENTS.md');
		assert.deepEqual(
			rulesAgents.filter((path) => !written.conventions.generated.includes(path)),
			[],
		);
	});

	function sourcesWithLintConfig(lintConfig) {
		const root = createRepoCopy();
		const file = join(root, 'harness', 'project.yaml');
		const yaml = parseYaml(readFileSync(file, 'utf8'));
		if (lintConfig === undefined) delete yaml.ci.lint_config;
		else yaml.ci.lint_config = lintConfig;
		writeFileSync(file, stringifyYaml(yaml));
		return JSON.parse(fileOf(buildManifest(root), BINDING_PATH)).conventions.sources;
	}

	test('should add every ci.lint_config path to the sources when the binding lists linter configs', () => {
		const sources = sourcesWithLintConfig(['biome.json', 'eslint.config.js']);
		assert.deepEqual(
			['biome.json', 'eslint.config.js'].filter((path) => !sources.includes(path)),
			[],
		);
	});

	test('should add no linter config to the sources when ci.lint_config is none or missing', () => {
		for (const lintConfig of ['none', undefined]) {
			const sources = sourcesWithLintConfig(lintConfig);
			assert.deepEqual(
				sources.filter((path) => path !== '.agents/skills/' && !path.endsWith('.md')),
				[],
				`lint_config ${lintConfig}`,
			);
		}
	});

	test('should add the design conventions to the sources only when design.conventions is not none', () => {
		const root = createRepoCopy();
		const file = join(root, 'harness', 'project.yaml');
		const yaml = parseYaml(readFileSync(file, 'utf8'));
		assert.equal(yaml.design.conventions, 'none');
		const without = JSON.parse(fileOf(buildManifest(root), BINDING_PATH)).conventions.sources;
		assert.equal(
			without.some((path) => path.includes('design')),
			false,
		);
		yaml.design.conventions = 'docs/design/conventions.md';
		writeFileSync(file, stringifyYaml(yaml));
		const withDesign = JSON.parse(fileOf(buildManifest(root), BINDING_PATH)).conventions.sources;
		assert.ok(withDesign.includes('docs/design/conventions.md'), withDesign.join(', '));
	});

	test('should add nothing for an environment when its docs.conventions is none', () => {
		const root = createRepoCopy();
		const file = join(root, 'harness', 'project.yaml');
		const yaml = parseYaml(readFileSync(file, 'utf8'));
		yaml.environments[0].docs.conventions = 'none';
		writeFileSync(file, stringifyYaml(yaml));
		const sources = JSON.parse(fileOf(buildManifest(root), BINDING_PATH)).conventions.sources;
		assert.equal(sources.includes('apps/api/docs/none'), false);
		assert.equal(sources.includes('apps/api/docs/conventions.md'), false);
		assert.ok(sources.includes('apps/web/docs/conventions.md'));
	});

	test('should return from buildAgentFactoryBinding what the manifest writes when the same project binding is given', () => {
		const built = asObject(buildAgentFactoryBinding(loadProjectBinding(fixtureRoot())));
		assert.deepEqual(built, JSON.parse(fileOf(buildManifest(fixtureRoot()), BINDING_PATH)));
	});

	test('should carry each environment gate and only the tracker name when buildAgentFactoryBinding is given a project binding', () => {
		const binding = structuredClone(loadProjectBinding(fixtureRoot()));
		for (const environment of binding.environments) environment.checks = [`zz-test ${environment.id}`];
		binding.tracker.name = 'zz-tracker';

		const built = asObject(buildAgentFactoryBinding(binding));

		assert.deepEqual(
			built.environments.map((environment) => environment.checks[0]),
			binding.environments.map((environment) => `zz-test ${environment.id}`),
		);
		assert.deepEqual(built.tracker, { name: 'zz-tracker' });
	});

	test('should mark the binding as generated when the manifest is built', () => {
		const attributes = fileOf(buildManifest(fixtureRoot()), '.gitattributes');
		assert.ok(attributes.split('\n').includes(`${BINDING_PATH} linguist-generated=true`), 'gitattributes marks the binding generated');
	});

	test('should report the binding when it is missing or hand-edited and when the drift check runs', () => {
		const root = createRepoCopy();
		writeManifest(root, buildManifest(root));
		assert.deepEqual(checkManifest(root, buildManifest(root)), []);
		appendFileSync(join(root, BINDING_PATH), ' ');
		assert.deepEqual(checkManifest(root, buildManifest(root)), [`differs: ${BINDING_PATH}`]);
		rmSync(join(root, BINDING_PATH));
		assert.deepEqual(checkManifest(root, buildManifest(root)), [`missing: ${BINDING_PATH}`]);
	});

	test('should write the binding of the project the repository copy declares when its project.yaml changes', () => {
		const root = createRepoCopy();
		const file = join(root, 'harness', 'project.yaml');
		const yaml = parseYaml(readFileSync(file, 'utf8'));
		yaml.environments[0].tests[0].run_file = 'zz-unit <pkg> <file>';
		yaml.code_roots = ['zz-root/'];
		writeFileSync(file, stringifyYaml(yaml));
		const written = JSON.parse(fileOf(buildManifest(root), BINDING_PATH));
		assert.equal(written.environments[0].unit.run_file, 'zz-unit <pkg> <file>');
		assert.deepEqual(written.code_roots, ['zz-root/']);
	});

	describe('Codex platform notes of the developer', () => {
		const FLUXPUT_LITERALS = ['exec vitest run', 'e2e:evidence', 'playwright test', 'vitest.config.integration.mts'];

		function fixtureProjectBinding() {
			const binding = structuredClone(loadProjectBinding(REPO_ROOT));
			binding.tests.verification.package_typecheck = 'zz-types <pkg>';
			for (const environment of binding.environments) environment.tests = [];
			binding.environments[0].tests = [
				{ id: 'unit', files: ['zz/**/*.test.ts'], run_file: 'zz-unit <pkg> <file>' },
				{ id: 'zz-shots', files: ['zz/shots/**'], run_file: 'zz-shots <file>…', in_session: true, captures: true },
				{ id: 'zz-checks', files: ['zz/checks/**'], run_file: 'zz-checks <file>…', in_session: true, captures: false },
				{ id: 'zz-never', files: ['zz/never/**'], run_file: 'zz-never <file>…', in_session: false, captures: false },
			];
			binding.ci.lint_files = 'zz-lint <file> <file> …';
			binding.ci.format_files = 'zz-format <file> <file> …';
			return binding;
		}

		test('should render the allowed runs of the developer from the binding when it is a fixture', () => {
			const appendices = renderCodexRoleAppendices(fixtureProjectBinding());
			assert.equal('implementer' in appendices, false);
			assert.equal('test-writer' in appendices, false);
			const note = appendices.developer;
			for (const form of [
				'zz-unit <pkg> <file>',
				'zz-types <pkg>',
				'zz-shots <file>…',
				'zz-checks <file>…',
				'zz-lint <file> <file> …',
				'zz-format <file> <file> …',
			]) {
				assert.ok(note.includes(form), `developer note lists ${form}`);
			}
			for (const absent of ['zz-never', ...FLUXPUT_LITERALS]) {
				assert.equal(note.includes(absent), false, `developer note has no ${absent}`);
			}
		});

		test('should render the binding values in the note when the binding declares the Stockroom kinds', () => {
			const binding = loadProjectBinding(KINDS_ROOT);
			const notes = renderCodexRoleAppendices(binding);
			assert.ok(notes.developer.includes(binding.environments[0].tests[0].run_file), 'developer note lists run_file');
			assert.ok(notes.developer.includes(binding.tests.verification.package_typecheck), 'developer note lists the typecheck');
			assert.ok(notes.developer.includes('pnpm e2e:evidence'), 'developer note lists the evidence run');
			assert.ok(notes.developer.includes(binding.ci.lint_files));
			assert.equal(notes.developer.includes('vitest.config.integration.mts'), false);
			assert.equal(notes.developer.includes('playwright test'), false);
		});
	});
});

describe('mergeRoleSkills', () => {
	const PROJECT_ORIGIN = 'harness/project.yaml › role_skills';
	const BATCH_ORIGIN = 'harness/project.yaml › role_batch_skills';

	function addProjectSkills(root, edit) {
		const file = join(root, 'harness', 'project.yaml');
		const binding = parseYaml(readFileSync(file, 'utf8'));
		edit(binding);
		writeFileSync(file, stringifyYaml(binding, { lineWidth: 0 }));
	}

	test('should list roles.yaml skills first then the project ones without duplicates when both declare skills', () => {
		const merged = mergeRoleSkills({ skills: ['a', 'b'] }, { role_skills: { worker: ['c', 'a', 'd'] } }, 'worker');
		assert.deepEqual(merged.skills, ['a', 'b', 'c', 'd']);
	});

	test('should keep the roles.yaml skills when the binding declares none for the role', () => {
		assert.deepEqual(mergeRoleSkills({ skills: ['a', 'b'] }, {}, 'worker').skills, ['a', 'b']);
		assert.deepEqual(mergeRoleSkills({ skills: ['a', 'b'] }, { role_skills: { other: ['x'] } }, 'worker').skills, ['a', 'b']);
	});

	test('should return the project skills when roles.yaml declares none', () => {
		assert.deepEqual(mergeRoleSkills({}, { role_skills: { worker: ['c'] } }, 'worker').skills, ['c']);
	});

	test('should merge batch skills per batch roles.yaml first without duplicates', () => {
		const merged = mergeRoleSkills(
			{ skills: ['a', 'b'], batch_skills: { red: ['a'] } },
			{ role_skills: { worker: ['c'] }, role_batch_skills: { worker: { red: ['b', 'a'], close: ['c'] } } },
			'worker',
		);
		assert.deepEqual(merged.batchSkills, { red: ['a', 'b'], close: ['c'] });
	});

	test('should fail naming role_batch_skills when a batch skill is outside the role skills', () => {
		const message = thrownMessage(() => mergeRoleSkills({ skills: ['a'] }, { role_batch_skills: { worker: { red: ['zzz'] } } }, 'worker'));
		assert.deepEqual(missingNames(message, ['worker', 'red', 'zzz']), [], message);
	});

	test('should fail naming harness/project.yaml › role_skills when a project skill does not exist', () => {
		const root = createRepoCopy();
		addProjectSkills(root, (binding) => {
			binding.role_skills = { developer: ['no-such-skill'] };
		});
		for (const build of [buildClaudeManifest, buildCodexManifest]) {
			const message = thrownMessage(() => build(root));
			assert.ok(message.includes(PROJECT_ORIGIN), `${build.name} message: ${message}`);
			assert.ok(message.includes('no-such-skill'), `${build.name} message: ${message}`);
		}
	});

	test('should fail naming harness/project.yaml › role_batch_skills when a project batch skill is outside the role skills', () => {
		const root = createRepoCopy();
		addProjectSkills(root, (binding) => {
			binding.role_batch_skills = { developer: { artifact: ['no-such-skill'] } };
		});
		for (const build of [buildClaudeManifest, buildCodexManifest]) {
			const message = thrownMessage(() => build(root));
			assert.ok(message.includes(BATCH_ORIGIN), `${build.name} message: ${message}`);
			assert.ok(message.includes('no-such-skill'), `${build.name} message: ${message}`);
		}
	});

	test('should fail naming harness/project.yaml › role_skills when the key is a role roles.yaml does not declare', () => {
		const root = createRepoCopy();
		addProjectSkills(root, (binding) => {
			binding.role_skills = { ...binding.role_skills, reviwer: ['task'] };
		});
		for (const build of [buildClaudeManifest, buildCodexManifest]) {
			const message = thrownMessage(() => build(root));
			assert.ok(message.includes(PROJECT_ORIGIN), `${build.name} message: ${message}`);
			assert.ok(message.includes('reviwer'), `${build.name} message: ${message}`);
		}
	});

	test('should fail naming harness/project.yaml › role_batch_skills when the key is a role roles.yaml does not declare', () => {
		const root = createRepoCopy();
		addProjectSkills(root, (binding) => {
			binding.role_batch_skills = { ...binding.role_batch_skills, reviwer: { red: ['task'] } };
		});
		for (const build of [buildClaudeManifest, buildCodexManifest]) {
			const message = thrownMessage(() => build(root));
			assert.ok(message.includes(BATCH_ORIGIN), `${build.name} message: ${message}`);
			assert.ok(message.includes('reviwer'), `${build.name} message: ${message}`);
		}
	});

	test('should list a project skill in the generated Project skills section of its role', () => {
		const root = createRepoCopy();
		const rolesYaml = parseYaml(readFileSync(join(root, 'agent-factory', 'roles.yaml'), 'utf8'));
		const registered = rolesYaml.roles.developer.skills ?? [];
		const extra = readdirSync(join(root, '.agents', 'skills')).find((name) => !registered.includes(name));
		assert.ok(extra, 'a skill outside the developer skills exists');
		addProjectSkills(root, (binding) => {
			binding.role_skills = { ...binding.role_skills, developer: [extra] };
		});
		const agent = fileOf(buildClaudeManifest(root), '.claude/agents/developer.md');
		assert.ok(agent.includes(`.claude/skills/${extra}/SKILL.md`), `developer lists ${extra}`);
	});
});

describe('launch prompts and the orchestrator body', () => {
	const LAUNCHED_ROLES = [
		'developer',
		'reviewer',
		'reviewer-security',
		'design-reviewer',
		'finding-verifier',
		'verify-runner',
		'revert-planner',
		'deliverer',
	];
	const ORCHESTRATOR_BYTES = 12 * 1024 + 256;

	const builds = () => [
		['Claude', buildClaudeManifest(REPO_ROOT), CLAUDE_AGENTS_DIR, 'md'],
		['Codex', buildCodexManifest(REPO_ROOT), CODEX_AGENTS_DIR, 'toml'],
	];

	test('should tell every launched role that its prompt is the one line naming its launch file on both providers', () => {
		const problems = [];
		for (const [label, manifest, agentsDir, extension] of builds()) {
			for (const role of LAUNCHED_ROLES) {
				const body = fileOf(manifest, `${agentsDir}/${role}.${extension}`);
				if (!/your prompt is the one line `Prompt: <path>`/i.test(body)) problems.push(`${label} ${role} lacks the Prompt: <path> input rule`);
			}
		}
		assert.deepEqual(problems, []);
	});

	test('should keep the generated orchestrator body at 12.25 KB or less on both providers', () => {
		const problems = [];
		for (const [label, manifest, agentsDir] of builds()) {
			const [body] = fileOf(manifest, `${agentsDir}/orchestrator.md`).split('\n## Platform notes (Codex)');
			const bytes = Buffer.byteLength(body);
			if (bytes > ORCHESTRATOR_BYTES) problems.push(`${label} orchestrator body is ${bytes} bytes`);
		}
		assert.deepEqual(problems, []);
	});
});

describe('the red evidence rule', () => {
	const generatedTexts = () =>
		[...buildClaudeManifest(REPO_ROOT).files, ...buildCodexManifest(REPO_ROOT).files].map((entry) => ({
			path: entry.path,
			text: entry.content.toString('utf8'),
		}));
	const statesStubThrowAsValid = (text) => text.split('\n').some((line) => line.includes('not implemented: <Symbol>') && /\bvalid\b/.test(line));

	test('should tell no agent to catch the throw of a stub into a value', () => {
		const offending = generatedTexts()
			.filter((file) => /\.catch\b[^.]{0,20}into a value/.test(file.text))
			.map((file) => file.path);
		assert.deepEqual(offending, []);
	});

	test('should state in the reviewer and in the developer that the not implemented throw of the new symbol under test is valid red', () => {
		const claude = buildClaudeManifest(REPO_ROOT);
		const reviewer = fileOf(claude, `${CLAUDE_AGENTS_DIR}/reviewer.md`);
		const developer = [`${CLAUDE_AGENTS_DIR}/developer.md`, `${CLAUDE_MODES_DIR}/developer/cycle.md`].map(
			(path) => claude.files.find((entry) => entry.path === path)?.content.toString('utf8') ?? '',
		);
		assert.deepEqual([statesStubThrowAsValid(reviewer), developer.some(statesStubThrowAsValid)], [true, true]);
	});
});

describe('UI environments in the core texts', () => {
	const UI_ENVIRONMENTS_BLOCK = 'ui-environments';
	const NAMED_UI_ID = /(?<![-.\w])(web|mobile)(?![-\w])(?! screens)/;

	function uiEnvironmentsBlock(binding) {
		return contentOrError(() => PROJECT_BLOCK_RENDERERS[UI_ENVIRONMENTS_BLOCK](binding));
	}

	function coreTexts() {
		return ['roles', 'skills'].flatMap((folder) =>
			readdirSync(join(PACKAGE_DIR, folder), { recursive: true })
				.filter((name) => name.endsWith('.md'))
				.map((name) => join(folder, name)),
		);
	}

	test('should name no environment by the id web or mobile when the role, mode and skill sources are read', () => {
		const offending = coreTexts().flatMap((path) =>
			readFileSync(join(PACKAGE_DIR, path), 'utf8')
				.split('\n')
				.flatMap((line, index) => (NAMED_UI_ID.test(line) ? [`${path}:${index + 1}`] : [])),
		);
		assert.deepEqual(offending, []);
	});

	test('should report a text when it names one id, a longer list of ids or both with and/or', () => {
		const definitions = [
			'a UI environment (web)',
			'a UI environment (`mobile`)',
			'a UI environment (web, storefront, mobile)',
			'web and/or mobile',
			'a web or mobile environment',
		];

		assert.deepEqual(
			definitions.filter((definition) => !NAMED_UI_ID.test(definition)),
			[],
		);
	});

	test('should list exactly the environments that declare ui.source when an environment is renamed and another drops its ui', () => {
		const binding = structuredClone(loadProjectBinding(REPO_ROOT));
		binding.environments.find((environment) => environment.id === 'storefront').id = 'zz-front';
		delete binding.environments.find((environment) => environment.id === 'web').ui;

		assert.equal(uiEnvironmentsBlock(binding), '`zz-front`, `mobile`');
	});

	test('should say there is none when no environment declares ui.source', () => {
		const binding = structuredClone(loadProjectBinding(REPO_ROOT));
		for (const environment of binding.environments) delete environment.ui;

		assert.match(uiEnvironmentsBlock(binding), /^None\b/);
	});

	test('should carry the UI environments of the binding in the orchestrator role and the reviewer launch when the harness builds on both providers', () => {
		const expected = loadProjectBinding(REPO_ROOT)
			.environments.filter((environment) => environment.ui?.source !== undefined)
			.map((environment) => `\`${environment.id}\``)
			.join(', ');
		const claude = buildClaudeManifest(REPO_ROOT);
		const codex = buildCodexManifest(REPO_ROOT);
		const bodies = [
			['Claude orchestrator', fileOf(claude, `${CLAUDE_AGENTS_DIR}/orchestrator.md`)],
			['Codex orchestrator', fileOf(codex, `${CODEX_AGENTS_DIR}/orchestrator.md`)],
			['Claude reviewer launch', fileOf(claude, `${CLAUDE_MODES_DIR}/orchestrator/launch/reviewer.md`)],
			['Codex reviewer launch', fileOf(codex, `${CODEX_MODES_DIR}/orchestrator/launch/reviewer.md`)],
		];
		const lacking = bodies.filter(([, body]) => !body.split('\n').some((line) => line.trim() === expected)).map(([label]) => label);
		assert.deepEqual(lacking, []);
	});
});

describe('the dir of the unit tests in the built harness', () => {
	test('should carry the dir of a unit entry into binding.json and the environment-checks block', () => {
		const root = createRepoCopy();
		const file = join(root, 'harness', 'project.yaml');
		const yaml = parseYaml(readFileSync(file, 'utf8'));
		yaml.environments.find((entry) => entry.id === 'shared').tests.find((entry) => entry.id === 'unit').dir = 'packages/shared';
		writeFileSync(file, stringifyYaml(yaml));

		const written = JSON.parse(fileOf(buildManifest(root), '.agent-factory/binding.json'));
		const block = renderEnvironmentChecksBlock(loadProjectBinding(root));

		assert.equal(written.environments.find((entry) => entry.id === 'shared').unit.dir, 'packages/shared');
		assert.equal(written.environments.find((entry) => entry.id === 'backend').unit.dir, undefined);
		assert.match(block, /^\| Env \|.*\| Dir \|/);
		assert.match(block, /^\| shared \|.*`packages\/shared`.*\|$/m);
	});
});
