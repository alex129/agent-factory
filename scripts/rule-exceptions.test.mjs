import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, matchesGlob } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import {
	environmentsWithHarness,
	HARNESS_ENVIRONMENT,
	PROCESS_SKILLS,
	PROJECT_BLOCK_RENDERERS,
	renderEnvironmentConfigBlock,
	renderHarnessCommand,
} from './build.mjs';
import { loadProjectBinding, PROJECT_BINDING_FILE, renderProjectBlocks, renderProjectTokens } from './project-binding.mjs';
import { aggregate } from './run-metrics.mjs';
import { parseMetricsFile } from './run-metrics-block.mjs';

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const visualSnapshotsExclusion = 'apps/backend/tests/integration/worksheet-report/visual/__snapshots__/**';

const SAMPLE_CORE_ENTRIES = [
	'roles',
	'modes',
	'skills',
	'skill-evals',
	'docs',
	'scripts',
	'hooks',
	'harness',
	'package.json',
	'roles.yaml',
	'instructions.md',
	'term-check.yaml',
];

const SAMPLE_PRE_COMMIT_FORMAT = 'pnpm exec biome check --write --staged --files-ignore-unknown=true --no-errors-on-unmatched';

const SAMPLE_PRE_COMMIT = [
	'pnpm harness:build',
	'git add .claude/agents .claude/agent-modes .claude/skills .claude/rules .claude/settings.json CLAUDE.md .codex AGENTS.md openspec/config.yaml .gitattributes .gitignore .agent-factory',
	'',
	SAMPLE_PRE_COMMIT_FORMAT,
	'git update-index --again',
	'',
].join('\n');

const SAMPLE_EPIC_ROUTINE = [
	'# Epic task implementer',
	'',
	'Run the next pending subtask of the epic with the leader protocol, unattended.',
	'',
	'1. Commits: Orchestration Protocol step 11 runs as `deliver-pr` › Commits states, without waiting for an order.',
	'2. Preflight: `deliver-pr` › Base sync, Push and Preflight, in that order.',
	'3. Pull request: `deliver-pr` › Pull request, its Plan section being the step 5 plan.',
	'4. CI loop: `deliver-pr` › CI loop, with the local tier only as every fix verification.',
	'5. Cleanup: `deliver-pr` › Progress cleanup, then `deliver-pr` › Watch.',
	'',
	'## Questions',
	'',
	'   d. **A genuine doubt**: the sources are silent and the choice is costly to reverse. Record it as a structured entry for the pull request and go on.',
	'',
].join('\n');

const SAMPLE_NIGHTLY_ROUTINE = [
	'# Nightly repair',
	'',
	'Read the failures of the nightly run, fix them on a repair branch and open a pull request.',
	'',
	'Dispatch the Preflight of the repair branch with `gh api -X POST repos/<owner>/<repo>/actions/workflows/preflight.yml/dispatches -f ref=<branch>`.',
	'',
].join('\n');

const SAMPLE_E2E_DOMAINS = {
	'apps/web/e2e/domain': ['work-orders', 'technicians'],
	'apps/mobile/e2e/domain': ['work-orders'],
};

const SAMPLE_DOMAIN_SKILLS = {
	'.agents/skills/web-e2e-tests/SKILL.md': 'apps/web/e2e/domain',
	'.agents/skills/mobile-testing/SKILL.md': 'apps/mobile/e2e/domain',
};

function writeSampleFile(root, relativePath, content) {
	const file = join(root, relativePath);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, content);
}

function sampleBindingText() {
	const binding = parseYaml(readFileSync(join(PACKAGE_ROOT, PROJECT_BINDING_FILE), 'utf8'));
	binding.review_seal.excluded_paths = [visualSnapshotsExclusion];
	binding.ci.pre_commit = '.husky/pre-commit';
	binding.ci.pre_commit_format = SAMPLE_PRE_COMMIT_FORMAT;
	return stringifyYaml(binding, { lineWidth: 0 });
}

function domainSkillText(name, domains) {
	const folders = SAMPLE_E2E_DOMAINS[domains].map((folder) => `- \`${domains}/${folder}/\``).join('\n');
	return `---\nname: ${name}\ndescription: Use when writing an e2e test.\n---\n\n# ${name}\n\nDomain folders:\n\n${folders}\n`;
}

function createSampleProject() {
	const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-sample-'));
	for (const entry of SAMPLE_CORE_ENTRIES) cpSync(join(PACKAGE_ROOT, entry), join(root, entry), { recursive: true });
	writeSampleFile(root, PROJECT_BINDING_FILE, sampleBindingText());
	writeSampleFile(root, '.husky/pre-commit', SAMPLE_PRE_COMMIT);
	writeSampleFile(root, '.claude/routines/epic-task-implementer.md', SAMPLE_EPIC_ROUTINE);
	writeSampleFile(root, '.claude/routines/nightly-repair.md', SAMPLE_NIGHTLY_ROUTINE);
	writeSampleFile(root, '.claude/settings.json', '{}\n');
	for (const [domains, folders] of Object.entries(SAMPLE_E2E_DOMAINS)) {
		for (const folder of folders) writeSampleFile(root, `${domains}/${folder}/flow.integration.test.ts`, '');
	}
	for (const [skill, domains] of Object.entries(SAMPLE_DOMAIN_SKILLS)) writeSampleFile(root, skill, domainSkillText(dirname(skill).split('/').at(-1), domains));
	return root;
}

const sampleRoot = process.env.RULE_EXCEPTIONS_ROOT === undefined ? createSampleProject() : null;

after(() => {
	if (sampleRoot !== null) rmSync(sampleRoot, { recursive: true, force: true });
});

const repoRoot = process.env.RULE_EXCEPTIONS_ROOT ?? sampleRoot;

function lineNumberAt(source, offset) {
	return source.slice(0, offset).split('\n').length;
}

const projectPassSource =
	/(?:^|\/)((?:roles\/[^/]+|modes\/[^/]+\/[^/]+|instructions|harness\/rules\/[^/]+)\.md|skills\/([^/]+)\/SKILL\.md)$/;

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
	const root = absolutePath.slice(0, absolutePath.length - match[1].length);
	if (root.endsWith('.agents/')) return null;
	return { root, file: match[1] };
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
	{ dir: 'roles', match: (name) => name.endsWith('.md') },
	{ dir: 'modes', match: (name) => name.endsWith('.md'), recursive: true },
	{ dir: '.claude/routines', match: (name) => name.endsWith('.md'), optional: true },
	{ dir: 'skills', match: (name) => name === 'SKILL.md', recursive: true },
];

const governedRules = [
	{
		name: 'a pre-existing failing test is reported, not patched',
		statement: /not patched|instead of reporting it/i,
		scope: 'block',
		exception: /nightly-repair|the digest declares that failure in scope/,
		exceptionLabel: 'nightly-repair or the digest declares that failure in scope',
		pinnedFiles: ['roles/test-writer.md', 'roles/reviewer-tests.md'],
	},
	{
		name: 'a failing verification status forces CHANGES_REQUESTED',
		statement: /FAIL[^\n]*automatic\w*[^\n]*CHANGES_REQUESTED|[Ff]ailing tests[^\n]*automatic[^\n]*CHANGES_REQUESTED/,
		scope: 'file',
		exception: /PR-CI carve-out/,
		exceptionLabel: 'PR-CI carve-out',
		pinnedFiles: ['roles/review-core.md'],
	},
	{
		name: 'a missing TEST RESULTS block is a CRITICAL process failure',
		statement: /no `--- TEST RESULTS ---` block is provided[^\n]*CRITICAL[^\n]*process failure/i,
		scope: 'file',
		exception:
			/^(?=[\s\S]*Backward Compatibility rule on a missing `--- TEST RESULTS ---` block)(?=[\s\S]*never report their absence as a process failure)/,
		exceptionLabel: 'PROPOSAL-mode exemption',
		pinnedFiles: ['roles/review-core.md'],
	},
];

const listItemStart = /^\s*(?:[-*]|\d+\.)\s/;

const ownershipGlobs = [...sourceGlobs, { dir: 'docs', match: (name) => name.endsWith('.md') }];

const skillOwner = 'skills/openspec-audit-proposal/SKILL.md';

const deliverPrSkillPath = 'skills/deliver-pr/SKILL.md';

const leaderRolePath = 'roles/leader.md';

function leaderRole() {
	return readSourceText(join(repoRoot, leaderRolePath), 'utf8');
}

function leaderRoleSource() {
	return readFileSync(join(repoRoot, leaderRolePath), 'utf8');
}

const testWriterRedModePath = 'modes/test-writer/red.md';

const testWriterFixModePath = 'modes/test-writer/fix.md';

const reviewCoreDeltaModePath = 'modes/review-core/delta.md';

const reviewCoreRolePath = 'roles/review-core.md';

function reviewCoreRole() {
	return readSourceText(join(repoRoot, reviewCoreRolePath), 'utf8');
}

const harnessReadmePath = 'docs/README.md';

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

const taskSkillPath = 'skills/task/SKILL.md';

