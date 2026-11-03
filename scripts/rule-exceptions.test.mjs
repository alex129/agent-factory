import assert from 'node:assert/strict';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = process.env.RULE_EXCEPTIONS_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const sourceGlobs = [
	{ dir: 'harness/roles', match: (name) => name.endsWith('.md') },
	{ dir: '.claude/routines', match: (name) => name.endsWith('.md') },
	{ dir: '.agents/skills', match: (name) => name === 'SKILL.md', recursive: true },
];

const governedRules = [
	{
		name: 'a pre-existing failing test is reported, not patched',
		statement: /not patched|instead of reporting it/i,
		scope: 'block',
		exception: /nightly-repair|the digest declares that failure in scope/,
		exceptionLabel: 'nightly-repair or the digest declares that failure in scope',
		pinnedFiles: ['harness/roles/test-writer.md', 'harness/roles/reviewer-tests.md', '.agents/skills/web-e2e-tests/SKILL.md'],
	},
	{
		name: 'a failing verification status forces CHANGES_REQUESTED',
		statement: /FAIL[^\n]*automatic\w*[^\n]*CHANGES_REQUESTED|[Ff]ailing tests[^\n]*automatic[^\n]*CHANGES_REQUESTED/,
		scope: 'file',
		exception: /PR-CI carve-out/,
		exceptionLabel: 'PR-CI carve-out',
		pinnedFiles: ['harness/roles/review-core.md'],
	},
	{
		name: 'a missing TEST RESULTS block is a CRITICAL process failure',
		statement: /no `--- TEST RESULTS ---` block is provided[^\n]*CRITICAL[^\n]*process failure/i,
		scope: 'file',
		exception:
			/^(?=[\s\S]*Backward Compatibility rule on a missing `--- TEST RESULTS ---` block)(?=[\s\S]*never report their absence as a process failure)/,
		exceptionLabel: 'PROPOSAL-mode exemption',
		pinnedFiles: ['harness/roles/review-core.md'],
	},
];

const listItemStart = /^\s*(?:[-*]|\d+\.)\s/;

const ownershipGlobs = [...sourceGlobs, { dir: 'docs/harness', match: (name) => name.endsWith('.md') }];

const skillOwner = '.agents/skills/openspec-audit-proposal/SKILL.md';

