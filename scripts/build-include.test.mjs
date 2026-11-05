import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { buildClaudeManifest, buildCodexManifest, getRepoRoot, PROJECT_BLOCK_RENDERERS, resolveRoleIncludes, roleIncludeReader } from './build.mjs';
import { loadProjectBinding, renderProjectBlocks, renderProjectTokens } from './project-binding.mjs';

const REPO_ROOT = getRepoRoot();
const REVIEW_CORE_SOURCE = 'harness/roles/review-core.md';
const REVIEW_ROLES = ['reviewer', 'reviewer-correctness', 'reviewer-conventions', 'reviewer-security', 'reviewer-tests'];
const CLAUDE_AGENTS_DIR = '.claude/agents';
const CODEX_AGENTS_DIR = '.codex/agents';
const CLAUDE_EXPLORE = 'Explore';
const CODEX_EXPLORE = 'explore';
const NEW_SYMBOL_MARKER = 'any new public method added to an existing class';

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
	cpSync(join(REPO_ROOT, 'harness'), join(root, 'harness'), { recursive: true });
	cpSync(join(REPO_ROOT, '.agents', 'skills'), join(root, '.agents', 'skills'), { recursive: true });
	cpSync(join(REPO_ROOT, '.gitignore'), join(root, '.gitignore'));
	cpSync(join(REPO_ROOT, '.gitattributes'), join(root, '.gitattributes'));
	return root;
}

function writeHarnessRole(root, name, content) {
	writeFileSync(join(root, 'harness', 'roles', `${name}.md`), content);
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
		writeHarnessRole(root, 'review-core', 'Core reads {{agents-dir}}/leader.md and uses {{explore}} fan-out.\n');
		writeHarnessRole(root, 'reviewer', 'Reviewer intro\n{{include:review-core}}\nReviewer outro\n');

		const claude = fileOf(buildClaudeManifest(root), '.claude/agents/reviewer.md');
		assert.ok(claude.includes('Core reads .claude/agents/leader.md and uses Explore fan-out.'));
		assert.ok(claude.includes('Reviewer intro\nCore reads'));
		assert.ok(claude.includes('fan-out.\nReviewer outro'));
		assert.ok(!claude.includes('{{include:'));
		assert.ok(!claude.includes('{{agents-dir}}'));
		assert.ok(!claude.includes('{{explore}}'));

		const codex = fileOf(buildCodexManifest(root), '.codex/agents/reviewer.toml');
		assert.ok(codex.includes('Core reads .codex/agents/leader.md and uses explore fan-out.'));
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

		const claude = fileOf(buildClaudeManifest(root), '.claude/agents/reviewer.md');
		assert.ok(claude.includes('Intro\nFirst core text Explore\nMiddle\nSecond core text .claude/agents\nOutro'));
		assert.ok(!claude.includes('{{include:'));

		const codex = fileOf(buildCodexManifest(root), '.codex/agents/reviewer.toml');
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
		assert.ok(!claude.files.some((file) => file.path.includes('review-core')));
		assert.ok(!codex.files.some((file) => file.path.startsWith('.codex/agents/review-core')));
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
