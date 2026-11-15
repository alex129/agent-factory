import assert from 'node:assert/strict';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import {
	buildClaudeManifest,
	buildCodexManifest,
	buildManifest,
	checkManifest,
	PACKAGE_ROOT,
	PROJECT_BLOCK_RENDERERS,
	RUNTIME_DIR,
	resolveRoleIncludes,
	roleIncludeReader,
	writeManifest,
} from './build.mjs';
import { loadProjectBinding, renderProjectBlocks, renderProjectTokens } from './project-binding.mjs';

const REPO_ROOT = PACKAGE_ROOT;
const REVIEW_CORE_SOURCE = 'roles/review-core.md';
const CORE_ENTRIES = ['roles', 'modes', 'providers', 'hooks', 'skills', 'scripts', 'runtime', 'roles.yaml', 'instructions.md', 'term-check.yaml', 'LICENSE.rsc-harness', 'package.json'];
const REVIEW_ROLES = ['reviewer', 'reviewer-correctness', 'reviewer-conventions', 'reviewer-security', 'reviewer-tests'];
const CLAUDE_AGENTS_DIR = '.claude/agents';
const CODEX_AGENTS_DIR = '.codex/agents';
const CLAUDE_EXPLORE = 'Explore';
const CODEX_EXPLORE = 'explore';
const NEW_SYMBOL_MARKER = 'any new public method added to an existing class';
const CLAUDE_MODES_DIR = '.claude/agent-modes';
const CODEX_MODES_DIR = '.codex/agent-modes';
const MODE_FILES = {
	implementer: ['artifact', 'contract'],
	'test-writer': ['red', 'restore', 'close', 'fix'],
	'review-core': ['delta'],
};
const MODE_INDEX_BODIES = {
	implementer: ['implementer'],
	'test-writer': ['test-writer'],
	'review-core': REVIEW_ROLES,
};

const roots = [];

after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function createRolesDir(files) {
	const root = mkdtempSync(join(tmpdir(), 'build-include-roles-'));
	roots.push(root);
	for (const [name, content] of Object.entries(files)) writeFileSync(join(root, `${name}.md`), content);
	return root;
}

function createRepoCopy() {
	const root = mkdtempSync(join(tmpdir(), 'build-include-repo-'));
	roots.push(root);
	for (const entry of CORE_ENTRIES) cpSync(join(REPO_ROOT, entry), join(root, entry), { recursive: true });
	cpSync(join(REPO_ROOT, 'harness'), join(root, 'harness'), { recursive: true });
	cpSync(join(REPO_ROOT, '.gitignore'), join(root, '.gitignore'));
	cpSync(join(REPO_ROOT, '.gitattributes'), join(root, '.gitattributes'));
	return root;
}

function claudeManifestOf(root) {
	return buildClaudeManifest(root, loadProjectBinding(root), root);
}

function codexManifestOf(root) {
	return buildCodexManifest(root, loadProjectBinding(root), root);
}

function manifestOf(root) {
	return buildManifest(root, root);
}

