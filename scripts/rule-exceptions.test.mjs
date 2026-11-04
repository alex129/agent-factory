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

const deliverPrSkillPath = '.agents/skills/deliver-pr/SKILL.md';

const ownedRules = [
	{
		name: 'R1 Freshness Hash',
		signature: /git hash-object --stdin|checkbox state of every task|normalized (artifacts|`tasks\.md`)/,
		owners: [skillOwner],
	},
	{
		name: 'R2 Freshness Check',
		signature: /Different → \*\*stale|Equal → \*\*fresh/,
		owners: [skillOwner],
	},
	{ name: 'R3 Light audit belongs to the spec flow', signature: /belongs to the spec flow only/, owners: [skillOwner] },
	{
		name: 'R4 Single reviewer pass and single fix batch',
		signature: /runs once per audit|second reviewer pass or a second fix batch/,
		owners: [skillOwner],
	},
	{ name: 'R5 Two audit contexts', signature: /Ask the user before the fix batch; the answer joins the fix list/, owners: [skillOwner] },
	{ name: 'R6 No implementation flow runs the audit', signature: /Never run this audit from an implementation flow/, owners: [skillOwner] },
	{ name: 'R7 review.md and Audit record', signature: /`- (Artifact hash|Verdict):`|^## Audit record$/m, owners: [skillOwner] },
	{ name: 'R8 Change-Name Fallback', signature: /final artifact batch|block-leader-writes\.sh:10-11/, owners: [skillOwner] },
	{ name: 'R9 Frozen breakdown', signature: /never adds, removes, renumbers or retags/, owners: [skillOwner] },
	{
		name: 'R10 Contexts',
		signature: /records it as an Open Item with the conservative option applied/,
		owners: [skillOwner],
	},
	{
		name: 'A prior-finding states and verdict',
		signature: /`No longer applicable`|APPROVED means no unresolved CRITICAL/,
		owners: ['harness/roles/review-core.md'],
	},
	{
		name: 'B leader writes review.md only in the spec flow',
		signature: /`review\.md`, only in the spec flow \(`openspec-propose`[^)]*the proposer routines' `unattended` audit/,
		owners: ['harness/roles/leader.md'],
	},
	{
		name: 'Conformance rule: a task ticked as done but not implemented is CRITICAL',
		signature: /ticked\s+(as\s+)?done\s+(in\s+tasks\.md\s+)?but\s+not\s+(actually\s+)?implemented/,
		owners: ['harness/roles/reviewer-correctness.md'],
	},
	{
		name: 'Leader Claims rule: a claim is verified against the code and is never a mitigation',
		signature: /never lowers a finding'?s severity|decided or doubted something is not a mitigation/,
		owners: ['harness/roles/review-core.md'],
	},
	{ name: 'R12 Overlapping changes', signature: /openspec\/changes\/\*\/specs\//, owners: [skillOwner] },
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
	{
		name: 'Stale-main-spec exception of the step-9 hard signal',
		signature: /a missing or wrong spec update: the main spec is stale|any finding on a standalone entry other than a stale main spec/,
		owners: ['harness/roles/leader.md'],
	},
	{
		name: 'Blast radius before the panel',
		signature: /Blast radius before the panel|Blast radius \(step 7\.8\)|let them re-derive the blast radius/,
		owners: ['harness/roles/leader.md', '.agents/skills/code-review-fluxput/SKILL.md'],
	},
	{
		name: 'Post-approval round cap',
		signature: /A post-approval round is \*\*not\*\* a re-review round|never takes `--previous` from the block/,
		owners: ['harness/roles/leader.md'],
	},
	{
		name: 'Behaviour claims pinned with an exact-output test',
		signature: /never a looser match|`Claim not testable: /,
		owners: ['harness/roles/test-writer.md'],
	},
	{
		name: 'Delivery procedure',
		signature: /at most 3 fix-and-push rounds/,
		owners: [deliverPrSkillPath],
	},
];

const removedAuditCommit = /docs\(openspec\): audit/;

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
			['harness/roles/implementer.md', 'The proposal audit belongs to the spec flow only.\n', 'R3 Light audit belongs to the spec flow'],
			['docs/harness/README.md', '\n## Audit record\n', 'R7 review.md and Audit record'],
			['.claude/routines/epic-task-implementer.md', 'Verdicts of APPROVED means no unresolved CRITICAL.\n', 'A prior-finding states and verdict'],
			[
				'harness/roles/reviewer.md',
				"The leader writes `review.md`, only in the spec flow (`openspec-propose`, the proposer routines' `unattended` audit).\n",
				'B leader writes review.md only in the spec flow',
			],
			['.claude/routines/epic-task-implementer.md', 'Ask the user before the fix batch; the answer joins the fix list.\n', 'R5 Two audit contexts'],
			['harness/roles/test-writer.md', 'The leader never adds, removes, renumbers or retags the breakdown.\n', 'R9 Frozen breakdown'],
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

test('no source file states the removed docs(openspec): audit commit', () => {
	const offenders = ownershipFiles.filter((file) => removedAuditCommit.test(readFileSync(join(repoRoot, file), 'utf8')));
	assert.deepEqual(offenders, [], `the audit commit is gone but is still named at:\n${offenders.join('\n')}`);
});

test('the audit skill states the light audit: one reviewer pass, one fix batch, two contexts', () => {
	const skill = readFileSync(join(repoRoot, skillOwner), 'utf8');
	assert.match(skill, /one reviewer pass in PROPOSAL mode for size M or L/);
	assert.match(skill, /at most one implementer artifact fix batch/);
	assert.match(skill, /names one of two contexts/);
	assert.match(skill, /never reads `review\.md`/);
	assert.doesNotMatch(skill, /planning-gate|proposal-snapshot|3 review rounds/);
});

function sliceBetween(content, startPattern, endPattern, label) {
	const start = content.search(startPattern);
	assert.notEqual(start, -1, `${label} is missing`);
	const rest = content.slice(start + 1);
	const end = rest.search(endPattern);
	return end === -1 ? content.slice(start) : content.slice(start, start + 1 + end);
}

function leaderStepThreeSix() {
	const leader = readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8');
	return sliceBetween(leader, /^3\.6\. /m, /^\d+(?:\.\d+)?\. /m, 'leader step 3.6');
}

test('the audit skill runs the reviewer pass for a skip_specs change whatever its size and context', () => {
	const skill = readFileSync(join(repoRoot, skillOwner), 'utf8');
	const step = sliceBetween(skill, /^### 3\. Step B/m, /^### /m, 'audit step 3 (Step B)');
	const decision = step.slice(0, step.indexOf('Build one context digest'));
	assert.match(decision, /skip_specs/, 'the step deciding when the reviewer pass runs does not name skip_specs changes');
	const skipSentence = decision.split('\n').find((line) => /^Skip this step/.test(line));
	if (skipSentence) assert.match(skipSentence, /skip_specs/, 'the size-S skip sentence does not exclude skip_specs changes');
});

test('every step-3.6 bullet the task skill quotes exists in leader step 3.6 and the task skill names no review freshness check', () => {
	const task = readFileSync(join(repoRoot, '.agents/skills/task/SKILL.md'), 'utf8');
	const quoted = [...task.matchAll(/"Never skipped: ([^"]+)"/g)].map((match) => match[1]);
	assert.ok(quoted.length > 0, 'the task skill quotes no "Never skipped" bullet of step 3.6');
	const bullets = [...leaderStepThreeSix().matchAll(/\*\*Never skipped: ([^*]+?)\.?\*\*/g)].map((match) => match[1]);
	const missing = quoted.filter((name) => !bullets.includes(name));
	assert.deepEqual(missing, [], `the task skill quotes step-3.6 bullets that do not exist: ${missing.join(' | ')}`);
	assert.doesNotMatch(task, /review freshness check|Freshness Check/i);
});

test('the task skill bootstrap reads no review.md and reports no proposal review state', () => {
	const task = readFileSync(join(repoRoot, '.agents/skills/task/SKILL.md'), 'utf8');
	assert.doesNotMatch(task, /review\.md/);
	assert.doesNotMatch(task, /Proposal review state/i);
});

test('leader step 3.6 design-facts bullet states the run never runs the audit and never reads review.md', () => {
	const step = leaderStepThreeSix();
	const bullet = step.split('\n').find((line) => line.startsWith("   - **Never skipped: the design's facts against HEAD.**"));
	assert.ok(bullet, 'leader step 3.6 lost its "Never skipped: the design\'s facts against HEAD" bullet');
	assert.match(bullet, /this run never runs it and never reads `openspec\/changes\/<change>\/review\.md`/);
	assert.doesNotMatch(step, /Freshness Check|freshness check/);
});

test('the epic routine Phase 3 point 3 never runs the audit and never reads review.md', () => {
	const epic = readFileSync(join(repoRoot, '.claude/routines/epic-task-implementer.md'), 'utf8');
	const phase = sliceBetween(epic, /^## PHASE 3 /m, /^## /m, 'epic routine Phase 3');
	const point = sliceBetween(phase, /^3\. /m, /^\d+\. /m, 'epic routine Phase 3 point 3');
	assert.match(point, /this routine never runs it and never reads `openspec\/changes\/<change>\/review\.md`/);
	assert.doesNotMatch(point, /Proposal review state|Freshness Check/);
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

function deliverPrSkill() {
	assert.ok(existsSync(join(repoRoot, deliverPrSkillPath)), `${deliverPrSkillPath} does not exist`);
	return readFileSync(join(repoRoot, deliverPrSkillPath), 'utf8');
}

test('the deliver-pr skill exists, is never invoked by the model on its own and is listed in the leader skills', () => {
	const skill = deliverPrSkill();
	const frontmatter = skill.match(/^---\n([\s\S]*?)\n---/);
	assert.ok(frontmatter, 'the deliver-pr skill has no frontmatter');
	assert.match(frontmatter[1], /^disable-model-invocation: true$/m);
	const roles = readFileSync(join(repoRoot, 'harness/roles.yaml'), 'utf8');
	const leaderStart = roles.indexOf('\n  leader:');
	assert.notEqual(leaderStart, -1, 'roles.yaml lost its leader role');
	const leaderEnd = roles.indexOf('\n  implementer:', leaderStart);
	const leaderRole = roles.slice(leaderStart, leaderEnd === -1 ? undefined : leaderEnd);
	assert.match(leaderRole, /^\s+- deliver-pr$/m, 'the leader skills do not list deliver-pr');
});

test('the deliver-pr skill puts its Resume section after Inputs and before Commits and names the base-sync and archive done-tests', () => {
	const skill = deliverPrSkill();
	const headings = [...skill.matchAll(/^#{1,6}\s+(.+)$/gm)].map((match) => match[1].trim());
	const inputs = headings.findIndex((heading) => /^Inputs\b/.test(heading));
	const resume = headings.findIndex((heading) => /^Resume\b/.test(heading));
	const commits = headings.findIndex((heading) => /^Commits\b/.test(heading));
	assert.ok(inputs !== -1 && resume !== -1 && commits !== -1, `deliver-pr headings lack Inputs, Resume or Commits: ${headings.join(' | ')}`);
	assert.ok(inputs < resume && resume < commits, 'the Resume heading is not after Inputs and before Commits');
	const start = skill.search(/^#{1,6}\s+Resume\b/m);
	const next = skill.slice(start).search(/\n#{1,6}\s+Commits\b/);
	const section = skill.slice(start, start + next);
	assert.ok(section.includes('git merge-base --is-ancestor origin/<base> HEAD'), 'Resume does not name the base-sync done-test');
	assert.ok(section.includes('openspec/changes/archive/'), 'Resume does not name the archive done-test');
});

test('a Delivery procedure restatement pasted into the epic routine or the leader protocol is reported', () => {
	const rule = ownedRules.find((candidate) => candidate.name === 'Delivery procedure');
	assert.deepEqual(rule.owners, [deliverPrSkillPath]);
	const epic = '.claude/routines/epic-task-implementer.md';
	const leader = 'harness/roles/leader.md';
	for (const target of [epic, leader]) {
		const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
		try {
			const files = plantOwnedRuleTree(root, deliverPrSkillPath, '- The loop runs at most 3 fix-and-push rounds.\n', [epic, leader]);
			assert.ok(files.includes(deliverPrSkillPath), `${deliverPrSkillPath} is not a scanned source`);
			assert.deepEqual(findRestatements(root, rule, files), []);

			appendFileSync(join(root, target), 'Cap: at most 3 fix-and-push rounds. If CI is still red after the third, stop iterating.\n');
			assert.deepEqual(findRestatements(root, rule, files), [target], `the restatement pasted into ${target} is not reported`);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	}
});

test('the Delivery procedure signature leaves the Preflight dispatch call of the nightly routine alone', () => {
	const rule = ownedRules.find((candidate) => candidate.name === 'Delivery procedure');
	const nightly = readFileSync(join(repoRoot, '.claude/routines/nightly-repair.md'), 'utf8');
	assert.ok(nightly.includes('actions/workflows/preflight.yml/dispatches'), 'the nightly routine lost its Preflight dispatch call');
	assert.doesNotMatch(nightly, rule.signature);
	assert.equal(rule.signature.test('actions/workflows/preflight.yml/dispatches'), false);
});

test('the epic routine takes its delivery from the deliver-pr skill by path', () => {
	const epic = readFileSync(join(repoRoot, '.claude/routines/epic-task-implementer.md'), 'utf8');
	assert.ok(epic.includes('`.claude/skills/deliver-pr/SKILL.md`'), 'the epic routine does not name `.claude/skills/deliver-pr/SKILL.md` by path');
});

test('the epic routine keeps its Slack DM point, its WRAP-UP section and its never-merge prohibition', () => {
	const epic = readFileSync(join(repoRoot, '.claude/routines/epic-task-implementer.md'), 'utf8');
	assert.match(epic, /^\d+\. Send me a Slack DM\b/m, 'the epic routine lost its Slack DM point');
	assert.match(epic, /^## WRAP-UP\b/m, 'the epic routine lost its WRAP-UP section');
	assert.ok(
		epic.split('\n').some((line) => line.startsWith('- Never merge the PR')),
		'the epic routine lost its "Never merge the PR" prohibition',
	);
});

test('the epic routine no longer states the Delivery procedure or the Preflight dispatch call that the skill and the nightly routine keep', () => {
	const rule = ownedRules.find((candidate) => candidate.name === 'Delivery procedure');
	const dispatch = 'actions/workflows/preflight.yml/dispatches';
	const epic = readFileSync(join(repoRoot, '.claude/routines/epic-task-implementer.md'), 'utf8');
	const nightly = readFileSync(join(repoRoot, '.claude/routines/nightly-repair.md'), 'utf8');
	assert.doesNotMatch(epic, rule.signature, 'the epic routine still states the Delivery procedure round cap');
	assert.ok(!epic.includes(dispatch), 'the epic routine still carries the Preflight dispatch call');
	assert.ok(deliverPrSkill().includes(dispatch), 'the deliver-pr skill does not carry the Preflight dispatch call');
	assert.ok(nightly.includes(dispatch), 'the nightly routine lost its own Preflight dispatch call');
	assert.deepEqual(findRestatements(repoRoot, rule, ownershipFiles), []);
});

test('the epic routine Phase 4 point 4 passes deliver-pr the unattended context, the Phase 3 base and the harness-wired push target and ignores the bootstrap lines', () => {
	const epic = readFileSync(join(repoRoot, '.claude/routines/epic-task-implementer.md'), 'utf8');
	const delivery = epic.split('\n').find((line) => line.startsWith('4. Delivery: from here the run follows `.claude/skills/deliver-pr/SKILL.md`'));
	assert.ok(delivery, 'the epic routine lost its Phase 4 point 4 Delivery line');
	for (const fragment of [
		'with context `unattended`',
		'its sections in order from Commits through Watch',
		'as the base, the Phase 3 base',
		'as the push target, the harness-wired `claude/<slug>` branch (Phase 3)',
		'and the block verdict',
		'Ignore the `**Base**:` and `**Push target**:` lines of the `task` bootstrap summary',
		"Wherever the skill's local verification is leader step 12b limited by the caller's adaptation, this routine's adaptation is the local tier only (EXECUTION DISCIPLINE › Verification)",
	]) {
		assert.ok(delivery.includes(fragment), `the Phase 4 point 4 Delivery line lost "${fragment}"`);
	}
});

test('the epic routine Phase 5 and Phase 6 run the deliver-pr stages in the skill order and Phase 6 point 5 ends with Watch', () => {
	const epic = readFileSync(join(repoRoot, '.claude/routines/epic-task-implementer.md'), 'utf8');
	const phaseFive = epic.indexOf('\n## PHASE 5');
	const slackDm = epic.indexOf('\n6. Send me a Slack DM', phaseFive);
	assert.ok(phaseFive !== -1 && slackDm !== -1, 'the epic routine lost its Phase 5 heading or its Phase 6 Slack DM point');
	const delivery = epic.slice(phaseFive, slackDm);
	let previous = -1;
	for (const stage of [
		'`.claude/skills/deliver-pr/SKILL.md` › Archive and Linear',
		'`deliver-pr` › Base sync, Push and Preflight, in that order',
		'`deliver-pr` › Pull request',
		'`deliver-pr` › CI loop',
		'`deliver-pr` › UI evidence',
		'`deliver-pr` › Comments',
		'`deliver-pr` › Progress cleanup',
		'`deliver-pr` › Watch',
	]) {
		const position = delivery.indexOf(stage);
		assert.ok(position > previous, `Phase 5–6 does not run ${stage} after the previous stage`);
		previous = position;
	}
	const comments = delivery.split('\n').find((line) => line.startsWith('5. PR comments: `deliver-pr` › Comments'));
	assert.ok(comments, 'Phase 6 point 5 does not run deliver-pr › Comments');
	assert.ok(
		comments.endsWith('then `deliver-pr` › Progress cleanup, then `deliver-pr` › Watch.'),
		'Phase 6 point 5 does not end with Progress cleanup then Watch',
	);
	const localTier = delivery
		.split('\n')
		.filter((line) => line.includes("with the local tier only as every fix's local verification (EXECUTION DISCIPLINE › Verification)"));
	assert.deepEqual(
		localTier.map((line) => line.slice(0, 3)),
		['1. ', '3. '],
		'Phase 6 Preflight and CI loop do not keep the local tier only as their fix verification',
	);
});

test('every deliver-pr section the epic routine points to is a section of the deliver-pr skill and Cloud limits points to Remote-session limits', () => {
	const epic = readFileSync(join(repoRoot, '.claude/routines/epic-task-implementer.md'), 'utf8');
	const references = [...epic.matchAll(/deliver-pr(?:\/SKILL\.md)?` › ([^\n]*)/g)].map((match) => match[1]);
	assertPointsOnlyToDeliverPrSections('the epic routine', references);
	const cloudLimits = epic.split('\n').find((line) => line.startsWith('- **Cloud limits.**'));
	assert.ok(cloudLimits, 'the epic routine lost its Cloud limits bullet');
	assert.ok(
		cloudLimits.includes('talk to GitHub as `.claude/skills/deliver-pr/SKILL.md` › Remote-session limits states'),
		'the Cloud limits bullet does not point to deliver-pr › Remote-session limits',
	);
});

