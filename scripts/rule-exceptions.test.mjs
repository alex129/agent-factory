import assert from 'node:assert/strict';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { HARNESS_ENVIRONMENT, PROCESS_SKILLS, PROJECT_BLOCK_RENDERERS, renderEnvironmentConfigBlock } from './build.mjs';
import { loadProjectBinding, PROJECT_BINDING_FILE, renderProjectBlocks, renderProjectTokens, resolveProjectKey } from './project-binding.mjs';
import { aggregate } from './run-metrics.mjs';

const repoRoot = process.env.RULE_EXCEPTIONS_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const projectPassSource =
	/(?:^|\/)(harness\/(?:roles\/(?:modes\/[^/]+\/)?[^/]+|instructions|rules\/[^/]+)\.md|\.agents\/skills\/([^/]+)\/SKILL\.md)$/;

const projectTokenSpan = /\{\{project(?:-block)?:[^}]*\}\}/g;

const bindingsByRoot = new Map();

function bindingFor(root) {
	const owner = existsSync(join(root, PROJECT_BINDING_FILE)) ? root : repoRoot;
	if (!bindingsByRoot.has(owner)) bindingsByRoot.set(owner, loadProjectBinding(owner));
	return bindingsByRoot.get(owner);
}

function projectPassFile(absolutePath) {
	const match = absolutePath.match(projectPassSource);
	if (match === null) return null;
	if (match[2] !== undefined && !PROCESS_SKILLS.includes(match[2])) return null;
	return { root: absolutePath.slice(0, absolutePath.length - match[1].length), file: match[1] };
}

function readSourceText(absolutePath, encoding) {
	const text = readFileSync(absolutePath, encoding);
	const source = projectPassFile(absolutePath);
	if (source === null || !text.includes('{{project')) return text;
	const binding = bindingFor(source.root);
	return renderProjectTokens(renderProjectBlocks(text, binding, PROJECT_BLOCK_RENDERERS, source.file), binding, source.file);
}

function roleText(path) {
	return readFileSync(join(repoRoot, path), 'utf8').replace(projectTokenSpan, '');
}

function repoText(path) {
	return readFileSync(join(repoRoot, path), 'utf8');
}

const sourceGlobs = [
	{ dir: 'harness/roles', match: (name) => name.endsWith('.md') },
	{ dir: 'harness/roles/modes', match: (name) => name.endsWith('.md'), recursive: true },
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

const leaderRolePath = 'harness/roles/leader.md';

const curatorRolePath = 'harness/roles/curator.md';

const testWriterRolePath = 'harness/roles/test-writer.md';

function leaderRole() {
	return readSourceText(join(repoRoot, leaderRolePath), 'utf8');
}

function leaderRoleSource() {
	return readFileSync(join(repoRoot, leaderRolePath), 'utf8');
}

function curatorRole() {
	return readSourceText(join(repoRoot, curatorRolePath), 'utf8');
}

function testWriterRole() {
	return readSourceText(join(repoRoot, testWriterRolePath), 'utf8');
}

const implementerRolePath = 'harness/roles/implementer.md';

function implementerRole() {
	return readSourceText(join(repoRoot, implementerRolePath), 'utf8');
}

function modeSourceText(path) {
	return `\n${readSourceText(join(repoRoot, path), 'utf8')}`;
}

const implementerArtifactModePath = 'harness/roles/modes/implementer/artifact.md';

function implementerArtifactMode() {
	return modeSourceText(implementerArtifactModePath);
}

const testWriterRedModePath = 'harness/roles/modes/test-writer/red.md';

function testWriterRedMode() {
	return modeSourceText(testWriterRedModePath);
}

const testWriterFixModePath = 'harness/roles/modes/test-writer/fix.md';

function testWriterFixMode() {
	return modeSourceText(testWriterFixModePath);
}

const reviewCoreDeltaModePath = 'harness/roles/modes/review-core/delta.md';

const reviewCoreRolePath = 'harness/roles/review-core.md';

function reviewCoreRole() {
	return readSourceText(join(repoRoot, reviewCoreRolePath), 'utf8');
}

const harnessReadmePath = 'docs/harness/README.md';

function harnessReadme() {
	return readSourceText(join(repoRoot, harnessReadmePath), 'utf8');
}

const epicRoutinePath = '.claude/routines/epic-task-implementer.md';

function epicRoutine() {
	return readSourceText(join(repoRoot, epicRoutinePath), 'utf8');
}

const nightlyRoutinePath = '.claude/routines/nightly-repair.md';

function nightlyRoutine() {
	return readSourceText(join(repoRoot, nightlyRoutinePath), 'utf8');
}

const taskSkillPath = '.agents/skills/task/SKILL.md';

function taskSkill() {
	return readSourceText(join(repoRoot, taskSkillPath), 'utf8');
}

const proposerProcedureSkillPath = '.agents/skills/proposer-routine-procedure/SKILL.md';

function proposerProcedureSkill() {
	return readSourceText(join(repoRoot, proposerProcedureSkillPath), 'utf8');
}

const exploreSkillPath = '.agents/skills/openspec-explore/SKILL.md';

function exploreSkill() {
	return readSourceText(join(repoRoot, exploreSkillPath), 'utf8');
}

const codeReviewSkillPath = '.agents/skills/code-review-pr/SKILL.md';

function codeReviewSkill() {
	return readSourceText(join(repoRoot, codeReviewSkillPath), 'utf8');
}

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
		owners: [reviewCoreDeltaModePath],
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
			/sized by effort, never by file count|A [Ff]ollow-up is exactly one of|persisted data \(schema[,/] ?migration\) or a public API contract|persisted-data or public-API change/,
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
		owners: ['harness/roles/leader.md', '.agents/skills/code-review-pr/SKILL.md'],
	},
	{
		name: 'Post-approval round cap',
		signature: /A post-approval round is \*\*not\*\* a re-review round|never takes `--previous` from the block/,
		owners: ['harness/roles/leader.md'],
	},
	{
		name: 'Behaviour claims pinned with an exact-output test',
		signature: /never a looser match|`Claim not testable: /,
		owners: [testWriterFixModePath],
	},
	{
		name: 'Delivery procedure',
		signature: /at most 3 fix-and-push rounds/,
		owners: [deliverPrSkillPath],
	},
	{
		name: 'Autonomous re-plan bounds',
		signature: /\bone amendment per run\b|\bat most one amendment\b/,
		owners: ['harness/roles/leader.md'],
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
	return readSourceText(join(root, file), 'utf8')
		.split('\n')
		.some((line) => rule.statement.test(line));
}

function findOffenders(root, rule, files) {
	const offenders = [];
	for (const file of files) {
		const content = readSourceText(join(root, file), 'utf8');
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
		writeFileSync(join(root, 'harness/roles/modes/nested/plain.md'), 'plain\n');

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
		const core = reviewCoreRole();
		const reviewer = readSourceText(join(repoRoot, 'harness/roles/reviewer.md'), 'utf8');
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
			assert.ok(rule.signature.test(readSourceText(join(repoRoot, owner), 'utf8')), `owner ${owner} no longer states ${rule.name}`);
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
	const offenders = ownershipFiles.filter((file) => removedAuditCommit.test(readSourceText(join(repoRoot, file), 'utf8')));
	assert.deepEqual(offenders, [], `the audit commit is gone but is still named at:\n${offenders.join('\n')}`);
});

test('the audit skill states the light audit: one reviewer pass, one fix batch, two contexts', () => {
	const skill = readSourceText(join(repoRoot, skillOwner), 'utf8');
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
	const leader = leaderRole();
	return sliceBetween(leader, /^3\.6\. /m, /^\d+(?:\.\d+)?\. /m, 'leader step 3.6');
}

test('the audit skill runs the reviewer pass for a skip_specs change whatever its size and context', () => {
	const skill = readSourceText(join(repoRoot, skillOwner), 'utf8');
	const step = sliceBetween(skill, /^### 3\. Step B/m, /^### /m, 'audit step 3 (Step B)');
	const decision = step.slice(0, step.indexOf('Build one context digest'));
	assert.match(decision, /skip_specs/, 'the step deciding when the reviewer pass runs does not name skip_specs changes');
	const skipSentence = decision.split('\n').find((line) => /^Skip this step/.test(line));
	if (skipSentence) assert.match(skipSentence, /skip_specs/, 'the size-S skip sentence does not exclude skip_specs changes');
});

test('every step-3.6 bullet the task skill quotes exists in leader step 3.6 and the task skill names no review freshness check', () => {
	const task = taskSkill();
	const quoted = [...task.matchAll(/"Never skipped: ([^"]+)"/g)].map((match) => match[1]);
	assert.ok(quoted.length > 0, 'the task skill quotes no "Never skipped" bullet of step 3.6');
	const bullets = [...leaderStepThreeSix().matchAll(/\*\*Never skipped: ([^*]+?)\.?\*\*/g)].map((match) => match[1]);
	const missing = quoted.filter((name) => !bullets.includes(name));
	assert.deepEqual(missing, [], `the task skill quotes step-3.6 bullets that do not exist: ${missing.join(' | ')}`);
	assert.doesNotMatch(task, /review freshness check|Freshness Check/i);
});

test('the task skill bootstrap reads no review.md and reports no proposal review state', () => {
	const task = taskSkill();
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
	const epic = epicRoutine();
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
		const skill = '.agents/skills/code-review-pr/SKILL.md';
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
	writeFileSync(join(root, 'harness/roles/modes/plain.md'), 'plain\n');
	writeFileSync(join(root, 'docs/harness/README.md'), 'plain\n');
	for (const routine of routines) writeFileSync(join(root, routine), 'plain\n');
	mkdirSync(join(root, dirname(owner)), { recursive: true });
	writeFileSync(join(root, owner), ownerText);
	return collectSourceFiles(root, ownershipGlobs);
}

function deliverPrSkill() {
	assert.ok(existsSync(join(repoRoot, deliverPrSkillPath)), `${deliverPrSkillPath} does not exist`);
	return readSourceText(join(repoRoot, deliverPrSkillPath), 'utf8');
}

test('the deliver-pr skill exists, is never invoked by the model on its own and is listed in the leader skills', () => {
	const skill = deliverPrSkill();
	const frontmatter = skill.match(/^---\n([\s\S]*?)\n---/);
	assert.ok(frontmatter, 'the deliver-pr skill has no frontmatter');
	assert.match(frontmatter[1], /^disable-model-invocation: true$/m);
	const roles = readSourceText(join(repoRoot, 'harness/roles.yaml'), 'utf8');
	const leaderStart = roles.indexOf('\n  leader:');
	assert.notEqual(leaderStart, -1, 'roles.yaml lost its leader role');
	const leaderEnd = roles.indexOf('\n  implementer:', leaderStart);
	const leaderRoleEntry = roles.slice(leaderStart, leaderEnd === -1 ? undefined : leaderEnd);
	assert.match(leaderRoleEntry, /^\s+- deliver-pr$/m, 'the leader skills do not list deliver-pr');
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
	const nightly = nightlyRoutine();
	assert.ok(nightly.includes('actions/workflows/preflight.yml/dispatches'), 'the nightly routine lost its Preflight dispatch call');
	assert.doesNotMatch(nightly, rule.signature);
	assert.equal(rule.signature.test('actions/workflows/preflight.yml/dispatches'), false);
});

test('the epic routine takes its delivery from the deliver-pr skill by path', () => {
	const epic = epicRoutine();
	assert.ok(epic.includes('`.claude/skills/deliver-pr/SKILL.md`'), 'the epic routine does not name `.claude/skills/deliver-pr/SKILL.md` by path');
});

test('the epic routine keeps its Slack DM point, its WRAP-UP section and its never-merge prohibition', () => {
	const epic = epicRoutine();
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
	const epic = epicRoutine();
	const nightly = nightlyRoutine();
	assert.doesNotMatch(epic, rule.signature, 'the epic routine still states the Delivery procedure round cap');
	assert.ok(!epic.includes(dispatch), 'the epic routine still carries the Preflight dispatch call');
	assert.ok(deliverPrSkill().includes(dispatch), 'the deliver-pr skill does not carry the Preflight dispatch call');
	assert.ok(nightly.includes(dispatch), 'the nightly routine lost its own Preflight dispatch call');
	assert.deepEqual(findRestatements(repoRoot, rule, ownershipFiles), []);
});

test('the epic routine Phase 4 point 4 passes deliver-pr the unattended context, the Phase 3 base and the harness-wired push target and ignores the bootstrap lines', () => {
	const epic = epicRoutine();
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
	const epic = epicRoutine();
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
	const epic = epicRoutine();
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
	const epic = epicRoutine();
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
	assert.ok(
		markdownSection(leaderRoleSource(), 'Environment Config').split('\n').includes('{{project-block:environment-config}}'),
		'the leader Environment Config is no longer rendered from the project binding',
	);
	const binding = loadProjectBinding(repoRoot);
	const environments = [...binding.environments, HARNESS_ENVIRONMENT];
	assert.deepEqual(
		environments.filter((environment) => environment.skills.some((topic) => topic.names.includes('deliver-pr'))).map((environment) => environment.id),
		[],
	);
	const rows = renderEnvironmentConfigBlock(binding)
		.split('\n')
		.filter((line) => line.startsWith('|'));
	assert.equal(rows.length, environments.length + 2, 'the Environment Config table lost a row of an environment');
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
		'a fix is sized by effort, never by file count;\n',
		'A Follow-up is exactly one of: a change to what a spec requires, a new capability, or a risk a person has to accept.\n',
		'A follow-up is exactly one of: a change to what a spec requires, a new capability, or a risk a person has to accept.\n',
		'it changes persisted data (schema, migration) or a public API contract the tasks did not ask for;\n',
		'it changes persisted data (schema/migration) or a public API contract the issue did not ask for;\n',
		'out of hand by a hard signal (unrequested persisted-data or public-API change, size L or more);\n',
	];
	assert.doesNotMatch('it spreads over roughly 10+ files or 2+ features/domains the issue does not touch;\n', rule.signature);
	for (const form of forms) {
		const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
		try {
			const files = plantOwnedRuleTree(root, owner, '- a fix is sized by effort, never by file count;\n', [epic]);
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
	const leader = leaderRole();
	assert.ok(leader.includes('sized by effort, never by file count'), 'leader.md does not state the effort sizing of the step-9 hard signal');
	assert.ok(leader.includes('A Follow-up is exactly one of'), 'leader.md does not state what a Follow-up is exactly one of');
	assert.match(leader, rule.signature);
	const epic = epicRoutine();
	const doubt = epic.split('\n').find((line) => line.includes('**A genuine doubt**'));
	assert.ok(doubt, 'the epic routine lost its genuine-doubt point');
	assert.match(doubt, /a public API, persisted data/);
	assert.doesNotMatch(doubt, rule.signature);
	assert.deepEqual(findRestatements(repoRoot, rule, ownershipFiles), []);
});

const leaderFollowUpsBullet = ['harness/roles/leader.md', '    - **Follow-ups**', 'step 10 lost its Follow-ups bullet'];

const readmeFollowUpsAfterMerge = [
	'docs/harness/README.md',
	'**Follow-ups after the merge.**',
	'the harness README has no "Follow-ups after the merge." paragraph',
];

const followUpTrackerPath = '.claude/routines/follow-up-tracker.md';

function followUpTracker() {
	assert.ok(existsSync(join(repoRoot, followUpTrackerPath)), `${followUpTrackerPath} does not exist`);
	return readSourceText(join(repoRoot, followUpTrackerPath), 'utf8');
}

function followUpTrackerAnswers() {
	return sliceBetween(followUpTracker(), /^═══ PHASE 3\b/m, /^═══ PHASE 4\b/m, 'the follow-up-tracker PHASE 3');
}

function followUpTrackerClass(text, name) {
	const lines = text.split('\n');
	const start = lines.findIndex((line) => line.trimStart().startsWith(`- **${name}**`));
	assert.notEqual(start, -1, `the follow-up-tracker has no ${name} class`);
	const indent = lines[start].search(/\S/);
	const end = lines.findIndex((line, index) => index > start && (line.trim() === '' || line.search(/\S/) <= indent));
	return lines.slice(start, end === -1 ? undefined : end).join('\n');
}

function curatorReportFormat() {
	return sliceBetween(curatorRole(), /^## Report Format$/m, /^## Hard Boundaries$/m, 'the curator Report Format');
}

function prDeliveryFollowUpRequirement() {
	return sliceBetween(
		readSourceText(join(repoRoot, 'openspec/specs/pr-delivery/spec.md'), 'utf8'),
		/^### Requirement: Unanswered follow-ups become Linear issues after the merge$/m,
		/^#### Scenario: /m,
		'the pr-delivery follow-up-tracker requirement',
	);
}

test('leader step 9 sizes a fix by effort, never by file count, and a mechanical many-file change is size M', () => {
	const step = leaderNumberedStep(9);
	assert.ok(step.includes('sized by effort, never by file count'), 'step 9 does not size a fix by effort');
	assert.ok(step.includes('is size M whatever the number of files'), 'step 9 does not make a mechanical many-file change size M');
	const leader = leaderRole();
	assert.ok(!leader.includes('roughly 10+ files'), 'leader.md still sizes a fix by its 10+ files');
});

test('leader step 9 makes a guardrail that only adds itself fixable and one touching other features out of hand', () => {
	const step = leaderNumberedStep(9);
	const start = step.indexOf('**Guardrails are fixable.**');
	assert.notEqual(start, -1, 'step 9 has no "Guardrails are fixable." paragraph');
	const paragraph = step.slice(start).split('\n\n')[0];
	assert.ok(paragraph.includes('only adds the guardrail'), 'the guardrails paragraph does not limit it to adding the guardrail');
	assert.ok(
		paragraph.includes("other features' code"),
		"the guardrails paragraph does not keep a guardrail changing other features' code out of hand",
	);
	assert.ok(
		paragraph.includes('size L'),
		"the guardrails paragraph does not make a guardrail changing other features' code size L, out of hand by that hard signal",
	);
});

test('leader step 9 makes a bug in an existing contract the block touches fixable', () => {
	assert.ok(leaderNumberedStep(9).includes('bug in an existing contract'), 'step 9 does not make a bug in an existing contract fixable');
});

test('leader step 9 states the four kinds a Follow-up is exactly one of and step 10 names them', () => {
	const sentence = sentencesOf(leaderNumberedStep(9)).find((candidate) => candidate.includes('A Follow-up is exactly one of:'));
	assert.ok(sentence, 'step 9 does not state what a Follow-up is exactly one of');
	const kinds = sentence.slice(sentence.indexOf('A Follow-up is exactly one of:'));
	for (const kind of ['what a spec requires', 'persisted data', 'new capability', 'risk']) {
		assert.ok(kinds.includes(kind), `the Follow-up kinds sentence does not name "${kind}"`);
	}
	const bullet = sourceLine(...leaderFollowUpsBullet);
	for (const kind of [/what a spec requires/, /persisted data/i, /new capability/i, /\brisk\b/i]) {
		assert.match(bullet, kind, `the step 10 Follow-ups bullet does not name ${kind}`);
	}
});

test('should implement no curator guardrail in the run when leader step 9.5 reads the curation report Guardrails', () => {
	const step = leaderNumberedStep('9\\.5');
	assert.ok(step.includes('`### Guardrails`'), 'step 9.5 does not read the curation report `### Guardrails`');
	assert.ok(!step.includes('is implemented in this run'), 'step 9.5 still implements the size S or M curator guardrails in the run');
	assert.ok(!leaderRole().includes('{change}_guardrails'), 'the leader still runs a `{change}_guardrails` curator guardrail round');
	const queued = sentenceWithAll(step, [/`guardrail`/, /\bqueue/i, /\bS or M\b/]);
	assert.ok(queued, 'step 9.5 does not leave the size S or M curator guardrails to the queue file as `guardrail` entries');
	const followUp = sentenceWithAll(step, [/\bguardrail/, /size L/, /Follow-up/]);
	assert.ok(followUp, 'step 9.5 no longer makes a size-L curator guardrail a Follow-up');
});

test('the Follow-up Decide line is identical in leader step 10 and deliver-pr Comments and names no hacer nada and the follow-up-tracker', () => {
	const decideLine = (text) => {
		const line = text.split('\n').find((candidate) => candidate.trim().startsWith('Decide:'));
		assert.ok(line, 'the Follow-up shape lost its Decide line');
		return line.trim();
	};
	const leaderDecide = decideLine(leaderNumberedStep(10));
	const skillDecide = decideLine(markdownSection(deliverPrSkill(), 'Comments'));
	assert.equal(leaderDecide, skillDecide, 'the Decide line differs between leader step 10 and deliver-pr Comments');
	for (const decide of [leaderDecide, skillDecide]) {
		assert.ok(decide.includes('«no hacer nada»'), 'the Decide line does not offer «no hacer nada»');
		assert.ok(decide.includes('follow-up-tracker'), 'the Decide line does not name the follow-up-tracker routine');
		assert.ok(!decide.includes(', o crea la issue.'), 'the Decide line still asks the reviewer to create the issue');
	}
});

test('the curator takes the valid destination of a learning the block modified from curate-learnings and never restates it', () => {
	const curator = curatorRole();
	assert.ok(!curator.includes('is still a valid destination'), 'curator.md restates the valid-destination rule curate-learnings owns');
	const pointer = sentencesOf(curator).find((sentence) => sentence.includes('modified') && sentence.includes('`curate-learnings`'));
	assert.ok(pointer, 'curator.md does not point to curate-learnings for a destination the block modified');
	assert.ok(
		!curator.includes("never propose a destination file that appears in the block's changed-file list"),
		'curator.md still skips a destination the block modified',
	);
	assert.ok(!curator.includes('Propose a destination file the block itself modified'), 'curator.md still forbids a destination the block modified');
	const skill = readSourceText(join(repoRoot, '.agents/skills/curate-learnings/SKILL.md'), 'utf8');
	assert.ok(
		skill.includes('the queuing pull request itself modified'),
		'curate-learnings does not accept a destination the queuing pull request modified',
	);
	const leader = leaderRole();
	assert.ok(!leader.includes('never proposes a destination file'), 'the leader Curator Template still forbids a destination the block modified');
});

test('the curator lists mechanizable and harness learnings under Guardrails, never as Follow-ups', () => {
	const curator = curatorRole();
	assert.ok(
		markdownSection(curator, 'Protocol').includes('### Guardrails'),
		'the curator protocol does not list mechanizable rules under ### Guardrails',
	);
	assert.ok(curatorReportFormat().includes('### Guardrails'), 'the curation report format has no ### Guardrails section');
	assert.doesNotMatch(curator, /^### Follow-ups$/m, 'the curation report format still has a ### Follow-ups section');
	assert.ok(!curator.includes('a learning about the harness itself is a Follow-up only'), 'curator.md still makes a harness learning a Follow-up');
	const skill = readSourceText(join(repoRoot, '.agents/skills/curate-learnings/SKILL.md'), 'utf8');
	const entry = markdownSection(skill, 'Writing a Queue Entry');
	assert.ok(entry.includes('`### Guardrails`'), 'Writing a Queue Entry does not name the curation report ### Guardrails');
	assert.ok(!entry.includes('Never queue a rule about the harness itself'), 'Writing a Queue Entry still forbids queuing a rule about the harness');
});

test('the follow-up-tracker routine turns every unanswered follow-up of a merged PR into one Linear issue', () => {
	const routine = followUpTracker();
	const frontmatter = routine.match(/^---\n([\s\S]*?)\n---\n/);
	assert.ok(frontmatter, 'the follow-up-tracker routine has no frontmatter');
	for (const key of [/^title: /m, /^model: /m, /^environment: /m]) assert.match(frontmatter[1], key);
	assert.match(frontmatter[1], /^repo: fluxput\/fluxput-app$/m);
	assert.match(frontmatter[1], /^triggers:\n\s+- schedule: /m);
	assert.match(frontmatter[1], /^connectors: \[[^\]]*\bLinear\b[^\]]*\]$/m);
	const body = routine.slice(frontmatter[0].length);
	for (const phrase of ['## Follow-ups pendientes de tu revisión', '«no hacer nada»', '<!-- follow-up-tracker -->']) {
		assert.ok(body.includes(phrase), `the follow-up-tracker routine does not state "${phrase}"`);
	}
	const handMaintained = sourceLine('docs/harness/README.md', 'Hand-maintained, not generated:', 'the harness README lost its hand-maintained list');
	assert.ok(handMaintained.includes('`follow-up-tracker.md`'), 'the harness README does not list follow-up-tracker.md as hand-maintained');
});

test('the follow-up-tracker routine creates exactly one Linear issue per unanswered entry, linked to the pull request with a link attachment', () => {
	const routine = followUpTracker();
	const toTrack = followUpTrackerClass(routine, 'To track');
	assert.ok(toTrack.includes('unanswered'), 'the To track class does not cover an unanswered entry');
	assert.ok(toTrack.includes('One issue.'), 'the To track class does not give an unanswered entry one issue');
	const create = sliceBetween(routine, /^═══ PHASE 4\b/m, /^═══ PHASE 5\b/m, 'the follow-up-tracker PHASE 4');
	const step = sentencesOf(create).find((sentence) => sentence.includes('create exactly one Linear issue for the entry'));
	assert.ok(step, 'PHASE 4 does not create exactly one Linear issue per entry');
	assert.ok(step.includes('`save_issue`'), 'PHASE 4 does not create the issue with save_issue');
	const attachment = sentencesOf(create).find((sentence) => sentence.includes('`create_attachment`'));
	assert.ok(attachment, 'PHASE 4 does not attach the pull request to the issue');
	assert.ok(attachment.includes('link attachment'), 'PHASE 4 does not link the pull request as a link attachment');
	assert.ok(attachment.includes('the pull request URL'), 'PHASE 4 does not attach the pull request URL');
});

test('leader step 9 sizes as L a fix or a guardrail rule that changes features the block does not touch and makes work of size L a Follow-up', () => {
	const step = leaderNumberedStep(9);
	const sentence = sentencesOf(step).find((candidate) => candidate.includes('size L means'));
	assert.ok(sentence, 'step 9 does not say what size L means');
	const meaning = sentence.slice(sentence.indexOf('size L means'));
	assert.ok(meaning.includes("a guardrail's rule"), "step 9 size L does not cover a guardrail's rule");
	assert.ok(meaning.includes('features or domains the block does not touch'), 'step 9 does not tie size L to untouched features or domains');
	assert.ok(meaning.includes('behaviour-preserving mechanical pattern'), 'step 9 size L does not exclude a behaviour-preserving mechanical pattern');
	assert.ok(!step.includes('so it is a change to what a spec requires'), 'step 9 still maps size L to a change to what a spec requires');
	assert.ok(!step.includes('2+ features'), 'step 9 still sizes L by 2+ features');
	const kinds = sentencesOf(step).find((candidate) => candidate.includes('A Follow-up is exactly one of:'));
	assert.ok(kinds, 'step 9 does not state what a Follow-up is exactly one of');
	assert.ok(kinds.includes('work of size L'), 'the Follow-up kinds sentence does not name work of size L');
	assert.ok(
		!sourceLine(...leaderFollowUpsBullet).includes("larger than M or touching other features' code"),
		"the step 10 Follow-ups bullet still names a curator guardrail larger than M or touching other features' code as its own class",
	);
});

test('should resume no curator guardrail round when leader step 1 maps the reports on disk', () => {
	const step = leaderNumberedStep(1);
	assert.ok(!step.includes('_guardrails'), 'step 1 still resumes a `{change}_guardrails` curator guardrail round');
	assert.ok(!step.includes('post-approval guardrail round'), 'step 1 still resumes a post-approval guardrail round (step 12e)');
	const postApproval = sourceLine(leaderRolePath, '   - **A post-approval round (step 12)**', 'step 1 lost its post-approval round resume line');
	assert.ok(!/guardrail/i.test(postApproval), 'the post-approval round resume line still names a guardrail round');
});

test('should commit a post-approval round with a new seal and start no further round for its curator guardrails when step 12 ends it APPROVED', () => {
	const step = leaderStepTwelve();
	const sentences = sentencesOf(step);
	const launch = sentences.findIndex((sentence) => sentence.includes('Launch the curator'));
	const seal = sentences.findIndex((sentence) => sentence.includes('commit with a new seal'));
	assert.ok(launch !== -1 && seal !== -1 && launch <= seal, 'step 12 does not launch the curator and then commit the round with a new seal');
	assert.ok(
		!step.includes('`{change}_pa{N+1}`'),
		'step 12 still makes the curator guardrails of a post-approval round the next round `{change}_pa{N+1}`',
	);
	assert.ok(!step.includes('_guardrails.md'), 'step 12 still launches guardrail batches with `_guardrails` reports');
	assert.ok(
		!sentences.some((sentence) => /\bguardrail/.test(sentence) && /becomes a harness issue/.test(sentence)),
		'step 12 still turns a curator guardrail of a post-approval curation into a harness issue',
	);
});