function taskSkill() {
	return readSourceText(join(repoRoot, taskSkillPath), 'utf8');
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
		owners: [leaderRolePath],
	},
	{
		name: 'Conformance rule: a task ticked as done but not implemented is CRITICAL',
		signature: /ticked\s+(as\s+)?done\s+(in\s+tasks\.md\s+)?but\s+not\s+(actually\s+)?implemented/,
		owners: ['roles/reviewer-correctness.md'],
	},
	{
		name: 'Leader Claims rule: a claim is verified against the code and is never a mitigation',
		signature: /never lowers a finding'?s severity|decided or doubted something is not a mitigation/,
		owners: [reviewCoreRolePath],
	},
	{ name: 'R12 Overlapping changes', signature: /openspec\/changes\/\*\/specs\//, owners: [skillOwner] },
	{
		name: 'R14 New symbol definition',
		signature: /new public method (added )?to an existing class/,
		owners: ['roles/search-before-create.md'],
	},
	{
		name: 'D12 Open-Item resume',
		signature: /\*\*ANSWERED\*\* when a human \(unsigned\) reply/,
		owners: ['skills/proposer-routine-procedure/SKILL.md'],
	},
	{
		name: 'D12 Step-9 hard signal',
		signature:
			/sized by effort, never by file count|A [Ff]ollow-up is exactly one of|persisted data \(schema[,/] ?migration\) or a public API contract|persisted-data or public-API change/,
		owners: [leaderRolePath],
	},
	{
		name: 'Stale-main-spec exception of the step-9 hard signal',
		signature: /a missing or wrong spec update: the main spec is stale|any finding on a standalone entry other than a stale main spec/,
		owners: [leaderRolePath],
	},
	{
		name: 'Blast radius before the panel',
		signature: /Blast radius before the panel|Blast radius \(step 7\.8\)|let them re-derive the blast radius/,
		owners: [leaderRolePath, 'skills/code-review-pr/SKILL.md'],
	},
	{
		name: 'Post-approval round cap',
		signature: /A post-approval round is \*\*not\*\* a re-review round|never takes `--previous` from the block/,
		owners: [leaderRolePath],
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
		owners: [leaderRolePath],
	},
	{
		name: 'Resume state of a multi-step leader flow lives in a progress file, never only in the chat note',
		signature: /never only in[^.\n]*chat note/,
		owners: [harnessReadmePath],
	},
	{
		name: 'A red test fails on a value once the stub is replaced',
		signature: /once the stub is replaced/,
		owners: [testWriterRedModePath],
	},
	{
		name: 'A fix pins both its producer and its consumer',
		signature: /both the producer[^.\n]*and the consumer/,
		owners: [testWriterFixModePath],
	},
	{
		name: 'Valid destination of a learning the queuing pull request modified',
		signature: /the queuing pull request itself modified|is still a valid destination/,
		owners: ['skills/curate-learnings/SKILL.md'],
	},
	{
		name: 'Harness prose is covered only by the structural checks',
		signature: /\bonly checks? over (?:the )?harness prose\b|\bharness prose\b[^.\n]{0,40}\bonly\b[^.\n]{0,40}\bstructural checks?\b/i,
		owners: ['roles/test-writer.md'],
	},
	{
		name: 'Harness prose and harness code entry members',
		signature: /\broles,? modes,? skills,? routines,? (?:and )?instructions\b|`harness\/hooks\/\*\*`,? (?:and |or )?`scripts\/harness\/\*\.mjs`/,
		owners: [leaderRolePath],
	},
	{
		name: 'Stated elsewhere: every stated copy of a changed behaviour, sibling scenarios included, is brought in line in the same round',
		signature: /\bsibling scenario\b[^.\n]{0,80}\bnever defers?\b/,
		owners: ['roles/implementer.md'],
	},
	{
		name: 'Stated elsewhere: the leader routes every handed-on hit in the same round through the rule that owns it',
		signature: /\*\*Stated elsewhere:\*\*[^\n]*\bsame round\b[^\n]*\bnever in a later round\b/,
		owners: [leaderRolePath],
	},
	{
		name: 'Stated elsewhere: a main-spec hit the change spec delta already modifies is neither acted on nor handed on',
		signature: /\bspec delta already modifies\b[^.\n]{0,80}\bnot hand it on\b/,
		owners: ['roles/implementer.md'],
	},
	{
		name: 'Stated elsewhere: a doc hit in a harness source outside a harness block is handed on, never updated',
		signature: /\bdoc is a harness source\b[^.\n]{0,120}\bnot a harness block\b/,
		owners: ['roles/implementer.md'],
	},
	{
		name: 'Stated elsewhere: a stale main spec handed on in a fix round gets the spec-update fix batch, never a relaunched step-7.4 batch',
		signature: /\bspec-update fix batch\b[^\n]{0,160}\bnever by relaunching the step-7\.4 batch\b/,
		owners: [leaderRolePath],
	},
	{
		name: 'Stated elsewhere resume: a batch a Routed line names is a fix agent of the round whose report the round needs',
		signature: /\bnamed by a `Routed:` line\b[^\n]{0,80}\bfix agent of the round\b[^\n]{0,40}\bwhose report the round's fix needs\b/,
		owners: [leaderRolePath],
	},
	{
		name: 'Stated elsewhere resume: an unrouted handed-on hit resumes ahead of every step-7.5 or step-9 line',
		signature: /`Routed:`[^\n]*\btakes precedence over every line\b[^\n]*\bstep 7\.5 or step 9\b/,
		owners: [leaderRolePath],
	},
	{
		name: 'Stated elsewhere resume: only the Handed on hits and Routed lines are checked, and their Doubts and Decisions are never routed again',
		signature: /\bchecks only the `Handed on:` hits\b[^\n]*\bnever routed again\b/,
		owners: [leaderRolePath],
	},
];

const clauseWordingPin = {
	name: 'an instruction to pin the wording of a rule clause in a test',
	signature:
		/\b(?:fails?|failing|exits? non-zero|goes red|turns red)\b[^.\n]{0,80}\bclause\b[^.\n]{0,80}\b(?:revert\w*|goes back|returns?|(?:previous|prior|old|former|earlier) wording)\b|\bclauses?\b[^.\n]{0,80}\b(?:previous|prior|old|former|earlier) wording\b/i,
	owners: [],
};

const removedAuditCommit = /docs\(openspec\): audit/;

function findRestatements(root, rule, files) {
	return files.filter((file) => !rule.owners.includes(file) && rule.signature.test(readFileSync(join(root, file), 'utf8')));
}

function restatedLines(text, signature) {
	const everywhere = new RegExp(signature.source, `${signature.flags.replace('g', '')}g`);
	return [...new Set([...text.matchAll(everywhere)].map((match) => lineNumberAt(text, match.index)))];
}

function describeRestatements(root, rule, files) {
	return findRestatements(root, rule, files).flatMap((file) =>
		restatedLines(readFileSync(join(root, file), 'utf8'), rule.signature).map((line) => `${file}:${line}`),
	);
}

function assertStatedByOwnersOnly(root, rule, files) {
	for (const owner of rule.owners) {
		assert.ok(files.includes(owner), `owner ${owner} is not a scanned source file`);
		assert.ok(rule.signature.test(readSourceText(join(root, owner), 'utf8')), `owner ${owner} no longer states ${rule.name}`);
	}
	const restated = describeRestatements(root, rule, files);
	const owners = rule.owners.length > 0 ? rule.owners.join(', ') : 'no file';
	assert.deepEqual(restated, [], `${rule.name} is owned by ${owners} and restated outside it at:\n${restated.join('\n')}`);
}

function collectSourceFiles(root, globs = sourceGlobs) {
	const files = [];
	for (const { dir, match, recursive, optional } of globs) {
		if (optional === true && !existsSync(join(root, dir))) continue;
		const found = [];
		const walk = (current) => {
			for (const entry of readdirSync(join(root, current), { withFileTypes: true })) {
				const path = join(current, entry.name);
				if (entry.isDirectory() && recursive) walk(path);
				else if (entry.isFile() && match(entry.name)) found.push(path);
			}
		};
		walk(dir);
		assert.ok(found.length > 0 || optional === true, `source glob "${dir}" yields no files`);
		files.push(...found);
	}
	return files.sort();
}