function writeHarnessRole(root, name, content) {
	const file = name.startsWith('modes/') ? join(root, `${name}.md`) : join(root, 'roles', `${name}.md`);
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
	return core
		.split('{{explore}}')
		.join(explore)
		.split('{{agents-dir}}')
		.join(agentsDir)
		.split('{{runtime-dir}}')
		.join(RUNTIME_DIR)
		.replace(/^\n+/, '')
		.replace(/\s+$/, '');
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
		writeHarnessRole(root, 'review-core', 'Core reads {{agents-dir}}/leader.md and uses {{explore}} fan-out.\n');
		writeHarnessRole(root, 'reviewer', 'Reviewer intro\n{{include:review-core}}\nReviewer outro\n');

		const claude = fileOf(claudeManifestOf(root), '.claude/agents/reviewer.md');
		assert.ok(claude.includes('Core reads .claude/agents/leader.md and uses Explore fan-out.'));
		assert.ok(claude.includes('Reviewer intro\nCore reads'));
		assert.ok(claude.includes('fan-out.\nReviewer outro'));
		assert.ok(!claude.includes('{{include:'));
		assert.ok(!claude.includes('{{agents-dir}}'));
		assert.ok(!claude.includes('{{explore}}'));

		const codex = fileOf(codexManifestOf(root), '.codex/agents/reviewer.toml');
		assert.ok(codex.includes('Core reads .codex/agents/leader.md and uses explore fan-out.'));
		assert.ok(!codex.includes('{{include:'));
		assert.ok(!codex.includes('{{agents-dir}}'));
		assert.ok(!codex.includes('{{explore}}'));
	});

	test('fail the build when a role includes an unknown file', () => {
		const root = createRepoCopy();
		writeHarnessRole(root, 'reviewer', 'Reviewer intro\n{{include:no-such-core}}\n');
		assert.throws(() => claudeManifestOf(root), /unknown include "no-such-core"/);
		assert.throws(() => codexManifestOf(root), /unknown include "no-such-core"/);
	});

	test('fail the build when an included file includes another file', () => {
		const root = createRepoCopy();
		writeHarnessRole(root, 'second-core', 'Second\n');
		writeHarnessRole(root, 'review-core', 'First\n{{include:second-core}}\n');
		writeHarnessRole(root, 'reviewer', '{{include:review-core}}\n');
		assert.throws(() => claudeManifestOf(root), /nested include/);
		assert.throws(() => codexManifestOf(root), /nested include/);
	});

	test('leave an inline include token in a role body unchanged', () => {
		const root = createRepoCopy();
		writeHarnessRole(root, 'reviewer', 'Reviewer says {{include:review-core}} inline in a sentence.\n');
		const claude = fileOf(claudeManifestOf(root), '.claude/agents/reviewer.md');
		const codex = fileOf(codexManifestOf(root), '.codex/agents/reviewer.toml');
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

	test('render the project tokens of the included review core in the reviewer and every lens on both providers', () => {
		const root = createRepoCopy();
		const source = readFileSync(join(root, REVIEW_CORE_SOURCE), 'utf8');
		writeHarnessRole(
			root,
			'review-core',
			`${source.replace(/\s+$/, '')}\n\nCore issues look like {{project:tracker.issue_prefix}}123; harness docs live in {{project:environments.harness.docs.path}}.\n`,
		);
		const binding = loadProjectBinding(root);
		const harness = binding.environments.find((environment) => environment.id === 'harness');
		const rendered = `Core issues look like ${binding.tracker.issue_prefix}123; harness docs live in ${harness?.docs.path}.`;
		const core = readReviewCore(root);
		const claude = claudeManifestOf(root);
		const codex = codexManifestOf(root);
		const problems = [];
		for (const role of REVIEW_ROLES) {
			const bodies = [
				[`Claude ${role}`, fileOf(claude, `${CLAUDE_AGENTS_DIR}/${role}.md`), CLAUDE_EXPLORE, CLAUDE_AGENTS_DIR],
				[`Codex ${role}`, fileOf(codex, `${CODEX_AGENTS_DIR}/${role}.toml`), CODEX_EXPLORE, CODEX_AGENTS_DIR],
			];
			for (const [label, body, explore, agentsDir] of bodies) {
				if (!body.includes(rendered)) problems.push(`${label} lacks the rendered project tokens`);
				if (!body.includes(renderCore(core, explore, agentsDir))) problems.push(`${label} lacks the rendered review core text`);
				if (body.includes('{{project:')) problems.push(`${label} keeps a project token`);
			}
		}
		assert.deepEqual(problems, []);
	});

	test('state the test-first order in the implementer and test-writer descriptions on both providers', () => {
		const claude = buildClaudeManifest(REPO_ROOT);
		const codex = buildCodexManifest(REPO_ROOT);
		const descriptions = [
			['Claude implementer', descriptionOf(fileOf(claude, `${CLAUDE_AGENTS_DIR}/implementer.md`)), 'implementer'],
			['Codex implementer', descriptionOf(fileOf(codex, `${CODEX_AGENTS_DIR}/implementer.toml`)), 'implementer'],
			['Claude test-writer', descriptionOf(fileOf(claude, `${CLAUDE_AGENTS_DIR}/test-writer.md`)), 'test-writer'],
			['Codex test-writer', descriptionOf(fileOf(codex, `${CODEX_AGENTS_DIR}/test-writer.toml`)), 'test-writer'],
		];
		for (const [label, description, role] of descriptions) {
			if (role === 'implementer') {
				assert.match(
					description,
					/contract batch[^.]*before the test-writer(?:'s| writes the) red unit tests/,
					`${label} lacks the contract-before-red order`,
				);
				assert.match(
					description,
					/green batch(?:es)? that makes? (?:them|those red tests) pass without ever editing them/,
					`${label} lacks the never-edit-red rule`,
				);
			} else {
				assert.match(description, /red unit tests[^.;]*before (?:its|the implementer's) green batches/, `${label} lacks the red-before-green order`);
			}
		}
	});

	test('build a role body holding two top-level include lines', () => {
		const root = createRepoCopy();
		writeHarnessRole(root, 'first-core', 'First core text {{explore}}\n');
		writeHarnessRole(root, 'second-core', 'Second core text {{agents-dir}}\n');
		writeHarnessRole(root, 'reviewer', 'Intro\n{{include:first-core}}\nMiddle\n{{include:second-core}}\nOutro\n');

		const claude = fileOf(claudeManifestOf(root), '.claude/agents/reviewer.md');
		assert.ok(claude.includes('Intro\nFirst core text Explore\nMiddle\nSecond core text .claude/agents\nOutro'));
		assert.ok(!claude.includes('{{include:'));

		const codex = fileOf(codexManifestOf(root), '.codex/agents/reviewer.toml');
		assert.ok(codex.includes('Intro\nFirst core text explore\nMiddle\nSecond core text .codex/agents\nOutro'));
		assert.ok(!codex.includes('{{include:'));
	});

	test('carry the search-before-create fragment text in the implementer and test-writer on both providers', () => {
		const claude = buildClaudeManifest(REPO_ROOT);
		const codex = buildCodexManifest(REPO_ROOT);
		const bodies = [
			['Claude implementer', fileOf(claude, `${CLAUDE_AGENTS_DIR}/implementer.md`)],
			['Codex implementer', fileOf(codex, `${CODEX_AGENTS_DIR}/implementer.toml`)],
			['Claude test-writer', fileOf(claude, `${CLAUDE_AGENTS_DIR}/test-writer.md`)],
			['Codex test-writer', fileOf(codex, `${CODEX_AGENTS_DIR}/test-writer.toml`)],
		];
		for (const [label, body] of bodies) {
			assert.ok(body.includes(NEW_SYMBOL_MARKER), `${label} lacks the search-before-create fragment text`);
			assert.ok(!body.includes('{{include:'), `${label} keeps an include token`);
		}
	});

	test('place the search-before-create section after Pattern Authority in the implementer on both providers', () => {
		const bodies = [
			['Claude implementer', fileOf(buildClaudeManifest(REPO_ROOT), `${CLAUDE_AGENTS_DIR}/implementer.md`)],
			['Codex implementer', fileOf(buildCodexManifest(REPO_ROOT), `${CODEX_AGENTS_DIR}/implementer.toml`)],
		];
		for (const [label, body] of bodies) {
			const patternAuthority = body.indexOf('\n## Pattern Authority\n');
			const searchBeforeCreate = body.indexOf('\n## Search Before Create\n');
			assert.ok(patternAuthority >= 0, `${label} lacks ## Pattern Authority`);
			assert.ok(searchBeforeCreate > patternAuthority, `${label} places ## Search Before Create before ## Pattern Authority`);
			assertFragmentInsideSection(label, body, searchBeforeCreate);
		}
	});

	test('list New symbols right after Behaviour removed/changed in the implementer Report Format on both providers', () => {
		const bodies = [
			['Claude implementer', fileOf(buildClaudeManifest(REPO_ROOT), `${CLAUDE_AGENTS_DIR}/implementer.md`)],
			['Codex implementer', fileOf(buildCodexManifest(REPO_ROOT), `${CODEX_AGENTS_DIR}/implementer.toml`)],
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

	test('carry the search-before-create section and a New symbols report section in the test-writer on both providers', () => {
		const bodies = [
			['Claude test-writer', fileOf(buildClaudeManifest(REPO_ROOT), `${CLAUDE_AGENTS_DIR}/test-writer.md`)],
			['Codex test-writer', fileOf(buildCodexManifest(REPO_ROOT), `${CODEX_AGENTS_DIR}/test-writer.toml`)],
		];
		for (const [label, body] of bodies) {
			const searchBeforeCreate = body.indexOf('\n## Search Before Create\n');
			assert.ok(searchBeforeCreate >= 0, `${label} lacks ## Search Before Create`);
			assertFragmentInsideSection(label, body, searchBeforeCreate);
			const reportFormat = body.indexOf('\n## Report Format\n');
			assert.ok(reportFormat >= 0, `${label} lacks ## Report Format`);
			assert.ok(body.indexOf('\n### New symbols\n', reportFormat) > reportFormat, `${label} Report Format lacks ### New symbols`);
		}
	});

	test('carry both the review core text and the search-before-create fragment text in the conventions lens on both providers', () => {
		const core = readReviewCore(REPO_ROOT);
		const bodies = [
			[
				'Claude reviewer-conventions',
				fileOf(buildClaudeManifest(REPO_ROOT), `${CLAUDE_AGENTS_DIR}/reviewer-conventions.md`),
				CLAUDE_EXPLORE,
				CLAUDE_AGENTS_DIR,
			],
			[
				'Codex reviewer-conventions',
				fileOf(buildCodexManifest(REPO_ROOT), `${CODEX_AGENTS_DIR}/reviewer-conventions.toml`),
				CODEX_EXPLORE,
				CODEX_AGENTS_DIR,
			],
		];
		for (const [label, body, explore, agentsDir] of bodies) {
			assert.ok(body.includes(renderCore(core, explore, agentsDir)), `${label} lacks the review core text`);
			assert.ok(body.includes(NEW_SYMBOL_MARKER), `${label} lacks the search-before-create fragment text`);
			assert.ok(!body.includes('{{include:'), `${label} keeps an include token`);
		}
	});

	test('carry the review core text with its Leader Claims section in every lens on both providers', () => {
		const core = readReviewCore(REPO_ROOT);
		const claude = buildClaudeManifest(REPO_ROOT);
		const codex = buildCodexManifest(REPO_ROOT);
		for (const role of ['reviewer-correctness', 'reviewer-conventions', 'reviewer-security', 'reviewer-tests']) {
			const bodies = [
				[`Claude ${role}`, fileOf(claude, `${CLAUDE_AGENTS_DIR}/${role}.md`), CLAUDE_EXPLORE, CLAUDE_AGENTS_DIR],
				[`Codex ${role}`, fileOf(codex, `${CODEX_AGENTS_DIR}/${role}.toml`), CODEX_EXPLORE, CODEX_AGENTS_DIR],
			];
			for (const [label, body, explore, agentsDir] of bodies) {
				assert.ok(body.includes(renderCore(core, explore, agentsDir)), `${label} lacks the review core text`);
				assert.ok(body.includes('\n## Leader Claims\n'), `${label} lacks ## Leader Claims`);
				assert.ok(body.includes('`--- LEADER CLAIMS ---`'), `${label} lacks the LEADER CLAIMS rule`);
				assert.ok(!body.includes('{{include:'), `${label} keeps an include token`);
			}
		}
	});

	test('place the search-before-create fragment text inside its own section in the conventions lens on both providers', () => {
		const bodies = [
			['Claude reviewer-conventions', fileOf(buildClaudeManifest(REPO_ROOT), `${CLAUDE_AGENTS_DIR}/reviewer-conventions.md`)],
			['Codex reviewer-conventions', fileOf(buildCodexManifest(REPO_ROOT), `${CODEX_AGENTS_DIR}/reviewer-conventions.toml`)],
		];
		for (const [label, body] of bodies) {
			const searchBeforeCreate = body.indexOf('\n## Search Before Create\n');
			assert.ok(searchBeforeCreate >= 0, `${label} lacks ## Search Before Create`);
			assertFragmentInsideSection(label, body, searchBeforeCreate);
		}
	});

	test('keep the search-before-create fragment text out of the reviewer, the other lenses and the finding verifier on both providers', () => {
		const claude = buildClaudeManifest(REPO_ROOT);
		const codex = buildCodexManifest(REPO_ROOT);
		for (const role of ['reviewer', 'reviewer-correctness', 'reviewer-security', 'reviewer-tests', 'finding-verifier']) {
			const claudeBody = fileOf(claude, `${CLAUDE_AGENTS_DIR}/${role}.md`);
			const codexBody = fileOf(codex, `${CODEX_AGENTS_DIR}/${role}.toml`);
			assert.ok(!claudeBody.includes(NEW_SYMBOL_MARKER), `Claude ${role} carries the search-before-create fragment text`);
			assert.ok(!codexBody.includes(NEW_SYMBOL_MARKER), `Codex ${role} carries the search-before-create fragment text`);
		}
	});

	test('carry the search-before-create fragment text in the leader on both providers', () => {
		const bodies = [
			['Claude leader', fileOf(buildClaudeManifest(REPO_ROOT), `${CLAUDE_AGENTS_DIR}/leader.md`)],
			['Codex leader', fileOf(buildCodexManifest(REPO_ROOT), `${CODEX_AGENTS_DIR}/leader.md`)],
		];
		for (const [label, body] of bodies) {
			assert.ok(body.includes(NEW_SYMBOL_MARKER), `${label} lacks the search-before-create fragment text`);
			assert.ok(!body.includes('{{include:'), `${label} keeps an include token`);
		}
	});

	test('generate no agent for the review core itself', () => {
		const claude = buildClaudeManifest(REPO_ROOT);
		const codex = buildCodexManifest(REPO_ROOT);
		assert.ok(!claude.files.some((file) => file.path.startsWith('.claude/agents/review-core')));
		assert.ok(!codex.files.some((file) => file.path.startsWith('.codex/agents/review-core')));
	});
});

describe('generated mode files', () => {
	test('should generate every mode file under each provider modes directory and none under the agents directory when the harness builds', () => {
		const claude = buildClaudeManifest(REPO_ROOT);
		const codex = buildCodexManifest(REPO_ROOT);
		const problems = [];
		for (const { role, mode } of modeEntries()) {
			for (const [label, manifest, modesDir] of [
				['Claude', claude, CLAUDE_MODES_DIR],
				['Codex', codex, CODEX_MODES_DIR],
			]) {
				const path = `${modesDir}/${role}/${mode}.md`;
				const file = manifest.files.find((entry) => entry.path === path);
				if (file === undefined) problems.push(`${label} manifest lacks ${path}`);
				else if (file.content.toString('utf8').trim() === '') problems.push(`${label} ${path} is empty`);
				else if (file.content.toString('utf8').includes('{{')) problems.push(`${label} ${path} keeps a token`);
			}
		}
		for (const [label, manifest, agentsDir] of [
			['Claude', claude, CLAUDE_AGENTS_DIR],
			['Codex', codex, CODEX_AGENTS_DIR],
		]) {
			const nested = manifest.files.filter((entry) => entry.path.startsWith(`${agentsDir}/`) && entry.path.slice(agentsDir.length + 1).includes('/'));
			for (const entry of nested) problems.push(`${label} writes ${entry.path} inside the agents directory`);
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
			for (const bodyRole of MODE_INDEX_BODIES[role]) {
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
		const claude = claudeManifestOf(root);
		const codex = codexManifestOf(root);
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
		writeHarnessRole(
			root,
			'modes/test-writer/close',
			'Close reads {{modes-dir}}/test-writer/red.md and {{agents-dir}}/leader.md with {{explore}}.\n',
		);
		const claude = claudeManifestOf(root).files.find((entry) => entry.path === `${CLAUDE_MODES_DIR}/test-writer/close.md`);
		const codex = codexManifestOf(root).files.find((entry) => entry.path === `${CODEX_MODES_DIR}/test-writer/close.md`);
		assert.equal(claude?.content.toString('utf8'), 'Close reads .claude/agent-modes/test-writer/red.md and .claude/agents/leader.md with Explore.\n');
		assert.equal(codex?.content.toString('utf8'), 'Close reads .codex/agent-modes/test-writer/red.md and .codex/agents/leader.md with explore.\n');
	});

	test('should fail the build naming the mode source when it holds an unresolved token', () => {
		const root = createRepoCopy();
		writeHarnessRole(root, 'modes/test-writer/red', 'Red rules {{no-such-token}}\n');
		assert.throws(() => claudeManifestOf(root), /modes\/test-writer\/red\.md/);
		assert.throws(() => codexManifestOf(root), /modes\/test-writer\/red\.md/);
	});

	test('should report a hand-edited or stale mode file when the drift check runs', () => {
		const root = createRepoCopy();
		writeManifest(root, manifestOf(root));
		assert.deepEqual(checkManifest(root, manifestOf(root)), []);
		const edited = [`${CLAUDE_MODES_DIR}/test-writer/red.md`, `${CODEX_MODES_DIR}/test-writer/red.md`];
		const stale = `${CODEX_MODES_DIR}/test-writer/retired.md`;
		for (const path of [...edited, stale]) {
			mkdirSync(dirname(join(root, path)), { recursive: true });
			appendFileSync(join(root, path), 'Hand-edited line.\n');
		}
		const problems = checkManifest(root, manifestOf(root));
		assert.deepEqual([...problems].sort(), [...edited.map((path) => `differs: ${path}`), `stale: ${stale}`].sort());
	});

	test('should name every mode file of the role in the ## Modes index of each role body on both providers', () => {
		const claude = buildClaudeManifest(REPO_ROOT);
		const codex = buildCodexManifest(REPO_ROOT);
		const problems = [];
		for (const [role, modes] of Object.entries(MODE_FILES)) {
			for (const bodyRole of MODE_INDEX_BODIES[role]) {
				for (const [label, body, modesDir] of [
					[`Claude ${bodyRole}`, fileOf(claude, `${CLAUDE_AGENTS_DIR}/${bodyRole}.md`), CLAUDE_MODES_DIR],
					[`Codex ${bodyRole}`, fileOf(codex, `${CODEX_AGENTS_DIR}/${bodyRole}.toml`), CODEX_MODES_DIR],
				]) {
					const index = modesIndexOf(body);
					if (index === '') problems.push(`${label} lacks a ## Modes index`);
					for (const mode of modes) {
						if (!index.includes(`${modesDir}/${role}/${mode}.md`)) problems.push(`${label} ## Modes does not name ${modesDir}/${role}/${mode}.md`);
					}
				}
			}
		}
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

	test('should carry the review core mode index exactly once, right after the review core, in the reviewer and every lens on both providers', () => {
		const claude = buildClaudeManifest(REPO_ROOT);
		const codex = buildCodexManifest(REPO_ROOT);
		const problems = [];
		for (const role of REVIEW_ROLES) {
			for (const [label, body] of [
				[`Claude ${role}`, fileOf(claude, `${CLAUDE_AGENTS_DIR}/${role}.md`)],
				[`Codex ${role}`, fileOf(codex, `${CODEX_AGENTS_DIR}/${role}.toml`)],
			]) {
				const count = body.split('\n## Modes\n').length - 1;
				if (count !== 1) problems.push(`${label} carries ${count} ## Modes indexes`);
				const modes = body.indexOf('\n## Modes\n');
				const coreRules = body.lastIndexOf('\n## Rules\n', modes);
				if (coreRules === -1) problems.push(`${label} places ## Modes before the review core`);
				else if (body.slice(coreRules + 1, modes).includes('\n## ')) problems.push(`${label} places a section between the review core and ## Modes`);
			}
		}
		assert.deepEqual(problems, []);
	});

	test('should point the Codex implementer platform notes at the contract and artifact mode files rather than at sections of its body', () => {
		const body = fileOf(buildCodexManifest(REPO_ROOT), `${CODEX_AGENTS_DIR}/implementer.toml`);
		const start = body.indexOf('\n## Platform notes (Codex)\n');
		assert.ok(start >= 0, 'Codex implementer lacks ## Platform notes (Codex)');
		const end = body.indexOf('\n## ', start + 1);
		const notes = end === -1 ? body.slice(start) : body.slice(start, end);
		assert.ok(
			notes.includes(
				`In a contract batch (the leader's prompt says \`contract batch\`), follow the contract mode file \`${CODEX_MODES_DIR}/implementer/contract.md\``,
			),
			'the platform notes do not send a contract batch to the contract mode file',
		);
		assert.ok(
			notes.includes(
				`In an artifact batch (the leader's prompt says \`artifact batch\`), follow the artifact mode file \`${CODEX_MODES_DIR}/implementer/artifact.md\``,
			),
			'the platform notes do not send an artifact batch to the artifact mode file',
		);
		assert.ok(!notes.includes('of your body'), 'the platform notes still point at a section of the implementer body');
	});

	test('should select the implementer contract mode file in the leader contract template on both providers', () => {
		const bodies = [
			['Claude leader', fileOf(buildClaudeManifest(REPO_ROOT), `${CLAUDE_AGENTS_DIR}/leader.md`), CLAUDE_MODES_DIR],
			['Codex leader', fileOf(buildCodexManifest(REPO_ROOT), `${CODEX_AGENTS_DIR}/leader.md`), CODEX_MODES_DIR],
		];
		const problems = [];
		for (const [label, body, modesDir] of bodies) {
			if (!body.includes(`The words \`contract batch\`, which select the implementer's contract mode (\`${modesDir}/implementer/contract.md\`)`))
				problems.push(`${label} contract template does not name ${modesDir}/implementer/contract.md`);
			if (body.includes("implementer's `## Contract Batch` section"))
				problems.push(`${label} still selects the implementer's ## Contract Batch section`);
		}
		assert.deepEqual(problems, []);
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

		const claude = fileOf(claudeManifestOf(root), '.claude/skills/fake-include-skill/SKILL.md');
		const codex = fileOf(codexManifestOf(root), '.codex/skills/fake-include-skill/SKILL.md');
		assert.equal(claude, skill);
		assert.equal(codex, skill);
	});
});

describe('continue-agent token', () => {
	const claudeContinuation = "`SendMessage` addressed to that agent's id (the id returned when you launched it)";
	const codexContinuation = '`followup_task` addressed to that same agent';
	const roleNames = /\b(?:leader|implementer|test-writer|reviewer|lens|verifier|curator|revert-planner)\b/;

	test('render a continuation that names no role, with each provider keeping its own mechanism', () => {
		const root = createRepoCopy();
		writeHarnessRole(root, 'reviewer', 'Continue it with [{{continue-agent}}] now.\n');
		const rendered = [
			['Claude', fileOf(claudeManifestOf(root), `${CLAUDE_AGENTS_DIR}/reviewer.md`), claudeContinuation],
			['Codex', fileOf(codexManifestOf(root), `${CODEX_AGENTS_DIR}/reviewer.toml`), codexContinuation],
		];
		for (const [label, body, expected] of rendered) {
			const match = body.match(/Continue it with \[(.*)\] now\./);
			assert.ok(match, `${label} lacks the rendered continuation`);
			assert.equal(match[1], expected, `${label} renders another continuation mechanism`);
			assert.doesNotMatch(match[1], roleNames, `${label} continuation names a role`);
		}
	});

	test('continue the red test-writer of the close phase with the provider mechanism in the generated leader on both providers', () => {
		const leaders = [
			['Claude', fileOf(buildClaudeManifest(REPO_ROOT), `${CLAUDE_AGENTS_DIR}/leader.md`), claudeContinuation],
			['Codex', fileOf(buildCodexManifest(REPO_ROOT), `${CODEX_AGENTS_DIR}/leader.md`), codexContinuation],
		];
		for (const [label, body, expected] of leaders) {
			assert.ok(!body.includes('{{continue-agent}}'), `${label} leader keeps the continue-agent token`);
			assert.ok(
				body.includes(`continue the red test-writer of the same entry in each environment the entry touches with ${expected},`),
				`${label} leader does not continue the red test-writer with its provider mechanism`,
			);
		}
	});
});
