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
	{
		name: 'D12 Open-Item resume',
		signature: /\*\*ANSWERED\*\* when a human \(unsigned\) reply/,
		owners: ['.agents/skills/proposer-routine-procedure/SKILL.md'],
	},
	{
		name: 'D12 Step-9 hard signal',
		signature:
			/spread(s|ing) over roughly 10\+ files|persisted data \(schema[,/] ?migration\) or a public API contract|persisted-data or public-API change/,
		owners: ['harness/roles/leader.md'],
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

function plantOwnedRuleTree(root, owner, ownerText, routines) {
	for (const { dir } of ownershipGlobs) mkdirSync(join(root, dir), { recursive: true });
	mkdirSync(join(root, '.agents/skills/plain'), { recursive: true });
	writeFileSync(join(root, '.agents/skills/plain/SKILL.md'), 'plain\n');
	writeFileSync(join(root, 'harness/roles/plain.md'), 'plain\n');
	writeFileSync(join(root, 'docs/harness/README.md'), 'plain\n');
	for (const routine of routines) writeFileSync(join(root, routine), 'plain\n');
	mkdirSync(join(root, dirname(owner)), { recursive: true });
	writeFileSync(join(root, owner), ownerText);
	return collectSourceFiles(root, ownershipGlobs);
}

test('the Open-Item resume rule restated in a proposer routine is reported', () => {
	const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
	try {
		const rule = ownedRules.find((candidate) => candidate.name === 'D12 Open-Item resume');
		const [owner] = rule.owners;
		const backlog = '.claude/routines/backlog-dev-proposer.md';
		const qa = '.claude/routines/qa-bug-proposer.md';
		const files = plantOwnedRuleTree(root, owner, 'An Open Item is **ANSWERED** when a human (unsigned) reply exists later in its thread.\n', [
			backlog,
			qa,
		]);
		assert.ok(files.includes(owner), `${owner} is not a scanned source`);
		assert.deepEqual(findRestatements(root, rule, files), []);

		appendFileSync(join(root, backlog), 'An Open Item is **ANSWERED** when a human (unsigned) reply exists later in its thread.\n');
		assert.deepEqual(findRestatements(root, rule, files), [backlog]);

		appendFileSync(join(root, qa), 'It counts as **ANSWERED** when a human (unsigned) reply follows my signed comment.\n');
		assert.deepEqual(findRestatements(root, rule, files), [backlog, qa]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the step-9 hard signal restated in the epic routine in either form is reported', () => {
	const rule = ownedRules.find((candidate) => candidate.name === 'D12 Step-9 hard signal');
	const [owner] = rule.owners;
	const epic = '.claude/routines/epic-task-implementer.md';
	const forms = [
		'it spreads over roughly 10+ files or 2+ features/domains the issue does not touch;\n',
		'a change spreading over roughly 10+ files or 2+ features the issue does not touch;\n',
		'it changes persisted data (schema, migration) or a public API contract the tasks did not ask for;\n',
		'it changes persisted data (schema/migration) or a public API contract the issue did not ask for;\n',
		'out of hand by a hard signal (unrequested persisted-data or public-API change, size L or more);\n',
	];
	for (const form of forms) {
		const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
		try {
			const files = plantOwnedRuleTree(root, owner, '- it spreads over roughly 10+ files, or over 2+ features;\n', [epic]);
			assert.ok(files.includes(owner), `${owner} is not a scanned source`);
			assert.deepEqual(findRestatements(root, rule, files), []);

			appendFileSync(join(root, epic), form);
			assert.deepEqual(findRestatements(root, rule, files), [epic], `form "${form.trim()}" is not reported`);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	}
});

test('the step-9 hard signal signature matches the leader alone and not the genuine-doubt line of the epic routine', () => {
	const rule = ownedRules.find((candidate) => candidate.name === 'D12 Step-9 hard signal');
	const leader = readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8');
	assert.match(leader, /persisted data \(schema, migration\) or a public API contract/);
	assert.match(leader, /persisted-data or public-API change/);
	const epic = readFileSync(join(repoRoot, '.claude/routines/epic-task-implementer.md'), 'utf8');
	const doubt = epic.split('\n').find((line) => line.includes('**A genuine doubt**'));
	assert.ok(doubt, 'the epic routine lost its genuine-doubt point');
	assert.match(doubt, /a public API, persisted data/);
	assert.doesNotMatch(doubt, rule.signature);
	assert.deepEqual(findRestatements(repoRoot, rule, ownershipFiles), []);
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

test('the task skill hands an issue without OpenSpec to the Orchestration Protocol instead of explore and propose', () => {
	const task = readFileSync(join(repoRoot, '.agents/skills/task/SKILL.md'), 'utf8');
	const line = task.split('\n').find((candidate) => candidate.includes('**No OpenSpec found**'));
	assert.ok(line, 'the task skill lost its "No OpenSpec found" outcome');
	assert.match(line, /Orchestration Protocol/);
	assert.match(line, /step 7\.4/);
	assert.doesNotMatch(line, /\/openspec-(explore|propose)/);
});

test('the leader checks the main specs of a standalone issue in step 7.4', () => {
	const leader = readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8');
	assert.match(leader, /^7\.4\. \*\*Main-spec check for a standalone issue\*\*/m);
});

test('both proposer routines read the shared procedure skill by path and the skill is never model-invoked', () => {
	for (const routine of ['.claude/routines/backlog-dev-proposer.md', '.claude/routines/qa-bug-proposer.md']) {
		const content = readFileSync(join(repoRoot, routine), 'utf8');
		assert.ok(content.includes('`.claude/skills/proposer-routine-procedure/SKILL.md`'), `${routine} no longer names the shared procedure path`);
	}
	const skill = readFileSync(join(repoRoot, '.agents/skills/proposer-routine-procedure/SKILL.md'), 'utf8');
	const frontmatter = skill.match(/^---\n([\s\S]*?)\n---\n/);
	assert.ok(frontmatter, 'proposer-routine-procedure lost its frontmatter');
	assert.match(frontmatter[1], /^disable-model-invocation: true$/m);
});

test('the epic routine references leader protocol steps 9.5 and 11 and step 7.4 for a standalone issue', () => {
	const epic = readFileSync(join(repoRoot, '.claude/routines/epic-task-implementer.md'), 'utf8');
	assert.match(epic, /Orchestration Protocol step 11\b/);
	assert.match(epic, /Orchestration Protocol step 9\.5\b/);
	const standalone = epic.split('\n').find((line) => line.includes('standalone issue with no OpenSpec change'));
	assert.ok(standalone, 'the epic routine lost its standalone-issue exception');
	assert.match(standalone, /step 7\.4/);
});

test('the harness README no longer asks to mirror the leader protocol by hand', () => {
	const readme = readFileSync(join(repoRoot, 'docs/harness/README.md'), 'utf8');
	assert.ok(!readme.includes('mirror the leader protocol by hand'), 'the README still asks to mirror the leader protocol by hand');
});

test('openspec-propose classifies the work into tiers with a spec-less tier and a no-change tier', () => {
	const propose = readFileSync(join(repoRoot, '.agents/skills/openspec-propose/SKILL.md'), 'utf8');
	const start = propose.indexOf('**Classify the work**');
	assert.notEqual(start, -1, 'openspec-propose lost its classification step');
	const step = propose.slice(start, propose.indexOf('\n2. ', start));
	assert.match(step, /`skip_specs`/);
	assert.match(step, /`create-issue`/);
});

test('the reviewer PROPOSAL checks replace spec deltas of a skip_specs change with two spec-less checks and a CRITICAL rule', () => {
	const reviewer = readFileSync(join(repoRoot, 'harness/roles/reviewer.md'), 'utf8');
	const specCheck = reviewer.split('\n').find((line) => line.startsWith('c. **Spec deltas**'));
	assert.ok(specCheck, 'the reviewer lost its Proposal Review check (c) Spec deltas');
	assert.match(specCheck, /\*\*Spec-less branch:\*\* for a change whose `\.openspec\.yaml` sets `skip_specs: true`/);
	assert.match(specCheck, /the absence of spec deltas is not a finding/);
	assert.match(specCheck, /`proposal\.md` states explicitly that the change introduces no user-visible behaviour change/);
	assert.match(
		specCheck,
		/no artifact of the change describes a user-visible behaviour change, or a change to behaviour that a requirement under `openspec\/specs\/` specifies/,
	);
	const critical = reviewer.split('\n').find((line) => line.startsWith('- **CRITICAL**'));
	assert.ok(critical, 'the reviewer lost its CRITICAL severity list');
	assert.match(
		critical,
		/for a change whose `\.openspec\.yaml` sets `skip_specs: true`, a `proposal\.md` that does not state that the change introduces no user-visible behaviour change, or an artifact that describes a user-visible behaviour change or a change to behaviour a requirement under `openspec\/specs\/` specifies \(`Spec`\), and any file under the change's `specs\/` folder \(`Pipeline`\)/,
	);
});

test('the proposer routine procedure never takes tier 3 and gives a technical source the tier-2 skip_specs shape', () => {
	const skill = readFileSync(join(repoRoot, '.agents/skills/proposer-routine-procedure/SKILL.md'), 'utf8');
	const start = skill.indexOf('\n## Tier rule\n');
	assert.notEqual(start, -1, 'proposer-routine-procedure lost its Tier rule section');
	const section = skill.slice(start, skill.indexOf('\n## ', start + 1));
	assert.match(
		section,
		/a proposer routine always creates a change, because its output is a proposal PR, so it never takes tier 3 \(small technical work, no change\)/,
	);
	assert.match(section, /gets the tier-2 shape: the artifact batch's prompt says `skip_specs`/);
	assert.match(section, /When it is unclear, it is tier 1\./);
});

const deletedSkills = ['openspec-apply-change', 'openspec-bulk-archive-change', 'openspec-sync-specs'];

const deletedSkillScanFiles = ['harness/instructions.md', 'harness/roles.yaml'];

function findDeletedSkillMentions(root) {
	const found = [];
	for (const skill of deletedSkills) {
		if (existsSync(join(root, '.agents/skills', skill))) found.push(`.agents/skills/${skill}/`);
	}
	const files = [
		...collectSourceFiles(root, [...ownershipGlobs, { dir: 'harness/skill-evals', match: (name) => name.endsWith('.yaml') }]),
		...deletedSkillScanFiles,
	];
	for (const file of files) {
		const content = readFileSync(join(root, file), 'utf8');
		for (const skill of deletedSkills) if (content.includes(skill)) found.push(`${file}: ${skill}`);
	}
	return found;
}

test('the deleted apply and spec-sync skills have no folder and no mention in a harness source', () => {
	const found = findDeletedSkillMentions(repoRoot);
	assert.deepEqual(found, [], `deleted skills still present at:\n${found.join('\n')}`);
});

test('a planted deleted-skill folder or mention is reported', () => {
	const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
	try {
		for (const { dir } of ownershipGlobs) mkdirSync(join(root, dir), { recursive: true });
		writeFileSync(join(root, 'harness/roles/clean.md'), 'plain\n');
		writeFileSync(join(root, '.claude/routines/clean.md'), 'plain\n');
		mkdirSync(join(root, '.agents/skills/openspec-archive-change'), { recursive: true });
		writeFileSync(join(root, '.agents/skills/openspec-archive-change/SKILL.md'), 'Run openspec archive.\n');
		writeFileSync(join(root, 'docs/harness/README.md'), 'plain\n');
		writeFileSync(join(root, 'harness/instructions.md'), 'plain\n');
		writeFileSync(join(root, 'harness/roles.yaml'), 'roles: {}\n');
		mkdirSync(join(root, 'harness/skill-evals'), { recursive: true });
		writeFileSync(join(root, 'harness/skill-evals/openspec-archive-change.yaml'), 'skill: openspec-archive-change\n');
		assert.deepEqual(findDeletedSkillMentions(root), []);

		mkdirSync(join(root, '.agents/skills/openspec-sync-specs'), { recursive: true });
		assert.deepEqual(findDeletedSkillMentions(root), ['.agents/skills/openspec-sync-specs/']);

		appendFileSync(join(root, 'harness/roles.yaml'), 'skills: [openspec-apply-change]\n');
		appendFileSync(join(root, 'docs/harness/README.md'), 'Run openspec-bulk-archive-change.\n');
		appendFileSync(join(root, 'harness/instructions.md'), '`/openspec-sync-specs`\n');
		appendFileSync(
			join(root, 'harness/skill-evals/openspec-archive-change.yaml'),
			'    why: "Applying tasks is openspec-apply-change, not archiving."\n',
		);
		assert.deepEqual(findDeletedSkillMentions(root), [
			'.agents/skills/openspec-sync-specs/',
			'docs/harness/README.md: openspec-bulk-archive-change',
			'harness/skill-evals/openspec-archive-change.yaml: openspec-apply-change',
			'harness/instructions.md: openspec-sync-specs',
			'harness/roles.yaml: openspec-apply-change',
		]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('openspec-archive-change archives only through the openspec archive command', () => {
	const archive = readFileSync(join(repoRoot, '.agents/skills/openspec-archive-change/SKILL.md'), 'utf8');
	assert.match(archive, /`openspec archive <name> -y`/);
	assert.match(archive, /`openspec archive <name> -y --skip-specs`/);
	assert.doesNotMatch(archive, /mkdir -p openspec\/changes\/archive/);
	assert.doesNotMatch(archive, /\bmv openspec\/changes\//);
	assert.doesNotMatch(archive, /Sync anyway/);
	assert.doesNotMatch(archive, /subagent_type/);
});

test('the implementer reads the artifacts the leader names instead of running openspec instructions apply', () => {
	const implementer = readFileSync(join(repoRoot, 'harness/roles/implementer.md'), 'utf8');
	assert.doesNotMatch(implementer, /openspec instructions apply/);
	assert.match(implementer, /^2\. \*\*Read the change artifacts the leader's prompt names\*\*/m);
});

test('the leader Implementer Template names the artifact paths or the standalone-issue form', () => {
	const leader = readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8');
	const start = leader.indexOf('### Implementer Template');
	assert.notEqual(start, -1, 'the leader lost its Implementer Template');
	const end = leader.indexOf('\n### ', start + 1);
	const template = leader.slice(start, end === -1 ? undefined : end);
	assert.match(template, /`openspec\/changes\/<change>\/proposal\.md`/);
	assert.match(template, /`tasks\.md`/);
	assert.match(template, /none — standalone issue `<FLUX-n>`/);
});

test('openspec-to-linear writes an epic of Why and OpenSpec and subtasks that point to their tasks.md section', () => {
	const skill = readFileSync(join(repoRoot, '.agents/skills/openspec-to-linear/SKILL.md'), 'utf8');
	const epicStart = skill.indexOf('## Step 4: Create Epic in Linear');
	const subtaskStart = skill.indexOf('## Step 5: Create Subtasks per Section');
	const subtaskEnd = skill.indexOf('\n## Step 5.5', subtaskStart);
	assert.notEqual(epicStart, -1, 'openspec-to-linear lost its Step 4');
	assert.notEqual(subtaskStart, -1, 'openspec-to-linear lost its Step 5');
	const epic = skill.slice(epicStart, subtaskStart);
	const template = epic.match(/```markdown\n([\s\S]*?)\n\s*```/);
	assert.ok(template, 'Step 4 lost its epic description template');
	const headings = template[1]
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => line.startsWith('## '));
	assert.deepEqual(headings, ['## Why', '## OpenSpec']);
	const subtasks = skill.slice(subtaskStart, subtaskEnd === -1 ? undefined : subtaskEnd);
	assert.doesNotMatch(subtasks, /full list of task items/);
	assert.ok(
		subtasks.includes('`openspec/changes/{change_name}/tasks.md` — Section N'),
		'Step 5 lost the OpenSpec block that points to the tasks.md section',
	);
});

test('code-review-fluxput step 4b.1a runs the Freshness Check and stops on a fresh APPROVED review', () => {
	const skill = readFileSync(join(repoRoot, '.agents/skills/code-review-fluxput/SKILL.md'), 'utf8');
	const start = skill.search(/^1a\. \*\*Skip a fresh APPROVED audit\.\*\*/m);
	assert.notEqual(start, -1, 'code-review-fluxput lost its step 4b.1a');
	const proposalStart = skill.indexOf('### 4b. Proposal-only PR');
	const validateStart = skill.indexOf('\n2. **Validate in the worktree**', start);
	assert.ok(proposalStart !== -1 && proposalStart < start, 'step 1a is no longer inside section 4b');
	assert.notEqual(validateStart, -1, 'step 1a is no longer followed by step 4b.2');
	const step = skill.slice(start, validateStart);
	assert.match(step, /Freshness Check of skill `openspec-audit-proposal`/);
	assert.match(step, /\*\*Fresh and APPROVED\*\* → skip steps 4b\.2–4b\.6/);
	assert.match(step, /`event: "COMMENT"`/);
	assert.match(step, /and stop\./);
	assert.match(step, /\*\*Missing, stale, or fresh but not APPROVED\*\* → continue with step 4b\.2/);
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