test('the curator receives no changed-file list from its Inputs or the leader Curator Template', () => {
	const curator = curatorRole();
	assert.ok(!markdownSection(curator, 'Inputs').includes('changed-file list'), 'curator.md Inputs still lists the changed-file list');
	const leader = leaderRole();
	const template = sliceBetween(leader, /^### Curator Template/m, /^### Revert-Planner Template/m, 'the leader Curator Template');
	assert.ok(!template.includes('changed-file list'), 'the leader Curator Template still passes the changed-file list');
});

test('the agent-pipeline-protocol spec sizes as L a change to features the block does not touch and makes a size-L curator guardrail a Follow-up', () => {
	const spec = readSourceText(join(repoRoot, 'openspec/specs/agent-pipeline-protocol/spec.md'), 'utf8');
	assert.ok(!spec.includes('two or more features'), 'the spec still sizes L by two or more features');
	assert.ok(!spec.includes('A curator guardrail larger than M'), 'the spec still makes a curator guardrail larger than M a class of its own');
	assert.ok(spec.includes('work of size L'), 'the spec Follow-up kinds do not name work of size L');
	const scenario = sliceBetween(spec, /^#### Scenario: Out-of-hand finding$/m, /^#### /m, 'the Out-of-hand finding scenario');
	assert.ok(scenario.includes('the block does not touch'), 'the Out-of-hand finding scenario does not name features the block does not touch');
});

test('deliver-pr marks every comment the delivery posts with <!-- claude-delivery -->', () => {
	const comments = markdownSection(deliverPrSkill(), 'Comments');
	const marker = sentencesOf(comments).find((sentence) => sentence.includes('`<!-- claude-delivery -->`'));
	assert.ok(marker, 'deliver-pr Comments does not mark the delivery comments with <!-- claude-delivery -->');
	assert.ok(marker.includes('own line'), 'the <!-- claude-delivery --> marker does not go on its own line');
});

test('deliver-pr replies to an implemented follow-up stating that follow-up N is implemented, naming the commit and carrying <!-- claude-delivery -->', () => {
	const skill = deliverPrSkill();
	const reply = sentencesOf(markdownSection(skill, 'Review comments in later turns')).find((sentence) =>
		sentence.includes('stating that follow-up N is implemented'),
	);
	assert.ok(reply, 'Review comments in later turns does not reply to an implemented follow-up stating that follow-up N is implemented');
	assert.ok(reply.includes("in that follow-up's comment"), "the implemented follow-up reply does not go in that follow-up's comment");
	assert.ok(reply.includes('naming the commit'), 'the implemented follow-up reply does not name the commit');
	const marker = sentencesOf(markdownSection(skill, 'Comments')).find((sentence) => sentence.includes('`<!-- claude-delivery -->`'));
	assert.ok(marker, 'deliver-pr Comments does not mark the delivery comments with <!-- claude-delivery -->');
	assert.ok(
		marker.includes('every reply under Review comments in later turns'),
		'the <!-- claude-delivery --> marker does not cover the replies under Review comments in later turns',
	);
});

test('the follow-up-tracker never counts a delivery, routine or Claude-attributed comment or an inline review comment as an answer', () => {
	const answers = followUpTrackerAnswers();
	for (const exclusion of [
		'<!-- claude-delivery -->',
		'<!-- claude-routine -->',
		'<!-- follow-up-tracker -->',
		'Generated by [Claude Code]',
		'Generated with [Claude Code]',
		'Bot',
	]) {
		assert.ok(answers.includes(exclusion), `PHASE 3 does not exclude a comment carrying "${exclusion}" from the answers`);
	}
	const inline = sentencesOf(answers).find((sentence) => sentence.includes('inline review comment'));
	assert.ok(inline, 'PHASE 3 does not rule out inline review comments as answers');
	assert.match(inline, /\b(never|not)\b/, 'PHASE 3 does not rule out inline review comments as answers');
});

test('the follow-up-tracker declines an entry only by name or «no hacer nada», counts «implementa» only when the delivery implemented it and lets the latest answer win', () => {
	const answers = followUpTrackerAnswers();
	const declined = followUpTrackerClass(answers, 'Declined');
	assert.ok(declined.includes('«no hacer nada»'), 'the Declined class does not accept «no hacer nada»');
	assert.ok(!declined.includes('«no hace falta»'), 'the Declined class still lists «no hace falta» as a decline');
	const done = followUpTrackerClass(answers, 'Done in the PR');
	assert.ok(done.includes('<!-- claude-delivery -->'), 'Done in the PR does not require a delivery reply stating it was implemented');
	assert.ok(done.includes('commit'), 'Done in the PR does not accept a commit stating it was implemented');
	assert.match(answers, /\blatest\b[^.]*answer[^.]*wins/, 'PHASE 3 does not let the latest answer on an entry win');
});

test('the follow-up-tracker, the README and the pr-delivery spec share one answer grammar with «crea la issue» as a Decide phrase and «hazlos todos» naming every entry', () => {
	const decidePhrases = ['«implementa el follow-up N»', '«no hacer nada»', '«crea la issue»'];
	const everyEntry = ['«implementa todos los follow-ups»', '«hazlos todos»'];
	const answers = followUpTrackerAnswers();
	const sentences = sentencesOf(answers);
	const decide = sentences.find((sentence) => sentence.includes('`Decide:` phrases'));
	assert.ok(decide, 'PHASE 3 does not name the Decide phrases as answers');
	for (const phrase of decidePhrases) {
		assert.ok(decide.includes(phrase), `PHASE 3 does not count ${phrase} as a Decide phrase`);
	}
	assert.ok(!answers.includes('(«implementa el follow-up N», «no hacer nada»)'), 'PHASE 3 still limits the entry-less answers to two Decide phrases');
	const all = sentences.find((sentence) => everyEntry.every((phrase) => sentence.includes(phrase)));
	assert.ok(all, 'PHASE 3 does not let «implementa todos los follow-ups» and «hazlos todos» name every entry');
	assert.ok(all.includes('every entry'), 'PHASE 3 does not let «implementa todos los follow-ups» and «hazlos todos» name every entry');
	const override = sentences.find((sentence) => sentence.includes('bare «crea la issue»'));
	assert.ok(override, 'PHASE 3 does not let a bare «crea la issue» after «no hacer nada» win on a single-entry pull request');
	const overrideClause = override.split(/[:;]|, and /).find((clause) => clause.includes('bare «crea la issue»'));
	assert.ok(overrideClause, 'PHASE 3 has no clause naming a bare «crea la issue»');
	assert.ok(overrideClause.includes('«no hacer nada»'), 'the bare «crea la issue» clause does not follow a «no hacer nada»');
	assert.ok(overrideClause.includes('**To track**'), 'a bare «crea la issue» after «no hacer nada» is not To track');
	assert.ok(!overrideClause.includes('**Declined**'), 'a bare «crea la issue» after «no hacer nada» is still Declined');
	const readme = sourceLine(...readmeFollowUpsAfterMerge);
	const spec = prDeliveryFollowUpRequirement();
	for (const [source, text] of [
		['the harness README', readme],
		['the pr-delivery spec', spec],
	]) {
		for (const phrase of [...decidePhrases, '«hazlos todos»']) {
			assert.ok(text.includes(phrase), `${source} does not name ${phrase} in the follow-up answer grammar`);
		}
		assert.ok(text.includes('single entry'), `${source} does not apply an answer naming no entry only to a single-entry comment`);
	}
});

test('the follow-up-tracker counts an answer only after the Follow-ups comment holding the entry and judges an entry-less Decide phrase against the most recent single-entry Follow-ups comment before it', () => {
	const answers = followUpTrackerAnswers();
	const sentences = sentencesOf(answers);
	const answer = sentences.find((sentence) => sentence.startsWith('A human answer is'));
	assert.ok(answer, 'PHASE 3 point 3 does not define a human answer');
	assert.ok(
		answer.includes('after the Follow-ups comment that holds the entry'),
		'PHASE 3 counts an answer posted before the Follow-ups comment that holds the entry',
	);
	const entryLess = sentences.find((sentence) => sentence.includes('most recent'));
	assert.ok(entryLess, 'PHASE 3 does not judge an entry-less Decide phrase against the most recent Follow-ups comment');
	assert.match(
		entryLess,
		/names no entry|naming no entry|without an entry/,
		'the most recent Follow-ups comment rule is not about a Decide phrase naming no entry',
	);
	assert.ok(entryLess.includes('single entry'), 'PHASE 3 applies an entry-less Decide phrase to a Follow-ups comment with several entries');
	assert.match(entryLess, /\bbefore\b/, 'PHASE 3 does not judge an entry-less Decide phrase against the Follow-ups comments posted before it');
	assert.ok(
		!answers.replace(/\s+/g, ' ').includes('the pull request has no other Follow-ups comment'),
		'PHASE 3 still drops an entry-less answer once another Follow-ups comment is posted',
	);
});

test('the harness README judges an entry-less Decide phrase against the most recent single-entry Follow-ups comment posted before it', () => {
	const readme = sourceLine(...readmeFollowUpsAfterMerge);
	assert.ok(
		!readme.includes('a phrase naming no entry answers only a Follow-ups comment with a single entry'),
		'the README still states the looser entry-less rule',
	);
	const clause = sentencesOf(readme).find((sentence) => sentence.includes('most recent'));
	assert.ok(clause, 'the README does not judge an entry-less Decide phrase against the most recent Follow-ups comment');
	assert.ok(clause.includes('single entry'), 'the README applies an entry-less Decide phrase to a Follow-ups comment with several entries');
	assert.match(clause, /\bbefore\b/, 'the README does not judge an entry-less Decide phrase against the Follow-ups comments posted before it');
});

test('the pr-delivery spec lets the latest explicit answer on a follow-up win', () => {
	assert.ok(
		prDeliveryFollowUpRequirement().includes('the latest explicit answer wins'),
		'the pr-delivery spec does not let the latest explicit answer win',
	);
});

test('the pr-delivery spec judges an entry-less Decide phrase when it was posted, against the most recent single-entry Follow-ups comment before it, and a later Follow-ups comment never changes an earlier answer', () => {
	const requirement = prDeliveryFollowUpRequirement();
	const clauses = sentencesOf(requirement).flatMap((sentence) => sentence.split(/;\s*/));
	const entryLess = clauses.find((clause) => clause.includes('most recent'));
	assert.ok(entryLess, 'the pr-delivery spec does not judge an entry-less Decide phrase against the most recent Follow-ups comment');
	assert.ok(entryLess.includes('naming no entry'), 'the most recent Follow-ups comment clause is not about a Decide phrase naming no entry');
	assert.ok(entryLess.includes('judged when it was posted'), 'the pr-delivery spec does not judge an entry-less Decide phrase when it was posted');
	assert.ok(entryLess.includes('posted before it'), 'the pr-delivery spec does not judge it against the Follow-ups comment posted before it');
	assert.ok(
		entryLess.includes('single entry'),
		'the pr-delivery spec applies an entry-less Decide phrase to a Follow-ups comment with several entries',
	);
	const later = clauses.find((clause) => clause.includes('a later Follow-ups comment'));
	assert.ok(later, 'the pr-delivery spec does not say what a later Follow-ups comment does to an earlier answer');
	assert.ok(
		later.includes('SHALL NOT change what an earlier answer answered'),
		'the pr-delivery spec lets a later Follow-ups comment change what an earlier answer answered',
	);
	assert.ok(
		!requirement.replace(/\s+/g, ' ').includes('Follow-ups comments hold a single entry'),
		'the pr-delivery spec still applies an entry-less answer only while the pull request Follow-ups comments hold a single entry',
	);
});

test('nightly-repair adapts the step 9.5 guardrail round and reports a size-L guardrail in its own summary', () => {
	const nightly = nightlyRoutine();
	const guardrail = sentencesOf(nightly).find((sentence) => /guardrail/i.test(sentence) && sentence.includes('size L'));
	assert.ok(guardrail, 'nightly-repair does not adapt the step 9.5 guardrail round for a size-L guardrail');
	assert.match(guardrail, /report|Slack/, 'nightly-repair does not send a size-L guardrail to its report or Slack summary');
});

test('leader Role Boundaries refuse to defer a mechanical change or a small guardrail and Error Handling lists what the polish round leaves as Not fixed (round cap) with no leftover round', () => {
	const leader = leaderRole();
	assert.ok(!leader.includes('larger than M (L)'), 'leader.md still sizes a leftover as "larger than M (L)"');
	const boundary = markdownSection(leader, 'Role Boundaries')
		.split('\n')
		.find((line) => line.startsWith('- ❌ Defer a fixable finding to Follow-ups'));
	assert.ok(boundary, 'Role Boundaries lost its line against deferring a fixable finding');
	assert.ok(boundary.includes('it spreads mechanically over many files'), 'Role Boundaries does not refuse to defer a mechanical many-file change');
	assert.ok(boundary.includes('it motivates a guardrail of size S or M'), 'Role Boundaries does not refuse to defer a small guardrail');
	assert.ok(
		boundary.includes('the curator guardrails step 9.5 leaves out'),
		'Role Boundaries does not admit the curator guardrails step 9.5 leaves out',
	);
	const handling = markdownSection(leader, 'Error Handling')
		.split('\n')
		.find((line) => line.startsWith('- If the panel returns `APPROVED` with fixable findings left'));
	assert.ok(handling, 'Error Handling lost its APPROVED-with-fixable-findings line');
	assert.ok(handling.includes('`Not fixed (round cap)`'), 'Error Handling does not list what the polish round leaves as Not fixed (round cap)');
	assert.doesNotMatch(handling, /\bleftover round\b/, 'Error Handling still runs a leftover round after the polish round');
});

test('the curation report Guardrails entry carries the check, its size and its evidence', () => {
	const curator = curatorRole();
	const lines = curatorReportFormat().split('\n');
	const heading = lines.indexOf('### Guardrails');
	assert.notEqual(heading, -1, 'the curation report format has no ### Guardrails heading');
	const entry = lines[heading + 1];
	assert.ok(entry?.startsWith('- '), 'the ### Guardrails heading has no entry line');
	for (const field of ['proposed check', 'size S/M/L', 'evidence']) {
		assert.ok(entry.includes(field), `the ### Guardrails entry does not carry "${field}"`);
	}
	const boundary = markdownSection(curator, 'Hard Boundaries')
		.split('\n')
		.find((line) => line.includes('a learning about the harness itself'));
	assert.ok(boundary, 'the curator Hard Boundaries lost the harness learning line');
	assert.ok(boundary.includes('goes under `### Guardrails` of your report'), 'a harness learning does not go under ### Guardrails');
	assert.match(boundary, /`guardrail` entr/, 'the harness learning boundary does not queue it as a `guardrail` entry');
	assert.ok(!/leader step 9\.5|step 12e|leader step 9\b/.test(boundary), 'the harness learning boundary still routes it to the leader');
});

test('deliver-pr closes a follow-up answered no hacer nada with a reply and no change', () => {
	const section = markdownSection(deliverPrSkill(), 'Review comments in later turns');
	const sentence = sentencesOf(section).find((candidate) => candidate.includes('«no hacer nada»'));
	assert.ok(sentence, 'Review comments in later turns does not handle a follow-up answered «no hacer nada»');
	assert.ok(sentence.includes('is closed with a reply'), 'a follow-up answered «no hacer nada» is not closed with a reply');
	assert.ok(sentence.includes('and no change'), 'a follow-up answered «no hacer nada» still gets a change');
});

test('the follow-up-tracker routine is idempotent, read-only and creates no issue for a decided follow-up', () => {
	const routine = followUpTracker();
	const sentences = sentencesOf(routine);
	const skip = sentences.find((sentence) => sentence.includes('every entry it already lists'));
	assert.ok(skip, 'the routine does not skip the entries its tracking comment lists');
	assert.ok(skip.includes('skipped in this run'), 'the entries the tracking comment lists are not skipped');
	const lookup = sentences.find((sentence) => sentence.includes('Before creating an issue'));
	assert.ok(lookup, 'the routine does not look for an existing issue before creating one');
	assert.ok(lookup.includes('search Linear'), 'the existing-issue lookup does not search Linear');
	assert.ok(
		sentences.some((sentence) => sentence.startsWith('When one exists, do not create another')),
		'the routine creates another issue when one already exists',
	);
	const forbidden = sliceBetween(routine, /^═══ FORBIDDEN ═══$/m, /^═══ DONE ═══$/m, 'the follow-up-tracker FORBIDDEN section');
	const forbiddenSentences = sentencesOf(forbidden);
	const writes = forbiddenSentences.find((sentence) => sentence.includes('Pushing'));
	assert.ok(writes, 'the routine does not forbid pushing');
	for (const action of ['committing', 'merging', 'closing']) {
		assert.ok(writes.includes(action), `the routine does not forbid ${action}`);
	}
	const decided = forbiddenSentences.find((sentence) => sentence.includes('Creating an issue for an entry answered'));
	assert.ok(decided, 'the routine does not forbid an issue for a decided follow-up');
	assert.ok(decided.includes('«implementa el follow-up N»'), 'the routine may create an issue for a follow-up done in the PR');
	assert.ok(decided.includes('«no hacer nada»'), 'the routine may create an issue for a follow-up answered «no hacer nada»');
	assert.ok(
		forbiddenSentences.some((sentence) =>
			sentence.includes('Creating a second issue for an entry the tracking comment lists or Linear already holds'),
		),
		'the routine does not forbid a second issue for a tracked entry',
	);
});

test('the harness README states that an unanswered follow-up becomes a Linear issue through the follow-up-tracker after the merge', () => {
	const paragraph = sourceLine(...readmeFollowUpsAfterMerge);
	assert.ok(paragraph.includes('unanswered when its pull request merges'), 'the README paragraph does not cover an unanswered follow-up');
	assert.ok(
		paragraph.includes('becomes one Linear issue linked to that pull request'),
		'the README paragraph does not make it one linked Linear issue',
	);
	assert.ok(paragraph.includes('`follow-up-tracker`'), 'the README paragraph does not name the follow-up-tracker routine');
	const none = sentencesOf(paragraph).find((sentence) => sentence.includes('creates none'));
	assert.ok(none, 'the README paragraph does not say which follow-ups create no issue');
	assert.ok(
		none.includes('«implementa el follow-up N»') && none.includes('«no hacer nada»'),
		'the README paragraph does not exempt the decided follow-ups',
	);
});

test('the harness README exempts a follow-up answered «implementa el follow-up N» only when a delivery reply or a commit states it was implemented before the merge', () => {
	const paragraph = sourceLine(...readmeFollowUpsAfterMerge);
	assert.ok(
		!paragraph.includes('one answered «implementa el follow-up N» or «no hacer nada» creates none'),
		'the README paragraph still exempts «implementa el follow-up N» unconditionally',
	);
	const condition = sentencesOf(paragraph).find(
		(sentence) => sentence.includes('«implementa el follow-up N»') && sentence.includes('<!-- claude-delivery -->'),
	);
	assert.ok(condition, 'the README paragraph does not tie «implementa el follow-up N» to a `<!-- claude-delivery -->` reply');
	assert.ok(condition.includes('commit'), 'the README paragraph does not accept a commit stating the follow-up was implemented');
	assert.ok(condition.includes('before the merge'), 'the README paragraph does not require the implementation before the merge');
});

test('deliver-pr posts a Follow-up arising after the Comments stage in a new Follow-ups comment numbered after the last entry, with the delivery marker', () => {
	const comments = markdownSection(deliverPrSkill(), 'Comments');
	assert.ok(comments.includes('PR comments: only these two kinds.'), 'deliver-pr Comments no longer has only two kinds of comment');
	const paragraph = comments.split('\n\n').find((block) => /\bnew comment\b/i.test(block) && /\bafter\b/i.test(block));
	assert.ok(paragraph, 'deliver-pr Comments does not post a later Follow-up in a new comment');
	const later = sentencesOf(paragraph).find((sentence) => /\bnew comment\b/i.test(sentence));
	assert.ok(
		later.includes('`## Follow-ups pendientes de tu revisión`'),
		'the later Follow-ups comment does not start with `## Follow-ups pendientes de tu revisión`',
	);
	assert.match(paragraph, /numbered after the last entry/, 'the later Follow-ups comment is not numbered after the last entry already posted');
	assert.match(
		paragraph,
		/size-L guardrail|guardrail of size L/,
		'the later Follow-ups comment does not cover a size-L guardrail of a post-approval round',
	);
	const marker = sentencesOf(comments).find((sentence) => sentence.startsWith('Every comment the delivery posts on the PR'));
	assert.ok(
		paragraph.includes('<!-- claude-delivery -->') || (marker !== undefined && /Follow-ups comments|every Follow-ups comment/.test(marker)),
		'the later Follow-ups comment does not carry `<!-- claude-delivery -->`',
	);
});

test('should post a size-L curator guardrail of a post-approval round as a later Follow-ups comment through deliver-pr Comments', () => {
	const sentence = sentenceWithAll(leaderStepTwelve(), [/size L/, /Follow-up/]);
	assert.ok(sentence, 'step 12 no longer makes a size-L guardrail of a post-approval curation a Follow-up');
	assert.match(sentence, /Comments|new comment/, 'step 12 does not post the size-L guardrail Follow-up as a later Follow-ups comment');
});

test('the follow-up-tracker reads every comment that starts with the Follow-ups heading, not only the first', () => {
	const routine = followUpTracker();
	const every = sentencesOf(routine).find(
		(sentence) =>
			sentence.includes('`## Follow-ups pendientes de tu revisión`') && /\b(every|each|all)\b/.test(sentence) && !sentence.includes('at least one'),
	);
	assert.ok(every, 'the follow-up-tracker does not read every comment that starts with `## Follow-ups pendientes de tu revisión`');
	const parse = sliceBetween(routine, /^═══ PHASE 2\b/m, /^═══ PHASE 3\b/m, 'the follow-up-tracker PHASE 2');
	assert.ok(parse.includes('every Follow-ups comment'), 'PHASE 2 does not parse the entries of every Follow-ups comment');
});

test('the step 1 delivery-in-progress line names the post-approval round lines it resumes first', () => {
	const line = sourceLine('harness/roles/leader.md', '   - **A delivery in progress (step 13)**', 'step 1 lost its delivery-in-progress resume line');
	assert.ok(!line.includes('(the line above)'), 'the delivery-in-progress line still points to "the line above"');
	const first = sentencesOf(line).find((sentence) => sentence.includes('resumed first'));
	assert.ok(first, 'the delivery-in-progress line does not resume a post-approval round first');
	assert.match(
		first,
		/A post-approval round \(step 12\)|\{change\}_pa\{N\}|\bpost-approval round line\b/,
		'the delivery-in-progress line does not name the `pa{N}` post-approval round line',
	);
	assert.ok(
		!line.includes('post-approval guardrail round'),
		'the delivery-in-progress line still names the removed post-approval guardrail round line',
	);
});

test('the epic routine sends follow-ups and curator guardrails to leader steps 9, 10 and 9.5', () => {
	const epic = '.claude/routines/epic-task-implementer.md';
	const followUp = sourceLine(epic, '   c. **Follow-up**:', 'the epic routine lost its point 3(c) Follow-up');
	assert.ok(followUp.includes('the curator guardrails step 9.5 leaves out'), 'point 3(c) does not take the curator guardrails from step 9.5');
	assert.ok(
		followUp.includes('Steps 9 and 10 alone say what a follow-up is'),
		'point 3(c) does not defer the definition of a follow-up to steps 9 and 10',
	);
	const curator = sourceLine(epic, '7. Curator:', 'the epic routine lost its point 7 Curator');
	assert.ok(
		curator.includes('Its `### Guardrails` go per Orchestration Protocol step 9.5'),
		'point 7 does not send the curator guardrails to step 9.5',
	);
});

test('the curation report Guardrails entry carries a Target field of harness or project, and curator step 7 sets it to harness for a check in a harness source', () => {
	const lines = curatorReportFormat().split('\n');
	const entry = lines[lines.indexOf('### Guardrails') + 1];
	assert.ok(entry?.includes('Target: harness | project'), 'the ### Guardrails entry does not carry the field "Target: harness | project"');
	const step = sourceLine(curatorRolePath, '7. ', 'the curator protocol lost its step 7');
	const target = sentencesOf(step).find((sentence) => /\btarget\b/i.test(sentence) && sentence.includes('harness source'));
	assert.ok(target, 'curator step 7 does not set the guardrail target to harness for a check that lives in a harness source');
	assert.match(target, /\bproject\b/, 'curator step 7 does not set the guardrail target to project for any other check');
});

test('should create no tracker issue and leave its guardrails to the learnings-curator routine when the curator lists a guardrail', () => {
	const trackerName = resolveProjectKey(bindingFor(repoRoot), 'tracker.name');
	const trackerIssue = new RegExp(`\\bissues?\\b.*\\b(?:tracker|${trackerName})\\b|\\b(?:tracker|${trackerName})\\b.*\\bissues?\\b`);
	const boundary = markdownSection(curatorRole(), 'Hard Boundaries')
		.split('\n')
		.find((line) => trackerIssue.test(line));
	assert.ok(boundary, 'the curator Hard Boundaries do not forbid creating a tracker issue');
	assert.ok(boundary.startsWith('- ❌'), 'the tracker issue line of the curator Hard Boundaries is not a prohibition');
	assert.ok(!boundary.includes('becomes a harness issue'), 'the curator Hard Boundaries still turn a harness guardrail into a harness issue');
	assert.ok(boundary.includes('`learnings-curator`'), 'the curator Hard Boundaries do not leave the guardrails to the `learnings-curator` routine');
});

test('leader step 9 turns a harness-source fix or guardrail of a non-harness block into one labelled tracker issue found by its exact title and linked to the pull request', () => {
	const label = resolveProjectKey(bindingFor(repoRoot), 'tracker.labels.harness');
	const title = `[${label}] <proposed check>`;
	const paragraph = leaderNumberedStep(9)
		.split('\n\n')
		.find((block) => block.includes(title));
	assert.ok(paragraph, `step 9 has no paragraph naming the harness issue title \`${title}\``);
	const text = paragraph.replace(/\s+/g, ' ');
	assert.ok(text.includes('harness source'), 'the harness issue paragraph does not name the harness sources');
	assert.ok(text.includes('harness block'), 'the harness issue paragraph does not limit the routing to a block that is not a harness block');
	assert.match(text, /\bfix (?:list|round)\b/, 'the harness issue paragraph does not keep the harness-source fix out of the fix list');
	assert.ok(text.includes('exact title'), 'the harness issue paragraph does not search the tracker by the exact title');
	assert.match(text, /\breuses?\b/, 'the harness issue paragraph does not reuse an issue found by its title');
	assert.match(text, new RegExp(`\\blabel(?:l?ed)?\\b[^.]*\`${label}\``), `the harness issue paragraph does not label the issue \`${label}\``);
	assert.match(text, /\blink(?:s|ed)?\b[^.]*\bpull request\b/, 'the harness issue paragraph does not link the issue to the pull request');
	assert.ok(text.includes('project tooling'), 'the harness issue paragraph does not keep a project tooling fix under the rules above');
});

test('leader step 9 adds the harness issue of a run with no tracker connector as the sixth Follow-up kind and holds a harness-source fix fixable only in a harness block', () => {
	const step = leaderNumberedStep(9);
	const sentences = sentencesOf(step);
	const kinds = sentences.find((sentence) => sentence.includes('A Follow-up is exactly one of:'));
	assert.ok(kinds, 'step 9 does not state what a Follow-up is exactly one of');
	assert.ok(kinds.includes('no tracker connector'), 'the Follow-up kinds sentence does not name a run with no tracker connector');
	assert.ok(kinds.includes('harness issue'), 'the Follow-up kinds sentence does not mark the sixth kind as a harness issue');
	assert.ok(
		!step.includes('A size-S/M change to harness sources, skills or docs that a finding motivates is fixable like any other'),
		'step 9 still makes a size-S/M harness-source change fixable in any block',
	);
	const harnessOnly = sentences.find((sentence) => sentence.includes('fixable only in a harness block'));
	assert.ok(harnessOnly, 'step 9 does not hold a harness-source fix fixable only in a harness block');
	assert.ok(harnessOnly.includes('harness source'), 'the harness-block sentence does not name the harness sources');
});

test('the leader anti-pattern against deferring a fixable finding no longer exempts every harness-source change and names the harness block', () => {
	const bullet = sourceLine(
		leaderRolePath,
		'- ❌ Defer a fixable finding to',
		'the leader lost its anti-pattern against deferring a fixable finding',
	);
	assert.ok(!bullet.includes('it touches harness sources or docs,'), 'the anti-pattern still keeps every harness-source change in the run');
	assert.ok(bullet.includes('harness block'), 'the anti-pattern does not limit the harness-source change to a harness block');
});

test('should turn no curator guardrail into a harness issue when its target is a harness source in a block that is not a harness block', () => {
	const routed = sentencesOf(leaderRole()).filter((sentence) => /`Target` is `harness`/.test(sentence) && /becomes a harness issue/.test(sentence));
	assert.deepEqual(routed, [], 'the leader still turns a curator guardrail with `Target` `harness` into a harness issue');
	assert.ok(
		sentenceWithAll(leaderNumberedStep('9\\.5'), [/\bguardrail/, /whatever its target|\bharness\b/, /`guardrail`/]),
		'step 9.5 does not leave a harness-target curator guardrail to the queue file as a `guardrail` entry',
	);
});

test('leader step 10 lists the harness issues in their own section, with their link, and with no link under --no-pr', () => {
	const section = resolveProjectKey(bindingFor(repoRoot), 'reports.sections.harness_issues');
	const bullet = sourceLine(leaderRolePath, `    - **${section}**`, `step 10 has no **${section}** section`);
	assert.ok(bullet.includes('harness issue'), `the step 10 ${section} section does not list the harness issues`);
	assert.match(bullet, /PR body|pull request (?:body|description)/, `the step 10 ${section} section is not carried into the PR body`);
	assert.match(bullet, /\blink\b/, `the step 10 ${section} section does not list each issue with its link`);
	assert.ok(bullet.includes('--no-pr'), `the step 10 ${section} section does not say what --no-pr lists`);
	assert.match(
		bullet,
		/\bno (?:pull request |PR )?link\b|without (?:a |its |any )?(?:pull request |PR )?link\b|not linked\b/,
		`the step 10 ${section} section links the issues under --no-pr`,
	);
});

test('deliver-pr renders the harness issues section in the PR body with each issue and its link, only when the run has one', () => {
	const section = resolveProjectKey(bindingFor(repoRoot), 'reports.sections.harness_issues');
	const bullet = markdownSection(deliverPrSkill(), 'Pull request')
		.split('\n')
		.find((line) => line.includes(section));
	assert.ok(bullet, `deliver-pr › Pull request does not render the ${section} section`);
	assert.ok(bullet.includes('harness issue'), `the deliver-pr ${section} section does not list the harness issues`);
	assert.match(bullet, /\beach\b[^.]*\blink\b/, `the deliver-pr ${section} section does not list each issue with its link`);
	assert.match(bullet, /\bomit|only when|absent\b/i, `the deliver-pr ${section} section is not left out of a run with no harness issue`);
});

test('deliver-pr links each harness issue to the pull request right after opening it, before the CI loop, and skips the stage when there is none', () => {
	const stages = sliceBetween(deliverPrSkill(), /^## Pull request$/m, /^## CI loop$/m, 'deliver-pr from Pull request to CI loop');
	const sentences = sentencesOf(stages).filter((sentence) => sentence.includes('harness issue'));
	const link = sentences.find(
		(sentence) =>
			/\blinks?\b/.test(sentence) &&
			/right after (?:creating|opening) (?:the|this) (?:PR|pull request)|right after the (?:PR|pull request) (?:is )?open/i.test(sentence),
	);
	assert.ok(link, 'deliver-pr does not link each harness issue to the pull request right after opening it, before the CI loop');
	assert.ok(
		sentences.some((sentence) => /\bskip/i.test(sentence)),
		'deliver-pr does not skip the harness issue link stage when the run has no harness issue',
	);
});

test('deliver-pr lists the harness issues of a --no-pr run in the final result with no link', () => {
	const sentence = sentencesOf(deliverPrSkill()).find((candidate) => candidate.includes('--no-pr') && candidate.includes('harness issue'));
	assert.ok(sentence, 'deliver-pr does not say what a --no-pr run does with its harness issues');
	assert.ok(sentence.includes('final result'), 'deliver-pr does not list the harness issues of a --no-pr run in the final result');
	assert.match(
		sentence,
		/\bno (?:pull request |PR )?link\b|without (?:a |any )?(?:pull request |PR )?link\b|not linked\b/,
		'deliver-pr links the harness issues of a --no-pr run',
	);
});

test('nightly-repair records a harness-target fix or guardrail as a Follow-up marked harness for the follow-up-tracker', () => {
	const sentence = sentencesOf(nightlyRoutine()).find(
		(candidate) => /\bfollow-up\b(?!-tracker)/i.test(candidate) && /\bmarked\b/.test(candidate) && candidate.includes('harness'),
	);
	assert.ok(sentence, 'nightly-repair does not record a harness-target fix or guardrail as a Follow-up marked harness');
	assert.match(sentence, /guardrail/i, 'the nightly-repair harness Follow-up does not cover a curator guardrail');
	assert.match(
		sentence,
		/Follow-ups comment|## Follow-ups pendientes de tu revisión/,
		'nightly-repair does not post the harness Follow-up in a Follow-ups comment',
	);
	assert.ok(sentence.includes('follow-up-tracker'), 'nightly-repair does not hand the harness Follow-up to the follow-up-tracker');
});

test('the follow-up-tracker labels the issue of a harness Follow-up and still creates none when a human declined it', () => {
	const label = resolveProjectKey(bindingFor(repoRoot), 'tracker.labels.harness');
	const routine = followUpTracker();
	const create = sliceBetween(routine, /^═══ PHASE 4\b/m, /^═══ PHASE 5\b/m, 'the follow-up-tracker PHASE 4');
	const labelled = sentencesOf(create).find((sentence) => /\blabel/.test(sentence) && sentence.includes(`\`${label}\``));
	assert.ok(labelled, `PHASE 4 does not label the issue of a harness Follow-up \`${label}\``);
	const declined = sentencesOf(routine).find(
		(sentence) => sentence.includes('harness') && (sentence.includes('«no hacer nada»') || sentence.includes('**Declined**')),
	);
	assert.ok(declined, 'the follow-up-tracker does not keep a declined harness Follow-up without an issue');
});

test('the harness sources of the harness issue rules are the harness row Paths of the Environment Config, and no role or process skill restates those paths as a list', () => {
	const harnessRow = renderEnvironmentConfigBlock(bindingFor(repoRoot))
		.split('\n')
		.find((row) => row.startsWith(`| ${HARNESS_ENVIRONMENT.id} |`));
	assert.ok(harnessRow, 'the Environment Config has no harness row');
	for (const path of HARNESS_ENVIRONMENT.paths) {
		assert.ok(harnessRow.includes(`\`${path}\``), `the Environment Config harness row does not carry the path ${path}`);
	}
	const pointer = /a path of the `harness` row's Paths in the (?:leader's )?Environment Config/;
	const definitions = [
		{
			label: 'leader step 9 › Harness issues',
			text: leaderNumberedStep(9)
				.split('\n\n')
				.find((block) => block.includes('**Harness issues.**')),
		},
		{ label: 'curator step 7', text: sourceLine(curatorRolePath, '7. ', 'the curator protocol lost its step 7') },
		{
			label: 'curate-learnings › Writing a Queue Entry',
			text: markdownSection(readSourceText(join(repoRoot, curateLearningsPath), 'utf8'), 'Writing a Queue Entry'),
		},
	];
	for (const { label, text } of definitions) {
		assert.ok(text, `${label} is missing`);
		assert.match(text.replace(/\s+/g, ' '), pointer, `${label} does not define a harness source as a path of the harness row's Paths`);
	}
	const sources = collectSourceFiles(repoRoot, [
		{ dir: 'harness/roles', match: (name) => name.endsWith('.md') },
		{ dir: '.agents/skills', match: (name) => name === 'SKILL.md', recursive: true },
	]).filter((path) => path.startsWith('harness/') || PROCESS_SKILLS.some((skill) => path === join('.agents/skills', skill, 'SKILL.md')));
	const restating = [];
	for (const path of sources) {
		for (const paragraph of readFileSync(join(repoRoot, path), 'utf8').split(/\n\s*\n/)) {
			const named = HARNESS_ENVIRONMENT.paths.filter((harnessPath) => paragraph.includes(`\`${harnessPath}\``));
			if (named.length * 2 > HARNESS_ENVIRONMENT.paths.length) restating.push(`${path}: ${named.join(', ')}`);
		}
	}
	assert.deepEqual(restating, [], 'a role or process skill restates the harness row Paths as a list instead of pointing to the Environment Config');
});

test('leader step 9 rebuilds the harness issue list of a resumed run by the same title search, and step 10 never lists a tracked harness issue as a Follow-up', () => {
	const paragraph = leaderNumberedStep(9)
		.split('\n\n')
		.find((block) => block.includes('**Harness issues.**'));
	assert.ok(paragraph, 'step 9 lost its Harness issues paragraph');
	const resumed = sentencesOf(paragraph).find((sentence) => sentence.includes('resumed run rebuilds'));
	assert.ok(resumed, 'step 9 › Harness issues does not say how a resumed run rebuilds its harness issue list');
	assert.ok(resumed.includes('same title search'), 'a resumed run does not rebuild the harness issue list with the same title search');
	const section = resolveProjectKey(bindingFor(repoRoot), 'reports.sections.harness_issues');
	const bullet = sourceLine(leaderRolePath, `    - **${section}**`, `step 10 has no **${section}** section`);
	assert.ok(bullet.includes('is never also a Follow-up'), `the step 10 ${section} section lets a tracked harness issue also be a Follow-up`);
	assert.match(
		bullet,
		/Omit it — not `None` — when the run has none/,
		`the step 10 ${section} section is not left out of a run with no harness issue`,
	);
});

test('leader step 13 prints the harness issues section in the delivery summary when the run has any', () => {
	const section = resolveProjectKey(bindingFor(repoRoot), 'reports.sections.harness_issues');
	const summary = sentencesOf(leaderNumberedStep(13)).find((sentence) => sentence.includes('print the delivery summary'));
	assert.ok(summary, 'step 13 lost its delivery summary');
	assert.ok(summary.includes(`the ${section} when the run has any`), `the step 13 delivery summary does not list the ${section} of the run`);
});

test('deliver-pr resumes at the harness issue link stage between the pull request and the CI loop, done when every harness issue carries the pull request link', () => {
	const rows = deliverPrSkill()
		.split('\n')
		.filter((line) => line.startsWith('| '));
	const stage = (name) => rows.findIndex((row) => row.startsWith(`| ${name} |`));
	const links = stage('Harness issue links');
	assert.notEqual(links, -1, 'the deliver-pr Resume table has no Harness issue links stage');
	assert.ok(stage('Pull request') < links, 'the Harness issue links stage is resumed before the Pull request stage');
	assert.ok(links < stage('CI loop, UI evidence'), 'the Harness issue links stage is resumed after the CI loop');
	assert.match(
		rows[links],
		/every harness issue of the run carries a link attachment to the pull request/,
		'the Harness issue links stage is not done by the link attachment',
	);
	assert.match(rows[links], /or the run has none \|$/, 'the Harness issue links stage is not done for a run with no harness issue');
});

test('deliver-pr places the harness issues section right after the metrics section, links each issue once through the tracker attachment tool and never posts it as a Follow-up comment', () => {
	const binding = bindingFor(repoRoot);
	const section = resolveProjectKey(binding, 'reports.sections.harness_issues');
	const metrics = resolveProjectKey(binding, 'reports.sections.metrics');
	const connector = resolveProjectKey(binding, 'tracker.connector');
	const pullRequest = markdownSection(deliverPrSkill(), 'Pull request');
	const bullet = pullRequest.split('\n').find((line) => line.startsWith(`- "${section}"`));
	assert.ok(bullet, `deliver-pr › Pull request has no "${section}" body section`);
	assert.ok(bullet.includes(`right after the \`## ${metrics}\` section`), `the ${section} body section is not placed right after ## ${metrics}`);
	assert.ok(
		bullet.includes('A harness issue is never posted as a Follow-up comment.'),
		'deliver-pr lets a harness issue be posted as a Follow-up comment',
	);
	const link = sentencesOf(pullRequest).find((sentence) => sentence.startsWith('- Right after creating the PR, link each harness issue'));
	assert.ok(link, 'deliver-pr › Pull request lost its harness issue link stage');
	assert.ok(
		link.includes(`mcp__${connector}__create_attachment`),
		'the harness issue link stage does not attach the pull request with the tracker attachment tool',
	);
	assert.ok(
		link.includes('unless its attachments already carry that URL'),
		'the harness issue link stage attaches the pull request again on a resumed run',
	);
});

test('no path that delivers no pull request of its own links a harness issue or lists it for --no-pr', () => {
	const binding = bindingFor(repoRoot);
	const connector = resolveProjectKey(binding, 'tracker.connector');
	const trackerName = resolveProjectKey(binding, 'tracker.name');
	for (const [label, text] of [
		['the curator', curatorRole()],
		['curate-learnings', readSourceText(join(repoRoot, curateLearningsPath), 'utf8')],
	]) {
		assert.ok(!text.includes(`mcp__${connector}__`), `${label} calls a ${trackerName} tool`);
	}
	const nightly = nightlyRoutine();
	for (const tool of ['create_attachment', 'save_issue', 'list_issues', '--no-pr']) {
		assert.ok(!nightly.includes(tool), `nightly-repair names ${tool}, as if it created, linked or listed a harness issue itself`);
	}
	const harnessFollowUp = sentencesOf(nightly).find((sentence) => sentence.includes('marked as a harness issue'));
	assert.ok(harnessFollowUp, 'nightly-repair lost its harness Follow-up');
	assert.ok(
		harnessFollowUp.includes(`This run has no ${trackerName} connector`),
		'nightly-repair does not ground its harness Follow-up in the missing tracker connector',
	);
	const sources = collectSourceFiles(repoRoot, [
		{ dir: 'harness/roles', match: (name) => name.endsWith('.md') },
		{ dir: '.agents/skills', match: (name) => name === 'SKILL.md', recursive: true },
	]).filter((path) => path.startsWith('harness/') || PROCESS_SKILLS.some((skill) => path === join('.agents/skills', skill, 'SKILL.md')));
	const linkers = [];
	const noPrListers = [];
	for (const path of sources) {
		const text = readSourceText(join(repoRoot, path), 'utf8');
		const harnessSentences = sentencesOf(text).filter((sentence) => sentence.includes('harness issue'));
		if (harnessSentences.some((sentence) => sentence.includes('create_attachment'))) linkers.push(path);
		if (text.split('\n').some((line) => line.includes('harness issue') && line.includes('--no-pr'))) noPrListers.push(path);
	}
	assert.deepEqual(linkers, [deliverPrSkillPath], 'a harness issue is linked outside deliver-pr › Pull request');
	assert.deepEqual(
		noPrListers.sort(),
		[deliverPrSkillPath, leaderRolePath].sort(),
		'a --no-pr harness issue listing appears outside leader step 10 and the deliver-pr pointer to it',
	);
});

test('should give every curation Guardrails entry a Target and queue its S or M guardrails as guardrail entries instead of leaving a tracker issue to the leader', () => {
	const trackerName = resolveProjectKey(bindingFor(repoRoot), 'tracker.name');
	const section = markdownSection(readSourceText(join(repoRoot, curateLearningsPath), 'utf8'), 'Writing a Queue Entry');
	const sentences = sentencesOf(section);
	const target = sentences.find((sentence) => sentence.includes('Target: harness | project'));
	assert.ok(target, 'curate-learnings does not give a ### Guardrails entry the field Target: harness | project');
	assert.match(target, /project tooling outside the harness sources/, 'curate-learnings does not set project tooling to the project target');
	assert.ok(
		!section.includes('the leader decides'),
		`curate-learnings still leaves to the leader whether a guardrail becomes a ${trackerName} issue`,
	);
	const queued = sentenceWithAll(section, [/`(?:Tipo: )?guardrail`/, /\bS or M\b/]);
	assert.ok(queued, 'Writing a Queue Entry does not queue every S or M guardrail as a `guardrail` entry');
});

test('should accept a guardrail entry with its Objetivo when a queue file follows the Queue File Contract', () => {
	const contract = markdownSection(readSourceText(join(repoRoot, curateLearningsPath), 'utf8'), 'Queue File Contract');
	assert.match(contract, /^Tipo: .*\bguardrail\b/m, 'the Queue File Contract `Tipo` field does not accept `guardrail`');
	assert.match(contract, /Objetivo: harness \| project/, 'the Queue File Contract does not carry the guardrail field `Objetivo: harness | project`');
});

test('should queue every S or M guardrail as a guardrail entry and make a size-L one a Follow-up when the curator lists Guardrails', () => {
	const step = sourceLine(curatorRolePath, '7. ', 'the curator protocol lost its step 7');
	assert.ok(
		sentenceWithAll(step, [/`(?:Tipo: )?guardrail`/, /\bS or M\b/]),
		'curator step 7 does not queue every S or M guardrail as a `guardrail` entry',
	);
	assert.ok(sentenceWithAll(step, [/size L/, /Follow-up/]), 'curator step 7 does not make a size-L guardrail a Follow-up');
	assert.ok(!step.includes('is not queued'), 'curator step 7 still leaves a learning about the harness itself unqueued');
	assert.ok(!/leader step 9\.5|step 12e/.test(step), 'curator step 7 still routes a guardrail to a leader guardrail round');
});

test('should implement a guardrail group only once at least two distinct runs queued the same check when the curation groups guardrail entries', () => {
	const skill = readSourceText(join(repoRoot, curateLearningsPath), 'utf8');
	const grouping = sentenceWithAll(skill, [/`guardrail`/, /same check/, /distinct runs?/]);
	assert.ok(grouping, 'curate-learnings does not group `guardrail` entries stating the same check and count the distinct runs behind each');
	assert.ok(
		sentenceWithAll(skill, [/`guardrail`/, /at least two distinct runs|two or more distinct runs/]),
		'curate-learnings does not set the two-distinct-runs threshold for implementing a guardrail group',
	);
});

test('should keep a single-run guardrail entry in pending when the curation archives its queue file', () => {
	const archive = markdownSection(readSourceText(join(repoRoot, curateLearningsPath), 'utf8'), 'Archive');
	const kept = sentenceWithAll(archive, [/`guardrail`/, /`pending\/`/]);
	assert.ok(kept, 'the Archive section does not keep a single-run `guardrail` entry in `pending/`');
	assert.match(
		kept,
		/\bone run\b|\bsingle[- ]run\b|\bsingle[- ]evidence\b|\bonly one\b/,
		'the Archive pending rule is not limited to a guardrail entry of one run',
	);
	assert.ok(
		!archive.includes('Nothing stays in `pending/` that the curation read.'),
		'the Archive section still empties `pending/` of every entry the curation read',
	);
});

test('should implement the guardrail groups of two distinct runs through the leader protocol in their own pull request when the learnings-curator routine has opened its docs PR', () => {
	const routine = readSourceText(join(repoRoot, '.claude/routines/learnings-curator.md'), 'utf8');
	const block = routine.indexOf('`nightly-guardrails-YYYY-MM-DD`');
	assert.notEqual(block, -1, 'the learnings-curator routine does not name the `nightly-guardrails-YYYY-MM-DD` block');
	assert.ok(block > routine.indexOf('═══ PHASE 4'), 'the learnings-curator guardrail phase does not come after the docs PR');
	assert.ok(
		sentenceWithAll(routine, [/guardrail/i, /at least two distinct runs|two or more distinct runs/]),
		'the learnings-curator routine does not implement only the guardrail groups queued by at least two distinct runs',
	);
	assert.ok(
		sentenceWithAll(routine, [/guardrail/i, /Orchestration Protocol|leader protocol|leader's protocol/, /unattended/]),
		'the learnings-curator routine does not implement the guardrails through the leader protocol unattended',
	);
	assert.ok(routine.includes('nightly-repair'), 'the learnings-curator guardrail phase does not follow the leader protocol as nightly-repair does');
	assert.ok(
		sentenceWithAll(routine, [/guardrail/i, /\b(?:pull request|PR)\b/, /\bown\b|\bseparate\b/]),
		'the learnings-curator routine does not open the guardrail implementation in its own pull request',
	);
	assert.ok(
		sentenceWithAll(routine, [/guardrail/i, /\barchiv/, /\bimplemented\b/]),
		'the learnings-curator routine does not archive only the implemented guardrail entries',
	);
});

test('should cover only review findings when leader step 9 › Harness issues routes a harness-source target to a tracker issue', () => {
	const paragraph = leaderNumberedStep(9)
		.split('\n\n')
		.find((block) => block.includes('**Harness issues.**'));
	assert.ok(paragraph, 'step 9 lost its Harness issues paragraph');
	assert.match(paragraph, /\breview finding/, 'step 9 › Harness issues does not limit the harness issue to a review finding');
	assert.ok(!paragraph.includes('guardrail round'), 'step 9 › Harness issues still names a curator guardrail round');
	assert.doesNotMatch(paragraph, /\bcuration reports?\b/, 'step 9 › Harness issues still rebuilds harness issues from the curation reports');
});

test('should list the queued guardrail entries in the queued-learnings section when leader step 10 presents the final result', () => {
	const section = resolveProjectKey(bindingFor(repoRoot), 'reports.sections.learnings');
	const bullet = sourceLine(leaderRolePath, `    - **${section}**`, `step 10 has no **${section}** section`);
	assert.match(bullet, /\bguardrail\b/, `the step 10 ${section} section does not list the queued guardrail entries`);
});

test('should describe guardrail entries and their nightly implementation when the harness README says where learnings go', () => {
	const paragraph = sourceLine(harnessReadmePath, '**Where learnings go.**', 'the harness README lost its Where learnings go paragraph');
	assert.match(paragraph, /`guardrail`/, 'the README Where learnings go does not name the `guardrail` entry kind');
	assert.match(
		paragraph,
		/at least two distinct runs|two or more distinct runs/,
		'the README Where learnings go does not state the two-distinct-runs threshold',
	);
});

test('should resume no guardrail round and record the unqueued S or M guardrails as Follow-ups when leader step 1 resumes a curation written before guardrails were queued', () => {
	const lines = leaderNumberedStep(1).split('\n');
	const migration = lines.findIndex((line) => line.startsWith('   - **A curation written before guardrails were queued**'));
	assert.notEqual(migration, -1, 'step 1 has no resume line for a curation written before guardrails were queued');
	const line = lines[migration];
	assert.ok(
		line.includes('`curation_{change}.md` or `curation_{change}_pa{N}.md`'),
		'the migration line does not read the block and post-approval curation reports',
	);
	assert.match(line, /size S or M under `### Guardrails`/, 'the migration line is not limited to the S or M guardrails of the curation report');
	assert.ok(line.includes('does not hold as `guardrail` entries'), 'the migration line does not test the queue file for the `guardrail` entries');
	assert.ok(line.includes('resume no guardrail round and implement none of them'), 'the migration line resumes or implements a guardrail round');
	assert.ok(
		line.includes('record each of them as a Follow-up (step 10)'),
		'the migration line does not record the unqueued guardrails as Follow-ups',
	);
	const toStepTen = lines.findIndex((candidate) => candidate.startsWith('   - Presence of `curation_{change}.md` → step 10'));
	assert.notEqual(toStepTen, -1, 'step 1 lost its curation-present resume line');
	assert.ok(migration < toStepTen, 'the migration line comes after the line that sends a curated block to step 10');
});

test('should stack the guardrail pull request on the docs PR when the learnings-curator routine opened one and branch from develop otherwise', () => {
	const phase = sliceBetween(
		readSourceText(join(repoRoot, '.claude/routines/learnings-curator.md'), 'utf8'),
		/^═══ PHASE 5\b/m,
		/^═══ REPORT\b/m,
		'the learnings-curator Phase 5',
	);
	const branch = sentenceWithAll(phase, [/When Phase 4 opened a docs PR/, /from the head of that docs branch/, /stacked on the docs PR/]);
	assert.ok(branch, 'Phase 5 does not branch from the docs branch and stack the guardrail pull request on the docs PR');
	assert.match(
		branch,
		/otherwise branch from the develop you checked out and open it against `develop`/,
		'Phase 5 does not branch from develop against develop when there is no docs PR',
	);
	assert.match(branch, /never rewrite the same `pending\/<issue>\.md`/, 'Phase 5 does not justify the stack by the shared pending files');
});

test('should retarget the guardrail pull request when the docs PR merges first and rebuild it from develop without a force-push when the docs PR closes unmerged', () => {
	const phase = sliceBetween(
		readSourceText(join(repoRoot, '.claude/routines/learnings-curator.md'), 'utf8'),
		/^═══ PHASE 5\b/m,
		/^═══ REPORT\b/m,
		'the learnings-curator Phase 5',
	);
	const merged = sentenceWithAll(phase, [/When the docs PR merges before this pull request/]);
	assert.ok(merged, 'Phase 5 does not handle a docs PR that merges before the guardrail pull request');
	assert.match(
		merged,
		/retarget this pull request to `develop` over REST/,
		'Phase 5 does not retarget the guardrail pull request to develop over REST',
	);
	assert.match(merged, /sync it per protocol step 12 › Base merge/, 'Phase 5 does not sync the retargeted pull request per step 12 › Base merge');
	const closed = sentenceWithAll(phase, [/the docs PR is closed unmerged/]);
	assert.ok(closed, 'Phase 5 does not handle a docs PR closed unmerged');
	assert.match(closed, /rebuild the branch from `develop`/, 'Phase 5 does not rebuild the guardrail branch from develop');
	assert.match(
		closed,
		/the stacked one closed with a comment naming the new one/,
		'Phase 5 does not close the stacked pull request naming the new one',
	);
	assert.match(closed, /never a force-push/, 'Phase 5 allows a force-push to rebuild the guardrail branch');
});

test('should launch no curator for the guardrail block and archive only the entries of the groups it implemented when the learnings-curator routine runs Phase 5', () => {
	const routine = readSourceText(join(repoRoot, '.claude/routines/learnings-curator.md'), 'utf8');
	const phase = sliceBetween(routine, /^═══ PHASE 5\b/m, /^═══ REPORT\b/m, 'the learnings-curator Phase 5');
	assert.ok(
		sentencesOf(phase).includes('The curator is not launched for this block: its work came from the queue.'),
		'Phase 5 launches the curator for the guardrail block',
	);
	assert.ok(
		sentenceWithAll(phase, [/A group that only one run queued stays in `pending\/` untouched/]),
		'Phase 5 does not leave a single-run guardrail group untouched in pending/',
	);
	const archive = sentenceWithAll(phase, [/move every `guardrail` entry of a group the `APPROVED` block implemented/]);
	assert.ok(archive, 'Phase 5 does not archive only the guardrail entries of the groups the APPROVED block implemented');
	assert.match(archive, /`Aplicado en: <file>`/, 'Phase 5 does not archive an implemented guardrail entry with its Aplicado en line');
	const kept = sentenceWithAll(phase, [/A guardrail entry of a group the block did not implement/]);
	assert.ok(kept, 'Phase 5 does not say what happens to a guardrail entry the block did not implement');
	assert.match(kept, /stays in `pending\/`/, 'Phase 5 archives a guardrail entry the block did not implement');
	const forbidden = sliceBetween(routine, /^═══ PHASE 5\b/m, /^═══ DONE\b/m, 'the learnings-curator Phase 5 to DONE');
	assert.ok(
		forbidden.split('\n').includes('- Implementing a `guardrail` group that only one run queued.'),
		'the learnings-curator routine does not forbid implementing a single-run guardrail group',
	);
});

test('should scope the forbidden harness, routine and code edits to outside Phase 5 and the staging limit to the docs PR when the learnings-curator routine states its hard boundaries', () => {
	const routine = readSourceText(join(repoRoot, '.claude/routines/learnings-curator.md'), 'utf8');
	const forbidden = blocksOf(sliceBetween(routine, /^═══ FORBIDDEN\b/m, /^═══ DONE\b/m, 'the learnings-curator FORBIDDEN list'));
	const editing = forbidden.find((block) => block.startsWith("- Outside Phase 5's leader block: editing `harness/roles/*.md`"));
	assert.ok(editing, 'the learnings-curator FORBIDDEN list no longer scopes the harness, routine and code edits to outside Phase 5');
	assert.match(
		editing,
		/`harness\/hooks\/\*\*`, `harness\/rules\/\*\*`, any routine, any `patterns\.md` or `domain-models\.md`, application code or tests\./,
		'the Phase 5 scoped edit bullet no longer lists hooks, rules, routines, patterns, application code and tests',
	);
	assert.match(
		editing,
		/The generated `\.claude\/` or `\.codex\/` copies are never edited by hand\./,
		'the learnings-curator routine no longer forbids hand edits of the generated copies in every phase',
	);
	assert.ok(
		forbidden.includes('- Staging any path outside the Phase 4 list in the docs PR.'),
		'the learnings-curator FORBIDDEN list no longer limits the Phase 4 staging list to the docs PR',
	);
});

test('should open no docs PR and go straight to Phase 5 when every entry the learnings-curator routine read is a guardrail entry left in pending', () => {
	const phaseOne = sliceBetween(
		readSourceText(join(repoRoot, '.claude/routines/learnings-curator.md'), 'utf8'),
		/^═══ PHASE 1\b/m,
		/^═══ PHASE 2\b/m,
		'the learnings-curator Phase 1',
	);
	const skip = sentenceWithAll(phaseOne, [/every entry read is a `guardrail` entry that stays in `pending\/`/]);
	assert.ok(skip, 'Phase 1 does not handle a queue holding only guardrail entries that stay in pending/');
	assert.match(
		skip,
		/skip Phases 2 to 4, open no docs PR, and go to Phase 5/,
		'Phase 1 opens a docs PR for a queue of pending guardrail entries only',
	);
});

test('should never merge guardrail entries away nor apply one to a doc or skill and count one run per queue file when the curation groups guardrail entries', () => {
	const skill = readSourceText(join(repoRoot, curateLearningsPath), 'utf8');
	const section = markdownSection(skill, 'Guardrail Entries');
	const boundary = sentenceWithAll(section, [/never applied to a doc or a skill/]);
	assert.ok(boundary, 'Guardrail Entries applies a guardrail entry to a doc or a skill');
	assert.match(
		boundary,
		/the merge rule of Consolidation never absorbs one into another/,
		'Guardrail Entries lets the merge rule absorb a guardrail entry',
	);
	assert.ok(
		sentenceWithAll(section, [/counts the distinct runs behind each group, one per queue file/]),
		'Guardrail Entries does not count the distinct runs one per queue file',
	);
	assert.ok(
		sentenceWithAll(section, [/A group that only one run queued waits in `pending\/`/, /never discarded for lack of a second evidence/]),
		'Guardrail Entries discards a single-run guardrail group for lack of a second evidence',
	);
	const consolidation = markdownSection(skill, 'Consolidation: Merge and Discard');
	assert.ok(
		consolidation.includes('A `guardrail` entry is never discarded for being about the harness'),
		'Consolidation discards a guardrail entry for being about the harness',
	);
	assert.match(
		consolidation,
		/\*\*An `invariant` or `procedure` entry about the harness itself\*\*/,
		'the harness discard of Consolidation is not limited to invariant and procedure entries',
	);
});

test('should name no curator guardrail round of step 12e or `{change}_guardrails` when deliver-pr, nightly-repair and the epic routine point to the curator guardrails', () => {
	const deliverPr = deliverPrSkill();
	assert.ok(!deliverPr.includes('step 12e'), 'deliver-pr still points to leader step 12e');
	assert.ok(deliverPr.includes('kind invariant / procedure / guardrail'), 'deliver-pr › Pull request does not list the guardrail learnings kind');
	assert.ok(
		sentenceWithAll(deliverPr, [/A harness issue that a review finding of a later round creates \(leader step 12\)/]),
		'deliver-pr does not limit a later harness issue link to a review finding of a later round',
	);
	const nightly = sentenceWithAll(nightlyRoutine(), [/`### Guardrails`/, /none is implemented in the run/]);
	assert.ok(nightly, 'nightly-repair Phase 4 point 6 still implements curator guardrails in the run');
	assert.match(
		nightly,
		/S or M[^.]*`guardrail` entries for the `learnings-curator` routine/,
		'nightly-repair does not queue its S or M guardrails as guardrail entries',
	);
	const epic = sourceLine(epicRoutinePath, '7. Curator:', 'the epic routine lost its point 7 Curator');
	assert.ok(epic.includes('none is implemented in the run'), 'the epic routine point 7 still implements curator guardrails in the run');
	assert.match(epic, /S or M as `guardrail` entries/, 'the epic routine point 7 does not queue the S or M guardrails as guardrail entries');
	const namers = collectSourceFiles(repoRoot, ownershipGlobs).filter((path) =>
		/\{change\}_guardrails|_guardrails\.md/.test(readFileSync(join(repoRoot, path), 'utf8')),
	);
	assert.deepEqual(namers, [], 'a harness source still names the removed `{change}_guardrails` round');
});

test('nightly-repair posts its harness Follow-ups in one new Follow-ups comment right after opening or updating the repair PR, and no comment when it has none', () => {
	const sentences = sentencesOf(nightlyRoutine());
	const post = sentences.find((sentence) => sentence.includes('post the harness Follow-ups of Phase 4 point 6'));
	assert.ok(post, 'nightly-repair Phase 5 does not post the harness Follow-ups of Phase 4 point 6');
	assert.match(
		post,
		/^Right after opening the PR, or after updating the body of an open repair PR/,
		'nightly-repair does not post the harness Follow-ups right after opening or updating the repair PR',
	);
	assert.ok(post.includes('in one new Follow-ups comment'), 'nightly-repair does not post the harness Follow-ups in one new Follow-ups comment');
	assert.ok(
		post.includes('numbered after the last entry already posted'),
		'nightly-repair does not number the harness Follow-ups after the entries already posted',
	);
	assert.ok(sentences.includes('With none, post no comment.'), 'nightly-repair posts a Follow-ups comment with no harness Follow-up');
});

test('the harness README lists the harness issues section among the report keys of the project binding', () => {
	const binding = sliceBetween(harnessReadme(), /^\*\*Project binding\.\*\*/m, /^\*\*Term check\.\*\*/m, 'the README Project binding paragraph');
	assert.match(
		binding,
		/`sections\.harness_issues` \(the section of the final result and the pull request body that lists the harness issues/,
		'the README Project binding does not list reports.sections.harness_issues',
	);
});

test('the search-before-create fragment names no project path or symbol', () => {
	const fragmentPath = 'harness/roles/search-before-create.md';
	assert.ok(existsSync(join(repoRoot, fragmentPath)), `${fragmentPath} does not exist`);
	const fragment = readSourceText(join(repoRoot, fragmentPath), 'utf8');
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
		const content = readSourceText(join(root, file), 'utf8');
		for (const phrase of bannedEverywhere) if (content.includes(phrase)) found.push(`${file}: ${phrase}`);
	}
	for (const [file, phrases] of bannedPerFile) {
		const content = readSourceText(join(root, file), 'utf8');
		for (const phrase of phrases) if (content.includes(phrase)) found.push(`${file}: ${phrase}`);
	}
	return found;
}

test('no harness source keeps a human stop between the issue and the final result', () => {
	assert.deepEqual(findStartStops(repoRoot, ownershipFiles), []);
});

test('build.mjs keeps a chat substitute for AskUserQuestion', () => {
	const build = readSourceText(join(repoRoot, 'scripts/harness/build.mjs'), 'utf8');
	assert.ok(build.includes('There is no \\`AskUserQuestion\\` tool'), 'build.mjs lost the AskUserQuestion substitute');
	assert.ok(build.includes('ask the user directly in chat and wait for the answer'), 'build.mjs lost the chat substitute wording');
});

test('the harness README lists pnpm harness:test as running this file', () => {
	const readme = harnessReadme();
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
	const task = taskSkill();
	const line = task.split('\n').find((candidate) => candidate.includes('**No OpenSpec found**'));
	assert.ok(line, 'the task skill lost its "No OpenSpec found" outcome');
	assert.match(line, /Orchestration Protocol/);
	assert.match(line, /step 7\.4/);
	assert.doesNotMatch(line, /\/openspec-(explore|propose)/);
});

test('the leader checks the main specs of a standalone issue in step 7.4', () => {
	const leader = leaderRole();
	assert.match(leader, /^7\.4\. \*\*Main-spec check for a standalone issue\*\*/m);
});

test('leader steps 4 and 5 record a Doubt for a standalone entry over more than one environment, an uncovered capability or a migration and keep planning with no stop', () => {
	const leader = leaderRole();
	const sentences = sentencesOf(sliceBetween(leader, /^4\. \*\*Assess complexity/m, /^6\. /m, 'leader steps 4 and 5'));
	const first = sentences.findIndex((sentence) => /standalone/i.test(sentence) && /Doubt/.test(sentence));
	assert.notEqual(first, -1, 'steps 4 and 5 record no Doubt for a standalone entry');
	const doubts = sentences.filter((sentence) => /standalone/i.test(sentence) && /Doubt/.test(sentence)).join(' ');
	assert.match(doubts, /more than one environment/);
	assert.match(doubts, /capability (?:that )?no spec(?: under `openspec\/specs\/`)? covers/);
	assert.match(doubts, /migration/);
	const following = sentences.slice(first, first + 3).join(' ');
	assert.match(following, /\bno stop\b|planning continues/i, 'the standalone Doubt does not say that planning continues with no stop');
});

test('leader steps 4 and 5 record a Doubt for a product standalone issue with no Gherkin acceptance criteria and implement it from its description', () => {
	const leader = leaderRole();
	const sentences = sentencesOf(sliceBetween(leader, /^4\. \*\*Assess complexity/m, /^6\. /m, 'leader steps 4 and 5'));
	const gherkin = sentences.filter((sentence) => /Gherkin/.test(sentence)).join(' ');
	assert.match(gherkin, /Doubt/, 'steps 4 and 5 record no Doubt for a missing Gherkin');
	assert.match(gherkin, /acceptance criteria/i);
	assert.match(gherkin, /product issue|user-visible/i);
});

test('leader step 5 lists the standalone plan-time Doubts of step 4 under Doubts', () => {
	const leader = leaderRole();
	const sentences = sentencesOf(sliceBetween(leader, /^5\. \*\*Present and record the plan/m, /^6\. /m, 'leader step 5'));
	const list = sentences.find((sentence) => sentence.startsWith('List under Doubts'));
	assert.ok(list, 'step 5 lost its "List under Doubts" sentence');
	assert.match(list, /standalone|step 4/, 'the step 5 Doubts list does not name the standalone plan-time Doubts');
});

test('leader step 7.4 Detect names the user-visible behaviours the issue adds and searches openspec/specs for the capability and requirement that cover each one', () => {
	const leader = leaderRole();
	const step = sliceBetween(leader, /^7\.4\. /m, /^7\.5\. /m, 'leader step 7.4');
	const detect = step.split('\n').find((line) => line.startsWith('   - **Detect.**'));
	assert.ok(detect, 'step 7.4 lost its Detect bullet');
	assert.match(detect, /user-visible behaviours?[^.]*\badds\b/);
	assert.match(
		detect,
		/search `openspec\/specs\/` for the requirements and scenarios that describe the changed behaviours, and for the capability and requirement that cover each added behaviour/,
		'the Detect search does not look for the capability and requirement covering each added behaviour',
	);
});

test('leader step 7.4 adds a scenario or a requirement with at least one scenario to an existing capability in the same spec-update batch', () => {
	const leader = leaderRole();
	const step = sliceBetween(leader, /^7\.4\. /m, /^7\.5\. /m, 'leader step 7.4');
	const add = sentencesOf(step)
		.filter((sentence) => /\badds?\b/.test(sentence) && /Scenario|Requirement/.test(sentence))
		.join(' ');
	assert.match(add, /`#### Scenario:`/, 'step 7.4 has no add form for a `#### Scenario:`');
	assert.match(add, /`### Requirement:`/, 'step 7.4 has no add form for a `### Requirement:`');
	assert.match(add, /at least one (?:`#### )?[Ss]cenario/);
	assert.match(add, /existing capability/);
	assert.match(add, /spec-update/);
});

test('leader step 7.4 never creates a capability folder under openspec/specs', () => {
	const leader = leaderRole();
	const step = sliceBetween(leader, /^7\.4\. /m, /^7\.5\. /m, 'leader step 7.4').replace(/\s+/g, ' ');
	assert.match(step, /(?:never|no batch) creat\w*[^.]*(?:`openspec\/specs\/<new>\/`|capability folder)/);
});

test('leader step 7.4 records a step-10 Follow-up to open a spec when no capability covers an added behaviour', () => {
	const leader = leaderRole();
	const step = sliceBetween(leader, /^7\.4\. /m, /^7\.5\. /m, 'leader step 7.4');
	const followUp = sentencesOf(step)
		.filter((sentence) => /Follow-up/.test(sentence))
		.join(' ');
	assert.match(followUp, /open a spec/i, 'step 7.4 records no Follow-up to open a spec');
	assert.match(followUp, /no (?:existing )?capability(?: under `openspec\/specs\/`)? covers/);
	assert.match(followUp, /step[- ]10/);
});

test('leader step 7.4 No affected spec applies only when nothing changed and nothing was added', () => {
	const leader = leaderRole();
	const step = sliceBetween(leader, /^7\.4\. /m, /^7\.5\. /m, 'leader step 7.4');
	const none = step.split('\n').find((line) => line.startsWith('   - **No affected spec.**'));
	assert.ok(none, 'step 7.4 lost its No affected spec bullet');
	assert.match(none, /nothing[^.]*\badded\b|asks for no new user-visible behaviour|adds no (?:new )?user-visible behaviour/i);
	assert.ok(none.includes('"No behaviour described by a spec under `openspec/specs/` changed"'), 'the No affected spec Decision text changed');
});

test('leader step 7.4 keeps its Regression branch unchanged', () => {
	const leader = leaderRole();
	const step = sliceBetween(leader, /^7\.4\. /m, /^7\.5\. /m, 'leader step 7.4');
	const regression = step.split('\n').find((line) => line.startsWith('   - **Regression (never a spec rewrite).**'));
	assert.equal(
		regression,
		"   - **Regression (never a spec rewrite).** When a requirement or scenario under `openspec/specs/` describes a behaviour the entry changed and neither the issue's description nor its subtasks ask for that change, it is a regression, not a stale spec: launch no spec-update batch and never rewrite the main spec for it. Record it as a suspected regression with the spec path and requirement header and name it in every step-8 lens prompt; it is fixed in code as a correctness finding (step 9).",
	);
});

test('leader step 4 records the standalone Doubt that the issue exceeds the small-product lane, judged from the description and the step 3.6 graph findings, and implements the entry as planned', () => {
	const leader = leaderRole();
	const sentences = sentencesOf(sliceBetween(leader, /^4\. \*\*Assess complexity/m, /^5\. /m, 'leader step 4'));
	const doubt = sentences.find((sentence) => /standalone/i.test(sentence) && /Doubt/.test(sentence));
	assert.ok(doubt, 'step 4 records no Doubt for a standalone entry');
	assert.match(doubt, /\bexceeds the small-product lane\b/, 'the step 4 standalone Doubt does not say the issue exceeds the small-product lane');
	assert.match(doubt, /judged from the issue description and the step 3\.6 graph findings/);
	const index = sentences.indexOf(doubt);
	const next = sentences[index + 1] ?? '';
	assert.match(next, /no new end state/);
	assert.match(next, /implemented as planned/);
});

test('leader step 7.4 Write runs the same spec-update batch and report for an entry with added behaviours and no stale text', () => {
	const leader = leaderRole();
	const step = sliceBetween(leader, /^7\.4\. /m, /^7\.5\. /m, 'leader step 7.4');
	const write = step.split('\n').find((line) => line.startsWith('   - **Write (stale main spec).**'));
	assert.ok(write, 'step 7.4 lost its Write bullet');
	assert.ok(write.includes('`openspec/progress/impl_{change}[_{issue-id}]_spec-update.md`'), 'the Write bullet lost the spec-update report path');
	assert.match(write, /The same `spec-update` batch also carries the add form/);
	assert.match(write, /An entry with added behaviours and no stale text gets this same batch for the additions alone\./);
});

test('leader step 7.4 Follow-up branch launches no batch and records the step-9 own-OpenSpec-change hard signal in the step-10 Follow-up shape', () => {
	const leader = leaderRole();
	const step = sliceBetween(leader, /^7\.4\. /m, /^7\.5\. /m, 'leader step 7.4');
	const followUp = step.split('\n').find((line) => line.startsWith('   - **Follow-up (no covering capability).**'));
	assert.ok(followUp, 'step 7.4 lost its Follow-up bullet');
	assert.match(followUp, /launch no batch for it/);
	assert.match(followUp, /step 9's hard signal "it needs its own OpenSpec change"/);
	assert.match(followUp, /in the step-10 Follow-up shape/);
	assert.match(leaderNumberedStep(9), /it needs its own OpenSpec change/, 'step 9 lost the hard signal the step 7.4 Follow-up names');
	assert.match(leaderNumberedStep(10), /\*\*Follow-ups\*\*/, 'step 10 lost the Follow-ups section the step 7.4 Follow-up names');
});

test('the implementer artifact batch amendment bullet writes only design.md and tasks.md, never review.md, specs, proposal or exploration', () => {
	const section = markdownSection(implementerArtifactMode(), 'Artifact Batch');
	const bullet = section.split('\n').find((line) => /^- /.test(line) && line.includes('`amendment`'));
	assert.ok(bullet, 'the Artifact Batch has no bullet for a prompt with `artifact batch` and `amendment`');
	assert.match(bullet, /\bonly `design\.md` and `tasks\.md`/, 'the amendment bullet does not limit the writes to design.md and tasks.md');
	assert.match(bullet, /`## Amendment`/, 'the amendment bullet adds no `## Amendment` section to design.md');
	assert.match(
		bullet,
		/\bbefore\b[^.]*\bwhy it fails\b[^.]*\bevidence\b[^.]*\bafter\b/,
		'the amendment section does not state before, why it fails with evidence, and after',
	);
	assert.match(bullet, /\bcheckbox state\b/, 'the amendment bullet does not keep the checkbox state');
	assert.match(bullet, /\[FLUX-<n>\]/, 'the amendment bullet does not keep the [FLUX-<n>] header tags');
	for (const path of ['`specs/`', '`proposal.md`', '`exploration.md`', '`review.md`']) {
		assert.ok(bullet.includes(path), `the amendment bullet does not name ${path} among the files it never touches`);
	}
	assert.match(bullet, /\bnever (?:touch|write|change)\w*[^.]*`review\.md`/, 'the amendment bullet does not forbid touching review.md');
	assert.match(bullet, /\brestor\w*[^.]*\bblob ids?\b/, 'the amendment bullet does not restore the two files from the blob ids the prompt gives');
	assert.match(bullet, /`openspec validate <change> --strict`/, 'the amendment bullet does not run openspec validate --strict');
});

function leaderReplanStep() {
	return sliceBetween(
		leaderNumberedStep(7),
		/^(?: {3}[a-z]\d?|7r)\. \*\*(?:Autonomous )?[Rr]e-plan\b/m,
		/^(?: {3}[a-z]\d?|\d+(?:\.\d+)?)\. \*\*/m,
		'leader step 7 re-plan sub-step',
	);
}

test('leader step 7 re-plan saves the pre-amendment blobs and launches one amendment artifact batch with its replan report', () => {
	const step = leaderReplanStep();
	assert.match(step, /`git hash-object -w\b/, 'the re-plan does not save the pre-amendment blobs with git hash-object -w');
	assert.match(step, /\bpre-amendment\b|\bbefore the amendment\b/, 'the re-plan does not say the saved blobs are the pre-amendment content');
	assert.match(step, /`artifact batch`/, 'the re-plan does not launch an artifact batch');
	assert.match(step, /`amendment`/, 'the re-plan does not launch the artifact batch in amendment mode');
	assert.ok(step.includes('`openspec/progress/impl_{change}[_{issue-id}]_replan.md`'), 'the re-plan lost the amendment batch report path');
});

test('leader step 7 re-plan runs the light audit: openspec:check and one PROPOSAL-mode reviewer with its replan report, never review.md', () => {
	const step = leaderReplanStep();
	assert.ok(step.includes('`pnpm openspec:check <change>`'), 'the re-plan does not run pnpm openspec:check <change>');
	assert.match(step, /\bone `reviewer`[^.]*\bPROPOSAL mode\b/, 'the re-plan does not launch one reviewer in PROPOSAL mode');
	assert.match(step, /\bexploration\b/, "the re-plan reviewer's Intent does not come from the exploration");
	assert.ok(step.includes('`openspec/progress/review_{change}[_{issue-id}]_replan.md`'), 'the re-plan lost the reviewer report path');
	assert.match(step, /\bnever\b[^.]*`(?:openspec\/changes\/<change>\/)?review\.md`/, 'the re-plan does not forbid writing review.md');
});

test('leader step 7 re-plan re-runs steps 4 to 6 for the pending work on APPROVED and otherwise restores through the amendment batch with a Doubt', () => {
	const step = leaderReplanStep();
	const sentences = sentencesOf(step);
	const approved = sentences.find((sentence) => sentence.includes('`APPROVED`') && /\bsteps 4[–-]6\b/.test(sentence));
	assert.ok(approved, 'the re-plan does not re-run steps 4–6 on APPROVED');
	assert.match(approved, /\bpending work\b/, 'the APPROVED re-plan is not limited to the pending work');
	assert.match(
		step,
		/\bcontradict\w*[^.]*\bamended design\b[^.]*\btasks? of the new plan\b/,
		'done work that contradicts the amended design does not become tasks of the new plan',
	);
	assert.match(step, /`design\.md`[^.]*`tasks\.md`[^.]*\b(?:file list|step 7c)\b/, 'design.md and tasks.md do not join the running entry file list');
	const restore = sentences.find((sentence) => /\brestor\w*/.test(sentence) && /\bnarrowest safe option\b/.test(sentence));
	assert.ok(restore, 'the re-plan does not restore and take the narrowest safe option on a verdict other than APPROVED');
	assert.match(restore, /\bamendment\b/, 'the re-plan restore does not go through the amendment batch');
	assert.match(restore, /\bDoubt\b/, 'the re-plan restore records no Doubt');
});

test('leader step 7 re-plan is bounded to one amendment per run, none after the green phase, and never amends the what', () => {
	const step = leaderReplanStep();
	assert.match(step, /\bone amendment per run\b/, 'the re-plan is not bounded to one amendment per run');
	assert.match(
		step,
		/\b(?:none|no amendment)\b[^.]*\bafter the (?:green phase|entry's last green `done`)/,
		'the re-plan does not forbid an amendment after the green phase',
	);
	const what = sentencesOf(step).find((sentence) => sentence.includes('`what-change`'));
	assert.ok(what, 'the re-plan records no Doubt flagged `what-change`');
	assert.match(what, /\bclosest\b/, 'the what-change rule does not implement the closest option');
	assert.match(what, /\bDoubt\b/, 'the what-change rule records no Doubt');
	assert.match(
		step,
		/\b(?:never|not|no)\b[^.]*\bamend\w*[^.]*(?:"what"|“what”|spec[- ]delta|proposal)|(?:"what"|“what”|spec[- ]delta|proposal)[^.]*\b(?:never|not|no)\b[^.]*\bamend/,
		'the re-plan does not forbid amending the what',
	);
});

test('leader step 3.6 sends a design approach that cannot be built to the re-plan and records no stale-fact Decision for it', () => {
	const sentence = sentencesOf(leaderStepThreeSix()).find((candidate) => /\bcannot be (?:built|implemented)\b/.test(candidate));
	assert.ok(sentence, 'leader step 3.6 does not separate an approach that cannot be built from a stale fact');
	assert.match(sentence, /\bapproach\b/, 'the step 3.6 split does not name the design approach');
	assert.match(sentence, /\bre-plan\b/i, 'the step 3.6 split does not send an approach that cannot be built to the re-plan');
	assert.match(
		sentence,
		/\b(?:not|never|no)\b[^.]*\b(?:stale fact|Decision)\b/,
		'the step 3.6 split still records an approach that cannot be built as a stale fact',
	);
});

test('leader step 3.6 still records a stale design fact as a Decision when the code settles it and a Doubt when it does not', () => {
	assert.match(leaderStepThreeSix(), /stale fact[^.]*: a \*\*Decision\*\* when the code settles it, a \*\*Doubt\*\* when it does not/);
});

test('leader step 7b sends a blocked report showing the design approach cannot be built to the re-plan before the entry last green done', () => {
	const blocked = leaderIndentedLine('- **`blocked -> <path>`**');
	assert.ok(blocked, 'leader step 7b lost its blocked bullet');
	assert.match(blocked, /\bre-plan\b/i, 'the step 7b blocked handling does not point to the re-plan');
	assert.match(blocked, /\bcannot be (?:built|implemented)\b/, 'the step 7b blocked handling does not name an approach that cannot be built');
	assert.match(blocked, /\blast green\b|\bgreen phase\b/, 'the step 7b blocked handling does not bound the re-plan to the green phase');
});

test('leader step 10 carries the Design enmendado section when the run re-planned and leads with the what-change Doubt', () => {
	const step = leaderNumberedStep(10);
	const section = step.split('\n').find((line) => line.includes('**Design enmendado**'));
	assert.ok(section, 'step 10 has no **Design enmendado** section');
	assert.match(section, /\bre-plan/i, 'the Design enmendado section is not tied to a re-planned run');
	assert.match(section, /\bverdict\b/, "the Design enmendado section does not carry the reviewer's verdict");
	const doubt = sentencesOf(step).find((sentence) => sentence.includes('`what-change`'));
	assert.ok(doubt, 'step 10 does not place the what-change Doubt');
	assert.match(doubt, /\bfirst\b|\bright after the Resumen\b/, 'step 10 does not lead with the what-change Doubt');
});

test('deliver-pr Pull request adds the Design enmendado section after Decisions only when the run re-planned and puts the what-change Doubt right after the Resumen', () => {
	const section = markdownSection(deliverPrSkill(), 'Pull request');
	const sentences = sentencesOf(section);
	const sentence = sentences.find((candidate) => candidate.includes('Design enmendado'));
	assert.ok(sentence, 'deliver-pr › Pull request has no Design enmendado section');
	const clause = sentence.slice(sentence.indexOf('Design enmendado'));
	assert.ok(
		sentence.indexOf('Decisions') !== -1 &&
			(sentence.indexOf('Decisions') < sentence.indexOf('Design enmendado') || /\bafter "?Decisions\b/.test(clause)),
		'the Design enmendado section is not placed after Decisions',
	);
	assert.match(clause, /\bre-plan/i, 'the Design enmendado section is not limited to a run that re-planned');
	assert.match(
		clause,
		/\bbefore\b[^.]*\bwhy it fail\w*[^.]*\bafter\b/,
		'the Design enmendado section does not state the approach before, why it fails and after',
	);
	assert.match(clause, /\bverdict\b/, "the Design enmendado section does not carry the reviewer's verdict");
	assert.match(clause, /\brestor\w*/, 'the Design enmendado section does not state the restore of a rejected amendment');
	const doubt = sentences.find((candidate) => candidate.includes('`what-change`'));
	assert.ok(doubt, 'deliver-pr › Pull request does not place the what-change Doubt');
	assert.match(doubt, /\bResumen\b/, 'the what-change Doubt is not placed right after the Resumen');
	assert.match(doubt, /Run ended unapproved/, 'the what-change Doubt is not placed after the Run ended unapproved block on an unapproved end');
});

test('the epic routine Phase 4 posts an informative Linear comment after an amendment, leaves the issue state unchanged and does not restate the re-plan rule', () => {
	const epic = epicRoutine();
	const phase = sliceBetween(epic, /^## PHASE 4 /m, /^## /m, 'epic routine Phase 4');
	const line = phase.split('\n').find((candidate) => /\bamendment\b/.test(candidate));
	assert.ok(line, 'the epic routine Phase 4 has no adaptation line for an amendment');
	assert.match(line, /\bcomment\b/, 'the amendment line posts no comment');
	assert.match(line, /\bLinear issue\b/, 'the amendment line does not comment on the claimed Linear issue');
	assert.match(
		line,
		/\b(?:leave|leaves|keep|keeps|unchanged|never change|does not change)\b[^.]*\bstate\b|\bstate\b[^.]*\bunchanged\b/,
		'the amendment line does not leave the issue state unchanged',
	);
	assert.doesNotMatch(
		line,
		/openspec:check|PROPOSAL mode|hash-object|one amendment|`what-change`|_replan\.md/,
		'the amendment line restates the leader re-plan rule',
	);
});

test('the epic routine keeps its underspecified rule for three or more genuine doubts', () => {
	const epic = epicRoutine();
	assert.ok(
		epic.includes(
			'Three or more genuine doubts means the issue is underspecified: say that in ONE PR comment and in the DM (listing the doubts briefly there) instead of one comment per doubt.',
		),
		'the epic routine lost its underspecified rule',
	);
});

function leaderReplanBullet(title) {
	return sliceBetween(leaderReplanStep(), new RegExp(`^ {6}- \\*\\*${title}\\.\\*\\*`, 'm'), /^ {6}- \*\*|^$/m, `leader step 7e bullet ${title}`);
}

test('leader step 7e is the re-plan sub-step that steps 3.6 and 7b point to, entered on admissible evidence before the entry last green done, with no human stop', () => {
	const step = leaderReplanStep();
	assert.match(step, /^ {3}e\. \*\*Re-plan\b/, 'the re-plan is not lettered e in leader step 7');
	assert.ok(leaderStepThreeSix().includes('it goes to the re-plan (step 7e)'), 'step 3.6 does not point to the re-plan at step 7e');
	assert.ok(
		leaderNumberedStep(7).includes('has not replied `done` yet, go to the re-plan (step 7e) instead.'),
		'step 7b does not point a blocked report to the re-plan at step 7e',
	);
	const entry = sentencesOf(step).find((sentence) => sentence.includes('send you here'));
	assert.ok(entry, 'the re-plan does not state how it is entered');
	assert.match(
		entry,
		/\bStep 3\.6 and the `blocked` handling of step 7b send you here\b/,
		'the re-plan does not name steps 3.6 and 7b as its only entries',
	);
	assert.match(entry, /\badmissible evidence \(a graph command, or a `file:line` Read\)/, 'the re-plan is not triggered by admissible evidence');
	assert.match(entry, /\bbefore the entry's last green batch replies `done`/, 'the re-plan entry is not bounded to the green phase');
	assert.ok(sentencesOf(step).includes('It runs with no human stop.'), 'the re-plan does not run with no human stop');
});

test('leader step 7e saves both pre-amendment blobs with the step 7b2 mechanism and writes no artifact itself', () => {
	const save = leaderReplanBullet('Save the pre-amendment blobs');
	assert.match(
		save,
		/`git hash-object -w` over `openspec\/changes\/<change>\/design\.md` and `openspec\/changes\/<change>\/tasks\.md`/,
		'the re-plan does not save design.md and tasks.md with git hash-object -w',
	);
	assert.match(save, /\bthe same mechanism step 7b2 uses for red files\b/, 'the blob save does not reuse the step 7b2 mechanism');
	assert.match(save, /\bkeep the two blob ids\b/, 'the re-plan does not keep the two blob ids');
	assert.ok(
		sentencesOf(leaderReplanBullet('Amendment batch')).includes('You write no artifact yourself.'),
		'the re-plan lets the leader write an artifact',
	);
});

test('leader step 7e builds the amendment batch digest and the light-audit reviewer digest Intent from the exploration and never runs the proposal audit', () => {
	const batch = leaderReplanBullet('Amendment batch');
	assert.match(batch, /\bthe Implementer Template\b/, 'the amendment batch does not use the Implementer Template');
	assert.match(
		batch,
		/\bits digest follows the artifact-batch rules \(`## Intent` from the exploration, `## Skills` naming `openspec-propose` and `openspec-explore`\)/,
		'the amendment batch digest does not take its Intent from the exploration and its skills from the artifact-batch rules',
	);
	const audit = leaderReplanBullet('Light audit');
	const reviewer = sentencesOf(audit).find((sentence) => sentence.includes('`reviewer`'));
	assert.ok(reviewer, 'the light audit launches no reviewer');
	assert.match(
		reviewer,
		/\bdigest `## Intent` is built from the change's exploration\b/,
		"the light-audit reviewer's Intent is not built from the exploration",
	);
	assert.ok(
		audit.indexOf('`pnpm openspec:check <change>`') < audit.indexOf('`reviewer`'),
		'the light audit does not run openspec:check before the reviewer',
	);
	assert.match(audit, /\bnever runs `openspec-audit-proposal`/, 'the light audit does not exclude the openspec-audit-proposal skill');
});

test('leader step 7e records an approved re-plan as a Decision, keeps the done batches and lands design.md and tasks.md in the running entry commit', () => {
	const sentences = sentencesOf(leaderReplanBullet('On `APPROVED`'));
	assert.ok(
		sentences.some((sentence) => sentence.endsWith('Record the re-plan as a **Decision**.')),
		'an approved re-plan is not recorded as a Decision',
	);
	assert.ok(
		sentences.some((sentence) => /\bpending work only\b/.test(sentence) && /\bkeep every batch already `done`/.test(sentence)),
		'the approved re-plan does not keep every batch already done',
	);
	assert.ok(
		sentences.includes('Done work whose code contradicts the amended design becomes tasks of the new plan.'),
		'done work contradicting the amended design does not become tasks of the new plan',
	);
	assert.ok(
		sentences.includes("`design.md` and `tasks.md` join the running entry's file list (step 7c), so they land in its commit."),
		'the amended design.md and tasks.md do not land in the running entry commit',
	);
});

test('leader step 7e restores through a second amendment batch given the two blob ids and counts that restore as the run one amendment', () => {
	const sentences = sentencesOf(leaderReplanBullet('On any other verdict'));
	const restore = sentences.find((sentence) => /\bRestore both files\b/.test(sentence));
	assert.ok(restore, 'a verdict other than APPROVED does not restore both files');
	assert.match(restore, /\bthrough a second amendment batch\b/, 'the restore does not go through a second amendment batch');
	assert.match(restore, /\btold to restore and given the two blob ids\b/, 'the restore batch is not given the two saved blob ids');
	assert.match(restore, /\bnarrowest safe option on the unamended design\b/, 'the restore does not fall back to the unamended design');
	assert.ok(sentences.includes("That restore counts as the run's amendment."), 'the restore does not count as the run amendment');
	const bounds = sentencesOf(leaderReplanBullet('Bounds'));
	const bound = bounds.find((sentence) => /\bone amendment per run\b/.test(sentence));
	assert.ok(bound, 'the Bounds bullet lost the one-amendment bound');
	assert.match(
		bound,
		/\bafter it, a second approach that cannot be built takes the narrowest safe option and a \*\*Doubt\*\*/,
		'a second approach that cannot be built does not take the narrowest safe option and a Doubt',
	);
	assert.ok(
		bounds.some((sentence) => /\ba later finding goes through step 7b or step 9 as usual\b/.test(sentence)),
		'a finding after the last green done does not go through step 7b or step 9',
	);
});

test('leader step 1 resumes a re-plan in progress from its replan reports at the step 7e light audit or restore before any further green batch', () => {
	const line = leaderNumberedStep(1)
		.split('\n')
		.find((candidate) => candidate.includes('`impl_{change}[_{issue-id}]_replan.md`'));
	assert.ok(line, 'leader step 1 has no resume line for `impl_{change}[_{issue-id}]_replan.md`');
	assert.ok(
		line.includes('`review_{change}[_{issue-id}]_replan.md`'),
		'the re-plan resume line does not read `review_{change}[_{issue-id}]_replan.md`',
	);
	assert.match(line, /\bstep 7e\b/, 'the re-plan resume line does not resume step 7e');
	assert.match(line, /\blight audit\b/, 'the re-plan resume line does not resume the light audit');
	assert.match(line, /\brestor\w*/, 'the re-plan resume line does not resume the restore');
	assert.match(line, /\bbefore\b[^.]*\bgreen batch\b/, 'the re-plan resume line does not run before any further green batch');
});

test('leader step 1 resumes a re-plan restore from the pre-amendment blob ids a progress report recorded, never from HEAD, and never re-fires a restore that already completed', () => {
	const line = leaderNumberedStep(1)
		.split('\n')
		.find((candidate) => candidate.includes('`impl_{change}[_{issue-id}]_replan.md`') && /\bstep 7e\b/.test(candidate));
	assert.ok(line, 'leader step 1 has no re-plan resume line for step 7e');
	assert.doesNotMatch(
		line,
		/`git rev-parse HEAD:/,
		'the re-plan resume line takes the restore source from HEAD, which loses the ticks green batches made in tasks.md',
	);
	assert.doesNotMatch(
		line,
		/\bdiffers? from HEAD\b/,
		'the re-plan resume line gates the restore on a difference from HEAD, which re-fires after a completed restore',
	);
	const clauses = line.split(/;\s*/);
	const source = clauses.find((clause) => /\bpre-amendment\b/.test(clause) && /\bblob ids?\b/.test(clause));
	assert.ok(source, 'the re-plan resume line does not say where the pre-amendment blob ids come from');
	assert.match(
		source,
		/\b(?:recorded|saved|written|listed|kept)\b[^;]*`(?:openspec\/progress\/)?[a-z]+_\{change\}\[_\{issue-id\}\]_replan[\w-]*\.md`|`(?:openspec\/progress\/)?[a-z]+_\{change\}\[_\{issue-id\}\]_replan[\w-]*\.md`[^;]*\b(?:records?|recorded|saved|lists?|listed|keeps?)\b/,
		'the re-plan resume line does not recover the pre-amendment blob ids from a replan progress report that survives the session',
	);
	assert.match(
		line,
		/\brestor\w*[^;]*\balready\b|\balready\b[^;]*\brestor\w*|`git hash-object <(?:path|file)>`[^;]*\b(?:blob ids?|match\w*)\b/,
		'the re-plan resume line does not skip a restore that already completed',
	);
});

test('leader step 7e writes the pre-amendment blob ids to a leader-owned progress file before the amendment batch, and step 1 resumes the re-plan from that record even while the amendment report is a Status: in progress skeleton', () => {
	const save = leaderReplanBullet('Save the pre-amendment blobs');
	const record = sentencesOf(save)
		.filter((sentence) => /\bblob ids?\b/.test(sentence) && /\b(?:write|writes|record|records|save|saves|append|appends)\b/.test(sentence))
		.flatMap((sentence) => [...sentence.matchAll(/`(openspec\/progress\/[^`]+\.md)`/g)].map((match) => match[1]))
		.find((path) => !/^openspec\/progress\/(?:impl|tests|review)_/.test(path));
	assert.ok(
		record,
		'leader step 7e keeps the pre-amendment blob ids only in its chat progress note or in a batch report, not in a progress file the leader writes before launching the amendment batch',
	);
	const name = record.slice('openspec/progress/'.length);
	const line = leaderNumberedStep(1)
		.split('\n')
		.find((candidate) => candidate.includes(name) && /\bstep 7e\b/.test(candidate));
	assert.ok(line, `leader step 1 has no step 7e resume line that reads ${name}`);
	assert.ok(line.includes('→'), 'the step 1 re-plan resume line has no trigger');
	assert.ok(
		line.slice(0, line.indexOf('→')).includes(name),
		`the step 1 re-plan resume line does not fire on ${name}, so a session that dies while the amendment batch runs relaunches the green phase`,
	);
	const source = line.split(/;\s*/).find((clause) => /\bpre-amendment\b/.test(clause) && /\bblob ids?\b/.test(clause));
	assert.ok(source, 'the step 1 re-plan resume line does not say where the pre-amendment blob ids come from');
	assert.ok(source.includes(name), `the step 1 restore does not take the pre-amendment blob ids from ${name}`);
});

test('leader step 7e names the restore batch report impl_replan-restore.md and step 1 reads it to skip a restore that already ran', () => {
	assert.ok(
		leaderReplanBullet('On any other verdict').includes('`openspec/progress/impl_{change}[_{issue-id}]_replan-restore.md`'),
		'the step 7e restore batch lost its report path `openspec/progress/impl_{change}[_{issue-id}]_replan-restore.md`',
	);
	const line = leaderNumberedStep(1)
		.split('\n')
		.find((candidate) => candidate.includes('`impl_{change}[_{issue-id}]_replan-restore.md`') && /\bstep 7e\b/.test(candidate));
	assert.ok(line, 'leader step 1 does not read `impl_{change}[_{issue-id}]_replan-restore.md` when it resumes step 7e');
	const clause = line.split(/;\s*|, at /).find((candidate) => candidate.includes('`impl_{change}[_{issue-id}]_replan-restore.md`'));
	assert.match(clause, /\balready ran\b|\balready completed\b/, 'leader step 1 does not use the restore report to skip a restore that already ran');
	assert.match(
		line,
		/\bnarrowest safe option\b[^,;]*\brestore report\b|\brestore report\b[^,;]*\bnarrowest safe option\b/,
		'leader step 1 does not resume at the narrowest safe option once the restore report is present',
	);
});

test('the amendment batch prompt carries the two pre-amendment blob ids exactly when the implementer amendment report must echo them under Pre-amendment blobs', () => {
	const implementer = implementerArtifactMode();
	const amendment = implementer.split('\n').find((candidate) => candidate.startsWith('- **Amendment.**'));
	assert.ok(amendment, 'implementer.md › Artifact Batch lost its Amendment bullet');
	const echoes = /\bpre-amendment blob ids?\b[^.]*`### Pre-amendment blobs`/.test(amendment);
	const carries = /\bthe two pre-amendment blob ids, each with its file\b/.test(leaderReplanBullet('Amendment batch'));
	assert.equal(
		carries,
		echoes,
		echoes
			? 'the implementer amendment report lists the pre-amendment blob ids the prompt gives, but the leader amendment batch prompt no longer carries them'
			: 'the leader amendment batch prompt carries the pre-amendment blob ids, but the implementer amendment report no longer records them under `### Pre-amendment blobs`',
	);
});

test('leader step 3.6 counts a moved or renamed fact that leaves the design approach intact as a stale fact', () => {
	assert.ok(
		sentencesOf(leaderStepThreeSix()).includes(
			"A moved or renamed fact whose corrected value leaves the design's approach intact is such a stale fact.",
		),
		'step 3.6 does not keep a moved or renamed fact with the approach intact as a stale fact',
	);
});

test('the implementer amendment restores from the given blob ids with git cat-file and the file tools, changes nothing else and validates before replying', () => {
	const section = markdownSection(implementerArtifactMode(), 'Artifact Batch');
	const sentences = sentencesOf(section);
	assert.ok(
		sentences.includes('An amendment has its own scope, stated in the next bullet.'),
		'Batch scope does not hand the amendment its own scope',
	);
	assert.ok(
		sentences.some((sentence) => sentence.includes("(the leader's re-plan inside an implementation run)")),
		'the amendment bullet is not tied to the leader re-plan',
	);
	const restore = sentences.find((sentence) => /\bWhen the prompt says to restore\b/.test(sentence));
	assert.ok(restore, 'the amendment bullet has no restore branch');
	assert.match(restore, /\bthe blob ids the prompt gives\b/, 'the restore does not use the blob ids the prompt gives');
	assert.match(
		restore,
		/\(read with `git cat-file -p <blob id>`, written with the file tools\)/,
		'the restore does not read with git cat-file and write with the file tools',
	);
	assert.match(restore, /\band change nothing else\b/, 'the restore may change more than the two files');
	const validate = sentences.find((sentence) => sentence.includes('`openspec validate <change> --strict` before replying'));
	assert.ok(validate, 'the amendment does not run openspec validate --strict before replying');
	assert.match(validate, /\bas the validate bullet below states\b/, 'the amendment does not defer to the validate bullet');
	assert.ok(
		section.indexOf('- **Amendment.**') < section.indexOf('- **Validate before replying.**'),
		'the validate bullet the amendment points to is not below it',
	);
});

test('deliver-pr Pull request omits Design enmendado without a re-plan, names the restored pre-amendment files and still posts the what-change Doubt as its comment', () => {
	const section = markdownSection(deliverPrSkill(), 'Pull request');
	const sentences = sentencesOf(section);
	const design = sentences.find((sentence) => sentence.includes('"Design enmendado"'));
	assert.ok(design, 'deliver-pr › Pull request has no "Design enmendado" bullet');
	assert.match(design, /\bunder the heading `## Design enmendado`/, 'the Design enmendado section has no heading');
	assert.match(
		design,
		/\bthe restore of the pre-amendment `design\.md` and `tasks\.md`/,
		'the Design enmendado section does not name the restored files',
	);
	assert.match(design, /\bomit it — not `None` — when the run did not re-plan\b/, 'the Design enmendado section is not omitted without a re-plan');
	const doubt = sentences.find((sentence) => sentence.includes('`what-change`'));
	assert.ok(doubt, 'deliver-pr › Pull request does not place the what-change Doubt');
	assert.match(doubt, /\bahead of "Plan"/, 'the what-change Doubt is not placed ahead of Plan');
	assert.ok(
		sentences.includes('It is still posted as its own Doubt comment (Comments).'),
		'the what-change Doubt is no longer posted as its Doubt comment',
	);
	assert.ok(
		sentences.includes('Follow-ups and doubts are PR comments (Comments), never body sections.'),
		'the Follow-ups and doubts comment rule changed',
	);
});

test('leader step 10 places Design enmendado between Decisions and Doubts, carries it into the PR body and omits it without a re-plan', () => {
	const step = leaderNumberedStep(10);
	const decisions = step.indexOf('\n    - **Decisions** —');
	const design = step.indexOf('\n    - **Design enmendado** —');
	const doubts = step.indexOf('\n    - **Doubts** —');
	assert.ok(decisions !== -1 && design !== -1 && doubts !== -1, 'step 10 lost its Decisions, Design enmendado or Doubts section');
	assert.ok(decisions < design && design < doubts, 'step 10 does not place Design enmendado between Decisions and Doubts');
	const section = step.slice(design, doubts);
	assert.match(section, /\bcarried into the PR body as `## Design enmendado`/, 'Design enmendado is not carried into the PR body');
	assert.match(section, /\bOmit it — not `None` — when the run did not re-plan\b/, 'Design enmendado is not omitted without a re-plan');
	assert.match(
		step.slice(doubts),
		/\bafter the early-end notice when the run ended unapproved\b/,
		'the what-change Doubt is not placed after the early-end notice on an unapproved end',
	);
});

const runMetricsPhases = Object.keys(aggregate([]).total.phases);

test('leader step 1 creates the metrics file, records the seven phase milestones and the counters, and marks a resumed run without back-filling', () => {
	const metrics = leaderNumberedStep(1)
		.split('\n')
		.filter((line) => line.includes('`openspec/progress/metrics_{change}.md`'))
		.join('\n');
	assert.notEqual(metrics, '', 'leader step 1 does not name `openspec/progress/metrics_{change}.md`');
	assert.match(metrics, /\bcreates?\b[^.]*`openspec\/progress\/metrics_\{change\}\.md`/, 'leader step 1 does not create the metrics file');
	assert.ok(runMetricsPhases.length > 0, 'scripts/harness/run-metrics.mjs aggregates no phase');
	for (const phase of runMetricsPhases) {
		assert.ok(metrics.includes(`\`${phase}\``), `the step 1 metrics record lost the phase \`${phase}\``);
	}
	assert.match(metrics, /\bmilestones?\b/, 'the step 1 metrics record does not record phase milestones');
	assert.match(metrics, /\bcounters?\b/, 'the step 1 metrics record keeps no counters');
	assert.ok(metrics.includes('`resumed`'), 'the step 1 metrics record does not mark a resumed run `resumed`');
	assert.match(metrics, /\b(?:never|without) back-fill/, 'the step 1 metrics record may back-fill a gap a resumed run did not observe');
});

test('leader step 10 places Métricas after Rollback, builds it from the metrics file, carries it into the PR body and shows it in the final result under --no-pr', () => {
	const step = leaderNumberedStep(10);
	const rollback = step.indexOf('\n    - **Rollback** —');
	const metrics = step.indexOf('\n    - **Métricas** —');
	assert.ok(rollback !== -1 && metrics !== -1, 'step 10 lost its Rollback section or has no Métricas section');
	assert.ok(rollback < metrics, 'step 10 does not place Métricas after Rollback');
	const section = step.slice(metrics).split('\n')[1];
	assert.ok(section.includes('`openspec/progress/metrics_{change}.md`'), 'the step 10 Métricas section is not built from the metrics file');
	assert.match(section, /\bcarried into the PR body as `## Métricas`/, 'the step 10 Métricas section is not carried into the PR body');
	assert.match(
		section,
		/`--no-pr`[^.]*\bfinal result\b|\bfinal result\b[^.]*`--no-pr`/,
		'the step 10 Métricas section is not shown in the final result under --no-pr',
	);
	assert.doesNotMatch(section, /\bOmit it\b/, 'the step 10 Métricas section can be omitted');
});

test('deliver-pr Pull request writes ## Métricas after Rollback with a table and the one-line hidden run-metrics JSON, on an unapproved end too', () => {
	const bullet = markdownSection(deliverPrSkill(), 'Pull request')
		.split('\n')
		.find((line) => /^- "Métricas"/.test(line));
	assert.ok(bullet, 'deliver-pr › Pull request has no "Métricas" bullet');
	assert.ok(bullet.includes('`## Métricas`'), 'the "Métricas" bullet does not write the heading `## Métricas`');
	assert.match(
		bullet,
		/`## Métricas`[^.]*\bafter\b[^.]*\bRollback\b|\bafter\b[^.]*\bRollback\b[^.]*`## Métricas`/,
		'the `## Métricas` section is not placed after Rollback',
	);
	assert.match(bullet, /\btable\b/, 'the `## Métricas` section has no table');
	assert.ok(bullet.includes('`<!-- run-metrics {"v":3,'), 'the `## Métricas` section lost its hidden `<!-- run-metrics {"v":3,…} -->` comment');
	assert.ok(bullet.includes('} -->`'), 'the hidden run-metrics comment is not closed on the same line');
	assert.match(bullet, /\bone line\b/, 'the hidden run-metrics comment is not kept on one line');
	for (const field of ['v', 'issue', 'change', 'lane', 'size', 'environments', 'context', 'resumed', 'verdict', 'phases', 'counts']) {
		assert.ok(bullet.includes(`\`${field}\``), `the run-metrics JSON lost its field \`${field}\``);
	}
	assert.match(bullet, /\bunapproved end\b/, 'the `## Métricas` section is not written on an unapproved end');
	assert.doesNotMatch(bullet, /\bomit it\b/i, 'the `## Métricas` section can be omitted');
});

test('deliver-pr CI loop updates the Métricas section and its run-metrics comment with the deliver and ci end times in the same body update', () => {
	const update = sentencesOf(markdownSection(deliverPrSkill(), 'CI loop')).find((sentence) => sentence.includes('`run-metrics`'));
	assert.ok(update, 'deliver-pr › CI loop does not update the run-metrics comment');
	assert.match(update, /\bMétricas\b/, 'the CI loop update does not cover the Métricas section');
	assert.match(
		update,
		/`deliver`[^.]*`ci`[^.]*\bend times?\b|\bend times?\b[^.]*`deliver`[^.]*`ci`/,
		'the CI loop update does not record the deliver and ci end times',
	);
	assert.match(update, /\bsame body update\b/, 'the CI loop update is not made in the same body update');
});

test('deliver-pr CI loop publishes the ci start with the deliver and ci end times in the run-metrics comment, since the pull request carries no ci time when it is opened', () => {
	const update = sentencesOf(markdownSection(deliverPrSkill(), 'CI loop')).find((sentence) => sentence.includes('`run-metrics`'));
	assert.ok(update, 'deliver-pr › CI loop does not update the run-metrics comment');
	const published = update.slice(update.indexOf('`run-metrics`'));
	assert.match(
		published,
		/`ci`[^.]*\bstart\b|\bstart\b[^.]*`ci`/,
		'the CI loop body update does not publish the ci start, so ci.start never reaches the run-metrics JSON',
	);
	assert.match(published, /`deliver`[^.]*\bend\b/, 'the CI loop body update does not publish the deliver end');
	assert.match(published, /`ci`[^.]*\bend\b/, 'the CI loop body update does not publish the ci end');
});

test('leader step 1 keeps the metrics file a progress report that step 11c never stages and deliver-pr Progress cleanup deletes', () => {
	const record = sentencesOf(leaderNumberedStep(1)).find((sentence) => /\bstep 11c\b/.test(sentence));
	assert.ok(record, 'leader step 1 does not say step 11c never stages the metrics file');
	assert.match(record, /^The file is a progress report\b/, 'leader step 1 does not call the metrics file a progress report');
	assert.match(record, /\bstep 11c never stages it\b/, 'leader step 1 lets step 11c stage the metrics file');
	assert.match(
		record,
		/`deliver-pr` › Progress cleanup deletes it\b/,
		'leader step 1 does not leave the metrics file to deliver-pr › Progress cleanup',
	);
	assert.match(
		leaderNumberedStep(11),
		/^\s+c\. Never stage `openspec\/progress\/\*` files\./m,
		'leader step 11c no longer refuses to stage openspec/progress/*',
	);
	assert.match(
		markdownSection(deliverPrSkill(), 'Progress cleanup'),
		/\bdelete `openspec\/progress\/\*\.md`/,
		'deliver-pr › Progress cleanup no longer deletes openspec/progress/*.md',
	);
});

test('the harness README documents pnpm harness:metrics with the package.json command, its silent and reported skips, its exit 0 and its on-demand use', () => {
	const manifest = JSON.parse(readSourceText(join(repoRoot, 'package.json'), 'utf8'));
	assert.equal(
		manifest.scripts['harness:metrics'],
		'node scripts/harness/run-metrics.mjs',
		'package.json harness:metrics does not run scripts/harness/run-metrics.mjs',
	);
	const readme = harnessReadme();
	const entry = readme.match(/^- `pnpm harness:metrics` \(`([^`]+)`\)(.*)$/m);
	assert.ok(entry, 'the README lost its `pnpm harness:metrics` (`<command>`) line');
	assert.equal(entry[1], `${manifest.scripts['harness:metrics']} [--json]`, 'the README harness:metrics command differs from package.json');
	const prose = entry[2];
	assert.ok(
		prose.includes('`<!-- run-metrics {"v":1,…} -->`'),
		'the README harness:metrics line does not name the hidden run-metrics comment it reads',
	);
	assert.match(prose, /\bcount, median and p90\b/, 'the README harness:metrics line does not name the count, median and p90 it prints');
	assert.match(prose, /\bper lane and per size\b/, 'the README harness:metrics line does not split the stats per lane and per size');
	assert.match(prose, /\bwith no metrics silently\b/, 'the README harness:metrics line does not skip a PR with no metrics silently');
	assert.match(
		prose,
		/\breports on stderr and skips one whose JSON does not parse\b/,
		'the README harness:metrics line does not report a PR whose JSON does not parse',
	);
	assert.match(prose, /\bexits 0\b/, 'the README harness:metrics line does not exit 0 on skipped PRs');
	assert.match(prose, /\bno CI job and no dashboard\b/, 'the README harness:metrics line lets a CI job or a dashboard read it');
});

test('deliver-pr Pull request writes the v3 run-metrics JSON with rounds, approvals and quality, postMerge always null, and still reads the v1 and v2 comments of older pull requests', () => {
	const bullet = markdownSection(deliverPrSkill(), 'Pull request')
		.split('\n')
		.find((line) => /^- "Métricas"/.test(line));
	assert.ok(bullet, 'deliver-pr › Pull request has no "Métricas" bullet');
	assert.ok(bullet.includes('`<!-- run-metrics {"v":3,…} -->`'), 'the `## Métricas` section does not write the v3 run-metrics comment');
	assert.match(bullet, /`v` \(the schema version, `3`;/, 'the run-metrics JSON does not carry the schema version 3');
	assert.match(
		bullet,
		/still reads the `<!-- run-metrics \{"v":1,…\} -->` and `<!-- run-metrics \{"v":2,…\} -->` comments of older pull requests/,
		'deliver-pr no longer says run-metrics.mjs reads the v1 and v2 comments of older pull requests',
	);
	const roundKeys = bullet.match(/`rounds` \(one object `\{([^}`]*)\}` per round of the metrics file/);
	assert.ok(roundKeys, 'the run-metrics JSON lost its `rounds` field');
	for (const key of ['n', 'kind', 'start', 'end', 'resumed', 'critical', 'warning', 'confirmedCritical']) {
		assert.ok(roundKeys[1].split(',').includes(`"${key}"`), `the run-metrics JSON rounds lost the key "${key}"`);
	}
	assert.match(bullet, /`confirmedCritical` the round's `confirmed` count/, 'the round `confirmedCritical` is not the round confirmed count');
	assert.match(bullet, /`\[\]` for a run with no review/, 'a run with no review does not write an empty `rounds` list');
	assert.match(
		bullet,
		/`approvals` \(`\{"count","waitMinutes"\}`, the JSON that `node scripts\/harness\/run-metrics\.mjs approvals openspec\/progress\/approvals\.md` prints\)/,
		'the run-metrics JSON lost its `approvals` field or its source',
	);
	assert.match(
		bullet,
		/`quality` \(`\{"ciFixRounds","preflightRounds","postMerge"\}`/,
		'the run-metrics JSON lost its `quality` field or one of its signals',
	);
	assert.match(bullet, /`postMerge` always null/, 'the run-metrics `postMerge` slot is no longer always null');
});

test('leader step 1 records each review panel round with its kind, its start and end lines, its findings line and a resumed mark, and no round line for a run with no review', () => {
	const sentences = sentencesOf(leaderNumberedStep(1));
	const record = sentences.find((sentence) => sentence.startsWith('Record every review panel round of the run'));
	assert.ok(record, 'leader step 1 does not record every review panel round');
	assert.ok(record.includes('`round <N> <kind> start <ISO-8601 UTC>` when its lenses are launched'), 'leader step 1 lost the round start line');
	assert.ok(
		record.includes('`round <N> <kind> end <ISO-8601 UTC>` when its `finalize` has written the verdict'),
		'leader step 1 lost the round end line',
	);
	assert.match(record, /`round <N> findings critical=<c> warning=<w> confirmed=<k>[^`]*`/, 'leader step 1 lost the round findings line');
	assert.match(
		record,
		/`<k>` the number of that round's verifier reports that replied `CONFIRMED`/,
		'the round confirmed count is not the verifier CONFIRMED replies',
	);
	const kinds = sentences.find((sentence) => sentence.startsWith('`<kind>` is `first`'));
	assert.ok(kinds, 'leader step 1 does not define the round kinds');
	for (const kind of ['first', 'fix', 'polish', 'post-approval']) {
		assert.ok(kinds.includes(`\`${kind}\``), `leader step 1 lost the round kind \`${kind}\``);
	}
	assert.ok(!kinds.includes('`leftover`'), 'leader step 1 still records the round kind `leftover`');
	assert.ok(!kinds.includes('`guardrails`'), 'leader step 1 still records the round kind `guardrails` of the removed curator guardrail round');
	assert.ok(sentences.includes('A run with no review records no round line.'), 'leader step 1 records a round line for a run with no review');
	assert.match(
		leaderNumberedStep(1),
		/appends `round <N> resumed` for a round that has a start line and no end line/,
		'leader step 1 does not mark a resumed round',
	);
});

test('leader step 1 sends ciFixRounds and preflightRounds to the run-metrics quality object and never to counts', () => {
	assert.match(
		leaderNumberedStep(1),
		/two counters whose values go to the JSON's `quality` object and never to `counts`: `ciFixRounds` \(each fix-and-push round of the `deliver-pr` CI loop\) and `preflightRounds` \(each `deliver-pr` Preflight dispatch\)/,
		'leader step 1 does not keep ciFixRounds and preflightRounds for the quality object',
	);
});

test('leader step 1 takes a standalone issue size from step 4, which maps the Escalation Table row to S, M or L', () => {
	assert.match(
		leaderNumberedStep(1),
		/for a standalone issue, the size step 4 records for its entry \(the largest when the block has several\)/,
		'leader step 1 does not take a standalone issue size from step 4',
	);
	assert.ok(
		leaderNumberedStep(4).includes(
			"A standalone entry's size is S, M or L from its Escalation Table row (Trivial → S, Medium → M, Complex or Very Complex → L), recorded in the plan.",
		),
		'leader step 4 does not map a standalone entry size from its Escalation Table row',
	);
});

test('leader step 10 Métricas shows the rounds table, the approvals from run-metrics approvals and the quality signals', () => {
	const step = leaderNumberedStep(10);
	const metrics = step.indexOf('\n    - **Métricas** —');
	assert.notEqual(metrics, -1, 'step 10 has no Métricas section');
	const section = step.slice(metrics).split('\n')[1];
	assert.match(
		section,
		/a rounds table with one row per round line of step 1 \(kind, start, end, duration and the findings as critical \/ warning \/ confirmed\b[^;]*, a `resumed` round marked so\), absent when the run had no review/,
		'the step 10 Métricas section lost its rounds table',
	);
	assert.ok(
		section.includes('the wait minutes that `node scripts/harness/run-metrics.mjs approvals openspec/progress/approvals.md` prints'),
		'the step 10 Métricas section does not take the approvals from run-metrics approvals',
	);
	assert.match(section, /the quality signals `ciFixRounds` and `preflightRounds`/, 'the step 10 Métricas section lost its quality signals');
});

test('leader step 1 Run metrics deletes a stale approvals log on a new run and keeps it on a resumed run', () => {
	const staleLogClause =
		', deleting a stale `openspec/progress/approvals.md` first so the run counts only its own approvals (a resumed run keeps it)';
	const pin = /deleting a stale `openspec\/progress\/approvals\.md` first so the run counts only its own approvals \(a resumed run keeps it\)/;
	const runMetricsBullet = (step) => step.split('\n').find((line) => line.startsWith('   - **Run metrics** —')) ?? '';
	const bullet = runMetricsBullet(leaderNumberedStep(1));
	assert.notEqual(bullet, '', 'leader step 1 has no Run metrics bullet');
	assert.match(bullet, pin, 'leader step 1 › Run metrics does not delete a stale approvals log on a new run');
	assert.ok(bullet.includes(staleLogClause), 'leader step 1 › Run metrics lost the exact stale approvals log clause');
	assert.doesNotMatch(bullet.replace(staleLogClause, ''), pin, 'the pin still matches the Run metrics bullet once its clause is removed');
});

test('deliver-pr counts each accepted Preflight dispatch in preflightRounds and each CI loop fix-and-push round in ciFixRounds', () => {
	assert.match(
		markdownSection(deliverPrSkill(), 'Preflight'),
		/Each dispatch the API accepts, this one and the one after every fix round below, adds 1 to the `preflightRounds` counter of `openspec\/progress\/metrics_\{change\}\.md`/,
		'deliver-pr › Preflight does not count its dispatches in preflightRounds',
	);
	assert.match(
		markdownSection(deliverPrSkill(), 'CI loop'),
		/Each fix-and-push round of this loop, a UI-evidence fix included \(it counts toward the same cap\), adds 1 to the `ciFixRounds` counter of `openspec\/progress\/metrics_\{change\}\.md`/,
		'deliver-pr › CI loop does not count its fix-and-push rounds in ciFixRounds',
	);
	assert.match(
		markdownSection(deliverPrSkill(), 'CI loop'),
		/refresh its `approvals` \(the `approvals` summary run again\) and its `quality` \(the current `ciFixRounds` and `preflightRounds`\)/,
		'deliver-pr › CI loop does not refresh approvals and quality in the run-metrics comment',
	);
});

const staleApprovalsLogClause =
	', deleting a stale `openspec/progress/approvals.md` first so the run counts only its own approvals (a resumed run keeps it)';

function leaderRunMetricsBullet() {
	return (
		leaderNumberedStep(1)
			.split('\n')
			.find((line) => line.startsWith('   - **Run metrics** —')) ?? ''
	);
}

function leaderStepTenMetricsSection() {
	const step = leaderNumberedStep(10);
	const start = step.indexOf('\n    - **Métricas** —');
	assert.notEqual(start, -1, 'step 10 has no Métricas section');
	return step.slice(start).split('\n')[1];
}

function deliverPrMetricsBullet() {
	const bullet = markdownSection(deliverPrSkill(), 'Pull request')
		.split('\n')
		.find((line) => /^- "Métricas"/.test(line));
	assert.ok(bullet, 'deliver-pr › Pull request has no "Métricas" bullet');
	return bullet;
}

test('leader step 1 Run metrics deletes a stale tokens.md and creates an empty one on a fresh run, and keeps it on a resumed run', () => {
	const bullet = leaderRunMetricsBullet();
	assert.notEqual(bullet, '', 'leader step 1 has no Run metrics bullet');
	const tokens = sentencesOf(bullet.replace(staleApprovalsLogClause, ''))
		.filter((sentence) => sentence.includes('`openspec/progress/tokens.md`'))
		.join(' ');
	assert.notEqual(tokens, '', 'leader step 1 › Run metrics does not name `openspec/progress/tokens.md`');
	assert.match(
		tokens,
		/\bdelet\w* a stale `openspec\/progress\/tokens\.md`/,
		'leader step 1 › Run metrics does not delete a stale tokens.md on a fresh run',
	);
	assert.match(
		tokens,
		/\b(?:creat\w*|writ\w*) an empty `openspec\/progress\/tokens\.md`/,
		'leader step 1 › Run metrics does not create an empty tokens.md',
	);
	assert.match(tokens, /\ba resumed run keeps\b/, 'leader step 1 › Run metrics does not keep tokens.md on a resumed run');
});

test('leader step 1 starts the OTel receiver in the background only when its health probe does not answer', () => {
	const receiver = sentencesOf(leaderNumberedStep(1)).find((sentence) => sentence.includes('`scripts/harness/otel-receiver.mjs`'));
	assert.ok(receiver, 'leader step 1 does not name `scripts/harness/otel-receiver.mjs`');
	assert.match(
		receiver,
		/\bstarts?\b[^;]*\bin the background\b|\bin the background\b[^;]*\bstarts?\b/,
		'leader step 1 does not start the receiver in the background',
	);
	assert.match(
		receiver,
		/\bonly when\b[^;]*\bprobe\b[^;]*\bdoes not answer\b/,
		'leader step 1 does not start the receiver only when its health probe does not answer',
	);
});

test('leader step 1 never starts the receiver nor creates tokens.md on a Codex run', () => {
	const codex = sentencesOf(leaderNumberedStep(1)).find(
		(sentence) => /\bCodex\b/.test(sentence) && sentence.includes('tokens.md') && /\breceiver\b/.test(sentence),
	);
	assert.ok(codex, 'leader step 1 does not say what a Codex run does with the receiver and tokens.md');
	assert.match(
		codex,
		/\bCodex run\b[^.]*\b(?:neither|never|does neither)\b/,
		'leader step 1 lets a Codex run start the receiver or create tokens.md',
	);
});

test('leader step 1 adds refuted to the round findings line and one lens line per lens, copied from the finalize Metrics line and never counted by hand', () => {
	const step = leaderNumberedStep(1);
	assert.match(step, /`round <N> findings [^`]*\brefuted=<r>[^`]*`/, 'the round findings line has no refuted=<r>');
	assert.ok(step.includes('`round <N> lens <lens>[_<env>] critical=<c> warning=<w>`'), 'leader step 1 has no per-lens round line');
	const lens = sentencesOf(step).find((sentence) => sentence.includes('`round <N> lens <lens>[_<env>] critical=<c> warning=<w>`'));
	assert.match(lens, /\bper lens\b/, 'the lens round line is not written once per lens');
	const source = sentencesOf(step)
		.filter((sentence) => sentence.includes('refuted=<r>') || sentence.includes('`round <N> lens'))
		.join(' ');
	assert.match(source, /`Metrics:`/, 'the refuted and per-lens counts are not copied from the `Metrics:` line');
	assert.match(source, /`finalize`/, 'the refuted and per-lens counts are not taken from what `finalize` prints');
	assert.match(source, /\bnever count\w* by hand\b/, 'the refuted and per-lens counts may be counted by hand');
});

test('leader step 10 Métricas adds the diff size and the refuted and per-lens findings, and a Tokens table printed by run-metrics tokens --table, never by hand', () => {
	const section = leaderStepTenMetricsSection();
	assert.match(section, /\bdiff size\b/, 'the step 10 Métricas table has no diff size');
	assert.ok(section.includes('run-metrics.mjs diff'), 'the step 10 diff size does not come from run-metrics.mjs diff');
	assert.match(section, /a rounds table\b[^;]*\brefuted\b/, 'the step 10 rounds table has no refuted findings');
	assert.match(section, /a rounds table\b[^;]*\bper lens\b/, 'the step 10 rounds table has no per-lens findings');
	assert.match(section, /\ba `Tokens` table\b/, 'the step 10 Métricas section has no `Tokens` table');
	assert.match(
		section,
		/`node scripts\/harness\/run-metrics\.mjs tokens [^`]*--table`/,
		'the step 10 `Tokens` table is not printed by run-metrics.mjs tokens --table',
	);
	assert.match(section, /\bnever (?:built |written )?by hand\b/, 'the step 10 `Tokens` table may be built by hand');
	assert.ok(section.includes('«no medido (<reason>)»'), 'a null token figure does not read «no medido (<reason>)»');
});

test('leader step 10 Métricas puts both tables in the final result under --no-pr, with the diff from run-metrics diff --worktree', () => {
	const noPr = sentencesOf(leaderStepTenMetricsSection())
		.filter((sentence) => sentence.includes('`--no-pr`'))
		.join(' ');
	assert.notEqual(noPr, '', 'the step 10 Métricas section says nothing about --no-pr');
	assert.match(noPr, /\bboth tables\b/, 'under --no-pr the final result does not carry both tables');
	assert.ok(noPr.includes('diff --worktree'), 'under --no-pr the diff size does not come from run-metrics diff --worktree');
});

test('deliver-pr Pull request writes the v3 tokens, diff, refuted and byLens fields and the Tokens table right after the Métricas table', () => {
	const bullet = deliverPrMetricsBullet();
	assert.match(bullet, /`tokens` \(/, 'the run-metrics JSON has no `tokens` field');
	assert.match(bullet, /`tokens` \([^;]*?run-metrics\.mjs tokens\b/, 'the run-metrics `tokens` field is not the JSON run-metrics.mjs tokens prints');
	assert.match(bullet, /`diff` \(/, 'the run-metrics JSON has no `diff` field');
	assert.match(
		bullet,
		/`diff` \([^;]*?`(?:node )?scripts\/harness\/run-metrics\.mjs diff --base origin\/<base>`/,
		'the run-metrics `diff` field does not come from run-metrics.mjs diff --base origin/<base>',
	);
	const roundKeys = bullet.match(/`rounds` \(one object `\{([^}`]*)\}`/);
	assert.ok(roundKeys, 'the run-metrics JSON lost its `rounds` field');
	for (const key of ['refuted', 'byLens']) {
		assert.ok(roundKeys[1].split(',').includes(`"${key}"`), `the run-metrics JSON rounds have no key "${key}"`);
	}
	assert.match(
		bullet,
		/\bthe `Tokens` table\b[^;]{0,200}?\bright after the (?:Métricas )?table\b/,
		'deliver-pr does not put the `Tokens` table right after the Métricas table',
	);
});

test('leader step 10 Métricas prints the Tokens table with --codex on a Codex run', () => {
	assert.match(
		leaderStepTenMetricsSection(),
		/`node scripts\/harness\/run-metrics\.mjs tokens [^`]*--table`[^.;(]{0,40}\(with `--codex` on a Codex run\)/,
		'the step 10 `Tokens` table call does not pass --codex on a Codex run',
	);
});

test('deliver-pr Pull request writes the run-metrics tokens field with --codex on a Codex run', () => {
	assert.match(
		deliverPrMetricsBullet(),
		/`tokens` \([^;]*?run-metrics\.mjs tokens\b[^;]*?\bwith `--codex` on a Codex run\b/,
		'the run-metrics `tokens` field is not printed with --codex on a Codex run',
	);
});

test('deliver-pr CI loop refreshes the tokens in the same closing body update, since the exporter sends in intervals', () => {
	const update = sentencesOf(markdownSection(deliverPrSkill(), 'CI loop')).find((sentence) => sentence.includes('`run-metrics`'));
	assert.ok(update, 'deliver-pr › CI loop does not update the run-metrics comment');
	assert.match(update, /\bits `tokens`/, 'the CI loop body update does not refresh the run-metrics `tokens`');
	assert.ok(update.includes('run-metrics.mjs tokens'), 'the CI loop does not re-run run-metrics.mjs tokens');
	assert.match(update, /\bintervals?\b/, 'the CI loop does not say the exporter sends in intervals');
	assert.match(update, /\bsame body update\b/, 'the tokens refresh is not made in the same body update');
});

test('deliver-pr says the metrics never block the delivery', () => {
	const sentence = sentencesOf(deliverPrSkill()).find(
		(candidate) => /\b(?:metrics|Métricas|tokens)\b/.test(candidate) && /\bnever blocks? the delivery\b/.test(candidate),
	);
	assert.ok(sentence, 'deliver-pr does not say the metrics never block the delivery');
});

test('the harness README names the telemetry variables to set and never sets OTEL_LOG_USER_PROMPTS', () => {
	const telemetry = sourceLine(harnessReadmePath, '**Token telemetry.**', 'the README lost its Token telemetry paragraph');
	for (const variable of [
		'CLAUDE_CODE_ENABLE_TELEMETRY=1',
		'OTEL_LOGS_EXPORTER=otlp',
		'OTEL_METRICS_EXPORTER=none',
		'OTEL_EXPORTER_OTLP_PROTOCOL=http/json',
		'OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318',
	]) {
		assert.ok(telemetry.includes(`\`${variable}\``), `the README telemetry paragraph does not name \`${variable}\``);
	}
	assert.match(telemetry, /`OTEL_LOG_USER_PROMPTS` is never set/, 'the README does not say OTEL_LOG_USER_PROMPTS is never set');
});

test('the harness README documents the receiver port, its per-machine log, its health probe and that the log can be deleted between runs', () => {
	const receiver = harnessReadme()
		.split('\n')
		.find((line) => line.includes('otel-events.jsonl'));
	assert.ok(receiver, 'the README does not name the receiver log `~/.cache/fluxput/otel-events.jsonl`');
	assert.ok(receiver.includes('~/.cache/fluxput/otel-events.jsonl'), 'the README receiver log path differs from the receiver default');
	assert.ok(receiver.includes('`scripts/harness/otel-receiver.mjs`'), 'the README receiver paragraph does not name the receiver script');
	assert.match(receiver, /\b4318\b/, 'the README does not name the receiver port 4318');
	assert.match(receiver, /\bGET \/health\b/, 'the README does not document the receiver health probe');
	assert.match(receiver, /\bper machine\b|\bper-machine\b/, 'the README does not say the log is per machine');
	assert.match(
		receiver,
		/\bdelet\w*\b[^|]{0,120}?\bbetween runs\b|\bbetween runs\b[^|]{0,120}?\bdelet/,
		'the README does not say the receiver log can be deleted between runs',
	);
});

test('the harness README documents that record-agent-session writes tokens.md only when it exists', () => {
	const hook = harnessReadme()
		.split('\n')
		.find((line) => line.includes('`record-agent-session'));
	assert.ok(hook, 'the README does not document the record-agent-session session hook');
	assert.ok(hook.includes('`openspec/progress/tokens.md`'), 'the README session hook paragraph does not name `openspec/progress/tokens.md`');
	assert.match(
		hook,
		/`openspec\/progress\/tokens\.md`[^;]{0,60}\b(?:exists|does not exist)\b/,
		'the README does not say the session hook writes tokens.md only when it exists',
	);
});

test('the harness README documents the tokens and diff subcommands, the v3 comment and every «no medido» reason', () => {
	const readme = harnessReadme();
	assert.match(readme, /`node scripts\/harness\/run-metrics\.mjs tokens [^`]+`/, 'the README does not document run-metrics.mjs tokens');
	assert.match(
		readme,
		/`node scripts\/harness\/run-metrics\.mjs diff [^`]*--base [^`]+`/,
		'the README does not document run-metrics.mjs diff --base',
	);
	assert.match(readme, /`[^`]*--worktree[^`]*`/, 'the README does not document run-metrics.mjs diff --worktree');
	const perRun = readme.split('\n').find((line) => line.startsWith('**Per-run metrics.**'));
	assert.ok(perRun, 'the README lost its Per-run metrics paragraph');
	assert.ok(perRun.includes('`<!-- run-metrics {"v":3,…} -->`'), 'the README Per-run metrics paragraph does not name the v3 comment');
	const unmeasured = readme.split('\n').find((line) => line.includes('no medido'));
	assert.ok(unmeasured, 'the README does not document «no medido»');
	for (const reason of ['Codex', 'receptor no disponible', 'sin sesiones', 'telemetría no activada']) {
		assert.ok(unmeasured.includes(`\`${reason}\``), `the README «no medido» paragraph does not name the reason \`${reason}\``);
	}
	assert.ok(!unmeasured.includes('`sin eventos`'), 'the README «no medido» paragraph still names the reason `sin eventos`');
});

test('the harness README says Claude Code ignores the telemetry variables in project settings and where they must be set', () => {
	const telemetry = sourceLine(harnessReadmePath, '**Token telemetry.**', 'the README lost its Token telemetry paragraph');
	assert.match(
		telemetry,
		/\bignor(?:es|ed|e)\b[^.]{0,160}\bproject\b/,
		'the README does not say the telemetry variables are ignored in project settings',
	);
	assert.ok(telemetry.includes('`~/.claude/settings.json`'), 'the README does not name the user settings `~/.claude/settings.json`');
	assert.match(telemetry, /\bmanaged settings\b/, 'the README does not name the managed settings');
	assert.match(telemetry, /\bshell\b/, 'the README does not name the shell environment');
	assert.match(telemetry, /\bcloud environment\b/, "the README does not name the cloud environment's variables");
	assert.doesNotMatch(
		telemetry,
		/every Claude session of the repository exports/,
		'the README still says the project settings make every Claude session export its events',
	);
});

test('the pr-delivery spec enables the telemetry export outside the repository settings, never through the project configuration', () => {
	const spec = readSourceText(join(repoRoot, 'openspec/specs/pr-delivery/spec.md'), 'utf8');
	assert.ok(
		!spec.includes('The project configuration SHALL enable that export'),
		'the pr-delivery spec still lets the project configuration enable the telemetry export',
	);
	const exportSentence = sentencesOf(spec).find(
		(sentence) => /\bexport\b/.test(sentence) && /\boutside the repository'?s?\b[^.]{0,40}\bsettings\b/.test(sentence),
	);
	assert.ok(exportSentence, 'the pr-delivery spec does not say the telemetry export is enabled outside the repository settings');
	assert.match(exportSentence, /\bSHALL\b[^.]*\benabl/, 'the pr-delivery spec sentence does not require the export to be enabled');
});

test('the harness README takes each round refuted and per-lens counts from the Metrics line finalize prints and never counts them by hand', () => {
	assert.ok(
		readFileSync(join(repoRoot, 'scripts', 'harness', 'review-consolidate.mjs'), 'utf8').includes("'Metrics: '"),
		'review-consolidate.mjs finalize no longer prints a `Metrics:` line',
	);
	const metrics = sentencesOf(harnessReadme()).find((sentence) => sentence.includes('`Metrics: refuted=<r>'));
	assert.ok(metrics, 'the README does not document the `Metrics: refuted=<r> …` line of finalize');
	assert.ok(
		metrics.includes('`node scripts/harness/review-consolidate.mjs finalize`'),
		'the README `Metrics:` line is not the one review-consolidate.mjs finalize prints',
	);
	assert.match(metrics, /\bper-lens findings\b/, 'the README `Metrics:` line does not carry the per-lens findings');
	assert.match(metrics, /\bnever counts? (?:them )?by hand\b/, 'the README lets the leader count the refuted and per-lens findings by hand');
});

test('leader step 1 never stops the run when the OTel receiver cannot start', () => {
	const failure = sentencesOf(leaderNumberedStep(1)).find((sentence) => /\ba receiver that cannot start\b/.test(sentence));
	assert.ok(failure, 'leader step 1 does not say what happens when the receiver cannot start');
	assert.match(
		failure,
		/\ba receiver that cannot start\b[^.]*\bnever stops the run\b/,
		'leader step 1 lets a receiver that cannot start stop the run',
	);
});

test('the harness README lets the receiver log be deleted between runs but never while a run is in progress, and its CLI exits 1 on a taken port', () => {
	const sentences = sentencesOf(harnessReadme());
	const deletion = sentences.find((sentence) => sentence.includes('otel-events.jsonl') && /\bbetween runs\b/.test(sentence));
	assert.ok(deletion, 'the README does not say when the receiver log can be deleted');
	assert.match(deletion, /\bnever while a run is in progress\b/, 'the README lets the receiver log be deleted while a run is in progress');
	const port = sentences.find((sentence) => sentence.includes('`EADDRINUSE`'));
	assert.ok(port, 'the README does not say what the receiver does when its port is taken');
	assert.match(port, /\bexits 1 when the port is already taken\b/, 'the README receiver does not exit 1 on a taken port');
});

test('the harness README harness:metrics line reads the v3 comments and builds its tokens table over the v3 runs only', () => {
	const entry = harnessReadme().match(/^- `pnpm harness:metrics` \(`[^`]+`\)(.*)$/m);
	assert.ok(entry, 'the README lost its `pnpm harness:metrics` line');
	const prose = entry[1];
	for (const version of [3, 2, 1]) {
		assert.ok(prose.includes(`\`<!-- run-metrics {"v":${version},…} -->\``), `the README harness:metrics line does not read the v${version} comment`);
	}
	assert.match(prose, /\ba tokens table\b[^;]*\bover the v3 runs only\b/, 'the README harness:metrics tokens table does not count only the v3 runs');
	assert.match(prose, /\ba v1 or v2 run never toward the tokens\b/, 'the README harness:metrics line counts a v1 or v2 run toward the tokens');
});