function epicSubsequentTurns() {
	const epic = readFileSync(join(repoRoot, '.claude/routines/epic-task-implementer.md'), 'utf8');
	const start = epic.indexOf('\n## SUBSEQUENT TURNS');
	const end = epic.indexOf('\n## WRAP-UP', start);
	assert.ok(start !== -1 && end !== -1, 'the epic routine lost its SUBSEQUENT TURNS or WRAP-UP heading');
	const lines = epic.slice(start, end).split('\n');
	const trigger = lines.find((line) => line.startsWith('When I tell you to read the comments and continue'));
	assert.ok(trigger, 'SUBSEQUENT TURNS lost its trigger line');
	return { lines, trigger };
}

test('the epic routine SUBSEQUENT TURNS keep their trigger line and Slack DM point and read the PR per deliver-pr Review comments in later turns', () => {
	const { lines, trigger } = epicSubsequentTurns();
	assert.ok(trigger.endsWith(':'), 'the SUBSEQUENT TURNS trigger line no longer introduces the numbered points');
	assert.ok(
		lines.some((line) => line.startsWith('1. Read the PR per `.claude/skills/deliver-pr/SKILL.md` › Review comments in later turns')),
		'SUBSEQUENT TURNS point 1 does not read the PR per deliver-pr › Review comments in later turns',
	);
	const notify = lines.find((line) => line.startsWith('4. Notify me via Slack DM when the round is done'));
	assert.ok(notify, 'SUBSEQUENT TURNS lost its point 4 Slack DM');
	assert.ok(notify.includes('"Pending confirmation" list'), 'SUBSEQUENT TURNS point 4 lost its Pending confirmation list');
	assert.ok(lines.includes('Repeat this cycle as many times as needed.'), 'SUBSEQUENT TURNS lost its repeat line');
});

function markdownSection(text, heading) {
	const start = text.indexOf(`\n## ${heading}\n`);
	assert.notEqual(start, -1, `the text has no ## ${heading} section`);
	const end = text.indexOf('\n## ', start + 1);
	return end === -1 ? text.slice(start) : text.slice(start, end);
}