function roleAndProcessSkillSources() {
	return collectSourceFiles(repoRoot, [
		{ dir: 'roles', match: (name) => name.endsWith('.md') },
		{ dir: 'skills', match: (name) => name === 'SKILL.md', recursive: true },
	]).filter((path) => path.startsWith('roles/') || PROCESS_SKILLS.some((skill) => path === join('skills', skill, 'SKILL.md')));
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

function sliceBetween(content, startPattern, endPattern, label) {
	const start = content.search(startPattern);
	assert.notEqual(start, -1, `${label} is missing`);
	const rest = content.slice(start + 1);
	const end = rest.search(endPattern);
	return end === -1 ? content.slice(start) : content.slice(start, start + 1 + end);
}

function markdownSection(text, heading) {
	const start = text.indexOf(`\n## ${heading}\n`);
	assert.notEqual(start, -1, `the text has no ## ${heading} section`);
	const end = text.indexOf('\n## ', start + 1);
	return end === -1 ? text.slice(start) : text.slice(start, end);
}

function sentencesOf(text) {
	return text
		.replace(/\s+/g, ' ')
		.split(/(?<=\.)\s+/)
		.map((sentence) => sentence.trim());
}

function leaderNumberedStep(number) {
	return numberedStepOf(leaderRole(), number);
}

function numberedStepOf(leader, number) {
	const start = leader.search(new RegExp(`^${number}\\. \\*\\*`, 'm'));
	assert.notEqual(start, -1, `the leader protocol has no step ${number}`);
	const rest = leader.slice(start + 1);
	const next = rest.search(/\n(?:\d+(?:\.\d+)?\. \*\*|## )/);
	return next === -1 ? leader.slice(start) : leader.slice(start, start + 1 + next);
}

function copyOwnershipSources(root) {
	for (const { dir } of ownershipGlobs) {
		if (existsSync(join(repoRoot, dir))) cpSync(join(repoRoot, dir), join(root, dir), { recursive: true });
		else mkdirSync(join(root, dir), { recursive: true });
	}
	for (const routine of [epicRoutinePath, nightlyRoutinePath]) {
		if (!existsSync(join(root, routine))) writeFileSync(join(root, routine), 'plain\n');
	}
}

function plantOwnedRuleTree(root, owner, ownerText, routines) {
	for (const { dir } of ownershipGlobs) mkdirSync(join(root, dir), { recursive: true });
	mkdirSync(join(root, 'skills/plain'), { recursive: true });
	writeFileSync(join(root, 'skills/plain/SKILL.md'), 'plain\n');
	writeFileSync(join(root, 'roles/plain.md'), 'plain\n');
	writeFileSync(join(root, 'modes/plain.md'), 'plain\n');
	writeFileSync(join(root, 'docs/README.md'), 'plain\n');
	for (const routine of routines) writeFileSync(join(root, routine), 'plain\n');
	mkdirSync(join(root, dirname(owner)), { recursive: true });
	writeFileSync(join(root, owner), ownerText);
	return collectSourceFiles(root, ownershipGlobs);
}

function deliverPrSkill() {
	assert.ok(existsSync(join(repoRoot, deliverPrSkillPath)), `${deliverPrSkillPath} does not exist`);
	return readSourceText(join(repoRoot, deliverPrSkillPath), 'utf8');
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

function deliverPrMetricsBullet() {
	const bullet = markdownSection(deliverPrSkill(), 'Pull request')
		.split('\n')
		.find((line) => /^- "Métricas"/.test(line));
	assert.ok(bullet, 'deliver-pr › Pull request has no "Métricas" bullet');
	return bullet;
}

const sourceFiles = collectSourceFiles(repoRoot);

const ownershipFiles = collectSourceFiles(repoRoot, ownershipGlobs);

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
		writeFileSync(join(root, 'roles/ok.md'), 'Failing tests are reported, not patched, except under nightly-repair.\n');
		writeFileSync(join(root, 'roles/bad.md'), 'intro\n\n- Pre-existing failures are reported, not patched.\n');
		writeFileSync(join(root, '.claude/routines/bad.md'), 'Failing tests = automatic `CHANGES_REQUESTED`.\n');
		writeFileSync(join(root, '.claude/routines/ok.md'), 'Failing tests = automatic `CHANGES_REQUESTED`. PR-CI carve-out applies.\n');
		writeFileSync(join(root, 'skills/nested/SKILL.md'), 'plain\n');
		writeFileSync(join(root, 'modes/nested/plain.md'), 'plain\n');

		const files = collectSourceFiles(root);
		const [patchRule, verdictRule] = governedRules;

		assert.deepEqual(findOffenders(root, patchRule, files), ['roles/bad.md:3']);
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
		const [, , missingResultsRule] = governedRules;
		const withoutAbsenceClause = core.replaceAll('never report their absence as a process failure', 'report their absence');
		const withoutBackwardCompatClause = core.replaceAll('the Backward Compatibility rule on a missing `--- TEST RESULTS ---` block: ', '');

		assert.notEqual(withoutAbsenceClause, core);
		assert.notEqual(withoutBackwardCompatClause, core);

		writeFileSync(join(root, reviewCoreRolePath), core);
		assert.deepEqual(findOffenders(root, missingResultsRule, [reviewCoreRolePath]), []);

		writeFileSync(join(root, reviewCoreRolePath), withoutAbsenceClause);
		assert.equal(findOffenders(root, missingResultsRule, [reviewCoreRolePath]).length, 1);

		writeFileSync(join(root, reviewCoreRolePath), withoutBackwardCompatClause);
		assert.equal(findOffenders(root, missingResultsRule, [reviewCoreRolePath]).length, 1);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

for (const rule of ownedRules) {
	test(`${rule.name} is stated in its owner file(s) only`, () => {
		assertStatedByOwnersOnly(repoRoot, rule, ownershipFiles);
	});
}

test('should fail naming the owner file and the copy file:line when an owned rule is copied into a second file with different wording', () => {
	const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
	try {
		const rule = ownedRules.find((candidate) => candidate.name === 'Autonomous re-plan bounds');
		const [owner] = rule.owners;
		const files = plantOwnedRuleTree(root, owner, '- The leader makes at most one amendment to the design of a change.\n', [epicRoutinePath]);
		assert.doesNotThrow(() => assertStatedByOwnersOnly(root, rule, files));

		appendFileSync(join(root, epicRoutinePath), '\nRe-planning stays bounded: one amendment per run, never a second one.\n');
		assert.throws(
			() => assertStatedByOwnersOnly(root, rule, files),
			(error) => {
				assert.ok(error.message.includes(owner), `the failure does not name the owner ${owner}: ${error.message}`);
				assert.ok(error.message.includes(`${epicRoutinePath}:3`), `the failure does not name the copy ${epicRoutinePath}:3: ${error.message}`);
				return true;
			},
		);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('a rule signature pasted into a non-owner file is reported', () => {
	const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
	try {
		copyOwnershipSources(root);
		const files = collectSourceFiles(root, ownershipGlobs);
		for (const rule of ownedRules) assert.deepEqual(findRestatements(root, rule, files), [], `${rule.name} already restated in the copied tree`);

		const pastes = [
			['roles/implementer.md', 'The proposal audit belongs to the spec flow only.\n', 'R3 Light audit belongs to the spec flow'],
			['docs/README.md', '\n## Audit record\n', 'R7 review.md and Audit record'],
			['.claude/routines/epic-task-implementer.md', 'Verdicts of APPROVED means no unresolved CRITICAL.\n', 'A prior-finding states and verdict'],
			[
				'roles/reviewer.md',
				"The leader writes `review.md`, only in the spec flow (`openspec-propose`, the proposer routines' `unattended` audit).\n",
				'B leader writes review.md only in the spec flow',
			],
			['.claude/routines/epic-task-implementer.md', 'Ask the user before the fix batch; the answer joins the fix list.\n', 'R5 Two audit contexts'],
			['roles/test-writer.md', 'The leader never adds, removes, renumbers or retags the breakdown.\n', 'R9 Frozen breakdown'],
			['roles/leader.md', 'grep -n x openspec/changes/*/specs/y/spec.md\n', 'R12 Overlapping changes'],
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
		copyOwnershipSources(root);
		const files = collectSourceFiles(root, ownershipGlobs);
		const rule = ownedRules.find((candidate) => candidate.name === 'R14 New symbol definition');
		const lens = 'roles/reviewer-conventions.md';
		const skill = 'skills/code-review-pr/SKILL.md';
		assert.ok(files.includes(lens) && files.includes(skill), 'the conventions lens or the PR review skill is not a scanned source');
		assert.deepEqual(findRestatements(root, rule, files), []);

		appendFileSync(join(root, lens), 'A new symbol is any new public method added to an existing class.\n');
		assert.deepEqual(findRestatements(root, rule, files), [lens]);

		appendFileSync(join(root, skill), 'Count a new public method to an existing class as a new symbol.\n');
		assert.deepEqual(findRestatements(root, rule, files), [lens, skill]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('a Delivery procedure restatement pasted into the epic routine or the leader protocol is reported', () => {
	const rule = ownedRules.find((candidate) => candidate.name === 'Delivery procedure');
	assert.deepEqual(rule.owners, [deliverPrSkillPath]);
	for (const target of [epicRoutinePath, leaderRolePath]) {
		const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
		try {
			const files = plantOwnedRuleTree(root, deliverPrSkillPath, '- The loop runs at most 3 fix-and-push rounds.\n', [
				epicRoutinePath,
				leaderRolePath,
			]);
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
	assert.doesNotMatch(nightlyRoutine(), rule.signature);
	assert.equal(rule.signature.test('actions/workflows/preflight.yml/dispatches'), false);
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
			const files = plantOwnedRuleTree(root, owner, '- a fix is sized by effort, never by file count;\n', [epicRoutinePath]);
			assert.ok(files.includes(owner), `${owner} is not a scanned source`);
			assert.deepEqual(findRestatements(root, rule, files), []);

			appendFileSync(join(root, epicRoutinePath), form);
			assert.deepEqual(findRestatements(root, rule, files), [epicRoutinePath], `form "${form.trim()}" is not reported`);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	}
});

test('the step-9 hard signal signature matches the leader alone and not the genuine-doubt line of the epic routine', () => {
	const rule = ownedRules.find((candidate) => candidate.name === 'D12 Step-9 hard signal');
	assert.match(leaderRole(), rule.signature);
	const doubt = epicRoutine()
		.split('\n')
		.find((line) => line.includes('**A genuine doubt**'));
	assert.ok(doubt, 'the epic routine lost its genuine-doubt point');
	assert.doesNotMatch(doubt, rule.signature);
	assert.deepEqual(findRestatements(repoRoot, rule, ownershipFiles), []);
});

test('the re-plan bound pasted into a routine or a skill is reported as a restatement outside the leader', () => {
	const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
	try {
		copyOwnershipSources(root);
		const files = collectSourceFiles(root, ownershipGlobs);
		const rule = ownedRules.find((candidate) => candidate.name === 'Autonomous re-plan bounds');
		assert.ok(rule, 'the owned rules lost Autonomous re-plan bounds');
		assert.deepEqual(findRestatements(root, rule, files), [], 'the re-plan bound is already restated in the copied tree');
		appendFileSync(join(root, epicRoutinePath), 'The leader makes one amendment per run.\n');
		assert.deepEqual(findRestatements(root, rule, files), [epicRoutinePath]);
		appendFileSync(join(root, deliverPrSkillPath), 'A run makes at most one amendment.\n');
		assert.deepEqual(findRestatements(root, rule, files), [epicRoutinePath, deliverPrSkillPath]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the post-approval round cap pasted into a routine is reported', () => {
	const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
	try {
		const postApprovalCapRule = ownedRules.find((rule) => rule.name === 'Post-approval round cap');
		assert.ok(postApprovalCapRule, 'the owned-rule table lost the post-approval round cap');
		const [owner] = postApprovalCapRule.owners;
		const files = plantOwnedRuleTree(root, owner, 'A post-approval round is **not** a re-review round of the block.\n', [nightlyRoutinePath]);
		assert.deepEqual(findRestatements(root, postApprovalCapRule, files), []);

		appendFileSync(join(root, nightlyRoutinePath), 'The CI fix round never takes `--previous` from the block.\n');
		assert.deepEqual(findRestatements(root, postApprovalCapRule, files), [nightlyRoutinePath]);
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
		const files = plantOwnedRuleTree(
			root,
			owner,
			'Assert that exact output or exit code — never a looser match. A claim no test can assert goes under `Issues` as `Claim not testable: <claim> — <reason>`.\n',
			[leaderRolePath, nightlyRoutinePath],
		);
		assert.deepEqual(findRestatements(root, claimsRule, files), []);

		appendFileSync(join(root, leaderRolePath), 'The test-writer asserts the exact output of each claim, never a looser match.\n');
		assert.deepEqual(findRestatements(root, claimsRule, files), [leaderRolePath]);

		appendFileSync(join(root, nightlyRoutinePath), 'Report an unassertable claim as `Claim not testable: <claim>`.\n');
		assert.deepEqual(findRestatements(root, claimsRule, files), [nightlyRoutinePath, leaderRolePath]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('should leave the leader pointer to the harness-prose structural-checks rule unreported and report a reworded copy of the rule when both are pasted into the leader protocol', () => {
	const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
	try {
		const rule = ownedRules.find((candidate) => candidate.name === 'Harness prose is covered only by the structural checks');
		const [owner] = rule.owners;
		const files = plantOwnedRuleTree(root, owner, 'The only checks over harness prose are the structural checks.\n', [
			leaderRolePath,
			epicRoutinePath,
		]);
		appendFileSync(join(root, leaderRolePath), 'What a harness test may assert: test-writer › What to test.\n');
		assert.deepEqual(findRestatements(root, rule, files), [], 'the leader pointer to the rule is reported as a restatement');

		appendFileSync(join(root, leaderRolePath), 'Harness prose is checked only by the structural checks of rule-exceptions.\n');
		assert.deepEqual(findRestatements(root, rule, files), [leaderRolePath], 'the reworded copy in the leader protocol is not reported');
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('should report a copy of the harness prose and code entry members pasted outside leader step 5 and leave a pointer to step 5 unreported', () => {
	const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
	try {
		const rule = ownedRules.find((candidate) => candidate.name === 'Harness prose and harness code entry members');
		const [owner] = rule.owners;
		const files = plantOwnedRuleTree(
			root,
			owner,
			'| harness prose (prose only: roles, modes, skills, routines, instructions, docs) |\n| harness code (`harness/hooks/**`, `scripts/harness/*.mjs`) |\n',
			[epicRoutinePath],
		);
		appendFileSync(join(root, epicRoutinePath), 'Harness prose and harness code entries are defined in leader step 5.\n');
		assert.deepEqual(findRestatements(root, rule, files), [], 'a pointer to leader step 5 is reported as a restatement');

		appendFileSync(join(root, epicRoutinePath), 'A harness code entry touches `harness/hooks/**` or `scripts/harness/*.mjs`.\n');
		assert.deepEqual(findRestatements(root, rule, files), [epicRoutinePath], 'a copy of the harness code members is not reported');
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the owned-rule scan covers both seal routines and the harness README', () => {
	for (const file of [epicRoutinePath, nightlyRoutinePath, harnessReadmePath]) {
		assert.ok(ownershipFiles.includes(file), `${file} is not scanned for owned-rule restatements`);
	}
});

test('should fail naming each harness source that instructs an agent to pin the wording of a rule clause when such an instruction remains', () => {
	const restated = describeRestatements(repoRoot, clauseWordingPin, ownershipFiles);
	assert.deepEqual(restated, [], `a harness source still instructs an agent to pin the wording of a rule clause at:\n${restated.join('\n')}`);
});

test('should match an instruction to pin a clause wording and its paraphrase but not the exact-output claim rule when the clause-pin signature is calibrated', () => {
	for (const instruction of [
		'write a row in `scripts/rule-exceptions.test.mjs` that fails when the clause is reverted to its previous wording',
		'the expected result is that it must exit non-zero once the clause goes back to its previous wording',
		'add a harness test that turns red if the clause returns to the old text',
		'pin each reworded clause against its prior wording in a harness test',
	]) {
		assert.match(instruction, clauseWordingPin.signature, `the clause-pin signature misses "${instruction}"`);
	}
	for (const neutral of [
		'asserts that exact output or exit code — never a looser match',
		'confirm it goes red when that clause is removed from a scratch copy',
		'A fix round that rewords a role needs no red test.',
	]) {
		assert.doesNotMatch(neutral, clauseWordingPin.signature, `the clause-pin signature matches "${neutral}"`);
	}
});

test('no source file states the removed docs(openspec): audit commit', () => {
	const offenders = ownershipFiles.filter((file) => removedAuditCommit.test(readSourceText(join(repoRoot, file), 'utf8')));
	assert.deepEqual(offenders, [], `the audit commit is gone but is still named at:\n${offenders.join('\n')}`);
});

test('should name no leftover round in any harness role, mode, skill, routine or harness doc when a cap or the polish round leaves fixable findings', () => {
	const offenders = findRestatements(repoRoot, { owners: [], signature: /\bleftover round\b/i }, ownershipFiles);
	assert.deepEqual(offenders, [], `a leftover round is still named at:\n${offenders.join('\n')}`);
});

test('no harness source keys the PR-review recognition on the CHANGE SPEC block', () => {
	const keyedOnChangeSpec =
		/recognis\w+ by its `--- CHANGE SPEC ---`|presence, together with `--- PR DESCRIPTION ---`, is how the review core recognises/;
	const found = ownershipFiles.filter((file) => keyedOnChangeSpec.test(readSourceText(join(repoRoot, file), 'utf8')));
	assert.deepEqual(found, [], `PR review recognised by the CHANGE SPEC block at:\n${found.join('\n')}`);
});

test('should name no removed {change}_guardrails round in any harness source when the curator guardrails are queued', () => {
	const namers = ownershipFiles.filter((path) => /\{change\}_guardrails|_guardrails\.md/.test(readFileSync(join(repoRoot, path), 'utf8')));
	assert.deepEqual(namers, [], 'a harness source still names the removed `{change}_guardrails` round');
});

const implementerRolePath = 'roles/implementer.md';

const removedPhrases = [
	{ file: taskSkillPath, phrase: /review freshness check|Freshness Check/i },
	{ file: taskSkillPath, phrase: /review\.md|Proposal review state/i },
	{ file: epicRoutinePath, phrase: /actions\/workflows\/preflight\.yml\/dispatches|at most 3 fix-and-push rounds/ },
	{ file: deliverPrSkillPath, phrase: /body=@|--body-file|-F body/ },
	{ file: leaderRolePath, phrase: /it touches harness sources or docs,/ },
	{ file: harnessReadmePath, phrase: /mirror the leader protocol by hand/ },
	{
		file: 'skills/proposer-routine-procedure/SKILL.md',
		phrase:
			/\bvertical (?:slices?|split|changes?)\b|\bsplit(?:s|ting)? (?:the |a |an |this |each )?(?:size-L )?(?:change|exploration)s?\b|\b(?:into|per) slices?\b/i,
	},
	{
		file: 'skills/openspec-archive-change/SKILL.md',
		phrase: /mkdir -p openspec\/changes\/archive|\bmv openspec\/changes\/|Sync anyway|subagent_type/,
	},
	{ file: implementerRolePath, phrase: /openspec instructions apply/ },
	{ file: leaderRolePath, phrase: /_artifacts\.md/ },
];

function findRemovedPhrases(root, entries) {
	return entries
		.filter(({ file, phrase }) => phrase.test(readSourceText(join(root, file), 'utf8')))
		.map(({ file, phrase }) => `${file}: ${phrase.source}`);
}

test('should find none of the removed phrases in the file each was removed from', () => {
	const found = findRemovedPhrases(repoRoot, removedPhrases);
	assert.deepEqual(found, [], `a removed phrase is back at:\n${found.join('\n')}`);
});

test('should report a removed phrase when it is planted back into its file', () => {
	const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
	try {
		const entries = removedPhrases.filter(({ file }) => file === deliverPrSkillPath);
		mkdirSync(join(root, dirname(deliverPrSkillPath)), { recursive: true });
		writeFileSync(join(root, deliverPrSkillPath), "Create the PR with `-f body='<body>'`.\n");
		assert.deepEqual(findRemovedPhrases(root, entries), []);

		appendFileSync(join(root, deliverPrSkillPath), 'Or pass `--body-file body.md`.\n');
		assert.deepEqual(findRemovedPhrases(root, entries), [`${deliverPrSkillPath}: body=@|--body-file|-F body`]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the search-before-create fragment names no project path or symbol', () => {
	const fragmentPath = 'roles/search-before-create.md';
	assert.ok(existsSync(join(repoRoot, fragmentPath)), `${fragmentPath} does not exist`);
	const fragment = readSourceText(join(repoRoot, fragmentPath), 'utf8');
	assert.doesNotMatch(fragment, /(^|[^\w])(apps|packages)\//, 'fragment names an apps/ or packages/ path');
	for (const symbol of ['AssetDisplayName', 'findById']) {
		assert.ok(!fragment.includes(symbol), `fragment names the project symbol ${symbol}`);
	}
});

test('should set the disable-model-invocation token skill-evals.mjs reads in the deliver-pr skill frontmatter', () => {
	assert.ok(
		readFileSync(join(repoRoot, 'scripts/skill-evals.mjs'), 'utf8').includes("frontmatter['disable-model-invocation']"),
		'skill-evals.mjs no longer reads the disable-model-invocation frontmatter key',
	);
	const frontmatter = deliverPrSkill().match(/^---\n([\s\S]*?)\n---/);
	assert.ok(frontmatter, 'the deliver-pr skill has no frontmatter');
	assert.match(frontmatter[1], /^disable-model-invocation: true$/m);
});

const preCommitHookPath = '.husky/pre-commit';

function preCommitMutations() {
	return readFileSync(join(repoRoot, preCommitHookPath), 'utf8')
		.split('\n')
		.filter((line) => /^(?:pnpm|git) /.test(line))
		.map((line) => (line.startsWith('git add ') ? '`git add`' : `\`${line}\``));
}

const harnessCommandToken = /\{\{environments:harness-(build|check|test)\}\}/g;

function withHarnessCommands(text) {
	return text.replace(harnessCommandToken, (_, command) => renderHarnessCommand(bindingFor(repoRoot), command));
}

test('should name every mutation of the pre-commit hook in hook order when leader step 11a replays them before the seal', () => {
	const mutations = preCommitMutations();
	assert.ok(mutations.length > 0, `${preCommitHookPath} runs no pnpm or git command`);
	const seal = withHarnessCommands(leaderRole())
		.split('\n')
		.find((line) => line.trimStart().startsWith('**Review seal.**'));
	assert.ok(seal, 'leader step 11a lost its Review seal paragraph');
	assert.ok(seal.includes(`\`${preCommitHookPath}\``), `the Review seal paragraph does not name ${preCommitHookPath}`);
	const positions = mutations.map((mutation) => seal.indexOf(mutation));
	assert.deepEqual(
		mutations.filter((_, index) => positions[index] === -1),
		[],
		'leader step 11a does not replay every mutation of the pre-commit hook',
	);
	assert.deepEqual(
		[...positions].sort((a, b) => a - b),
		positions,
		'leader step 11a does not replay the pre-commit mutations in hook order',
	);
});

const rewordGuard = 'RULE_EXCEPTIONS_REWORD_CHILD';

const rewordCopyPaths = [
	'roles',
	'modes',
	'skills',
	'skill-evals',
	'hooks',
	'harness',
	'docs',
	'scripts',
	'package.json',
	'roles.yaml',
	'instructions.md',
	'.agents',
	'term-check.yaml',
	'.claude/routines',
	'.claude/settings.json',
	'.husky/pre-commit',
	'apps/web/e2e/domain',
	'apps/mobile/e2e/domain',
];

const testWriterRolePath = 'roles/test-writer.md';

const meaningPreservingSwaps = [
	[/\bthen\b/g, 'after that'],
	[/\bNever\b/g, 'At no time'],
	[/\bnever\b/g, 'at no time'],
	[/\band\b/g, 'as well as'],
	[/\beach\b/g, 'every'],
	[/\bonly\b/g, 'solely'],
	[/\bwhen\b/g, 'whenever'],
];

const structuralAnchors = [...ownedRules.map((rule) => rule.signature), ...governedRules.flatMap((rule) => [rule.statement, rule.exception])];

const plainSentenceStart = /^[A-Za-z][a-z]/;

function rewordSentence(sentence) {
	const swapped = meaningPreservingSwaps.reduce((reworded, [word, synonym]) => reworded.replace(word, synonym), sentence);
	if (!plainSentenceStart.test(swapped)) return swapped;
	return `In short, ${swapped.charAt(0).toLowerCase()}${swapped.slice(1)}`;
}

function rewordUnanchoredSentences(text) {
	return text
		.split(/(?<=\.(?:\*\*)?)(\s+)/)
		.map((piece) => (structuralAnchors.some((anchor) => anchor.test(piece)) ? piece : rewordSentence(piece)))
		.join('');
}

function rewordHarnessExemptionRows(text) {
	const harnessRow = new RegExp(`^\\s*\\| ${HARNESS_ENVIRONMENT.id}\\b`);
	return text
		.split('\n')
		.map((line) => {
			if (!harnessRow.test(line)) return line;
			const cells = line.split(' | ');
			const last = cells.length - 1;
			return [...cells.slice(0, last), rewordUnanchoredSentences(cells[last])].join(' | ');
		})
		.join('\n');
}

function rewordOwnedRuleParagraphs(text, owner, heading) {
	const section = markdownSection(text, heading);
	const ownedSignatures = ownedRules.filter((rule) => rule.owners.includes(owner)).map((rule) => rule.signature);
	const rewordedSection = section
		.split(/(\n\s*\n)/)
		.map((block) => (ownedSignatures.some((signature) => signature.test(block)) ? rewordUnanchoredSentences(block) : block))
		.join('');
	return text.replace(section, rewordedSection);
}

function rewordInCopy(root, path, reword, structure) {
	const text = readFileSync(join(root, path), 'utf8');
	const reworded = reword(text);
	assert.notEqual(reworded, text, `${path} has no ${structure} that this test can reword`);
	writeFileSync(join(root, path), reworded);
}

test('should keep every test of this file green when a leader step-5 harness row and the test-writer harness tests rule are reworded without changing their meaning', {
	skip: process.env[rewordGuard] === '1',
}, () => {
	const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-reword-'));
	try {
		for (const path of rewordCopyPaths.filter((candidate) => existsSync(join(repoRoot, candidate)))) {
			mkdirSync(dirname(join(root, path)), { recursive: true });
			cpSync(join(repoRoot, path), join(root, path), { recursive: true });
		}
		rewordInCopy(root, leaderRolePath, rewordHarnessExemptionRows, `table row whose first cell names the ${HARNESS_ENVIRONMENT.id} environment`);
		rewordInCopy(
			root,
			testWriterRolePath,
			(text) => rewordOwnedRuleParagraphs(text, testWriterRolePath, 'What to test'),
			'paragraph under ## What to test that states a rule it owns',
		);
		const { NODE_TEST_CONTEXT, ...parentEnv } = process.env;
		const child = spawnSync(process.execPath, ['--test', '--test-reporter=tap', fileURLToPath(import.meta.url)], {
			encoding: 'utf8',
			env: { ...parentEnv, RULE_EXCEPTIONS_ROOT: root, [rewordGuard]: '1' },
		});
		assert.equal(child.status, 0, `the suite fails against the reworded copy:\n${child.stdout}\n${child.stderr}`);
		assert.match(child.stdout, /^# pass [1-9]\d*$/m, 'the suite ran no test against the reworded copy');
		assert.match(child.stdout, /^# skipped 1$/m, 'the child run did not skip this rewording test');
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

const bannedEverywhere = ['planning-gate', 'Lowest-Open-Section'];

const bannedPerFile = [
	[leaderRolePath, ['get approval (single gate)', 'Ask to proceed', '"Which environment?', 'If ambiguous, ask the user']],
	[taskSkillPath, ['Ask the user for approval', 'ask the user: "Which environment?']],
	['scripts/build.mjs', ["get the user's approval"]],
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

const statedElsewhereRuleLabel = '**Stated elsewhere.**';

const statedElsewhereRoutingLabel = '**Stated elsewhere:**';

const statedElsewhereReportHeading = '### Stated elsewhere';

function boldLabelledParagraph(text, label) {
	const start = text.indexOf(label);
	if (start === -1) return '';
	const end = text.slice(start + label.length).search(/\n| \*\*[A-Z][^*\n]*[.:]\*\* /);
	return end === -1 ? text.slice(start) : text.slice(start, start + label.length + end);
}

function lineAfterHeading(text, heading) {
	const start = text.indexOf(`\n${heading}\n`);
	if (start === -1) return '';
	return text.slice(start + heading.length + 2).split('\n')[0];
}

function implementerReportFormat(implementer) {
	return sliceBetween(implementer, /^## Report Format$/m, /^## Scope: Tasks Only$/m, 'implementer › Report Format');
}

function subStepLine(step, letter) {
	return step.match(new RegExp(`^\\s*${letter}\\. [^\\n]*`, 'm'))?.[0] ?? '';
}

function statedElsewherePieces(implementer, leader) {
	const stepSeven = numberedStepOf(leader, 7);
	const stepNine = numberedStepOf(leader, 9);
	const rePlanStart = stepSeven.search(/^\s*e\. \*\*/m);
	return {
		rule: boldLabelledParagraph(markdownSection(implementer, 'Scope: Tasks Only'), statedElsewhereRuleLabel),
		report: lineAfterHeading(implementerReportFormat(implementer), statedElsewhereReportHeading),
		routing: boldLabelledParagraph(subStepLine(stepSeven, 'b'), statedElsewhereRoutingLabel),
		fixRoundPointer: boldLabelledParagraph(subStepLine(stepNine, 'b'), statedElsewhereRoutingLabel),
		fixTestsPointer: numberedStepOf(leader, '7\\.5').match(/^[^\n]*Fix-Tests Template[^\n]*$/m)?.[0] ?? '',
		rePlan: rePlanStart === -1 ? '' : stepSeven.slice(rePlanStart),
		stepSevenFour: numberedStepOf(leader, '7\\.4'),
		stepNine,
		resumeLine: numberedStepOf(leader, 1).match(/^[^\n]*`Handed on:`[^\n]*`Routed:`[^\n]*$/m)?.[0] ?? '',
		harnessIssues: boldLabelledParagraph(stepNine, '**Harness issues.**'),
		fixDiffCapture: subStepLine(stepNine, 'c'),
		fixCompletenessLine: numberedStepOf(leader, 1).match(/^(?![^\n]*`Handed on:`)[^\n]*`Routed:`[^\n]*$/m)?.[0] ?? '',
	};
}

const statedElsewhereRequiredTokens = [
	{
		where: 'implementer › Scope: Tasks Only › Stated elsewhere',
		piece: 'rule',
		tokens: [
			'`openspec/specs/`',
			'`docs/`',
			'`design.md`',
			'`openspec/changes/`',
			'`docs/harness/`',
			'leader step 7.4',
			`\`${statedElsewhereReportHeading}\``,
		],
	},
	{
		where: 'implementer › Report Format › Stated elsewhere',
		piece: 'report',
		tokens: ['`## Scope: Tasks Only` › Stated elsewhere', '`Greps:`', '`Updated:`', '`Handed on:`'],
	},
	{
		where: 'leader step 7b › Stated elsewhere',
		piece: 'routing',
		tokens: [
			'`Handed on:`',
			`\`${statedElsewhereReportHeading}\``,
			'implementer › Scope: Tasks Only',
			'step 7e › Bounds',
			'never a delta rewrite',
			'step 7.4',
			'› Regression',
			'step 9 › Harness issues',
			'`Routed: <file:line> — <owning rule> — <outcome>`',
			'step 1',
			'`openspec/progress/impl_{change-name}[_{issue-id}]_spec-update_fix{N}.md`',
			'`openspec/progress/impl_{change-name}[_{issue-id}]_spec-update_fix-tests.md`',
		],
	},
	{
		where: 'leader step 1 Stated elsewhere resume line',
		piece: 'resumeLine',
		tokens: [
			`\`${statedElsewhereReportHeading}\``,
			'`Handed on:`',
			'`Routed:`',
			'`Status: in progress`',
			'step 7b › Stated elsewhere',
			'step 9c',
			'step 7.5',
		],
	},
	{ where: 'leader step 9 › Harness issues', piece: 'harnessIssues', tokens: ['`Routed:`', 'step 7b › Stated elsewhere'] },
	{ where: 'leader step 9c fix diff capture', piece: 'fixDiffCapture', tokens: ['`Routed:`', 'step 7b › Stated elsewhere', 'Created/Modified'] },
	{ where: 'leader step 1 fix-completeness line', piece: 'fixCompletenessLine', tokens: ['`Routed:`', 'Created/Modified', 'step 9c'] },
	{ where: 'leader step 9b › Stated elsewhere', piece: 'fixRoundPointer', tokens: ['`Handed on:`', 'step 7b › Stated elsewhere', 'before step 9c'] },
	{ where: 'leader step 7.5 fix-tests bullet', piece: 'fixTestsPointer', tokens: ['`Handed on:`', 'step 7b › Stated elsewhere'] },
];

const statedElsewherePointerTargets = [
	{ piece: 'rePlan', target: /^\s*- \*\*Bounds\./m, gap: 'leader step 7e has no Bounds bullet' },
	{ piece: 'stepSevenFour', target: /^\s*- \*\*Write\b/m, gap: 'leader step 7.4 has no Write bullet' },
	{ piece: 'stepSevenFour', target: /^\s*- \*\*Regression\b/m, gap: 'leader step 7.4 has no Regression bullet' },
	{ piece: 'stepNine', target: /\*\*Harness issues\.\*\*/, gap: 'leader step 9 has no Harness issues paragraph' },
	{ piece: 'stepNine', target: /^\s*c\. [^\n]*\bcapture the fix diff\b/m, gap: 'leader step 9 has no step 9c that captures the fix diff' },
];

function statedElsewhereGaps(implementer, leader) {
	const pieces = statedElsewherePieces(implementer, leader);
	return [
		...statedElsewhereRequiredTokens.flatMap(({ where, piece, tokens }) =>
			tokens.filter((token) => !pieces[piece].includes(token)).map((token) => `${where} lacks ${token}`),
		),
		...statedElsewherePointerTargets.filter(({ piece, target }) => !target.test(pieces[piece])).map(({ gap }) => gap),
	];
}

function tokensLackedBy(where) {
	const entry = statedElsewhereRequiredTokens.find((candidate) => candidate.where === where);
	assert.ok(entry, `no required-token entry for ${where}`);
	return entry.tokens.map((token) => `${where} lacks ${token}`);
}

function statedElsewhereSources() {
	return {
		implementer: readSourceText(join(repoRoot, implementerRolePath), 'utf8'),
		leader: leaderRole(),
	};
}

test('should find the Stated elsewhere rule, its report section, the leader step-7b routing and the step-9b and step-7.5 pointers to it, with every pointer they name resolving, when the harness sources are read', () => {
	const { implementer, leader } = statedElsewhereSources();
	assert.deepEqual(statedElsewhereGaps(implementer, leader), []);
});

test('should report every missing part when the Stated elsewhere rule, its report section, the leader routing or a pointer it names is removed', () => {
	const { implementer, leader } = statedElsewhereSources();
	const pieces = statedElsewherePieces(implementer, leader);
	for (const piece of [
		'rule',
		'routing',
		'fixRoundPointer',
		'fixTestsPointer',
		'stepSevenFour',
		'resumeLine',
		'harnessIssues',
		'fixDiffCapture',
		'fixCompletenessLine',
	]) {
		assert.notEqual(pieces[piece], '', `the Stated elsewhere piece ${piece} is missing, so this test cannot remove it`);
	}

	assert.deepEqual(
		statedElsewhereGaps(implementer.replace(pieces.rule, ''), leader),
		tokensLackedBy('implementer › Scope: Tasks Only › Stated elsewhere'),
	);

	const withoutReportSection = implementer.replace(new RegExp(`\\n${statedElsewhereReportHeading}\\n[^\\n]*\\n`), '\n');
	assert.notEqual(withoutReportSection, implementer, 'implementer › Report Format has no Stated elsewhere section to remove');
	assert.deepEqual(statedElsewhereGaps(withoutReportSection, leader), tokensLackedBy('implementer › Report Format › Stated elsewhere'));

	assert.deepEqual(statedElsewhereGaps(implementer, leader.replace(pieces.routing, '')), tokensLackedBy('leader step 7b › Stated elsewhere'));

	assert.deepEqual(
		statedElsewhereGaps(implementer, leader.replace(pieces.fixRoundPointer, pieces.fixRoundPointer.replace('step 7b › Stated elsewhere', 'step 9d'))),
		['leader step 9b › Stated elsewhere lacks step 7b › Stated elsewhere'],
	);

	assert.deepEqual(
		statedElsewhereGaps(implementer, leader.replace(pieces.fixTestsPointer, pieces.fixTestsPointer.replace('step 7b › Stated elsewhere', 'step 9b'))),
		['leader step 7.5 fix-tests bullet lacks step 7b › Stated elsewhere'],
	);

	assert.deepEqual(
		statedElsewhereGaps(implementer, leader.replace(pieces.routing, pieces.routing.replace('never a delta rewrite', 'or a delta rewrite'))),
		['leader step 7b › Stated elsewhere lacks never a delta rewrite'],
	);

	assert.deepEqual(
		statedElsewhereGaps(implementer, leader.replace(pieces.stepSevenFour, pieces.stepSevenFour.replace(/^(\s*- \*\*)Regression\b/m, '$1Rewrite'))),
		['leader step 7.4 has no Regression bullet'],
	);

	assert.deepEqual(statedElsewhereGaps(implementer, leader.replace(pieces.rePlan, pieces.rePlan.replace(/^(\s*- \*\*)Bounds\./m, '$1Limits.'))), [
		'leader step 7e has no Bounds bullet',
	]);

	assert.deepEqual(statedElsewhereGaps(implementer, leader.replace('**Harness issues.**', '**Harness notes.**')), [
		...tokensLackedBy('leader step 9 › Harness issues'),
		'leader step 9 has no Harness issues paragraph',
	]);

	assert.deepEqual(
		statedElsewhereGaps(
			implementer,
			leader.replace(
				pieces.fixDiffCapture,
				pieces.fixDiffCapture.replace(/, and every batch a `Routed:` line of the round's fix reports names, step 7b › Stated elsewhere/, ''),
			),
		),
		['leader step 9c fix diff capture lacks `Routed:`', 'leader step 9c fix diff capture lacks step 7b › Stated elsewhere'],
	);

	assert.deepEqual(
		statedElsewhereGaps(
			implementer,
			leader.replace(pieces.fixCompletenessLine, pieces.fixCompletenessLine.replace(/; a batch named by a `Routed:` line[^\n]*$/, '')),
		),
		tokensLackedBy('leader step 1 fix-completeness line'),
	);

	assert.deepEqual(
		statedElsewhereGaps(implementer, leader.replace(pieces.resumeLine, '')),
		tokensLackedBy('leader step 1 Stated elsewhere resume line'),
	);

	assert.deepEqual(
		statedElsewhereGaps(
			implementer,
			leader.replace(pieces.harnessIssues, pieces.harnessIssues.replace(/ and the implementer reports' `Routed:` lines/, '')),
		),
		['leader step 9 › Harness issues lacks `Routed:`'],
	);

	assert.deepEqual(
		statedElsewhereGaps(implementer, leader.replace(pieces.routing, pieces.routing.replace(/_spec-update_fix\{N\}\.md/, '_spec-update.md'))),
		['leader step 7b › Stated elsewhere lacks `openspec/progress/impl_{change-name}[_{issue-id}]_spec-update_fix{N}.md`'],
	);
});

function statedElsewhereOwnedRule(owner, namePrefix) {
	const rule = ownedRules.find((candidate) => candidate.owners.includes(owner) && candidate.name.startsWith(namePrefix));
	assert.ok(rule, `the owned-rule table lost the rule "${namePrefix}…" of ${owner}`);
	return rule;
}

test('should match the Stated elsewhere owned-rule signatures in their owners and stop matching once the same-round, sibling-scenario, exemption, no-relaunch, precedence or check-only clause is dropped', () => {
	const { implementer, leader } = statedElsewhereSources();
	const { rule, routing, resumeLine, fixCompletenessLine } = statedElsewherePieces(implementer, leader);
	const calibrations = [
		{
			owned: statedElsewhereOwnedRule(leaderRolePath, 'Stated elsewhere resume: a batch a Routed line names'),
			text: fixCompletenessLine,
			weakened: [
				fixCompletenessLine.replace(/, whose report the round's fix needs/, ''),
				fixCompletenessLine.replace('is a fix agent of the round', 'is not a fix agent'),
			],
		},
		{
			owned: statedElsewhereOwnedRule(leaderRolePath, 'Stated elsewhere: a stale main spec'),
			text: routing,
			weakened: [routing.replace(/, never by relaunching the step-7\.4 batch/, '')],
		},
		{
			owned: statedElsewhereOwnedRule(leaderRolePath, 'Stated elsewhere resume: an unrouted'),
			text: resumeLine,
			weakened: [resumeLine.replace(/; this line takes precedence[^.]*\./, '.')],
		},
		{
			owned: statedElsewhereOwnedRule(leaderRolePath, 'Stated elsewhere resume: only'),
			text: resumeLine,
			weakened: [resumeLine.replace(/, never routed again/, ''), resumeLine.replace('checks only', 'checks among others')],
		},
		{
			owned: statedElsewhereOwnedRule(implementerRolePath, 'Stated elsewhere: every stated copy'),
			text: rule,
			weakened: [rule.replace(/every sibling scenario[^,]*, /, ''), rule.replace(/,? and never defers[^.]*/, '')],
		},
		{
			owned: statedElsewhereOwnedRule(implementerRolePath, 'Stated elsewhere: a main-spec hit'),
			text: rule,
			weakened: [rule.replace(/ and do not hand it on/, '')],
		},
		{
			owned: statedElsewhereOwnedRule(implementerRolePath, 'Stated elsewhere: a doc hit in a harness source'),
			text: rule,
			weakened: [rule.replace(/ and the block is not a harness block/, '')],
		},
		{
			owned: statedElsewhereOwnedRule(leaderRolePath, 'Stated elsewhere: the leader routes'),
			text: routing,
			weakened: [routing.replace(/ and never in a later round/, ''), routing.replace('in the same round', 'in a later round')],
		},
	];
	for (const { owned, text, weakened } of calibrations) {
		assert.match(text, owned.signature, `${owned.name} does not match its owner paragraph`);
		for (const variant of weakened) {
			assert.notEqual(variant, text, `${owned.name}: the weakening found nothing to drop`);
			assert.doesNotMatch(variant, owned.signature, `${owned.name} still matches once its clause is dropped`);
		}
	}
});

test('should report a pinned _artifacts.md report name when it is planted back into the leader', () => {
	const entry = removedPhrases.filter(({ file, phrase }) => file === leaderRolePath && phrase.test('impl_{change-name}_fix{N}_artifacts.md'));
	assert.equal(entry.length, 1, 'the removed-phrase table lost the leader _artifacts.md tombstone');
	const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
	try {
		mkdirSync(join(root, dirname(leaderRolePath)), { recursive: true });
		writeFileSync(join(root, leaderRolePath), 'Route each hit as step 7b › Stated elsewhere states.\n');
		assert.deepEqual(findRemovedPhrases(root, entry), []);
		appendFileSync(join(root, leaderRolePath), 'Report `openspec/progress/impl_{change-name}_fix{N}_artifacts.md`.\n');
		assert.deepEqual(findRemovedPhrases(root, entry), [`${leaderRolePath}: _artifacts\\.md`]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('should exit 1 with no output when git grep -c counts _artifacts.md in the leader source', () => {
	const result = spawnSync('git', ['grep', '--no-index', '-c', '_artifacts.md', '--', leaderRolePath], { cwd: repoRoot, encoding: 'utf8' });
	assert.equal(result.status, 1, `git grep exited ${result.status}: ${result.stdout}${result.stderr}`);
	assert.equal(result.stdout, '');
});

test('should print the leader source with a count of 5 and exit 0 when git grep -c counts the Routed: record and the spec-update_fix report names in it', () => {
	const result = spawnSync('git', ['grep', '--no-index', '-c', '-e', 'Routed:', '-e', 'spec-update_fix', '--', leaderRolePath], {
		cwd: repoRoot,
		encoding: 'utf8',
	});
	assert.equal(result.status, 0, `git grep exited ${result.status}: ${result.stdout}${result.stderr}`);
	assert.equal(result.stdout, `${leaderRolePath}:5\n`);
});

test('a start stop pasted into a harness source is reported', () => {
	const root = mkdtempSync(join(tmpdir(), 'rule-exceptions-'));
	try {
		copyOwnershipSources(root);
		mkdirSync(join(root, 'scripts'), { recursive: true });
		cpSync(join(repoRoot, 'scripts/build.mjs'), join(root, 'scripts/build.mjs'));
		const files = collectSourceFiles(root, ownershipGlobs);
		assert.deepEqual(findStartStops(root, files), []);

		appendFileSync(join(root, 'roles/implementer.md'), 'Run the planning-gate first.\n');
		assert.deepEqual(findStartStops(root, files), ['roles/implementer.md: planning-gate']);

		appendFileSync(join(root, 'scripts/build.mjs'), "\nget the user's approval\n");
		assert.deepEqual(findStartStops(root, files), [
			'roles/implementer.md: planning-gate',
			"scripts/build.mjs: get the user's approval",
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

const deletedSkills = ['openspec-apply-change', 'openspec-bulk-archive-change', 'openspec-sync-specs'];

const deletedSkillScanFiles = ['instructions.md', 'roles.yaml'];

function findDeletedSkillMentions(root) {
	const found = [];
	for (const skill of deletedSkills) {
		if (existsSync(join(root, 'skills', skill))) found.push(`skills/${skill}/`);
	}
	const files = [
		...collectSourceFiles(root, [...ownershipGlobs, { dir: 'skill-evals', match: (name) => name.endsWith('.yaml') }]),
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
		writeFileSync(join(root, 'roles/clean.md'), 'plain\n');
		writeFileSync(join(root, 'modes/clean.md'), 'plain\n');
		writeFileSync(join(root, '.claude/routines/clean.md'), 'plain\n');
		mkdirSync(join(root, 'skills/openspec-archive-change'), { recursive: true });
		writeFileSync(join(root, 'skills/openspec-archive-change/SKILL.md'), 'Run openspec archive.\n');
		writeFileSync(join(root, 'docs/README.md'), 'plain\n');
		writeFileSync(join(root, 'instructions.md'), 'plain\n');
		writeFileSync(join(root, 'roles.yaml'), 'roles: {}\n');
		mkdirSync(join(root, 'skill-evals'), { recursive: true });
		writeFileSync(join(root, 'skill-evals/openspec-archive-change.yaml'), 'skill: openspec-archive-change\n');
		assert.deepEqual(findDeletedSkillMentions(root), []);

		mkdirSync(join(root, 'skills/openspec-sync-specs'), { recursive: true });
		assert.deepEqual(findDeletedSkillMentions(root), ['skills/openspec-sync-specs/']);

		appendFileSync(join(root, 'roles.yaml'), 'skills: [openspec-apply-change]\n');
		appendFileSync(join(root, 'docs/README.md'), 'Run openspec-bulk-archive-change.\n');
		appendFileSync(join(root, 'instructions.md'), '`/openspec-sync-specs`\n');
		appendFileSync(
			join(root, 'skill-evals/openspec-archive-change.yaml'),
			'    why: "Applying tasks is openspec-apply-change, not archiving."\n',
		);
		assert.deepEqual(findDeletedSkillMentions(root), [
			'skills/openspec-sync-specs/',
			'docs/README.md: openspec-bulk-archive-change',
			'skill-evals/openspec-archive-change.yaml: openspec-apply-change',
			'instructions.md: openspec-sync-specs',
			'roles.yaml: openspec-apply-change',
		]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the vertical split offer lives only in the openspec-explore gate sync block and in no routine or role', () => {
	const splitOffer = /\bvertical (?:slices?|split)\b|\bwhether to split\b|\bone exploration per slice\b|\bthe gate per slice\b/i;
	const offenders = collectSourceFiles(repoRoot).filter((file) => {
		const content = readSourceText(join(repoRoot, file), 'utf8');
		if (file !== 'skills/openspec-explore/SKILL.md') return splitOffer.test(content);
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

const sealExclusionRule = {
	name: 'Seal harness excluded-path list',
	signature: /^(?=[\s\S]*graphify-out\/\*\*)(?=[\s\S]*openspec\/learnings\/\*\*)/,
	owners: ['scripts/review-seal.mjs'],
};

const sealProjectExclusionRule = {
	name: 'Seal project excluded path',
	signature: /visual\/__snapshots__/,
	owners: [PROJECT_BINDING_FILE],
};


test('the seal excluded-path list is stated only in the seal script and every source names the excluded subcommand instead', () => {
	const [owner] = sealExclusionRule.owners;
	const checker = readSourceText(join(repoRoot, owner), 'utf8');
	assert.match(checker, sealExclusionRule.signature, `${owner} no longer states the harness excluded paths`);
	assert.doesNotMatch(checker, sealProjectExclusionRule.signature, `${owner} states the project's visual-snapshot exclusion`);
	const restatements = findRestatements(repoRoot, sealExclusionRule, ownershipFiles);
	assert.deepEqual(restatements, [], `the seal harness excluded-path list restated outside ${owner} at:\n${restatements.join('\n')}`);
	assert.ok(leaderRole().includes('`node {{runtime-dir}}/scripts/review-seal.mjs excluded`'), 'the leader no longer names the excluded subcommand');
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
		const skill = 'skills/plain/SKILL.md';
		const files = plantOwnedRuleTree(
			root,
			owner,
			"const HARNESS_EXCLUDED_PATTERNS = ['openspec/learnings/**', 'openspec/changes/**', 'openspec/specs/**', 'graphify-out/**'];\n",
			[epicRoutinePath],
		);
		appendFileSync(join(root, epicRoutinePath), 'Commits touch `graphify-out/**` only.\n');
		appendFileSync(join(root, skill), 'The curator writes `openspec/learnings/pending/<issue>.md`; the graph lives in `graphify-out/`.\n');
		assert.deepEqual(findRestatements(root, sealExclusionRule, files), []);

		appendFileSync(join(root, epicRoutinePath), 'Excluded: `openspec/learnings/**`.\n');
		assert.deepEqual(findRestatements(root, sealExclusionRule, files), [epicRoutinePath]);

		appendFileSync(join(root, skill), 'The seal skips `graphify-out/**` and `openspec/learnings/**`.\n');
		assert.deepEqual(findRestatements(root, sealExclusionRule, files), [epicRoutinePath, skill]);

		assert.deepEqual(findRestatements(root, sealProjectExclusionRule, files), []);
		appendFileSync(join(root, epicRoutinePath), `The seal also skips \`${visualSnapshotsExclusion}\`.\n`);
		assert.deepEqual(findRestatements(root, sealProjectExclusionRule, files), [epicRoutinePath]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

const e2eDomainSkills = [
	{ skill: '.agents/skills/web-e2e-tests/SKILL.md', domains: 'apps/web/e2e/domain' },
	{ skill: '.agents/skills/mobile-testing/SKILL.md', domains: 'apps/mobile/e2e/domain' },
];

const migrationReversibilityFacts = ['schema.prisma', 'seed.ts', 'PrimitivesSchema'];

const revertPlannerRolePath = 'roles/revert-planner.md';

const staleE2eFixtureFacts = /no credit accounts are seeded|Available domains:/;

const e2eIsolationFixture = /createIsolatedCompany|isolatedCompany\.ts/;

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
	return readdirSync(join(repoRoot, 'roles'))
		.filter((name) => name.endsWith('.md'))
		.map((name) => `roles/${name}`)
		.sort();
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

test('no role source states the stale e2e fixture facts, the domain list or that no credit accounts are seeded', () => {
	assert.deepEqual(
		roleSourcePaths().filter((role) => staleE2eFixtureFacts.test(roleText(role))),
		[],
	);
});

test('no role source names the e2e isolated-company fixture', () => {
	assert.deepEqual(
		roleSourcePaths().filter((role) => e2eIsolationFixture.test(roleText(role))),
		[],
	);
});

test('the revert-planner role names no migration-tool specifics outside binding tokens', () => {
	const role = roleText(revertPlannerRolePath);
	assert.deepEqual(
		[...migrationReversibilityFacts, 'apps/backend/prisma'].filter((fact) => role.includes(fact)),
		[],
	);
});

test('the harness sources of the harness issue rules are the harness row Paths of the Environment Config, and no role or process skill restates those paths as a list', () => {
	const binding = bindingFor(repoRoot);
	const harnessEnvironment = environmentsWithHarness(binding).find((environment) => environment.id === HARNESS_ENVIRONMENT.id);
	assert.ok(harnessEnvironment, 'the binding has no harness environment');
	const harnessRow = renderEnvironmentConfigBlock(binding)
		.split('\n')
		.find((row) => row.startsWith(`| ${HARNESS_ENVIRONMENT.id} |`));
	assert.ok(harnessRow, 'the Environment Config has no harness row');
	for (const path of harnessEnvironment.paths) {
		assert.ok(harnessRow.includes(`\`${path}\``), `the Environment Config harness row does not carry the path ${path}`);
	}
	const restating = [];
	for (const path of roleAndProcessSkillSources()) {
		for (const paragraph of readFileSync(join(repoRoot, path), 'utf8').split(/\n\s*\n/)) {
			const named = harnessEnvironment.paths.filter((harnessPath) => paragraph.includes(`\`${harnessPath}\``));
			if (named.length * 2 > harnessEnvironment.paths.length) restating.push(`${path}: ${named.join(', ')}`);
		}
	}
	assert.deepEqual(restating, [], 'a role or process skill restates the harness row Paths as a list instead of pointing to the Environment Config');
});

test('no path that delivers no pull request of its own links a harness issue or lists it for --no-pr', () => {
	const linkers = [];
	const noPrListers = [];
	for (const path of roleAndProcessSkillSources()) {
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

function leaderStepThreeSix() {
	return sliceBetween(leaderRole(), /^3\.6\. /m, /^\d+(?:\.\d+)?\. /m, 'leader step 3.6');
}

test('every step-3.6 bullet the task skill quotes exists in leader step 3.6', () => {
	const quoted = [...taskSkill().matchAll(/"Never skipped: ([^"]+)"/g)].map((match) => match[1]);
	assert.ok(quoted.length > 0, 'the task skill quotes no "Never skipped" bullet of step 3.6');
	const bullets = [...leaderStepThreeSix().matchAll(/\*\*Never skipped: ([^*]+?)\.?\*\*/g)].map((match) => match[1]);
	const missing = quoted.filter((name) => !bullets.includes(name));
	assert.deepEqual(missing, [], `the task skill quotes step-3.6 bullets that do not exist: ${missing.join(' | ')}`);
});

test('the deliver-pr skill exists and is listed in the leader skills of roles.yaml', () => {
	deliverPrSkill();
	const roles = `\n${readSourceText(join(repoRoot, 'harness', 'overrides', 'roles.yaml'), 'utf8')}`;
	const leaderStart = roles.indexOf('\nleader:');
	assert.notEqual(leaderStart, -1, 'harness/overrides/roles.yaml lost its leader role');
	const leaderEnd = roles.indexOf('\nimplementer:', leaderStart);
	const leaderRoleEntry = roles.slice(leaderStart, leaderEnd === -1 ? undefined : leaderEnd);
	assert.match(leaderRoleEntry, /^\s+- deliver-pr$/m, 'the leader skills do not list deliver-pr');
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

test('every deliver-pr section the epic routine points to is a section of the deliver-pr skill', () => {
	const references = [...epicRoutine().matchAll(/deliver-pr(?:\/SKILL\.md)?` › ([^\n]*)/g)].map((match) => match[1]);
	assertPointsOnlyToDeliverPrSections('the epic routine', references);
});

test('every deliver-pr section the leader and the task skill point to is a section of the deliver-pr skill', () => {
	for (const source of [leaderRolePath, taskSkillPath]) {
		const text = readSourceText(join(repoRoot, source), 'utf8');
		const references = [...text.matchAll(/deliver-pr(?:\/SKILL\.md)?` › ([^\n]*)/g)].map((match) => match[1]);
		assertPointsOnlyToDeliverPrSections(source, references);
	}
});

test('every deliver-pr section the harness README points to is a section of the deliver-pr skill', () => {
	const references = [...harnessReadme().matchAll(/`deliver-pr` › ([^\n]*)/g)].map((match) => match[1]);
	assertPointsOnlyToDeliverPrSections('the README', references);
});

test('the deliver-pr skill has no skill eval and no Environment Config row of the leader names it', () => {
	assert.equal(existsSync(join(repoRoot, 'skill-evals/deliver-pr.yaml')), false, 'skill-evals/deliver-pr.yaml exists');
	assert.ok(
		markdownSection(leaderRoleSource(), 'Environment Config').split('\n').includes('{{project-block:environment-config}}'),
		'the leader Environment Config is no longer rendered from the project binding',
	);
	const binding = loadProjectBinding(repoRoot);
	const environments = environmentsWithHarness(binding);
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

test('the openspec-to-linear epic description template carries exactly the Why and OpenSpec headings', () => {
	const skill = readSourceText(join(repoRoot, 'skills/openspec-to-linear/SKILL.md'), 'utf8');
	const epicStart = skill.indexOf('## Step 4: Create Epic in Linear');
	const subtaskStart = skill.indexOf('## Step 5: Create Subtasks per Section');
	assert.notEqual(epicStart, -1, 'openspec-to-linear lost its Step 4');
	assert.notEqual(subtaskStart, -1, 'openspec-to-linear lost its Step 5');
	const template = skill.slice(epicStart, subtaskStart).match(/```markdown\n([\s\S]*?)\n\s*```/);
	assert.ok(template, 'Step 4 lost its epic description template');
	const headings = template[1]
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => line.startsWith('## '));
	assert.deepEqual(headings, ['## Why', '## OpenSpec']);
});

test('should keep the legacy-scoped openspec-to-linear Step 5.5 section and point to it from Step 5', () => {
	const skill = readSourceText(join(repoRoot, 'skills/openspec-to-linear/SKILL.md'), 'utf8');
	const stepHeadings = [...skill.matchAll(/^## (Step 5\.5\b.*)$/gm)].map((match) => match[1].trim());
	assert.deepEqual(
		[stepHeadings, markdownSection(skill, 'Step 5: Create Subtasks per Section').includes('Step 5.5')],
		[['Step 5.5: Set Cross-Section Dependencies (legacy change only)'], true],
	);
});

const runMetricsPhases = Object.keys(aggregate([]).total.phases);

test('leader step 1 records every phase run-metrics.mjs aggregates in the metrics file', () => {
	const metrics = leaderNumberedStep(1)
		.split('\n')
		.filter((line) => line.includes('`openspec/progress/metrics_{change}.md`'))
		.join('\n');
	assert.notEqual(metrics, '', 'leader step 1 does not name `openspec/progress/metrics_{change}.md`');
	assert.ok(runMetricsPhases.length > 0, 'scripts/run-metrics.mjs aggregates no phase');
	for (const phase of runMetricsPhases) {
		assert.ok(metrics.includes(`\`${phase}\``), `the step 1 metrics record lost the phase \`${phase}\``);
	}
});

test('deliver-pr Pull request writes the one-line v4 run-metrics comment that the run-metrics.mjs block subcommand prints, with every field it carries', () => {
	const bullet = deliverPrMetricsBullet();
	const comment = bullet.match(/`<!-- run-metrics \{"v":4,[^`\n]*\} -->`/);
	assert.ok(comment, 'the `## Métricas` section lost its one-line hidden `<!-- run-metrics {"v":4,…} -->` comment');
	assert.ok(
		bullet.slice(comment.index).includes('`node {{runtime-dir}}/scripts/run-metrics.mjs block '),
		'the run-metrics comment is no longer the output of `node {{runtime-dir}}/scripts/run-metrics.mjs block`',
	);
	for (const field of [
		'v',
		'lane',
		'size',
		'resumed',
		'phases',
		'rounds',
		'approvals',
		'quality',
		'tokens',
		'diff',
		'harnessVersion',
		'nullReasons',
		'idleMinutes',
		'byRolePhase',
		'byRound',
		'agents',
		'agentsOmitted',
	]) {
		assert.ok(bullet.includes(`\`${field}\``), `the run-metrics JSON lost its field \`${field}\``);
	}
	const roundKeys = bullet.match(/`rounds` \(one object `\{([^}`]*)\}`/);
	assert.ok(roundKeys, 'the run-metrics JSON lost its `rounds` object');
	for (const key of ['kind', 'start', 'end', 'resumed', 'critical', 'warning', 'confirmedCritical', 'refuted']) {
		assert.ok(roundKeys[1].split(',').includes(`"${key}"`), `the run-metrics JSON rounds lost the key "${key}"`);
	}
	for (const key of ['count', 'waitMinutes', 'ciFixRounds', 'preflightRounds']) {
		assert.ok(bullet.includes(`"${key}"`), `the run-metrics JSON lost the key "${key}"`);
	}
});

test('leader step 1 writes every identity line that run-metrics-block.mjs parseMetricsFile reads', () => {
	const stepOne = leaderNumberedStep(1);
	for (const [key, value] of [
		['issue', 'FLUX-1'],
		['change', 'none'],
		['lane', 'change'],
		['size', 'M'],
		['environments', 'harness'],
		['context', 'interactive'],
		['harnessVersion', 'abc1234'],
	]) {
		assert.notEqual(parseMetricsFile(`${key} ${value}\n`)[key], null, `parseMetricsFile no longer reads the \`${key}\` line`);
		assert.ok(stepOne.includes(`\`${key} <`), `leader step 1 lost the \`${key} <…>\` identity line`);
	}
});

test('leader step 10 takes the run-metrics comment from the run-metrics.mjs block subcommand', () => {
	assert.ok(
		leaderNumberedStep(10).includes('`node {{runtime-dir}}/scripts/run-metrics.mjs block '),
		'leader step 10 no longer prints the run-metrics comment with `node {{runtime-dir}}/scripts/run-metrics.mjs block`',
	);
});

test('leader step 7b2 checks the red evidence with the red-evidence.mjs script', () => {
	const stepSeven = leaderNumberedStep(7);
	const start = stepSeven.search(/^\s+b2\. \*\*/m);
	assert.notEqual(start, -1, 'leader step 7 has no b2 sub-step');
	const end = stepSeven.slice(start).search(/\n\s+b3\. \*\*/);
	const stepB2 = end === -1 ? stepSeven.slice(start) : stepSeven.slice(start, start + end);
	assert.ok(
		stepB2.includes('`node {{runtime-dir}}/scripts/red-evidence.mjs <report>`'),
		'leader step 7b2 no longer runs `node {{runtime-dir}}/scripts/red-evidence.mjs <report>`',
	);
});

test('the harness README harness:metrics command is the package.json harness:metrics script', () => {
	const manifest = JSON.parse(readSourceText(join(repoRoot, 'package.json'), 'utf8'));
	assert.equal(
		manifest.scripts['harness:metrics'],
		'node scripts/run-metrics.mjs',
		'package.json harness:metrics does not run scripts/run-metrics.mjs',
	);
	const entry = harnessReadme().match(/^- `pnpm harness:metrics` \(`([^`]+)`\)/m);
	assert.ok(entry, 'the README lost its `pnpm harness:metrics` (`<command>`) line');
	assert.equal(entry[1], `${manifest.scripts['harness:metrics']} [--json]`, 'the README harness:metrics command differs from package.json');
});

test('the harness README names the Metrics line that review-consolidate.mjs finalize prints', () => {
	assert.ok(
		readFileSync(join(repoRoot, 'scripts', 'review-consolidate.mjs'), 'utf8').includes("'Metrics: '"),
		'review-consolidate.mjs finalize no longer prints a `Metrics:` line',
	);
	const metrics = sentencesOf(harnessReadme()).find((sentence) => sentence.includes('`Metrics: refuted=<r>'));
	assert.ok(metrics, 'the README does not document the `Metrics: refuted=<r> …` line of finalize');
	assert.ok(
		metrics.includes('`node .agent-factory/scripts/review-consolidate.mjs finalize`'),
		'the README `Metrics:` line is not the one review-consolidate.mjs finalize prints',
	);
});

test('the harness README lists exactly the files package.json harness:test runs, and every harness test file is among them', () => {
	const manifest = JSON.parse(readSourceText(join(repoRoot, 'package.json'), 'utf8'));
	const script = manifest.scripts['harness:test'];
	const listed = harnessReadme().match(/^- `pnpm harness:test` \(`([^`]+)`\)/m);
	assert.ok(listed, 'the README lost its `pnpm harness:test` (`<command>`) line');
	assert.equal(listed[1], script, 'the README harness:test command differs from package.json');
	const onDisk = readdirSync(join(repoRoot, 'scripts'), { recursive: true })
		.map((name) => String(name).split('\\').join('/'))
		.filter((name) => name.endsWith('.test.mjs'))
		.map((name) => `scripts/${name}`);
	const patterns = script.split(/\s+/).filter((part) => part.endsWith('.test.mjs'));
	const run = onDisk.filter((file) => patterns.some((pattern) => matchesGlob(file, pattern)));
	assert.deepEqual([...run].sort(), onDisk.sort(), 'harness:test does not run every *.test.mjs file under scripts/, subfolders included');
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
	assert.ok(
		helperNames.includes('findRestatements') && helperNames.includes('findPastedPredicates'),
		'the check no longer parses the helpers of this file',
	);
	assert.ok(
		codeBlocks(source, testOpener, '});').some((block) => block.blanked.includes('findRestatements(root,rule,files)')),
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