test('the epic routine amendment comment says the design was amended and why', () => {
	const epic = epicRoutine();
	const phase = sliceBetween(epic, /^## PHASE 4 /m, /^## /m, 'epic routine Phase 4');
	assert.match(
		phase,
		/\bpost one informative comment on the claimed Linear issue saying the design was amended and why\b/,
		'the epic routine amendment comment does not say the design was amended and why',
	);
});

test('the re-plan bound pasted into a routine or a skill is reported as a restatement outside the leader', () => {
	const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
	try {
		for (const { dir } of ownershipGlobs) cpSync(join(repoRoot, dir), join(root, dir), { recursive: true });
		const files = collectSourceFiles(root, ownershipGlobs);
		const rule = ownedRules.find((candidate) => candidate.name === 'Autonomous re-plan bounds');
		assert.ok(rule, 'the owned rules lost Autonomous re-plan bounds');
		assert.deepEqual(findRestatements(root, rule, files), [], 'the re-plan bound is already restated in the copied tree');
		appendFileSync(join(root, '.claude/routines/epic-task-implementer.md'), 'The leader makes one amendment per run.\n');
		assert.deepEqual(findRestatements(root, rule, files), ['.claude/routines/epic-task-implementer.md']);
		appendFileSync(join(root, deliverPrSkillPath), 'A run makes at most one amendment.\n');
		assert.deepEqual(findRestatements(root, rule, files), [deliverPrSkillPath, '.claude/routines/epic-task-implementer.md']);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('both proposer routines read the shared procedure skill by path and the skill is never model-invoked', () => {
	for (const routine of ['.claude/routines/backlog-dev-proposer.md', '.claude/routines/qa-bug-proposer.md']) {
		const content = readSourceText(join(repoRoot, routine), 'utf8');
		assert.ok(content.includes('`.claude/skills/proposer-routine-procedure/SKILL.md`'), `${routine} no longer names the shared procedure path`);
	}
	const skill = proposerProcedureSkill();
	const frontmatter = skill.match(/^---\n([\s\S]*?)\n---\n/);
	assert.ok(frontmatter, 'proposer-routine-procedure lost its frontmatter');
	assert.match(frontmatter[1], /^disable-model-invocation: true$/m);
});

test('the epic routine references leader protocol steps 9.5 and 11 and step 7.4 for a standalone issue', () => {
	const epic = epicRoutine();
	assert.match(epic, /Orchestration Protocol step 11\b/);
	assert.match(epic, /Orchestration Protocol step 9\.5\b/);
	const standalone = epic.split('\n').find((line) => line.includes('standalone issue with no OpenSpec change'));
	assert.ok(standalone, 'the epic routine lost its standalone-issue exception');
	assert.match(standalone, /step 7\.4/);
});

test('the harness README no longer asks to mirror the leader protocol by hand', () => {
	const readme = harnessReadme();
	assert.ok(!readme.includes('mirror the leader protocol by hand'), 'the README still asks to mirror the leader protocol by hand');
});

test('openspec-propose classifies the work into tiers with a spec-less tier, a no-change tier and a small-product lane sent to a Gherkin issue', () => {
	const propose = readSourceText(join(repoRoot, '.agents/skills/openspec-propose/SKILL.md'), 'utf8');
	const start = propose.indexOf('**Classify the work**');
	assert.notEqual(start, -1, 'openspec-propose lost its classification step');
	const step = propose.slice(start, propose.indexOf('\n2. ', start));
	assert.match(step, /`skip_specs`/);
	assert.match(step, /`create-issue`/);
	assert.match(step, /When it is unclear whether the work changes user-visible or spec-specified behaviour, it is tier 1\./);
	assert.ok(
		step.includes('When it is unclear whether tier-1 work meets every small-product condition, it takes the full-product lane.'),
		'openspec-propose step 1.5 no longer sends tier-1 work with a doubtful small-product condition to the full-product lane',
	);
	assert.match(step, /small-product lane/i);
	assert.match(step, /full-product lane/i);
	const lane = step
		.split('\n')
		.filter((line) => /small-product/i.test(line))
		.join('\n');
	assert.match(lane, /one environment/i);
	assert.match(lane, /`openspec\/specs\/`/);
	assert.match(lane, /migration/i);
	assert.match(lane, /new endpoint/i);
	assert.match(lane, /`create-issue`/);
	assert.match(lane, /Gherkin/);
	assert.match(lane, /\/task\b/);
});

test('the reviewer PROPOSAL checks replace spec deltas of a skip_specs change with two spec-less checks and a CRITICAL rule', () => {
	const reviewer = readSourceText(join(repoRoot, 'harness/roles/reviewer.md'), 'utf8');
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

test('the proposer routine Tier rule gives a technical source the tier-2 skip_specs shape, sends a qualifying product source to the small-product lane with no PR, and keeps the proposal PR for an Open Item', () => {
	const skill = proposerProcedureSkill();
	const start = skill.indexOf('\n## Tier rule\n');
	assert.notEqual(start, -1, 'proposer-routine-procedure lost its Tier rule section');
	const section = skill.slice(start, skill.indexOf('\n## ', start + 1));
	assert.match(section, /never takes tier 3/);
	assert.match(section, /gets the tier-2 shape: the artifact batch's prompt says `skip_specs`/);
	assert.match(section, /When it is unclear, it is tier 1\./);
	assert.ok(
		section.includes('When it is unclear whether a small-product condition holds, it takes the full flow.'),
		'the proposer Tier rule no longer sends a source with a doubtful small-product condition to the full flow',
	);
	assert.doesNotMatch(section, /always creates a change/, 'the Tier rule still says a proposer routine always creates a change');
	const sentences = sentencesOf(section);
	const lane = sentences.filter((sentence) => /small-product lane/i.test(sentence)).join(' ');
	assert.match(lane, /small-product lane/i);
	assert.match(lane, /Linear issue/);
	assert.match(section, /Gherkin/);
	assert.match(section, /\bno (?:proposal )?PR\b|opens no (?:proposal )?PR/i);
	assert.match(section, /issue(?:'s)? (?:URL|link)[^.]*proposal PR(?:'s)? (?:URL|link)/i);
	const openItem = sentences.filter((sentence) => /Open Item/.test(sentence)).join(' ');
	assert.match(openItem, /needs a person/);
	assert.match(openItem, /proposal PR|full flow/);
});

test('create-issue writes a Gherkin Acceptance Criteria section for a behaviour change and checks it before creating the issue', () => {
	const createIssue = readSourceText(join(repoRoot, '.agents/skills/create-issue/SKILL.md'), 'utf8');
	const write = sliceBetween(createIssue, /^## Step 2: Write the Issue$/m, /^## Step 3: /m, 'create-issue Step 2');
	assert.match(write, /^## Acceptance Criteria$/m);
	assert.match(write, /Gherkin/);
	assert.match(write, /Scenario[\s\S]*Given[\s\S]*When[\s\S]*Then/);
	assert.match(write, /user-visible or spec-specified behaviour/);
	assert.match(write, /mandatory|required|must/i);
	const confirm = sliceBetween(createIssue, /^## Step 4: Present & Confirm$/m, /^## Step 5: /m, 'create-issue Step 4');
	assert.match(confirm, /Acceptance Criteria/);
});

test('the openspec-explore gate names the small-product lane and its Gherkin issue and /task path in the readiness summary', () => {
	const explore = exploreSkill();
	const gate = sliceBetween(explore, /<!-- BEGIN SYNC: gate -->/, /<!-- END SYNC: gate -->/, 'openspec-explore gate sync block');
	assert.match(gate, /NEVER launch propose without the user's explicit confirmation/);
	const lane = gate
		.split('\n')
		.filter((line) => /small-product lane/i.test(line))
		.join('\n');
	assert.match(lane, /small-product lane/i, 'the gate sync block has no line naming the small-product lane');
	assert.match(lane, /Gherkin/);
	assert.match(lane, /\/task\b/);
});

test('the openspec-explore gate offers a size-L change a vertical split before the readiness summary, writes one exploration and runs the gate per slice on yes, and continues unchanged on no', () => {
	const explore = exploreSkill();
	const gate = sliceBetween(explore, /<!-- BEGIN SYNC: gate -->/, /<!-- END SYNC: gate -->/, 'openspec-explore gate sync block');
	const offer = gate
		.split(/\n\s*\n/)
		.filter((paragraph) => /vertical slices?|whether to split|per slice/i.test(paragraph))
		.join(' ')
		.replace(/\s+/g, ' ');
	assert.match(offer, /\bsize[- ]L\b/, 'the gate sync block has no vertical split offer for a size-L change');
	assert.match(offer, /\bvertical slices\b/i);
	assert.match(offer, /\bbefore the readiness summary\b/i, 'the split offer does not run before the readiness summary');
	assert.match(offer, /\bdeployed (?:alone|on its own)\b/, 'the split offer does not say why each slice can be deployed alone');
	assert.match(offer, /\basks? whether to split\b/i, 'the split offer does not ask whether to split');
	assert.match(offer, /\bone exploration per slice\b/, 'a yes to the split does not write one exploration per slice');
	assert.match(offer, /\bthe gate per slice\b/, 'a yes to the split does not run the gate per slice');
	assert.match(offer, /\bOn no, (?:it )?continues? unchanged\b/i, 'a no to the split does not continue unchanged');
	assert.match(gate, /NEVER launch propose without the user's explicit confirmation/);
});

test('the openspec-explore size-L split offer sits between the Open Items and the readiness summary, names its slice exploration files and waits for an explicit answer without launching anything', () => {
	const explore = exploreSkill();
	const gate = sliceBetween(explore, /<!-- BEGIN SYNC: gate -->/, /<!-- END SYNC: gate -->/, 'openspec-explore gate sync block');
	const paragraphs = gate.split(/\n\s*\n/);
	const offer = paragraphs.find((paragraph) => paragraph.startsWith('**Size L: offer a vertical split.**'));
	assert.ok(offer, 'the gate sync block has no "Size L: offer a vertical split" paragraph');
	const offerIndex = gate.indexOf(offer);
	const openItemsIndex = gate.indexOf('**1. If there are open issues, doubts, or things to validate**');
	const readinessIndex = gate.indexOf('**2. If the exploration is ready for propose**');
	assert.notEqual(openItemsIndex, -1, 'the gate lost its Open Items item');
	assert.notEqual(readinessIndex, -1, 'the gate lost its readiness item');
	assert.ok(
		openItemsIndex < offerIndex && offerIndex < readinessIndex,
		'the split offer does not sit between the Open Items and the readiness summary',
	);
	const text = offer.replace(/\s+/g, ' ');
	assert.match(text, /`openspec\/explorations\/<slug>-<n>\.md`/, 'the split offer does not name the slice exploration files');
	assert.match(text, /\bor a slug of its own per slice\b/);
	assert.match(text, /\bThe split needs the user's explicit answer\b/, 'the split offer does not wait for an explicit answer');
	assert.match(text, /\bthe gate launches nothing on its own\b/, 'the split offer does not say the gate launches nothing on its own');
	assert.doesNotMatch(text, /\/openspec-propose|\blaunch(?:es)? propose\b/, 'the split offer launches propose');
	assert.match(gate, /Only after the user explicitly confirms[^\n]*may the propose flow start/);
});

test('the vertical split offer lives only in the openspec-explore gate sync block and in no routine or role', () => {
	const splitOffer = /\bvertical (?:slices?|split)\b|\bwhether to split\b|\bone exploration per slice\b|\bthe gate per slice\b/i;
	const offenders = collectSourceFiles(repoRoot).filter((file) => {
		const content = readSourceText(join(repoRoot, file), 'utf8');
		if (file !== '.agents/skills/openspec-explore/SKILL.md') return splitOffer.test(content);
		const gateStart = content.indexOf('<!-- BEGIN SYNC: gate -->');
		const gateEnd = content.indexOf('<!-- END SYNC: gate -->');
		assert.ok(gateStart !== -1 && gateEnd > gateStart, 'openspec-explore gate sync block is missing');
		return splitOffer.test(content.slice(0, gateStart)) || splitOffer.test(content.slice(gateEnd));
	});
	assert.deepEqual(offenders, [], 'the vertical split offer appears outside the openspec-explore gate sync block');
	const routines = readdirSync(join(repoRoot, '.claude/routines')).filter((name) => name.endsWith('.md'));
	assert.ok(routines.length > 0, '.claude/routines has no routine');
	for (const name of routines) {
		const routine = readSourceText(join(repoRoot, '.claude/routines', name), 'utf8');
		assert.doesNotMatch(routine, /\bsplit(?:s|ting)? (?:the |a |an |this |each )?(?:size-L )?(?:change|exploration)s?\b/i, `${name} splits a change`);
	}
});

test('the openspec-explore gate item 1 shows a Task Summary with its four fields before the Open Items list inside the same fenced template', () => {
	const explore = exploreSkill();
	const gate = sliceBetween(explore, /<!-- BEGIN SYNC: gate -->/, /<!-- END SYNC: gate -->/, 'openspec-explore gate sync block');
	const itemOne = sliceBetween(
		gate,
		/\*\*1\. If there are open issues, doubts, or things to validate\*\*/,
		/^\*\*Size L: offer a vertical split\.\*\*|^\*\*2\. If the exploration is ready for propose\*\*/m,
		'openspec-explore gate item 1',
	);
	const fence = itemOne.match(/```[^\n]*\n([\s\S]*?)```/);
	assert.ok(fence, 'the gate item 1 has no fenced template');
	const template = fence[1];
	const summaryIndex = template.indexOf('### Task Summary');
	const openItemsIndex = template.indexOf('### Open Items');
	assert.notEqual(summaryIndex, -1, 'the gate item 1 template has no ### Task Summary block');
	assert.notEqual(openItemsIndex, -1, 'the gate item 1 template lost its ### Open Items list');
	assert.ok(summaryIndex < openItemsIndex, 'the ### Task Summary block does not come before the ### Open Items list');
	const summary = template.slice(summaryIndex, openItemsIndex);
	let previous = -1;
	for (const field of ['**Problem**:', '**What the change will do**:', '**Environments & specs**:', '**Already decided**:']) {
		const index = summary.indexOf(field);
		assert.notEqual(index, -1, `the ### Task Summary block has no ${field} field`);
		assert.ok(index > previous, `the ### Task Summary field ${field} is out of order`);
		previous = index;
	}
	assert.match(itemOne.replace(/```[\s\S]*?```/g, ''), /`?### Task Summary`?/, 'the gate item 1 prose does not require the ### Task Summary');
});

test('the openspec-explore Research Phase Step 2 escalation names the Task Summary shown before the Open Items', () => {
	const explore = exploreSkill();
	const research = sliceBetween(
		explore,
		/<!-- BEGIN SYNC: research-phase -->/,
		/<!-- END SYNC: research-phase -->/,
		'openspec-explore research-phase sync block',
	);
	const escalation = research.split('\n').find((line) => line.startsWith('- **Escalated to the user**'));
	assert.ok(escalation, 'the Research Phase Step 2 has no "Escalated to the user" line');
	assert.match(escalation, /`### Open Items`/, 'the escalation line lost the ### Open Items format');
	assert.match(escalation, /`### Task Summary`/, 'the escalation line does not name the ### Task Summary');
	assert.ok(
		escalation.indexOf('`### Task Summary`') < escalation.indexOf('`### Open Items`'),
		'the escalation line does not show the ### Task Summary before the ### Open Items',
	);
});

test('the openspec-explore Propose Readiness template carries a design summary with its four bullets between What will be done and the launch question', () => {
	const explore = exploreSkill();
	const gate = sliceBetween(explore, /<!-- BEGIN SYNC: gate -->/, /<!-- END SYNC: gate -->/, 'openspec-explore gate sync block');
	const readiness = sliceBetween(gate, /^## Propose Readiness$/m, /^```$/m, 'openspec-explore Propose Readiness template');
	const whatIndex = readiness.indexOf('**What will be done**:');
	const designIndex = readiness.indexOf('**How it will be done (design summary)**:');
	const launchIndex = readiness.indexOf('Launch /openspec-propose?');
	assert.notEqual(whatIndex, -1, 'the readiness template lost **What will be done**:');
	assert.notEqual(launchIndex, -1, 'the readiness template lost Launch /openspec-propose?');
	assert.notEqual(designIndex, -1, 'the readiness template has no **How it will be done (design summary)**: line');
	assert.ok(
		whatIndex < designIndex && designIndex < launchIndex,
		'the design summary does not sit after What will be done and before the launch question',
	);
	const design = readiness.slice(designIndex, launchIndex);
	let previous = -1;
	for (const bullet of ['Architecture:', 'Per environment:', 'Data:', 'Key decisions:']) {
		const match = design.match(new RegExp(`^\\s*- ${bullet}`, 'm'));
		assert.ok(match, `the design summary has no "- ${bullet}" bullet`);
		const index = match.index ?? -1;
		assert.ok(index > previous, `the design summary bullet "- ${bullet}" is out of order`);
		previous = index;
	}
});

test('the openspec-explore gate builds the design summary only from exploration.md Decisions and Affected Surfaces, raises a missing how decision as an Open Item and records a correction in Decisions before showing the summary again', () => {
	const explore = exploreSkill();
	const gate = sliceBetween(explore, /<!-- BEGIN SYNC: gate -->/, /<!-- END SYNC: gate -->/, 'openspec-explore gate sync block');
	const rule = gate
		.replace(/```[\s\S]*?```/g, '')
		.split(/\n\s*\n/)
		.filter((paragraph) => /design summary/i.test(paragraph))
		.join(' ')
		.replace(/\s+/g, ' ');
	assert.match(rule, /design summary/i, 'the gate prose has no rule for the design summary');
	assert.match(
		rule,
		/\bonly from `exploration\.md` › Decisions and › Affected Surfaces\b/,
		'the design summary is not built only from exploration.md › Decisions and › Affected Surfaces',
	);
	assert.match(rule, /\bas an Open Item\b/, 'a missing decision about how is not raised as an Open Item');
	assert.match(rule, /\binstead of (?:being )?guess(?:ed|ing)\b/i, 'a missing decision about how may still be guessed');
	assert.match(
		rule,
		/\bcorrection\b[^.]*\bupdates? `exploration\.md` › Decisions, and, when the correction moves the work to other surfaces or environments, also › Affected Surfaces, › Affected Environments and the frontmatter `environments:`, before the readiness summary is shown again\b/i,
		'a correction from the user does not update exploration.md › Decisions, and › Affected Surfaces, › Affected Environments and the frontmatter environments: when the work moves, before the readiness summary is shown again',
	);
});

test('the openspec-explore design summary rule sits in gate item 2 after the readiness template, claims nothing unsupported and comes before any artifact is written', () => {
	const explore = exploreSkill();
	const gate = sliceBetween(explore, /<!-- BEGIN SYNC: gate -->/, /<!-- END SYNC: gate -->/, 'openspec-explore gate sync block');
	const itemTwoStart = gate.search(/^\*\*2\. If the exploration is ready for propose\*\*/m);
	assert.notEqual(itemTwoStart, -1, 'the gate lost its item 2');
	const beforeItemTwo = gate.slice(0, itemTwoStart).replace(/```[\s\S]*?```/g, '');
	assert.doesNotMatch(beforeItemTwo, /design summary/i, 'the design summary rule leaks before gate item 2');
	const itemTwo = gate.slice(itemTwoStart);
	const templateEnd = itemTwo.indexOf('Launch /openspec-propose?');
	assert.notEqual(templateEnd, -1, 'the gate item 2 lost its readiness template');
	const prose = itemTwo.slice(templateEnd).replace(/```[\s\S]*?```/g, '');
	const ruleIndex = prose.search(/^The design summary is built only from/m);
	const laneIndex = prose.search(/^When the summary names the small-product lane/m);
	assert.notEqual(ruleIndex, -1, 'the design summary rule paragraph is not after the readiness template in gate item 2');
	assert.notEqual(laneIndex, -1, 'the gate item 2 lost its small-product lane paragraph');
	assert.ok(ruleIndex < laneIndex, 'the design summary rule paragraph does not come before the small-product lane paragraph');
	const rule = prose
		.slice(ruleIndex)
		.split(/\n\s*\n/)[0]
		.replace(/\s+/g, ' ');
	assert.match(rule, /\bclaims nothing they do not support\b/, 'the design summary may claim what exploration.md does not support');
	assert.match(
		rule,
		/\bchance to correct the approach before any artifact is written\b/,
		'the design summary is not shown before any artifact is written',
	);
});

test('proposer-routine-procedure never splits a change and its Unattended Research runs openspec-explore Steps 0–3 without the gate', () => {
	const skill = proposerProcedureSkill();
	assert.doesNotMatch(skill, /\bvertical (?:slices?|split|changes?)\b/i, 'proposer-routine-procedure mentions a vertical split');
	assert.doesNotMatch(
		skill,
		/\bsplit(?:s|ting)? (?:the |a |an |this |each )?(?:size-L )?(?:change|exploration)s?\b/i,
		'proposer-routine-procedure mentions splitting a change',
	);
	assert.doesNotMatch(skill, /\b(?:into|per) slices?\b/i, 'proposer-routine-procedure mentions slicing a change');
	const research = markdownSection(skill, 'Unattended Research');
	assert.match(research, /`openspec-explore` Steps 0–3/);
	assert.doesNotMatch(research, /Gate Before Propose/);
});

test('openspec-explore Step 0 records the small-product lane Decision of a size-S product exploration and sends a doubtful condition to the full-product lane', () => {
	const explore = exploreSkill();
	const stepZero = sliceBetween(explore, /^### Step 0: /m, /^### Step 1: /m, 'openspec-explore Step 0');
	const check = stepZero
		.split('\n')
		.filter((line) => /small-product lane/i.test(line) && !line.startsWith('Output:'))
		.join(' ');
	assert.match(check, /size-S exploration of product work/, 'Step 0 has no small-product lane check for a size-S product exploration');
	assert.match(check, /every condition of the small-product lane \(`openspec-propose` step 1\.5\)/);
	assert.match(check, /a row of `exploration\.md` › Decisions, with the evidence for each condition/);
	assert.match(check, /When any condition is in doubt, the work takes the full-product lane\./);
	const output = stepZero.split('\n').find((line) => line.startsWith('Output:'));
	assert.ok(output, 'openspec-explore Step 0 lost its Output line');
	assert.match(output, /for size-S product work the small-product lane result/);
});

test('the proposer routine Small-product lane creates one English Backlog issue with Gherkin and no change, PR or commit, and skips Phase 7 and Phase 9', () => {
	const skill = proposerProcedureSkill();
	assert.ok(
		markdownSection(skill, 'Tier rule').includes('\n### Small-product lane\n'),
		'the Small-product lane subsection is not under the Tier rule',
	);
	const lane = sliceBetween(skill, /^### Small-product lane$/m, /\n##+ /, 'proposer-routine-procedure Small-product lane').replace(/\s+/g, ' ');
	assert.match(lane, /Create no change, launch no artifact batch, run no proposal audit, open no PR and commit nothing\./);
	assert.match(lane, /`openspec\/explorations\/<slug>\.md` stays uncommitted/);
	assert.match(lane, /Create one Linear issue with `mcp__linear-server__save_issue`, in English/);
	assert.match(lane, /`## Acceptance Criteria` section in Gherkin/);
	assert.match(lane, /`<source reference block>` without its `PR —` line/);
	assert.match(lane, /`\+\+\+ Agent notes`/);
	assert.match(lane, /The issue goes to Backlog, with no cycle, unassigned/);
	assert.match(lane, /in the project that › Linear epic step 3 resolves/);
	assert.match(lane, /Phase 7 and Phase 9 do not run\./);
	assert.match(lane, /Phase 8 writes the Linear issue URL where it writes the proposal PR URL \(`PR propuesta`\)/);
});

test('the proposer routine Small-product lane looks up an existing Linear issue of the source before save_issue and resumes Phase 8 on it, and both routines reach that guard from their Phase 2 retry', () => {
	const skill = proposerProcedureSkill();
	const lane = sliceBetween(skill, /^### Small-product lane$/m, /\n##+ /, 'proposer-routine-procedure Small-product lane');
	const lookup = lane.indexOf('`mcp__linear-server__list_issues`');
	assert.notEqual(lookup, -1, 'the Small-product lane does not look up an existing Linear issue with list_issues');
	assert.ok(lookup < lane.indexOf('`mcp__linear-server__save_issue`'), 'the Small-product lane looks up the existing issue only after save_issue');
	const guard = sentencesOf(lane).find((sentence) => sentence.includes('`mcp__linear-server__list_issues`'));
	assert.match(
		guard,
		/`<ID>`|`<source reference block>`|`<marker>`|\bsource reference\b/,
		'the Small-product lane lookup does not find the issue by its source reference',
	);
	const resume = sentencesOf(lane).find((sentence) => /\bPhase 8\b/.test(sentence) && /\bexist\w*|\bfound\b|\bfinds\b/.test(sentence));
	assert.ok(resume, 'the Small-product lane does not resume Phase 8 on an issue that already exists');
	assert.match(
		lane,
		/\b(?:no|never|not)\b[^.]*\bsecond (?:Linear )?issue\b/,
		'the Small-product lane does not forbid creating a second issue for the same source',
	);
	for (const routine of ['.claude/routines/backlog-dev-proposer.md', '.claude/routines/qa-bug-proposer.md']) {
		const phaseTwo = sliceBetween(readSourceText(join(repoRoot, routine), 'utf8'), /^## PHASE 2 /m, /^## PHASE 3 /m, `${routine} PHASE 2`);
		assert.match(phaseTwo, /› Small-product lane/, `${routine} PHASE 2 does not reach the Small-product lane guard by path`);
	}
});

test('the proposer routine Tier rule runs the Small-product lane step 2 lookup on a Phase 2 retry before any lane choice and sends a found issue to Phase 8 whatever lane it now takes', () => {
	const skill = proposerProcedureSkill();
	const tier = markdownSection(skill, 'Tier rule').replace(/\s+/g, ' ');
	const retry = sentencesOf(tier).find((sentence) => /\bPhase 2\b/.test(sentence) && /\bretr\w*/.test(sentence));
	assert.ok(retry, 'the Tier rule has no rule for a `<source>` the routine retries in its Phase 2');
	assert.ok(retry.includes('› Small-product lane step 2'), 'the Phase 2 retry rule does not run the lookup of › Small-product lane step 2');
	assert.match(retry, /\bbefore any lane choice\b/, 'the Phase 2 retry lookup does not run before any lane choice');
	assert.match(retry, /\bgoes to Phase 8 with that issue\b/, 'a Phase 2 retry whose lookup finds the issue does not go to Phase 8 with it');
	assert.match(retry, /\bwhatever lane\b/, 'a Phase 2 retry whose lookup finds the issue still depends on the lane its research now gives');
	const laneChoice = tier.indexOf('It takes the small-product lane');
	assert.notEqual(laneChoice, -1, 'the Tier rule lost its small-product lane choice');
	assert.ok(tier.indexOf(retry) < laneChoice, 'the Phase 2 retry lookup is stated only after the lane choice');
	const stepTwo = sliceBetween(skill, /^### Small-product lane$/m, /\n##+ /, 'proposer-routine-procedure Small-product lane')
		.split('\n')
		.find((candidate) => candidate.startsWith('2. '));
	assert.ok(stepTwo, 'the Small-product lane has no step 2');
	assert.ok(stepTwo.includes('`mcp__linear-server__list_issues`'), 'the Small-product lane step 2 is not the existing-issue lookup');
	assert.match(
		stepTwo,
		/\bgo to Phase 8 with the issue that exists\b/,
		'the Small-product lane step 2 does not go to Phase 8 with the issue that exists',
	);
});

test('both proposer routines run the Small-product lane step 2 lookup from their Phase 2 retry before the lane choice, pointing to the Tier rule', () => {
	for (const routine of ['.claude/routines/backlog-dev-proposer.md', '.claude/routines/qa-bug-proposer.md']) {
		const phaseTwo = sliceBetween(readSourceText(join(repoRoot, routine), 'utf8'), /^## PHASE 2 /m, /^## PHASE 3 /m, `${routine} PHASE 2`);
		const sentence = sentencesOf(phaseTwo).find((candidate) => candidate.includes('› Small-product lane step 2'));
		assert.ok(sentence, `${routine} PHASE 2 does not point its retry to › Small-product lane step 2`);
		assert.match(sentence, /\bretry\b/, `${routine} PHASE 2 does not tie the lookup to its retry`);
		assert.match(
			sentence,
			/\bexisting-issue lookup of `proposer-routine-procedure` › Small-product lane step 2\b/,
			`${routine} PHASE 2 does not run the existing-issue lookup`,
		);
		assert.match(sentence, /\bbefore its lane choice\b/, `${routine} PHASE 2 does not run the lookup before its lane choice`);
		assert.match(sentence, /› Tier rule/, `${routine} PHASE 2 does not point to the Tier rule for that order`);
	}
});

test('both proposer routines point to the Tier rule and the Small-product lane without restating the small-product conditions', () => {
	for (const routine of ['.claude/routines/backlog-dev-proposer.md', '.claude/routines/qa-bug-proposer.md']) {
		const content = readSourceText(join(repoRoot, routine), 'utf8');
		const phaseSix = sliceBetween(content, /^## PHASE 6 /m, /^## PHASE 7 /m, `${routine} PHASE 6`);
		assert.match(phaseSix, /Follow `proposer-routine-procedure` › Tier rule\./, `${routine} PHASE 6 does not point to the Tier rule`);
		assert.match(
			phaseSix,
			/On the small-product lane, follow its › Small-product lane steps/,
			`${routine} PHASE 6 does not point to the Small-product lane`,
		);
		assert.match(phaseSix, /and go to Phase 8\./);
		assert.match(phaseSix, /Otherwise follow › Proposal and audit\./);
		for (const condition of [/one environment/i, /existing capability/i, /no migration/i, /new endpoint/i]) {
			assert.doesNotMatch(content, condition, `${routine} restates the small-product condition ${condition}`);
		}
	}
});

test('both proposer routines skip Phase 7 and Phase 9 on the small-product lane and write the Linear issue URL into PR propuesta', () => {
	for (const routine of ['.claude/routines/backlog-dev-proposer.md', '.claude/routines/qa-bug-proposer.md']) {
		const content = readSourceText(join(repoRoot, routine), 'utf8');
		const phaseSeven = sliceBetween(content, /^## PHASE 7 /m, /^## PHASE 8 /m, `${routine} PHASE 7`);
		assert.match(phaseSeven, /^Skipped on the small-product lane \(Phase 6\)\.$/m, `${routine} PHASE 7 is not skipped on the small-product lane`);
		const phaseEight = sliceBetween(content, /^## PHASE 8 /m, /^## PHASE 9 /m, `${routine} PHASE 8`);
		assert.match(phaseEight, /set `PR propuesta` = the PR URL, or the Linear issue URL on the small-product lane\./);
		const phaseNine = sliceBetween(content, /^## PHASE 9 /m, /^## /m, `${routine} PHASE 9`);
		assert.match(phaseNine, /^Skipped on the small-product lane \(Phase 6\)\.$/m, `${routine} PHASE 9 is not skipped on the small-product lane`);
		assert.match(
			content,
			/on the small-product lane, the Linear issue \(FLUX-XXX \+ URL\)/,
			`${routine} REPORT does not name the small-product lane issue`,
		);
	}
});

test('backlog-dev-proposer gives the small-product lane issue the ( <ID>) title suffix Phase 9 requires of the epic title', () => {
	const content = readSourceText(join(repoRoot, '.claude/routines/backlog-dev-proposer.md'), 'utf8');
	const phaseSix = sliceBetween(content, /^## PHASE 6 /m, /^## PHASE 7 /m, 'backlog-dev-proposer PHASE 6');
	const lane = sentencesOf(phaseSix).find((sentence) => sentence.includes('› Small-product lane steps'));
	assert.ok(lane, 'backlog-dev-proposer PHASE 6 has no Small-product lane sentence');
	assert.match(lane, /its title ends with ` \(<ID>\)`, as Phase 9 requires of the epic title/);
	assert.match(lane, /this routine's Phase 9 type label/);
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
		const content = readSourceText(join(root, file), 'utf8');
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
		writeFileSync(join(root, 'harness/roles/modes/clean.md'), 'plain\n');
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
	const archive = readSourceText(join(repoRoot, '.agents/skills/openspec-archive-change/SKILL.md'), 'utf8');
	assert.match(archive, /`openspec archive <name> -y`/);
	assert.match(archive, /`openspec archive <name> -y --skip-specs`/);
	assert.doesNotMatch(archive, /mkdir -p openspec\/changes\/archive/);
	assert.doesNotMatch(archive, /\bmv openspec\/changes\//);
	assert.doesNotMatch(archive, /Sync anyway/);
	assert.doesNotMatch(archive, /subagent_type/);
});

test('the implementer reads the artifacts the leader names instead of running openspec instructions apply', () => {
	const implementer = implementerRole();
	assert.doesNotMatch(implementer, /openspec instructions apply/);
	assert.match(implementer, /^2\. \*\*Read the change artifacts the leader's prompt names\*\*/m);
});

test('the leader Implementer Template names the artifact paths or the standalone-issue form', () => {
	const leader = leaderRole();
	const start = leader.indexOf('### Implementer Template');
	assert.notEqual(start, -1, 'the leader lost its Implementer Template');
	const end = leader.indexOf('\n### ', start + 1);
	const template = leader.slice(start, end === -1 ? undefined : end);
	assert.match(template, /`openspec\/changes\/<change>\/proposal\.md`/);
	assert.match(template, /`tasks\.md`/);
	assert.match(template, /none — standalone issue `<FLUX-n>`/);
});

test('openspec-to-linear writes an epic of Why and OpenSpec and subtasks that point to their tasks.md section', () => {
	const skill = readSourceText(join(repoRoot, '.agents/skills/openspec-to-linear/SKILL.md'), 'utf8');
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

test('code-review-pr step 4b.1a runs the Freshness Check and stops on a fresh APPROVED review', () => {
	const skill = codeReviewSkill();
	const start = skill.search(/^1a\. \*\*Skip a fresh APPROVED audit\.\*\*/m);
	assert.notEqual(start, -1, 'code-review-pr lost its step 4b.1a');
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
	const core = reviewCoreRole();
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
	const core = reviewCoreRole();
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
	const found = ownershipFiles.filter((file) => keyedOnChangeSpec.test(readSourceText(join(repoRoot, file), 'utf8')));
	assert.deepEqual(found, [], `PR review recognised by the CHANGE SPEC block at:\n${found.join('\n')}`);
});

test('code-review-pr step 5b keeps the CHANGE SPEC block and names PR DESCRIPTION alone as the PR-review key', () => {
	const skill = codeReviewSkill();
	const line = skill.split('\n').find((candidate) => candidate.startsWith('If none resolves, skip the reading'));
	assert.ok(line, 'code-review-pr lost its step 5b "If none resolves" paragraph');
	assert.match(line, /The block is never omitted/);
	assert.match(line, /recognises a PR review \(its Intent allowance and its PR-CI carve-out\) by `--- PR DESCRIPTION ---` alone/);
});

test('the tests lens recognises a PR review by the PR DESCRIPTION block and checks the CHANGE SPEC criteria in-flow', () => {
	const lens = readSourceText(join(repoRoot, 'harness/roles/reviewer-tests.md'), 'utf8');
	const step = lens.split('\n').find((line) => line.startsWith('3. **Map criteria to tests.**'));
	assert.ok(step, 'the tests lens lost its step 3');
	assert.match(step, /When your prompt carries a `--- PR DESCRIPTION ---` block \(a PR review\), no test-writer report exists/);
	assert.doesNotMatch(step, /When no test-writer report exists \(a PR review\)/);
	assert.match(step, /when your prompt carries a `--- CHANGE SPEC ---` block, against the acceptance criteria of the artifacts it names/);
});

function sourceLine(path, start, missing) {
	const line = readSourceText(join(repoRoot, path), 'utf8')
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
	const leader = leaderRole();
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
	const verifierRole = readSourceText(join(repoRoot, 'harness/roles/finding-verifier.md'), 'utf8');
	assert.match(verifierRole, /^- optionally, for a finding in category `Correctness`, a `--- CHANGE SPEC ---` block/m);
	assert.match(verifierRole, /read that artifact as the `--- CHANGE SPEC ---` block gives it and judge the claim against its text too/);
});

function leaderIndentedLine(start) {
	return leaderRole()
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
	const leader = leaderRole();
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
	const leader = leaderRole();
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
	assert.match(step, /every delta round \(step 9d\)[^.]*\bthe polish round\b[^.]*\breuse the same answers and never re-run it/);
	assert.doesNotMatch(step, /\bleftover round\b/, 'step 7.8 still has a leftover round reuse the blast radius');
	assert.match(
		leader,
		/^8\. \*\*MANDATORY — Launch the review panel \(once per block\)\*\*: After step 7\.5 reports PASS and step 7\.8 has attached the blast radius/m,
	);
	assert.match(leader, /with step 7\.8's blast radius reused unchanged, launch the \*\*delta panel\*\*/);
	assert.match(leader, /rerun the round as panel round 1: step 7\.5, step 7\.8, then step 8\./);
	assert.match(leader, /re-run step 7\.5 for the `--- TEST RESULTS ---` block and step 7\.8 for the blast radius/);
});

const generatedLeaders = [
	{ path: '.claude/agents/leader.md', explore: 'Explore' },
	{ path: '.codex/agents/leader.md', explore: 'explore' },
];

function generatedIndentedLine(text, start) {
	return text.split('\n').find((line) => line.trimStart().startsWith(start));
}

for (const { path, explore } of generatedLeaders) {
	test(`the generated leader ${path} step 7.8 says the graph was unavailable in the digest and answers by exploration labelled as such when graphify cannot be installed`, () => {
		const leader = repoText(path);
		const setUp = generatedIndentedLine(leader, '- **Graph set-up.**');
		assert.ok(setUp, 'step 7.8 lost its "Graph set-up" bullet');
		assert.match(setUp, /Set up the graph as step 3\.6's availability check sets it up: `pnpm graph:unpack`, then the pinned `graphify` install/);
		assert.match(setUp, /When the install fails, say so once in the digest/);
		assert.ok(
			setUp.includes(`answer the same questions by \`${explore}\` with its breadth stated, labelled as exploration results`),
			`step 7.8 no longer answers by \`${explore}\` labelled as exploration results`,
		);
		const blastStart = leader.indexOf('7.8. **Blast radius before the panel');
		const step8Start = leader.indexOf('\n8. **MANDATORY — Launch the review panel');
		const setUpStart = leader.indexOf(setUp);
		assert.ok(blastStart < setUpStart && setUpStart < step8Start, 'the "Graph set-up" bullet no longer belongs to step 7.8');
	});
}

test('the Review Panel Templates give a standalone entry the issue text and its main-spec paths and nightly-repair one line as the CHANGE SPEC body', () => {
	const leader = leaderRole();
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

test('code-review-pr step 5 keeps its own PR-side blast radius', () => {
	const skill = codeReviewSkill();
	const start = skill.indexOf('\n### 5. Build the context digest');
	assert.notEqual(start, -1, 'code-review-pr lost its step 5');
	const step = skill.slice(start, skill.indexOf('\n### 5b.', start));
	assert.match(step, /do not hand the lenses a pointer to the graph and let them re-derive the blast radius/);
	assert.match(step, /`N\/A — this PR changes no code`/);
	assert.doesNotMatch(step, /step 7\.8/);
});

const sealExclusionRule = {
	name: 'Seal harness excluded-path list',
	signature: /^(?=[\s\S]*graphify-out\/\*\*)(?=[\s\S]*openspec\/learnings\/\*\*)/,
	owners: ['scripts/harness/review-seal.mjs'],
};

const sealProjectExclusionRule = {
	name: 'Seal project excluded path',
	signature: /visual\/__snapshots__/,
	owners: [PROJECT_BINDING_FILE],
};

const visualSnapshotsExclusion = 'apps/backend/tests/integration/worksheet-report/visual/__snapshots__/**';

test('the seal excluded-path list is stated only in the seal script and every source names the excluded subcommand instead', () => {
	const [owner] = sealExclusionRule.owners;
	const checker = readSourceText(join(repoRoot, owner), 'utf8');
	assert.match(checker, sealExclusionRule.signature, `${owner} no longer states the harness excluded paths`);
	assert.doesNotMatch(checker, sealProjectExclusionRule.signature, `${owner} states the project's visual-snapshot exclusion`);
	const restatements = findRestatements(repoRoot, sealExclusionRule, ownershipFiles);
	assert.deepEqual(restatements, [], `the seal harness excluded-path list restated outside ${owner} at:\n${restatements.join('\n')}`);
	const leader = leaderRole();
	assert.ok(leader.includes('`node scripts/harness/review-seal.mjs excluded`'), 'the leader no longer names the excluded subcommand');
});

test("the visual-snapshot seal exclusion is stated only in the binding's review_seal.excluded_paths", () => {
	assert.ok(
		loadProjectBinding(repoRoot).review_seal.excluded_paths.includes(visualSnapshotsExclusion),
		`${PROJECT_BINDING_FILE} no longer excludes the visual snapshots from the seal`,
	);
	const restatements = findRestatements(repoRoot, sealProjectExclusionRule, ownershipFiles);
	assert.deepEqual(restatements, [], `the visual-snapshot seal exclusion restated outside ${PROJECT_BINDING_FILE} at:\n${restatements.join('\n')}`);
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
			"const HARNESS_EXCLUDED_PATTERNS = ['openspec/learnings/**', 'openspec/changes/**', 'openspec/specs/**', 'graphify-out/**'];\n",
			[routine],
		);
		appendFileSync(join(root, routine), 'Commits touch `graphify-out/**` only.\n');
		appendFileSync(join(root, skill), 'The curator writes `openspec/learnings/pending/<issue>.md`; the graph lives in `graphify-out/`.\n');
		assert.deepEqual(findRestatements(root, sealExclusionRule, files), []);

		appendFileSync(join(root, routine), 'Excluded: `openspec/learnings/**`.\n');
		assert.deepEqual(findRestatements(root, sealExclusionRule, files), [routine]);

		appendFileSync(join(root, skill), 'The seal skips `graphify-out/**` and `openspec/learnings/**`.\n');
		assert.deepEqual(findRestatements(root, sealExclusionRule, files), [skill, routine]);

		assert.deepEqual(findRestatements(root, sealProjectExclusionRule, files), []);
		appendFileSync(join(root, routine), `The seal also skips \`${visualSnapshotsExclusion}\`.\n`);
		assert.deepEqual(findRestatements(root, sealProjectExclusionRule, files), [routine]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

for (const { path } of generatedLeaders) {
	test(`the generated leader ${path} step 11a seals the last non-excluded commit from the final index after the pre-commit mutations in hook order`, () => {
		assertSealsFromFinalIndex(generatedIndentedLine(repoText(path), leaderReviewSealStart));
	});

	test(`the generated leader ${path} step 11a re-seals once without pushing on a second failure and leaves learnings and archive commits unsealed`, () => {
		assertReSealsOnce(generatedIndentedLine(repoText(path), leaderReviewSealStart));
	});
}

function assertSealsFromFinalIndex(paragraph) {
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
}

test('the pre-commit hook runs the mutations step 11a replays in the order step 11a states', () => {
	const hook = readSourceText(join(repoRoot, '.husky/pre-commit'), 'utf8');
	const commands = ['pnpm harness:build', 'git add ', 'pnpm exec biome check --write --staged', 'git update-index --again'];
	const positions = commands.map((command) => hook.indexOf(command));
	for (const [index, command] of commands.entries()) assert.notEqual(positions[index], -1, `.husky/pre-commit lost "${command}"`);
	assert.deepEqual(
		[...positions].sort((a, b) => a - b),
		positions,
	);
});

function assertReSealsOnce(paragraph) {
	assert.ok(paragraph, 'the leader lost its step 11a "Review seal" paragraph');
	assert.match(paragraph, /After every sealed commit run `node scripts\/harness\/review-seal\.mjs verify --base origin\/<base> --head HEAD`/);
	assert.match(paragraph, /re-seal the still-unpushed commit once: a message-only `git commit --amend`/);
	assert.match(paragraph, /`fingerprint --base origin\/<base> --head HEAD`/);
	assert.match(paragraph, /On a second failure do not push/);
	assert.match(paragraph, /\*\*Doubt\*\*/);
	assert.match(paragraph, /A pushed commit is never amended\./);
	assert.match(paragraph, /The learnings commit \(11d\) and the archive commit[^.]*carry no trailer\./);
}

const e2eDomainSkills = [
	{ skill: '.agents/skills/web-e2e-tests/SKILL.md', domains: 'apps/web/e2e/domain' },
	{ skill: '.agents/skills/mobile-testing/SKILL.md', domains: 'apps/mobile/e2e/domain' },
];

const e2eIsolationFacts = [
	{ skill: '.agents/skills/web-e2e-tests/SKILL.md', facts: ['createIsolatedCompany(label)', 'dispose()'] },
	{ skill: '.agents/skills/mobile-testing/SKILL.md', facts: ['createIsolatedCompany(label)', 'newTechnicianPage(browser)'] },
	{ skill: '.agents/skills/backend-integration-tests/SKILL.md', facts: ['generateUniqueSlug', 'generateUniqueEmail'] },
];

const domainDesignFacts = [
	{ skill: '.agents/skills/backend-use-cases/SKILL.md', facts: ['save(root)', 'transactionManager.run', 'publishAll'] },
	{ skill: '.agents/skills/backend-domain-model/SKILL.md', facts: ['aggregate', "Tell, Don't Ask", 'save(root)'] },
];

const migrationReversibilityFacts = ['schema.prisma', 'seed.ts', 'PrimitivesSchema'];

const migrationSkillPath = '.agents/skills/backend-db-migrations/SKILL.md';

const revertPlannerRolePath = 'harness/roles/revert-planner.md';

const staleE2eFixtureFacts = /no credit accounts are seeded|Available domains:/;

const e2eIsolationFixture = /createIsolatedCompany|isolatedCompany\.ts/;

const implementerDomainDesignPointer = /the domain design rules of the skills the digest names/;

const implementerDomainDesignFacts = /\baggregate|save\(root\)|transactionManager|Domain-First/i;

const leaderSkillsRuleStart = '**Skills rule**';

function e2eDomainFolders(relativeDir) {
	return readdirSync(join(repoRoot, relativeDir), { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => entry.name)
		.sort();
}

function namesE2eFolder(text, folder) {
	return text.includes(`\`${folder}\``) || text.includes(`e2e/domain/${folder}/`);
}

function roleSourcePaths() {
	return readdirSync(join(repoRoot, 'harness/roles'))
		.filter((name) => name.endsWith('.md'))
		.map((name) => `harness/roles/${name}`)
		.sort();
}

function missingFacts(path, facts) {
	const text = repoText(path);
	return facts.filter((fact) => !text.includes(fact)).map((fact) => `${path}: ${fact}`);
}

for (const { skill, domains } of e2eDomainSkills) {
	test(`${skill} names every e2e domain folder that exists under ${domains}`, () => {
		const text = repoText(skill);
		assert.deepEqual(
			e2eDomainFolders(domains).filter((folder) => !namesE2eFolder(text, folder)),
			[],
		);
	});
}

test('no role source names an e2e domain folder', () => {
	const folders = [...new Set(e2eDomainSkills.flatMap(({ domains }) => e2eDomainFolders(domains)))].sort();
	assert.deepEqual(
		roleSourcePaths().flatMap((role) => {
			const text = roleText(role);
			return folders.filter((folder) => namesE2eFolder(text, folder)).map((folder) => `${role}: ${folder}`);
		}),
		[],
	);
});

test('web-e2e-tests seeds the credit account of an isolated company with a super-admin topup and never in the shared company', () => {
	const skill = repoText('.agents/skills/web-e2e-tests/SKILL.md');
	assert.match(
		skill,
		/A credit account for an isolated company is seeded with a super-admin `POST \/api\/credit-accounts\/:companyId\/topup` \(expect 201\)/,
	);
	assert.match(skill, /never in the shared company/);
});

test('no role source states the stale e2e fixture facts, the domain list or that no credit accounts are seeded', () => {
	assert.deepEqual(
		roleSourcePaths().filter((role) => staleE2eFixtureFacts.test(roleText(role))),
		[],
	);
});

test('the testing skills carry the e2e and integration isolation fixtures', () => {
	assert.deepEqual(
		e2eIsolationFacts.flatMap(({ skill, facts }) => missingFacts(skill, facts)),
		[],
	);
});

test('no role source names the e2e isolated-company fixture', () => {
	assert.deepEqual(
		roleSourcePaths().filter((role) => e2eIsolationFixture.test(roleText(role))),
		[],
	);
});

test('the backend domain design skills carry the domain-first rules', () => {
	assert.deepEqual(
		domainDesignFacts.flatMap(({ skill, facts }) => missingFacts(skill, facts)),
		[],
	);
});

test('the implementer applies the domain design rules of the skills the digest names and names no aggregate or persistence call', () => {
	const implementer = roleText(implementerRolePath);
	assert.match(implementer, implementerDomainDesignPointer);
	assert.doesNotMatch(implementer, implementerDomainDesignFacts);
});

test('backend-db-migrations carries the schema, seed and codec facts the rollback assessment reads', () => {
	assert.deepEqual(missingFacts(migrationSkillPath, migrationReversibilityFacts), []);
});

test('the revert-planner role names no migration-tool specifics outside binding tokens', () => {
	const role = roleText(revertPlannerRolePath);
	assert.deepEqual(
		[...migrationReversibilityFacts, 'apps/backend/prisma'].filter((fact) => role.includes(fact)),
		[],
	);
});

for (const { path } of generatedLeaders) {
	test(`the generated leader ${path} Skills rule lists the domain design skills of an environment whose domain design paths a batch touches`, () => {
		const rule = generatedIndentedLine(repoText(path), leaderSkillsRuleStart);
		assert.ok(rule, 'the leader lost its Skills rule');
		assert.match(rule, /domain[_ ]design[_ ]skills/);
		assert.match(rule, /domain[_ ]design[_ ]paths/);
	});
}

const curateLearningsPath = '.agents/skills/curate-learnings/SKILL.md';

const openspecToLinearPath = '.agents/skills/openspec-to-linear/SKILL.md';

const securityLensOn = /an environment whose Security lens is on/;

const securityLensTriggers = [
	{ path: leaderRolePath, start: '- `reviewer-security` —' },
	{ path: leaderRolePath, start: "Launch with `subagent_type: 'reviewer-security'`" },
	{ path: codeReviewSkillPath, start: '- `reviewer-security` —' },
];

test('curate-learnings registers a new skill in the skills list of its environment in harness/project.yaml and never in the leader', () => {
	const skill = readSourceText(join(repoRoot, curateLearningsPath), 'utf8');
	const registration = skill.split('\n').find((line) => line.startsWith('2. `harness/project.yaml`'));
	assert.ok(registration, 'curate-learnings step 2 no longer registers the skill in harness/project.yaml');
	assert.match(registration, /the `skills` list \(`\{topic, names\}`\) of its environment's entry in `environments`/);
	assert.match(registration, /Never edit `harness\/roles\/leader\.md` for a registration/);
	assert.match(skill, /reverting its registration edits in `harness\/roles\.yaml` and `harness\/project\.yaml`/);
	assert.match(skill, /without its `roles\.yaml` and `harness\/project\.yaml` \(environment `skills`\) registration is invisible/);
	assert.doesNotMatch(
		skill,
		/`harness\/roles\/leader\.md`, Environment Config table|leader Skills-column registration|`harness\/roles\.yaml` and `harness\/roles\/leader\.md`/,
	);
});

test('openspec-to-linear keeps the cross-environment, domain → application → infrastructure and foundation → UI blocked-by rules', () => {
	const skill = readSourceText(join(repoRoot, openspecToLinearPath), 'utf8');
	assert.match(skill, /^\| Sections of an environment earlier in the environment order[^|]*\| The later \*\*blocked by\*\* the earlier \|$/m);
	assert.match(
		skill,
		/^\| Within one environment: its domain sections → its application sections → its infrastructure sections \| Natural order, set \*\*blocked by\*\* chain \|$/m,
	);
	assert.match(
		skill,
		/^\| Within one environment: its foundation sections \([^)]*\) → its UI sections \([^)]*\) \| UI \*\*blocked by\*\* Foundation \|$/m,
	);
});

for (const { path, start } of securityLensTriggers) {
	test(`${path} triggers the security lens "${start}" on an environment whose Security lens is on and names no environment`, () => {
		const line = generatedIndentedLine(readSourceText(join(repoRoot, path), 'utf8'), start);
		assert.ok(line, `${path} lost its security lens trigger "${start}"`);
		assert.match(line, securityLensOn);
		assert.deepEqual(
			bindingFor(repoRoot)
				.environments.map(({ id }) => id)
				.filter((id) => new RegExp(`\\b${id}\\b`).test(line)),
			[],
		);
		assert.doesNotMatch(line, /apps\//);
	});
}

test('the leader Skills rule lists the security review skill for the digest of an environment whose Security lens is on', () => {
	const rule = generatedIndentedLine(leaderRole(), leaderSkillsRuleStart);
	assert.ok(rule, 'the leader lost its Skills rule');
	assert.match(
		rule,
		/the digest of an environment whose Security lens is on, as the security lens receives it, always lists that environment's security review skill/,
	);
});

function leaderStepTwelve() {
	const leader = leaderRole();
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
	assert.match(step, /\bone fix round\b/);
	assert.match(step, /\bthen stop, whatever it reports\b/);
	assert.doesNotMatch(step, /\bleftover round\b/, 'step 12 still runs a bounded leftover round after its one fix round');
	assert.match(step, /`Not fixed \(round cap\): file:line — one line`/);
	assert.match(step, /A round that ends without `APPROVED` gets no new seal\./);
	assert.match(step, /\*\*On `APPROVED`\.\*\*[^\n]*commit with a new seal per step 11a/);
	const leader = leaderRole();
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
	const leader = leaderRole();
	const start = leader.search(new RegExp(`^${number}\\. \\*\\*`, 'm'));
	assert.notEqual(start, -1, `the leader protocol has no step ${number}`);
	const rest = leader.slice(start + 1);
	const next = rest.search(/\n(?:\d+(?:\.\d+)?\. \*\*|## )/);
	return next === -1 ? leader.slice(start) : leader.slice(start, start + 1 + next);
}

test('leader step 13 Delivery follows the deliver-pr skill with context interactive', () => {
	const leader = leaderRole();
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
	const leader = leaderRole();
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
	const task = taskSkill();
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
	const task = taskSkill();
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
		sentencesOf(delivery).some(
			(sentence) => sentence.startsWith('A post-approval round in progress (') && sentence.endsWith(') is resumed first, then step 13.'),
		),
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
		const text = readSourceText(join(repoRoot, source), 'utf8');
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
	const leader = leaderRole();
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
	const boundaries = markdownSection(leaderRole(), 'Role Boundaries');
	const line = boundaries.split('\n').find((candidate) => candidate.startsWith('- ❌ Never merge a PR'));
	assert.ok(line, 'Role Boundaries lost the never-merge line');
	assert.ok(line.startsWith('- ❌ Never merge a PR, never open one as a draft, never push to `main`/`develop`'));
	assert.ok(line.includes('opens the pull request ready for review and pushes only to its push target'));
});

test('the task skill records the delivery inputs before Step 4 creates the branch and reports them in its summary', () => {
	const task = taskSkill();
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
	const instructions = readSourceText(join(repoRoot, 'harness/instructions.md'), 'utf8');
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
		const lines = readSourceText(join(repoRoot, generated), 'utf8').split('\n');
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
		const sentences = sentencesOf(readSourceText(join(repoRoot, routine), 'utf8'));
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
	const leader = leaderRole();
	const line = leader.split('\n').find((candidate) => candidate.includes('**A post-approval round (step 12)**'));
	assert.ok(line, 'step 1 lost its post-approval resume line');
	assert.match(line, /resume step 12 for the highest such N/);
	assert.match(line, /ahead of every line above that reads `review_\{change\}\.md` or `curation_\{change\}\.md`/);
	assert.match(line, /`node scripts\/harness\/review-seal\.mjs verify --base origin\/<base> --head HEAD` exits 0/);
});

function codeReviewSealStep() {
	const skill = codeReviewSkill();
	const proposal = skill.indexOf('\n### 4b. Proposal-only PR');
	const start = skill.indexOf('\n### 4c. Sealed PR — skip the panel');
	const next = skill.indexOf('\n### 5. Build the context digest');
	assert.notEqual(start, -1, 'code-review-pr lost its step 4c');
	assert.ok(proposal !== -1 && proposal < start && start < next, 'step 4c no longer sits after step 4b and before step 5');
	return skill.slice(start, next);
}

test('code-review-pr step 4 sends a code PR to the seal check of step 4c', () => {
	const skill = codeReviewSkill();
	assert.match(
		skill,
		/A PR that also changes any file outside that directory \(a mixed diff\) is reviewed as code, as below, starting with the seal check of step 4c\./,
	);
});

test('code-review-pr step 4c verifies the seal and on a sealed head posts one marked COMMENT with no inline comment and stops', () => {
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

test('code-review-pr step 4c continues with step 5 on every other result and when the checker is absent', () => {
	const step = codeReviewSealStep();
	const other = step.split('\n').find((line) => line.startsWith('4. **Any other result**'));
	assert.ok(other, 'step 4c lost its "Any other result" branch');
	assert.match(other, /`nothing to seal`, `no Review-Seal trailer`, `seal mismatch`, any other exit/);
	assert.match(other, /`scripts\/harness\/review-seal\.mjs` absent from the working tree → continue with step 5/);
	assert.match(other, /Never treat a missing checker as a seal\./);
});

test('code-review-pr step 7f passes the CHANGE SPEC block to the verifier of a Correctness finding', () => {
	const skill = codeReviewSkill();
	const start = skill.indexOf('\n#### 7f. Verify');
	assert.notEqual(start, -1, 'code-review-pr lost its step 7f');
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
	const nightly = nightlyRoutine().replace(/\s+/g, ' ');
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
		const blocks = blocksOf(readSourceText(join(repoRoot, routine), 'utf8')).filter((block) => sealsPerStepTwelve.test(block));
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
		const claims = clausesOf(readSourceText(join(repoRoot, routine), 'utf8')).filter(claimsSeal);
		assert.ok(claims.length > 0, `${routine} no longer seals a merge or a fix`);
		for (const clause of claims) {
			if (!conditionsSealOnVerdict(clause)) unconditioned.push(`${routine}: ${clause}`);
		}
	}
	assert.deepEqual(unconditioned, [], 'a routine sentence seals a merge or a fix without naming APPROVED or pointing to the unapproved rule');
});

test('the harness README lists exactly the files package.json harness:test runs, and every harness test file is among them', () => {
	const manifest = JSON.parse(readSourceText(join(repoRoot, 'package.json'), 'utf8'));
	const script = manifest.scripts['harness:test'];
	const readme = harnessReadme();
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
	const readme = harnessReadme();
	const redPhase = readme.split('\n').find((line) => line.startsWith('**The `harness` environment.**'));
	assert.ok(redPhase, 'the README lost its harness environment paragraph');
	const leader = leaderRole();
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
	const readme = harnessReadme();
	const gotcha = readme.split('\n').find((line) => line.startsWith('- **The sealed-head skip of PR reviews applies once merged to main**'));
	assert.ok(gotcha, 'the README lost its sealed-head skip gotcha');
	assert.match(gotcha, /`\.claude\/routines\/pr-review\.md` checks out `origin\/main`/);
	assert.match(gotcha, /a sealed code PR still gets the full panel/);
	const routine = readSourceText(join(repoRoot, '.claude/routines/pr-review.md'), 'utf8');
	assert.match(routine, /git checkout -B \S+ origin\/main/, 'pr-review.md no longer checks out origin/main; the gotcha is stale');
});

test('the owned-rule scan covers both seal routines and the harness README', () => {
	for (const file of ['.claude/routines/epic-task-implementer.md', '.claude/routines/nightly-repair.md', 'docs/harness/README.md']) {
		assert.ok(ownershipFiles.includes(file), `${file} is not scanned for owned-rule restatements`);
	}
});

test('the README Skills registry paragraph lists deliver-pr among the leader skills', () => {
	const readme = harnessReadme();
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
	const readme = harnessReadme();
	const routines = readme.split('\n').find((line) => line.startsWith('Hand-maintained, not generated: `.claude/routines/*.md`'));
	assert.ok(routines, 'the README lost its hand-maintained routines paragraph');
	const sentence = routines.split(/(?<=\.)\s+/).find((part) => part.includes('epic-task-implementer') && part.includes('`deliver-pr`'));
	assert.ok(sentence, 'the hand-maintained routines paragraph has no sentence naming deliver-pr for epic-task-implementer');
	assert.match(sentence, /delivery/i, 'the routines paragraph names deliver-pr without saying the routine takes its delivery from it');
});

test('the README A skill rule names deliver-pr as the leader-registered exception with no Environment Config row and no cases file', () => {
	const readme = harnessReadme();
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
	const readme = harnessReadme();
	const references = [...readme.matchAll(/`deliver-pr` › ([^\n]*)/g)].map((match) => match[1]);
	assertPointsOnlyToDeliverPrSections('the README', references);
});

test('the README Lean PR CI paragraph sends interactive /task through the deliver-pr Preflight unless --no-pr', () => {
	const readme = harnessReadme();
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
	const leader = leaderRole();
	assert.match(
		leader,
		/^13\. \*\*Delivery \(unless --no-pr\)\*\*: Skipped when the `\/task` call carries `--no-pr`\./m,
		'leader step 13 no longer skips the delivery under --no-pr, so the README claim is stale',
	);
});

test('the test-impact description names the deliver-pr delivery of interactive /task and of the epic routine, and deliver-pr Preflight reads test-impact', () => {
	const description = skillDescription('test-impact', readSourceText(join(repoRoot, '.agents/skills/test-impact/SKILL.md'), 'utf8'));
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
	const implementer = implementerRole();
	const implementerFormatStart = implementer.indexOf('\n## Report Format');
	assert.notEqual(implementerFormatStart, -1, 'the implementer lost its Report Format');
	const implementerFormat = implementer.slice(implementerFormatStart, implementer.indexOf('\n## Scope: Tasks Only', implementerFormatStart + 1));
	assert.match(implementerFormat, /^### Behaviour claims$/m);
	assert.match(implementerFormat, /^\| Claim \| Command \| Exact expected output \/ exit code \|$/m);
	assert.match(implementerFormat, /fix rounds and fix-tests batches only/);
	assert.match(implementerFormat, /The test-writer pins each row with a test \(its Fix round mode\)/);

	const testWriter = testWriterRole();
	const fixRound = markdownSection(testWriterFixMode(), 'Fix round mode');
	const claimsParagraph = fixRound.split('\n').find((line) => line.startsWith('**Behaviour claims.**'));
	assert.ok(claimsParagraph, 'the test-writer Fix round mode lost its Behaviour claims paragraph');
	assert.match(claimsParagraph, /asserts that exact output or exit code — never a looser match/);
	assert.match(claimsParagraph, /Report each row under `### Claims pinned`/);
	assert.match(claimsParagraph, /never leave a claim unpinned/);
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

function fixTemplateClaimsBullet() {
	const claims = sliceBetween(leaderRole(), /^### Fix Template/m, /^### /m, 'the leader Fix Template')
		.split('\n')
		.find((line) => line.startsWith('- Behaviour claims of the fix:'));
	assert.ok(claims, 'the Fix Template lost its Behaviour claims bullet');
	return claims;
}

test('should continue the round test-writer after the implementer replies to pin its behaviour claims under Claims pinned of its own fix report when the Fix Template passes the claims', () => {
	const claims = fixTemplateClaimsBullet();
	assert.match(claims, /`### Behaviour claims`/, 'the Fix Template bullet no longer passes the implementer behaviour claims');
	assert.ok(
		sentenceWithAll(claims, [/\bcontinu\w*/, /\btest-writer\b/, /\bimplementer\b/]),
		'the Fix Template does not continue the round test-writer after the implementer replies',
	);
	assert.match(claims, /`### Claims pinned`/, 'the Fix Template no longer has the claims reported under ### Claims pinned');
	assert.match(
		claims,
		/\bbefore step 9c captures the fix diff and before step 9d re-runs verification\b/,
		'the Fix Template no longer has the claims pinned before step 9c captures the fix diff and before step 9d re-runs verification',
	);
	assert.match(
		claims,
		/\ba claim with no row there is a fix-round gap you send back to the test-writer\b/,
		'the Fix Template no longer sends a claim with no row back to the test-writer as a fix-round gap',
	);
	assert.doesNotMatch(claims, /_claims/, 'the Fix Template still names a separate claims report');
	assert.doesNotMatch(claims, /\bin one claims batch\b/, 'the Fix Template still launches a separate claims batch');
});

test('should have the fix-tests test-writer pin the implementer behaviour claims under Claims pinned with no separate claims report when the Fix-Tests Template passes the claims', () => {
	const fixTests = sliceBetween(leaderRole(), /^### Fix-Tests Template/m, /^### /m, 'the leader Fix-Tests Template');
	const claims = fixTests.split('\n').find((line) => line.startsWith('- Behaviour claims:'));
	assert.ok(claims, 'the Fix-Tests Template lost its Behaviour claims bullet');
	assert.match(claims, /`### Behaviour claims`/, 'the Fix-Tests Template bullet no longer passes the implementer behaviour claims');
	assert.match(claims, /\btest-writer\b/, 'the Fix-Tests Template no longer has a test-writer pin the claims');
	assert.match(claims, /`### Claims pinned`/, 'the Fix-Tests Template does not have the claims reported under ### Claims pinned');
	assert.match(
		claims,
		/\bpins every `### Behaviour claims` row of the implementer's fix-tests report before you return to step 7\.5\b/,
		'the Fix-Tests Template no longer has the claims pinned before the return to step 7.5',
	);
	assert.match(
		claims,
		/\bpins each one as the Fix Template states\b/,
		'the Fix-Tests Template no longer pins the claims as the Fix Template states, fix-round gap included',
	);
	assert.doesNotMatch(claims, /fix-tests_claims/, 'the Fix-Tests Template still names a separate fix-tests claims report');
});

test('should continue the round test-writer after the implementer replies to pin its behaviour claims with no separate claims batch when step 9b splits a fix round', () => {
	const step = leaderLetteredSubstep(9, 'b');
	const sentence = sentenceWithAll(step, [/`### Behaviour claims`/, /\bcontinu\w*/, /\btest-writer\b/]);
	assert.ok(sentence, 'step 9b does not continue the round test-writer to pin the implementer behaviour claims');
	assert.match(sentence, /\bimplementer\b/, 'the step 9b claims continuation is not bound to the implementer reply');
	assert.doesNotMatch(step, /\*\*Claims batch:\*\*/, 'step 9b still states a separate Claims batch');
	assert.doesNotMatch(step, /\bone test-writer claims batch\b/, 'step 9b still launches one test-writer claims batch');
});

test('should never wait on a claims batch or read a claims report when step 9c captures the fix diff', () => {
	const step = leaderLetteredSubstep(9, 'c');
	assert.doesNotMatch(step, /\bclaims batch\b/, 'step 9c still waits on the round claims batch');
	assert.doesNotMatch(step, /\bclaims report\b/, 'step 9c still reads the files of a claims report');
});

test('should trigger the delta conventions lens from the implementer and test-writer fix reports with no claims report when step 9d picks its lenses', () => {
	const conventions = leaderLetteredSubstep(9, 'd')
		.split('\n')
		.find((line) => line.trimStart().startsWith('- the conventions lens of each environment'));
	assert.ok(conventions, 'step 9d lost its conventions lens trigger');
	assert.match(conventions, /`tests_\{change\}_fix\{N\}\[_\{env\}\]\.md`/, 'the conventions lens trigger no longer reads the test-writer fix report');
	assert.doesNotMatch(conventions, /_claims/, 'the conventions lens trigger still reads a separate claims report');
});

test('should have the fix-tests test-writer pin the implementer behaviour claims with no separate claims batch when step 7.5 retries a failed verification', () => {
	const retry = leaderNumberedStep('7\\.5')
		.split('\n')
		.find((line) => line.includes('batch name `fix-tests`'));
	assert.ok(retry, 'the leader lost the step 7.5 fix-tests retry');
	assert.ok(
		sentenceWithAll(retry, [/`### Behaviour claims`/, /\btest-writer\b/]),
		'the step 7.5 retry no longer has a test-writer pin the implementer behaviour claims',
	);
	assert.doesNotMatch(retry, /\bclaims batch\b/, 'the step 7.5 retry still launches a separate claims batch');
});

test('should relaunch a claims-only test-writer when a resumed fix round has an implementer report listing behaviour claims and a test-writer report without Claims pinned', () => {
	const step = leaderNumberedStep(1);
	assert.doesNotMatch(step, /fix\{N\}_claims|fix-tests_claims/, 'step 1 still resumes a separate claims report');
	const line = step.split('\n').find((candidate) => candidate.includes('`### Claims pinned`'));
	assert.ok(line, 'step 1 has no resume line for a test-writer fix report without ### Claims pinned');
	assert.match(line, /`### Behaviour claims`/, 'the step 1 claims resume line does not read the implementer behaviour claims');
	assert.match(line, /\btest-writer\b/, 'the step 1 claims resume line does not relaunch a test-writer');
	assert.match(
		line,
		/\bclaims[ -]only\b|\bthe claims only\b/,
		'the step 1 claims resume line does not relaunch the test-writer with the claims only',
	);
});

test('should keep the existing sections of the round test-writer report and carry its own fix list when it is missing when step 1 relaunches a claims test-writer on a resumed fix round', () => {
	const claimsLines = leaderNumberedStep(1)
		.split('\n')
		.filter((line) => line.includes('`### Claims pinned`') && line.includes('`### Behaviour claims`'))
		.join('\n');
	assert.notEqual(claimsLines, '', 'step 1 has no resume line for a test-writer fix report without ### Claims pinned');
	const fixTemplateClaims = fixTemplateClaimsBullet();
	const fixModeClaims =
		blocksOf(markdownSection(testWriterFixMode(), 'Fix round mode')).find((block) => /^\s*\*\*Behaviour claims\.\*\*/.test(block)) ?? '';
	const keepsSections = [claimsLines, fixTemplateClaims, fixModeClaims].some((text) =>
		sentenceWithAll(text, [/`### Claims pinned`/, /\b(?:keep\w*|preserv\w*|leav\w* [^.]*\bas (?:it is|they are))\b/, /\bsections?\b/]),
	);
	assert.ok(
		keepsSections,
		'a claims test-writer relaunched into an existing round report may rewrite it: nothing keeps its existing sections while it adds ### Claims pinned',
	);
	const missingReport = sentenceWithAll(claimsLines, [/\bmissing\b/, /\b(?:fix list|test findings)\b/]) ?? '';
	assert.match(
		missingReport,
		/\b(?:also|together with|plus|as well as|carr\w*|with)\b/,
		'step 1 relaunches a claims-only test-writer when the round test-writer report is missing, dropping its own fix list',
	);
	assert.doesNotMatch(
		missingReport,
		/\bin place of the fix list\b/,
		'step 1 still replaces the fix list of a missing round test-writer report with the claims',
	);
});

test('should state the claims procedure as the fix-round test-writer continued after the implementer replies when the Fix round mode pins behaviour claims', () => {
	const claims = blocksOf(markdownSection(testWriterFixMode(), 'Fix round mode')).find((block) => /^\s*\*\*Behaviour claims\.\*\*/.test(block));
	assert.ok(claims, `${testWriterFixModePath} › Fix round mode lost its Behaviour claims paragraph`);
	assert.ok(
		sentenceWithAll(claims, [/\bcontinu\w*/, /\bimplementer\b/]),
		'the Fix round mode does not pin the claims as the same test-writer continued after the implementer replies',
	);
	assert.doesNotMatch(claims, /\bclaims batch\b/, 'the Fix round mode still pins the claims in a separate claims batch');
});

test('should review a polish round whose fix list holds no CRITICAL by the correctness lens alone of each environment the polish diff touches after step 7.5 when step 9 runs the polish round', () => {
	const rule = blocksOf(leaderNumberedStep(9)).find((block) => /\bpolish\b/.test(block) && /\bno CRITICAL\b/.test(block));
	assert.ok(rule, 'step 9 does not give a polish round whose fix list holds no CRITICAL its own review');
	assert.match(rule, /\bstep 7\.5\b/, 'the polish review is not verified by step 7.5 over its environments');
	assert.match(rule, /\bonly the correctness lens\b|\bcorrectness lens alone\b/, 'the polish review is not the correctness lens alone');
	assert.match(
		rule,
		/\beach environment the polish diff touches\b/,
		'the polish review does not launch one correctness lens per environment the polish diff touches',
	);
	assert.match(rule, /\bdelta variant\b/, 'the polish review correctness lens does not run its delta variant');
	assert.match(rule, /\bpolish diff only\b|\bonly the polish diff\b|\bover the polish diff\b/, 'the polish review is not scoped to the polish diff');
	assert.match(
		rule,
		/\bevery prior finding\b[^.]*\bpolish list\b/,
		'the polish review correctness lens does not judge every prior finding of the polish list',
	);
});

test('should keep the full delta panel when the polish round resolves a CRITICAL', () => {
	assert.ok(
		sentenceWithAll(leaderNumberedStep(9), [/\bpolish\b/, /\bresolves a CRITICAL\b/, /\bdelta panel\b/]),
		'step 9 does not keep the full delta panel for a polish round that resolves a CRITICAL',
	);
});

test('should run the merge and finalize of a polish review with --polish over the previous round snapshot when step 9d reviews a polish round with no CRITICAL', () => {
	assert.ok(
		sentenceWithAll(leaderNumberedStep(9), [/`merge` and `finalize` run with `--previous [^`]*_round\{N-1\}\.md --polish`/]),
		'step 9d no longer runs the polish review merge and finalize with --previous <snapshot> --polish',
	);
});

test('should fall back to the full delta panel without --polish and keep the run going when merge --polish fails because no environment holds a prior finding', () => {
	const sentence = sentenceWithAll(leaderNumberedStep(9), [/`merge --polish` fails because no environment holds a prior finding/]);
	assert.ok(sentence, 'step 9d lost the fall-back for a merge --polish that no environment can judge');
	assert.match(sentence, /\bit has no file, or its file lies under no environment's Paths\b/, 'the fall-back does not name both causes');
	assert.match(
		sentence,
		/\bfull delta panel\b[^;]*\bwith no `--polish`/,
		'the fall-back does not review the polish round with the full delta panel without --polish',
	);
	assert.match(sentence, /\bthat failure never ends the run\b/, 'the fall-back lets the merge --polish failure end the run');
});

test('should run finalize with --polish exactly when the merged report carries a Polish Review section when step 1 resumes a review round at its merged report', () => {
	assert.ok(
		leaderNumberedStep(1).includes(
			'and with `--polish` exactly when `_merged` carries a `### Polish Review` section (its `merge` ran with `--polish`, step 9d › Polish review)',
		),
		'the step 1 _merged resume line no longer runs finalize with --polish when _merged carries a ### Polish Review section',
	);
});

test('should resume an approved polish round with no CRITICAL as a polish review merged with --polish and falling back to the full delta panel when step 1 resumes a review round at its lens reports', () => {
	const step = leaderNumberedStep(1);
	assert.ok(
		step.includes(
			'A round that reviews a polish round whose fix list held no CRITICAL — the snapshot `review_{change}_round{N-1}.md` is `APPROVED` and no finding of its polish list is CRITICAL — is a polish review',
		),
		'the step 1 lens-reports resume line no longer recognises a polish review from an APPROVED snapshot with no CRITICAL in its polish list',
	);
	assert.ok(
		step.includes(
			'relaunch the missing correctness lenses that step 9d › Polish review selects and run `merge` with `--previous openspec/progress/review_{change}_round{N-1}.md --polish`; when that `merge --polish` fails, the fall-back of step 9d › Polish review applies (the full delta panel, with no `--polish`)',
		),
		'the step 1 lens-reports resume line no longer merges a resumed polish review with --polish and its fall-back',
	);
});

test('should admit the unqueued S or M guardrails of a curation written before guardrails were queued as Follow-ups when step 10 and the role boundaries list what a Follow-up is', () => {
	assert.ok(
		leaderNumberedStep(10).includes('and, for a curation written before guardrails were queued, its unqueued guardrails of size S or M (step 1)'),
		'the step 10 Follow-ups bullet no longer admits the unqueued S or M guardrails of a pre-change curation',
	);
	assert.ok(
		leaderRole().includes('(with the unqueued S or M ones of a curation written before guardrails were queued, step 1), nothing else'),
		'the role boundaries no longer admit the unqueued S or M guardrails of a pre-change curation as Follow-ups',
	);
});

test('should point to step 9.5 Curator guardrails with no restated queue rule when step 12e launches the curator on APPROVED', () => {
	const step = leaderLetteredSubstep(12, 'e');
	assert.ok(
		step.includes('its guardrails follow step 9.5 › Curator guardrails.'),
		'step 12e no longer points its guardrails to step 9.5 › Curator guardrails',
	);
	assert.doesNotMatch(step, /\bsize S or M\b|\bS or M\b|\bnever a harness issue\b/, 'step 12e still restates the S/M queue rule of step 9.5');
});

test('should route a harness learning like every other guardrail, queued at S or M and a Follow-up only at L, when curator item 7 lists it', () => {
	const curator = curatorRole();
	assert.ok(
		curator.includes('is routed like every other guardrail below (queued at size S or M, a Follow-up only at size L)'),
		'curator item 7 no longer routes a harness learning like every other guardrail',
	);
	assert.doesNotMatch(curator, /never as a Follow-up/, 'curator item 7 still says a harness learning is never a Follow-up');
});

test('should leave out the pending files an open docs PR moves or rewrites and the guardrail entries an open guardrail PR implements or archives when the learnings-curator Phase 0 guard runs', () => {
	const guard = sliceBetween(
		readSourceText(join(repoRoot, '.claude/routines/learnings-curator.md'), 'utf8'),
		/^4\. GUARD — queue already in flight\./m,
		/^\d+\. /m,
		'the learnings-curator Phase 0 in-flight guard',
	).replace(/\s+/g, ' ');
	assert.match(
		guard,
		/\bEvery pending file such a PR moves or rewrites \(/,
		'the Phase 0 guard no longer leaves out pending files an open docs PR rewrites',
	);
	assert.match(
		guard,
		/\bevery `guardrail` entry such a PR implements or archives \(its body or its files list name it\) is OUT of this run too: Phase 3 leaves it in its pending file as it is, Phase 5 never implements its group again\b/,
		'the Phase 0 guard no longer leaves out the guardrail entries an open guardrail PR implements or archives',
	);
});

test('should exclude the pending files an open curation PR moves or rewrites and the guardrail entries an open guardrail PR implements or archives when the curate-learnings Pitfalls list the in-flight work', () => {
	assert.ok(
		readSourceText(join(repoRoot, curateLearningsPath), 'utf8').includes(
			'- Pending files moved or rewritten by a curation PR that is still open, and the `guardrail` entries a guardrail PR that is still open implements or archives, stay on',
		),
		'the curate-learnings Pitfalls no longer exclude rewritten pending files and in-flight guardrail entries',
	);
});

test('should name the mode source for the rules of one of its modes when the harness README says how to change a role prompt or behaviour', () => {
	assert.ok(
		harnessReadme().includes(
			'edit the neutral body in `harness/roles/<role>.md`, or, for the rules of one of its modes, the mode source `harness/roles/modes/<role>/<mode>.md` (see "Role modes")',
		),
		'How to change X › A role prompt or behaviour no longer names the mode source',
	);
});

test("should point the Fix round mode at the role body's Run what you wrote and leave no code-batch selection sentence in the artifact mode when the mode files are read", () => {
	assert.ok(
		testWriterFixMode().includes("with the commands of your role body's `## Run what you wrote`"),
		"the Fix round mode no longer points at the role body's ## Run what you wrote",
	);
	assert.doesNotMatch(
		implementerArtifactMode(),
		/## Contract Batch|\bprotocol above\b/,
		'the artifact mode still carries the code-batch selection sentence that refers to the protocol above and ## Contract Batch',
	);
});

test('should launch the judge of every polish-list finding or define a fall-back for a missing judge report when the polish review picks its correctness lenses for a finding whose environment the polish diff does not touch', () => {
	const rule = blocksOf(leaderNumberedStep(9)).find((block) => block.includes('**Polish review.**'));
	assert.ok(rule, 'step 9 lost its Polish review rule');
	const launchesEveryJudge = sentencesOf(rule).some((sentence) =>
		/\bcorrectness lens of each environment the polish diff touches,? (?:and|or|plus)\b[^.:]*\benvironment\b[^.:]*\b(?:finding|polish list|judge)\b/.test(
			sentence,
		),
	);
	const fallsBackOnMissingJudge = sentencesOf(rule).some(
		(sentence) =>
			/`merge --polish`/.test(sentence) &&
			/\bfails?\b/.test(sentence) &&
			/\b(?:not found|missing|not launched|judge report|for any reason|whatever the reason|any failure)\b/.test(sentence),
	);
	assert.ok(
		launchesEveryJudge || fallsBackOnMissingJudge,
		'a polish-list finding whose environment the polish diff does not touch has no judge lens and no fall-back when merge --polish fails naming its missing judge report',
	);
});

test('should launch and assign the judge of every open prior finding of the snapshot or fall back on any merge --polish failure when the snapshot holds an open prior finding outside the polish list', () => {
	const rule = blocksOf(leaderNumberedStep(9)).find((block) => block.includes('**Polish review.**'));
	assert.ok(rule, 'step 9 lost its Polish review rule');
	const sentences = sentencesOf(rule);
	const judgesEveryOpenPriorFinding = sentences.some(
		(sentence) =>
			/\b(?:every|each|all)(?: of the)? (?:open )?prior findings?\b(?![^.;]*?\bof the polish list\b)[^.]*?(?:\bsnapshot\b|_round\{N-1\}|\boutside the polish list\b|\bnot on the polish list\b|\bpolish list or not\b|\bout of hand\b)/.test(
				sentence,
			) && /\b(?:judges?|judged|assigns?|launch(?:es|ed)?)\b/.test(sentence),
	);
	const fallsBackOnAnyFailure = sentences.some(
		(sentence) =>
			/`merge --polish`[^.]*\bfails?\b/.test(sentence) &&
			/\bfull delta panel\b/.test(sentence) &&
			(/`merge --polish` fails?\b(?!\s+because\b)/.test(sentence) ||
				/\b(?:any|every|whatever)(?: other)? (?:failure|reason|cause)\b|\bfails? for any\b|\bfor another (?:reason|cause)\b|\bwhatever the (?:reason|cause)\b/.test(
					sentence,
				) ||
				(/\bnot found\b|\bmissing judge report\b/.test(sentence) && /\bno resolution row\b/.test(sentence))),
	);
	assert.ok(
		judgesEveryOpenPriorFinding || fallsBackOnAnyFailure,
		'an open prior finding of the snapshot outside the polish list (one step 9 ruled out of hand) gets no launched judge and no fall-back, so merge --polish fails naming its missing judge report or resolution row with no defined path',
	);
});

test('should launch the correctness lens of each environment that judges an open prior finding of the snapshot and have it judge every such finding on or off the polish list when step 9d picks the polish review lenses', () => {
	const rule = blocksOf(leaderNumberedStep(9)).find((block) => block.includes('**Polish review.**'));
	assert.ok(rule, 'step 9 lost its Polish review rule');
	assert.ok(
		rule.includes(
			'by only the correctness lens of each environment the polish diff touches and of each environment that judges an open prior finding of the snapshot (',
		),
		'the Polish review no longer launches the correctness lens of each environment that judges an open prior finding of the snapshot',
	);
	assert.ok(
		rule.includes(
			'judges every prior finding of the snapshot in its environment that is neither deferred nor resolved, on the polish list or ruled out of hand by step 9 (a Follow-up, a harness issue), whichever lens owns it',
		),
		'the Polish review lens no longer judges every open prior finding of the snapshot, on the polish list or ruled out of hand by step 9',
	);
	assert.doesNotMatch(
		rule,
		/\beach environment that judges a finding of the polish list\b|\bjudges every prior finding of the polish list in its environment\b/,
		'the Polish review still limits its judges to the findings of the polish list',
	);
});

function fixTestsTemplateClaimsBullet() {
	const claims = sliceBetween(leaderRole(), /^### Fix-Tests Template/m, /^### /m, 'the leader Fix-Tests Template')
		.split('\n')
		.filter((line) => line.startsWith('- Behaviour claims'))
		.find((line) => line.includes('fix-tests'));
	assert.ok(claims, 'the Fix-Tests Template lost its Behaviour claims bullet');
	return claims;
}

test('should state the claims relaunch rule once in the step 1 claims resume line and point the Fix Template, the Fix-Tests Template and the Fix round mode at it when a resumed round relaunches a claims test-writer', () => {
	const claimsLine = leaderNumberedStep(1)
		.split('\n')
		.find((line) => line.includes('`### Claims pinned`') && line.includes('`### Behaviour claims`'));
	assert.ok(claimsLine, 'step 1 has no resume line for a test-writer fix report without ### Claims pinned');
	assert.ok(
		claimsLine.includes(
			'This line is the one home of that relaunch rule. When that report exists, the relaunch carries the claims only, and its prompt tells the test-writer to keep every existing section of the report as it is and add `### Claims pinned` to it.',
		),
		'the step 1 claims resume line no longer declares itself the one home of the relaunch rule whose prompt tells the test-writer to keep the report sections',
	);
	const fixTemplateClaims = fixTemplateClaimsBullet();
	assert.ok(
		fixTemplateClaims.includes(
			"A round with no test-writer in that environment launches one with this template, `subagent_type: 'test-writer'`, the line `Mode: fix round` and those rows verbatim (the claims only); a resumed round whose test-writer did not survive relaunches it as step 1's claims resume line states.",
		),
		"the Fix Template claims bullet no longer points a resumed round's relaunch at step 1's claims resume line",
	);
	assert.doesNotMatch(
		fixTemplateClaims,
		/\bsection by section\b|\bwhen that report is missing\b/,
		'the Fix Template claims bullet restates the relaunch rule of step 1',
	);
	const fixTestsClaims = fixTestsTemplateClaimsBullet();
	assert.ok(
		fixTestsClaims.includes(
			"in place of the `--- TEST FAILURE ---` block (the claims only); a resumed batch whose test-writer did not survive relaunches it as step 1's claims resume line states.",
		),
		"the Fix-Tests Template claims bullet no longer points a resumed batch's relaunch at step 1's claims resume line",
	);
	assert.doesNotMatch(
		fixTestsClaims,
		/\bkeeps its sections as they are\b|\bthat block together with those rows\b/,
		'the Fix-Tests Template claims bullet restates the relaunch rule of step 1',
	);
	const fixModeClaims =
		blocksOf(markdownSection(testWriterFixMode(), 'Fix round mode')).find((block) => /^\s*\*\*Behaviour claims\.\*\*/.test(block)) ?? '';
	assert.ok(
		fixModeClaims.includes(
			'pins them the same way, and a relaunch prompt says whether you write the whole report or add to the one that exists (leader step 1).',
		),
		'the Fix round mode no longer defers the relaunch report rule to the relaunch prompt of leader step 1',
	);
	assert.doesNotMatch(
		fixModeClaims,
		/\bRelaunched into a round report that already exists\b/,
		'the Fix round mode restates the relaunch rule of leader step 1',
	);
});

test('should start no further round and list each fixable finding left as Not fixed (round cap) when a cap or the polish round is spent', () => {
	const rule = blocksOf(leaderNumberedStep(9)).find((block) => block.includes('**Round caps never create'));
	assert.ok(rule, 'step 9 lost its round-caps rule');
	assert.doesNotMatch(rule, /\bleftover round\b/, 'the round-caps rule still runs a bounded leftover round');
	assert.ok(
		sentenceWithAll(rule, [/\bno further round\b/, /`Not fixed \(round cap\)/]),
		'the round-caps rule does not list each fixable finding left as Not fixed (round cap) with no further round',
	);
});

test('should end the review loop with no leftover round and list each fixable finding left as Not fixed (round cap) when step 9f reaches the round cap', () => {
	const step = leaderLetteredSubstep(9, 'f');
	assert.doesNotMatch(step, /\bleftover round\b/, 'step 9f still runs a bounded leftover round at the cap');
	assert.match(step, /`Not fixed \(round cap\)/, 'step 9f does not list each fixable finding left at the cap as Not fixed (round cap)');
});

test('should name no leftover round in any harness role, mode, skill, routine or harness doc when a cap or the polish round leaves fixable findings', () => {
	const offenders = findRestatements(repoRoot, { owners: [], signature: /\bleftover round\b/i }, ownershipFiles);
	assert.deepEqual(offenders, [], `a leftover round is still named at:\n${offenders.join('\n')}`);
});

test('leader step 11e keeps the files of an audit in progress', () => {
	const leader = leaderRole();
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
	const owner = testWriterRolePath;
	const block = testWriterRole()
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

test('the harness README notes once that resume state of a multi-step leader flow lives in an openspec/progress file with its own leader step 1 resume line, never only in the chat note', () => {
	const owner = 'docs/harness/README.md';
	const readme = harnessReadme();
	const notes = blocksOf(`${markdownSection(readme, 'How to change X')}\n\n${markdownSection(readme, 'Gotchas')}`).filter((block) =>
		/\bchat note\b/.test(block),
	);
	assert.equal(notes.length, 1, `${owner} › How to change X or Gotchas does not state the resume-line note exactly once`);
	const [note] = notes;
	assert.match(note, /\bresume lines?\b/, 'the note does not say how to write leader resume lines');
	assert.match(note, /`openspec\/progress\/[^`]*`/, 'the note does not keep the resume state in an openspec/progress file');
	assert.match(note, /\bnever only in\b[^.]*\bchat note\b/, 'the note does not forbid keeping the resume state only in the chat note');
	assert.match(note, /\bown\b[^.]*\bleader step 1\b[^.]*\bresume line\b/, 'the note does not give each such file its own leader step 1 resume line');
	assert.equal(blocksOf(readme).filter((block) => /\bchat note\b/.test(block)).length, 1, `${owner} states the resume-line note more than once`);
	const restatements = findRestatements(repoRoot, { owners: [owner], signature: /never only in[^.\n]*chat note/ }, ownershipFiles);
	assert.deepEqual(restatements, [], `the resume-line note is restated outside ${owner} at:\n${restatements.join('\n')}`);
});

test('the test-writer Red mode makes a red test fail on a value assertion, not only on a stub not implemented: error, with a second assertion or case when the stub throws first', () => {
	const owner = testWriterRedModePath;
	const testWriter = testWriterRedMode();
	const rules = blocksOf(markdownSection(testWriter, 'Red mode')).filter((block) => /\bvalue assertion\b/.test(block));
	assert.equal(rules.length, 1, `${owner} › Red mode does not state the value-assertion rule exactly once`);
	const [rule] = rules;
	assert.match(
		rule,
		/\bvalue assertion\b[^.]*\bnot only on\b[^.]*`not implemented:`/,
		'the rule does not refuse a red row that fails only on the stub not implemented: error',
	);
	assert.match(rule, /\bstub would throw first\b/, 'the rule does not cover a stub that throws before the value assertion');
	assert.match(rule, /\bsecond assertion or case\b/, 'the rule does not require a second assertion or case');
	assert.match(
		rule,
		/\bfails on a value once the stub is replaced\b/,
		'the second assertion or case does not fail on a value once the stub is replaced',
	);
	assert.equal(
		blocksOf(`${testWriterRole()}\n\n${testWriter}`).filter((block) => /\bvalue assertion\b/.test(block)).length,
		1,
		`${testWriterRolePath} and ${owner} state the value-assertion rule more than once`,
	);
	const restatements = findRestatements(repoRoot, { owners: [owner], signature: /once the stub is replaced/ }, ownershipFiles);
	assert.deepEqual(restatements, [], `the value-assertion rule is restated outside ${owner} at:\n${restatements.join('\n')}`);
});

function testWriterRedEvidenceRule() {
	const rules = blocksOf(markdownSection(testWriterRedMode(), 'Red mode')).filter((block) => block.startsWith('- **Red evidence.**'));
	assert.equal(rules.length, 1, `${testWriterRedModePath} › Red mode does not state the Red evidence rule exactly once`);
	return rules[0];
}

test('the test-writer Red evidence rule never lets a fail row quote the not implemented: throw of a stub of the method under test or of a collaborator', () => {
	const rule = testWriterRedEvidenceRule();
	assert.match(
		rule,
		/A `fail` row's first failing line quotes an assertion failing on a received value or on the awaited error's type or code, never the `not implemented:` throw of a stub, whether of the method under test or of a collaborator/,
		'the Red evidence rule lets a fail row quote a stub not implemented: throw',
	);
});

test('the test-writer Red evidence rule restructures a test that would die on the stub throw until an assertion receives the result before it gets its fail row', () => {
	const rule = testWriterRedEvidenceRule();
	assert.match(
		rule,
		/A test whose run would die on the stub throw is restructured until an assertion receives the result — `await expect\(promise\)\.rejects\.toThrow\(<DomainError>\)`, a `\.catch` into a value the test asserts on, or a split into tests that each reach their own assertion — and only then gets its `fail` row\./,
		'the Red evidence rule does not restructure a test that would die on the stub throw before giving it a fail row',
	);
});

test('the test-writer role has no stub-only result and its Red evidence table header reads Result (fail / pass-expected)', () => {
	const testWriter = testWriterRole();
	assert.doesNotMatch(testWriter, /stub-only/, `${testWriterRolePath} still names a stub-only result`);
	const report = sliceBetween(testWriter, /^## Report Format$/m, /\n## Rules$/m, `${testWriterRolePath} › Report Format`);
	const headers = report.split('\n').filter((line) => line.startsWith('| File | Test | Result ('));
	assert.deepEqual(
		headers,
		['| File | Test | Result (fail / pass-expected) | First failing line | Why this is the right reason |'],
		`${testWriterRolePath} › Report Format › Red evidence table header does not read Result (fail / pass-expected)`,
	);
});

test('the leader Test-Writer Red Template run instruction makes a fail row quote an assertion receiving the result and restructures a test that would die on a stub throw', () => {
	const template = sliceBetween(leaderRole(), /^### Test-Writer Red Template/m, /^### /m, 'the leader Test-Writer Red Template');
	const runInstructions = blocksOf(template).filter((block) => block.startsWith('- Run instruction:'));
	assert.equal(runInstructions.length, 1, `${leaderRolePath} › Test-Writer Red Template does not carry exactly one Run instruction`);
	assert.match(
		runInstructions[0],
		/a `fail` row's first failing line quotes an assertion receiving the result, never a `not implemented:` stub throw, so a test that would die on one is restructured until an assertion receives the result/,
		'the Red Template run instruction does not make a fail row quote an assertion receiving the result or restructure a test that would die on a stub throw',
	);
	assert.doesNotMatch(runInstructions[0], /stub-only/, 'the Red Template run instruction still names stub-only');
});

test('the tests lens Red evidence flags a fail row quoting a not implemented: stub throw of the method under test or of a collaborator whatever the test expected', () => {
	const lens = readSourceText(join(repoRoot, 'harness/roles/reviewer-tests.md'), 'utf8');
	const redEvidence = sliceBetween(lens, /^### Red evidence/m, /\n#{1,3} /, 'the tests lens Red evidence section');
	const rules = blocksOf(redEvidence).filter((block) => block.startsWith('- **A `fail` row quoting a stub throw.**'));
	assert.equal(rules.length, 1, 'the tests lens › Red evidence does not flag a fail row quoting a stub throw exactly once');
	assert.match(
		rules[0],
		/A `fail` row whose first failing line quotes a `not implemented:` stub throw, of the method under test or of a collaborator, is a defect whatever the test expected/,
		'the tests lens does not flag a fail row quoting a not implemented: stub throw whatever the test expected',
	);
});

test('the test-writer Fix round mode pins both the producer and the consumer of each fix so deleting either turns a test red', () => {
	const owner = testWriterFixModePath;
	const testWriter = testWriterFixMode();
	const rules = blocksOf(markdownSection(testWriter, 'Fix round mode')).filter((block) => /\bproducer\b/.test(block));
	assert.equal(rules.length, 1, `${owner} › Fix round mode does not state the producer-and-consumer rule exactly once`);
	const [rule] = rules;
	assert.match(rule, /\b[Ff]or each fix\b/, 'the rule does not apply to each fix');
	assert.match(rule, /\bboth the producer\b[^.]*\band the consumer\b/, 'the rule does not pin both the producer and the consumer');
	assert.match(rule, /\bproducer\b[^.]*\bwrites\b/, 'the rule does not define the producer as what writes the record, file or field');
	assert.match(rule, /\bconsumer\b[^.]*\breads\b/, 'the rule does not define the consumer as what reads it');
	assert.match(rule, /\bdeleting either\b[^.]*\bred\b/, 'the rule does not make deleting either side turn a test red');
	assert.equal(
		blocksOf(`${testWriterRole()}\n\n${testWriter}`).filter((block) => /\bproducer\b/.test(block)).length,
		1,
		`${testWriterRolePath} and ${owner} state the producer-and-consumer rule more than once`,
	);
	const restatements = findRestatements(repoRoot, { owners: [owner], signature: /both the producer[^.\n]*and the consumer/ }, ownershipFiles);
	assert.deepEqual(restatements, [], `the producer-and-consumer rule is restated outside ${owner} at:\n${restatements.join('\n')}`);
});

test('the test-writer Fix round mode pins every added or reworded clause of a governed rule text with a rule-exceptions row that fails once the clause is reverted and names the clause each row pins', () => {
	const owner = testWriterFixModePath;
	const testWriter = testWriterFixMode();
	const rules = blocksOf(markdownSection(testWriter, 'Fix round mode')).filter((block) => /\brule-exceptions\b/.test(block));
	assert.equal(rules.length, 1, `${owner} › Fix round mode does not state the governed-rule-clause rule exactly once`);
	const rule = rules[0].replace(/\s+/g, ' ');
	assert.match(
		rule,
		/\badds or rewords a clause of a governed rule text\b/,
		'the rule does not apply to a round that adds or rewords a governed clause',
	);
	assert.match(
		rule,
		/`scripts\/harness\/rule-exceptions\.test\.mjs`/,
		'the rule does not pin the clause in scripts/harness/rule-exceptions.test.mjs',
	);
	assert.match(rule, /\bfails when the clause is reverted\b/, 'the rule does not make the row fail when the clause is reverted');
	assert.match(rule, /\bname\b[^.]*\bthe clause each row pins\b/, 'the rule does not have the report name the clause each row pins');
	assert.match(
		rule,
		/\bthe round, a polish round included, adds or rewords\b/,
		'the rule does not cover a polish round, or still names a leftover round',
	);
	assert.match(
		rule,
		/\(a role, skill, routine or main spec under `harness\/`, `\.agents\/skills\/`, `\.claude\/routines\/` or `openspec\/specs\/`\)/,
		'the rule no longer counts a main spec under openspec/specs/ as a governed rule text',
	);
	const restatements = findRestatements(repoRoot, { owners: [owner], signature: /fails when the clause is reverted/ }, ownershipFiles);
	assert.deepEqual(restatements, [], `the governed-rule-clause rule is restated outside ${owner} at:\n${restatements.join('\n')}`);
});

test('the test-writer Fix round mode gives the governed-rule-clause pins to the claim pins of the round test-writer, from the wording its claim rows quote, and names each pinned clause under Claims pinned', () => {
	const owner = testWriterFixModePath;
	const rules = blocksOf(markdownSection(testWriterFixMode(), 'Fix round mode')).filter((block) => /\brule-exceptions\b/.test(block));
	assert.equal(rules.length, 1, `${owner} › Fix round mode does not state the governed-rule-clause rule exactly once`);
	const [rule] = rules;
	assert.match(rule, /^\s*\*\*Governed rule clauses\.\*\*/, 'the Fix round mode lost its Governed rule clauses paragraph');
	assert.doesNotMatch(rule, /\bclaims batch\b/, 'the governed-rule-clause rule still gives the pins to a separate claims batch');
	assert.match(
		rule,
		/\bin place of a test that runs the row's command\b[^.]*\ba row in `scripts\/harness\/rule-exceptions\.test\.mjs`/,
		'the claim pins no longer write a rule-exceptions row in place of a test running the claim command',
	);
	assert.match(
		rule,
		/\bunder `### Claims pinned` the clause each row pins\b/,
		'the report no longer names each pinned clause under ### Claims pinned',
	);
	assert.match(
		rule,
		/\bfrom the wording (?:its|the) claim rows quote\b/,
		'the governed-clause pins no longer come from the wording the claim rows quote',
	);
	assert.doesNotMatch(rule, /### Coverage/, 'the rule still names the pinned clauses under ### Coverage');
});

test('the implementer Behaviour claims row lists each governed rule clause a fix round adds or rewords, quoting its new wording, with pnpm harness:test failing once the clause goes back', () => {
	const owner = implementerRolePath;
	const section = sliceBetween(implementerRole(), /^### Behaviour claims$/m, /^### Domain Design$/m, `${owner} › ### Behaviour claims`);
	const rule = section.replace(/\s+/g, ' ');
	assert.match(
		rule,
		/\bA fix round, a polish round included, that adds or rewords a clause of a governed rule text \(a role, skill, routine or main spec under `harness\/`, `\.agents\/skills\/`, `\.claude\/routines\/` or `openspec\/specs\/`\) also lists each such clause as a row\b/,
		'the Behaviour claims row does not list each governed clause a fix or polish round adds or rewords, or still names a leftover round',
	);
	assert.match(
		rule,
		/\bthe claim names the file › section and quotes the new wording, the command is `pnpm harness:test`, and the expected result is that it must exit non-zero once the clause goes back to its previous wording\./,
		'the governed-clause claim row no longer quotes the new wording with pnpm harness:test exiting non-zero on a revert',
	);
	const restatements = findRestatements(
		repoRoot,
		{ owners: [owner], signature: /exit non-zero once the clause goes back to its previous wording/ },
		ownershipFiles,
	);
	assert.deepEqual(restatements, [], `the governed-clause claim row is restated outside ${owner} at:\n${restatements.join('\n')}`);
});

const namedSectionsReading = /\bsections?\b[^.]*\brefers? to\b/;

function leaderDigestTemplateSection(heading) {
	const step = leaderNumberedStep(6);
	const start = step.indexOf(`\n   ## ${heading}\n`);
	assert.notEqual(start, -1, `the step 6 digest template has no ## ${heading} section`);
	const end = step.indexOf('\n   ## ', start + 1);
	return end === -1 ? step.slice(start) : step.slice(start, end);
}

test('should name the ## sections to read in the Architecture, Conventions and Domain models lines of the step 6 digest template when an implementer or test-writer batch gets its digest', () => {
	for (const heading of ['Architecture', 'Conventions', 'Domain models']) {
		assert.match(
			leaderDigestTemplateSection(heading),
			/read: § /,
			`the digest template's ## ${heading} lost its section pointer "read: § <Section>"`,
		);
	}
});

test('should name architecture.md in full only for the contract batch and the first implementer batch of an entry without one when the step 6 digest template is filled', () => {
	const architecture = leaderDigestTemplateSection('Architecture');
	assert.match(architecture, /read: § /, 'the digest template ## Architecture lost its section pointer');
	assert.match(architecture, /contract batch/, 'the digest template ## Architecture no longer names the contract batch for the full read');
	assert.match(
		architecture,
		/first implementer batch/,
		"the digest template ## Architecture no longer names an entry's first implementer batch for the full read",
	);
	assert.match(
		architecture,
		/\bread it in full only in the digest of an entry's contract batch, of the first implementer batch of an entry without one, and of every review lens and the curator\b/,
		'the digest template ## Architecture no longer restricts the full read to the contract batch, the first implementer batch of an entry without one, the review lenses and the curator',
	);
});

test('should read only the named sections plus the sections they refer to and architecture.md in full only for the contract batch or the first batch of an entry without one when step 6 states the Doc sections rule', () => {
	const rule = generatedIndentedLine(leaderNumberedStep(6), '**Doc sections rule**');
	assert.ok(rule, 'the leader lost its Doc sections rule');
	assert.match(
		rule,
		/\ban implementer or test-writer digest names, on each doc line, the `##` sections of that doc that bear on the files and layers its batch touches, as `read: § <Section>, § <Section>`/,
		'the Doc sections rule no longer names the sections of each doc line of an implementer or test-writer digest',
	);
	assert.match(
		rule,
		/\bthe agent reads those sections plus any section they refer to, and no other part of the doc\./,
		'the Doc sections rule no longer limits the agent to the named sections plus the sections they refer to',
	);
	assert.match(
		rule,
		/`architecture\.md` is named `read it in full` only in the digest of a queue entry's contract batch and of the first implementer batch of an entry that has no contract batch; the entry's later batches get named sections\./,
		'the Doc sections rule no longer restricts the full architecture.md read to the contract batch or the first batch of an entry without one',
	);
});

test('should cap the skills of an implementer or test-writer batch at 3 and split a batch needing more at the plan when step 6 lists its skills', () => {
	const step = leaderNumberedStep(6);
	const rule = generatedIndentedLine(step, leaderSkillsRuleStart);
	assert.ok(rule, 'the leader lost its Skills rule');
	assert.match(
		rule,
		/implementer or test-writer batch[^;]*at most 3/,
		'the Skills rule no longer caps an implementer or test-writer batch at 3 skills',
	);
	assert.match(rule, /split[^;]*step 5|step 5[^;]*split/, 'the Skills rule no longer splits a batch needing more than 3 skills at the plan (step 5)');
	assert.match(
		leaderDigestTemplateSection('Skills'),
		/at most 3/,
		'the digest template ## Skills no longer caps an implementer or test-writer batch at 3 lines',
	);
	assert.doesNotMatch(step, /2–5/, 'step 6 still states the 2–5 skill cap');
});

test('should keep every environment doc in full and an uncapped skill list in the digests of the review lenses and the curator when step 6 builds them', () => {
	const step = leaderNumberedStep(6);
	const rule = generatedIndentedLine(step, leaderSkillsRuleStart);
	assert.ok(rule, 'the leader lost its Skills rule');
	assert.match(rule, /each review lens gets[^;]*with no cap/, 'the Skills rule no longer keeps the review lens skills uncapped');
	assert.match(rule, /the curator gets[^;]*with no cap/, 'the Skills rule no longer keeps the curator skills uncapped');
	assert.match(
		step,
		/(?:review lens|lenses)[^.]*curator[^.]*\bin full\b|curator[^.]*(?:review lens|lenses)[^.]*\bin full\b/,
		'step 6 no longer states that the review lens and curator digests read every environment doc in full',
	);
});

test('should read only the sections the digest names plus any section they refer to when the implementer reads its docs', () => {
	const step = markdownSection(implementerRole(), 'Protocol')
		.split('\n')
		.find((line) => line.startsWith('1. '));
	assert.ok(step, 'the implementer Protocol lost its step 1');
	assert.match(step, namedSectionsReading, 'implementer Protocol step 1 no longer reads only the named sections plus the sections they refer to');
	assert.match(
		step,
		/\bread the sections each one names \(`read: § <Section>, …`\) plus any section they refer to, and no other part of that doc; a doc the digest names `in full` you read in full\./,
		'implementer Protocol step 1 no longer forbids reading any other part of a doc whose sections the digest names',
	);
});

test('should read only the sections the digest names plus any section they refer to when the test-writer reads its docs', () => {
	assert.match(
		markdownSection(testWriterRole(), 'Inputs'),
		namedSectionsReading,
		'test-writer Inputs no longer reads only the named sections plus the sections they refer to',
	);
	assert.match(
		markdownSection(testWriterRole(), 'Inputs'),
		/\bOf each doc the digest names with `read: § <Section>, …`, read only those sections plus any section they refer to; a doc it names `in full` you read in full\./,
		'test-writer Inputs no longer reads only the sections a doc line names',
	);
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

function leaderLetteredSubstep(stepNumber, label) {
	return sliceBetween(
		leaderNumberedStep(stepNumber),
		new RegExp(`^ +${label}\\. `, 'm'),
		/\n(?: +[a-z]\d?\. |\d+(?:\.\d+)?\. \*\*)/,
		`leader step ${stepNumber}${label}`,
	);
}

function sentenceWithAll(text, patterns) {
	return sentencesOf(text).find((sentence) => patterns.every((pattern) => pattern.test(sentence)));
}

test('should continue the contract implementer with the green batch prompt when a green batch of the same entry and environment follows its contract batch', () => {
	const sentence = sentenceWithAll(leaderLetteredSubstep(7, 'b'), [/\bcontinu\w*/, /\bcontract\b/, /\bimplementer\b/, /\bgreen batch/]);
	assert.ok(sentence, 'leader step 7b does not continue the contract implementer for the green batches');
	assert.match(sentence, /\bentry\b/, 'the step 7b continuation is not bound to the same entry');
	assert.match(sentence, /\benvironment\b/, 'the step 7b continuation is not bound to the same environment');
});

test('should continue the red test-writer with the close prompt when the close phase of the same entry and environment follows its red phase', () => {
	const sentence = sentenceWithAll(leaderLetteredSubstep(7, 'b3'), [/\bcontinu\w*/, /\bred\b/, /\btest-writer\b/]);
	assert.ok(sentence, 'leader step 7b3 does not continue the red test-writer for the close phase');
	assert.match(sentence, /\bentry\b/, 'the step 7b3 continuation is not bound to the same entry');
	assert.match(sentence, /\benvironment\b/, 'the step 7b3 continuation is not bound to the same environment');
});

test('should send the next template non-digest parts plus the changed digest sections when the leader continues an agent of the entry', () => {
	assert.ok(
		sentenceWithAll(leaderNumberedStep(7), [/\bcontinu\w*/, /\bnon-digest\b/, /\btemplate\b/, /\bdigest sections?\b/, /\bchang\w*/]),
		'leader step 7 does not send the next template non-digest parts plus the changed digest sections on a continuation',
	);
});

test('should continue the entry agents for the fix batches only when the block has one queue entry in that environment', () => {
	const sentence = sentenceWithAll(leaderLetteredSubstep(9, 'b'), [/\bcontinu\w*/, /\bonly when\b/, /\b(?:one|exactly one|a single) queue entry\b/]);
	assert.ok(sentence, 'leader step 9b does not limit fix-round reuse to a block with one queue entry in the environment');
	assert.match(sentence, /\benvironment\b/, 'the step 9b reuse condition does not name the environment');
	assert.match(sentence, /\bimplementer\b|\btest-writer\b|\bagents?\b/, 'the step 9b reuse condition does not name the agents it continues');
});

test('should launch a new agent with the same template when a new entry, another environment, a parallel batch, a resumed session or a failed continuation comes', () => {
	const sentence = sentenceWithAll(leaderRole(), [/\bnew agent\b/, /\bsame template\b/, /\bresumed session\b/]);
	assert.ok(sentence, 'the leader does not launch a new agent with the same template when the continued agent is not available');
	for (const [pattern, label] of [
		[/\bnew (?:queue )?entry\b/, 'a new entry'],
		[/\b(?:another|a different|other) environment\b/, 'another environment'],
		[/\bparallel batch/, 'a parallel batch'],
		[/\bfailed continuation\b/, 'a failed continuation'],
	]) {
		assert.match(sentence, pattern, `the new-agent rule does not name ${label}`);
	}
});

test('should never continue a lens, a finding verifier, the curator or the revert-planner when a later round or step launches them', () => {
	const sentence = sentenceWithAll(leaderRole(), [/\b(?:never|not)\b (?:be )?continu\w*/, /\blens/]);
	assert.ok(sentence, 'the leader does not state that review lenses are never continued');
	assert.match(sentence, /\bverifiers?\b/, 'the never-continued rule does not name the finding verifiers');
	assert.match(sentence, /\bcurator\b/, 'the never-continued rule does not name the curator');
	assert.match(sentence, /\brevert-planner\b/, 'the never-continued rule does not name the revert-planner');
});

test('should launch the phase agent anew when step 1 resumes an entry at its red or close phase', () => {
	for (const start of ['- `impl_{change}[_{issue-id}]_contract[_{env}].md` present and no red report', '- every green batch present and no']) {
		const line = leaderIndentedLine(start);
		assert.ok(line, `leader step 1 lost its resume line "${start}"`);
		assert.match(line, /→ (?:re)?launch\b/, `the resume line "${start}" no longer launches the phase agent`);
		assert.doesNotMatch(line, /\bcontinu\w*/, `the resume line "${start}" continues an agent the resumed session no longer holds`);
	}
});

for (const [role, text] of [
	['implementer', implementerRole],
	['test-writer', testWriterRole],
]) {
	test(`should switch to the mode file of the next phase when a continuation message reaches the ${role}`, () => {
		const sentence = sentenceWithAll(text(), [/\bcontinuation\b/, /\bnext\b/, /\bprompt\b/, /\bmode\b/]);
		assert.ok(sentence, `the ${role} role does not state that a continuation message carries the next phase prompt`);
		assert.match(sentence, /\bfile\b/, `the ${role} continuation statement does not switch to that mode file`);
	});
}

test('should launch the green batches with the Implementer Template when the entry has no contract batch to continue', () => {
	assert.ok(
		sentenceWithAll(leaderLetteredSubstep(7, 'b'), [/\bno contract batch\b/, /\blaunches its green batches with the Implementer Template\b/]),
		'leader step 7b does not launch the green batches of an entry without a contract batch with the Implementer Template',
	);
});

test('should send each environment the Close Template prompt in parallel in a single message when the leader continues the red test-writers', () => {
	const sentence = sentenceWithAll(leaderLetteredSubstep(7, 'b3'), [/\bcontinu\w*/, /\btest-writer\b/, /\bin parallel in a single message\b/]);
	assert.ok(sentence, 'leader step 7b3 does not continue the red test-writers of every environment in parallel in a single message');
	assert.match(sentence, /\bClose Template's prompt\b/, 'the step 7b3 continuation does not send the Close Template prompt');
	assert.match(sentence, /`Mode: close`/, 'the step 7b3 continuation does not name the close mode line');
});

test('should launch a new agent with the Fix Template for each fix batch when the block has several queue entries in that environment', () => {
	assert.ok(
		sentenceWithAll(leaderLetteredSubstep(9, 'b'), [
			/\botherwise each fix batch launches a new agent with the Fix Template\b/,
			/\bbecause a fix list can span entries\b/,
		]),
		'leader step 9b does not launch new fix agents when the block holds several queue entries in the environment',
	);
});

for (const [role, text] of [
	['implementer', implementerRole],
	['test-writer', testWriterRole],
]) {
	test(`should apply the changed digest sections over the digest it already holds when a continuation message reaches the ${role}`, () => {
		assert.ok(
			sentenceWithAll(text(), [/\bonly the digest sections that changed\b/, /\bapply them over the digest you already hold\b/]),
			`the ${role} role does not apply the changed digest sections of a continuation over the digest it holds`,
		);
	});
}

test('should validate the merged digest in step 0 when a continuation message reaches the implementer', () => {
	assert.ok(
		sentenceWithAll(implementerRole(), [/\bapply them over the digest you already hold, which is what step 0 validates\b/]),
		'the implementer role does not validate the merged digest of a continuation in step 0',
	);
});

test('should write the tests from the Intent and the specs whether launched new or continued when the test-writer opening describes its role', () => {
	const opening = testWriterRole().split('\n\n')[1];
	assert.doesNotMatch(opening, /\barrive fresh\b/, 'the test-writer opening still claims the agent always arrives fresh');
	const sentence = sentenceWithAll(opening, [/\bwhether launched new or continued\b/, /\bnever from the implementer's reasoning\b/]);
	assert.ok(sentence, 'the test-writer opening does not keep its tests independent of the implementer reasoning for a continued agent');
	assert.match(
		sentence,
		/\byou write the tests from the Intent and the specs\b/,
		'the test-writer opening does not name the Intent and the specs as the source of its tests',
	);
});