function assertPointsOnlyToDeliverPrSections(source, references) {
	const sections = [...deliverPrSkill().matchAll(/^## (.+)$/gm)].map((match) => match[1].trim());
	assert.ok(references.length > 0, `${source} points to no deliver-pr section`);
	for (const reference of references) {
		assert.ok(
			sections.some((section) => reference.startsWith(section) && !/^\w/.test(reference.slice(section.length))),
			`${source} points to deliver-pr › ${reference.slice(0, 40)}, which does not start with a section of the skill`,
		);
	}
}

test('deliver-pr Archive and Linear never re-runs a failed openspec archive and the Resume row makes a failed archive the archive incident', () => {
	assert.ok(
		markdownSection(deliverPrSkill(), 'Archive and Linear').includes(
			'A failed `openspec archive` leaves the change in place: never move it by other means and never re-run the command',
		),
		'Archive and Linear lost its never-re-run rule for a failed archive',
	);
	assert.match(
		resumeRow('Archive and Linear'),
		/\bfail[^|]*\bincident\b/,
		'the Resume Archive and Linear row does not make a failed archive the archive incident',
	);
});

function resumeRow(name) {
	const row = markdownSection(deliverPrSkill(), 'Resume')
		.split('\n')
		.find((line) => line.startsWith(`| ${name} |`));
	assert.ok(row, `Resume lost its ${name} row`);
	return row;
}

test('the deliver-pr Resume Archive and Linear row never counts a change still in place as done', () => {
	assert.doesNotMatch(resumeRow('Archive and Linear'), /counts as done/, 'the Resume Archive and Linear row counts a change still in place as done');
});

test('the deliver-pr Resume Archive and Linear row never claims the archive incident is already reported', () => {
	assert.doesNotMatch(
		resumeRow('Archive and Linear'),
		/already reported/,
		'the Resume Archive and Linear row claims the incident is already reported',
	);
});

test('the deliver-pr Resume Archive and Linear row has the resumed run run openspec archive once', () => {
	assert.match(
		resumeRow('Archive and Linear'),
		/\bruns `openspec archive[^`]*`[^|]*\bonce\b/,
		'the Resume Archive and Linear row does not have the resumed run run `openspec archive` once',
	);
});

test('deliver-pr reports a failed archive on resume as the archive incident in the PR body and in the caller notification', () => {
	const reportsBoth = (text) => /\bincident\b[^|]*\breported in the PR(?: body)?\b[^|]*\bcaller's notification\b/.test(text);
	const archiveSection = markdownSection(deliverPrSkill(), 'Archive and Linear').replace(/\s+/g, ' ');
	const failedArchiveSentence = sentencesOf(archiveSection).find((sentence) => sentence.startsWith('A failed `openspec archive`'));
	const sectionReportsBoth = /\bin the PR\b[^.]*\bcaller's notification\b/.test(failedArchiveSentence ?? '');
	assert.ok(
		reportsBoth(resumeRow('Archive and Linear')) || sectionReportsBoth,
		'neither the Resume Archive and Linear row nor Archive and Linear reports the archive incident in the PR body and the caller notification',
	);
});

test('the deliver-pr Resume Archive and Linear row updates the open pull request body to drop the earlier archive failure when the resumed archive succeeds', () => {
	const row = resumeRow('Archive and Linear');
	assert.match(row, /\barchive\b[^|]*\bsucceeds\b/, 'the Resume Archive and Linear row does not handle a resumed archive that succeeds');
	assert.match(row, /\bpull request is (?:already )?open\b/, 'the Resume Archive and Linear row does not handle a pull request already open');
	assert.ok(row.includes('update_pull_request'), 'the Resume Archive and Linear row does not update the pull request body with update_pull_request');
	assert.match(
		row,
		/gh api -X PATCH [^|]*-f body='<body>'/,
		"the Resume Archive and Linear row does not update the pull request body with an inline gh api -X PATCH … -f body='<body>'",
	);
	assert.match(
		row,
		/\bdrop[^|]*\bfailure\b/,
		'the Resume Archive and Linear row does not drop the earlier archive failure from the pull request body',
	);
});

test('the deliver-pr Resume Archive and Linear row states a recovered archive in the caller notification', () => {
	assert.match(
		resumeRow('Archive and Linear'),
		/\brecovered archive\b[^|]*\bcaller's notification\b|\bcaller's notification\b[^|]*\brecovered archive\b/,
		'the Resume Archive and Linear row does not state the recovered archive in the caller notification',
	);
});

test('deliver-pr opens the pull request only once the Preflight outcome is final, a known develop failure included', () => {
	const finalOutcomes = [/\bgreen\b/, /\bcapped\b/, /\bblocked by (?:a )?known develop failure\b/, /\bnot executed\b/];
	const opening = sentencesOf(markdownSection(deliverPrSkill(), 'Pull request')).find((sentence) =>
		sentence.includes('open the PR READY FOR REVIEW — NEVER before'),
	);
	assert.ok(opening, 'Pull request lost its open-only-after-the-Preflight sentence');
	for (const outcome of finalOutcomes) {
		assert.match(opening, outcome, `Pull request opens the PR without waiting for the final Preflight outcome ${outcome}`);
	}
	const cap = sentencesOf(markdownSection(deliverPrSkill(), 'Preflight')).find((sentence) => sentence.includes('do you open the PR'));
	assert.ok(cap, 'Preflight lost its open-the-PR-only-when sentence');
	for (const outcome of finalOutcomes) {
		assert.match(cap, outcome, `Preflight opens the PR without waiting for the final outcome ${outcome}`);
	}
	assert.ok(
		markdownSection(deliverPrSkill(), 'Resume').includes('the pull request is opened only after the Preflight outcome is final'),
		'the Resume Preflight row does not open the pull request only after the Preflight outcome is final',
	);
});

test('the deliver-pr Pull request puts the Sesión de Claude line first only when the session has a claude.ai session URL and omits it otherwise', () => {
	const line = markdownSection(deliverPrSkill(), 'Pull request')
		.split('\n')
		.find((candidate) => candidate.startsWith('- PR body first line'));
	assert.ok(line, 'Pull request lost its PR body first line bullet');
	assert.ok(line.includes("`**Sesión de Claude:** <this session's URL>`"), 'the PR body first line bullet lost its Sesión de Claude line');
	assert.match(
		line,
		/\bwhen\b[^\n]{0,60}\bclaude\.ai session URL\b/i,
		'the Sesión de Claude line is not conditioned on the session having a claude.ai session URL',
	);
	assert.match(line, /\bomit/i, 'the PR body first line bullet does not say that a session without a claude.ai session URL omits the line');
});

test('leader step 10 Doubts give every Doubt a one-line Title, the key deliver-pr matches its Doubt comments by', () => {
	assert.ok(
		markdownSection(deliverPrSkill(), 'Resume').includes('one comment per Doubt (matched by its Title)'),
		'deliver-pr Resume no longer matches the Doubt comments by their Title',
	);
	const doubts = leaderNumberedStep(10)
		.split('\n')
		.find((line) => line.trimStart().startsWith('- **Doubts** —'));
	assert.ok(doubts, 'leader step 10 lost its Doubts entry');
	assert.match(doubts, /\bTitle\b/, 'leader step 10 Doubts define no Title');
	assert.match(doubts, /\bone[- ]line\b/, 'leader step 10 Doubts do not make the Title one line');
});

test('leader step 1 enters the resume mapping when progress files exist or, in a delivering run, when the block commits are on the branch', () => {
	const intro = leaderNumberedStep(1).split('\n')[0];
	const gate = sentencesOf(intro).find((sentence) => sentence.includes('progress files exist'));
	assert.ok(gate, 'leader step 1 lost its "progress files exist" resume gate');
	assert.ok(
		gate.includes('origin/<base>..HEAD'),
		'the step 1 resume gate is entered only when progress files exist, not also when the block commits are on the branch',
	);
	assert.match(gate, /\bin a delivering run\b/, 'the step 1 resume gate does not limit the commit condition to a delivering run');
	assert.ok(gate.includes('carries no `--no-pr`'), 'the step 1 resume gate does not define a delivering run as a /task call with no --no-pr');
});

test('the epic routine SUBSEQUENT TURNS trigger also covers a PR activity event of the deliver-pr Watch subscription', () => {
	const { trigger } = epicSubsequentTurns();
	assert.match(trigger, /\bsubscription\b/, 'the SUBSEQUENT TURNS trigger does not cover a PR activity event from the subscription');
	assert.match(trigger, /deliver-pr(?:\/SKILL\.md)?` › Watch/, 'the SUBSEQUENT TURNS trigger does not name the deliver-pr › Watch subscription');
	assert.match(
		markdownSection(deliverPrSkill(), 'Review comments in later turns'),
		/a subscription event, or the user asking to read the comments/,
		'deliver-pr › Review comments in later turns lost its subscription-event trigger',
	);
});

function skillDescription(skill, text) {
	const frontmatter = text.match(/^---\n([\s\S]*?)\n---/);
	assert.ok(frontmatter, `the ${skill} skill has no frontmatter`);
	const description = frontmatter[1].split('\n').find((line) => line.startsWith('description: '));
	assert.ok(description, `the ${skill} skill has no description`);
	return description;
}

test('the deliver-pr frontmatter description starts with Use when', () => {
	const description = skillDescription('deliver-pr', deliverPrSkill());
	assert.match(description, /^description: "?Use when\b/, `the deliver-pr description does not start with "Use when": ${description.slice(0, 60)}`);
});

test('deliver-pr Resume judges the Preflight only while no pull request is open and never dispatches one on an open pull request', () => {
	const resume = markdownSection(deliverPrSkill(), 'Resume');
	assert.ok(
		resume.includes('the resume never dispatches a Preflight on an open pull request'),
		'Resume may dispatch a Preflight on an open pull request',
	);
	assert.ok(
		resume.includes('The analysis below applies only while no pull request is open'),
		'the Preflight-on-resume analysis is not limited to no open pull request',
	);
});

test('deliver-pr Resume judges the Preflight by the run of the reference commit, following base-sync merges to their first parent', () => {
	const resume = markdownSection(deliverPrSkill(), 'Resume');
	assert.ok(
		resume.includes(
			'It is HEAD, or, when HEAD is a base-sync merge (a merge commit whose second parent is an ancestor of `origin/<base>`) with no Preflight run of its own, its first parent',
		),
		'Resume lost the reference commit rule',
	);
	assert.ok(
		resume.includes("The reference commit's run is the most recent Preflight run whose `head_sha` is the reference commit."),
		"Resume lost the reference commit's run",
	);
});

test('deliver-pr Resume counts as Preflight rounds only the completed runs with a test outcome on the block commits', () => {
	const resume = markdownSection(deliverPrSkill(), 'Resume');
	assert.ok(
		resume.includes(
			"counts as rounds only the completed runs with a test outcome (conclusion `success` or `failure`) whose `head_sha` is one of the block's commits",
		),
		'Resume does not count rounds from completed runs with a test outcome on the block commits',
	);
});

test('deliver-pr Resume never counts a cancelled Preflight run as a round', () => {
	const resume = markdownSection(deliverPrSkill(), 'Resume');
	assert.ok(resume.includes('A cancelled run, or a completed run with no test outcome, is no round'), 'Resume counts a cancelled run as a round');
});

test('deliver-pr Resume reads the known-failure branch before the round cap', () => {
	const lines = markdownSection(deliverPrSkill(), 'Resume').split('\n');
	const knownFailure = lines.findIndex(
		(line) =>
			line.startsWith('- it has completed red and every red test is in the last nightly') && line.includes('This branch is read before the cap'),
	);
	const cap = lines.findIndex(
		(line) => line.startsWith('- it has completed red, some red test is not in the last nightly') && line.includes('at least 3'),
	);
	assert.notEqual(knownFailure, -1, 'Resume lost the known-failure branch read before the cap');
	assert.notEqual(cap, -1, 'Resume lost the red-at-the-cap branch');
	assert.ok(knownFailure < cap, 'Resume reads the cap before the known-failure branch');
});

test('deliver-pr Resume Comments takes the known failures from the runs completed before the pull request created_at', () => {
	const row = resumeRow('Comments');
	assert.ok(
		row.includes('The known failures are the union, over every completed Preflight run of the push target with a test outcome'),
		'the Comments row does not take the known failures as a union over the completed Preflight runs',
	);
	assert.ok(
		row.includes("whose run completed before the pull request's `created_at`"),
		'the Comments row does not bound the runs by the pull request created_at',
	);
	assert.ok(row.includes('a run that completes after `created_at`'), 'the Comments row lets a run completed after created_at contribute');
});

test('deliver-pr Resume Comments posts only the missing comments', () => {
	const row = resumeRow('Comments');
	assert.ok(row.includes('Only the missing comments are posted'), 'the Comments row does not post only the missing comments');
	assert.ok(
		markdownSection(deliverPrSkill(), 'Resume').includes('posts only the missing comments'),
		'Resume does not re-post only the missing comments',
	);
});

function preflightResumeBranch(start, marker = '') {
	const branch = markdownSection(deliverPrSkill(), 'Resume')
		.split('\n')
		.find((line) => line.startsWith(start) && line.includes(marker));
	assert.ok(branch, `the Preflight on resume analysis lost its branch "${start}"`);
	return branch;
}

test('deliver-pr Resume starts at the first stage whose done-test fails', () => {
	assert.ok(
		markdownSection(deliverPrSkill(), 'Resume').includes('starts at the first one whose done-test fails'),
		'Resume does not start at the first stage whose done-test fails',
	);
});

test('deliver-pr Resume never repeats a done stage', () => {
	assert.ok(markdownSection(deliverPrSkill(), 'Resume').includes('It never repeats a done stage.'), 'Resume may repeat a done stage');
});

test('deliver-pr Resume watches a queued or in-progress Preflight run instead of counting it as done', () => {
	assert.ok(
		preflightResumeBranch('- it is queued or in progress:').includes('the stage resumes in the watch of that run'),
		'Resume does not watch a queued or in-progress Preflight run',
	);
});

test('deliver-pr Resume sends a red Preflight below 3 rounds to the fix loop', () => {
	assert.match(
		preflightResumeBranch('- it has completed red, some red test is not in the last nightly', 'below 3'),
		/\bbelow 3: the stage resumes in the fix loop\b/,
		'Resume does not send a red Preflight below 3 rounds to the fix loop',
	);
});

test('deliver-pr Resume re-derives the Preflight outcome when no run exists or its run was cancelled', () => {
	assert.match(
		preflightResumeBranch('- no run exists for the reference commit'),
		/^- no run exists for the reference commit, or its run completed with no test outcome \(cancelled\): the outcome is re-derived\./,
		'Resume does not re-derive the Preflight outcome with no run or a cancelled run',
	);
});

test('deliver-pr Resume re-derives the Preflight outcome by deciding the impacted tests again', () => {
	assert.ok(
		preflightResumeBranch('- no run exists for the reference commit').includes('The `test-impact` decision is run again on the diff'),
		'the re-derive branch does not decide the impacted tests again',
	);
});

test('deliver-pr Resume re-derives the Preflight outcome by dispatching the Preflight again', () => {
	assert.ok(
		preflightResumeBranch('- no run exists for the reference commit').includes('otherwise the Preflight is dispatched again'),
		'the re-derive branch does not dispatch the Preflight again',
	);
});

test('deliver-pr Resume never reads a Preflight skip or not-executed outcome from a record', () => {
	assert.ok(
		markdownSection(deliverPrSkill(), 'Resume').includes('a skip or a not-executed dispatch is never read from a record, it is re-derived'),
		'Resume may read a Preflight skip or not-executed outcome from a record',
	);
});

function deletedReportsFallback() {
	const paragraph = deliverPrSkill()
		.split(/\n\s*\n/)
		.find((block) => /not available — progress reports deleted under `?--no-pr`?/.test(block));
	assert.ok(paragraph, 'deliver-pr names no `not available — progress reports deleted under --no-pr` fallback');
	return paragraph.replace(/\s+/g, ' ');
}

test('deliver-pr rebuilds the PR body from git log, the diff and the session state when the progress reports are gone', () => {
	const paragraph = deletedReportsFallback();
	for (const source of [/git log (?:--oneline )?origin\/<base>\.\.HEAD/, /\bdiff\b/, /\bsession state\b/]) {
		assert.match(paragraph, source, `the deleted-reports fallback does not rebuild from ${source}`);
	}
});

test('deliver-pr rebuilds the Resumen, Plan, Decisions and Doubts when the progress reports are gone', () => {
	const paragraph = deletedReportsFallback();
	for (const section of ['Resumen', 'Plan', 'Decisions', 'Doubts']) {
		assert.ok(paragraph.includes(section), `the deleted-reports fallback does not rebuild the ${section}`);
	}
});

test('deliver-pr takes the block verdict from the Review-Seal trailer of the block commits when the progress reports are gone', () => {
	const paragraph = deletedReportsFallback();
	assert.match(paragraph, /\bblock verdict\b/i, 'the deleted-reports fallback does not rebuild the block verdict');
	const sealSentence = sentencesOf(paragraph).find((sentence) => sentence.includes('Review-Seal'));
	assert.ok(sealSentence, 'the deleted-reports fallback does not take the block verdict from a Review-Seal trailer');
	assert.match(sealSentence, /\btrailer\b/, 'the deleted-reports fallback does not read the Review-Seal trailer');
	assert.match(sealSentence, /\blast sealed commit\b/, 'the deleted-reports fallback does not read the trailer on the last sealed commit');
	assert.match(sealSentence, /`?APPROVED`?/, 'the deleted-reports fallback does not make a Review-Seal trailer mean APPROVED');
});

test('deliver-pr makes a block with no Review-Seal trailer an unapproved end whose reason is not available when the progress reports are gone', () => {
	const unapproved = sentencesOf(deletedReportsFallback()).find((sentence) => /\bunapproved\b/.test(sentence));
	assert.ok(unapproved, 'the deleted-reports fallback does not make a block with no Review-Seal trailer an unapproved end');
	assert.match(unapproved, /\b(?:none|no)\b/, 'the deleted-reports fallback does not tie the unapproved end to the absence of a Review-Seal trailer');
	assert.match(
		unapproved,
		/\breason\b[^.]*not available — progress reports deleted under `?--no-pr`?/,
		'the deleted-reports fallback does not give the unapproved end the reason `not available — progress reports deleted under --no-pr`',
	);
});

test('deliver-pr takes the step 10 Follow-ups from the session state or posts them as not available when the progress reports are gone', () => {
	const followUps = sentencesOf(deletedReportsFallback()).find((sentence) => /\bFollow-ups\b/.test(sentence));
	assert.ok(followUps, 'the deleted-reports fallback does not rebuild the step 10 Follow-ups');
	assert.match(followUps, /\bsession state\b/, 'the deleted-reports fallback does not take the Follow-ups from the session state');
	assert.match(
		followUps,
		/\bnot available —/,
		'the deleted-reports fallback does not post the Follow-ups as not available when the session state lacks them',
	);
});

test('deliver-pr never invents a section it cannot rebuild from the deleted progress reports', () => {
	assert.match(deletedReportsFallback(), /\bnever invent/, 'the deleted-reports fallback may invent a section it cannot rebuild');
});

test('deliver-pr dispatches the Preflight even after a local CI tier', () => {
	assert.ok(
		markdownSection(deliverPrSkill(), 'Preflight').includes('The Preflight is dispatched even when the caller already ran the CI tier locally'),
		'deliver-pr › Preflight may skip the dispatch after a local CI tier',
	);
});

test('deliver-pr Commits run at the same time in both contexts and apply step 11 a–d, the learnings commit included, with no order awaited', () => {
	const commits = markdownSection(deliverPrSkill(), 'Commits');
	assert.ok(commits.includes('Timing, the same in both contexts'), 'deliver-pr › Commits does not give one timing for both contexts');
	assert.ok(commits.includes('Then apply step 11 a–d without waiting for an order'), 'deliver-pr › Commits waits for an order');
	assert.ok(
		markdownSection(deliverPrSkill(), 'Resume').includes('plus the step 11d learnings commit when learnings were queued'),
		'the Resume Commits row does not count the step 11d learnings commit',
	);
	assert.ok(
		leaderNumberedStep(11).includes('create exactly ONE extra commit `docs(<scope>): queue learnings (FLUX-XXXX)`'),
		'leader step 11d lost its learnings commit',
	);
});

test('deliver-pr skips the archive for change none', () => {
	assert.ok(
		markdownSection(deliverPrSkill(), 'Archive and Linear').includes('Unless the change is `none`'),
		'Archive and Linear does not skip the archive for change none',
	);
	assert.ok(
		resumeRow('Archive and Linear').includes('(skipped for change `none`)'),
		'the Resume Archive and Linear row does not skip the archive for change none',
	);
});

test('deliver-pr CI loop comments a known develop failure and spends no round on it', () => {
	const ciLoop = markdownSection(deliverPrSkill(), 'CI loop');
	assert.ok(
		ciLoop.includes('Listed → do not fix it, do not touch the test, and do not count a round for it.'),
		'the CI loop spends a round on a known develop failure',
	);
	assert.ok(
		ciLoop.includes('`Bloqueado por fallo conocido de develop: <test> (PR de reparación #<n>)`'),
		'the CI loop lost its known develop failure comment',
	);
});

test('deliver-pr puts Run ended unapproved first in the PR body on an unapproved end', () => {
	const pullRequest = markdownSection(deliverPrSkill(), 'Pull request');
	assert.ok(pullRequest.includes('On an unapproved end, say it FIRST in the PR description'), 'the PR body does not state an unapproved end first');
	assert.ok(pullRequest.includes('`Run ended unapproved — <reason>`'), 'the PR body lost its Run ended unapproved line');
});

test('the deliver-pr skill keeps the D1 sections, in order, as its only second-level headings', () => {
	const headings = [...deliverPrSkill().matchAll(/^## (.+)$/gm)].map((match) => match[1].trim());
	assert.deepEqual(headings, [
		'Inputs',
		'Resume',
		'Commits',
		'Archive and Linear',
		'Base sync',
		'Push',
		'Preflight',
		'Pull request',
		'CI loop',
		'UI evidence',
		'Comments',
		'Progress cleanup',
		'Watch',
		'Review comments in later turns',
		'Remote-session limits',
	]);
});

test('the deliver-pr skill states the Delivery procedure signature once, in its CI loop section', () => {
	const rule = ownedRules.find((candidate) => candidate.name === 'Delivery procedure');
	const skill = deliverPrSkill();
	const everywhere = new RegExp(rule.signature.source, 'g');
	assert.equal(skill.match(everywhere)?.length ?? 0, 1, 'the Delivery procedure signature is not stated exactly once in the deliver-pr skill');
	assert.match(markdownSection(skill, 'CI loop'), rule.signature);
});

test('the deliver-pr skill deletes the progress reports only in Progress cleanup, after the Comments stage', () => {
	const skill = deliverPrSkill();
	const cleanup = markdownSection(skill, 'Progress cleanup');
	assert.match(cleanup, /Only after the Comments stage, never right after the commits/);
	assert.match(cleanup, /delete `openspec\/progress\/\*\.md`/);
	const deletions = skill.split('\n').filter((line) => /\bdelete\b[^\n]*openspec\/progress\//i.test(line));
	assert.deepEqual(
		deletions.filter((line) => !cleanup.includes(line)),
		[],
		'a section other than Progress cleanup deletes the progress reports',
	);
});

test('the deliver-pr skill stops before the push with a Doubt on a develop, main or unsupplied push target', () => {
	const skill = deliverPrSkill();
	const inputs = markdownSection(skill, 'Inputs');
	const protectedBranches = inputs.split('\n').find((line) => line.startsWith('Protected branches:'));
	assert.ok(protectedBranches, 'the Inputs section lost its Protected branches rule');
	for (const branch of ['`develop`', '`main`', '`supplied by the caller`']) {
		assert.ok(protectedBranches.includes(branch), `the Protected branches rule does not name ${branch}`);
	}
	assert.match(protectedBranches, /git rev-parse --abbrev-ref HEAD/);
	assert.match(protectedBranches, /stops before the Push stage: it pushes nothing, opens no pull request and records a Doubt/);
	const push = markdownSection(skill, 'Push');
	assert.match(push, /never push to `main` or `develop`/);
	assert.match(push, /`develop`, `main` or still `supplied by the caller` stops the delivery here \(Inputs › Protected branches\)/);
});

test('the deliver-pr skill pushes the task branch locally and in a remote session not started on claude/*, the harness-wired branch only on claude/<slug>', () => {
	const skill = deliverPrSkill();
	const pushTarget = markdownSection(skill, 'Inputs')
		.split('\n')
		.find((line) => line.startsWith('- **Push target**:'));
	assert.ok(pushTarget, 'the Inputs section lost its Push target input');
	assert.ok(
		pushTarget.includes(
			'It is the task branch locally and in a Claude Code remote session (`CLAUDE_CODE_REMOTE=true`) that did not start on a `claude/*` branch, such as one started on `develop`',
		),
		'the push target is not the task branch for a local run or a remote session started off claude/*',
	);
	assert.ok(
		pushTarget.includes(
			'in a remote session that started on the harness-wired `claude/<slug>` branch it is that branch, which the caller cannot repoint',
		),
		'the push target does not keep the harness-wired branch of a session started on claude/<slug>',
	);
	const pushLine = markdownSection(skill, 'Push')
		.split('\n')
		.find((line) => line.startsWith('- Push HEAD to the push target of Inputs'));
	assert.ok(pushLine, 'the Push stage lost its push command line');
	assert.ok(
		pushLine.includes(
			'when it is the task branch (locally, or in a Claude Code remote session that did not start on a `claude/*` branch) `git push -u origin <task branch>`',
		),
		'the Push stage does not push the task branch for a local run or a remote session started off claude/*',
	);
	assert.ok(
		pushLine.includes('when it is the harness-wired branch of a remote session started on `claude/<slug>`, `git push origin HEAD:<claude/slug>`'),
		'the Push stage does not push the harness-wired branch only for a session started on claude/<slug>',
	);
});

test('the deliver-pr skill watches the PR through subscribe_pr_activity or states that no subscription exists', () => {
	const watch = markdownSection(deliverPrSkill(), 'Watch');
	assert.match(watch, /`subscribe_pr_activity`/);
	assert.match(watch, /A session without a subscription[^\n]*states in the caller's notification[^\n]*that no PR subscription exists/);
});

test('the deliver-pr skill creates and updates the PR with an inline body, never from a body file', () => {
	const skill = deliverPrSkill();
	const pullRequest = markdownSection(skill, 'Pull request');
	assert.match(pullRequest, /`create_pull_request`, `update_pull_request`/);
	assert.match(pullRequest, /-f body='<body>'/);
	assert.match(pullRequest, /never from a body file/);
	assert.doesNotMatch(skill, /body=@|--body-file|-F body/);
});

test('the deliver-pr skill has no skill eval and no Environment Config row of the leader names it', () => {
	assert.equal(existsSync(join(repoRoot, 'harness/skill-evals/deliver-pr.yaml')), false, 'harness/skill-evals/deliver-pr.yaml exists');
	const leader = readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8');
	const configStart = leader.indexOf('\n## Environment Config\n');
	assert.notEqual(configStart, -1, 'the leader protocol lost its Environment Config section');
	const configEnd = leader.indexOf('\n## ', configStart + 1);
	const rows = leader
		.slice(configStart, configEnd === -1 ? undefined : configEnd)
		.split('\n')
		.filter((line) => line.startsWith('|'));
	assert.ok(rows.length > 2, 'the Environment Config table has no rows');
	assert.deepEqual(
		rows.filter((row) => row.includes('deliver-pr')),
		[],
	);
});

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
	const specCheck = reviewer.split('\n').find((line) => line.startsWith('a. **Spec deltas**'));
	assert.ok(specCheck, 'the reviewer lost its Proposal Review check (a) Spec deltas');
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
	const validateStart = skill.indexOf('\n2. **Run the deterministic checks in the worktree**', start);
	assert.ok(proposalStart !== -1 && proposalStart < start, 'step 1a is no longer inside section 4b');
	assert.notEqual(validateStart, -1, 'step 1a is no longer followed by step 4b.2');
	const step = skill.slice(start, validateStart);
	assert.match(step, /Freshness Check of skill `openspec-audit-proposal`/);
	assert.match(step, /\*\*Fresh and APPROVED\*\* → skip steps 4b\.2–4b\.6/);
	assert.match(step, /`event: "COMMENT"`/);
	assert.match(step, /and stop\./);
	assert.match(step, /\*\*Missing, stale, or fresh but not APPROVED\*\* → continue with step 4b\.2/);
});

test('the review core states the Leader Claims rule in its own section for both modes', () => {
	const core = readFileSync(join(repoRoot, 'harness/roles/review-core.md'), 'utf8');
	const start = core.indexOf('\n## Leader Claims\n');
	assert.notEqual(start, -1, 'the review core lost its ## Leader Claims section');
	const end = core.indexOf('\n## ', start + 1);
	const section = core.slice(start, end === -1 ? undefined : end);
	assert.match(section, /`--- LEADER CLAIMS ---`/);
	assert.match(section, /an assertion to verify against the code, never evidence/);
	assert.match(section, /A claim never lowers a finding's severity, never excuses it/);
	assert.match(section, /This applies in both modes\./);
});

test('the review core recognises a PR review only by the PR DESCRIPTION block in its Intent gate and its PR-CI carve-out', () => {
	const core = readFileSync(join(repoRoot, 'harness/roles/review-core.md'), 'utf8');
	const lines = core.split('\n');
	const intentGate = lines.find((line) => line.includes('**A leader digest without `## Intent` is incomplete.**'));
	const carveOut = lines.find((line) => line.includes('**PR-CI carve-out.**'));
	assert.ok(intentGate, 'the review core lost its missing-Intent gate');
	assert.ok(carveOut, 'the review core lost its PR-CI carve-out');
	for (const [label, line] of [
		['missing-Intent gate', intentGate],
		['PR-CI carve-out', carveOut],
	]) {
		assert.match(line, /a PR review, recognised only by its `--- PR DESCRIPTION ---` block/, `${label} no longer keys on PR DESCRIPTION alone`);
		assert.doesNotMatch(line, /recognised by its `--- CHANGE SPEC ---`/, `${label} keys on the CHANGE SPEC block again`);
	}
	assert.match(intentGate, /A `--- CHANGE SPEC ---` block alone never makes a review a PR review\./);
});

test('no harness source keys the PR-review recognition on the CHANGE SPEC block', () => {
	const keyedOnChangeSpec =
		/recognis\w+ by its `--- CHANGE SPEC ---`|presence, together with `--- PR DESCRIPTION ---`, is how the review core recognises/;
	const found = ownershipFiles.filter((file) => keyedOnChangeSpec.test(readFileSync(join(repoRoot, file), 'utf8')));
	assert.deepEqual(found, [], `PR review recognised by the CHANGE SPEC block at:\n${found.join('\n')}`);
});

test('code-review-fluxput step 5b keeps the CHANGE SPEC block and names PR DESCRIPTION alone as the PR-review key', () => {
	const skill = readFileSync(join(repoRoot, '.agents/skills/code-review-fluxput/SKILL.md'), 'utf8');
	const line = skill.split('\n').find((candidate) => candidate.startsWith('If none resolves, skip the reading'));
	assert.ok(line, 'code-review-fluxput lost its step 5b "If none resolves" paragraph');
	assert.match(line, /The block is never omitted/);
	assert.match(line, /recognises a PR review \(its Intent allowance and its PR-CI carve-out\) by `--- PR DESCRIPTION ---` alone/);
});

test('the tests lens recognises a PR review by the PR DESCRIPTION block and checks the CHANGE SPEC criteria in-flow', () => {
	const lens = readFileSync(join(repoRoot, 'harness/roles/reviewer-tests.md'), 'utf8');
	const step = lens.split('\n').find((line) => line.startsWith('3. **Map criteria to tests.**'));
	assert.ok(step, 'the tests lens lost its step 3');
	assert.match(step, /When your prompt carries a `--- PR DESCRIPTION ---` block \(a PR review\), no test-writer report exists/);
	assert.doesNotMatch(step, /When no test-writer report exists \(a PR review\)/);
	assert.match(step, /when your prompt carries a `--- CHANGE SPEC ---` block, against the acceptance criteria of the artifacts it names/);
});

function sourceLine(path, start, missing) {
	const line = readFileSync(join(repoRoot, path), 'utf8')
		.split('\n')
		.find((candidate) => candidate.startsWith(start));
	assert.ok(line, missing);
	return line;
}

const correctnessConformanceStep = [
	'harness/roles/reviewer-correctness.md',
	'5. **Requirements conformance**',
	'the correctness lens lost its step 5',
];

const instructionsCommitRule = ['harness/instructions.md', '- NUNCA commits', 'harness/instructions.md lost its NUNCA commits rule'];

test('the correctness lens applies the conformance rule to every CHANGE SPEC block without a prompt instruction', () => {
	const step = sourceLine(...correctnessConformanceStep);
	assert.match(step, /whenever your prompt carries a `--- CHANGE SPEC ---` block, in a block review and in a PR review alike/);
	assert.match(step, /When the block lists the artifacts by path, read those files from the working tree/);
	assert.match(step, /When its body says that no change was located or that there is no OpenSpec change, run no conformance pass and say so/);
	assert.doesNotMatch(step, /conformance instruction the prompt gives/);
});

test('the leader passes the change spec to the correctness and tests lenses, the claims to every lens and the change spec to a Correctness verifier', () => {
	const leader = readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8');
	const panelStart = leader.indexOf('### Review Panel Templates');
	assert.notEqual(panelStart, -1, 'the leader lost its Review Panel Templates');
	const panel = leader.slice(panelStart, leader.indexOf('\n### ', panelStart + 1));
	const deltaStart = panel.indexOf('**Common contents — delta variant');
	assert.notEqual(deltaStart, -1, 'the Review Panel Templates lost their delta variant');
	const full = panel.slice(0, deltaStart);
	const delta = panel.slice(deltaStart);
	assert.match(full, /^- \*\*Change spec\*\* \(correctness and tests lenses only\) — the artifacts by path, never their content/m);
	assert.match(full, /--- CHANGE SPEC \(openspec\/changes\/<change-name>\) ---/);
	assert.match(full, /^- \*\*Leader claims\*\* \(every lens\)/m);
	assert.match(full, /--- LEADER CLAIMS ---/);
	assert.match(full, /A section written after approval[^\n]*is tool output, not a claim, and never enters the block\./);
	assert.match(delta, /^- \*\*Change spec\*\* and \*\*Leader claims\*\* — as in the full variant/m);
	const verifierStart = leader.indexOf('### Verifier Template');
	assert.notEqual(verifierStart, -1, 'the leader lost its Verifier Template');
	const verifier = leader.slice(verifierStart, leader.indexOf('\n### ', verifierStart + 1));
	assert.match(verifier, /^- \*\*Change spec\*\* \(only when the finding's category is `Correctness`\)/m);
	const verifierRole = readFileSync(join(repoRoot, 'harness/roles/finding-verifier.md'), 'utf8');
	assert.match(verifierRole, /^- optionally, for a finding in category `Correctness`, a `--- CHANGE SPEC ---` block/m);
	assert.match(verifierRole, /read that artifact as the `--- CHANGE SPEC ---` block gives it and judge the claim against its text too/);
});

function leaderIndentedLine(start) {
	return readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8')
		.split('\n')
		.find((line) => line.trimStart().startsWith(start));
}

const leaderHardSignalFourStart = '- its fix would contradict an explicit spec scenario under `openspec/specs/`';

const leaderReviewSealStart = '**Review seal.**';

test('step-9 hard signal 4 makes a Doubt only of a fix that would contradict a main spec and treats code contradicting the specification as fixable', () => {
	const signal = leaderIndentedLine(leaderHardSignalFourStart);
	assert.ok(signal, 'the leader lost hard signal 4 keyed on a fix that would contradict a main-spec scenario');
	assert.match(
		signal,
		/its fix would contradict an explicit spec scenario under `openspec\/specs\/` — then it is a \*\*Doubt\*\* \(step 10\), not a Follow-up\./,
	);
	assert.match(
		signal,
		/A finding that the block's code contradicts a spec scenario, a spec delta or a design decision is fixable: the fix changes the code so it matches the specification\./,
	);
	const leader = readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8');
	assert.doesNotMatch(leader, /^\s*- it contradicts an explicit spec scenario under `openspec\/specs\/`/m);
});

test('step-9 hard signal 4 keeps the stale-main-spec exception verbatim', () => {
	const exception =
		"One exception, for a standalone entry (step 7.4): a finding that the entry's diff changed a behaviour a main-spec requirement or scenario states, where the issue's description or subtasks ask for that change (a missing or wrong spec update: the main spec is stale), is **fixable**, and its fix is a spec-update fix batch under step 7.4's write rules — an implementer code batch through the Fix Template that edits the main spec in place in the main-spec format. The exception never covers a changed spec-described behaviour the issue does not ask for: that is a regression, a correctness finding fixable by the default rule and fixed in code so the behaviour matches the main spec again, never by rewriting the spec; its fix restores the behaviour the spec states, so this signal does not apply to it. Every other case keeps the Doubt outcome: a block from an OpenSpec change, and any finding on a standalone entry other than a stale main spec.";
	const signal = leaderIndentedLine(leaderHardSignalFourStart);
	assert.ok(signal, 'the leader lost hard signal 4');
	assert.ok(signal.endsWith(exception), 'hard signal 4 no longer ends with the stale-main-spec exception, verbatim');
});

test('the leader routes step 7.5 through the step-7.8 blast radius to the panel and reuses it in every later round', () => {
	const leader = readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8');
	const lines = leader.split('\n');
	assert.ok(
		lines.includes('   **On PASS**: continue to step 7.8 with the captured test results block.'),
		'step 7.5 no longer continues to step 7.8 on PASS',
	);
	const blast = lines.find((line) => line.startsWith('7.8. **Blast radius before the panel (once per block)**'));
	assert.ok(blast, 'the leader lost step 7.8');
	assert.match(blast, /After step 7\.5 reports PASS and before round 1 of the panel/);
	const blastStart = leader.indexOf(blast);
	const step8Start = leader.indexOf('\n8. **MANDATORY — Launch the review panel');
	assert.ok(blastStart !== -1 && step8Start > blastStart, 'step 7.8 no longer sits between step 7.5 and step 8');
	const step = leader.slice(blastStart, step8Start);
	assert.match(step, /`graphify explain <node>` on each changed symbol/);
	assert.match(step, /never `graphify query`/);
	assert.match(step, /Blast radius \(step 7\.8\): the graph describes the code before this uncommitted block/);
	assert.match(step, /`N\/A — the block changes no code`/);
	assert.match(step, /every delta round \(step 9d\), the polish round and the leftover round reuse the same answers and never re-run it/);
	assert.match(
		leader,
		/^8\. \*\*MANDATORY — Launch the review panel \(once per block\)\*\*: After step 7\.5 reports PASS and step 7\.8 has attached the blast radius/m,
	);
	assert.match(leader, /with step 7\.8's blast radius reused unchanged, launch the \*\*delta panel\*\*/);
	assert.match(leader, /rerun the round as panel round 1: step 7\.5, step 7\.8, then step 8\./);
	assert.match(leader, /re-run step 7\.5 for the `--- TEST RESULTS ---` block and step 7\.8 for the blast radius/);
});

test('leader step 7.8 says the graph was unavailable in the digest and answers by exploration labelled as such when graphify cannot be installed', () => {
	const leader = readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8');
	const setUp = leader.split('\n').find((line) => line.trimStart().startsWith('- **Graph set-up.**'));
	assert.ok(setUp, 'step 7.8 lost its "Graph set-up" bullet');
	assert.match(setUp, /Set up the graph as step 3\.6's availability check sets it up: `pnpm graph:unpack`, then the pinned `graphify` install/);
	assert.match(setUp, /When the install fails, say so once in the digest/);
	assert.match(setUp, /answer the same questions by `\{\{explore\}\}` with its breadth stated, labelled as exploration results/);
	const blastStart = leader.indexOf('7.8. **Blast radius before the panel');
	const step8Start = leader.indexOf('\n8. **MANDATORY — Launch the review panel');
	const setUpStart = leader.indexOf(setUp);
	assert.ok(blastStart < setUpStart && setUpStart < step8Start, 'the "Graph set-up" bullet no longer belongs to step 7.8');
});

test('the Review Panel Templates give a standalone entry the issue text and its main-spec paths and nightly-repair one line as the CHANGE SPEC body', () => {
	const leader = readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8');
	const panelStart = leader.indexOf('### Review Panel Templates');
	assert.notEqual(panelStart, -1, 'the leader lost its Review Panel Templates');
	const panel = leader.slice(panelStart, leader.indexOf('\n### ', panelStart + 1));
	const body = panel.split('\n').find((line) => line.trimStart().startsWith('The path list is the one the Implementer Template names.'));
	assert.ok(body, 'the Review Panel Templates lost the CHANGE SPEC body rule');
	assert.match(
		body,
		/For a standalone entry \(a Linear issue with no OpenSpec change\), the block carries instead the issue text \(description and subtasks\) and the paths of the main specs step 7\.4 found for it, or its Decision that none changed\./,
	);
	assert.ok(
		body.includes(
			'For a run with no Linear issue and no OpenSpec change (`nightly-repair`), its body is the one line `No OpenSpec change: nightly repair of the failures in scope.`',
		),
		'the nightly-repair CHANGE SPEC one line changed',
	);
	const step = sourceLine(...correctnessConformanceStep);
	assert.match(
		step,
		/When it carries an issue's text instead, the issue's description and subtasks are the in-scope tasks and the scenarios of the main specs it names are the acceptance criteria\./,
	);
});

test('code-review-fluxput step 5 keeps its own PR-side blast radius', () => {
	const skill = readFileSync(join(repoRoot, '.agents/skills/code-review-fluxput/SKILL.md'), 'utf8');
	const start = skill.indexOf('\n### 5. Build the context digest');
	assert.notEqual(start, -1, 'code-review-fluxput lost its step 5');
	const step = skill.slice(start, skill.indexOf('\n### 5b.', start));
	assert.match(step, /do not hand the lenses a pointer to the graph and let them re-derive the blast radius/);
	assert.match(step, /`N\/A — this PR changes no code`/);
	assert.doesNotMatch(step, /step 7\.8/);
});

const sealExclusionRule = {
	name: 'Seal excluded-path list',
	signature: /^(?=[\s\S]*graphify-out\/)(?=[\s\S]*visual\/__snapshots__)/,
	owners: ['scripts/harness/review-seal.mjs'],
};

test('the seal excluded-path list is stated only in the seal script and every source names the excluded subcommand instead', () => {
	const [owner] = sealExclusionRule.owners;
	assert.match(readFileSync(join(repoRoot, owner), 'utf8'), sealExclusionRule.signature, `${owner} no longer states the excluded paths`);
	const restatements = findRestatements(repoRoot, sealExclusionRule, ownershipFiles);
	assert.deepEqual(restatements, [], `the seal excluded-path list restated outside ${owner} at:\n${restatements.join('\n')}`);
	const leader = readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8');
	assert.ok(leader.includes('`node scripts/harness/review-seal.mjs excluded`'), 'the leader no longer names the excluded subcommand');
});

test('the seal excluded-path list pasted into a routine or a skill is reported', () => {
	const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
	try {
		const [owner] = sealExclusionRule.owners;
		const routine = '.claude/routines/epic-task-implementer.md';
		const skill = '.agents/skills/plain/SKILL.md';
		const files = plantOwnedRuleTree(
			root,
			owner,
			"const EXCLUDED = ['graphify-out/**', 'apps/backend/tests/integration/worksheet-report/visual/__snapshots__/**'];\n",
			[routine],
		);
		appendFileSync(join(root, routine), 'Commits touch `graphify-out/**` only.\n');
		assert.deepEqual(findRestatements(root, sealExclusionRule, files), []);

		appendFileSync(join(root, routine), 'Excluded: `apps/backend/tests/integration/worksheet-report/visual/__snapshots__/**`.\n');
		assert.deepEqual(findRestatements(root, sealExclusionRule, files), [routine]);

		appendFileSync(join(root, skill), 'The seal skips `graphify-out/` and `worksheet-report/visual/__snapshots__/`.\n');
		assert.deepEqual(findRestatements(root, sealExclusionRule, files), [skill, routine]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('leader step 11a seals the last non-excluded commit from the final index after the pre-commit mutations in hook order', () => {
	const paragraph = leaderIndentedLine(leaderReviewSealStart);
	assert.ok(paragraph, 'the leader lost its step 11a "Review seal" paragraph');
	assert.match(
		paragraph,
		/The last commit of the plan that stages a path the seal does not exclude carries the trailer `Review-Seal: <fingerprint>`/,
	);
	assert.match(paragraph, /`node scripts\/harness\/review-seal\.mjs excluded`/);
	assert.match(paragraph, /`node scripts\/harness\/review-seal\.mjs fingerprint --base origin\/<base> --staged`/);
	assert.match(paragraph, /\*\*final\*\* index/);
	const steps = [
		'`pnpm harness:build`',
		'the `git add` line of `.husky/pre-commit`',
		'`pnpm exec biome check --write --staged',
		'`git update-index --again`',
		'Then run `fingerprint --staged`, then `git commit` with the trailer',
	];
	const positions = steps.map((step) => paragraph.indexOf(step));
	for (const [index, step] of steps.entries()) assert.notEqual(positions[index], -1, `step 11a lost "${step}"`);
	assert.deepEqual(
		[...positions].sort((a, b) => a - b),
		positions,
		'step 11a no longer runs the pre-commit mutations before the fingerprint in hook order',
	);
	assert.ok(!paragraph.includes('.claude/rules .claude/settings.json'), "step 11a copies the hook's git add line instead of naming it");
});

test('the pre-commit hook runs the mutations step 11a replays in the order step 11a states', () => {
	const hook = readFileSync(join(repoRoot, '.husky/pre-commit'), 'utf8');
	const commands = ['pnpm harness:build', 'git add ', 'pnpm exec biome check --write --staged', 'git update-index --again'];
	const positions = commands.map((command) => hook.indexOf(command));
	for (const [index, command] of commands.entries()) assert.notEqual(positions[index], -1, `.husky/pre-commit lost "${command}"`);
	assert.deepEqual(
		[...positions].sort((a, b) => a - b),
		positions,
	);
});

test('leader step 11a re-seals once without pushing on a second failure and leaves learnings and archive commits unsealed', () => {
	const paragraph = leaderIndentedLine(leaderReviewSealStart);
	assert.ok(paragraph, 'the leader lost its step 11a "Review seal" paragraph');
	assert.match(paragraph, /After every sealed commit run `node scripts\/harness\/review-seal\.mjs verify --base origin\/<base> --head HEAD`/);
	assert.match(paragraph, /re-seal the still-unpushed commit once: a message-only `git commit --amend`/);
	assert.match(paragraph, /`fingerprint --base origin\/<base> --head HEAD`/);
	assert.match(paragraph, /On a second failure do not push/);
	assert.match(paragraph, /\*\*Doubt\*\*/);
	assert.match(paragraph, /A pushed commit is never amended\./);
	assert.match(paragraph, /The learnings commit \(11d\) and the archive commit[^.]*carry no trailer\./);
});

function leaderStepTwelve() {
	const leader = readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8');
	const start = leader.search(/^12\. \*\*Post-approval round/m);
	assert.notEqual(start, -1, 'the leader lost step 12 "Post-approval round"');
	const end = leader.slice(start).search(/\n(?:13\. |## )/);
	return end === -1 ? leader.slice(start) : leader.slice(start, start + end);
}

test('leader step 12 checks the excluded-only case with verify --staged before any verification or panel', () => {
	const step = leaderStepTwelve();
	const check = step.indexOf('`node scripts/harness/review-seal.mjs verify --base origin/<base> --staged`');
	const verifyLocally = step.indexOf('**Verify locally.**');
	const panel = step.indexOf('**Panel, as a first round.**');
	assert.notEqual(check, -1, 'step 12 lost its excluded-only verify --staged check');
	assert.notEqual(verifyLocally, -1, 'step 12 lost its local verification');
	assert.notEqual(panel, -1, 'step 12 lost its panel');
	assert.ok(check < verifyLocally && verifyLocally < panel, 'step 12 no longer runs verify --staged first');
	assert.match(step, /with no review round and no new trailer/);
});

test('leader step 12 picks lenses by the delta panel selection without the owner lenses and runs the full variant without --previous', () => {
	const step = leaderStepTwelve();
	assert.match(step, /the delta panel's lens selection \(step 9d, `review-panel` › "Delta panel"\)/);
	assert.match(step, /minus the owner lenses/);
	assert.match(step, /\*\*full variant\*\*/);
	assert.match(step, /`\{change\}_pa\{N\}` as its change name/);
	assert.match(step, /`merge --change \{change\}_pa\{N\}` with no `--previous`/);
	assert.match(step, /`finalize --change \{change\}_pa\{N\}`/);
	assert.doesNotMatch(
		step,
		/\b(correctness|conventions|security|accessibility|tests) lens/i,
		'step 12 enumerates lenses instead of naming the selection',
	);
	assert.doesNotMatch(step, /reviewer-(correctness|conventions|security|tests)/, 'step 12 enumerates lens roles');
});

test('leader step 12 is not a re-review round, never counts toward 9f and has its own cap', () => {
	const step = leaderStepTwelve();
	assert.match(step, /A post-approval round is \*\*not\*\* a re-review round of the block/);
	assert.match(step, /never takes `--previous` from the block and never counts toward 9f/);
	assert.match(step, /\*\*Its own cap\.\*\*/);
	assert.match(step, /one bounded leftover round/);
	assert.match(step, /`Not fixed \(round cap\): file:line — one line`/);
	assert.match(step, /A round that ends without `APPROVED` gets no new seal\./);
	assert.match(step, /\*\*On `APPROVED`\.\*\*[^\n]*commit with a new seal per step 11a/);
	const leader = readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8');
	const cap = leader.split('\n').find((line) => line.trimStart().startsWith('f. **Round cap**'));
	assert.ok(cap, 'the leader lost step 9f');
	assert.match(cap, /A post-approval round \(step 12\) never counts toward this cap: it has its own\./);
});

test('leader step 12 concludes a clean base merge with a seal and no panel and a conflicted one only after 12e', () => {
	const step = leaderStepTwelve();
	const start = step.indexOf('**Base merge.**');
	assert.notEqual(start, -1, 'step 12 lost its "Base merge" paragraph');
	const merge = step.slice(start);
	assert.match(merge, /`git merge --no-commit --no-edit origin\/<base>`/);
	assert.match(merge, /`node scripts\/harness\/review-seal\.mjs fingerprint --base origin\/<base> --staged`/);
	assert.match(merge, /`git commit --no-edit` carrying the `Review-Seal` trailer/);
	assert.match(merge, /— no panel/);
	assert.match(merge, /A conflicted merge is resolved, goes through 12a–12e over the conflicted paths/);
});

function leaderNumberedStep(number) {
	const leader = readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8');
	const start = leader.search(new RegExp(`^${number}\\. \\*\\*`, 'm'));
	assert.notEqual(start, -1, `the leader protocol has no step ${number}`);
	const rest = leader.slice(start + 1);
	const next = rest.search(/\n(?:\d+(?:\.\d+)?\. \*\*|## )/);
	return next === -1 ? leader.slice(start) : leader.slice(start, start + 1 + next);
}

test('leader step 13 Delivery follows the deliver-pr skill with context interactive', () => {
	const leader = readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8');
	assert.match(leader, /^13\. \*\*Delivery/m, 'the leader protocol has no step 13 "Delivery"');
	const step = leaderNumberedStep(13);
	assert.ok(step.includes('deliver-pr/SKILL.md'), 'leader step 13 does not name deliver-pr/SKILL.md');
	assert.match(step, /`interactive`/);
});

test('leader steps 10 and 11 hold the wait for the commit order only under --no-pr', () => {
	for (const number of [10, 11]) {
		assert.ok(leaderNumberedStep(number).includes('--no-pr'), `leader step ${number} does not mention --no-pr`);
	}
	assert.ok(
		leaderNumberedStep(10).includes(
			'Without `--no-pr`, state that the delivery follows and continue to step 11 in the same turn, without waiting for a reply.',
		),
		'leader step 10 does not continue to step 11 in the same turn in a delivering run',
	);
	assert.ok(
		leaderNumberedStep(11).includes('Without `--no-pr`, it runs right after step 10, in the same turn and with no order awaited'),
		'leader step 11 does not run right after step 10 with no order awaited in a delivering run',
	);
});

test('the three Role Boundaries commit-order lines of the leader are conditioned on --no-pr', () => {
	const leader = readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8');
	const boundaries = markdownSection(leader, 'Role Boundaries').split('\n');
	for (const [anchor, delivering] of [
		['Create commits ONLY in step 11, after the user explicitly asks', 'otherwise right after step 10 with no order awaited (step 13)'],
		[
			'❌ Commit or stage anything before the user explicitly asks for commits',
			'without `--no-pr` the call itself is that order, and the commits run in step 11, right after step 10, never earlier',
		],
		["only the user's explicit commit order after the final result (steps 10–11) is awaited", 'or through the delivery after it (step 13)'],
	]) {
		const line = boundaries.find((candidate) => candidate.includes(anchor));
		assert.ok(line, `Role Boundaries lost the line "${anchor}"`);
		assert.ok(line.includes('--no-pr'), `the Role Boundaries line "${anchor}" does not mention --no-pr`);
		assert.ok(line.includes(delivering), `the Role Boundaries line "${anchor}" does not state the delivering branch "${delivering}"`);
	}
});

test('the leader step 1 mapping sends a delivering run with the block commits on the branch to step 13', () => {
	const mapping = leaderNumberedStep(1).split('\n');
	const postApproval = mapping.findIndex((line) => line.trimStart().startsWith('- **A post-approval round (step 12)**'));
	assert.notEqual(postApproval, -1, 'the step 1 mapping lost its step 12 post-approval line');
	const delivery = mapping.findIndex(
		(line) =>
			line.trimStart().startsWith('- ') && /\bstep 13\b/.test(line) && /\bcommits\b/.test(line) && /\bbranch\b/.test(line) && /deliver/i.test(line),
	);
	assert.notEqual(delivery, -1, 'the step 1 mapping has no delivery line resuming step 13 from the block commits on the branch');
	assert.ok(delivery > postApproval, 'the step 1 delivery line does not follow the step 12 post-approval line');
});

test('the task skill parses --no-pr and its bootstrap summary has a Delivery line', () => {
	const task = readFileSync(join(repoRoot, '.agents/skills/task/SKILL.md'), 'utf8');
	assert.ok(markdownSection(task, 'Input').includes('--no-pr'), 'the task skill Input does not accept --no-pr');
	const summaryStart = task.indexOf('\n### Step 5');
	assert.notEqual(summaryStart, -1, 'the task skill lost its Step 5 bootstrap summary');
	const template = task.slice(summaryStart).match(/```markdown\n([\s\S]*?)\n```/);
	assert.ok(template, 'the task skill Step 5 has no summary template');
	const delivery = template[1].split('\n').find((line) => line.startsWith('**Delivery**:'));
	assert.ok(delivery, 'the bootstrap summary template has no **Delivery**: line');
	assert.ok(delivery.includes('--no-pr'), 'the **Delivery**: line does not name --no-pr');
	assert.ok(delivery.includes('automatic'), 'the **Delivery**: line does not name the automatic delivery');
	const recorded = task
		.slice(task.indexOf('\n### Step 3.5: Record the Delivery Inputs\n'), task.indexOf('\n### Step 4: Create Git Branch\n'))
		.split('\n')
		.find((line) => line.startsWith('1. **Delivery**:'));
	assert.ok(recorded, 'the task skill does not record the Delivery input');
	assert.ok(recorded.includes('`automatic`'), 'the recorded Delivery input does not default to `automatic`');
});

test('the task skill Epic paragraph states the delivery instead of committing nothing during the flow', () => {
	const task = readFileSync(join(repoRoot, '.agents/skills/task/SKILL.md'), 'utf8');
	const epic = task.split('\n').find((line) => line.startsWith('If Type is **Epic**, append: "Epic mode'));
	assert.ok(epic, 'the task skill lost its Epic mode paragraph');
	assert.ok(!epic.includes('Nothing is committed during the flow'), 'the Epic paragraph still says "Nothing is committed during the flow"');
	assert.ok(epic.includes('--no-pr'), 'the Epic paragraph does not state the --no-pr behaviour');
});

test('the instructions keep a NUNCA commits rule that names /task and --no-pr', () => {
	const rule = sourceLine(...instructionsCommitRule);
	assert.ok(rule.includes('/task'), 'the NUNCA commits rule does not name /task');
	assert.ok(rule.includes('--no-pr'), 'the NUNCA commits rule does not name --no-pr');
});

test('the leader step 1 delivery line takes precedence over the review and curation lines, after a post-approval round, and never under --no-pr', () => {
	const mapping = leaderNumberedStep(1).split('\n');
	const delivery = mapping.find((line) => line.trimStart().startsWith('- **A delivery in progress (step 13)**'));
	assert.ok(delivery, 'the step 1 mapping lost its "A delivery in progress (step 13)" line');
	assert.ok(delivery.includes('`git log --oneline origin/<base>..HEAD`'), 'the delivery line does not read the block commits from the branch');
	assert.ok(delivery.includes('deliver-pr/SKILL.md` › Resume'), 'the delivery line does not resume at deliver-pr › Resume');
	assert.ok(
		delivery.includes('ahead of every line above that reads `review_{change}.md` or `curation_{change}.md`'),
		'the delivery line does not state its precedence over the review and curation lines',
	);
	assert.ok(
		delivery.includes('A post-approval round in progress (the line above) is resumed first, then step 13.'),
		'the delivery line does not resume a post-approval round first',
	);
	assert.ok(delivery.includes('Under `--no-pr` this line does not apply.'), 'the delivery line is not disabled under --no-pr');
	const curation = mapping.find((line) => line.trimStart().startsWith('- Presence of `curation_{change}.md` →'));
	assert.ok(curation, 'the step 1 mapping lost its curation line');
	assert.ok(
		curation.includes('step 10, then steps 11 and 13 unless `--no-pr`'),
		'the curation line does not continue to steps 11 and 13 unless --no-pr',
	);
});

test('every deliver-pr section the leader and the task skill point to is a section of the deliver-pr skill', () => {
	for (const source of ['harness/roles/leader.md', '.agents/skills/task/SKILL.md']) {
		const text = readFileSync(join(repoRoot, source), 'utf8');
		const references = [...text.matchAll(/deliver-pr(?:\/SKILL\.md)?` › ([^\n]*)/g)].map((match) => match[1]);
		assertPointsOnlyToDeliverPrSections(source, references);
	}
});

test('leader step 11e deletes the progress reports at once only under --no-pr and defers them to deliver-pr Progress cleanup in a delivering run', () => {
	const cleanup = leaderNumberedStep(11)
		.split('\n')
		.find((line) => line.trimStart().startsWith('e. Then, after all commits'));
	assert.ok(cleanup, 'leader step 11 lost its 11e cleanup');
	assert.ok(
		cleanup.includes('under `--no-pr` right now; in a delivering run only at `deliver-pr` › Progress cleanup, after its Comments stage'),
		'step 11e does not defer the progress cleanup of a delivering run to deliver-pr › Progress cleanup',
	);
	assert.ok(leaderNumberedStep(11).startsWith('11. **Commit phase**: Under `--no-pr`'), 'step 11 does not open on its --no-pr condition');
});

test('leader step 12 waits for the commit order only in an interactive run under --no-pr and a delivering run commits directly', () => {
	const lines = leaderNumberedStep(12).split('\n');
	const intro = lines[0];
	assert.ok(
		intro.includes("In an interactive run under `--no-pr` it runs for a change made after step 11, and its commits follow step 11's rule"),
		'step 12 does not condition the commit-order wait on --no-pr',
	);
	assert.ok(intro.includes('a delivering run (step 13) stages and commits directly'), 'step 12 does not let a delivering run commit directly');
	const excludedOnly = lines.find((line) => line.trimStart().startsWith('a. **Excluded-only check.**'));
	assert.ok(excludedOnly, 'step 12 lost 12a');
	assert.ok(excludedOnly.includes('The routines and a delivering run (step 13), whose commit order is implicit, stage directly.'));
	assert.ok(excludedOnly.includes('In an interactive run under `--no-pr` the staging waits'), '12a does not condition the staging wait on --no-pr');
	const panel = lines.find((line) => line.trimStart().startsWith('c. **Panel, as a first round.**'));
	assert.ok(panel, 'step 12 lost 12c');
	assert.ok(
		panel.includes('deleted in step 11e under `--no-pr`, still on disk in a delivering run until `deliver-pr` › Progress cleanup'),
		'12c does not state where the block reports are in each mode',
	);
	assert.ok(panel.includes("only the round's own fix reports, if any, never the block's"), '12c lets the lenses read the block reports');
});

test('leader step 13 follows step 12, passes the bootstrap Base and Push target and prints a delivery summary in chat with no Slack DM', () => {
	const leader = readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8');
	const stepTwelve = leader.search(/^12\. \*\*Post-approval round/m);
	const stepThirteen = leader.search(/^13\. \*\*Delivery \(unless --no-pr\)\*\*/m);
	const escalation = leader.indexOf('\n## Escalation Table');
	assert.notEqual(stepThirteen, -1, 'the leader lost step 13 "Delivery (unless --no-pr)"');
	assert.ok(stepTwelve < stepThirteen && stepThirteen < escalation, 'step 13 is not the last step of the Orchestration Protocol');
	const step = leaderNumberedStep(13);
	assert.ok(step.includes('Skipped when the `/task` call carries `--no-pr`.'), 'step 13 is not skipped under --no-pr');
	assert.ok(step.includes("right after step 11's commits and in the same turn"), 'step 13 does not follow the commits in the same turn');
	assert.ok(
		step.includes('the `**Base**:` and `**Push target**:` lines of the bootstrap summary'),
		'step 13 does not pass the bootstrap Base and Push target',
	);
	assert.ok(step.includes('Every change it makes after `APPROVED` runs step 12'), 'step 13 does not send its later changes through step 12');
	assert.ok(
		step.includes('print the delivery summary in chat — never a Slack DM'),
		'step 13 does not print the summary in chat instead of a Slack DM',
	);
	for (const item of [
		'the pull request link',
		'the Preflight, CI and UI-evidence states',
		'the OpenSpec archive and Linear outcomes',
		'the review outcome',
		'the Follow-ups',
		'the watch state',
	]) {
		assert.ok(step.includes(item), `the step 13 delivery summary does not hold ${item}`);
	}
});

test('the leader Role Boundaries forbid merging a PR, opening a draft and pushing to main or develop', () => {
	const boundaries = markdownSection(readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8'), 'Role Boundaries');
	const line = boundaries.split('\n').find((candidate) => candidate.startsWith('- ❌ Never merge a PR'));
	assert.ok(line, 'Role Boundaries lost the never-merge line');
	assert.ok(line.startsWith('- ❌ Never merge a PR, never open one as a draft, never push to `main`/`develop`'));
	assert.ok(line.includes('opens the pull request ready for review and pushes only to its push target'));
});

test('the task skill records the delivery inputs before Step 4 creates the branch and reports them in its summary', () => {
	const task = readFileSync(join(repoRoot, '.agents/skills/task/SKILL.md'), 'utf8');
	const recordStart = task.indexOf('\n### Step 3.5: Record the Delivery Inputs\n');
	const branchStart = task.indexOf('\n### Step 4: Create Git Branch\n');
	assert.notEqual(recordStart, -1, 'the task skill has no Step 3.5 "Record the Delivery Inputs"');
	assert.notEqual(branchStart, -1, 'the task skill lost Step 4 "Create Git Branch"');
	assert.ok(recordStart < branchStart, 'the task skill records the delivery inputs after Step 4');
	const record = task.slice(recordStart, branchStart).split('\n');
	const pushTarget = record.find((line) => line.startsWith('2. **Push target**'));
	assert.ok(pushTarget, 'Step 3.5 does not record the push target');
	assert.ok(pushTarget.includes('before Step 4 creates the task branch'), 'the push target is not recorded before Step 4');
	assert.ok(pushTarget.includes('when `CLAUDE_CODE_REMOTE=true` and the current branch'), 'the push target does not read the remote session branch');
	assert.ok(pushTarget.includes('matches `claude/*`, that branch'), 'the push target does not keep the claude/* branch');
	assert.ok(
		pushTarget.includes(
			'in every other case — a remote session that started on any other branch, such as `develop`, or a local run (`CLAUDE_CODE_REMOTE` unset) — the task branch Step 4 creates',
		),
		'the push target does not record the task branch for a remote session started off claude/* or a local run',
	);
	assert.ok(!pushTarget.includes('supplied by the caller'), 'the push target still records `supplied by the caller`');
	const base = record.find((line) => line.startsWith('3. **Base**'));
	assert.ok(base, 'Step 3.5 does not record the base');
	assert.ok(base.includes('`git merge-base --is-ancestor origin/<head> HEAD`'), 'the base does not check the stack ancestry');
	assert.ok(base.includes('`<head> (stacked on FLUX-YYY PR #n)`'), 'the base does not report a stacked head');
	assert.ok(base.includes('In every other case the base is `develop`.'), 'the base does not fall back to develop');
	const caller = record.find((line) => line.startsWith('A caller that bases its work only after this bootstrap (`epic-task-implementer`'));
	assert.ok(caller, 'Step 3.5 lost the caller-override sentence for epic-task-implementer');
	assert.ok(caller.includes('ignores the `**Base**:` and `**Push target**:` lines and passes its own base and push target to `deliver-pr` › Inputs'));
	const template = task.slice(task.indexOf('\n### Step 5')).match(/```markdown\n([\s\S]*?)\n```/);
	assert.ok(template, 'the task skill Step 5 has no summary template');
	const summary = template[1].split('\n');
	assert.ok(summary.includes('**Base**: {develop | <blocker head branch> (stacked on FLUX-YYY PR #n)}'), 'the summary has no Base line');
	assert.ok(summary.includes('**Push target**: {<claude/* branch> | <task branch>}'), 'the summary has no Push target line');
});

test('the instructions Pipeline names /task --no-pr and the generated CLAUDE.md and AGENTS.md carry the reworded rule', () => {
	const instructions = readFileSync(join(repoRoot, 'harness/instructions.md'), 'utf8');
	const pipelineStart = instructions.indexOf('\n## Pipeline\n');
	assert.notEqual(pipelineStart, -1, 'harness/instructions.md lost its Pipeline section');
	const pipeline = instructions.slice(pipelineStart, instructions.indexOf('\n### ', pipelineStart));
	const noPr = pipeline.split('\n').find((line) => line.startsWith('`/task <FLUX-XXX> --no-pr` —'));
	assert.ok(noPr, 'the Pipeline section does not name /task <FLUX-XXX> --no-pr');
	assert.ok(noPr.includes('sin push, PR, archivo ni paso a In Review'), 'the --no-pr Pipeline line does not state what it skips');
	const delivering = pipeline.split('\n').find((line) => line.startsWith('`/task <FLUX-XXX>` —'));
	assert.ok(delivering, 'the Pipeline section lost its /task line');
	assert.ok(delivering.includes('nunca mergeada'), 'the /task Pipeline line does not say the PR is never merged');
	const rule = sourceLine(...instructionsCommitRule);
	for (const generated of ['CLAUDE.md', 'AGENTS.md']) {
		const lines = readFileSync(join(repoRoot, generated), 'utf8').split('\n');
		assert.ok(lines.includes(rule), `${generated} does not carry the reworded NUNCA commits rule`);
		assert.ok(lines.includes(noPr), `${generated} does not carry the /task --no-pr Pipeline line`);
	}
});

function sentencesOf(text) {
	return text
		.replace(/\s+/g, ' ')
		.split(/(?<=\.)\s+/)
		.map((sentence) => sentence.trim());
}

function leavesUnapprovedSealRedOutsideStepTwelve(sentence) {
	const prose = sentence.replace(/`[^`]*`/g, '');
	return /unapproved/i.test(sentence) && /Review Seal/.test(sentence) && /\b(not|never|no)\b[^.]*step 12/i.test(prose);
}

test('the deliver-pr skill and the nightly routine leave the red Review Seal of an unapproved end as is and never send it through step 12', () => {
	for (const routine of [deliverPrSkillPath, '.claude/routines/nightly-repair.md']) {
		const sentences = sentencesOf(readFileSync(join(repoRoot, routine), 'utf8'));
		assert.ok(
			sentences.some(leavesUnapprovedSealRedOutsideStepTwelve),
			`${routine} does not say that an unapproved end's red Review Seal is left as is and not sent through step 12`,
		);
	}
});

test('leader step 12 applies only to a block whose verdict is APPROVED', () => {
	const step = leaderStepTwelve();
	assert.match(step, /\bonly\b[^.\n]*\ba block whose verdict is `APPROVED`/, 'step 12 does not restrict itself to an APPROVED block');
});

test('leader step 12 gives the post-approval panel a one-line CHANGE SPEC body and the correctness lens runs no conformance pass on it', () => {
	const step = leaderStepTwelve();
	assert.ok(
		step.includes('`No OpenSpec change: post-approval round of <change>; conformance was checked when the block was approved.`'),
		'step 12 does not give the post-approval panel its one-line CHANGE SPEC body',
	);
	assert.doesNotMatch(step, /Sections in scope for this block/);
	const conformance = sourceLine(...correctnessConformanceStep);
	assert.match(conformance, /there is no OpenSpec change, run no conformance pass and say so in the report/);
});

test('leader step 1 resumes the highest post-approval round ahead of the block report lines', () => {
	const leader = readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8');
	const line = leader.split('\n').find((candidate) => candidate.includes('**A post-approval round (step 12)**'));
	assert.ok(line, 'step 1 lost its post-approval resume line');
	assert.match(line, /resume step 12 for the highest such N/);
	assert.match(line, /ahead of every line above that reads `review_\{change\}\.md` or `curation_\{change\}\.md`/);
	assert.match(line, /`node scripts\/harness\/review-seal\.mjs verify --base origin\/<base> --head HEAD` exits 0/);
});

function codeReviewSkill() {
	return readFileSync(join(repoRoot, '.agents/skills/code-review-fluxput/SKILL.md'), 'utf8');
}

function codeReviewSealStep() {
	const skill = codeReviewSkill();
	const proposal = skill.indexOf('\n### 4b. Proposal-only PR');
	const start = skill.indexOf('\n### 4c. Sealed PR — skip the panel');
	const next = skill.indexOf('\n### 5. Build the context digest');
	assert.notEqual(start, -1, 'code-review-fluxput lost its step 4c');
	assert.ok(proposal !== -1 && proposal < start && start < next, 'step 4c no longer sits after step 4b and before step 5');
	return skill.slice(start, next);
}

test('code-review-fluxput step 4 sends a code PR to the seal check of step 4c', () => {
	const skill = codeReviewSkill();
	assert.match(
		skill,
		/A PR that also changes any file outside that directory \(a mixed diff\) is reviewed as code, as below, starting with the seal check of step 4c\./,
	);
});

test('code-review-fluxput step 4c verifies the seal and on a sealed head posts one marked COMMENT with no inline comment and stops', () => {
	const step = codeReviewSealStep();
	assert.ok(
		step.includes('   node scripts/harness/review-seal.mjs verify --base origin/<baseRefName> --head <headRefOid>\n'),
		'step 4c lost its verify command',
	);
	assert.match(step, /\*\*`sealed <commit>`\*\* \(exit 0\) → skip steps 5–9/);
	assert.match(step, /Post one `COMMENT` review/);
	assert.match(step, /`event: "COMMENT"`/);
	assert.match(step, /with no inline comment/);
	assert.ok(step.includes('Sellada: revisada en el flujo de implementación (Review-Seal en <commit>).'), 'step 4c lost its Sellada line');
	const skill = codeReviewSkill();
	const guardStart = skill.indexOf('\n### 2. Idempotency guard');
	const guard = skill.slice(guardStart, skill.indexOf('\n### 3.', guardStart));
	const marker = guard.split('\n').find((line) => line.startsWith('> 🤖 Automated review by'));
	assert.ok(marker, 'step 2 lost its marker line');
	assert.ok(step.includes(marker), 'step 4c no longer posts the step-2 marker line');
	assert.match(step, /Then stop\./);
});

test('code-review-fluxput step 4c continues with step 5 on every other result and when the checker is absent', () => {
	const step = codeReviewSealStep();
	const other = step.split('\n').find((line) => line.startsWith('4. **Any other result**'));
	assert.ok(other, 'step 4c lost its "Any other result" branch');
	assert.match(other, /`nothing to seal`, `no Review-Seal trailer`, `seal mismatch`, any other exit/);
	assert.match(other, /`scripts\/harness\/review-seal\.mjs` absent from the working tree → continue with step 5/);
	assert.match(other, /Never treat a missing checker as a seal\./);
});

test('code-review-fluxput step 7f passes the CHANGE SPEC block to the verifier of a Correctness finding', () => {
	const skill = codeReviewSkill();
	const start = skill.indexOf('\n#### 7f. Verify');
	assert.notEqual(start, -1, 'code-review-fluxput lost its step 7f');
	const step = skill.slice(start, skill.indexOf('\n#### 7g.', start));
	assert.match(
		step,
		/\*\*the change spec\*\*, only when the finding's category is `Correctness`: the full `--- CHANGE SPEC ---` block step 5b built/,
	);
});

test('leader step 11a writes the Review-Seal trailer only on an APPROVED block', () => {
	const paragraph = leaderIndentedLine(leaderReviewSealStart);
	assert.ok(paragraph, 'the leader lost its step 11a "Review seal" paragraph');
	assert.match(paragraph, /The trailer is written only when the block's verdict is `APPROVED`/);
	assert.match(paragraph, /a block that ended unapproved is committed without it/);
	assert.match(paragraph, /reports `no Review-Seal trailer`, which is its honest state/);
});

test('leader step 12 reviews an already-committed change from the sealed commit and seals it with an empty commit, never a CI re-trigger', () => {
	const step = leaderStepTwelve();
	const paragraph = step.split('\n').find((line) => line.trimStart().startsWith('**Already-committed change.**'));
	assert.ok(paragraph, 'step 12 lost its "Already-committed change" paragraph');
	assert.ok(
		paragraph.includes('`git diff <the sealed commit, or the merge-base when no trailer exists>..HEAD -- <the paths verify lists>`'),
		'step 12 no longer diffs an already-committed change from the sealed commit or the merge-base',
	);
	assert.match(paragraph, /a new commit made with `git commit --allow-empty`/);
	assert.match(paragraph, /the stdout of `fingerprint --base origin\/<base> --staged` \(the index equals HEAD\)/);
	assert.match(paragraph, /followed by step 11a's `verify --head HEAD` check/);
	assert.match(paragraph, /It is a seal commit, never a commit to re-trigger CI\./);
});

test('the deliver-pr skill routes every post-approval change through leader step 12 and keeps no review wording of its own', () => {
	const skill = deliverPrSkill();
	const lines = skill.split('\n');
	const preflightFix = lines.find((line) => line.trimStart().startsWith('- Fix at the cause per Orchestration Protocol step 12:'));
	assert.ok(preflightFix, 'the Preflight fix round no longer runs per step 12');
	assert.match(preflightFix, /commit with a conventional message, sealed per step 12, push, dispatch the Preflight again/);
	const ciFix = lines.find((line) => line.trimStart().startsWith('- Fix it per Orchestration Protocol step 12,'));
	assert.ok(ciFix, 'the CI fix round no longer runs per step 12');
	assert.match(ciFix, /commit with a conventional message, sealed per step 12/);
	assert.match(skill, /A capture that shows a defect is a defect: it is fixed per Orchestration Protocol step 12/);
	const subsequentMatch = skill.match(/\n(#{1,6})\s+Review comments in later turns\b/);
	assert.ok(subsequentMatch, 'the deliver-pr skill lost its Review comments in later turns section');
	const subsequentStart = subsequentMatch.index;
	const nextHeading = skill.slice(subsequentStart + 1).search(new RegExp(`\\n#{1,${subsequentMatch[1].length}}\\s`));
	const subsequent = nextHeading === -1 ? skill.slice(subsequentStart) : skill.slice(subsequentStart, subsequentStart + 1 + nextHeading);
	assert.match(subsequent, /then the rest of the round per Orchestration Protocol step 12/);
	const sync = lines.find((line) => line.includes("**Sync with the PR's base branch — mandatory, before anything else in this phase.**"));
	assert.ok(sync, 'the deliver-pr skill lost its base sync');
	assert.match(sync, /merge per Orchestration Protocol step 12 › Base merge \(`git merge --no-commit --no-edit origin\/<base>`\)/);
	assert.match(sync, /goes through Orchestration Protocol step 12 over the conflicted paths before it is concluded with the seal/);
	assert.doesNotMatch(sync, /conclude the merge with `git commit --no-edit`/);
	for (const stale of [/delta review of the resolution/, /ONE delta review of the round's diff/, /A follow-up round gets at most one fix round/]) {
		assert.doesNotMatch(skill, stale, `the deliver-pr skill keeps its own review wording ${stale}`);
	}
});

test('the deliver-pr skill seals per step 11a, commits an unapproved end without the trailer and pushes only a sealed head', () => {
	const skill = deliverPrSkill();
	const seal = skill.split('\n').find((line) => line.trimStart().startsWith('- Seal the commits per Orchestration Protocol step 11a'));
	assert.ok(seal, 'the deliver-pr skill no longer seals its commits per step 11a');
	assert.match(seal, /nothing is pushed before it prints `sealed <commit>`/);
	assert.match(seal, /An unapproved end \(point 6\) is committed without a `Review-Seal` trailer, as step 11a states\./);
});

test('the deliver-pr skill CI loop counts Review Seal among the jobs CI needs and sends a red seal through step 12', () => {
	const skill = deliverPrSkill();
	const gate = skill.split('\n').find((line) => line.includes('reports ONE required check, `CI` (job `ci-gate`)'));
	assert.ok(gate, 'the deliver-pr skill lost its CI gate description');
	assert.match(gate, /plus `Review Seal` \(job `review-seal`\) on a `claude\/` head branch/);
	assert.match(gate, /A red `Review Seal`[^\n]*goes through Orchestration Protocol step 12 over those paths, which re-seals, then push\./);
});

test('the nightly routine seals per step 11a, allows only the unpushed re-seal amend and routes every later fix through step 12', () => {
	const nightly = readFileSync(join(repoRoot, '.claude/routines/nightly-repair.md'), 'utf8').replace(/\s+/g, ' ');
	assert.ok(
		nightly.includes('Seal per Orchestration Protocol step 11a against `origin/develop`'),
		'the nightly routine no longer seals per step 11a',
	);
	assert.ok(nightly.includes("`verify --head HEAD` runs after each sealed commit, before point 8's push"));
	assert.ok(nightly.includes('A block that ended unapproved is committed without a `Review-Seal` trailer, as step 11a states.'));
	assert.ok(
		nightly.includes("never amend, except step 11a's one message-only re-seal of a commit not yet pushed — a pushed commit is never amended"),
		'the nightly commit point no longer limits amending to the unpushed re-seal',
	);
	assert.ok(
		nightly.includes("amending (except step 11a's one message-only re-seal of a commit not yet pushed)"),
		'the nightly FORBIDDEN list no longer limits amending to the unpushed re-seal',
	);
	assert.doesNotMatch(nightly, /never amend\./i);
	assert.ok(nightly.includes('Any later fix (Preflight, CI, a conflicted sync) goes through Orchestration Protocol step 12.'));
	assert.ok(nightly.includes('per Orchestration Protocol step 12 › Base merge (`git merge --no-commit --no-edit origin/develop`'));
	assert.ok(nightly.includes('a conflicted merge goes through step 12, never by hand'));
	assert.ok(
		nightly.includes(
			'On red, fix at the cause per Orchestration Protocol step 12 (routing as Phase 4 point 4, local tier as point 5), push, and dispatch again',
		),
	);
	assert.ok(nightly.includes('a red `Review Seal` row goes through step 12 too'));
});

function blocksOf(text) {
	const lines = text.split('\n');
	return lines
		.map((line, index) => ({ line, index }))
		.filter(({ line, index }) => line.trim() !== '' && (index === 0 || lines[index - 1].trim() === '' || listItemStart.test(line)))
		.map(({ index }) => blockRange(lines, index).replace(/\s+/g, ' '));
}

function statesUnapprovedMergeAndFixesUnsealed(block) {
	return (
		/unapproved/i.test(block) &&
		block.includes('`git commit --no-edit`') &&
		/\bfix/i.test(block) &&
		/\b(no|without|never)\b[^.]*`?Review-Seal`? trailer/.test(block)
	);
}

test('leader step 12 commits the base merge and every later fix of an unapproved block without a Review-Seal trailer', () => {
	const step = leaderStepTwelve();
	assert.ok(
		blocksOf(step).some(statesUnapprovedMergeAndFixesUnsealed),
		'step 12 does not say that an unapproved block concludes its base merge with `git commit --no-edit` and commits its later fixes without a `Review-Seal` trailer',
	);
});

test('the deliver-pr skill and the nightly routine seal a base merge or a fix per step 12 only on an APPROVED block or point to the unapproved rule', () => {
	const sealsPerStepTwelve = /\bper (?:Orchestration Protocol )?step 12\b/;
	const unconditioned = [];
	for (const routine of [deliverPrSkillPath, '.claude/routines/nightly-repair.md']) {
		const blocks = blocksOf(readFileSync(join(repoRoot, routine), 'utf8')).filter((block) => sealsPerStepTwelve.test(block));
		assert.ok(blocks.length > 0, `${routine} no longer routes anything per step 12`);
		for (const block of blocks) {
			if (!(/\bAPPROVED\b/.test(block) || /unapproved/i.test(block))) unconditioned.push(`${routine}: ${block.slice(0, 120)}`);
		}
	}
	assert.deepEqual(unconditioned, [], 'a routine seals per step 12 without conditioning on APPROVED or pointing to the unapproved rule');
});

function clausesOf(text) {
	return blocksOf(text)
		.flatMap(sentencesOf)
		.flatMap((sentence) => sentence.split(/;(?=(?:[^`]*`[^`]*`)*[^`]*$)/))
		.map((clause) => clause.trim())
		.filter((clause) => clause.length > 0);
}

function claimsSeal(clause) {
	const prose = clause.replace(/`[^`]*`/g, '');
	return /\bsealed\b(?! commits?\b)|\bconcluded with the seal\b/.test(prose);
}

function conditionsSealOnVerdict(clause) {
	return /\bAPPROVED\b/.test(clause) || /\bunapproved\b/i.test(clause);
}

test('every sentence or clause of the deliver-pr skill and the nightly routine that seals a merge or a fix names APPROVED or points to the unapproved rule', () => {
	const unconditioned = [];
	for (const routine of [deliverPrSkillPath, '.claude/routines/nightly-repair.md']) {
		const claims = clausesOf(readFileSync(join(repoRoot, routine), 'utf8')).filter(claimsSeal);
		assert.ok(claims.length > 0, `${routine} no longer seals a merge or a fix`);
		for (const clause of claims) {
			if (!conditionsSealOnVerdict(clause)) unconditioned.push(`${routine}: ${clause}`);
		}
	}
	assert.deepEqual(unconditioned, [], 'a routine sentence seals a merge or a fix without naming APPROVED or pointing to the unapproved rule');
});

test('the harness README lists exactly the files package.json harness:test runs, and every harness test file is among them', () => {
	const manifest = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
	const script = manifest.scripts['harness:test'];
	const readme = readFileSync(join(repoRoot, 'docs/harness/README.md'), 'utf8');
	const listed = readme.match(/^- `pnpm harness:test` \(`([^`]+)`\)/m);
	assert.ok(listed, 'the README lost its `pnpm harness:test` (`<command>`) line');
	assert.equal(listed[1], script, 'the README harness:test command differs from package.json');
	const run = script.split(/\s+/).filter((part) => part.endsWith('.test.mjs'));
	const onDisk = readdirSync(join(repoRoot, 'scripts/harness'))
		.filter((name) => name.endsWith('.test.mjs'))
		.map((name) => `scripts/harness/${name}`);
	assert.deepEqual([...run].sort(), onDisk.sort(), 'harness:test does not run every scripts/harness/*.test.mjs file');
});

test('the README harness red phase and the leader step-5 harness exemption row both name the seal-checker rows', () => {
	const readme = readFileSync(join(repoRoot, 'docs/harness/README.md'), 'utf8');
	const redPhase = readme.split('\n').find((line) => line.startsWith('**The `harness` environment.**'));
	assert.ok(redPhase, 'the README lost its harness environment paragraph');
	const leader = readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8');
	const row = leader.split('\n').find((line) => line.trimStart().startsWith('| harness (a `## N. Harness: <area>` entry) |'));
	assert.ok(row, 'the leader lost its step-5 harness exemption row');
	for (const [label, text] of [
		['README', redPhase],
		['leader step 5', row],
	]) {
		assert.ok(
			text.includes('`scripts/harness/hooks.test.mjs` / `scripts/harness/rule-exceptions.test.mjs` rows'),
			`${label} lost the hook and rule rows`,
		);
		assert.ok(text.includes('the seal checker `scripts/harness/review-seal.mjs`'), `${label} no longer names the seal checker`);
		assert.match(
			text,
			/new `scripts\/harness\/review-seal\.test\.mjs` rows,? (which|that) fail against the current checker/,
			`${label} lost the seal-checker rows`,
		);
	}
});

test('the README Gotchas say the sealed-head skip applies once merged to main because the PR review routine checks out origin/main', () => {
	const readme = readFileSync(join(repoRoot, 'docs/harness/README.md'), 'utf8');
	const gotcha = readme.split('\n').find((line) => line.startsWith('- **The sealed-head skip of PR reviews applies once merged to main**'));
	assert.ok(gotcha, 'the README lost its sealed-head skip gotcha');
	assert.match(gotcha, /`\.claude\/routines\/pr-review\.md` checks out `origin\/main`/);
	assert.match(gotcha, /a sealed code PR still gets the full panel/);
	const routine = readFileSync(join(repoRoot, '.claude/routines/pr-review.md'), 'utf8');
	assert.match(routine, /git checkout -B \S+ origin\/main/, 'pr-review.md no longer checks out origin/main; the gotcha is stale');
});

test('the owned-rule scan covers both seal routines and the harness README', () => {
	for (const file of ['.claude/routines/epic-task-implementer.md', '.claude/routines/nightly-repair.md', 'docs/harness/README.md']) {
		assert.ok(ownershipFiles.includes(file), `${file} is not scanned for owned-rule restatements`);
	}
});

test('the README Skills registry paragraph lists deliver-pr among the leader skills', () => {
	const readme = readFileSync(join(repoRoot, 'docs/harness/README.md'), 'utf8');
	const registry = readme.split('\n').find((line) => line.startsWith('**Skills registry and on-demand loading.**'));
	assert.ok(registry, 'the README lost its Skills registry paragraph');
	const leaderStart = registry.indexOf('(leader: ');
	const leaderEnd = registry.indexOf('; implementer:', leaderStart);
	assert.ok(leaderStart !== -1 && leaderEnd !== -1, 'the Skills registry paragraph lost its leader entry');
	const leaderEntry = registry.slice(leaderStart, leaderEnd);
	for (const skill of ['`test-impact`', '`openspec-audit-proposal`', '`deliver-pr`']) {
		assert.ok(leaderEntry.includes(skill), `the Skills registry leader entry does not list ${skill}: ${leaderEntry}`);
	}
});

test('the README hand-maintained routines paragraph says epic-task-implementer takes its delivery from deliver-pr', () => {
	const readme = readFileSync(join(repoRoot, 'docs/harness/README.md'), 'utf8');
	const routines = readme.split('\n').find((line) => line.startsWith('Hand-maintained, not generated: `.claude/routines/*.md`'));
	assert.ok(routines, 'the README lost its hand-maintained routines paragraph');
	const sentence = routines.split(/(?<=\.)\s+/).find((part) => part.includes('epic-task-implementer') && part.includes('`deliver-pr`'));
	assert.ok(sentence, 'the hand-maintained routines paragraph has no sentence naming deliver-pr for epic-task-implementer');
	assert.match(sentence, /delivery/i, 'the routines paragraph names deliver-pr without saying the routine takes its delivery from it');
});

test('the README A skill rule names deliver-pr as the leader-registered exception with no Environment Config row and no cases file', () => {
	const readme = readFileSync(join(repoRoot, 'docs/harness/README.md'), 'utf8');
	const rule = readme.split('\n').find((line) => line.startsWith('**A skill** —'));
	assert.ok(rule, 'the README How to change X lost its A skill rule');
	const sentence = rule.split(/(?<=\.)\s+/).find((part) => part.startsWith('A skill a role loads by path but the model never invokes'));
	assert.ok(sentence, 'the A skill rule lost the exception for a registered skill the model never invokes');
	assert.match(sentence, /is registered for that role and still carries `disable-model-invocation: true`: `deliver-pr` is in /);
	for (const fact of ["the leader's `skills:`", 'in no Environment Config row', 'has no cases file']) {
		assert.ok(sentence.includes(fact), `the A skill rule's deliver-pr exception does not say ${fact}: ${sentence}`);
	}
	const casesRule = rule.indexOf('A new owned, model-invocable skill also needs its cases file');
	assert.ok(casesRule > rule.indexOf(sentence), 'the deliver-pr exception no longer precedes the cases-file rule it qualifies');
});

test('every deliver-pr section the harness README points to is a section of the deliver-pr skill', () => {
	const readme = readFileSync(join(repoRoot, 'docs/harness/README.md'), 'utf8');
	const references = [...readme.matchAll(/`deliver-pr` › ([^\n]*)/g)].map((match) => match[1]);
	assertPointsOnlyToDeliverPrSections('the README', references);
});

test('the README Lean PR CI paragraph sends interactive /task through the deliver-pr Preflight unless --no-pr', () => {
	const readme = readFileSync(join(repoRoot, 'docs/harness/README.md'), 'utf8');
	const lean = readme.split('\n').find((line) => line.startsWith('**Lean PR CI and the nightly repair.**'));
	assert.ok(lean, 'the README lost its Lean PR CI paragraph');
	assert.ok(
		lean.includes('as `deliver-pr` › Preflight states'),
		'the Lean PR CI paragraph does not point the Preflight dispatch to deliver-pr › Preflight',
	);
	assert.ok(
		lean.includes('interactive `/task` delivers through the same Preflight as `epic-task-implementer` unless it runs with `--no-pr`'),
		'the Lean PR CI paragraph does not say interactive /task delivers through the same Preflight unless --no-pr',
	);
	assert.match(lean, /`--no-pr`, which makes no push, Preflight or PR/);
	const leader = readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8');
	assert.match(
		leader,
		/^13\. \*\*Delivery \(unless --no-pr\)\*\*: Skipped when the `\/task` call carries `--no-pr`\./m,
		'leader step 13 no longer skips the delivery under --no-pr, so the README claim is stale',
	);
});

test('the test-impact description names the deliver-pr delivery of interactive /task and of the epic routine, and deliver-pr Preflight reads test-impact', () => {
	const description = skillDescription('test-impact', readFileSync(join(repoRoot, '.agents/skills/test-impact/SKILL.md'), 'utf8'));
	assert.ok(
		description.includes('in the `deliver-pr` delivery of interactive `/task` and of the epic-task-implementer routine, and in the nightly repair'),
		`the test-impact description does not name the deliver-pr delivery of /task and epic-task-implementer: ${description}`,
	);
	assert.ok(
		markdownSection(deliverPrSkill(), 'Preflight').includes('Read `.claude/skills/test-impact/SKILL.md` and follow it'),
		'deliver-pr › Preflight no longer reads test-impact, so the test-impact description names a delivery that does not use it',
	);
});

test('the post-approval round cap pasted into a routine is reported', () => {
	const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
	try {
		const postApprovalCapRule = ownedRules.find((rule) => rule.name === 'Post-approval round cap');
		assert.ok(postApprovalCapRule, 'the owned-rule table lost the post-approval round cap');
		const [owner] = postApprovalCapRule.owners;
		const nightly = '.claude/routines/nightly-repair.md';
		const files = plantOwnedRuleTree(root, owner, 'A post-approval round is **not** a re-review round of the block.\n', [nightly]);
		assert.deepEqual(findRestatements(root, postApprovalCapRule, files), []);

		appendFileSync(join(root, nightly), 'The CI fix round never takes `--previous` from the block.\n');
		assert.deepEqual(findRestatements(root, postApprovalCapRule, files), [nightly]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the exact-output pinning rule of behaviour claims pasted into the leader or a routine is reported', () => {
	const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
	try {
		const claimsRule = ownedRules.find((rule) => rule.name === 'Behaviour claims pinned with an exact-output test');
		assert.ok(claimsRule, 'the owned-rule table lost the behaviour-claims pinning rule');
		const [owner] = claimsRule.owners;
		const leader = 'harness/roles/leader.md';
		const nightly = '.claude/routines/nightly-repair.md';
		const files = plantOwnedRuleTree(
			root,
			owner,
			'Assert that exact output or exit code — never a looser match. A claim no test can assert goes under `Issues` as `Claim not testable: <claim> — <reason>`.\n',
			[leader, nightly],
		);
		assert.deepEqual(findRestatements(root, claimsRule, files), []);

		appendFileSync(join(root, leader), 'The test-writer asserts the exact output of each claim, never a looser match.\n');
		assert.deepEqual(findRestatements(root, claimsRule, files), [leader]);

		appendFileSync(join(root, nightly), 'Report an unassertable claim as `Claim not testable: <claim>`.\n');
		assert.deepEqual(findRestatements(root, claimsRule, files), [nightly, leader]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the implementer and test-writer report formats carry the behaviour-claims and claims-pinned sections and the test-writer Fix round mode pins every claim', () => {
	const implementer = readFileSync(join(repoRoot, 'harness/roles/implementer.md'), 'utf8');
	const implementerFormatStart = implementer.indexOf('\n## Report Format');
	assert.notEqual(implementerFormatStart, -1, 'the implementer lost its Report Format');
	const implementerFormat = implementer.slice(implementerFormatStart, implementer.indexOf('\n## Scope: Tasks Only', implementerFormatStart + 1));
	assert.match(implementerFormat, /^### Behaviour claims$/m);
	assert.match(implementerFormat, /^\| Claim \| Command \| Exact expected output \/ exit code \|$/m);
	assert.match(implementerFormat, /fix rounds and fix-tests batches only/);
	assert.match(implementerFormat, /The test-writer pins each row with a test \(its Fix round mode\)/);

	const testWriter = readFileSync(join(repoRoot, 'harness/roles/test-writer.md'), 'utf8');
	const fixRoundStart = testWriter.indexOf('\n## Fix round mode');
	assert.notEqual(fixRoundStart, -1, 'the test-writer lost its Fix round mode');
	const fixRound = testWriter.slice(fixRoundStart, testWriter.indexOf('\n## ', fixRoundStart + 1));
	const claimsParagraph = fixRound.split('\n').find((line) => line.startsWith('**Behaviour claims.**'));
	assert.ok(claimsParagraph, 'the test-writer Fix round mode lost its Behaviour claims paragraph');
	assert.match(claimsParagraph, /asserts that exact output or exit code — never a looser match/);
	assert.match(claimsParagraph, /Report each row under `### Claims pinned`/);
	assert.match(claimsParagraph, /never leave a claim unpinned/);
	assert.match(claimsParagraph, /your batch runs after that implementer, on the fixed code/);
	assert.match(claimsParagraph, /a claim test must pass like every Fix round test/);
	assert.match(claimsParagraph, /one that fails keeps its exact assertion and goes under `Issues` as `Claim not met: <claim> — <actual output>`/);
	assert.match(claimsParagraph, /a claim no test can assert goes under `Issues` as `Claim not testable: <claim> — <reason>`/);
	assert.doesNotMatch(claimsParagraph, /before the round's implementer/);
	assert.doesNotMatch(claimsParagraph, /leader's prompt carries/);
	assert.match(fixRound, /A batch with such findings runs before any implementer of the round/);

	const testWriterFormatStart = testWriter.indexOf('\n## Report Format');
	assert.notEqual(testWriterFormatStart, -1, 'the test-writer lost its Report Format');
	const testWriterFormat = testWriter.slice(testWriterFormatStart, testWriter.indexOf('\n## Rules', testWriterFormatStart + 1));
	assert.match(testWriterFormat, /^### Claims pinned$/m);
	assert.match(testWriterFormat, /^\| Claim \| Test \| Result \|$/m);
	assert.match(testWriterFormat, /Fix round and fix-tests modes, one row per `### Behaviour claims` row/);
});

test('the leader Fix and Fix-Tests Templates launch a test-writer claims batch after the implementer whose report lists behaviour claims', () => {
	const leader = readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8');
	const fixStart = leader.indexOf('### Fix Template');
	assert.notEqual(fixStart, -1, 'the leader lost its Fix Template');
	const fix = leader.slice(fixStart, leader.indexOf('\n### ', fixStart + 1));
	const fixClaims = fix.split('\n').find((line) => line.startsWith('- Behaviour claims of the fix:'));
	assert.ok(fixClaims, 'the Fix Template lost its Behaviour claims bullet');
	assert.match(fixClaims, /you pass every `### Behaviour claims` row of the round's implementer report/);
	assert.match(fixClaims, /to the round's test-writer in one claims batch launched after that implementer, before step 9d re-runs verification/);
	assert.match(
		fixClaims,
		/this template with `subagent_type: 'test-writer'`, the line `Mode: fix round`, those rows verbatim in place of the fix list/,
	);
	assert.match(fixClaims, /report path `openspec\/progress\/tests_\{change-name\}_fix\{N\}_claims\.md`/);
	assert.match(fixClaims, /`tests_\{change-name\}_fix\{N\}_claims_\{env\}\.md`/);
	assert.doesNotMatch(fixClaims, /repro-first/i);
	assert.doesNotMatch(fixClaims, /decided fix's claims/);
	assert.match(fixClaims, /`### Claims pinned`/);
	assert.match(fixClaims, /a claim with no row there is a fix-round gap you send back to the test-writer/);

	const fixTestsStart = leader.indexOf('### Fix-Tests Template');
	assert.notEqual(fixTestsStart, -1, 'the leader lost its Fix-Tests Template');
	const fixTests = leader.slice(fixTestsStart, leader.indexOf('\n### ', fixTestsStart + 1));
	const fixTestsClaims = fixTests.split('\n').find((line) => line.startsWith('- Behaviour claims:'));
	assert.ok(fixTestsClaims, 'the Fix-Tests Template lost its Behaviour claims bullet');
	assert.match(fixTestsClaims, /you pass every `### Behaviour claims` row of the implementer's fix-tests report to a test-writer fix-tests batch/);
	assert.match(fixTestsClaims, /pins each one as the Fix Template states/);
	assert.match(fixTestsClaims, /launched after it and before you return to step 7\.5/);
	assert.match(fixTestsClaims, /`Mode: fix round`, those rows verbatim in place of the `--- TEST FAILURE ---` block/);
	assert.match(fixTestsClaims, /report path `openspec\/progress\/tests_\{change-name\}_fix-tests_claims\.md`/);

	const stepNineB = leader.split('\n').find((line) => line.startsWith("     b. Split the round's fix list by owner."));
	assert.ok(stepNineB, 'the leader lost step 9b');
	assert.match(
		stepNineB,
		/\*\*Claims batch:\*\* when the round's implementer fix report lists `### Behaviour claims` rows, one test-writer claims batch runs after it and before step 9d/,
	);

	const stepSevenFiveRetry = leader.split('\n').find((line) => line.includes('batch name `fix-tests`'));
	assert.ok(stepSevenFiveRetry, 'the leader lost the step 7.5 fix-tests retry');
	assert.match(
		stepSevenFiveRetry,
		/When the implementer's fix-tests report lists `### Behaviour claims` rows, one test-writer claims batch runs after it/,
	);
});

test('leader step 11e keeps the files of an audit in progress', () => {
	const leader = readFileSync(join(repoRoot, 'harness/roles/leader.md'), 'utf8');
	const start = leader.indexOf('   e. Then, after all commits:');
	assert.notEqual(start, -1);
	const rest = leader.slice(start + 1);
	const next = rest.search(/\n(?:#+ |\d+\. | {3}[a-z]\. )/);
	const step = next === -1 ? rest : rest.slice(0, next);
	assert.match(step, /except the files of the proposal audit's Files table/);
	assert.match(step, /are left in place for any change, whether that audit is finished or in progress/);
	assert.doesNotMatch(step, /Resume classifies|snapshot directories/);
});

test('the test-writer role pins source text by a phrase found only in the clause under test and confirms each pin goes red once that clause is removed', () => {
	const owner = 'harness/roles/test-writer.md';
	const block = readFileSync(join(repoRoot, owner), 'utf8')
		.split(/\n\s*\n/)
		.find((candidate) => /\bonly in the clause under test\b/.test(candidate));
	assert.ok(block, `${owner} does not make a pin of source text match a phrase that occurs only in the clause under test`);
	const rule = block.replace(/\s+/g, ' ');
	assert.match(
		rule,
		/\bpin of source text\b[^.]*\bphrase that occurs only in the clause under test\b/,
		'the pin rule does not make a pin of source text match a phrase that occurs only in the clause under test',
	);
	assert.match(
		rule,
		/\bnever a pointer, (?:a )?heading or (?:a )?name elsewhere in the same sentence\b/,
		'the pin rule does not forbid pinning a pointer, heading or name elsewhere in the same sentence',
	);
	assert.match(
		rule,
		/\bgoes red when (?:that|the) clause is removed\b/,
		'the pin rule does not have the writer confirm the pin goes red when that clause is removed',
	);
	const restatements = findRestatements(repoRoot, { owners: [owner], signature: /only in the clause under test/ }, ownershipFiles);
	assert.deepEqual(restatements, [], `the pin rule is restated outside ${owner} at:\n${restatements.join('\n')}`);
});

const quotedLiteral = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\\n]|\\.)*`/g;

const markdownSectionLineLookup =
	/markdownSection\((?<args>(?:[^()]|\([^()]*\))*)\)\.split\(LIT\)\.find\(\(?(?<param>\w+)\)?=>\k<param>\.startsWith\(LIT\)\)/g;

const startsWithLinePredicate = /\.find\(\(?(?<param>\w+)\)?=>\k<param>\.startsWith\(LIT(?<literal>\d+)\)\)/g;

function codeShape(code) {
	const literals = [];
	const shape = code.replace(quotedLiteral, (literal) => `LIT${literals.push(literal) - 1}`).replace(/\s+/g, '');
	return { shape, blanked: shape.replace(/LIT\d+/g, 'LIT'), literals };
}

function codeBlocks(source, opener, closer) {
	const lines = source.split('\n');
	return lines.flatMap((line, index) => {
		const open = line.match(opener);
		if (!open) return [];
		const close = lines.findIndex((candidate, after) => after > index && candidate === `${open.groups.indent}${closer}`);
		assert.notEqual(close, -1, `the block opened at line ${index + 1} has no closing line`);
		return [{ name: open.groups.name, line: index + 1, ...codeShape(lines.slice(index + 1, close).join('\n')) }];
	});
}

function repeatedKeys(entries) {
	const labelsByKey = new Map();
	for (const { key, label } of entries) labelsByKey.set(key, [...new Set([...(labelsByKey.get(key) ?? []), label])]);
	return [...labelsByKey].filter(([, labels]) => labels.length > 1);
}

const helperOpener = /^(?<indent>)function (?<name>\w+)\(/;

const testOpener = /^(?<indent>\s*)test\(/;

function findPastedPredicates(source) {
	const helpers = codeBlocks(source, helperOpener, '}');
	const tests = codeBlocks(source, testOpener, '});');
	const sharedBodies = repeatedKeys(helpers.map((helper) => ({ key: helper.blanked, label: `${helper.name} (line ${helper.line})` })));
	const inlineLookups = repeatedKeys(
		tests.flatMap((block) => [...block.blanked.matchAll(markdownSectionLineLookup)].map((match) => ({ key: match.groups.args, label: block.line }))),
	);
	const inlinePredicates = repeatedKeys(
		tests.flatMap((block) =>
			[...block.shape.matchAll(startsWithLinePredicate)].map((match) => ({ key: block.literals[Number(match.groups.literal)], label: block.line })),
		),
	);
	return [
		...sharedBodies.map(([, names]) => `helpers ${names.join(', ')} share one body`),
		...inlineLookups.map(
			([args, lines]) => `lookup markdownSection(${args}).split(LIT).find(startsWith(LIT)) inline in the tests at lines ${lines.join(', ')}`,
		),
		...inlinePredicates.map(([literal, lines]) => `predicate .find(startsWith(${literal})) inline in the tests at lines ${lines.join(', ')}`),
	];
}

test('pasted predicates: no two top-level helpers of this file share a body once whitespace is dropped and string literals are blanked, no markdownSection(…).split(…).find(startsWith) lookup is inlined in two tests with its literals blanked, and no .find(startsWith) predicate is inlined in two tests with the same literal', () => {
	const source = readFileSync(fileURLToPath(import.meta.url), 'utf8');
	const helperNames = codeBlocks(source, helperOpener, '}').map((helper) => helper.name);
	assert.ok(helperNames.includes('resumeRow') && helperNames.includes('findPastedPredicates'), 'the check no longer parses the helpers of this file');
	assert.ok(
		codeBlocks(source, testOpener, '});').some((block) => block.blanked.includes('resumeRow(LIT)')),
		'the check no longer parses the tests of this file',
	);
	const pasted = findPastedPredicates(source);
	assert.deepEqual(pasted, [], `pasted predicates in scripts/harness/rule-exceptions.test.mjs:\n${pasted.join('\n')}`);
});

test('the pasted-predicate check reports two helpers sharing a body, a markdownSection lookup inlined in two tests and a startsWith predicate inlined in two tests, and nothing repeated inside one test', () => {
	const planted = [
		'function archiveRow() {',
		"\tconst row = markdownSection(skill(), 'Resume')",
		"\t\t.split('\\n')",
		"\t\t.find((line) => line.startsWith('| Archive |'));",
		"\tassert.ok(row, 'Resume lost its Archive row');",
		'\treturn row;',
		'}',
		'',
		'function commentsRow() {',
		"\tconst row = markdownSection(skill(), 'Resume').split('\\n').find((line) => line.startsWith('| Comments |'));",
		'\tassert.ok(row, "Resume lost its Comments row");',
		'\treturn row;',
		'}',
		'',
		'function sectionOf(name) {',
		'\treturn markdownSection(skill(), name);',
		'}',
		'',
		"test('first', () => {",
		"\tconst step = lens.split('\\n').find((line) => line.startsWith('5. **Conformance**'));",
		"\tconst body = markdownSection(skill(), 'Pull request').split('\\n').find((line) => line.startsWith('- PR body'));",
		'});',
		'',
		'for (const name of names) {',
		"\ttest('second', () => {",
		"\t\tconst step = lens.split('\\n').find((candidate) => candidate.startsWith('5. **Conformance**'));",
		"\t\tconst row = markdownSection(skill(), 'Resume')",
		"\t\t\t.split('\\n')",
		"\t\t\t.find((line) => line.startsWith('| Comments |'));",
		'\t});',
		'}',
		'',
		"test('third', () => {",
		"\tconst step = lens.split('\\n').find((line) => line.startsWith('6. **Other**'));",
		"\tconst again = lens.split('\\n').find((line) => line.startsWith('6. **Other**'));",
		'});',
	].join('\n');
	assert.deepEqual(findPastedPredicates(planted), [
		'helpers archiveRow (line 1), commentsRow (line 9) share one body',
		'lookup markdownSection(skill(),LIT).split(LIT).find(startsWith(LIT)) inline in the tests at lines 19, 25',
		"predicate .find(startsWith('5. **Conformance**')) inline in the tests at lines 19, 25",
	]);
});