const ownedRules = [
	{
		name: 'R1 Freshness Hash',
		signature: /git hash-object --stdin|checkbox state of every task|normalized (artifacts|`tasks\.md`)/,
		owners: [skillOwner],
	},
	{
		name: 'R2 Freshness Check',
		signature:
			/Different → \*\*stale|Equal → \*\*fresh|hash differs from the current|hashes match|re-audits? a fresh|no re-audit|until a user runs a `propose`-context audit/,
		owners: [skillOwner],
	},
	{ name: 'R4 Resume', signature: /-nt openspec\/changes|newer than `review\.md`|R above the run number/, owners: [skillOwner] },
	{
		name: 'R5 Snapshot and run number',
		signature: /test -d openspec\/progress\/proposal-snapshot|1 \+ the highest run number/,
		owners: [skillOwner],
	},
	{
		name: 'R6 Cross-session base',
		signature: /commit that last committed|git log -1 --format=%H -- openspec\/changes|git worktree add --detach/,
		owners: [skillOwner],
	},
	{ name: 'R7 review.md and Audit record', signature: /`- (Artifact hash|Verdict):`|`- Run` line|^## Audit record$/m, owners: [skillOwner] },
	{ name: 'R8 Round cap', signature: /at most 3 review rounds|capped at 3 rounds|no extra round for leftovers/, owners: [skillOwner] },
	{ name: 'R9 Change-Name Fallback', signature: /final artifact batch|block-leader-writes\.sh:10-11/, owners: [skillOwner] },
	{ name: 'R10 Frozen breakdown', signature: /never adds, removes, renumbers or retags/, owners: [skillOwner] },
	{
		name: 'R11 Contexts',
		signature: /records it as an Open Item with the conservative option applied|left at the cap are not fixed|never asks and (sends|records)/,
		owners: [skillOwner],
	},
	{
		name: 'A prior-finding states and verdict',
		signature: /`No longer applicable`|APPROVED means no unresolved CRITICAL/,
		owners: ['harness/roles/review-core.md'],
	},
	{ name: 'R12 Overlapping changes', signature: /openspec\/changes\/\*\/specs\//, owners: [skillOwner] },
	{ name: 'R13 Final full review', signature: /proposal-review_\{change\}_final\.md/, owners: [skillOwner] },
	{
		name: 'R14 New symbol definition',
		signature: /new public method (added )?to an existing class/,
		owners: ['harness/roles/search-before-create.md'],
	},
];

function findRestatements(root, rule, files) {
	return files.filter((file) => !rule.owners.includes(file) && rule.signature.test(readFileSync(join(root, file), 'utf8')));
}

function collectSourceFiles(root, globs = sourceGlobs) {
	const files = [];
	for (const { dir, match, recursive } of globs) {
		const found = [];
		const walk = (current) => {
			for (const entry of readdirSync(join(root, current), { withFileTypes: true })) {
				const path = join(current, entry.name);
				if (entry.isDirectory() && recursive) walk(path);
				else if (entry.isFile() && match(entry.name)) found.push(path);
			}
		};
		walk(dir);
		assert.ok(found.length > 0, `source glob "${dir}" yields no files`);
		files.push(...found);
	}
	return files.sort();
}

function blockRange(lines, index) {
	let start = index;
	while (start > 0 && lines[start].trim() !== '' && !listItemStart.test(lines[start])) start--;
	let end = index;
	while (end + 1 < lines.length && lines[end + 1].trim() !== '' && !listItemStart.test(lines[end + 1])) end++;
	return lines.slice(start, end + 1).join('\n');
}

function statesRule(root, rule, file) {
	return readFileSync(join(root, file), 'utf8')
		.split('\n')
		.some((line) => rule.statement.test(line));
}

function findOffenders(root, rule, files) {
	const offenders = [];
	for (const file of files) {
		const content = readFileSync(join(root, file), 'utf8');
		const lines = content.split('\n');
		lines.forEach((line, index) => {
			if (!rule.statement.test(line)) return;
			const scoped = rule.scope === 'file' ? content : blockRange(lines, index);
			if (!rule.exception.test(scoped)) offenders.push(`${file}:${index + 1}`);
		});
	}
	return offenders;
}

const sourceFiles = collectSourceFiles(repoRoot);

test('governed rules are stated in every pinned source file', () => {
	for (const rule of governedRules) {
		assert.ok(rule.pinnedFiles.length > 0, `rule "${rule.name}" pins no source file`);
		for (const file of rule.pinnedFiles) {
			assert.ok(sourceFiles.includes(file), `pinned file ${file} is not a scanned source file`);
			assert.ok(statesRule(repoRoot, rule, file), `${file} no longer states the rule "${rule.name}"`);
		}
	}
});

for (const rule of governedRules) {
	test(`every file stating "${rule.name}" carries its exception (${rule.exceptionLabel})`, () => {
		const offenders = findOffenders(repoRoot, rule, sourceFiles);
		assert.deepEqual(offenders, [], `rule stated without its ${rule.exceptionLabel} exception at:\n${offenders.join('\n')}`);
	});
}

test('the guard reports file:line for a governed statement lacking its exception', () => {
	const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
	try {
		for (const { dir } of sourceGlobs) mkdirSync(join(root, dir, 'nested'), { recursive: true });
		writeFileSync(join(root, 'harness/roles/ok.md'), 'Failing tests are reported, not patched, except under nightly-repair.\n');
		writeFileSync(join(root, 'harness/roles/bad.md'), 'intro\n\n- Pre-existing failures are reported, not patched.\n');
		writeFileSync(join(root, '.claude/routines/bad.md'), 'Failing tests = automatic `CHANGES_REQUESTED`.\n');
		writeFileSync(join(root, '.claude/routines/ok.md'), 'Failing tests = automatic `CHANGES_REQUESTED`. PR-CI carve-out applies.\n');
		writeFileSync(join(root, '.agents/skills/nested/SKILL.md'), 'plain\n');

		const files = collectSourceFiles(root);
		const [patchRule, verdictRule] = governedRules;

		assert.deepEqual(findOffenders(root, patchRule, files), ['harness/roles/bad.md:3']);
		assert.deepEqual(findOffenders(root, verdictRule, files), ['.claude/routines/bad.md:1']);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the review core stripped of its PROPOSAL-mode exemption from TEST RESULTS is reported', () => {
	const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
	try {
		for (const { dir } of sourceGlobs) mkdirSync(join(root, dir, 'nested'), { recursive: true });
		const core = readFileSync(join(repoRoot, 'harness/roles/review-core.md'), 'utf8');
		const reviewer = readFileSync(join(repoRoot, 'harness/roles/reviewer.md'), 'utf8');
		const [, , missingResultsRule] = governedRules;
		const withoutAbsenceClause = core.replaceAll('never report their absence as a process failure', 'report their absence');
		const withoutBackwardCompatClause = core.replaceAll('the Backward Compatibility rule on a missing `--- TEST RESULTS ---` block: ', '');

		assert.ok(reviewer.includes('never report their absence as a process failure'));
		assert.notEqual(withoutAbsenceClause, core);
		assert.notEqual(withoutBackwardCompatClause, core);

		writeFileSync(join(root, 'harness/roles/review-core.md'), core);
		assert.deepEqual(findOffenders(root, missingResultsRule, ['harness/roles/review-core.md']), []);

		writeFileSync(join(root, 'harness/roles/review-core.md'), withoutAbsenceClause);
		assert.equal(findOffenders(root, missingResultsRule, ['harness/roles/review-core.md']).length, 1);

		writeFileSync(join(root, 'harness/roles/review-core.md'), withoutBackwardCompatClause);
		assert.equal(findOffenders(root, missingResultsRule, ['harness/roles/review-core.md']).length, 1);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

const ownershipFiles = collectSourceFiles(repoRoot, ownershipGlobs);

for (const rule of ownedRules) {
	test(`${rule.name} is stated in its owner file(s) only`, () => {
		for (const owner of rule.owners) {
			assert.ok(ownershipFiles.includes(owner), `owner ${owner} is not a scanned source file`);
			assert.ok(rule.signature.test(readFileSync(join(repoRoot, owner), 'utf8')), `owner ${owner} no longer states ${rule.name}`);
		}
		const restatements = findRestatements(repoRoot, rule, ownershipFiles);
		assert.deepEqual(restatements, [], `${rule.name} restated outside its owner at:\n${restatements.join('\n')}`);
	});
}

test('a rule signature pasted into a non-owner file is reported', () => {
	const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
	try {
		for (const { dir } of ownershipGlobs) cpSync(join(repoRoot, dir), join(root, dir), { recursive: true });
		const files = collectSourceFiles(root, ownershipGlobs);
		for (const rule of ownedRules) assert.deepEqual(findRestatements(root, rule, files), [], `${rule.name} already restated in the copied tree`);

		const pastes = [
			['harness/roles/implementer.md', 'The leader never adds, removes, renumbers or retags the breakdown.\n', 'R10 Frozen breakdown'],
			['docs/harness/README.md', '\n## Audit record\n', 'R7 review.md and Audit record'],
			['.claude/routines/epic-task-implementer.md', 'Verdicts of APPROVED means no unresolved CRITICAL.\n', 'A prior-finding states and verdict'],
			['harness/roles/reviewer.md', 'The loop runs at most 3 review rounds.\n', 'R8 Round cap'],
			['harness/roles/reviewer.md', 'Report: openspec/progress/proposal-review_{change}_final.md\n', 'R13 Final full review'],
			['harness/roles/leader.md', 'grep -n x openspec/changes/*/specs/y/spec.md\n', 'R12 Overlapping changes'],
		];
		for (const [file, line, ruleName] of pastes) {
			const rule = ownedRules.find((candidate) => candidate.name === ruleName);
			appendFileSync(join(root, file), line);
			assert.deepEqual(findRestatements(root, rule, files), [file], `${ruleName} pasted into ${file} is not reported`);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('R14 New symbol definition pasted into the conventions lens source or the PR review skill is reported', () => {
	const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
	try {
		for (const { dir } of ownershipGlobs) cpSync(join(repoRoot, dir), join(root, dir), { recursive: true });
		const files = collectSourceFiles(root, ownershipGlobs);
		const rule = ownedRules.find((candidate) => candidate.name === 'R14 New symbol definition');
		const lens = 'harness/roles/reviewer-conventions.md';
		const skill = '.agents/skills/code-review-fluxput/SKILL.md';
		assert.ok(files.includes(lens) && files.includes(skill), 'the conventions lens or the PR review skill is not a scanned source');
		assert.deepEqual(findRestatements(root, rule, files), []);

		appendFileSync(join(root, lens), 'A new symbol is any new public method added to an existing class.\n');
		assert.deepEqual(findRestatements(root, rule, files), [lens]);

		appendFileSync(join(root, skill), 'Count a new public method to an existing class as a new symbol.\n');
		assert.deepEqual(findRestatements(root, rule, files), [skill, lens]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the search-before-create fragment names no project path or symbol', () => {
	const fragmentPath = 'harness/roles/search-before-create.md';
	assert.ok(existsSync(join(repoRoot, fragmentPath)), `${fragmentPath} does not exist`);
	const fragment = readFileSync(join(repoRoot, fragmentPath), 'utf8');
	assert.doesNotMatch(fragment, /(^|[^\w])(apps|packages)\//, 'fragment names an apps/ or packages/ path');
	for (const symbol of ['AssetDisplayName', 'findById']) {
		assert.ok(!fragment.includes(symbol), `fragment names the project symbol ${symbol}`);
	}
});

const bannedEverywhere = ['planning-gate', 'Lowest-Open-Section'];

const bannedPerFile = [
	['harness/roles/leader.md', ['get approval (single gate)', 'Ask to proceed', '"Which environment?', 'If ambiguous, ask the user']],
	['.agents/skills/task/SKILL.md', ['Ask the user for approval', 'ask the user: "Which environment?']],
	['scripts/harness/build.mjs', ["get the user's approval"]],
];

function findStartStops(root, files) {
	const found = [];
	for (const file of files) {
		const content = readFileSync(join(root, file), 'utf8');
		for (const phrase of bannedEverywhere) if (content.includes(phrase)) found.push(`${file}: ${phrase}`);
	}
	for (const [file, phrases] of bannedPerFile) {
		const content = readFileSync(join(root, file), 'utf8');
		for (const phrase of phrases) if (content.includes(phrase)) found.push(`${file}: ${phrase}`);
	}
	return found;
}

test('no harness source keeps a human stop between the issue and the final result', () => {
	assert.deepEqual(findStartStops(repoRoot, ownershipFiles), []);
});

test('build.mjs keeps a chat substitute for AskUserQuestion', () => {
	const build = readFileSync(join(repoRoot, 'scripts/harness/build.mjs'), 'utf8');
	assert.ok(build.includes('There is no \\`AskUserQuestion\\` tool'), 'build.mjs lost the AskUserQuestion substitute');
	assert.ok(build.includes('ask the user directly in chat and wait for the answer'), 'build.mjs lost the chat substitute wording');
});

test('the harness README lists pnpm harness:test as running this file', () => {
	const readme = readFileSync(join(repoRoot, 'docs/harness/README.md'), 'utf8');
	assert.match(readme, /`pnpm harness:test`[^\n]*scripts\/harness\/rule-exceptions\.test\.mjs/);
});

test('a start stop pasted into a harness source is reported', () => {
	const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
	try {
		for (const { dir } of ownershipGlobs) cpSync(join(repoRoot, dir), join(root, dir), { recursive: true });
		mkdirSync(join(root, 'scripts/harness'), { recursive: true });
		cpSync(join(repoRoot, 'scripts/harness/build.mjs'), join(root, 'scripts/harness/build.mjs'));
		const files = collectSourceFiles(root, ownershipGlobs);
		assert.deepEqual(findStartStops(root, files), []);

		appendFileSync(join(root, 'harness/roles/implementer.md'), 'Run the planning-gate first.\n');
		assert.deepEqual(findStartStops(root, files), ['harness/roles/implementer.md: planning-gate']);

		appendFileSync(join(root, 'scripts/harness/build.mjs'), "\nget the user's approval\n");
		assert.deepEqual(findStartStops(root, files), [
			'harness/roles/implementer.md: planning-gate',
			"scripts/harness/build.mjs: get the user's approval",
		]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('a missing source directory fails loudly', () => {
	const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
	try {
		assert.throws(() => collectSourceFiles(root), /ENOENT/);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('leader step 11e keeps the files of an audit in progress', () => {
	const leader = readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8');
	const start = leader.indexOf('   e. Then, after all commits:');
	assert.notEqual(start, -1);
	const rest = leader.slice(start + 1);
	const next = rest.search(/\n(?:#+ |\d+\. | {3}[a-z]\. )/);
	const step = next === -1 ? rest : rest.slice(0, next);
	assert.match(step, /audit in progress/i);
	assert.match(
		step,
		/(keep|leave|preserve|skip)[^.\n]*(Files table|audit'?s? files|audit skill)|(Files table|audit'?s? files)[^.\n]*(kept|left|preserved|stay)/i,
	);
});
