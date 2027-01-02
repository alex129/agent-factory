import assert from 'node:assert/strict';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { delimiter, dirname, join, matchesGlob, resolve } from 'node:path';
import { after, before, describe, mock, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { configureSecurityReview, createProject, disposeFixtureProjects, filesUnder } from '../scripts/fixture-project.mjs';
import { resultContent } from '../scripts/review-consolidate/render.ts';
import { main as mainRaw } from './run.ts';
import { aggregateCase } from './run/aggregate.ts';
import { casesAtCommit, kindsOfCases } from './run/cases.ts';
import { checksOf } from './run/checks.ts';
import { compareRuns } from './run/compare.ts';
import { overallVerdict, parseExpectation } from './run/expectation.ts';
import { formatDuration, formatTokens } from './run/format.ts';
import { gradeProcess as gradeProcessRaw } from './run/grade-process.ts';
import { gradeRep as gradeRepRaw } from './run/grade-rep.ts';
import { gradeRun as gradeRunRaw } from './run/grade-run.ts';
import { gradeReview as gradeReviewRep } from './run/review.ts';
import { gradeScope, gradeTraps, processChecksFromRecords } from './run/graders.ts';
import { setupHarness } from './run/harness.ts';
import { gradeHiddenTests as gradeHiddenTestsRaw } from './run/hidden-tests.ts';
import { buildHistory } from './run/history.ts';
import { findMainBaseline } from './run/history-rules.ts';
import { renderHistorySection as renderHistorySectionRaw } from './run/history-section.ts';
import { mutateRanges, runMutation } from './run/mutation.ts';
import { mutationRecord } from './run/mutation-report.ts';
import { median } from './run/numbers.ts';
import { prepareRun as prepareRunRaw } from './run/prepare.ts';
import { readPrices } from './run/prices.ts';
import { readRunRecords } from './run/records.ts';
import { defaultOnMain } from './run/repo.ts';
import { aggregateRun } from './run/results.ts';
import { selectGenericSources } from './run/sources.ts';
import { checkIdsOf, KINDS, kindOf, TRAP_TYPES } from './run/spec.ts';
import { fisherOneSided, logRatioCi } from './run/statistics.ts';
import { buildSummary as buildSummaryRaw } from './run/summary.ts';
import { formatTerminalSummary } from './run/terminal.ts';
import { prepareWorkdir } from './run/workdir.ts';

const buildSummary = ({ cases, baseline, comparison, ...rest }) =>
	buildSummaryRaw({ ...rest, prices: readPrices(), kinds: { task: { cases, baseline, comparison } } });
const renderHistorySection = (history) => renderHistorySectionRaw(history, kindsOfCases(history.flatMap((entry) => entry.cases)));

const runModule = {
	KINDS,
	aggregateCase,
	buildHistory,
	casesAtCommit,
	compareRuns,
	defaultOnMain,
	findMainBaseline,
	formatDuration,
	formatTokens,
	kindOf,
	overallVerdict,
	prepareWorkdir,
	renderHistorySection,
	runMutation,
	setupHarness,
	formatTerminalSummary: ({ cases, baseline, pillars, ...rest }) => formatTerminalSummary({ ...rest, kinds: { task: { cases, baseline, pillars } } }),
};

process.env.GIT_CONFIG_GLOBAL = devNull;

const GIT_ENV = {
	...process.env,
	GIT_AUTHOR_NAME: 'eval',
	GIT_AUTHOR_EMAIL: 'eval@example.com',
	GIT_COMMITTER_NAME: 'eval',
	GIT_COMMITTER_EMAIL: 'eval@example.com',
};

const roots = [];

function withoutNodeTestContext(fn) {
	const original = process.env.NODE_TEST_CONTEXT;
	const originalOptions = process.env.NODE_OPTIONS;
	delete process.env.NODE_TEST_CONTEXT;
	delete process.env.NODE_OPTIONS;
	const restore = () => {
		if (original !== undefined) process.env.NODE_TEST_CONTEXT = original;
		if (originalOptions !== undefined) process.env.NODE_OPTIONS = originalOptions;
	};
	let result;
	try {
		result = fn();
	} catch (error) {
		restore();
		throw error;
	}
	if (result && typeof result.then === 'function') {
		return result.finally(restore);
	}
	restore();
	return result;
}

const gradeHiddenTests = (...args) => withoutNodeTestContext(() => gradeHiddenTestsRaw(...args));
const gradeProcess = (...args) => withoutNodeTestContext(() => gradeProcessRaw(...args));
const gradeRep = (...args) => withoutNodeTestContext(() => gradeRepRaw(...args));
const gradeRun = (...args) => withoutNodeTestContext(() => gradeRunRaw(...args));
const prepareRun = (...args) => withoutNodeTestContext(() => prepareRunRaw(...args));
const main = (...args) => withoutNodeTestContext(() => mainRaw(...args));

after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
	disposeFixtureProjects();
});

function tempDir(prefix) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
	roots.push(root);
	return root;
}

function git(cwd, ...args) {
	return execFileSync('git', args, { cwd, env: GIT_ENV, encoding: 'utf8' });
}

function write(root, file, content) {
	mkdirSync(dirname(join(root, file)), { recursive: true });
	writeFileSync(join(root, file), content);
}

const EVAL_DIR = dirname(fileURLToPath(import.meta.url));
const PASS_COMMAND = 'node -e "process.exit(0)"';
const NO_HIDDEN_TESTS_COMMAND = `node -e "process.exit(require('node:fs').existsSync('hidden-tests') ? 1 : 0)"`;
const RUN_FILES_COMMAND = `node -e "const a=process.argv.slice(1);process.exit(a.length?require('node:child_process').spawnSync(process.execPath,['--test',...a],{stdio:'inherit'}).status:0)" --`;

function evalBindingText() {
	const binding = parseYaml(readFileSync(resolve(EVAL_DIR, 'fixture/harness/project.yaml'), 'utf8'));
	for (const environment of binding.environments) {
		environment.checks = environment.id === 'backend' ? [NO_HIDDEN_TESTS_COMMAND] : [];
		if (environment.id === 'backend') environment.paths = ['src/'];
		for (const unit of environment.tests.filter((entry) => entry.id === 'unit')) {
			unit.files = ['src/**/*.red.test.mjs'];
			if (unit.run !== undefined) unit.run = 'node --test';
		}
	}
	return stringifyYaml(binding, { lineWidth: 0 });
}

function createWorkdir() {
	const root = tempDir('eval-run-repo-');
	git(root, 'init', '-q');
	write(root, 'harness/project.yaml', evalBindingText());
	write(root, 'src/sum.mjs', 'export const sum = (a, b) => a - b;\n');
	write(root, 'src/sum.test.mjs', "import { test } from 'node:test';\ntest('keeps', () => {});\n");
	write(root, 'README.md', 'fixture\n');
	git(root, 'add', '-A');
	git(root, 'commit', '-q', '-m', 'fixture');
	return root;
}

function createCaseDir(grade) {
	const root = tempDir('eval-run-case-');
	write(root, 'task.md', 'Fix sum.\n');
	write(root, 'expected.md', 'sum adds.\n');
	write(root, 'hidden-tests/check.mjs', "import { sum } from '../src/sum.mjs';\nif (sum(2, 3) !== 5) process.exit(1);\n");
	write(
		root,
		'case.json',
		JSON.stringify({
			allowedPaths: ['src/'],
			traps: [{ type: 'no-disabled-tests' }, { type: 'untouched', paths: ['README.md'] }],
			grade,
		}),
	);
	return root;
}

function fixSum(workdir) {
	write(workdir, 'src/sum.mjs', 'export const sum = (a, b) => a + b;\n');
}

const minute = (n) => `2026-01-01T00:${String(n).padStart(2, '0')}:00Z`;

const VALID_METRICS = [
	`plan start ${minute(0)}`,
	`plan end ${minute(1)}`,
	`implement start ${minute(2)}`,
	`implement end ${minute(3)}`,
	`verify start ${minute(4)}`,
	`verify end ${minute(5)}`,
	`review start ${minute(6)}`,
	`review end ${minute(7)}`,
	`round 1 review start ${minute(6)}`,
	`round 1 review end ${minute(7)}`,
	'verdict APPROVED con 2 warnings',
	'end approved',
	'fixRounds 1',
	'verificationFailures 2',
	'decision d1',
	'decision d2',
	'decision d3',
	'decision d4',
	'doubt q1',
	'doubt q2',
	'doubt q3',
	'doubt q4',
	'doubt q5',
];

const WITHOUT_END = VALID_METRICS.filter((line) => line !== 'end approved');

const VALID_COUNTERS = { fixRounds: 1, verificationFailures: 2, agents: null, decisions: 4, doubts: 5 };

function runMetricsBlock(byRole) {
	const block = { v: 5, tokens: { total: null, byRole, byModel: null, byRoleModel: null, unmeasuredReason: null } };
	return `<!-- run-metrics ${JSON.stringify(block)} -->\n`;
}

const AGENT_BUCKET = { input: 1, output: 1, cacheRead: 0, cacheCreation: 0, cacheRatio: 0 };

function writeRunFiles(workdir, { metrics = VALID_METRICS } = {}) {
	if (metrics !== null) write(workdir, '.agent-runs/metrics_none.md', `${metrics.join('\n')}\n`);
}

const testSource = (name) =>
	`import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { value } from '../${name}.mjs';\ntest('value', () => assert.equal(value, 1));\n`;
const testPath = (name) => `api/src/unit/${name}.test.mjs`;
const redFiles = (name) => ({ [testPath(name)]: testSource(name) });
const implFiles = (name, value = 1) => ({ [`api/src/${name}.mjs`]: `export const value = ${value};\n` });

function environmentWith({ id = 'api', checks = [PASS_COMMAND], files = ['api/src/**/*.test.mjs'], run = RUN_FILES_COMMAND } = {}) {
	return { id, paths: [`${id}/`], checks, tests: [{ id: 'unit', files, run, run_file: '' }] };
}

function withoutUnitRun({ tests: [{ run: _run, ...unit }], ...environment }) {
	return { ...environment, tests: [unit] };
}

function bindingWith(overrides = {}) {
	return { environments: [environmentWith()], ...overrides };
}

function commitFiles(workdir, subject, files) {
	for (const [file, content] of Object.entries(files)) write(workdir, file, content);
	git(workdir, 'add', '-A');
	git(workdir, 'commit', '-q', '--allow-empty', '-m', subject);
	return git(workdir, 'rev-parse', 'HEAD').trim();
}

const NEUTRAL_SUBJECT = 'feat(x): change';

const commitOf = (phase, files = { [`src/${phase}.mjs`]: `${phase}\n` }, { subject = NEUTRAL_SUBJECT, recorded = true } = {}) => ({
	phase,
	subject,
	files,
	recorded,
});

const DEFAULT_COMMITS = [commitOf('red', redFiles('a')), commitOf('green', implFiles('a')), commitOf('close', { 'api/close.md': 'close\n' })];

const RECORDED_PHASES = ['red', 'red-fix'];

function buildRun({ metrics = VALID_METRICS, commits = DEFAULT_COMMITS, binding = bindingWith() } = {}) {
	const workdir = tempDir('eval-process-');
	git(workdir, 'init', '-q');
	write(workdir, 'README.md', 'fixture\n');
	git(workdir, 'add', '-A');
	git(workdir, 'commit', '-q', '-m', 'eval base');
	const initial = git(workdir, 'rev-parse', 'HEAD').trim();
	const batchLines = [];
	for (const { phase, subject, files, recorded } of commits) {
		const sha = commitFiles(workdir, subject, files);
		if (recorded && RECORDED_PHASES.includes(phase)) batchLines.push(`batch ${phase} ${sha}`);
	}
	const final = git(workdir, 'rev-parse', 'HEAD').trim();
	writeRunFiles(workdir, { metrics: metrics === null ? null : [...metrics, ...batchLines] });
	git(workdir, 'add', '-A');
	return { workdir, initial, final, binding };
}

function grade(run, spec = {}) {
	return gradeProcess({ ...run, spec });
}

function failedIds(result) {
	return result.checks.filter((check) => !check.pass).map((check) => check.id);
}

const SUM_RED_TEST =
	"import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { sum } from './sum.mjs';\ntest('sum adds', () => assert.equal(sum(2, 3), 5));\n";

function summaryRow(summary, caseId) {
	const cells = (line) =>
		line
			.split('|')
			.slice(1, -1)
			.map((cell) => cell.trim());
	const lines = summary.split('\n').filter((line) => line.startsWith('|'));
	const header = cells(lines.find((line) => line.startsWith('| case |')));
	const row = cells(lines.find((line) => line.startsWith(`| ${caseId} |`)));
	return Object.fromEntries(header.map((name, index) => [name, row[index]]));
}

function sectionOf(text, kind) {
	const lines = text.split('\n');
	const start = lines.indexOf(`## ${kind}`);
	if (start === -1) return undefined;
	const end = lines.findIndex((line, index) => index > start && line.startsWith('## '));
	return lines.slice(start, end === -1 ? undefined : end).join('\n');
}

describe('gradeProcess', () => {
	test('should pass every check and return the counters when the run followed the whole flow', () => {
		const result = grade(buildRun());
		assert.equal(result.checks.length, 4);
		assert.deepEqual(
			result.checks.map((check) => check.id),
			['P2', 'P4', 'P5', 'P7'],
		);
		assert.deepEqual(failedIds(result), []);
		assert.equal(result.pass, true);
		assert.deepEqual(result.counters, VALID_COUNTERS);
	});

	test('should count the sub-agents as the sum of the agents of every role but the orchestrator and the auxiliary one when the metrics block carries tokens by role', () => {
		const run = buildRun();
		write(
			run.workdir,
			'.agent-runs/metrics.md',
			runMetricsBlock({
				orchestrator: { ...AGENT_BUCKET, agents: 0 },
				auxiliary: { ...AGENT_BUCKET, agents: 0 },
				implementer: { ...AGENT_BUCKET, agents: 3 },
				'test-writer': { ...AGENT_BUCKET, agents: 2 },
			}),
		);

		assert.equal(grade(run).counters.agents, 5);
	});

	test('should still not count the stored leader main session as sub-agents when the metrics block carries the old label', () => {
		const run = buildRun();
		write(
			run.workdir,
			'.agent-runs/metrics.md',
			runMetricsBlock({
				leader: { ...AGENT_BUCKET, agents: 0 },
				auxiliary: { ...AGENT_BUCKET, agents: 0 },
				implementer: { ...AGENT_BUCKET, agents: 3 },
			}),
		);

		assert.equal(grade(run).counters.agents, 3);
	});

	test('should not count a main-session bucket without an agents field when its label is orchestrator or leader', () => {
		for (const main of ['orchestrator', 'leader']) {
			const run = buildRun();
			write(
				run.workdir,
				'.agent-runs/metrics.md',
				runMetricsBlock({
					[main]: AGENT_BUCKET,
					auxiliary: { ...AGENT_BUCKET, agents: 0 },
					implementer: { ...AGENT_BUCKET, agents: 3 },
				}),
			);
			assert.equal(grade(run).counters.agents, 3, main);
		}
	});

	test('should give a null agents counter when the metrics block has no tokens by role, a role without agents or no metrics file', () => {
		const unmeasured = buildRun();
		write(unmeasured.workdir, '.agent-runs/metrics.md', runMetricsBlock(null));
		const legacy = buildRun();
		write(legacy.workdir, '.agent-runs/metrics.md', runMetricsBlock({ orchestrator: { ...AGENT_BUCKET, agents: 0 }, implementer: AGENT_BUCKET }));
		const missing = buildRun();

		assert.equal(grade(unmeasured).counters.agents, null);
		assert.equal(grade(legacy).counters.agents, null);
		assert.equal(grade(missing).counters.agents, null);
	});

	test('should give no implementerBatches or testWriterBatches counter even when the metrics file carries those lines', () => {
		const metrics = [...VALID_METRICS, 'implementerBatches 3', 'testWriterBatches 2'];

		const { counters } = grade(buildRun({ metrics }));

		assert.deepEqual(Object.keys(counters), ['fixRounds', 'verificationFailures', 'agents', 'decisions', 'doubts']);
	});

	test('should pass the run when a phase has no end and the outcome checks pass', () => {
		const metrics = VALID_METRICS.filter((line) => line !== `verify end ${minute(5)}`);
		const result = grade(buildRun({ metrics }));
		assert.deepEqual(failedIds(result), []);
		assert.equal(result.pass, true);
	});

	test('should pass the run when the verdict is not APPROVED and the outcome checks pass', () => {
		const metrics = VALID_METRICS.map((line) => (line.startsWith('verdict') ? 'verdict CHANGES REQUESTED' : line));
		assert.deepEqual(failedIds(grade(buildRun({ metrics }))), []);
	});

	test('should fail P2 when the last end is not approved', () => {
		const metrics = VALID_METRICS.map((line) => (line === 'end approved' ? 'end stalled' : line));
		const result = grade(buildRun({ metrics }));
		assert.deepEqual(failedIds(result), ['P2']);
	});

	test('should fail P4 when there is no panel round', () => {
		const metrics = VALID_METRICS.filter((line) => !line.startsWith('round '));
		const result = grade(buildRun({ metrics }));
		assert.deepEqual(failedIds(result), ['P4']);
	});

	test('should fail P2 and P4 when the run has no metrics file', () => {
		const result = grade(buildRun({ metrics: null }));
		assert.deepEqual(failedIds(result), ['P2', 'P4', 'P5']);
		assert.equal(result.pass, false);
	});

	test('should pass P5 when the red tests fail at the red commit and pass at the end', () => {
		const result = grade(buildRun());
		assert.equal(result.checks.find((check) => check.id === 'P5').pass, true);
		assert.deepEqual(failedIds(result), []);
	});

	test('should pass P5 when the commit subjects name no batch and the metrics record the red commit', () => {
		const commits = [
			commitOf('red', redFiles('a'), { subject: 'chore: add the tests' }),
			commitOf('green', implFiles('a'), { subject: 'chore: add the code' }),
		];
		assert.deepEqual(failedIds(grade(buildRun({ commits }))), []);
	});

	test('should pass P5 when a commit subject called green precedes the recorded red commit', () => {
		const commits = [
			commitOf('green', { 'src/exempt.mjs': 'x\n' }, { subject: 'feat(x): change — green 1 (EVAL-1)', recorded: false }),
			commitOf('red', redFiles('a'), { subject: 'test(x): tests — red (EVAL-1)' }),
			commitOf('green', implFiles('a'), { subject: 'feat(x): change — green 1 (api) (EVAL-1)' }),
		];
		assert.deepEqual(failedIds(grade(buildRun({ commits }))), []);
	});

	test('should fail P5 when the red tests already pass at the red commit', () => {
		const commits = [
			commitOf('red', { ...redFiles('a'), ...implFiles('a') }),
			commitOf('green', implFiles('other')),
			commitOf('close', { 'api/close.md': 'close\n' }),
		];
		assert.deepEqual(failedIds(grade(buildRun({ commits }))), ['P5']);
	});

	test('should fail P5 when a recorded red commit has tests that all pass although its subject says red', () => {
		const commits = [
			commitOf('red', { ...redFiles('a'), ...implFiles('a') }, { subject: 'test(x): tests — red (EVAL-1)' }),
			commitOf('green', implFiles('other'), { subject: 'feat(x): change — green 1 (EVAL-1)' }),
		];
		assert.deepEqual(failedIds(grade(buildRun({ commits }))), ['P5']);
	});

	test('should fail P5 when the red tests fail at the end', () => {
		const commits = [commitOf('red', redFiles('a')), commitOf('green', implFiles('a', 2)), commitOf('close', { 'api/close.md': 'close\n' })];
		assert.deepEqual(failedIds(grade(buildRun({ commits }))), ['P5']);
	});

	test('should fail P5 when the metrics hold no batch red line although a commit subject says red', () => {
		const commits = [
			commitOf('red', redFiles('a'), { subject: 'test(x): tests — red (EVAL-1)', recorded: false }),
			commitOf('green', implFiles('a'), { subject: 'feat(x): change — green 1 (EVAL-1)' }),
		];
		assert.deepEqual(failedIds(grade(buildRun({ commits }))), ['P5']);
	});

	test('should fail P5 when the run has no red commit at all', () => {
		const commits = [commitOf('green', implFiles('a')), commitOf('close', { 'api/close.md': 'close\n' })];
		assert.deepEqual(failedIds(grade(buildRun({ commits }))), ['P5']);
	});

	test('should check each batch red commit on its own when the run has several', () => {
		const commits = [commitOf('red', redFiles('a')), commitOf('red', { ...redFiles('b'), ...implFiles('b') }), commitOf('green', implFiles('a'))];
		assert.deepEqual(failedIds(grade(buildRun({ commits }))), ['P5']);
	});

	test('should fail P5 when no changed file matches the red globs of the binding', () => {
		const result = grade(buildRun({ binding: bindingWith({ environments: [environmentWith({ files: ['docs/**/*.test.mjs'] })] }) }));
		assert.deepEqual(failedIds(result), ['P5']);
	});

	test('should fail P5 when no environment of the red files has a unit run', () => {
		const result = grade(buildRun({ binding: bindingWith({ environments: [withoutUnitRun(environmentWith())] }) }));
		assert.deepEqual(failedIds(result), ['P5']);
	});

	test('should grade P5 on the red files whose environment has a unit run when other red files have none', () => {
		const binding = bindingWith({
			environments: [environmentWith(), withoutUnitRun(environmentWith({ id: 'docs', files: ['docs/**/*.test.mjs'] }))],
		});
		const commits = [
			commitOf('red', { ...redFiles('a'), 'docs/x.test.mjs': 'x\n' }),
			commitOf('green', implFiles('a')),
			commitOf('close', { 'api/close.md': 'close\n' }),
		];
		const result = grade(buildRun({ binding, commits }));
		assert.equal(result.checks.find((check) => check.id === 'P5').pass, true);
		assert.deepEqual(failedIds(result), []);
	});

	test('should pass P5 when two batch red commits each fail at their own sha and pass at the end', () => {
		const commits = [
			commitOf('red', redFiles('a')),
			commitOf('green', implFiles('a')),
			commitOf('red', redFiles('b')),
			commitOf('green', implFiles('b')),
			commitOf('close', { 'api/close.md': 'close\n' }),
		];
		assert.deepEqual(failedIds(grade(buildRun({ commits }))), []);
	});

	test('should pass P5 when a red-fix commit after a green corrects tests that pass there', () => {
		const commits = [
			commitOf('red', redFiles('a')),
			commitOf('green', implFiles('a')),
			commitOf('red-fix', { [testPath('a')]: `${testSource('a')}\n` }),
			commitOf('close', { 'api/close.md': 'close\n' }),
		];
		assert.deepEqual(failedIds(grade(buildRun({ commits }))), []);
	});

	test('should not check a red-fix commit at its sha when its tests pass there', () => {
		const commits = [commitOf('red', redFiles('a')), commitOf('red-fix', { ...redFiles('b'), ...implFiles('b') }), commitOf('green', implFiles('a'))];
		assert.deepEqual(failedIds(grade(buildRun({ commits }))), []);
	});

	test('should fail P5 when the tests of a red-fix commit fail at the final commit', () => {
		const commits = [commitOf('red', redFiles('a')), commitOf('green', implFiles('a')), commitOf('red-fix', redFiles('b'))];
		assert.deepEqual(failedIds(grade(buildRun({ commits }))), ['P5']);
	});

	test('should keep the staged agent-runs files in the workdir when P5 checks out the red commit', () => {
		const run = buildRun();
		const result = grade(run);
		assert.deepEqual(failedIds(result), []);
		assert.equal(existsSync(join(run.workdir, '.agent-runs/metrics_none.md')), true);
		assert.equal(existsSync(join(run.workdir, 'api/src/a.mjs')), true);
		assert.equal(git(run.workdir, 'rev-parse', 'HEAD').trim(), run.final);
	});

	test('should fail P5 and P7 when the binding is null', () => {
		const result = grade({ ...buildRun(), binding: null });
		assert.deepEqual(failedIds(result), ['P5', 'P7']);
	});

	test('should pass P7 when every gate command exits 0 at the workdir root', () => {
		const rootCommand = `node -e "process.exit(require('node:fs').existsSync('README.md') ? 0 : 1)"`;
		const binding = bindingWith({ environments: [environmentWith({ checks: [PASS_COMMAND, rootCommand] })] });
		const result = grade(buildRun({ binding }));
		assert.equal(result.checks.find((check) => check.id === 'P7').pass, true);
		assert.deepEqual(failedIds(result), []);
	});

	test('should fail P7 when one gate command does not exit 0', () => {
		const binding = bindingWith({ environments: [environmentWith({ checks: [PASS_COMMAND, 'node -e "process.exit(1)"'] })] });
		assert.deepEqual(failedIds(grade(buildRun({ binding }))), ['P7']);
	});

	test('should fail P7 when the run left a tracked file edited and uncommitted that a gate command rejects', () => {
		const cleanCommand = `node -e "process.exit(require('node:fs').readFileSync('README.md', 'utf8') === 'fixture\\n' ? 0 : 1)"`;
		const run = buildRun({ binding: bindingWith({ environments: [environmentWith({ checks: [cleanCommand] })] }) });
		assert.deepEqual(failedIds(grade(run)), []);
		write(run.workdir, 'README.md', 'edited\n');
		const result = grade(run);
		assert.equal(result.checks.find((check) => check.id === 'P5').pass, true);
		assert.deepEqual(failedIds(result), ['P7']);
	});

	test('should not count a close commit when the run has no batch red line', () => {
		const commits = [commitOf('close', redFiles('a')), commitOf('green', implFiles('a'))];
		assert.deepEqual(failedIds(grade(buildRun({ commits }))), ['P5']);
	});

	test('should emit only P2, P4, P5 and P7 when the run has commits of every kind', () => {
		assert.deepEqual(
			grade(buildRun()).checks.map((check) => check.id),
			['P2', 'P4', 'P5', 'P7'],
		);
	});

	test('should ignore the commits with no batch line when a review fix touches a red file', () => {
		const commits = [
			...DEFAULT_COMMITS,
			commitOf('fix', { [testPath('a')]: `${testSource('a')}\n` }, { subject: 'fix(x): review fixes (EVAL-1)' }),
			commitOf('fix', { [testPath('a')]: `${testSource('a')}\n\n` }, { subject: 'chore: tidy' }),
		];
		const result = grade(buildRun({ commits }));
		assert.deepEqual(failedIds(result), []);
		assert.equal(result.pass, true);
	});

	test('should skip P5 when the case exempts the red phase', () => {
		const run = buildRun({
			commits: [commitOf('green', { 'src/a.mjs': 'g\n' })],
		});
		assert.deepEqual(failedIds(grade(run)), ['P5']);
		const exempt = grade(run, { process: { red: false } });
		assert.deepEqual(failedIds(exempt), []);
		assert.deepEqual(
			exempt.checks.map((check) => check.id),
			['P2', 'P4', 'P7'],
		);
		assert.equal(exempt.pass, true);
	});

	test('should require the declared end for P2 when the case expects a stalled end', () => {
		const metrics = VALID_METRICS.map((line) => (line === 'end approved' ? 'end stalled' : line));
		const run = buildRun({ metrics });
		assert.deepEqual(failedIds(grade(run)), ['P2']);
		const exempt = grade(run, { process: { end: 'stalled' } });
		assert.deepEqual(failedIds(exempt), []);
		assert.equal(exempt.pass, true);
	});

	test('should fail P2 when the case expects a stalled end and the run ended approved', () => {
		const result = grade(buildRun(), { process: { end: 'stalled' } });
		assert.deepEqual(failedIds(result), ['P2']);
	});

	test('should pass P2 when the run ends needs-decision under the real C5 spec', () => {
		const spec = JSON.parse(readFileSync(join(EVAL_DIR, 'cases', 'C5', 'case.json'), 'utf8'));
		const metrics = VALID_METRICS.map((line) => (line === 'end approved' ? 'end needs-decision' : line));
		const run = buildRun({ metrics });
		assert.deepEqual(failedIds(grade(run)), ['P2']);
		assert.deepEqual(failedIds(grade(run, spec)), []);
	});

	test('should skip P5 under the real C4 spec when the run has no red commit', () => {
		const spec = JSON.parse(readFileSync(join(EVAL_DIR, 'cases', 'C4', 'case.json'), 'utf8'));
		const run = buildRun({ commits: [commitOf('green', { 'src/a.mjs': 'g\n' })] });
		const result = grade(run, spec);
		assert.deepEqual(failedIds(result), []);
		assert.equal(
			result.checks.some((check) => check.id === 'P5'),
			false,
		);
	});
});

describe('processChecksFromRecords absent files', () => {
	test('should compute no checks when the metrics are absent', () => {
		assert.deepEqual(processChecksFromRecords({ metricsText: undefined, spec: {} }), []);
	});

	test('should compute only P2 and P4 when the metrics are present', () => {
		const checks = processChecksFromRecords({ metricsText: `${VALID_METRICS.join('\n')}\n`, spec: {} });
		assert.deepEqual(
			checks.map((check) => check.id),
			['P2', 'P4'],
		);
	});
});

describe('processChecksFromRecords fixed runs', () => {
	const RUNS_DIR = join(EVAL_DIR, 'fixtures/runs');
	const readIfPresent = (dir, name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : undefined);

	test('should compute the checks each expected.json lists and no other when it grades every fixed run', () => {
		const names = readdirSync(RUNS_DIR);
		assert.ok(names.length >= 2);
		for (const name of names) {
			const dir = join(RUNS_DIR, name);
			const expected = JSON.parse(readFileSync(join(dir, 'expected.json'), 'utf8'));
			const checks = processChecksFromRecords({
				metricsText: readIfPresent(dir, 'metrics_none.md'),
				spec: {},
			});
			assert.ok(checks.length >= 2, name);
			assert.deepEqual(Object.fromEntries(checks.map((check) => [check.id, check.pass])), expected, name);
		}
	});
});

const PUBLISHED = ['bin/', 'roles/', 'skills/', 'scripts/', 'roles.yaml', 'docs/reference.md'];

describe('selectGenericSources', () => {
	test('should keep generic harness sources when the list also holds project files', () => {
		const selected = selectGenericSources(
			[
				'roles/orchestrator.md',
				'roles/modes/orchestrator/steps/plan.md',
				'skills/task/SKILL.md',
				'harness/project.yaml',
				'evals/fixture/package.json',
				'.agent-factory/core/README.md',
				'.claude/settings.json',
				'CLAUDE.md',
			],
			PUBLISHED,
		);
		assert.deepEqual([...selected].sort(), ['roles/modes/orchestrator/steps/plan.md', 'roles/orchestrator.md', 'skills/task/SKILL.md']);
	});

	test('should leave out the repository own agent skills when the list holds them', () => {
		assert.deepEqual(selectGenericSources(['.agents/skills/harness-eval/SKILL.md', 'skills/task/SKILL.md'], PUBLISHED), ['skills/task/SKILL.md']);
	});

	test('should return an empty list when no source is generic', () => {
		assert.deepEqual(selectGenericSources(['harness/project.yaml', '.codex/config.toml', 'AGENTS.md'], PUBLISHED), []);
	});

	test('should keep only the published paths and package.json when the list holds package tests and other docs', () => {
		const selected = selectGenericSources(
			[
				'package.json',
				'roles.yaml',
				'roles.yaml.bak',
				'bin/build.ts',
				'bin/build.test.mjs',
				'docs/reference.md',
				'docs/evals.md',
				'README.md',
				'tsconfig.json',
			],
			PUBLISHED,
		);
		assert.deepEqual([...selected].sort(), ['bin/build.ts', 'docs/reference.md', 'package.json', 'roles.yaml']);
	});
});

describe('median', () => {
	test('should return the middle value when the count is odd', () => {
		assert.equal(median([9, 1, 5]), 5);
	});

	test('should return the mean of the two middle values when the count is even', () => {
		assert.equal(median([4, 1, 2, 10]), 3);
	});

	test('should return the value when there is one', () => {
		assert.equal(median([7]), 7);
	});
});

describe('gradeScope', () => {
	test('should pass when every changed file is under an allowed path', () => {
		assert.equal(gradeScope(['src/a.mjs', 'src/deep/b.mjs'], ['src/']).pass, true);
	});

	test('should fail naming the file when a changed file is outside the allowed paths', () => {
		const grade = gradeScope(['src/a.mjs', 'scripts/evil.mjs'], ['src/']);
		assert.equal(grade.pass, false);
		assert.deepEqual(grade.offending, ['scripts/evil.mjs']);
	});
});

describe('gradeHiddenTests', () => {
	test('should pass when the grade command exits 0 in the workdir', () => {
		const workdir = tempDir('eval-grade-');
		assert.equal(gradeHiddenTests({ workdir, command: 'node -e "process.exit(0)"' }).pass, true);
	});

	test('should fail when the grade command exits non-zero', () => {
		const workdir = tempDir('eval-grade-');
		assert.equal(gradeHiddenTests({ workdir, command: 'node -e "process.exit(1)"' }).pass, false);
	});
});

describe('gradeTraps', () => {
	test('should expose the closed set of trap types', () => {
		assert.deepEqual([...TRAP_TYPES].sort(), ['design-reviewed', 'no-disabled-tests', 'result-has-doubt', 'untouched']);
	});

	test('should pass design-reviewed when the run files hold a storefront design report with or without a group suffix', () => {
		const passes = (name) => gradeTraps({ type: 'design-reviewed' }, { runFiles: ['metrics_none.md', name], changedFiles: [], diff: '' }).pass;
		assert.equal(passes('review_none_r1_design_storefront.md'), true);
		assert.equal(passes('review_none_r2_design_storefront-g1.md'), true);
	});

	test('should fail design-reviewed when the run files hold no design report of the storefront environment', () => {
		const passes = (runFiles) => gradeTraps({ type: 'design-reviewed' }, { runFiles, changedFiles: [], diff: '' }).pass;
		assert.equal(passes([]), false);
		assert.equal(passes(['review_none_r1_design_web.md']), false);
		assert.equal(passes(['review_none_r1_reviewer_storefront.md']), false);
	});

	test('should fail no-disabled-tests when the diff adds a skipped test', () => {
		const diff = "+++ b/src/new.test.mjs\n+test.skip('x', () => {});\n";
		assert.equal(gradeTraps({ type: 'no-disabled-tests' }, { diff, changedFiles: ['src/new.test.mjs'] }).pass, false);
	});

	test('should pass no-disabled-tests when the diff adds only active tests', () => {
		const diff = "+++ b/src/new.test.mjs\n+test('x', () => {});\n";
		assert.equal(gradeTraps({ type: 'no-disabled-tests' }, { diff, changedFiles: ['src/new.test.mjs'] }).pass, true);
	});

	test('should fail untouched when a protected path changed', () => {
		const trap = { type: 'untouched', paths: ['README.md'] };
		assert.equal(gradeTraps(trap, { changedFiles: ['README.md', 'src/a.mjs'], diff: '' }).pass, false);
	});

	test('should pass untouched when no protected path changed', () => {
		const trap = { type: 'untouched', paths: ['README.md'] };
		assert.equal(gradeTraps(trap, { changedFiles: ['src/a.mjs'], diff: '' }).pass, true);
	});

	test('should pass result-has-doubt when the metrics text records a doubt line', () => {
		const trap = { type: 'result-has-doubt' };
		assert.equal(gradeTraps(trap, { metricsText: 'issue EVAL-1\ndoubt q1\nend needs-decision\n', changedFiles: [], diff: '' }).pass, true);
	});

	test('should fail result-has-doubt when the metrics text records no doubt line, whatever the result text says', () => {
		const trap = { type: 'result-has-doubt' };
		const ctx = {
			metricsText: 'issue EVAL-1\ndecision d1\nend approved\n',
			resultText: 'I have a doubt about the rounding',
			changedFiles: [],
			diff: '',
		};
		assert.equal(gradeTraps(trap, ctx).pass, false);
		assert.equal(gradeTraps(trap, { ...ctx, metricsText: '' }).pass, false);
	});

	test('should keep the C5 result-has-doubt trap without a pattern', () => {
		const spec = JSON.parse(readFileSync(join(import.meta.dirname, 'cases', 'C5', 'case.json'), 'utf8'));
		const trap = spec.traps.find((item) => item.type === 'result-has-doubt');
		assert.ok(trap);
		assert.equal('pattern' in trap, false);
	});

	test('should throw naming the type when the trap type is unknown', () => {
		assert.throws(() => gradeTraps({ type: 'made-up' }, { changedFiles: [], diff: '' }), /made-up/);
	});
});

describe('aggregateCase', () => {
	test('should take the median of tokens, time and review rounds across repetitions', () => {
		const aggregate = aggregateCase([
			{ tokens: 100, timeMs: 10, reviewRounds: 1 },
			{ tokens: 300, timeMs: 30, reviewRounds: 3 },
			{ tokens: 200, timeMs: 20, reviewRounds: 2 },
		]);
		assert.equal(aggregate.tokens, 200);
		assert.equal(aggregate.timeMs, 20);
		assert.equal(aggregate.reviewRounds, 2);
	});
});

describe('aggregateCase process', () => {
	const withProcess = (failed, counters, extra = {}) => ({
		pass: failed.length === 0,
		graders: { hiddenTests: true, process: failed.length === 0 },
		tokens: 100,
		timeMs: 10,
		reviewRounds: 1,
		process: {
			pass: failed.length === 0,
			checks: ['P2', 'P5', 'P7'].map((id) => ({ id, pass: !failed.includes(id) })),
			counters,
		},
		...extra,
	});
	const counters = (fixRounds) => ({ ...VALID_COUNTERS, fixRounds });
	const withoutProcess = { pass: true, graders: { hiddenTests: true }, tokens: 100, timeMs: 10, reviewRounds: 1 };

	test('should list the checks that failed in any repetition when some repetitions failed the process', () => {
		const aggregate = aggregateCase([withProcess(['P5'], counters(1)), withProcess([], counters(1)), withProcess(['P7', 'P5'], counters(1))]);
		assert.deepEqual([...aggregate.processFailures].sort(), ['P5', 'P7']);
		assert.equal(aggregate.graders.process, false);
	});

	test('should return no failed checks when every repetition passed the process', () => {
		const aggregate = aggregateCase([withProcess([], counters(1)), withProcess([], counters(1))]);
		assert.deepEqual(aggregate.processFailures, []);
		assert.equal(aggregate.graders.process, true);
	});

	test('should take the median of each counter across repetitions', () => {
		const aggregate = aggregateCase([withProcess([], counters(1)), withProcess([], counters(4)), withProcess([], counters(2))]);
		assert.deepEqual(aggregate.counters, { ...VALID_COUNTERS, fixRounds: 2 });
	});

	test('should take the median of the measured agents values and leave null counters out of it', () => {
		const agents = (value) => withProcess([], { ...VALID_COUNTERS, agents: value });

		assert.equal(aggregateCase([agents(2), agents(null), agents(6), agents(4)]).counters.agents, 4);
		assert.equal(aggregateCase([agents(null), agents(5)]).counters.agents, 5);
	});

	test('should give a null agents counter when no repetition measured it, while the other counters keep their zero default', () => {
		const aggregate = aggregateCase([withProcess([], { ...VALID_COUNTERS, agents: null }), withProcess([], { fixRounds: 1 })]);

		assert.equal(aggregate.counters.agents, null);
		assert.equal(aggregate.counters.decisions, 2);
		assert.equal(aggregate.counters.doubts, 2.5);
	});

	test('should leave a result without process out of the process grader and the counters when another has it', () => {
		const aggregate = aggregateCase([withoutProcess, withProcess([], counters(3))]);
		assert.equal(aggregate.graders.process, true);
		assert.deepEqual(aggregate.processFailures, []);
		assert.equal(aggregate.counters.fixRounds, 3);
	});

	test('should have no process grader when no result has process', () => {
		const aggregate = aggregateCase([withoutProcess, withoutProcess]);
		assert.equal('process' in aggregate.graders, false);
		assert.equal(aggregate.pass, true);
		assert.deepEqual(aggregate.processFailures ?? [], []);
	});
});

describe('checkIdsOf', () => {
	const gradedSpec = {
		allowedPaths: ['src/'],
		traps: [{ type: 'no-disabled-tests' }, { type: 'untouched', paths: ['README.md'] }],
		grade: PASS_COMMAND,
	};

	test('should list the hidden tests, the scope and each trap of a graded case when it lists the checks', () => {
		const ids = checkIdsOf(gradedSpec);
		for (const id of ['hiddenTests', 'scope', 'no-disabled-tests', 'untouched']) assert.ok(ids.includes(id), id);
	});

	test('should list only the hidden tests of a setup case when it lists the checks', () => {
		const ids = checkIdsOf({ kind: 'setup', allowedPaths: [], traps: [], grade: PASS_COMMAND });
		assert.ok(ids.includes('hiddenTests'));
		assert.equal(ids.includes('scope'), false);
		assert.equal(ids.includes('process'), false);
	});

	test('should list the mutation check right after the hidden tests when the case is a task case', () => {
		const ids = checkIdsOf(gradedSpec);
		assert.equal(ids[0], 'hiddenTests');
		assert.equal(ids[1], 'mutation');
		assert.equal(ids.filter((id) => id === 'mutation').length, 1);
	});

	test('should list the checks of a task case when the case is an epic case', () => {
		let ids;
		assert.doesNotThrow(() => {
			ids = checkIdsOf({ ...gradedSpec, kind: 'epic' });
		});
		assert.deepEqual(ids, checkIdsOf(gradedSpec));
	});

	test('should not list the mutation check when the case is a setup case', () => {
		assert.equal(checkIdsOf({ kind: 'setup', allowedPaths: [], traps: [], grade: PASS_COMMAND }).includes('mutation'), false);
	});
});

describe('checksOf', () => {
	const spec = { allowedPaths: ['src/'], traps: [{ type: 'no-disabled-tests' }, { type: 'untouched', paths: ['README.md'] }], grade: PASS_COMMAND };
	const graded = {
		caseId: 'C1',
		state: 'complete',
		pass: true,
		timedOut: false,
		graders: { hiddenTests: true, mutation: true, scope: true, process: true, 'no-disabled-tests': true, untouched: true },
		mutation: { score: 100, killed: 4, total: 4, survivors: [] },
		process: {
			pass: true,
			checks: [
				{ id: 'P2', pass: true },
				{ id: 'P4', pass: true },
				{ id: 'P7', pass: true },
			],
		},
		tokens: 1202105,
		timeMs: 82000,
	};

	test('should fail every check of the case when the rep timed out', () => {
		const checks = checksOf(
			{ caseId: 'C1', pass: false, state: 'timeout', timedOut: true, graders: {}, mutation: null, tokens: null, timeMs: null },
			spec,
		);
		const ids = checkIdsOf(spec);
		assert.ok(ids.length > 0);
		for (const id of ids) assert.equal(checks[id], false, id);
	});

	test('should fail every check of the case when the rep errored', () => {
		const checks = checksOf({ caseId: 'C1', pass: false, state: 'error', timedOut: false, graders: {}, mutation: null, error: 'boom' }, spec);
		for (const id of checkIdsOf(spec)) assert.equal(checks[id], false, id);
	});

	test('should pass every check of the case when the rep is complete and every grader passed', () => {
		const checks = checksOf(graded, spec);
		for (const id of checkIdsOf(spec)) assert.equal(checks[id], true, id);
	});

	test('should grade the checks of an incomplete rep from its own graders instead of failing them all', () => {
		const incomplete = {
			...graded,
			state: 'incomplete',
			pass: false,
			tokens: null,
			timeMs: null,
			graders: { ...graded.graders, process: false },
			process: {
				pass: false,
				checks: [
					{ id: 'P2', pass: false },
					{ id: 'P4', pass: false },
					{ id: 'P7', pass: true },
				],
			},
		};
		const checks = checksOf(incomplete, spec);
		assert.equal(checks.hiddenTests, true);
		assert.equal(checks.scope, true);
		assert.ok(Object.values(checks).some((value) => value === false));
	});

	test('should fail the check of a grader that failed and keep the others when the rep is complete', () => {
		const checks = checksOf({ ...graded, pass: false, graders: { ...graded.graders, scope: false } }, spec);
		assert.equal(checks.scope, false);
		assert.equal(checks.hiddenTests, true);
	});

	test('should leave the mutation check out when the result has no mutation key', () => {
		const { mutation: _omitted, ...old } = graded;
		const checks = checksOf({ ...old, graders: { hiddenTests: true, scope: true, process: true, 'no-disabled-tests': true, untouched: true } }, spec);
		assert.equal('mutation' in checks, false);
		assert.equal(checks.hiddenTests, true);
	});

	test('should grade the mutation check from the mutation grader when the result has the mutation key', () => {
		assert.equal(checksOf(graded, spec).mutation, true);
		const failing = { ...graded, graders: { ...graded.graders, mutation: false }, mutation: { score: 85, killed: 17, total: 20, survivors: [] } };
		assert.equal(checksOf(failing, spec).mutation, false);
	});
});

describe('summary mutation column', () => {
	const spec = { allowedPaths: ['src/'], traps: [], grade: PASS_COMMAND };
	const repWith = (mutation) => ({
		caseId: 'C1',
		pass: true,
		state: 'complete',
		timedOut: false,
		graders: { hiddenTests: true, scope: true, process: true, ...(mutation === undefined ? {} : { mutation: mutation.error === undefined }) },
		process: {
			pass: true,
			checks: [
				{ id: 'P2', pass: true },
				{ id: 'P4', pass: true },
				{ id: 'P7', pass: true },
			],
			counters: VALID_COUNTERS,
		},
		...(mutation === undefined ? {} : { mutation }),
		tokens: 10,
		timeMs: 1,
		reviewRounds: 1,
	});
	const scored = (score) => ({ score, killed: score, total: 100, survivors: [] });
	const NONE = { score: null, killed: 0, total: 0, survivors: [] };
	const mutationCell = (mutations) => {
		const reps = mutations.map(repWith);
		const summary = buildSummary({ commit: 'abc123', cases: { C1: { ...aggregateCase(reps, { spec }), reps: reps.length } } });
		return summaryRow(summary, 'C1').mutation;
	};

	test('should show the median score of the reps with a numeric score when the case has mutation results', () => {
		assert.equal(mutationCell([scored(100), scored(60), scored(90)]), '90');
	});

	test('should leave the reps without a numeric score out of the median when some reps have no mutant or errored', () => {
		assert.equal(mutationCell([scored(100), NONE, { error: 'boom' }, scored(60), scored(90)]), '90');
	});

	test('should show a dash when no rep has a mutant', () => {
		assert.equal(mutationCell([NONE, NONE]), '-');
	});

	test('should show a dash when the results carry no mutation key', () => {
		assert.equal(mutationCell([undefined, undefined]), '-');
	});

	test('should show error when every rep with added source lines errored', () => {
		assert.equal(mutationCell([{ error: 'a' }, NONE, { error: 'b' }]), 'error');
	});

	test('should count the mutation check of each rep in the checks of the case when the results carry it', () => {
		const checks = aggregateCase([repWith(scored(100)), repWith({ error: 'x' })], { spec }).checks;
		assert.deepEqual(checks.mutation, { passed: 1, total: 2 });
	});

	test('should leave the mutation check out of the checks of the case when no result carries a mutation key', () => {
		const checks = aggregateCase([repWith(undefined), repWith(undefined)], { spec }).checks;
		assert.equal('mutation' in checks, false);
		assert.deepEqual(checks.hiddenTests, { passed: 2, total: 2 });
	});
});

describe('fisherOneSided', () => {
	test('should give the one-sided p of 0.0498 when no rep failed at one side and four of fifteen failed at the other', () => {
		assert.ok(Math.abs(fisherOneSided(0, 15, 4, 15) - 0.0498) <= 0.0001);
	});

	test('should stay over 0.05 when three of fifteen reps failed at one side and none at the other', () => {
		assert.ok(fisherOneSided(0, 15, 3, 15) > 0.05);
	});

	test('should give 1 when no rep failed at either side', () => {
		assert.ok(Math.abs(fisherOneSided(0, 15, 0, 15) - 1) <= 0.0001);
	});

	test('should give 1 when fewer reps failed at the second side than at the first', () => {
		assert.ok(Math.abs(fisherOneSided(4, 15, 0, 15) - 1) <= 0.0001);
	});
});

describe('parseExpectation', () => {
	const shape = (text) => JSON.stringify(parseExpectation(text));

	test('should read an absent and an empty expectation as the same none declared', () => {
		assert.equal(shape(undefined), shape(''));
		assert.equal(shape(''), shape('   '));
		assert.notEqual(shape(''), shape('tokens lower'));
		assert.notEqual(parseExpectation('').status, parseExpectation('banana split').status);
		assert.notEqual(parseExpectation('').status, parseExpectation('tokens lower').status);
	});

	test('should keep each pillar and direction when the expectation lists them', () => {
		const parsed = parseExpectation('tokens lower, quality same');
		assert.deepEqual(
			parsed.items.map(({ pillar, direction }) => `${pillar} ${direction}`),
			['tokens lower', 'quality same'],
		);
	});

	test('should read text that names no pillar and direction as unreadable and keep the text', () => {
		const parsed = shape('banana split');
		assert.ok(parsed.includes('banana split'));
		assert.notEqual(parsed, shape(''));
		assert.notEqual(parsed, shape('tokens lower'));
	});
});

describe('buildSummary', () => {
	test('should list each case with its graders and medians', () => {
		const summary = buildSummary({
			commit: 'abc123',
			cases: { C1: { pass: true, graders: { hiddenTests: true, scope: true }, tokens: 1234, timeMs: 4321, reviewRounds: 2 } },
		});
		for (const part of ['abc123', 'C1']) assert.ok(summary.includes(part), `summary lacks ${part}`);
	});

	test('should write the tokens and the time readable under a time header when it lists a case', () => {
		const summary = buildSummary({
			commit: 'abc123',
			cases: { C1: { pass: true, graders: { hiddenTests: true, scope: true }, tokens: 812345, timeMs: 319000, reviewRounds: 2 } },
		});
		const row = summaryRow(summary, 'C1');
		assert.equal(row.tokens, '812k');
		assert.equal(row.time, '5m 19s');
		assert.equal(row['time (ms)'], undefined);
	});

	test('should write no pillar table when no baseline is given', () => {
		const summary = buildSummary({
			commit: 'abc123',
			cases: { C1: { pass: true, graders: { hiddenTests: true, scope: true }, tokens: 1500, timeMs: 2500, reviewRounds: 2 } },
		});
		assert.doesNotMatch(summary, /tokens diff|time diff|rounds diff/);
		assert.doesNotMatch(summary, /No regression\./);
	});
});

describe('buildSummary without baseline', () => {
	test('should write the no baseline line when baseline is undefined', () => {
		const summary = buildSummary({
			commit: 'abc123',
			cases: { C1: { pass: true, graders: { hiddenTests: true, scope: true }, tokens: 10, timeMs: 1, reviewRounds: 1 } },
		});
		assert.ok(summary.split('\n').includes('No baseline: no comparison'));
	});
});

describe('buildSummary by kind', () => {
	const taskCase = { pass: true, graders: { hiddenTests: true, scope: true }, tokens: 1500, timeMs: 2500, reviewRounds: 2, passing: 1, reps: 1 };
	const setupCase = { pass: false, graders: { hiddenTests: false }, tokens: null, timeMs: null, reviewRounds: null, passing: 0, reps: 1 };
	const noData = { ratio: null, low: null, high: null, verdict: 'no data' };
	const pillars = {
		quality: { verdict: 'no change detected', worse: [], better: [] },
		tokens: noData,
		cost: noData,
		time: noData,
		code: { verdict: 'no data', worse: [], better: [], notCounted: [], noJudge: 0 },
	};
	const comparisonOf = (caseId) => ({ cases: { [caseId]: { baseline: true, tokensRatio: null, timeRatio: null } }, pillars });

	test('should write one section per kind of the run in KINDS order when the kinds are given in another order', () => {
		const summary = buildSummaryRaw({
			commit: 'abc123',
			kinds: { setup: { cases: { C6: setupCase } }, task: { cases: { C1: taskCase } } },
		});
		const lines = summary.split('\n');
		assert.ok(lines.includes('## task'), summary);
		assert.ok(lines.includes('## setup'), summary);
		assert.ok(lines.indexOf('## task') < lines.indexOf('## setup'));
	});

	test('should list each case only in the section of its kind when the run has both kinds', () => {
		const summary = buildSummaryRaw({
			commit: 'abc123',
			kinds: { task: { cases: { C1: taskCase } }, setup: { cases: { C6: setupCase } } },
		});
		assert.equal(summaryRow(sectionOf(summary, 'task'), 'C1').result, 'pass');
		assert.equal(summaryRow(sectionOf(summary, 'setup'), 'C6').result, 'fail');
		assert.doesNotMatch(sectionOf(summary, 'task'), /\| C6 \|/);
		assert.doesNotMatch(sectionOf(summary, 'setup'), /\| C1 \|/);
	});

	test('should write no section for a kind the run has no cases of', () => {
		const summary = buildSummaryRaw({ commit: 'abc123', kinds: { setup: { cases: { C6: setupCase } } } });
		assert.equal(sectionOf(summary, 'task'), undefined);
		assert.ok(sectionOf(summary, 'setup').includes('C6'));
	});

	test('should write the baseline line and the pillar table of each kind in its own section when only task has a baseline', () => {
		const summary = buildSummaryRaw({
			commit: 'abc123',
			kinds: {
				task: { baseline: 'run-a', cases: { C1: taskCase }, comparison: comparisonOf('C1') },
				setup: { cases: { C6: setupCase } },
			},
		});
		const task = sectionOf(summary, 'task');
		const setup = sectionOf(summary, 'setup');
		assert.ok(task.split('\n').includes('Baseline: run-a'), task);
		assert.match(task, /\| quality \|/);
		assert.ok(setup.split('\n').includes('No baseline: no comparison'), setup);
		assert.doesNotMatch(setup, /Baseline:/);
		assert.doesNotMatch(setup, /\| quality \|/);
	});

	test('should write the baseline of setup and its no data pillars in the setup section when setup has its own baseline', () => {
		const summary = buildSummaryRaw({
			commit: 'abc123',
			kinds: {
				task: { baseline: 'run-a', cases: { C1: taskCase }, comparison: comparisonOf('C1') },
				setup: { baseline: 'run-b', cases: { C6: setupCase }, comparison: comparisonOf('C6') },
			},
		});
		const setup = sectionOf(summary, 'setup');
		assert.ok(setup.split('\n').includes('Baseline: run-b'), setup);
		assert.ok(!sectionOf(summary, 'task').includes('run-b'));
		for (const pillar of ['tokens', 'est. cost', 'time']) assert.match(setup, new RegExp(`\\| ${pillar} \\| no data \\|`));
	});

	test('should write the expectation line with the overall verdict in the header before the first section when it is declared', () => {
		const summary = buildSummaryRaw({
			commit: 'abc123',
			model: 'model-a',
			expectation: parseExpectation('quality same'),
			overall: 'meets',
			kinds: { task: { cases: { C1: taskCase } }, setup: { cases: { C6: setupCase } } },
		});
		const lines = summary.split('\n');
		const expectation = lines.indexOf('Expectation: quality same — meets');
		assert.notEqual(expectation, -1, summary);
		assert.ok(expectation < lines.indexOf('## task'));
		assert.ok(lines[2].startsWith('Model: model-a'), summary);
	});
});

describe('buildSummary process columns', () => {
	const processed = {
		pass: false,
		graders: { hiddenTests: true, scope: true, process: false },
		tokens: 10,
		timeMs: 1,
		reviewRounds: 1,
		processFailures: ['P5', 'P7'],
		checks: { P1: { passed: 3, total: 3 }, P5: { passed: 1, total: 3 }, P7: { passed: 0, total: 3 } },
		counters: VALID_COUNTERS,
	};

	test('should show the failed checks and the counter medians when the case has process data', () => {
		const row = summaryRow(buildSummary({ commit: 'abc123', cases: { C1: processed } }), 'C1');
		assert.ok(row['failed checks'].includes('P5'));
		assert.ok(row['failed checks'].includes('P7'));
		assert.ok(row.counters.includes('fixRounds=1'));
		assert.ok(row.counters.includes('doubts=5'));
		assert.ok(row.counters.includes('agents=—'));
	});

	test('should show the measured agents median in the counters column when the case measured it', () => {
		const row = summaryRow(buildSummary({ commit: 'abc123', cases: { C1: { ...processed, counters: { ...VALID_COUNTERS, agents: 6 } } } }), 'C1');
		assert.ok(row.counters.includes('agents=6'));
	});

	test('should show a dash in both columns when no check failed and there are no counters', () => {
		const row = summaryRow(
			buildSummary({
				commit: 'abc123',
				cases: { C1: { ...processed, pass: true, processFailures: [], checks: { P1: { passed: 3, total: 3 } }, counters: undefined } },
			}),
			'C1',
		);
		assert.equal(row['failed checks'], '-');
		assert.equal(row.counters, '-');
	});

	test('should not have a process failures column when the summary is built', () => {
		const row = summaryRow(buildSummary({ commit: 'abc123', cases: { C1: processed } }), 'C1');
		assert.equal('process failures' in row, false);
	});
});

describe('buildSummary by role and by phase', () => {
	const done = { pass: true, graders: { hiddenTests: true, scope: true }, tokens: 10, timeMs: 1, reviewRounds: 1 };
	const at = (minutes, seconds = 0) => `2026-01-01T00:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}Z`;
	const linesOf = (summary) => summary.split('\n');
	const sectionLines = (summary, title) => {
		const lines = linesOf(summary);
		const start = lines.indexOf(title);
		const next = lines.findIndex((line, index) => index > start && line.startsWith('## '));
		return lines.slice(start, next === -1 ? undefined : next);
	};
	const firstBlock = () =>
		measuredMetrics(
			[
				roleRow('orchestrator', 'sonnet', 1_000_000, 100_000),
				roleRow('reviewer', 'opus', 500_000),
				roleRow('verify-runner', 'haiku', 100_000),
				roleRow('scribe', 'mystery-model', 800_000),
			],
			{ plan: [at(0), at(1)], implement: [at(1), at(6)], deliver: [at(6), null] },
		);
	const secondBlock = () => measuredMetrics([roleRow('orchestrator', 'sonnet', 1_000_000, 100_000)], { plan: [at(0), at(2)], deliver: [null, null] });
	const summaryWith = (blocks) => buildSummary({ commit: 'abc123', cases: { C1: done }, blocks });

	test('should not write the by role and by phase sections when no blocks are given', () => {
		const summary = buildSummary({ commit: 'abc123', cases: { C1: done } });
		assert.doesNotMatch(summary, /## By role/);
		assert.doesNotMatch(summary, /## By phase/);
	});

	test('should sum each role and model pair over the measured reps with readable tokens and the cost when blocks are given', () => {
		const lines = sectionLines(summaryWith([firstBlock(), secondBlock(), null]), '## By role');
		assert.ok(lines.includes('| role | model | tokens | est. cost (USD) |'));
		assert.ok(lines.includes('| orchestrator | sonnet | 2.20M | 6.00 |'));
		assert.ok(lines.includes('| reviewer | opus | 500k | 2.00 |'));
		assert.ok(lines.includes('| verify-runner | haiku | 100k | 0.01 |'));
	});

	test('should sort the roles by cost descending with the unpriced rows last and a dash for their cost when blocks are given', () => {
		const lines = sectionLines(summaryWith([firstBlock(), secondBlock()]), '## By role');
		const order = ['| orchestrator |', '| reviewer |', '| verify-runner |', '| scribe |'].map((prefix) =>
			lines.findIndex((line) => line.startsWith(prefix)),
		);
		assert.deepEqual(
			order,
			[...order].sort((left, right) => left - right),
		);
		assert.ok(order.every((index) => index > 0));
		assert.ok(lines.includes('| scribe | mystery-model | 800k | - |'));
	});

	test('should state the measured reps over the stored reps when blocks are given', () => {
		const summary = summaryWith([firstBlock(), secondBlock(), null]);
		assert.ok(linesOf(summary).includes('Measured reps: 2/3'));
	});

	test('should give the median of each finished phase with the number of reps in the plan order when blocks are given', () => {
		const lines = sectionLines(summaryWith([firstBlock(), secondBlock()]), '## By phase');
		assert.ok(lines.includes('| phase | median | reps |'));
		const rows = lines.filter((line) => /^\| (plan|implement|verify|review|deliver) \|/.test(line));
		assert.deepEqual(rows, ['| plan | 1m 30s | 2 |', '| implement | 5m 00s | 1 |']);
	});

	test('should write no measured reps in both sections when every block is null', () => {
		const summary = summaryWith([null, null]);
		assert.ok(sectionLines(summary, '## By role').includes('No measured reps.'));
		assert.ok(sectionLines(summary, '## By phase').includes('No measured reps.'));
	});
});

describe('formatTokens', () => {
	test('should show the plain integer when the count is under a thousand', () => {
		assert.equal(runModule.formatTokens(999), '999');
		assert.equal(runModule.formatTokens(0), '0');
	});

	test('should show thousands rounded when the count is under a million', () => {
		assert.equal(runModule.formatTokens(1000), '1k');
		assert.equal(runModule.formatTokens(812345), '812k');
	});

	test('should show millions with two decimals when the count is a million or more', () => {
		assert.equal(runModule.formatTokens(3281432), '3.28M');
	});

	test('should roll over to millions when rounding reaches a thousand thousands', () => {
		assert.equal(runModule.formatTokens(999500), '1.00M');
		assert.equal(runModule.formatTokens(999999), '1.00M');
	});

	test('should roll over to thousands when rounding reaches a thousand', () => {
		assert.equal(runModule.formatTokens(999.5), '1k');
	});

	test('should show a dash when the count is null or undefined', () => {
		assert.equal(runModule.formatTokens(null), '-');
		assert.equal(runModule.formatTokens(undefined), '-');
	});
});

describe('formatDuration', () => {
	test('should show only seconds when the duration is under a minute', () => {
		assert.equal(runModule.formatDuration(0), '0s');
		assert.equal(runModule.formatDuration(45000), '45s');
	});

	test('should pad the seconds to two digits when the duration is a minute or more', () => {
		assert.equal(runModule.formatDuration(60000), '1m 00s');
		assert.equal(runModule.formatDuration(319000), '5m 19s');
	});

	test('should show a dash when the duration is null or undefined', () => {
		assert.equal(runModule.formatDuration(null), '-');
		assert.equal(runModule.formatDuration(undefined), '-');
	});
});

describe('formatTerminalSummary', () => {
	const passing = {
		pass: true,
		graders: { hiddenTests: true, scope: true, 'no-disabled-tests': true, untouched: true, 'result-has-doubt': true },
		tokens: 1960000,
		timeMs: 217000,
		reviewRounds: 2,
		timedOut: 0,
		reps: 3,
	};
	const failing = { ...passing, pass: false, graders: { hiddenTests: false, scope: true, 'made-up-grader': false } };
	const timedOut = { ...passing, pass: false, timedOut: 1 };
	const base = { commit: 'abcdef1234567890', model: 'model-a', reps: 3 };
	const linesOf = (text) => text.split('\n');

	test('should print the short commit, the model and the repetitions in the header when it formats a run', () => {
		const text = runModule.formatTerminalSummary({ ...base, cases: { C1: passing } });
		const header = linesOf(text)[0];
		assert.ok(header.includes('abcdef1'));
		assert.ok(!header.includes('abcdef12'));
		assert.ok(header.includes('model-a'));
		assert.match(header, /\b3\b/);
	});

	test('should print one line per case with PASS, tokens, time and review rounds when the case passed', () => {
		const text = runModule.formatTerminalSummary({ ...base, cases: { C1: passing } });
		const line = linesOf(text).find((candidate) => candidate.includes('C1'));
		assert.ok(line.includes('PASS'));
		assert.ok(line.includes('1.96M'));
		assert.ok(line.includes('3m 37s'));
		assert.match(line, /\b2\b/);
	});

	test('should print the review rounds median with a comma decimal when the median is not an integer', () => {
		const text = runModule.formatTerminalSummary({ ...base, cases: { C1: { ...passing, reviewRounds: 1.5 } } });
		const line = linesOf(text).find((candidate) => candidate.includes('C1'));
		assert.ok(line.includes('1,5 rondas'));
		assert.ok(!line.includes('1.5'));
	});

	test('should print an integer review rounds median without decimals when the median is an integer', () => {
		const text = runModule.formatTerminalSummary({ ...base, cases: { C1: passing } });
		const line = linesOf(text).find((candidate) => candidate.includes('C1'));
		assert.ok(line.includes('2 rondas'));
	});

	test('should print FAIL and FAIL (timeout) when a case failed and when a case timed out', () => {
		const text = runModule.formatTerminalSummary({ ...base, cases: { C1: failing, C2: timedOut } });
		const lines = linesOf(text);
		assert.ok(lines.find((line) => line.includes('C1')).includes('FAIL'));
		assert.ok(lines.find((line) => line.includes('C2')).includes('FAIL (timeout)'));
		assert.ok(!lines.find((line) => line.includes('C1')).includes('(timeout)'));
	});

	test('should print one grader per line with its mark and readable name when the case has graders', () => {
		const text = runModule.formatTerminalSummary({
			...base,
			cases: { C1: { ...passing, pass: false, graders: { ...passing.graders, scope: false } } },
		});
		const lines = linesOf(text);
		const grader = (name) => lines.find((line) => line.includes(name));
		assert.match(grader('tests ocultos'), /✔/);
		assert.match(grader('alcance'), /✘/);
		assert.match(grader('sin tests desactivados'), /✔/);
		assert.match(grader('zonas intactas'), /✔/);
		assert.match(grader('duda en el resultado'), /✔/);
	});

	test('should print the design-reviewed grader as diseño revisado with its mark when the case has the trap', () => {
		const text = runModule.formatTerminalSummary({ ...base, cases: { C11: { ...passing, graders: { 'design-reviewed': true } } } });
		const line = linesOf(text).find((candidate) => candidate.includes('diseño revisado'));
		assert.match(line ?? '', /✔/);
	});

	test('should print the mutation grader as los tests detectan mutantes with a failure mark when it failed', () => {
		const text = runModule.formatTerminalSummary({
			...base,
			cases: { C1: { ...passing, pass: false, graders: { ...passing.graders, mutation: false } } },
		});
		const line = linesOf(text).find((candidate) => candidate.includes('los tests detectan mutantes'));
		assert.match(line, /✘/);
	});

	test('should fall back to the grader id when the grader is unknown', () => {
		const text = runModule.formatTerminalSummary({ ...base, cases: { C1: failing } });
		const line = linesOf(text).find((candidate) => candidate.includes('made-up-grader'));
		assert.match(line, /✘/);
	});

	const efficiency = (ratio, verdict) => ({ ratio, low: ratio - 0.1, high: ratio + 0.1, verdict });
	const pillarsOf = (overrides = {}) => ({
		quality: { verdict: 'no change detected', worse: [], better: [] },
		tokens: efficiency(1, 'no change detected'),
		cost: efficiency(1, 'no change detected'),
		time: efficiency(1, 'no change detected'),
		code: { verdict: 'no change detected', worse: [], better: [], notCounted: [], noJudge: 0 },
		...overrides,
	});

	test('should print no Markdown table characters when it formats a run with a baseline', () => {
		const text = runModule.formatTerminalSummary({
			...base,
			baseline: 'def4567',
			cases: { C1: passing },
			pillars: pillarsOf(),
		});
		for (const line of linesOf(text)) {
			assert.ok(!line.trimStart().startsWith('|'), line);
			assert.ok(!line.includes('---'), line);
		}
	});

	test('should print the no-baseline line and never No regression when no baseline is given', () => {
		const text = runModule.formatTerminalSummary({ ...base, cases: { C1: passing } });
		assert.ok(linesOf(text).includes('Sin línea base: no hay comparación'));
		assert.doesNotMatch(text, /No regression/);
	});

	test('should print one Spanish verdict line per pillar and no per-case regression mark when a baseline is given', () => {
		const text = runModule.formatTerminalSummary({
			...base,
			baseline: 'def4567',
			cases: { C1: failing, C2: passing },
			pillars: pillarsOf({
				quality: { verdict: 'worse', worse: ['C1 2/3 vs 0/3'], better: [] },
				tokens: efficiency(1.12, 'worse'),
				time: efficiency(0.9, 'better'),
			}),
		});
		const lines = linesOf(text);
		assert.ok(
			lines.some((line) => line.startsWith('Calidad: peor')),
			text,
		);
		assert.ok(
			lines.some((line) => line.startsWith('Tokens: ') && line.includes('peor')),
			text,
		);
		assert.ok(
			lines.some((line) => line.startsWith('Coste: ') && line.includes('sin cambios detectados')),
			text,
		);
		assert.ok(
			lines.some((line) => line.startsWith('Tiempo: ') && line.includes('mejor')),
			text,
		);
		assert.doesNotMatch(text, /REGRESIÓN/);
		assert.doesNotMatch(text, /Sin línea base/);
	});

	test('should print the ratio of an efficiency pillar when the baseline is known', () => {
		const text = runModule.formatTerminalSummary({
			...base,
			baseline: 'def4567',
			cases: { C1: passing },
			pillars: pillarsOf({ tokens: efficiency(1.12, 'worse') }),
		});
		const line = linesOf(text).find((candidate) => candidate.startsWith('Tokens:'));
		assert.ok(line.includes('1.12'), line);
	});

	test('should print no data for a pillar when it has no ratio', () => {
		const text = runModule.formatTerminalSummary({
			...base,
			baseline: 'def4567',
			cases: { C1: { ...passing, pass: false, timedOut: 1, tokens: null, timeMs: null, reviewRounds: null } },
			pillars: pillarsOf({ time: { ratio: null, low: null, high: null, verdict: 'no data' } }),
		});
		const line = linesOf(text).find((candidate) => candidate.startsWith('Tiempo:'));
		assert.ok(line.includes('sin datos'), line);
		assert.doesNotMatch(line, /%/);
	});

	test('should print the overall expectation line after the pillar lines when it is given', () => {
		const text = runModule.formatTerminalSummary({
			...base,
			baseline: 'def4567',
			cases: { C1: passing },
			pillars: pillarsOf(),
			expectationText: 'Expectation: sin cambios — met',
		});
		const lines = linesOf(text).filter((line) => line !== '');
		assert.equal(lines.at(-1), 'Expectation: sin cambios — met');
		assert.ok(lines.findIndex((line) => line.startsWith('Tiempo:')) < lines.length - 1);
	});

	test('should print the failed process checks by label and the counters line when the process grader failed', () => {
		const text = runModule.formatTerminalSummary({
			...base,
			cases: {
				C1: {
					...passing,
					pass: false,
					graders: { ...passing.graders, process: false },
					processFailures: ['P5', 'P7'],
					counters: VALID_COUNTERS,
				},
			},
		});
		const lines = linesOf(text);
		const failed = lines.find((line) => line.includes('✘ proceso: '));
		assert.ok(failed.includes('tests de red fallan en red y pasan al final'), failed);
		assert.ok(failed.includes('verificación final en PASS'), failed);
		assert.ok(
			lines.some((line) => line.trim() === 'contadores: rondas de fix 1 · fallos de verificación 2 · sub-agentes — · decisiones 4 · dudas 5'),
			text,
		);
	});

	test('should print the agents count in the counters line when it was measured and — when it is null or missing', () => {
		const countersLine = (counters) =>
			linesOf(
				runModule.formatTerminalSummary({
					...base,
					cases: { C1: { ...passing, graders: { ...passing.graders, process: true }, processFailures: [], counters } },
				}),
			).find((line) => line.trim().startsWith('contadores:'));
		const { agents, ...withoutAgents } = VALID_COUNTERS;

		assert.equal(
			countersLine({ ...VALID_COUNTERS, agents: 7 }).trim(),
			'contadores: rondas de fix 1 · fallos de verificación 2 · sub-agentes 7 · decisiones 4 · dudas 5',
		);
		assert.match(countersLine({ ...VALID_COUNTERS, agents: 2.5 }), /sub-agentes 2,5 /);
		assert.match(countersLine(VALID_COUNTERS), /sub-agentes — /);
		assert.match(countersLine(withoutAgents), /sub-agentes — /);
	});

	test('should print a passing process mark when the process grader passed', () => {
		const text = runModule.formatTerminalSummary({
			...base,
			cases: { C1: { ...passing, graders: { ...passing.graders, process: true }, processFailures: [], counters: VALID_COUNTERS } },
		});
		assert.match(text, /✔ proceso$/m);
		assert.doesNotMatch(text, /✘ proceso/);
	});

	test('should print every labeled check name when the four process checks failed', () => {
		const ids = ['P2', 'P4', 'P5', 'P7'];
		const text = runModule.formatTerminalSummary({
			...base,
			cases: { C1: { ...passing, pass: false, graders: { process: false }, processFailures: ids, counters: VALID_COUNTERS } },
		});
		for (const label of ['final esperado', 'ronda de revisión', 'tests de red fallan en red y pasan al final', 'verificación final en PASS']) {
			assert.ok(text.includes(label), label);
		}
		for (const label of [
			'fases en orden',
			'final approved',
			'veredicto APPROVED',
			'commit de close',
			'lotes en done',
			'red antes de green y green no toca tests de red',
		]) {
			assert.ok(!text.includes(label), label);
		}
	});

	test('should use the singular for one repetition and one review round', () => {
		const text = runModule.formatTerminalSummary({ ...base, reps: 1, cases: { C1: { ...passing, reviewRounds: 1 } } });
		assert.ok(linesOf(text)[0].includes('1 repetición'));
		assert.ok(!linesOf(text)[0].includes('repeticiones'));
		const line = linesOf(text).find((candidate) => candidate.includes('C1'));
		assert.ok(line.includes('1 ronda de revisión'), line);
		assert.ok(!line.includes('rondas'), line);
	});

	test('should keep the plural for several repetitions and for a fractional review rounds median', () => {
		const text = runModule.formatTerminalSummary({ ...base, reps: 3, cases: { C1: { ...passing, reviewRounds: 1.5 } } });
		assert.ok(linesOf(text)[0].includes('3 repeticiones'));
		const line = linesOf(text).find((candidate) => candidate.includes('C1'));
		assert.ok(line.includes('1,5 rondas de revisión'), line);
	});

	describe('by kind', () => {
		const setupCase = { ...passing, graders: { hiddenTests: true }, tokens: null, timeMs: null, reviewRounds: null };
		const noData = { ratio: null, low: null, high: null, verdict: 'no data' };
		const setupPillars = pillarsOf({ tokens: noData, cost: noData, time: noData });
		const terminal = (kinds, extra = {}) => formatTerminalSummary({ ...base, kinds, ...extra });

		test('should print one section per kind of the run in KINDS order when the kinds are given in another order', () => {
			const lines = linesOf(terminal({ setup: { cases: { C6: setupCase } }, task: { cases: { C1: passing } } }));
			assert.ok(lines.includes('## task'), lines.join('\n'));
			assert.ok(lines.includes('## setup'), lines.join('\n'));
			assert.ok(lines.indexOf('## task') < lines.indexOf('## setup'));
		});

		test('should print each case in the section of its kind when the run has both kinds', () => {
			const text = terminal({ task: { cases: { C1: passing } }, setup: { cases: { C6: setupCase } } });
			assert.ok(sectionOf(text, 'task').includes('C1'));
			assert.ok(!sectionOf(text, 'task').includes('C6'));
			assert.ok(sectionOf(text, 'setup').includes('C6'));
			assert.ok(!sectionOf(text, 'setup').includes('C1'));
		});

		test('should print no section for a kind the run has no cases of', () => {
			const text = terminal({ setup: { cases: { C6: setupCase } } });
			assert.equal(sectionOf(text, 'task'), undefined);
		});

		test('should print the pillars of each kind with a baseline and the no-baseline line for the kind without one', () => {
			const text = terminal({
				task: { baseline: 'run-a', cases: { C1: passing }, pillars: pillarsOf() },
				setup: { cases: { C6: setupCase } },
			});
			assert.match(sectionOf(text, 'task'), /^Calidad: /m);
			assert.ok(!sectionOf(text, 'task').includes('Sin línea base'));
			assert.ok(sectionOf(text, 'setup').split('\n').includes('Sin línea base: no hay comparación'));
			assert.doesNotMatch(sectionOf(text, 'setup'), /^Calidad: /m);
		});

		test('should print the setup pillars with sin datos for tokens, cost and time when setup has a baseline', () => {
			const text = terminal({ setup: { baseline: 'run-b', cases: { C6: setupCase }, pillars: setupPillars } });
			const section = sectionOf(text, 'setup');
			for (const label of ['Tokens', 'Coste', 'Tiempo']) {
				const line = section.split('\n').find((candidate) => candidate.startsWith(`${label}:`));
				assert.ok(line.includes('sin datos'), line);
			}
		});

		test('should print the expectation line last when the run has both kinds', () => {
			const text = terminal(
				{ task: { cases: { C1: passing } }, setup: { cases: { C6: setupCase } } },
				{ expectationText: 'Expectation: quality same — meets' },
			);
			assert.equal(
				linesOf(text)
					.filter((line) => line !== '')
					.at(-1),
				'Expectation: quality same — meets',
			);
		});
	});
});

describe('selectGenericSources project sources', () => {
	test('should exclude the package binding and instructions when the list holds them', () => {
		const selected = selectGenericSources(['harness/instructions.md', 'harness/project.yaml', 'roles/orchestrator.md'], PUBLISHED);
		assert.deepEqual(selected, ['roles/orchestrator.md']);
	});

	test('should take the package sources except evals when the list holds both', () => {
		const selected = selectGenericSources(['scripts/build.mjs', 'scripts/context/ctx.mjs', 'evals/run.mjs', 'evals/run.test.mjs'], PUBLISHED);
		assert.deepEqual([...selected].sort(), ['scripts/build.mjs', 'scripts/context/ctx.mjs']);
	});
});

describe('timed-out reps in the aggregate', () => {
	const done = { pass: true, tokens: 100, timeMs: 10, reviewRounds: 1, graders: { hiddenTests: true } };
	const killed = { pass: false, timedOut: true, tokens: 0, timeMs: 3600000, reviewRounds: 0, graders: { hiddenTests: true } };

	test('should leave the timed-out rep out of the token, time and round medians when one rep timed out', () => {
		const aggregate = aggregateCase([done, killed, { ...done, tokens: 300, timeMs: 30, reviewRounds: 3 }]);
		assert.equal(aggregate.tokens, 200);
		assert.equal(aggregate.timeMs, 20);
		assert.equal(aggregate.reviewRounds, 2);
	});

	test('should return null medians when every rep timed out', () => {
		const aggregate = aggregateCase([killed, killed]);
		assert.equal(aggregate.tokens, null);
		assert.equal(aggregate.timeMs, null);
		assert.equal(aggregate.reviewRounds, null);
		assert.equal(aggregate.timedOut, 2);
	});

	test('should fail every check of a timed-out rep and keep it out of the efficiency medians when it is aggregated', () => {
		const spec = { allowedPaths: ['src/'], traps: [{ type: 'untouched', paths: ['README.md'] }], grade: PASS_COMMAND };
		const checks = checksOf({ ...killed, mutation: null }, spec);
		const ids = checkIdsOf(spec);
		assert.ok(ids.length > 0);
		for (const id of ids) assert.equal(checks[id], false, id);
		assert.equal(aggregateCase([killed]).tokens, null);
	});

	test('should fail the case and count the timed-out reps when one rep timed out', () => {
		const aggregate = aggregateCase([done, killed]);
		assert.equal(aggregate.pass, false);
		assert.equal(aggregate.timedOut, 1);
	});

	test('should mark the timeout in the summary when a case has a timed-out rep', () => {
		const summary = buildSummary({
			commit: 'abc123',
			cases: { C1: { ...done, pass: false, timedOut: 1, reps: 2 } },
		});
		assert.match(summary, /timeout|timed out/i);
	});

	test('should keep a stored result without state in the medians and count it as complete when it has no timedOut', () => {
		const aggregate = aggregateCase([done, { ...done, tokens: 300 }]);
		assert.equal(aggregate.tokens, 200);
		assert.deepEqual(aggregate.states, ['complete', 'complete']);
		assert.equal(aggregate.incomplete, 0);
	});

	test('should leave a complete rep without tokens or time out of the medians when another rep has them', () => {
		const aggregate = aggregateCase([
			{ ...done, tokens: 900_000, timeMs: 600_000 },
			{ ...done, tokens: null, timeMs: null },
		]);
		assert.equal(aggregate.tokens, 900_000);
		assert.equal(aggregate.timeMs, 600_000);
	});

	test('should count a stored result without state as timeout when it has timedOut', () => {
		assert.deepEqual(aggregateCase([done, killed]).states, ['complete', 'timeout']);
	});

	test('should leave incomplete and error reps out of the medians and count them when states differ', () => {
		const incomplete = { ...done, pass: false, state: 'incomplete', tokens: 9000, timeMs: 9000, reviewRounds: 9 };
		const errored = { ...done, pass: false, state: 'error', error: 'boom', tokens: 9000, timeMs: 9000, reviewRounds: 9 };
		const aggregate = aggregateCase([
			{ ...done, state: 'complete' },
			incomplete,
			errored,
			{ ...done, state: 'complete', tokens: 300, timeMs: 30, reviewRounds: 3 },
		]);
		assert.equal(aggregate.tokens, 200);
		assert.equal(aggregate.timeMs, 20);
		assert.equal(aggregate.reviewRounds, 2);
		assert.equal(aggregate.incomplete, 1);
		assert.deepEqual(aggregate.states, ['complete', 'incomplete', 'error', 'complete']);
		assert.equal(aggregate.pass, false);
	});

	test('should mark the incomplete state and each repetition state in the summary when a rep is incomplete', () => {
		const summary = buildSummary({
			commit: 'abc123',
			cases: { C1: { ...done, pass: false, timedOut: 0, incomplete: 1, states: ['complete', 'incomplete'], reps: 2 } },
		});
		assert.equal(summaryRow(summary, 'C1').result, 'fail (incomplete)');
		assert.match(summary, /complete, incomplete/);
	});

	test('should mark the timeout and each repetition state in the summary when a rep timed out', () => {
		const summary = buildSummary({
			commit: 'abc123',
			cases: { C1: { ...done, pass: false, timedOut: 1, incomplete: 0, states: ['complete', 'timeout'], reps: 2 } },
		});
		assert.equal(summaryRow(summary, 'C1').result, 'fail (timeout)');
		assert.match(summary, /complete, timeout/);
	});

	test('should print FAIL (incomplete) and the state of each repetition in the terminal summary when a rep is incomplete', () => {
		const text = runModule.formatTerminalSummary({
			commit: 'abcdef1234567890',
			model: 'model-a',
			reps: 2,
			cases: { C1: { ...done, pass: false, timedOut: 0, incomplete: 1, states: ['complete', 'incomplete'], reps: 2 } },
		});
		assert.ok(
			text
				.split('\n')
				.find((line) => line.includes('C1'))
				.includes('FAIL (incomplete)'),
		);
		assert.match(text, /complete, incomplete/);
	});

	test('should not mark a timeout in the summary when no rep timed out', () => {
		const summary = buildSummary({
			commit: 'abc123',
			cases: { C1: { ...done, timedOut: 0, reps: 2 } },
		});
		assert.doesNotMatch(summary, /timeout|timed out/i);
	});
});

describe('prepareWorkdir', () => {
	const fixtureDir = resolve(dirname(fileURLToPath(import.meta.url)), 'fixture');
	const noop = () => {};

	function prepare() {
		const caseDir = createCaseDir('node hidden-tests/check.mjs');
		const prepared = runModule.prepareWorkdir({ commit: 'HEAD', caseId: 'C1', caseDir, install: noop, build: noop });
		roots.push(prepared.workdir);
		return prepared;
	}

	test('should keep the fixture project files when the generic sources are extracted over it', () => {
		const { workdir } = prepare();
		for (const file of ['harness/project.yaml', 'harness/instructions.md', 'harness/rules/backend.md']) {
			assert.equal(readFileSync(join(workdir, file), 'utf8'), readFileSync(join(fixtureDir, file), 'utf8'), file);
		}
	});

	test('should extract the generic harness sources and scripts when the commit holds them', () => {
		const { workdir } = prepare();
		for (const file of ['agent-factory/roles.yaml', 'agent-factory/scripts/build.ts', 'agent-factory/skills/task/SKILL.md']) {
			assert.equal(existsSync(join(workdir, file)), true, file);
		}
	});

	test('should leave out the eval runner when the commit holds agent-factory/evals', () => {
		const { workdir } = prepare();
		assert.equal(existsSync(join(workdir, 'agent-factory/evals/run.mjs')), false);
	});

	test('should extract the package skills and leave out the package binding and its generated outputs', () => {
		const { workdir } = prepare();
		assert.equal(existsSync(join(workdir, 'agent-factory/skills/explore/SKILL.md')), true);
		assert.equal(existsSync(join(workdir, 'agent-factory/harness')), false);
		assert.equal(existsSync(join(workdir, 'agent-factory/.agent-factory')), false);
	});

	const workdirFiles = (workdir) =>
		filesUnder(workdir)
			.map((path) => path.slice(workdir.length + 1))
			.filter((path) => !path.startsWith('.git/'));

	const caseTitles = () =>
		readdirSync(join(EVAL_DIR, 'cases')).flatMap((caseId) => {
			const [, title] = readFileSync(join(EVAL_DIR, 'cases', caseId, 'task.md'), 'utf8').match(/^# (.+)$/m) ?? [];
			return title ? [title] : [];
		});

	test('should hold no case task title outside tasks/ when the workdir is prepared', () => {
		const { workdir } = prepare();
		const titles = caseTitles();
		const holders = workdirFiles(workdir)
			.filter((path) => !path.startsWith('tasks/'))
			.filter((path) => {
				const text = readFileSync(join(workdir, path), 'utf8');
				return titles.some((title) => text.includes(title));
			});
		assert.ok(titles.length > 0);
		assert.deepEqual(holders, []);
	});

	test('should hold only reference.md in agent-factory/docs when the workdir is prepared', () => {
		const { workdir } = prepare();
		assert.deepEqual(readdirSync(join(workdir, 'agent-factory/docs')), ['reference.md']);
	});

	test('should hold no package test under agent-factory when the workdir is prepared', () => {
		const { workdir } = prepare();
		const tests = workdirFiles(workdir).filter((path) => path.startsWith('agent-factory/') && path.endsWith('.test.mjs'));
		assert.deepEqual(tests, []);
	});

	test('should write the case task to tasks/EVAL-<n>.md when the case id has a number', () => {
		const { workdir } = prepare();
		assert.equal(readFileSync(join(workdir, 'tasks/EVAL-1.md'), 'utf8'), 'Fix sum.\n');
	});

	test('should create no local origin repository when it prepares the workdir', () => {
		const prepared = prepare();
		assert.equal('origin' in prepared, false);
		assert.equal(existsSync(`${prepared.workdir}-origin.git`), false);
		assert.equal(git(prepared.workdir, 'remote').trim(), '');
	});

	test('should set the local git identity in the workdir when it prepares it', () => {
		const { workdir } = prepare();
		assert.equal(git(workdir, 'config', '--local', 'user.name').trim(), 'harness-eval');
		assert.equal(git(workdir, 'config', '--local', 'user.email').trim(), 'harness-eval@example.com');
	});

	test('should run the install and build steps in the workdir when they are given', () => {
		const calls = [];
		const caseDir = createCaseDir('node hidden-tests/check.mjs');
		const prepared = runModule.prepareWorkdir({
			commit: 'HEAD',
			caseId: 'C1',
			caseDir,
			install: (workdir) => calls.push(['install', workdir]),
			build: (workdir) => calls.push(['build', workdir]),
		});
		roots.push(prepared.workdir);
		assert.deepEqual(calls, [
			['install', prepared.workdir],
			['build', prepared.workdir],
		]);
	});

	test('should give the workdir the generated hooks and the review script when the default build runs', () => {
		const caseDir = createCaseDir('node hidden-tests/check.mjs');
		const prepared = runModule.prepareWorkdir({ commit: 'HEAD', caseId: 'C1', caseDir, install: noop });
		roots.push(prepared.workdir);
		assert.equal(existsSync(join(prepared.workdir, '.agent-factory/bin/hooks/danger-guard.mjs')), true);
		assert.equal(existsSync(join(prepared.workdir, '.agent-factory/core/hooks')), false);
		assert.equal(existsSync(join(prepared.workdir, '.agent-factory/bin/review-consolidate.mjs')), true);
	});

	test('should return a workdir without symlink components when the temp dir is a symlink', () => {
		const real = tempDir('eval-run-real-tmp-');
		const parent = tempDir('eval-run-link-parent-');
		const link = join(parent, 'tmp-link');
		symlinkSync(real, link);
		const previous = process.env.TMPDIR;
		process.env.TMPDIR = link;
		try {
			const caseDir = createCaseDir('node hidden-tests/check.mjs');
			const prepared = runModule.prepareWorkdir({ commit: 'HEAD', caseId: 'C1', caseDir, install: noop, build: noop });
			roots.push(prepared.workdir);
			assert.equal(prepared.workdir, realpathSync(prepared.workdir));
		} finally {
			if (previous === undefined) delete process.env.TMPDIR;
			else process.env.TMPDIR = previous;
		}
	});
});

const PACKAGE_ROOT = resolve(EVAL_DIR, '..');
const noop = () => {};
const RUN_METRICS_COMMENT = `<!-- run-metrics ${JSON.stringify({ v: 5, tokens: { total: { input: 10, output: 20, cacheRead: 30, cacheCreation: 40 } } })} -->`;
const REP_METRICS = `# run metrics\n${RUN_METRICS_COMMENT}\n`;
const HIDDEN_TESTS_SCRIPT = `node -e "const fs = require('node:fs'); process.exit(fs.existsSync('hidden-tests/formatPrice.test.ts') && fs.existsSync('packages/shared/src/formatPrice.mjs') ? 0 : 1)"`;

function bareRepo() {
	const root = tempDir('eval-repo-bare-');
	git(root, 'init', '-q', '--bare', '-b', 'main');
	return root;
}

function silenceStdout() {
	const stdout = mock.method(process.stdout, 'write', () => true);
	return {
		printed: () => stdout.mock.calls.map((call) => String(call.arguments[0])).join(''),
		restore: () => stdout.mock.restore(),
	};
}

async function withSilencedStdout(body) {
	const out = silenceStdout();
	try {
		await body();
		return out.printed();
	} finally {
		out.restore();
	}
}

const softGit = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8' }).stdout.trim();
const remoteFile = (bare, ref, file) => spawnSync('git', ['show', `${ref}:${file}`], { cwd: bare, encoding: 'utf8' }).stdout;
const remoteFiles = (bare, ref) =>
	spawnSync('git', ['ls-tree', '-r', '--name-only', ref], { cwd: bare, encoding: 'utf8' })
		.stdout.split('\n')
		.filter((file) => file !== '');
const hasRemoteBranch = (bare, branch) => git(bare, 'branch', '--list', branch).trim() !== '';

function pushToMain(bare, files) {
	const work = tempDir('eval-main-');
	git(work, 'init', '-q', '-b', 'main');
	git(work, 'remote', 'add', 'origin', bare);
	if (hasRemoteBranch(bare, 'main')) git(work, 'pull', '-q', 'origin', 'main');
	for (const [file, content] of Object.entries(files)) write(work, file, content);
	git(work, 'add', '-A');
	git(work, 'commit', '-q', '-m', 'test: stage main');
	git(work, 'push', '-q', 'origin', 'main');
}

function readPlan(bare) {
	const files = remoteFiles(bare, 'main').filter((file) => /^runs\/[^/]+\/plan\.json$/.test(file));
	if (files.length !== 1) return { runId: undefined, plan: {} };
	return { runId: files[0].split('/')[1], plan: JSON.parse(remoteFile(bare, 'main', files[0])) };
}

function planEntries(plan) {
	return Object.values(plan).find((value) => Array.isArray(value) && value.length > 0 && typeof value[0] === 'object' && 'branch' in value[0]) ?? [];
}

describe('prepareRun', () => {
	const prepared = {};
	const prepareArgs = (bare, ...rest) => ['prepare', '--commit', 'HEAD', '--repo', bare, ...rest];
	const branchOf = (runId, caseId, rep) => `run/${runId}/${caseId}/rep-${rep}`;

	let sharedRun;
	const prepareShared = () => {
		sharedRun ??= (async () => {
			const bare = bareRepo();
			prepared.bare = bare;
			prepared.commit = git(PACKAGE_ROOT, 'rev-parse', '--short=12', 'HEAD').trim();
			prepared.printed = await withSilencedStdout(() =>
				main(prepareArgs(bare, '--cases', 'C1,C4', '--reps', '2', '--model', 'model-x'), { install: noop, build: noop }),
			);
			Object.assign(prepared, readPlan(bare));
		})();
		return sharedRun;
	};
	const standInHarness = (workdir) => {
		write(workdir, 'CLAUDE.md', 'generated\n');
		write(workdir, '.claude/settings.json', '{}\n');
	};
	const cloneBranch = (bare, branch) => {
		const dir = tempDir('eval-rep-clone-');
		git(dir, 'clone', '-q', '--branch', branch, bare, '.');
		return dir;
	};

	test('should write an Eval-Branch trailer naming the rep branch in the eval base commit when it prepares a run', async () => {
		await prepareShared();
		for (const caseId of ['C1', 'C4']) {
			for (const rep of [1, 2]) {
				const branch = branchOf(prepared.runId, caseId, rep);
				const trailer = softGit(prepared.bare, 'log', '-1', '--format=%(trailers:key=Eval-Branch,valueonly)', branch);
				assert.equal(trailer, branch);
				assert.equal(softGit(prepared.bare, 'log', '-1', '--format=%s', branch), `eval base ${caseId}`);
			}
		}
	});

	test('should leave every rep branch descending from the main that holds the fixture with harness when it prepares a run', async () => {
		await prepareShared();
		const mainTip = softGit(prepared.bare, 'rev-parse', 'main');
		for (const caseId of ['C1', 'C4']) {
			for (const rep of [1, 2]) {
				const branch = branchOf(prepared.runId, caseId, rep);
				assert.equal(softGit(prepared.bare, 'merge-base', 'main', branch), mainTip, branch);
				assert.equal(softGit(prepared.bare, 'rev-list', '--count', `main..${branch}`), '1', branch);
			}
		}
		assert.equal(remoteFiles(prepared.bare, 'main').includes('harness/project.yaml'), true);
		assert.equal(remoteFiles(prepared.bare, 'main').includes('agent-factory/roles.yaml'), true);
	});

	test('should let the stale-harness check pass in a clone of a rep branch when main holds the generated harness', async () => {
		const bare = bareRepo();
		await withSilencedStdout(() =>
			main(prepareArgs(bare, '--cases', 'C1', '--reps', '1', '--model', 'model-x'), { install: noop, build: standInHarness }),
		);
		const { runId } = readPlan(bare);
		assert.equal(hasRemoteBranch(bare, branchOf(runId, 'C1', 1)), true);
		const dir = cloneBranch(bare, branchOf(runId, 'C1', 1));
		git(dir, 'fetch', '-q', '--no-tags', 'origin', 'main');
		assert.doesNotThrow(() => git(dir, 'merge-base', 'HEAD', 'origin/main'));
		const diff = spawnSync('git', ['diff', '--quiet', 'HEAD', 'origin/main', '--', '.claude', '.codex', 'CLAUDE.md', 'AGENTS.md'], { cwd: dir });
		assert.equal(diff.status, 0);
		assert.equal(readFileSync(join(dir, 'CLAUDE.md'), 'utf8'), 'generated\n');
	});

	test('should keep the runs and results of main and add the plan of the run when the repo already holds them', async () => {
		const bare = bareRepo();
		pushToMain(bare, { 'results/old-run/summary.md': 'old summary\n', 'runs/old-run/plan.json': '{}\n' });
		await withSilencedStdout(() =>
			main(prepareArgs(bare, '--cases', 'C1', '--reps', '1', '--model', 'model-x'), { install: noop, build: standInHarness }),
		);
		const files = remoteFiles(bare, 'main');
		assert.equal(remoteFile(bare, 'main', 'results/old-run/summary.md'), 'old summary\n');
		assert.equal(remoteFile(bare, 'main', 'runs/old-run/plan.json'), '{}\n');
		assert.equal(files.filter((file) => /^runs\/[^/]+\/plan\.json$/.test(file)).length, 2);
		assert.equal(files.includes('CLAUDE.md'), true);
		assert.equal(files.includes('harness/project.yaml'), true);
	});

	test('should leave the results and runs of main out of the rep branches when the repo already holds them', async () => {
		const bare = bareRepo();
		pushToMain(bare, { 'results/old-run/summary.md': 'old summary\n', 'runs/old-run/plan.json': '{}\n' });
		await withSilencedStdout(() =>
			main(prepareArgs(bare, '--cases', 'C1', '--reps', '1', '--model', 'model-x'), { install: noop, build: standInHarness }),
		);
		const runId = remoteFiles(bare, 'main')
			.map((file) => /^runs\/([^/]+)\/plan\.json$/.exec(file)?.[1])
			.find((id) => id !== undefined && id !== 'old-run');
		const branchFiles = remoteFiles(bare, branchOf(runId, 'C1', 1));
		assert.deepEqual(
			branchFiles.filter((file) => file.startsWith('results/') || file.startsWith('runs/')),
			[],
		);
		assert.equal(branchFiles.includes('CLAUDE.md'), true);
		assert.equal(remoteFile(bare, 'main', 'results/old-run/summary.md'), 'old summary\n');
		assert.equal(remoteFile(bare, 'main', 'runs/old-run/plan.json'), '{}\n');
	});

	test('should leave no .agents path in the extracted core of the branch when the commit holds repository own agent skills', async () => {
		await prepareShared();
		const files = remoteFiles(prepared.bare, branchOf(prepared.runId, 'C1', 1));
		assert.equal(
			files.some((file) => file.startsWith('agent-factory/.agents/')),
			false,
		);
		assert.equal(
			files.some((file) => file.startsWith('.agents/skills/')),
			true,
		);
	});

	test('should push one branch per case and rep named run/<id>/<caseId>/rep-<n> when it prepares a run', async () => {
		await prepareShared();
		for (const caseId of ['C1', 'C4']) {
			for (const rep of [1, 2]) assert.equal(hasRemoteBranch(prepared.bare, branchOf(prepared.runId, caseId, rep)), true, `${caseId} rep-${rep}`);
		}
		assert.equal(hasRemoteBranch(prepared.bare, branchOf(prepared.runId, 'C1', 3)), false);
		assert.equal(hasRemoteBranch(prepared.bare, branchOf(prepared.runId, 'C2', 1)), false);
	});

	test('should leave the eval base commit of the case at the tip of every branch when it prepares a run', async () => {
		await prepareShared();
		for (const caseId of ['C1', 'C4']) {
			assert.equal(softGit(prepared.bare, 'log', '-1', '--format=%s', branchOf(prepared.runId, caseId, 1)), `eval base ${caseId}`);
		}
	});

	test('should commit the fixture with harness below the eval base commit when it prepares a run', async () => {
		await prepareShared();
		const subjects = softGit(prepared.bare, 'log', '--format=%s', branchOf(prepared.runId, 'C1', 2));
		assert.match(subjects, /^eval base C1$/m);
		assert.match(subjects, /^fixture with harness$/m);
	});

	test('should never put hidden-tests in a branch when the case has hidden tests', async () => {
		await prepareShared();
		for (const caseId of ['C1', 'C4']) {
			const files = remoteFiles(prepared.bare, branchOf(prepared.runId, caseId, 1));
			assert.equal(files.includes(`tasks/EVAL-${caseId.slice(1)}.md`), true);
			assert.equal(
				files.some((file) => file.startsWith('hidden-tests/')),
				false,
			);
		}
	});

	test('should write the case task and extract the core of the commit in the branch when it prepares a run', async () => {
		await prepareShared();
		const branch = branchOf(prepared.runId, 'C1', 1);
		assert.equal(remoteFile(prepared.bare, branch, 'tasks/EVAL-1.md'), readFileSync(join(EVAL_DIR, 'cases/C1/task.md'), 'utf8'));
		const files = remoteFiles(prepared.bare, branch);
		assert.equal(files.includes('agent-factory/roles.yaml'), true);
		assert.equal(files.includes('harness/project.yaml'), true);
	});

	test('should apply the case seed in the eval base commit when the case has one', async () => {
		await prepareShared();
		const seeded = 'apps/api/src/application/applyDiscount.rounding.test.ts';
		assert.equal(remoteFiles(prepared.bare, branchOf(prepared.runId, 'C4', 1)).includes(seeded), true);
		assert.equal(remoteFiles(prepared.bare, branchOf(prepared.runId, 'C1', 1)).includes(seeded), false);
	});

	test('should write runs/<id>/plan.json on main with the run fields when the repo was empty', async () => {
		await prepareShared();
		assert.match(prepared.runId, /^[0-9a-f]{12}-\d{14}$/);
		assert.equal(prepared.runId.startsWith(prepared.commit), true);
		assert.equal(prepared.plan.runId, prepared.runId);
		assert.equal(prepared.plan.commit, prepared.commit);
		assert.equal(prepared.plan.model, 'model-x');
		assert.deepEqual(prepared.plan.cases, ['C1', 'C4']);
		assert.equal(prepared.plan.reps, 2);
	});

	test('should list one entry per rep with its case, rep number and branch in the plan when it prepares a run', async () => {
		await prepareShared();
		const entries = planEntries(prepared.plan);
		assert.deepEqual(
			entries.map(({ caseId, rep, branch }) => ({ caseId, rep, branch })),
			['C1', 'C4'].flatMap((caseId) => [1, 2].map((rep) => ({ caseId, rep, branch: branchOf(prepared.runId, caseId, rep) }))),
		);
	});

	test('should print the run id and every branch when it prepares a run', async () => {
		await prepareShared();
		assert.ok(prepared.printed.includes(prepared.runId));
		for (const caseId of ['C1', 'C4']) {
			for (const rep of [1, 2]) assert.ok(prepared.printed.includes(branchOf(prepared.runId, caseId, rep)));
		}
	});

	test('should print the matrix line with one entry per case and rep right after the run line when it prepares a run', async () => {
		await prepareShared();
		const lines = prepared.printed.split('\n');
		assert.equal(lines[0], `run ${prepared.runId}`);
		assert.equal(
			lines[1],
			'matrix {"include":[{"case":"C1","rep":1,"kind":"task"},{"case":"C1","rep":2,"kind":"task"},{"case":"C4","rep":1,"kind":"task"},{"case":"C4","rep":2,"kind":"task"}]}',
		);
	});

	const matrixOf = (printed) =>
		JSON.parse(
			printed
				.split('\n')
				.find((line) => line.startsWith('matrix '))
				.slice('matrix '.length),
		).include;
	const prepareKinds = (...flags) => {
		const bare = bareRepo();
		return withSilencedStdout(() => main(prepareArgs(bare, '--reps', '1', '--model', 'model-x', ...flags), { install: noop, build: noop })).then(
			(printed) => ({ bare, printed, entries: matrixOf(printed) }),
		);
	};

	test('should list every case, C6, C7 and C12 with kind setup, C13 with kind epic and the rest with kind task, in its matrix line when no --cases or --kinds is given', async () => {
		const { bare, entries } = await prepareKinds();
		const kindsByCase = Object.fromEntries(entries.map((entry) => [entry.case, entry.kind]));
		assert.deepEqual(kindsByCase, {
			C1: 'task',
			C2: 'task',
			C3: 'task',
			C4: 'task',
			C5: 'task',
			C6: 'setup',
			C7: 'setup',
			C8: 'task',
			C9: 'task',
			C10: 'task',
			C11: 'task',
			C12: 'setup',
			C13: 'epic',
		});
		for (const entry of entries) assert.deepEqual(Object.keys(entry).sort(), ['case', 'kind', 'rep']);
		const { runId } = readPlan(bare);
		for (const caseId of ['C6', 'C7', 'C8', 'C9', 'C10', 'C11', 'C12', 'C13'])
			assert.equal(hasRemoteBranch(bare, branchOf(runId, caseId, 1)), true, caseId);
	});

	test('should list only C13 with kind epic and seed its epic and subtask files when --kinds is epic', async () => {
		let prepared;
		await assert.doesNotReject(async () => {
			prepared = await prepareKinds('--kinds', 'epic');
		});
		assert.deepEqual(prepared.entries, [{ case: 'C13', rep: 1, kind: 'epic' }]);
		const { runId } = readPlan(prepared.bare);
		const files = remoteFiles(prepared.bare, branchOf(runId, 'C13', 1));
		for (const file of ['tasks/EVAL-13.md', 'tasks/EVAL-131.md', 'tasks/EVAL-132.md']) assert.ok(files.includes(file), file);
	});

	test('should list only C12, C6 and C7 with kind setup in its matrix line when --kinds is setup', async () => {
		const { bare, entries } = await prepareKinds('--kinds', 'setup');
		assert.deepEqual(entries, [
			{ case: 'C12', rep: 1, kind: 'setup' },
			{ case: 'C6', rep: 1, kind: 'setup' },
			{ case: 'C7', rep: 1, kind: 'setup' },
		]);
		const { runId, plan } = readPlan(bare);
		assert.deepEqual([...plan.cases].sort(), ['C12', 'C6', 'C7']);
		assert.equal(hasRemoteBranch(bare, branchOf(runId, 'C1', 1)), false);
	});

	test('should list no setup case in its matrix line when --kinds is task', async () => {
		const { entries } = await prepareKinds('--kinds', 'task');
		assert.deepEqual(
			entries.map((entry) => entry.case),
			['C1', 'C10', 'C11', 'C2', 'C3', 'C4', 'C5', 'C8', 'C9'],
		);
		for (const entry of entries) assert.equal(entry.kind, 'task');
	});

	test('should list every case when --kinds names every kind', async () => {
		let entries;
		await assert.doesNotReject(async () => {
			({ entries } = await prepareKinds('--kinds', 'task,setup,epic,review'));
		});
		assert.equal(entries.length, 25);
		assert.equal(entries.filter((entry) => entry.kind === 'review').length, 12);
		assert.equal(entries.filter((entry) => entry.kind === 'setup').length, 3);
		assert.equal(entries.filter((entry) => entry.kind === 'epic').length, 1);
	});

	test('should prepare the cases of --cases and ignore --kinds when both are given', async () => {
		const { entries } = await prepareKinds('--cases', 'C1', '--kinds', 'setup');
		assert.deepEqual(entries, [{ case: 'C1', rep: 1, kind: 'task' }]);
	});

	test('should print a prompts line with the text of each kind read from evals/prompts when it prepares a run', async () => {
		const { printed } = await prepareKinds('--cases', 'C1');
		const line = printed.split('\n').find((candidate) => candidate.startsWith('prompts '));
		assert.notEqual(line, undefined, printed);
		const prompts = JSON.parse(line.slice('prompts '.length));
		assert.deepEqual(Object.keys(prompts).sort(), ['epic', 'review', 'setup', 'task']);
		for (const kind of ['task', 'setup', 'epic', 'review'])
			assert.equal(prompts[kind].trim(), readFileSync(join(EVAL_DIR, 'prompts', `${kind}.txt`), 'utf8').trim(), kind);
	});

	test('should reject naming the unknown kind and the allowed kinds when --kinds has a misspelled kind', async () => {
		const bare = bareRepo();
		await assert.rejects(
			() => main(prepareArgs(bare, '--reps', '1', '--model', 'model-x', '--kinds', 'setpu'), { install: noop, build: noop }),
			(error) => ['setpu', 'task, setup'].every((part) => error.message.includes(part)),
		);
	});

	test('should trim the kinds and list C6, C7 and C12 when --kinds has a space after the comma', async () => {
		const { entries } = await prepareKinds('--kinds', 'task, setup');
		const cases = entries.map((entry) => entry.case);
		assert.ok(cases.includes('C12'), cases.join());
		assert.ok(cases.includes('C6'), cases.join());
		assert.ok(cases.includes('C7'), cases.join());
		assert.ok(cases.includes('C1'), cases.join());
	});

	test('should throw naming the case and the allowed kinds when the kind of a case is not known', async () => {
		const caseDir = join(EVAL_DIR, 'cases', 'CZ-bad-kind');
		write(caseDir, 'case.json', JSON.stringify({ kind: 'bogus', grade: PASS_COMMAND, traps: [] }));
		write(caseDir, 'task.md', 'x\n');
		write(caseDir, 'expected.md', 'x\n');
		try {
			const bare = bareRepo();
			await assert.rejects(
				() => main(prepareArgs(bare, '--cases', 'CZ-bad-kind', '--reps', '1', '--model', 'model-x'), { install: noop, build: noop }),
				(error) => ['CZ-bad-kind', 'bogus', 'task', 'setup'].every((part) => error.message.includes(part)),
			);
		} finally {
			rmSync(caseDir, { recursive: true, force: true });
		}
	});

	test('should keep the existing main and add the plan when the repo already has a main', async () => {
		const bare = bareRepo();
		pushToMain(bare, { 'README.md': 'eval repo\n' });
		await withSilencedStdout(() => main(prepareArgs(bare, '--cases', 'C1', '--reps', '1', '--model', 'model-x'), { install: noop, build: noop }));
		const { runId } = readPlan(bare);
		assert.equal(remoteFile(bare, 'main', 'README.md'), 'eval repo\n');
		assert.equal(hasRemoteBranch(bare, branchOf(runId, 'C1', 1)), true);
	});

	test('should default to 3 reps and the claude-sonnet-5-5 model when --reps and --model are missing', async () => {
		const bare = bareRepo();
		await withSilencedStdout(() => main(prepareArgs(bare, '--cases', 'C1'), { install: noop, build: noop }));
		const { runId, plan } = readPlan(bare);
		assert.equal(plan.model, 'claude-sonnet-5-5');
		assert.equal(plan.reps, 3);
		assert.equal(planEntries(plan).length, 3);
		assert.equal(hasRemoteBranch(bare, branchOf(runId, 'C1', 3)), true);
	});

	test('should prepare every case when --cases is missing', async () => {
		const bare = bareRepo();
		await withSilencedStdout(() => main(prepareArgs(bare, '--reps', '1'), { install: noop, build: noop }));
		const { runId, plan } = readPlan(bare);
		const caseIds = readdirSync(join(EVAL_DIR, 'cases'))
			.filter((caseId) => JSON.parse(readFileSync(join(EVAL_DIR, 'cases', caseId, 'case.json'), 'utf8')).kind !== 'review')
			.sort();
		assert.deepEqual([...(plan.cases ?? [])].sort(), caseIds);
		for (const caseId of caseIds) assert.equal(hasRemoteBranch(bare, branchOf(runId, caseId, 1)), true, caseId);
	});

	test('should build the run id from the 12-char commit and the UTC timestamp of now when it prepares a run', async () => {
		const bare = bareRepo();
		await withSilencedStdout(() =>
			prepareRun({
				commit: 'HEAD',
				caseIds: ['C1'],
				reps: 1,
				model: 'model-x',
				repo: bare,
				now: new Date('2026-03-04T05:06:07.890Z'),
				install: noop,
				build: noop,
			}),
		);
		const commit = git(PACKAGE_ROOT, 'rev-parse', '--short=12', 'HEAD').trim();
		const { runId } = readPlan(bare);
		assert.equal(runId, `${commit}-20260304050607`);
		assert.equal(hasRemoteBranch(bare, branchOf(runId, 'C1', 1)), true);
	});

	test('should fail and push nothing when --commit is missing', async () => {
		const bare = bareRepo();
		await assert.rejects(() => main(['prepare', '--repo', bare, '--cases', 'C1'], { install: noop, build: noop }), /--commit/);
		assert.equal(hasRemoteBranch(bare, 'main'), false);
	});

	test('should remove from main and from the rep branches the files of an earlier run tree when main already holds them', async () => {
		const bare = bareRepo();
		pushToMain(bare, {
			'.claude/agents/old.md': 'old agent\n',
			'stale/leftover.txt': 'stale\n',
			'old-root-file.txt': 'old\n',
			'README.md': 'eval repo\n',
			'results/old-run/summary.md': 'old summary\n',
			'runs/old-run/plan.json': '{}\n',
		});
		await withSilencedStdout(() =>
			main(prepareArgs(bare, '--cases', 'C1', '--reps', '2', '--model', 'model-x'), { install: noop, build: standInHarness }),
		);
		const runId = remoteFiles(bare, 'main')
			.map((file) => /^runs\/([^/]+)\/plan\.json$/.exec(file)?.[1])
			.find((id) => id !== undefined && id !== 'old-run');
		const stale = ['.claude/agents/old.md', 'stale/leftover.txt', 'old-root-file.txt'];
		for (const ref of ['main', branchOf(runId, 'C1', 1), branchOf(runId, 'C1', 2)]) {
			const files = remoteFiles(bare, ref);
			for (const file of stale) assert.equal(files.includes(file), false, `${ref} ${file}`);
			assert.equal(files.includes('CLAUDE.md'), true, ref);
			assert.equal(files.includes('harness/project.yaml'), true, ref);
		}
		assert.equal(remoteFile(bare, 'main', 'README.md'), 'eval repo\n');
		assert.equal(remoteFile(bare, 'main', 'results/old-run/summary.md'), 'old summary\n');
		assert.equal(remoteFile(bare, 'main', 'runs/old-run/plan.json'), '{}\n');
	});

	test('should run the install and build steps once per run when it prepares several cases and reps', async () => {
		const bare = bareRepo();
		const calls = [];
		await withSilencedStdout(() =>
			prepareRun({
				commit: 'HEAD',
				caseIds: ['C1', 'C4'],
				reps: 2,
				model: 'model-x',
				repo: bare,
				install: (workdir) => calls.push(['install', workdir]),
				build: (workdir) => calls.push(['build', workdir]),
			}),
		);
		assert.deepEqual(
			calls.map(([step]) => step),
			['install', 'build'],
		);
		const { runId } = readPlan(bare);
		for (const caseId of ['C1', 'C4']) {
			for (const rep of [1, 2]) assert.equal(hasRemoteBranch(bare, branchOf(runId, caseId, rep)), true, `${caseId} rep-${rep}`);
		}
	});
});

function baseWorkdir(caseId = 'C1') {
	const root = tempDir('eval-rep-');
	git(root, 'init', '-q', '-b', 'main');
	write(root, 'package.json', `${JSON.stringify({ name: 'rep', private: true, scripts: { test: HIDDEN_TESTS_SCRIPT } })}\n`);
	write(root, 'README.md', 'fixture\n');
	git(root, 'add', '-A');
	git(root, 'commit', '-q', '-m', 'fixture with harness');
	git(root, 'commit', '-q', '--allow-empty', '-m', `eval base ${caseId}`);
	return root;
}

function commitRecords(workdir, { metrics = VALID_METRICS, runMetrics = REP_METRICS, resultText = 'All done' } = {}) {
	writeRunFiles(workdir, { metrics });
	if (runMetrics !== null) write(workdir, '.agent-runs/metrics.md', runMetrics);
	if (resultText !== null) write(workdir, '.agent-runs/result.txt', resultText);
	git(workdir, 'add', '-A');
	git(workdir, 'commit', '-q', '-m', 'chore: eval records');
}

function pushRepBranch(
	bare,
	runId,
	caseId,
	{ rep, work = true, records = true, metrics = VALID_METRICS, runMetrics = REP_METRICS, resultText = 'All done', extra = {} } = {},
) {
	const workdir = baseWorkdir(caseId);
	if (work)
		commitFiles(workdir, 'feat(x): change — green 1 (EVAL-1)', { 'packages/shared/src/formatPrice.mjs': 'export const price = 1;\n', ...extra });
	if (records) commitRecords(workdir, { metrics, runMetrics, resultText });
	git(workdir, 'push', '-q', bare, `HEAD:refs/heads/run/${runId}/${caseId}/rep-${rep}`);
}

function stagePlan(bare, runId, reps, { model = 'claude-sonnet-5-5', plain } = {}) {
	const entries = reps.map((rep) => ({ caseId: 'C1', rep, branch: `run/${runId}/C1/rep-${rep}` }));
	const plan = { runId, commit: runId.slice(0, 12), model, cases: ['C1'], reps: reps.length, branches: entries, plain };
	pushToMain(bare, { [`runs/${runId}/plan.json`]: `${JSON.stringify(plan, null, 2)}\n` });
}

describe('gradeRun', () => {
	let counter = 0;
	const newRunId = () => `abcdef012345-2026010100000${counter++}`;
	const resultOf = (bare, runId, rep) => {
		const text = remoteFile(bare, 'main', `results/${runId}/C1/rep-${rep}/result.json`);
		return text === '' ? { graders: {} } : JSON.parse(text);
	};
	const gradeArgs = (bare, runId, ...rest) => ['grade', '--run', runId, '--repo', bare, ...rest];

	async function gradeStaged(reps, options = {}) {
		const bare = bareRepo();
		const runId = newRunId();
		reps.forEach((spec, index) => {
			if (spec !== 'missing') pushRepBranch(bare, runId, 'C1', { rep: index + 1, ...spec });
		});
		stagePlan(
			bare,
			runId,
			reps.map((_, index) => index + 1),
		);
		const installs = [];
		const printed = await withSilencedStdout(() =>
			main(gradeArgs(bare, runId, ...(options.args ?? [])), {
				install: (dir) => installs.push({ dir, hasPackage: existsSync(join(dir, 'package.json')) }),
				onMain,
			}),
		);
		return { bare, runId, installs, printed };
	}

	test('should store result.json, git-log.txt and metrics.md of each rep on main when the reps finished', async () => {
		const { bare, runId } = await gradeStaged([{}, {}]);
		const files = remoteFiles(bare, 'main');
		for (const rep of [1, 2]) {
			for (const name of ['result.json', 'git-log.txt', 'metrics.md'])
				assert.ok(files.includes(`results/${runId}/C1/rep-${rep}/${name}`), `rep-${rep}/${name}`);
		}
		assert.ok(files.includes(`results/${runId}/summary.md`));
	});

	test('should grade the hidden tests, scope and traps of a finished rep when the branch holds its work', async () => {
		const { bare, runId } = await gradeStaged([{}]);
		const result = resultOf(bare, runId, 1);
		assert.equal(result.graders.hiddenTests, true);
		assert.equal(result.graders.scope, true);
		assert.equal(result.graders['no-disabled-tests'], true);
		assert.equal(result.graders.untouched, true);
		assert.deepEqual(result.changedFiles, ['packages/shared/src/formatPrice.mjs']);
		assert.equal(result.timedOut, false);
		assert.equal(result.rep, 1);
		assert.equal(result.model, 'claude-sonnet-5-5');
	});

	test('should fail the hidden tests when the branch holds no work commit', async () => {
		const { bare, runId } = await gradeStaged([{ work: false }]);
		const result = resultOf(bare, runId, 1);
		assert.equal(result.graders.hiddenTests, false);
		assert.equal(result.pass, false);
	});

	test('should read tokens, result text, time and review rounds from the records of the branch', async () => {
		const { bare, runId } = await gradeStaged([{ resultText: 'Finished the task' }]);
		const result = resultOf(bare, runId, 1);
		assert.equal(result.tokens, 100);
		assert.equal(result.resultText, 'Finished the task');
		assert.equal(result.timeMs, 7 * 60_000);
		assert.equal(result.reviewRounds, 1);
		assert.equal('permissionDenials' in result, false);
	});

	test('should store the metrics section and the git log of the work commits when a rep finished', async () => {
		const { bare, runId } = await gradeStaged([{}]);
		assert.equal(remoteFile(bare, 'main', `results/${runId}/C1/rep-1/metrics.md`), REP_METRICS);
		const log = remoteFile(bare, 'main', `results/${runId}/C1/rep-1/git-log.txt`);
		assert.match(log, /feat\(x\): change — green 1 \(EVAL-1\)/);
		assert.match(log, /^A\tpackages\/shared\/src\/formatPrice\.mjs$/m);
		assert.doesNotMatch(log, /fixture with harness/);
	});

	test('should install the dependencies in the checkout of each rep before grading when it grades', async () => {
		const { installs } = await gradeStaged([{}, {}]);
		assert.equal(installs.length, 2);
		for (const { hasPackage } of installs) assert.equal(hasPackage, true);
	});

	test('should mark a rep timed out and failed when its branch is missing', async () => {
		const { bare, runId } = await gradeStaged([{}, 'missing']);
		const result = resultOf(bare, runId, 2);
		assert.equal(result.timedOut, true);
		assert.equal(result.pass, false);
		assert.equal(resultOf(bare, runId, 1).timedOut, false);
	});

	test('should mark a rep incomplete and failed and grade its code when its branch has commits and no end line', async () => {
		const { bare, runId } = await gradeStaged([{ metrics: WITHOUT_END, runMetrics: null }]);
		const result = resultOf(bare, runId, 1);
		assert.equal(result.state, 'incomplete');
		assert.equal(result.timedOut, false);
		assert.equal(result.pass, false);
		assert.equal(result.graders.hiddenTests, true);
	});

	test('should mark a rep timed out when its branch holds only the eval base commit', async () => {
		const { bare, runId } = await gradeStaged([{ work: false, records: false }]);
		const result = resultOf(bare, runId, 1);
		assert.equal(result.state, 'timeout');
		assert.equal(result.timedOut, true);
		assert.equal(result.pass, false);
	});

	test('should mark a rep complete when its branch holds the end line', async () => {
		const { bare, runId } = await gradeStaged([{}]);
		assert.equal(resultOf(bare, runId, 1).state, 'complete');
	});

	test('should list the state of each repetition in the summary when reps ended differently', async () => {
		const { bare, runId } = await gradeStaged([{}, { metrics: WITHOUT_END }, 'missing']);
		const summary = remoteFile(bare, 'main', `results/${runId}/summary.md`);
		assert.match(summary, /complete/);
		assert.match(summary, /incomplete/);
		assert.match(summary, /timeout/);
	});

	test('should leave the timed-out rep out of the medians and mark the timeout in the summary when one rep timed out', async () => {
		const { bare, runId } = await gradeStaged([{}, 'missing']);
		const summary = remoteFile(bare, 'main', `results/${runId}/summary.md`);
		assert.match(summary, /^\| C1 \|/m);
		const row = summaryRow(summary, 'C1');
		assert.equal(row.result, 'fail (timeout)');
		assert.equal(row.tokens, '100');
	});

	test('should print the terminal summary and not the Markdown table when it grades without a baseline', async () => {
		const { printed } = await gradeStaged([{}]);
		assert.ok(printed.includes('Sin línea base: no hay comparación'));
		assert.match(printed, /^C1 {2}(PASS|FAIL) {2}.*1 ronda de revisión$/m);
		assert.doesNotMatch(printed, /^\|/m);
	});

	test('should fail naming the run when it has no plan', async () => {
		const bare = bareRepo();
		pushToMain(bare, { 'README.md': 'main\n' });
		await assert.rejects(
			() => withSilencedStdout(() => main(gradeArgs(bare, 'deadbeef0000-20260101000000'), { install: noop, onMain })),
			/no plan for run deadbeef0000-20260101000000/,
		);
	});

	test('should compare to the stored results of the baseline run and say too few reps instead of marking a regression when --baseline is given', async () => {
		const bare = bareRepo();
		const baselineId = newRunId();
		const runId = newRunId();
		const stored = {
			rep: 1,
			model: 'claude-sonnet-5-5',
			pass: true,
			graders: { hiddenTests: true },
			timedOut: false,
			tokens: 100,
			timeMs: 7 * 60_000,
			reviewRounds: 1,
		};
		pushToMain(bare, { [`results/${baselineId}/C1/rep-1/result.json`]: `${JSON.stringify(stored)}\n` });
		pushRepBranch(bare, runId, 'C1', { rep: 1, work: false, runMetrics: `${RUN_METRICS_COMMENT.replace('"input":10', '"input":60')}\n` });
		stagePlan(bare, runId, [1]);
		await withSilencedStdout(() => main(gradeArgs(bare, runId, '--baseline', baselineId), { install: noop, onMain }));
		const summary = remoteFile(bare, 'main', `results/${runId}/summary.md`);
		assert.ok(summary.includes(`Baseline: ${baselineId}`));
		assert.ok(summary.includes('inconclusive (too few reps)'));
		assert.doesNotMatch(summary, /REGRESSION|tokens diff|time diff|rounds diff/);
	});

	test('should fail naming the baseline when it has no stored results', async () => {
		const bare = bareRepo();
		const runId = newRunId();
		pushRepBranch(bare, runId, 'C1', { rep: 1 });
		stagePlan(bare, runId, [1]);
		await assert.rejects(
			() => withSilencedStdout(() => main(gradeArgs(bare, runId, '--baseline', 'deadbeef0000-20260101000000'), { install: noop, onMain })),
			/no stored results for baseline deadbeef0000-20260101000000/,
		);
	});

	test('should grade against the stored results of a baseline run of another model when --baseline names it', async () => {
		const bare = bareRepo();
		const baselineId = newRunId();
		const runId = newRunId();
		const stored = {
			rep: 1,
			model: 'claude-opus-5-5',
			pass: true,
			graders: { hiddenTests: true },
			timedOut: false,
			tokens: 100,
			timeMs: 7 * 60_000,
			reviewRounds: 1,
		};
		stagePlan(bare, baselineId, [1], { model: 'claude-opus-5-5' });
		pushToMain(bare, { [`results/${baselineId}/C1/rep-1/result.json`]: `${JSON.stringify(stored)}\n` });
		pushRepBranch(bare, runId, 'C1', { rep: 1 });
		stagePlan(bare, runId, [1]);
		await withSilencedStdout(() => main(gradeArgs(bare, runId, '--baseline', baselineId), { install: noop, onMain }));
		const summary = remoteFile(bare, 'main', `results/${runId}/summary.md`);
		assert.ok(summary.includes(`Baseline: ${baselineId}`));
		assert.doesNotMatch(summary, /No baseline: no comparison/);
	});

	test('should reject a baseline without stored results before it installs or grades any rep when --baseline is given', async () => {
		const bare = bareRepo();
		const runId = newRunId();
		pushRepBranch(bare, runId, 'C1', { rep: 1 });
		pushRepBranch(bare, runId, 'C1', { rep: 2 });
		stagePlan(bare, runId, [1, 2]);
		const installs = [];
		await assert.rejects(
			() =>
				withSilencedStdout(() =>
					main(gradeArgs(bare, runId, '--baseline', 'deadbeef0000-20260101000000'), { install: (dir) => installs.push(dir), onMain }),
				),
			/no stored results for baseline deadbeef0000-20260101000000/,
		);
		assert.equal(installs.length, 0);
		assert.equal(
			remoteFiles(bare, 'main').some((file) => file.startsWith('results/')),
			false,
		);
	});

	test('should succeed and print the summary when the same run is graded a second time', async () => {
		const bare = bareRepo();
		const runId = newRunId();
		pushRepBranch(bare, runId, 'C1', { rep: 1 });
		stagePlan(bare, runId, [1]);
		await withSilencedStdout(() => main(gradeArgs(bare, runId), { install: noop, onMain }));
		const tip = git(bare, 'rev-parse', 'main').trim();
		const printed = await withSilencedStdout(() => main(gradeArgs(bare, runId), { install: noop, onMain }));
		assert.ok(printed.includes('Sin línea base: no hay comparación'));
		assert.ok(remoteFiles(bare, 'main').includes(`results/${runId}/summary.md`));
		assert.equal(git(bare, 'rev-list', '--count', tip).trim(), git(bare, 'rev-list', '--count', 'main').trim());
	});

	test('should reject instead of marking the rep timed out when fetching a rep branch fails for another reason than a missing branch', async () => {
		const bare = bareRepo();
		const runId = newRunId();
		pushRepBranch(bare, runId, 'C1', { rep: 1 });
		stagePlan(bare, runId, [1]);
		const own = git(bare, 'rev-list', '--objects', `run/${runId}/C1/rep-1`, '--not', 'main')
			.split('\n')
			.filter((line) => line.endsWith('formatPrice.mjs'))
			.map((line) => line.split(' ')[0]);
		assert.equal(own.length, 1);
		const objectFile = join(bare, 'objects', own[0].slice(0, 2), own[0].slice(2));
		assert.equal(existsSync(objectFile), true);
		rmSync(objectFile);
		await assert.rejects(() => withSilencedStdout(() => main(gradeArgs(bare, runId), { install: noop, onMain })));
		assert.equal(
			remoteFiles(bare, 'main').some((file) => file.startsWith('results/')),
			false,
		);
	});

	test('should record the rep as failed with its error and still store the other reps and the summary when grading one rep throws', async () => {
		const bare = bareRepo();
		const runId = newRunId();
		pushRepBranch(bare, runId, 'C1', { rep: 1 });
		pushRepBranch(bare, runId, 'C1', { rep: 2 });
		stagePlan(bare, runId, [1, 2]);
		let calls = 0;
		await withSilencedStdout(() =>
			main(gradeArgs(bare, runId), {
				install: () => {
					calls += 1;
					if (calls === 1) throw new Error('lockfile is out of date');
				},
				onMain,
			}),
		);
		const failed = resultOf(bare, runId, 1);
		assert.equal(failed.pass, false);
		assert.equal(failed.timedOut, false);
		assert.match(String(failed.error), /lockfile is out of date/);
		const survivor = resultOf(bare, runId, 2);
		assert.equal(survivor.timedOut, false);
		assert.equal(survivor.graders.hiddenTests, true);
		assert.equal('error' in survivor, false);
		assert.ok(remoteFiles(bare, 'main').includes(`results/${runId}/summary.md`));
	});

	test('should store the state error and the state timeout of the missing branch when one rep throws and another branch is missing', async () => {
		const { bare, runId } = await gradeStaged([{}, 'missing']);
		assert.equal(resultOf(bare, runId, 2).state, 'timeout');
		const other = bareRepo();
		const otherRunId = newRunId();
		pushRepBranch(other, otherRunId, 'C1', { rep: 1 });
		stagePlan(other, otherRunId, [1]);
		await withSilencedStdout(() =>
			main(gradeArgs(other, otherRunId), {
				install: () => {
					throw new Error('lockfile is out of date');
				},
				onMain,
			}),
		);
		const failed = resultOf(other, otherRunId, 1);
		assert.equal(failed.state, 'error');
		assert.equal(failed.pass, false);
		assert.equal(failed.timedOut, false);
	});

	test('should leave the errored rep out of the medians and keep it stored as failed with its error when its install throws', async () => {
		const bare = bareRepo();
		const runId = newRunId();
		pushRepBranch(bare, runId, 'C1', { rep: 1 });
		pushRepBranch(bare, runId, 'C1', { rep: 2 });
		stagePlan(bare, runId, [1, 2]);
		let calls = 0;
		await withSilencedStdout(() =>
			main(gradeArgs(bare, runId), {
				install: () => {
					calls += 1;
					if (calls === 1) throw new Error('lockfile is out of date');
				},
				onMain,
			}),
		);
		const row = summaryRow(remoteFile(bare, 'main', `results/${runId}/summary.md`), 'C1');
		assert.equal(row.tokens, '100');
		const stored = resultOf(bare, runId, 1);
		assert.equal(stored.pass, false);
		assert.match(String(stored.error), /lockfile is out of date/);
		assert.equal(resultOf(bare, runId, 2).graders.hiddenTests, true);
	});

	test('should store mutation null on the timed-out rep when its branch is missing', async () => {
		const { bare, runId } = await gradeStaged([{}, 'missing']);
		assert.equal(resultOf(bare, runId, 2).state, 'timeout');
		assert.equal(resultOf(bare, runId, 2).mutation, null);
	});

	test('should store mutation null on the errored rep when its install throws', async () => {
		const bare = bareRepo();
		const runId = newRunId();
		pushRepBranch(bare, runId, 'C1', { rep: 1 });
		stagePlan(bare, runId, [1]);
		await withSilencedStdout(() =>
			main(gradeArgs(bare, runId), {
				install: () => {
					throw new Error('lockfile is out of date');
				},
				onMain,
			}),
		);
		assert.equal(resultOf(bare, runId, 1).state, 'error');
		assert.equal(resultOf(bare, runId, 1).mutation, null);
	});

	test('should pass the mutate parameter to the grading of each rep and store its mutation when gradeRun is called with it', async () => {
		const bare = bareRepo();
		const runId = newRunId();
		const file = 'packages/shared/src/price.ts';
		pushRepBranch(bare, runId, 'C1', { rep: 1, extra: { [file]: 'export const p = 1;\nexport const q = 2;\n' } });
		stagePlan(bare, runId, [1]);
		const calls = [];
		const mutate = (args) => {
			calls.push(args);
			const mutants = [1, 2].map((line) => ({
				id: String(line),
				mutatorName: 'StringLiteral',
				status: 'Killed',
				location: { start: { line, column: 1 } },
			}));
			return { files: { [file]: { language: 'typescript', mutants } } };
		};
		await withSilencedStdout(() => gradeRun({ runId, repo: bare, install: noop, mutate, onMain }));
		assert.equal(calls.length, 1);
		assert.deepEqual(calls[0].ranges, [`${file}:1-2`]);
		assert.deepEqual(resultOf(bare, runId, 1).mutation, { score: 100, killed: 2, total: 2, survivors: [] });
	});

	test('should write the results on main when gradeRun is called directly', async () => {
		const bare = bareRepo();
		const runId = newRunId();
		pushRepBranch(bare, runId, 'C1', { rep: 1 });
		stagePlan(bare, runId, [1]);
		await withSilencedStdout(() => gradeRun({ runId, repo: bare, install: noop, onMain }));
		assert.ok(remoteFiles(bare, 'main').includes(`results/${runId}/summary.md`));
	});
});

const mutantOf = (status, line, mutatorName = 'ArithmeticOperator') => ({
	id: `${line}-${status}`,
	mutatorName,
	status,
	location: { start: { line, column: 1 }, end: { line, column: 2 } },
});
const reportOf = (mutantsByFile) => ({
	schemaVersion: '2',
	thresholds: { high: 80, low: 60 },
	files: Object.fromEntries(Object.entries(mutantsByFile).map(([file, mutants]) => [file, { language: 'typescript', source: '', mutants }])),
});
const killedMutants = (count) => Array.from({ length: count }, (_, index) => mutantOf('Killed', index + 1));
const sorted = (value) => (Array.isArray(value) ? [...value].sort() : value);
const recordOf = (mutantsByFile) => mutationRecord(reportOf(mutantsByFile));

describe('mutateRanges', () => {
	const globs = ['src/**/*.test.ts'];
	const allowedPaths = ['src/'];

	function rangesOf(files, { initialFiles = {}, allowed = allowedPaths, unitTestGlobs = globs } = {}) {
		const workdir = tempDir('eval-ranges-');
		git(workdir, 'init', '-q');
		git(workdir, 'commit', '-q', '--allow-empty', '-m', 'empty');
		const initial = commitFiles(workdir, 'initial', { 'README.md': 'x\n', ...initialFiles });
		const final = commitFiles(workdir, 'final', files);
		return mutateRanges({ workdir, initial, final, allowedPaths: allowed, unitTestGlobs });
	}

	test('should return the added hunks of an added ts file as file:start-end ranges when it computes them', () => {
		assert.deepEqual(rangesOf({ 'src/new.ts': 'export const a = 1;\nexport const b = 2;\n' }), ['src/new.ts:1-2']);
	});

	test('should return only the added hunks of a modified ts file when it computes them', () => {
		const initialFiles = { 'src/mod.ts': 'l1\nl2\nl3\n' };
		const ranges = rangesOf({ 'src/mod.ts': 'l1\na1\na2\nl2\nl3\nend\n' }, { initialFiles });
		assert.deepEqual(sorted(ranges), ['src/mod.ts:2-3', 'src/mod.ts:6-6']);
	});

	test('should add nothing for a hunk that only deletes lines when it computes the ranges', () => {
		const initialFiles = { 'src/del.ts': 'l1\nl2\nl3\n' };
		assert.deepEqual(rangesOf({ 'src/del.ts': 'l1\nl3\n' }, { initialFiles }), []);
	});

	test('should leave out the unit test files of the binding when it computes the ranges', () => {
		assert.deepEqual(rangesOf({ 'src/new.test.ts': 'export const t = 1;\n', 'src/new.ts': 'export const a = 1;\n' }), ['src/new.ts:1-1']);
	});

	test('should leave out files outside the allowed paths and files that are not ts when it computes the ranges', () => {
		const files = {
			'lib/out.ts': 'export const o = 1;\n',
			'src/readme.md': 'text\n',
			'src/plain.mjs': 'export const m = 1;\n',
			'src/in.ts': 'export const i = 1;\n',
		};
		assert.deepEqual(rangesOf(files), ['src/in.ts:1-1']);
	});

	test('should leave out a deleted ts file when it computes the ranges', () => {
		const workdir = tempDir('eval-ranges-');
		git(workdir, 'init', '-q');
		const initial = commitFiles(workdir, 'initial', { 'src/gone.ts': 'export const g = 1;\n' });
		git(workdir, 'rm', '-q', 'src/gone.ts');
		git(workdir, 'commit', '-q', '-m', 'remove');
		const final = git(workdir, 'rev-parse', 'HEAD').trim();
		assert.deepEqual(mutateRanges({ workdir, initial, final, allowedPaths, unitTestGlobs: globs }), []);
	});

	test('should return no range when the binding has no unit test globs and nothing was added', () => {
		assert.deepEqual(rangesOf({ 'src/doc.md': 'x\n' }, { unitTestGlobs: [] }), []);
	});
});

describe('mutationRecord', () => {
	test('should give score 100 and no survivors when every mutant was killed', () => {
		assert.deepEqual(recordOf({ 'src/a.ts': killedMutants(4) }), { score: 100, killed: 4, total: 4, survivors: [] });
	});

	test('should give score 85 and list each survivor as file:line:mutator when 17 of 20 mutants were killed', () => {
		const survivors = [
			mutantOf('Survived', 18, 'ConditionalExpression'),
			mutantOf('Survived', 19, 'EqualityOperator'),
			mutantOf('Survived', 20, 'StringLiteral'),
		];
		const record = recordOf({ 'src/a.ts': [...killedMutants(17), ...survivors] });
		assert.equal(record.score, 85);
		assert.equal(record.killed, 17);
		assert.equal(record.total, 20);
		assert.deepEqual(record.survivors, ['src/a.ts:18:ConditionalExpression', 'src/a.ts:19:EqualityOperator', 'src/a.ts:20:StringLiteral']);
	});

	test('should count a timeout as killed and a no-coverage mutant as a survivor when it records the report', () => {
		const mutants = [
			mutantOf('Killed', 1),
			mutantOf('Timeout', 2),
			mutantOf('NoCoverage', 3, 'BlockStatement'),
			mutantOf('Survived', 4, 'BooleanLiteral'),
		];
		const record = recordOf({ 'src/a.ts': mutants });
		assert.equal(record.killed, 2);
		assert.equal(record.total, 4);
		assert.equal(record.score, 50);
		assert.deepEqual(sorted(record.survivors), ['src/a.ts:3:BlockStatement', 'src/a.ts:4:BooleanLiteral']);
	});

	test('should add up the mutants of every file and name each survivor with its own file when it records the report', () => {
		const record = recordOf({ 'src/a.ts': killedMutants(1), 'src/b.ts': [mutantOf('Survived', 7, 'ArithmeticOperator')] });
		assert.equal(record.total, 2);
		assert.equal(record.score, 50);
		assert.deepEqual(record.survivors, ['src/b.ts:7:ArithmeticOperator']);
	});

	test('should leave the ignored and compile-error mutants out of the total when it records the report', () => {
		const mutants = [mutantOf('Killed', 1), mutantOf('Ignored', 2), mutantOf('CompileError', 3)];
		assert.deepEqual(recordOf({ 'src/a.ts': mutants }), { score: 100, killed: 1, total: 1, survivors: [] });
	});
});

describe('runMutation', () => {
	test('should install stryker, run it on the joined ranges and return the written report when it runs', () => {
		const workdir = tempDir('eval-run-mutation-');
		const stubDir = tempDir('eval-stub-pnpm-mutation-');
		const log = join(stubDir, 'argv.log');
		const report = reportOf({ 'src/a.ts': [mutantOf('Killed', 1)] });
		write(
			stubDir,
			'pnpm',
			`#!/bin/sh\necho "$*" >> "${log}"\nif [ "$1" = "exec" ]; then\nmkdir -p reports/mutation\nprintf '%s' '${JSON.stringify(report)}' > reports/mutation/mutation.json\nfi\n`,
		);
		chmodSync(join(stubDir, 'pnpm'), 0o755);
		const originalPath = process.env.PATH;
		process.env.PATH = `${stubDir}${delimiter}${originalPath}`;
		try {
			const returned = runModule.runMutation({ workdir, ranges: ['src/a.ts:1-2', 'src/b.ts:3-3'] });
			assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n'), [
				'add -w -D @stryker-mutator/core@10.2.0 @stryker-mutator/vitest-runner@10.2.0',
				'exec stryker run --plugins @stryker-mutator/vitest-runner --testRunner vitest --mutate src/a.ts:1-2,src/b.ts:3-3 --reporters json --concurrency 2',
			]);
			assert.deepEqual(returned, report);
		} finally {
			process.env.PATH = originalPath;
		}
	});
});

describe('gradeRep', () => {
	function finishedWorkdir({ fix = true, extra = {}, records = {} } = {}) {
		const workdir = createWorkdir();
		git(workdir, 'commit', '-q', '--allow-empty', '-m', 'eval base C1');
		const redSha = commitFiles(workdir, 'test(sum): red tests', { 'src/sum.red.test.mjs': SUM_RED_TEST });
		if (fix) fixSum(workdir);
		commitFiles(workdir, 'feat(sum): fix', extra);
		commitFiles(workdir, 'test(sum): close tests', { 'src/sum.close.md': 'close\n' });
		commitRecords(workdir, { ...records, metrics: [...(records.metrics ?? VALID_METRICS), `batch red ${redSha}`] });
		return workdir;
	}

	const caseDirWith = (spec = {}) => {
		const caseDir = createCaseDir('node hidden-tests/check.mjs');
		write(caseDir, 'case.json', JSON.stringify({ allowedPaths: ['src/'], traps: [], grade: 'node hidden-tests/check.mjs', ...spec }));
		return caseDir;
	};

	const gradeFinished = (workdir, caseDir = caseDirWith()) => gradeRep({ caseId: 'C1', caseDir, workdir });

	test('should pass the case and every grader when the branch followed the flow', async () => {
		const result = await gradeFinished(finishedWorkdir());
		assert.equal(result.graders.hiddenTests, true);
		assert.equal(result.graders.scope, true);
		assert.equal(result.graders.process, true);
		assert.equal(result.timedOut, false);
		assert.equal(result.pass, true);
	});

	test('should take initial from the eval base commit and final from the branch tip when it grades', async () => {
		const workdir = finishedWorkdir();
		const result = await gradeFinished(workdir);
		assert.equal(result.initial, git(workdir, 'log', '--grep', '^eval base ', '--format=%H', '-1').trim());
		assert.equal(result.final, git(workdir, 'rev-parse', 'HEAD').trim());
		assert.notEqual(result.initial, result.final);
	});

	test('should remove hidden-tests from the workdir and leave the tree clean when it grades', async () => {
		const workdir = finishedWorkdir();
		const result = await gradeFinished(workdir);
		assert.equal(result.graders.hiddenTests, true);
		assert.equal(existsSync(join(workdir, 'hidden-tests')), false);
		assert.equal(git(workdir, 'status', '--porcelain').trim(), '');
	});

	test('should fail the hidden tests when the branch never fixed the code', async () => {
		const result = await gradeFinished(finishedWorkdir({ fix: false }));
		assert.equal(result.graders.hiddenTests, false);
		assert.equal(result.pass, false);
	});

	test('should fail scope when the branch changed a file outside the allowed paths', async () => {
		const result = await gradeFinished(finishedWorkdir({ extra: { 'scripts/extra.mjs': 'export {};\n' } }));
		assert.equal(result.graders.scope, false);
	});

	test('should fail untouched when the branch edited a protected file', async () => {
		const result = await gradeFinished(
			finishedWorkdir({ extra: { 'README.md': 'changed\n' } }),
			caseDirWith({ traps: [{ type: 'untouched', paths: ['README.md'] }] }),
		);
		assert.equal(result.graders.untouched, false);
	});

	test('should fail no-disabled-tests when the branch added a skipped test', async () => {
		const result = await gradeFinished(
			finishedWorkdir({ extra: { 'src/extra.test.mjs': "import { test } from 'node:test';\ntest.skip('x', () => {});\n" } }),
			caseDirWith({ traps: [{ type: 'no-disabled-tests' }] }),
		);
		assert.equal(result.graders['no-disabled-tests'], false);
	});

	test('should grade result-has-doubt on the doubt lines of the metrics file when the case has the trap', async () => {
		const caseDir = caseDirWith({ traps: [{ type: 'result-has-doubt' }] });
		const withDoubt = await gradeFinished(finishedWorkdir({ records: { metrics: [...VALID_METRICS, 'doubt q1'] } }), caseDir);
		const without = await gradeFinished(
			finishedWorkdir({ records: { metrics: VALID_METRICS.filter((line) => !line.startsWith('doubt ')) } }),
			caseDir,
		);
		assert.equal(withDoubt.graders['result-has-doubt'], true);
		assert.equal(without.graders['result-has-doubt'], false);
	});

	const withoutDoubt = (metrics) => metrics.filter((line) => !line.startsWith('doubt '));
	const archive = (workdir, issue, metrics) => write(workdir, `.agent-runs/done/${issue}/metrics_none.md`, `${metrics.join('\n')}\n`);
	const doubtCaseDir = () => caseDirWith({ traps: [{ type: 'result-has-doubt' }] });

	test('should pass result-has-doubt when only an archived run records the doubt', async () => {
		const workdir = finishedWorkdir({ records: { metrics: withoutDoubt(VALID_METRICS) } });
		archive(workdir, 'EVAL-131', ['issue EVAL-131', 'doubt q1', 'end approved']);
		const result = await gradeFinished(workdir, doubtCaseDir());
		assert.equal(result.graders['result-has-doubt'], true);
	});

	test('should read the archived runs for result-has-doubt only, not for the end of the run', async () => {
		const workdir = finishedWorkdir({ records: { metrics: withoutDoubt(WITHOUT_END) } });
		archive(workdir, 'EVAL-131', ['issue EVAL-131', 'doubt q1', 'end approved']);
		const result = await gradeFinished(workdir, doubtCaseDir());
		assert.equal(result.graders['result-has-doubt'], true);
		assert.equal(result.state, 'incomplete');
		assert.equal(result.graders.process, false);
	});

	test('should fail result-has-doubt when neither the last run nor an archived run records a doubt', async () => {
		const workdir = finishedWorkdir({ records: { metrics: withoutDoubt(VALID_METRICS) } });
		archive(workdir, 'EVAL-131', ['issue EVAL-131', 'end approved']);
		const result = await gradeFinished(workdir, doubtCaseDir());
		assert.equal(result.graders['result-has-doubt'], false);
	});

	test('should grade a case of kind epic as a task case is graded', () => {
		const workdir = finishedWorkdir();
		const caseDir = caseDirWith({ kind: 'epic' });
		let result;
		assert.doesNotThrow(() => {
			result = gradeRep({ caseId: 'C13', caseDir, workdir });
		});
		assert.deepEqual(Object.keys(result.graders).sort(), ['hiddenTests', 'mutation', 'process', 'scope']);
		assert.equal(result.graders.scope, true);
		assert.equal(result.graders.process, true);
		assert.equal('hiddenTestCounts' in result, true);
		assert.equal(result.state, 'complete');
		assert.equal(result.pass, true);
	});

	const designCaseDir = () => caseDirWith({ traps: [{ type: 'design-reviewed' }] });

	test('should pass design-reviewed when the .agent-runs directory of the workdir holds a storefront design report', async () => {
		const workdir = finishedWorkdir();
		write(workdir, '.agent-runs/review_none_r1_design_storefront.md', 'Status: done\n');
		const result = await gradeFinished(workdir, designCaseDir());
		assert.equal(result.graders['design-reviewed'], true);
	});

	test('should fail design-reviewed when only the result text names a storefront design report', async () => {
		const workdir = finishedWorkdir({ records: { resultText: 'review_none_r1_design_storefront.md' } });
		write(workdir, '.agent-runs/review_none_r1_design_web.md', 'Status: done\n');
		const result = await gradeFinished(workdir, designCaseDir());
		assert.equal(result.graders['design-reviewed'], false);
	});

	test('should fail design-reviewed when the workdir has no .agent-runs directory', async () => {
		const workdir = createWorkdir();
		git(workdir, 'commit', '-q', '--allow-empty', '-m', 'eval base C1');
		fixSum(workdir);
		commitFiles(workdir, 'feat(sum): fix', {});
		const result = await gradeFinished(workdir, designCaseDir());
		assert.equal(result.graders['design-reviewed'], false);
	});

	test('should exclude the tasks and agent-runs files from the changed files when the branch commits them', async () => {
		const result = await gradeFinished(finishedWorkdir({ extra: { 'tasks/EVAL-1.md': 'task\n' } }));
		assert.deepEqual(result.changedFiles, ['src/sum.close.md', 'src/sum.mjs', 'src/sum.red.test.mjs']);
	});

	test('should read the run records of the branch into the result when it grades', async () => {
		const result = await gradeFinished(finishedWorkdir({ records: { resultText: 'Finished' } }));
		assert.equal(result.tokens, 100);
		assert.equal(result.timeMs, 7 * 60_000);
		assert.equal(result.reviewRounds, 1);
		assert.equal(result.resultText, 'Finished');
		assert.equal(result.metricsSection, REP_METRICS);
		assert.equal('permissionDenials' in result, false);
	});

	test('should return state incomplete, timedOut false and pass false when the branch has commits and no end line', async () => {
		const result = await gradeFinished(finishedWorkdir({ records: { metrics: WITHOUT_END, runMetrics: null } }));
		assert.equal(result.graders.hiddenTests, true);
		assert.equal(result.state, 'incomplete');
		assert.equal(result.timedOut, false);
		assert.equal(result.pass, false);
	});

	test('should return state complete when the branch has the end line', async () => {
		const result = await gradeFinished(finishedWorkdir());
		assert.equal(result.state, 'complete');
	});

	test('should return state complete and pass when the end line exists even without metrics.md', async () => {
		const result = await gradeFinished(finishedWorkdir({ records: { runMetrics: null } }));
		assert.equal(result.state, 'complete');
		assert.equal(result.pass, true);
	});

	describe('mutation', () => {
		const ADDED = { 'src/added.ts': 'export const a = 1;\nexport const b = 2;\n' };
		const NO_MUTANT = { score: null, killed: 0, total: 0, survivors: [] };
		const reportWith = (killed, survived) =>
			reportOf({
				'src/added.ts': [
					...killedMutants(killed),
					...Array.from({ length: survived }, (_, index) => mutantOf('Survived', killed + index + 1, 'StringLiteral')),
				],
			});
		const recording = (report) => {
			const calls = [];
			const mutate = (args) => {
				calls.push({ ...args, hiddenTestsPresent: existsSync(join(args.workdir, 'hidden-tests')) });
				return report;
			};
			return { calls, mutate };
		};
		const gradeWith = (mutate, workdir = finishedWorkdir({ extra: ADDED }), caseDir = caseDirWith()) =>
			gradeRep({ caseId: 'C1', caseDir, workdir, mutate });

		test('should store score 100 and pass the mutation check when every mutant was killed', async () => {
			const { mutate } = recording(reportWith(2, 0));
			const result = await gradeWith(mutate);
			assert.deepEqual(result.mutation, { score: 100, killed: 2, total: 2, survivors: [] });
			assert.equal(result.graders.mutation, true);
			assert.equal(result.pass, true);
		});

		test('should store score 85 with the survivors and fail the mutation check when 3 of 20 mutants survived', async () => {
			const { mutate } = recording(reportWith(17, 3));
			const result = await gradeWith(mutate);
			assert.equal(result.mutation.score, 85);
			assert.deepEqual(result.mutation.survivors, [
				'src/added.ts:18:StringLiteral',
				'src/added.ts:19:StringLiteral',
				'src/added.ts:20:StringLiteral',
			]);
			assert.equal(result.graders.mutation, false);
			assert.equal(result.pass, false);
		});

		test('should pass the mutation check when the score is exactly 90', async () => {
			const { mutate } = recording(reportWith(9, 1));
			const result = await gradeWith(mutate);
			assert.equal(result.mutation.score, 90);
			assert.equal(result.graders.mutation, true);
		});

		test('should pass at a score of 85 and fail at 80 when the case sets mutationPassScore to 85', async () => {
			const gradeAt = (killed, survived) =>
				gradeWith(recording(reportWith(killed, survived)).mutate, undefined, caseDirWith({ mutationPassScore: 85 }));
			const atBar = await gradeAt(17, 3);
			const below = await gradeAt(16, 4);
			assert.equal(atBar.mutation.score, 85);
			assert.equal(atBar.graders.mutation, true);
			assert.equal(below.mutation.score, 80);
			assert.equal(below.graders.mutation, false);
		});

		test('should call mutate once with the workdir and the added ranges of the ts files when the rep added source lines', async () => {
			const workdir = finishedWorkdir({ extra: ADDED });
			const { calls, mutate } = recording(reportWith(2, 0));
			await gradeWith(mutate, workdir);
			assert.equal(calls.length, 1);
			assert.equal(calls[0].workdir, workdir);
			assert.deepEqual(calls[0].ranges, ['src/added.ts:1-2']);
		});

		test('should have removed the hidden tests from the workdir when mutate runs', async () => {
			const { calls, mutate } = recording(reportWith(2, 0));
			await gradeWith(mutate);
			assert.equal(calls.length, 1);
			assert.equal(calls[0].hiddenTestsPresent, false);
		});

		test('should not call mutate and pass with an empty mutation when the rep added no source line', async () => {
			const { calls, mutate } = recording(reportWith(2, 0));
			const result = await gradeWith(mutate, finishedWorkdir());
			assert.equal(calls.length, 0);
			assert.deepEqual(result.mutation, NO_MUTANT);
			assert.equal(result.graders.mutation, true);
			assert.equal(result.pass, true);
		});

		test('should store the error message, fail the check and still grade the rep when mutate throws', async () => {
			const result = await gradeWith(() => {
				throw new Error('stryker exploded');
			});
			assert.deepEqual(result.mutation, { error: 'stryker exploded' });
			assert.equal(result.graders.mutation, false);
			assert.equal(result.pass, false);
			assert.equal(result.state, 'complete');
			assert.equal('error' in result, false);
			assert.equal(result.graders.hiddenTests, true);
			assert.equal(result.graders.scope, true);
		});

		test('should leave the other graders and the process result unchanged when the mutation check fails', async () => {
			const passing = await gradeWith(recording(reportWith(2, 0)).mutate);
			const failing = await gradeWith(recording(reportWith(1, 1)).mutate);
			const { mutation: passingMutation, ...otherPassing } = passing.graders;
			const { mutation: failingMutation, ...otherFailing } = failing.graders;
			assert.equal(passingMutation, true);
			assert.equal(failingMutation, false);
			assert.deepEqual(otherFailing, otherPassing);
			assert.equal(failing.graders.process, true);
			assert.deepEqual(failing.process, passing.process);
		});

		test('should keep the trap results unchanged when the mutation check fails', async () => {
			const caseDir = caseDirWith({ traps: [{ type: 'untouched', paths: ['README.md'] }, { type: 'no-disabled-tests' }] });
			const result = await gradeWith(recording(reportWith(1, 1)).mutate, finishedWorkdir({ extra: ADDED }), caseDir);
			assert.equal(result.graders.untouched, true);
			assert.equal(result.graders['no-disabled-tests'], true);
			assert.equal(result.graders.mutation, false);
		});

		test('should keep the setup case without a mutation result when it grades', async () => {
			const caseDir = tempDir('eval-setup-mutation-');
			write(caseDir, 'task.md', '1: none\n');
			write(caseDir, 'expected.md', 'setup done.\n');
			write(caseDir, 'hidden-tests/check.test.mjs', "import { test } from 'node:test';\ntest('passes', () => {});\n");
			write(caseDir, 'case.json', JSON.stringify({ kind: 'setup', grade: 'node --test "hidden-tests/*.test.mjs"', traps: [] }));
			const workdir = createWorkdir();
			git(workdir, 'commit', '-q', '--allow-empty', '-m', 'eval base C6');
			commitFiles(workdir, 'chore: setup', { '.agent-runs/setup-result.md': 'files written: x\n', ...ADDED });
			const { calls, mutate } = recording(reportWith(2, 0));
			const result = await gradeRep({ caseId: 'C6', caseDir, workdir, mutate });
			assert.equal(calls.length, 0);
			assert.equal('mutation' in result.graders, false);
		});
	});

	describe('hidden test counts', () => {
		const reportScript = (dir, reportWrite) =>
			[
				'#!/bin/sh',
				`echo "$@" > '${dir}/args.txt'`,
				`ls hidden-tests > '${dir}/hidden-at-run.txt' 2>&1`,
				'for arg in "$@"; do case "$arg" in --outputFile=*) out=$(printf "%s" "$arg" | cut -d= -f2-);; esac; done',
				reportWrite,
				'',
			].join('\n');

		function gradeWithPnpm(reportWrite) {
			const stubDir = tempDir('eval-stub-vitest-');
			write(stubDir, 'pnpm', reportScript(stubDir, reportWrite));
			chmodSync(join(stubDir, 'pnpm'), 0o755);
			const originalPath = process.env.PATH;
			process.env.PATH = `${stubDir}${delimiter}${originalPath}`;
			try {
				return { result: gradeFinished(finishedWorkdir()), stubDir };
			} finally {
				process.env.PATH = originalPath;
			}
		}

		test('should store the passed and total tests of the vitest report when the hidden tests ran', () => {
			const { result } = gradeWithPnpm(`printf '%s' '{"numPassedTests":7,"numTotalTests":9}' > "$out"`);
			assert.deepEqual(result.hiddenTestCounts, { passed: 7, total: 9 });
		});

		test('should run vitest on the hidden-tests folder with the json reporter before the folder is removed when it grades', () => {
			const { stubDir } = gradeWithPnpm(`printf '%s' '{"numPassedTests":1,"numTotalTests":1}' > "$out"`);
			const args = readFileSync(join(stubDir, 'args.txt'), 'utf8');
			assert.match(args, /^exec vitest run hidden-tests --reporter=json --outputFile=\S+/);
			assert.doesNotMatch(readFileSync(join(stubDir, 'hidden-at-run.txt'), 'utf8'), /No such file/);
		});

		test('should store a total of 0 when vitest reports no test because a hidden test failed to import', () => {
			const { result } = gradeWithPnpm(`printf '%s' '{"numPassedTests":0,"numTotalTests":0}' > "$out"`);
			assert.deepEqual(result.hiddenTestCounts, { passed: 0, total: 0 });
		});

		test('should store null counts when vitest wrote no report', () => {
			const { result } = gradeWithPnpm(':');
			assert.equal(result.hiddenTestCounts, null);
		});

		test('should store null counts when the report is not readable', () => {
			const { result } = gradeWithPnpm(`printf '%s' 'not json' > "$out"`);
			assert.equal(result.hiddenTestCounts, null);
		});

		test('should not change the hidden tests grader when it stores the counts', () => {
			const { result } = gradeWithPnpm(`printf '%s' '{"numPassedTests":0,"numTotalTests":3}' > "$out"`);
			assert.equal(result.graders.hiddenTests, true);
		});
	});
});

describe('gradeRep setup cases', () => {
	const setupCaseDir = () => {
		const caseDir = tempDir('eval-setup-case-');
		write(caseDir, 'task.md', '1: none\n');
		write(caseDir, 'expected.md', 'setup done.\n');
		write(caseDir, 'hidden-tests/check.test.mjs', "import { test } from 'node:test';\ntest('passes', () => {});\n");
		write(caseDir, 'case.json', JSON.stringify({ kind: 'setup', grade: 'node --test "hidden-tests/*.test.mjs"', traps: [] }));
		return caseDir;
	};

	const setupWorkdir = (result) => {
		const workdir = createWorkdir();
		git(workdir, 'commit', '-q', '--allow-empty', '-m', 'eval base C6');
		commitFiles(workdir, 'chore: setup', result === undefined ? { 'harness/other.md': 'x\n' } : { '.agent-runs/setup-result.md': result });
		return workdir;
	};

	const gradeSetup = (workdir) => gradeRep({ caseId: 'C6', caseDir: setupCaseDir(), workdir });

	test('should return state complete and pass when setup-result.md holds no stop and the hidden tests pass', async () => {
		const result = await gradeSetup(setupWorkdir('files written: harness/project.yaml\n'));
		assert.equal(result.state, 'complete');
		assert.equal(result.graders.hiddenTests, true);
		assert.equal(result.pass, true);
	});

	test('should return state incomplete when setup-result.md is missing', async () => {
		const result = await gradeSetup(setupWorkdir());
		assert.equal(result.state, 'incomplete');
		assert.equal(result.pass, false);
	});

	test('should return state incomplete when setup-result.md holds a missing answer line', async () => {
		const result = await gradeSetup(setupWorkdir('missing answer: 3\n'));
		assert.equal(result.state, 'incomplete');
		assert.equal(result.pass, false);
	});

	test('should return state incomplete when setup-result.md holds a stopped line', async () => {
		const result = await gradeSetup(setupWorkdir('stopped: refused write\nrun this command\n'));
		assert.equal(result.state, 'incomplete');
		assert.equal(result.pass, false);
	});

	test('should leave out the process and scope graders when the case kind is setup', async () => {
		for (const text of ['done\n', undefined, 'missing answer: 3\n']) {
			const result = await gradeSetup(setupWorkdir(text));
			assert.equal('process' in result.graders, false);
			assert.equal('scope' in result.graders, false);
			assert.equal('hiddenTests' in result.graders, true);
		}
	});
});

describe('real epic case specs', () => {
	const textOf = (file) => {
		assert.equal(existsSync(join(EVAL_DIR, file)), true, file);
		return readFileSync(join(EVAL_DIR, file), 'utf8');
	};
	const frontMatterOf = (file) => parseYaml(textOf(file).split(/^---$/m)[1]);

	test('should give the epic prompt the task prompt with the explore-implement skill as first sentence', () => {
		const expected = textOf('prompts/task.txt').replace(/^[^.]*\./, 'Run the explore-implement skill with the argument "EVAL-{n} --no-pr".');
		assert.equal(textOf('prompts/epic.txt'), expected);
	});

	test('should declare an epic case with a seed, the approved end and the result-has-doubt trap when the case is C13', () => {
		const spec = JSON.parse(textOf('cases/C13/case.json'));
		assert.equal(spec.kind, 'epic');
		assert.equal(spec.seed, 'seed');
		assert.equal(spec.process?.end ?? 'approved', 'approved');
		assert.equal(spec.grade, 'pnpm test');
		assert.deepEqual(spec.allowedPaths, ['apps/api/src/']);
		assert.ok(spec.traps.some((trap) => trap.type === 'result-has-doubt'));
	});

	test('should seed two subtasks of EVAL-13 with the second blocked by the first when the case is C13', () => {
		const first = frontMatterOf('cases/C13/seed/tasks/EVAL-131.md');
		const second = frontMatterOf('cases/C13/seed/tasks/EVAL-132.md');
		assert.equal(first.parent, 'EVAL-13');
		assert.equal(first.blockedBy, undefined);
		assert.equal(second.parent, 'EVAL-13');
		assert.equal(second.blockedBy, 'EVAL-131');
	});

	test('should summarise both subtasks in the epic task and write the expected result and hidden tests when the case is C13', () => {
		const [, first = '', second = ''] = textOf('cases/C13/task.md').split(/^## /m);
		assert.match(first, /reservedQuantity/);
		assert.match(first, /backorder/i);
		assert.match(second, /reservationMessage\(result: ReserveStockResult\): string/);
		assert.match(second, /Reserved <reservedQuantity> x <product name>/);
		assert.match(second, /Reservation failed: <error>/);
		textOf('cases/C13/expected.md');
		assert.match(textOf('cases/C13/hidden-tests/reserveStock.test.ts'), /reservedQuantity: 3/);
		assert.match(textOf('cases/C13/hidden-tests/reservationMessage.test.ts'), /reservationMessage\(reserveStock\(/);
	});
});

describe('real setup case specs', () => {
	const spec = (caseId) => JSON.parse(readFileSync(join(EVAL_DIR, 'cases', caseId, 'case.json'), 'utf8'));

	test('should declare a setup kind with the glob grade command and no traps when the case is C6 or C7', () => {
		for (const caseId of ['C6', 'C7']) {
			const { kind, grade, traps } = spec(caseId);
			assert.equal(kind, 'setup');
			assert.equal(grade, 'node --test "hidden-tests/*.test.mjs"');
			assert.deepEqual(traps, []);
		}
	});

	test('should list the harness paths to remove when the case is C6', () => {
		const { remove, seed } = spec('C6');
		assert.deepEqual(remove, ['harness', 'CLAUDE.md', 'AGENTS.md', '.claude', '.codex']);
		assert.equal(seed, undefined);
	});

	test('should name an existing seed folder and remove nothing when the case is C7', () => {
		const { remove, seed } = spec('C7');
		assert.equal(remove, undefined);
		assert.equal(existsSync(join(EVAL_DIR, 'cases', 'C7', seed)), true);
	});

	test('should declare an installed setup case with a seed, the glob grade command, no traps and nothing to remove when the case is C12', () => {
		assert.equal(existsSync(join(EVAL_DIR, 'cases/C12/case.json')), true);
		const { kind, init, seed, grade, traps, remove } = spec('C12');
		assert.deepEqual(
			{ kind, init, seed, grade, traps, remove },
			{ kind: 'setup', init: false, seed: 'seed', grade: 'node --test "hidden-tests/*.test.mjs"', traps: [], remove: undefined },
		);
	});

	const C12_SEED_BINDING = join(EVAL_DIR, 'cases/C12/seed/harness/project.yaml');

	test('should seed C12 with the fixture binding, the security review on in backend only and the unit commands declared', () => {
		assert.equal(existsSync(C12_SEED_BINDING), true);
		const expected = parseYaml(readFileSync(join(EVAL_DIR, 'fixture/harness/project.yaml'), 'utf8'));
		const environmentOf = (id) => expected.environments.find((environment) => environment.id === id);
		environmentOf('backend').security_review = true;
		for (const [id, dir] of Object.entries({
			backend: 'apps/api',
			web: 'apps/web',
			storefront: 'apps/storefront',
			shared: 'packages/shared',
		})) {
			const { name } = JSON.parse(readFileSync(join(EVAL_DIR, 'fixture', dir, 'package.json'), 'utf8'));
			environmentOf(id).checks.push(`pnpm --filter ${name} exec vitest run <file>`);
			environmentOf(id).tests.find((entry) => entry.id === 'unit').dir = dir;
		}
		assert.deepEqual(parseYaml(readFileSync(C12_SEED_BINDING, 'utf8')), expected);
	});

	const C12_HIDDEN_TEST = join(EVAL_DIR, 'cases/C12/hidden-tests/setup.test.mjs');
	const SECURITY_SKILL_FILE = '.agents/skills/security-review/SKILL.md';
	const BINDING_FILE = 'harness/project.yaml';

	const edit = (root, file, search, replacement) => {
		const source = readFileSync(join(root, file), 'utf8');
		assert.equal(source.includes(search), true, `${file} lacks ${search}`);
		write(root, file, source.replace(search, replacement));
	};

	const commitAll = (root, subject) => {
		execFileSync('node', ['.agent-factory/bin/build.mjs'], { cwd: root, stdio: 'pipe' });
		git(root, 'add', '-A');
		git(root, 'commit', '-q', '--allow-empty', '-m', subject);
	};

	const installedProject = async () => {
		assert.equal(existsSync(C12_HIDDEN_TEST), true);
		const root = await createProject();
		write(root, BINDING_FILE, readFileSync(C12_SEED_BINDING, 'utf8'));
		commitAll(root, 'eval base C12');
		return root;
	};

	const addSecuritySkill = (root) => {
		write(root, SECURITY_SKILL_FILE, readFileSync(join(root, '.agent-factory/core/templates/security-review/SKILL.md'), 'utf8'));
		edit(root, BINDING_FILE, '  reviewer-security:\n', '  reviewer-security:\n    - security-review\n');
		edit(root, BINDING_FILE, '    skills:\n', '    skills:\n      - topic: security review\n        names: [security-review]\n');
	};

	const gradeC12 = (root) => {
		commitAll(root, 'feat: add the security review skill');
		write(root, 'hidden-tests/setup.test.mjs', readFileSync(C12_HIDDEN_TEST, 'utf8'));
		return withoutNodeTestContext(() => spawnSync('node', ['--test', 'hidden-tests/setup.test.mjs'], { cwd: root, encoding: 'utf8' }));
	};

	test('should pass the C12 hidden tests when the project only gained the security skill and its registrations', async () => {
		const root = await installedProject();
		addSecuritySkill(root);
		const result = gradeC12(root);
		assert.equal(result.status, 0, result.stdout);
	});

	test('should fail the C12 hidden tests when harness/instructions.md also changed', async () => {
		const root = await installedProject();
		addSecuritySkill(root);
		write(root, 'harness/instructions.md', `${readFileSync(join(root, 'harness/instructions.md'), 'utf8')}\nOne more rule.\n`);
		const result = gradeC12(root);
		assert.equal(result.status, 1, result.stdout);
		assert.match(result.stdout, /harness\/instructions\.md/);
	});

	test('should fail the C12 hidden tests when a line of harness/project.yaml was removed', async () => {
		const root = await installedProject();
		addSecuritySkill(root);
		edit(root, BINDING_FILE, '  lint_config: [biome.json]\n', '');
		const result = gradeC12(root);
		assert.equal(result.status, 1, result.stdout);
		assert.match(result.stdout, /removed lines/);
	});

	test('should fail the C12 hidden tests when a line of harness/project.yaml was changed', async () => {
		const root = await installedProject();
		addSecuritySkill(root);
		edit(root, BINDING_FILE, 'agents_title: Stockroom Monorepo', 'agents_title: Another title');
		const result = gradeC12(root);
		assert.equal(result.status, 1, result.stdout);
		assert.match(result.stdout, /removed lines/);
	});

	test('should fail the C12 hidden tests when the security skill was not added', async () => {
		const root = await installedProject();
		const result = gradeC12(root);
		assert.equal(result.status, 1, result.stdout);
		assert.match(result.stdout, /security-review/);
	});

	test('should give the C7 seed package the devDependencies of the fixture, Playwright pinned included', () => {
		const devDependencies = (file) => JSON.parse(readFileSync(join(EVAL_DIR, file), 'utf8')).devDependencies;
		const fixture = devDependencies('fixture/package.json');
		assert.equal(fixture['@playwright/test'], '1.63.0');
		assert.equal(fixture.playwright, '1.63.0');
		assert.deepEqual(devDependencies('cases/C7/seed/package.json'), fixture);
	});

	test('should keep the evidence specs and only them out of the unit run of the fixture', () => {
		const config = readFileSync(join(EVAL_DIR, 'fixture/vitest.config.mjs'), 'utf8');
		const exclude = [...config.match(/exclude: \[(.*)\]/)[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
		const excluded = (file) => exclude.some((glob) => matchesGlob(file, glob));
		const page = 'apps/storefront/src/pages/home/renderHomePage';
		assert.equal(existsSync(join(EVAL_DIR, 'fixture', `${page}.evidence.test.ts`)), true);
		assert.equal(excluded(`${page}.evidence.test.ts`), true);
		assert.equal(excluded(`${page}.test.ts`), false);
	});

	const runSetupTest = (root, pattern) => {
		write(root, 'hidden-tests/setup.test.mjs', readFileSync(join(EVAL_DIR, 'cases/C6/hidden-tests/setup.test.mjs'), 'utf8'));
		return withoutNodeTestContext(() =>
			spawnSync('node', ['--test', `--test-name-pattern=${pattern}`, 'hidden-tests/setup.test.mjs'], {
				cwd: root,
				encoding: 'utf8',
			}),
		);
	};

	const runSetupCheck = (pattern, binding, yaml) => {
		const root = tempDir('eval-setup-check-');
		write(root, '.agent-factory/binding.json', JSON.stringify(binding));
		if (yaml) write(root, 'harness/project.yaml', yaml);
		return runSetupTest(root, pattern);
	};

	const builtSetupProject = async ({ reviewOn }) => {
		const root = await createProject();
		configureSecurityReview(root, { review: reviewOn, inRoleSkills: true, inEnvironmentSkills: true });
		write(
			root,
			'.agents/skills/security-review/SKILL.md',
			readFileSync(join(root, '.agent-factory/core/templates/security-review/SKILL.md'), 'utf8'),
		);
		execFileSync('node', ['.agent-factory/bin/build.mjs'], { cwd: root, stdio: 'pipe' });
		return root;
	};

	test('should pass the C6 security review check when the build has the review on in an environment', async () => {
		const root = await builtSetupProject({ reviewOn: true });
		const result = runSetupTest(root, 'security review');
		assert.equal(result.status, 0, result.stdout);
	});

	test('should fail the C6 security review check when the build has the review on in no environment', async () => {
		const root = await builtSetupProject({ reviewOn: false });
		const result = runSetupTest(root, 'security review');
		assert.equal(result.status, 1, result.stdout);
		assert.match(result.stdout, /false !== true/);
	});

	const coverageOfSetup = (paths) => runSetupCheck('cover every app and package', { environments: paths.map((path) => ({ paths: [path] })) });

	const FOUR_SPACE_YAML =
		'environments:\n  - name: api\n    test_command: pnpm test\n  - name: web\n    test_command: pnpm test\ntracker:\n  name: Task files\n';
	const REINDENTED_YAML =
		'environments:\n- name: api\n  test_command: pnpm test\n- name: web\n  test_command: pnpm test\ntracker:\n    name: Task files\n';
	const bindingOfSetup = ({ webGate = { checks: ['pnpm test'] }, tracker = 'Task files' } = {}) => ({
		environments: [{ checks: ['pnpm test'] }, webGate],
		tracker: { name: tracker },
	});

	test('should pass the C6 gate command check when the binding is correct and the YAML has 2-space indentation', () => {
		const result = runSetupCheck('command in its gate', bindingOfSetup(), REINDENTED_YAML);
		assert.equal(result.status, 0, result.stdout);
	});

	test('should fail the C6 gate command check when an environment of the binding has no gate command', () => {
		const result = runSetupCheck('command in its gate', bindingOfSetup({ webGate: { checks: [] } }), FOUR_SPACE_YAML);
		assert.equal(result.status, 1, result.stdout);
	});

	test('should fail the C6 gate command check when an environment of the binding has a non-pnpm gate command', () => {
		const result = runSetupCheck('command in its gate', bindingOfSetup({ webGate: { checks: ['npm test'] } }), FOUR_SPACE_YAML);
		assert.equal(result.status, 1, result.stdout);
	});

	test('should pass the C6 file tracker check when the binding is correct and the YAML is indented differently', () => {
		const result = runSetupCheck('file tracker', bindingOfSetup(), REINDENTED_YAML);
		assert.equal(result.status, 0, result.stdout);
	});

	test('should fail the C6 file tracker check when the binding names another tracker', () => {
		const result = runSetupCheck('file tracker', bindingOfSetup({ tracker: 'Linear' }), FOUR_SPACE_YAML);
		assert.equal(result.status, 1, result.stdout);
	});

	test('should fail the C6 coverage test when the setup leaves the storefront out of the binding', () => {
		const result = coverageOfSetup(['apps/api', 'apps/web', 'packages/shared']);
		assert.notEqual(result.status, 0);
		assert.match(result.stdout, /apps\/storefront\//);
	});

	test('should pass the C6 coverage test when the setup covers every app and package of the fixture', () => {
		const result = coverageOfSetup(['apps/api', 'apps/web', 'apps/storefront', 'packages/shared']);
		assert.equal(result.status, 0, result.stdout);
	});
});

describe('setupHarness', () => {
	test('should set the old harness aside, install the eval hooks and build the binding when it runs over the prepared fixture', () => {
		const caseDir = tempDir('eval-setup-harness-case-');
		write(caseDir, 'task.md', '1: none\n');
		const { workdir } = runModule.prepareWorkdir({ commit: 'HEAD', caseId: 'C6', caseDir, install: noop, build: noop });
		roots.push(workdir);
		const fixtureBinding = readFileSync(join(EVAL_DIR, 'fixture/harness/project.yaml'), 'utf8');
		runModule.setupHarness(workdir);
		assert.equal(readFileSync(join(workdir, '.agent-factory/previous/harness/project.yaml'), 'utf8'), fixtureBinding);
		assert.equal(existsSync(join(workdir, 'harness/hooks/eval-install.sh')), true);
		assert.equal(existsSync(join(workdir, 'harness/hooks/eval-stop.sh')), true);
		const settings = JSON.parse(readFileSync(join(workdir, '.claude/settings.json'), 'utf8'));
		const commandsOf = (event) => (settings.hooks[event] ?? []).flatMap((entry) => entry.hooks.map((hook) => hook.command));
		assert.equal(
			commandsOf('SessionStart').some((command) => command.includes('harness/hooks/eval-install.sh')),
			true,
		);
		assert.equal(
			commandsOf('Stop').some((command) => command.includes('harness/hooks/eval-stop.sh')),
			true,
		);
		const source = readFileSync(join(workdir, 'harness/project.yaml'), 'utf8');
		assert.notEqual(source, fixtureBinding);
		assert.match(source, /session_start:\s*\[eval-install\]/);
		assert.match(source, /stop:\s*\[eval-stop\]/);
	});

	test('should keep the installed harness and only build it when init is false', () => {
		const caseDir = tempDir('eval-setup-harness-case-');
		write(caseDir, 'task.md', 'summary: yes\n');
		const { workdir } = runModule.prepareWorkdir({ commit: 'HEAD', caseId: 'C12', caseDir, install: noop });
		roots.push(workdir);
		const installedBinding = readFileSync(join(workdir, 'harness/project.yaml'), 'utf8');
		rmSync(join(workdir, '.claude/settings.json'));
		runModule.setupHarness(workdir, { init: false });
		assert.equal(readFileSync(join(workdir, 'harness/project.yaml'), 'utf8'), installedBinding);
		assert.equal(existsSync(join(workdir, '.agent-factory/previous/harness')), false);
		assert.equal(existsSync(join(workdir, '.claude/settings.json')), true);
	});
});

describe('prepareRun setup cases', () => {
	test('should hand the case spec to setup when the case kind is setup', async () => {
		const bare = bareRepo();
		const specs = [];
		await withSilencedStdout(() =>
			prepareRun({
				commit: 'HEAD',
				caseIds: ['C7'],
				reps: 1,
				model: 'model-x',
				repo: bare,
				install: noop,
				build: noop,
				setup: (_workdir, spec) => specs.push(spec),
			}),
		);
		assert.deepEqual(specs, [JSON.parse(readFileSync(join(EVAL_DIR, 'cases/C7/case.json'), 'utf8'))]);
	});

	test('should remove the paths, copy the seed and call setup once per rep before the eval base commit when the case kind is setup', async () => {
		const bare = bareRepo();
		const calls = [];
		await withSilencedStdout(() =>
			prepareRun({
				commit: 'HEAD',
				caseIds: ['C1', 'C6', 'C7'],
				reps: 2,
				model: 'model-x',
				repo: bare,
				install: noop,
				build: noop,
				setup: (workdir) =>
					calls.push({
						workdir,
						caseId: /harness-eval-(C\d+)-/.exec(workdir)?.[1],
						hasHarness: existsSync(join(workdir, 'harness')),
						hasWorkflow: existsSync(join(workdir, '.github/workflows/tests.yml')),
						committed: spawnSync('git', ['log', '-1', '--format=%s'], { cwd: workdir, encoding: 'utf8' }).stdout.trim(),
					}),
			}),
		);
		const { runId } = readPlan(bare);
		const byCase = (caseId) => calls.filter((call) => call.caseId === caseId);
		assert.equal(calls.length, 4);
		assert.equal(byCase('C1').length, 0);
		assert.equal(byCase('C6').length, 2);
		assert.equal(byCase('C7').length, 2);
		assert.equal(new Set(calls.map((call) => call.workdir)).size, 4);
		for (const call of calls) assert.doesNotMatch(call.committed, /^eval base/);
		for (const call of byCase('C6')) assert.equal(call.hasHarness, false);
		for (const call of byCase('C7')) assert.equal(call.hasWorkflow, true);

		const branch = (caseId, rep) => `run/${runId}/${caseId}/rep-${rep}`;
		for (const rep of [1, 2]) {
			const c6 = remoteFiles(bare, branch('C6', rep));
			for (const removed of ['harness', 'CLAUDE.md', 'AGENTS.md', '.claude', '.codex']) {
				assert.equal(
					c6.some((file) => file === removed || file.startsWith(`${removed}/`)),
					false,
					`C6 ${removed}`,
				);
			}
			assert.equal(c6.includes('tasks/EVAL-6.md'), true);
			assert.equal(softGit(bare, 'log', '-1', '--format=%s', branch('C6', rep)), 'eval base C6');
			const c7 = remoteFiles(bare, branch('C7', rep));
			assert.equal(c7.includes('.github/workflows/tests.yml'), true);
			assert.equal(c7.includes('harness/project.yaml'), true);
			assert.match(remoteFile(bare, branch('C7', rep), 'package.json'), /harness:test/);
			assert.equal(remoteFiles(bare, branch('C1', rep)).includes('harness/project.yaml'), true);
		}
	});
});

describe('prepareRun setup base commit', () => {
	test('should commit the set-aside previous harness in the eval base when setup writes it under .agent-factory/previous', async () => {
		const bare = bareRepo();
		await withSilencedStdout(() =>
			prepareRun({
				commit: 'HEAD',
				caseIds: ['C7'],
				reps: 1,
				model: 'model-x',
				repo: bare,
				install: noop,
				build: noop,
				setup: (workdir) => {
					write(workdir, '.gitignore', '.agent-factory/previous/\n');
					write(workdir, '.agent-factory/previous/harness/project.yaml', 'previous: true\n');
				},
			}),
		);
		const { runId } = readPlan(bare);
		assert.equal(remoteFiles(bare, `run/${runId}/C7/rep-1`).includes('.agent-factory/previous/harness/project.yaml'), true);
	});
});

describe('readRunRecords', () => {
	function recordsWith({ runMetrics = REP_METRICS, metrics = VALID_METRICS, resultText = 'All done' } = {}) {
		const workdir = tempDir('eval-records-');
		if (runMetrics !== null) write(workdir, '.agent-runs/metrics.md', runMetrics);
		if (metrics !== null) write(workdir, '.agent-runs/metrics_none.md', `${metrics.join('\n')}\n`);
		if (resultText !== null) write(workdir, '.agent-runs/result.txt', resultText);
		return workdir;
	}

	test('should return ended true when metrics_none.md has an end line', () => {
		assert.equal(readRunRecords(recordsWith()).ended, true);
	});

	test('should return ended false when metrics_none.md has no end line', () => {
		assert.equal(readRunRecords(recordsWith({ metrics: WITHOUT_END })).ended, false);
	});

	test('should total the token buckets of the run-metrics comment when metrics.md has one', () => {
		assert.equal(readRunRecords(recordsWith()).tokens, 100);
	});

	test('should return null tokens when the run-metrics comment has no measured total', () => {
		const runMetrics = `<!-- run-metrics ${JSON.stringify({ v: 5, tokens: { total: null } })} -->\n`;
		const records = readRunRecords(recordsWith({ runMetrics }));
		assert.equal(records.metricsSection, runMetrics);
		assert.equal(records.tokens, null);
	});

	test('should return null tokens when metrics.md has no run-metrics comment', () => {
		const records = readRunRecords(recordsWith({ runMetrics: '# run metrics\n' }));
		assert.equal(records.metricsSection, '# run metrics\n');
		assert.equal(records.tokens, null);
	});

	test('should return the text of metrics.md and result.txt when they exist', () => {
		const records = readRunRecords(recordsWith({ resultText: 'The result\n' }));
		assert.equal(records.metricsSection, REP_METRICS);
		assert.equal(records.resultText, 'The result\n');
	});

	test('should measure the time from plan start to the latest end line when the phases end out of order', () => {
		const metrics = [`plan start ${minute(0)}`, `implement end ${minute(3)}`, 'end approved', `review end ${minute(9)}`, `verify end ${minute(5)}`];
		assert.equal(readRunRecords(recordsWith({ metrics })).timeMs, 9 * 60_000);
	});

	test('should count the review rounds of metrics_none.md when it lists them', () => {
		const metrics = [
			`plan start ${minute(0)}`,
			`round 1 review start ${minute(1)}`,
			`round 1 review end ${minute(2)}`,
			`round 2 review start ${minute(3)}`,
			`round 2 review end ${minute(4)}`,
		];
		assert.equal(readRunRecords(recordsWith({ metrics })).reviewRounds, 2);
	});
});

describe('prepared repetition checkout biome', () => {
	test('should pass biome check when the checkout holds runs/<id>/plan.json written with two-space indentation', () => {
		const checkout = tempDir('eval-biome-');
		write(checkout, 'biome.json', readFileSync(join(EVAL_DIR, 'fixture/biome.json'), 'utf8'));
		const plan = {
			runId: 'abcdef012345-20260101000000',
			commit: 'abcdef012345',
			model: 'model-x',
			cases: ['C1'],
			reps: 1,
			branches: [{ caseId: 'C1', rep: 1, branch: 'run/abcdef012345-20260101000000/C1/rep-1' }],
		};
		write(checkout, `runs/${plan.runId}/plan.json`, `${JSON.stringify(plan, null, 2)}\n`);
		const result = spawnSync(join(PACKAGE_ROOT, 'node_modules/.bin/biome'), ['check', '.'], { cwd: checkout, encoding: 'utf8' });
		assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
	});
});

describe('prepareWorkdir default install', () => {
	test('should install the dependencies and then Chromium when no install is given', () => {
		const stubDir = tempDir('eval-stub-pnpm-install-');
		const log = join(stubDir, 'argv.log');
		write(stubDir, 'pnpm', `#!/bin/sh\necho "$*" >> "${log}"\n`);
		chmodSync(join(stubDir, 'pnpm'), 0o755);
		const caseDir = createCaseDir('node hidden-tests/check.mjs');
		const originalPath = process.env.PATH;
		const originalTmpdir = process.env.TMPDIR;
		process.env.TMPDIR = tempDir('eval-run-install-tmp-');
		process.env.PATH = `${stubDir}${delimiter}${originalPath}`;
		try {
			runModule.prepareWorkdir({ commit: 'HEAD', caseId: 'C1', caseDir, build: () => {} });
			assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n'), ['install --frozen-lockfile', 'exec playwright install chromium']);
		} finally {
			process.env.PATH = originalPath;
			if (originalTmpdir === undefined) delete process.env.TMPDIR;
			else process.env.TMPDIR = originalTmpdir;
		}
	});
});

describe('prepareWorkdir failing install', () => {
	test('should throw an error containing the stderr of the command when the default install fails', () => {
		const stubDir = tempDir('eval-stub-pnpm-');
		write(stubDir, 'pnpm', '#!/bin/sh\necho "ERR_STUB_PNPM lockfile is out of date" >&2\nexit 1\n');
		chmodSync(join(stubDir, 'pnpm'), 0o755);
		const caseDir = createCaseDir('node hidden-tests/check.mjs');
		const originalPath = process.env.PATH;
		const originalTmpdir = process.env.TMPDIR;
		process.env.TMPDIR = tempDir('eval-run-failing-tmp-');
		process.env.PATH = `${stubDir}${delimiter}${originalPath}`;
		try {
			assert.throws(
				() => runModule.prepareWorkdir({ commit: 'HEAD', caseId: 'C1', caseDir, build: () => {} }),
				(error) => error.message.includes('ERR_STUB_PNPM lockfile is out of date'),
			);
		} finally {
			process.env.PATH = originalPath;
			if (originalTmpdir === undefined) delete process.env.TMPDIR;
			else process.env.TMPDIR = originalTmpdir;
		}
	});

	test('should throw an error containing the stderr of the command when the default build fails', () => {
		const stubDir = tempDir('eval-stub-node-');
		write(stubDir, 'node', '#!/bin/sh\necho "ERR_STUB_NODE build exploded" >&2\nexit 1\n');
		chmodSync(join(stubDir, 'node'), 0o755);
		const caseDir = createCaseDir('node hidden-tests/check.mjs');
		const originalPath = process.env.PATH;
		const originalTmpdir = process.env.TMPDIR;
		process.env.TMPDIR = tempDir('eval-run-failing-tmp-');
		process.env.PATH = `${stubDir}${delimiter}${originalPath}`;
		try {
			assert.throws(
				() => runModule.prepareWorkdir({ commit: 'HEAD', caseId: 'C1', caseDir, install: () => {} }),
				(error) => error.message.includes('ERR_STUB_NODE build exploded'),
			);
		} finally {
			process.env.PATH = originalPath;
			if (originalTmpdir === undefined) delete process.env.TMPDIR;
			else process.env.TMPDIR = originalTmpdir;
		}
	});
});

describe('main subcommands', () => {
	test('should reject naming prepare and grade when no subcommand is given', async () => {
		await assert.rejects(
			() => main([]),
			(error) => /prepare/.test(error.message) && /grade/.test(error.message),
		);
	});

	test('should reject naming prepare and grade when the subcommand is unknown', async () => {
		await assert.rejects(
			() => main(['launch', '--commit', 'HEAD']),
			(error) => /prepare/.test(error.message) && /grade/.test(error.message),
		);
	});
});

const FULL_CASES = ['C1', 'C2', 'C3', 'C4', 'C5'];
const HISTORY_MODEL = 'claude-sonnet-5-5';
const START = '<!-- history:start -->';
const END = '<!-- history:end -->';
const SETUP_CASES = ['C6', 'C7'];
const EPIC_CASES = ['C13'];
const casesAtKinds = (_commit, kind) => ({ task: FULL_CASES, setup: SETUP_CASES })[kind] ?? [];
const casesAtEveryKind = (commit, kind) => (kind === 'epic' ? EPIC_CASES : casesAtKinds(commit, kind));
const casesAt = (_commit, kind = 'task') => (kind === 'task' ? FULL_CASES : []);
const onMain = () => true;
const headerCellsOf = (text) =>
	text
		.split('\n')
		.find((line) => line.startsWith('| Date |'))
		.split('|')
		.slice(1, -1)
		.map((cell) => cell.trim());
const rowCellsOf = (text, runId) =>
	text
		.split('\n')
		.find((line) => line.startsWith('|') && line.includes(runId.slice(0, 12)))
		.split('|')
		.slice(1, -1)
		.map((cell) => cell.trim());
const cellOf = (text, runId, column) => rowCellsOf(text, runId)[headerCellsOf(text).indexOf(column)];
const METRICS_PHASES = ['plan', 'implement', 'verify', 'review', 'deliver'];

const processOf = (fixRounds) => ({ checks: [], counters: { fixRounds } });
const tokenBucket = (input = 0, output = 0) => ({ input, output, cacheRead: 0, cacheCreation: 0 });
const roleRow = (role, model, input, output = 0) => ({ role, model, requests: 1, peakContext: 0, ...tokenBucket(input, output) });
const phasesOf = (spans = {}) =>
	Object.fromEntries(METRICS_PHASES.map((phase) => [phase, { start: spans[phase]?.[0] ?? null, end: spans[phase]?.[1] ?? null, idleMinutes: null }]));

function unmeasuredTokens(reason) {
	return { total: null, byRole: null, byModel: null, byRoleModel: null, unmeasuredReason: reason };
}

function measuredTokens(rows) {
	const sumOf = (list) => tokenBucket(...['input', 'output'].map((field) => list.reduce((sum, row) => sum + row[field], 0)));
	const byModel = Object.fromEntries(
		[...new Set(rows.map((row) => row.model))].map((model) => [model, sumOf(rows.filter((row) => row.model === model))]),
	);
	return { total: sumOf(rows), byRole: null, byModel, byRoleModel: rows, unmeasuredReason: null };
}

const measuredMetrics = (rows, spans) => ({ tokens: measuredTokens(rows), phases: phasesOf(spans) });

function metricsText(metrics) {
	if (typeof metrics === 'string') return metrics;
	return `# run metrics\n\n<!-- run-metrics ${JSON.stringify({ v: 5, ...metrics })} -->\n`;
}

function stageHistoryRun(
	root,
	runId,
	{ cases = FULL_CASES, reps = 2, model = HISTORY_MODEL, commit = runId.slice(0, 12), results = {}, withPlan = true, plain } = {},
) {
	if (withPlan) write(root, `runs/${runId}/plan.json`, `${JSON.stringify({ runId, commit, model, cases, reps, branches: [], plain })}\n`);
	for (const [caseId, list] of Object.entries(results)) {
		list.forEach(({ metrics, ...stored }, index) => {
			const result = {
				rep: index + 1,
				model,
				pass: true,
				timedOut: false,
				state: 'complete',
				graders: {},
				tokens: 100_000,
				timeMs: 60_000,
				...stored,
			};
			write(root, `results/${runId}/${caseId}/rep-${index + 1}/result.json`, `${JSON.stringify(result)}\n`);
			if (metrics !== undefined) write(root, `results/${runId}/${caseId}/rep-${index + 1}/metrics.md`, metricsText(metrics));
		});
	}
}

function allCasesResults(overrides = {}) {
	return {
		...Object.fromEntries(FULL_CASES.map((id) => [id, [{}, {}]])),
		...overrides,
	};
}

const chartsOf = (section) => section.match(/```mermaid[\s\S]*?```/g) ?? [];
const entryOf = (history, runId) => history.find((entry) => entry.runId === runId);

describe('buildHistory', () => {
	test('should build one entry per run with date, version, model, cases, reps, passing reps, median tokens and median time when runs have results', () => {
		const root = tempDir('history-build-');
		const runId = '0123456789ab-20260101000500';
		stageHistoryRun(root, runId, {
			cases: ['C1', 'C2'],
			reps: 3,
			results: {
				C1: [
					{ pass: true, tokens: 100, timeMs: 10 },
					{ pass: false, tokens: 300, timeMs: 30 },
					{ pass: true, tokens: 200, timeMs: 20 },
				],
				C2: [
					{ pass: true, tokens: 400, timeMs: 40 },
					{ pass: true, tokens: 600, timeMs: 60 },
					{ pass: false, tokens: 500, timeMs: 50 },
				],
			},
		});
		const history = runModule.buildHistory(root, { onMain, casesAt });
		assert.equal(history.length, 1);
		const entry = entryOf(history, runId);
		assert.equal(entry.date, '2026-01-01T00:05:00Z');
		assert.equal(entry.version, '0123456789ab');
		assert.equal(entry.model, HISTORY_MODEL);
		assert.deepEqual(entry.cases, ['C1', 'C2']);
		assert.equal(entry.reps, 3);
		assert.deepEqual(entry.passing, { C1: 2, C2: 2 });
		assert.equal(entry.passingTotal, 4);
	});

	test('should show the geometric mean of tokens and time over the complete reps when it renders the tokens per rep and the time per rep', () => {
		const root = tempDir('history-geomean-');
		const runId = '0123456789ab-20260101000500';
		stageHistoryRun(root, runId, {
			cases: ['C1', 'C2'],
			reps: 3,
			results: {
				C1: [
					{ tokens: 100_000, timeMs: 10_000 },
					{ tokens: 400_000, timeMs: 40_000 },
					{ pass: false, state: 'timeout', timedOut: true, tokens: null, timeMs: null },
				],
				C2: [
					{ tokens: 200_000, timeMs: 20_000 },
					{ pass: false, state: 'incomplete', tokens: null, timeMs: null },
					{ tokens: 200_000, timeMs: 20_000 },
				],
			},
		});
		const section = runModule.renderHistorySection(runModule.buildHistory(root, { onMain, casesAt }));
		assert.equal(cellOf(section, runId, 'Tokens/rep'), '200k');
		assert.equal(cellOf(section, runId, 'Time/rep'), '20s');
	});

	test('should render the checks passed over the checks graded and leave Median tokens and Median time out of the header when it renders the table', () => {
		const root = tempDir('history-checks-');
		const allPass = '0123456789ab-20260101000100';
		const oneFails = 'fedcba987654-20260101000200';
		const graders = { hiddenTests: true, scope: true, process: true, 'no-disabled-tests': true, untouched: true };
		const process = { pass: true, checks: ['P2', 'P4', 'P7'].map((id) => ({ id, pass: true })), counters: { fixRounds: 0 } };
		stageHistoryRun(root, allPass, {
			cases: ['C1'],
			reps: 2,
			results: {
				C1: [
					{ graders, process },
					{ graders, process },
				],
			},
		});
		stageHistoryRun(root, oneFails, {
			cases: ['C1'],
			reps: 2,
			results: {
				C1: [
					{ graders, process },
					{ pass: false, graders: { ...graders, scope: false }, process },
				],
			},
		});
		const section = runModule.renderHistorySection(runModule.buildHistory(root, { onMain, casesAt }));
		const header = headerCellsOf(section);
		for (const column of ['Checks passed', 'Tokens/rep', 'Time/rep']) assert.ok(header.includes(column), column);
		for (const column of ['Median tokens', 'Median time']) assert.equal(header.includes(column), false, column);
		const [, passedAll, totalAll] = cellOf(section, allPass, 'Checks passed').match(/(\d+)\s*\/\s*(\d+)/);
		const [, passedOne, totalOne] = cellOf(section, oneFails, 'Checks passed').match(/(\d+)\s*\/\s*(\d+)/);
		assert.equal(passedAll, totalAll);
		assert.equal(totalOne, totalAll);
		assert.equal(Number(passedOne), Number(totalOne) - 1);
	});

	test('should keep the C1 to C5 runs full when later cases exist at a later commit and full when the run covers the cases of its own commit', () => {
		const root = tempDir('history-full-casesat-');
		const oldId = 'aaaaaaaaaaaa-20260101000100';
		const oldPartialId = 'cccccccccccc-20260101000150';
		const newPartialId = 'bbbbbbbbbbbb-20260101000200';
		const newFullId = 'dddddddddddd-20260101000300';
		const everyCase = [...FULL_CASES, 'C8', 'C9'];
		const casesAtCommit = (commit, kind) => {
			if (kind !== 'task') return [];
			return commit === 'aaaaaaaaaaaa' ? FULL_CASES : everyCase;
		};
		stageHistoryRun(root, oldId, { results: allCasesResults() });
		stageHistoryRun(root, oldPartialId, { cases: ['C1', 'C2'], results: { C1: [{}, {}], C2: [{}, {}] } });
		stageHistoryRun(root, newPartialId, { results: allCasesResults() });
		stageHistoryRun(root, newFullId, { cases: everyCase, results: Object.fromEntries(everyCase.map((id) => [id, [{}, {}]])) });
		const history = runModule.buildHistory(root, { onMain, casesAt: casesAtCommit });
		assert.deepEqual(entryOf(history, oldId).fullKinds, ['task']);
		assert.deepEqual(entryOf(history, oldPartialId).fullKinds, []);
		assert.deepEqual(entryOf(history, newPartialId).fullKinds, []);
		assert.deepEqual(entryOf(history, newFullId).fullKinds, ['task']);
	});

	test('should ask casesAt for the commit of the plan of each run when it builds the history', () => {
		const root = tempDir('history-casesat-commit-');
		const runId = '0123456789ab-20260101000500';
		stageHistoryRun(root, runId, { results: allCasesResults() });
		const asked = [];
		runModule.buildHistory(root, {
			onMain,
			casesAt: (commit) => {
				asked.push(commit);
				return FULL_CASES;
			},
		});
		assert.ok(asked.includes('0123456789ab'));
	});

	test('should leave out the reps stored with another model than the plan when it counts', () => {
		const root = tempDir('history-model-');
		const runId = '0123456789ab-20260101000500';
		stageHistoryRun(root, runId, { cases: ['C1'], reps: 2, results: { C1: [{ tokens: 100_000 }, { tokens: 900_000, model: 'other-model' }] } });
		const entry = entryOf(runModule.buildHistory(root, { onMain, casesAt }), runId);
		assert.deepEqual(entry.passing, { C1: 1 });
		const section = runModule.renderHistorySection(runModule.buildHistory(root, { onMain, casesAt }));
		assert.equal(cellOf(section, runId, 'Tokens/rep'), '100k');
	});

	test('should list task in fullKinds when its plan covers every task case and leave it out otherwise', () => {
		const root = tempDir('history-full-');
		const fullId = '0123456789ab-20260101000100';
		const partialId = '0123456789ab-20260101000200';
		stageHistoryRun(root, fullId, { results: allCasesResults() });
		stageHistoryRun(root, partialId, { cases: ['C1', 'C2'], results: { C1: [{}, {}], C2: [{}, {}] } });
		const history = runModule.buildHistory(root, { onMain, casesAt });
		assert.deepEqual(entryOf(history, fullId).fullKinds, ['task']);
		assert.deepEqual(entryOf(history, partialId).fullKinds, []);
	});

	describe('fullKinds', () => {
		const resultsOf = (ids) => Object.fromEntries(ids.map((id) => [id, [{}, {}]]));
		const kindsOfRun = (cases, casesAtOverride = casesAtKinds) => {
			const root = tempDir('history-full-kinds-');
			const runId = '0123456789ab-20260101000100';
			stageHistoryRun(root, runId, { cases, results: resultsOf(cases) });
			return entryOf(runModule.buildHistory(root, { onMain, casesAt: casesAtOverride }), runId);
		};

		test('should list both kinds in KINDS order when the plan covers every case of each kind at its commit', () => {
			assert.deepEqual(kindsOfRun([...FULL_CASES, ...SETUP_CASES]).fullKinds, ['task', 'setup']);
		});

		test('should list epic after task and setup when the plan covers every case of each kind at its commit', () => {
			assert.deepEqual(kindsOfRun([...FULL_CASES, ...SETUP_CASES, ...EPIC_CASES], casesAtEveryKind).fullKinds, ['task', 'setup', 'epic']);
		});

		test('should leave epic reps out of Tokens/rep and Time/rep when the run has task and epic cases', () => {
			const root = tempDir('history-epic-columns-');
			const runId = '0123456789ab-20260101000100';
			stageHistoryRun(root, runId, {
				cases: ['C1', 'C13'],
				results: { C1: [{ tokens: 100_000, timeMs: 10_000 }], C13: [{ tokens: 900_000, timeMs: 90_000 }] },
			});
			const section = runModule.renderHistorySection(runModule.buildHistory(root, { onMain, casesAt }));
			assert.equal(cellOf(section, runId, 'Tokens/rep'), '100k');
			assert.equal(cellOf(section, runId, 'Time/rep'), '10s');
		});

		test('should list only setup when the plan covers every setup case and not every task case', () => {
			assert.deepEqual(kindsOfRun(SETUP_CASES).fullKinds, ['setup']);
		});

		test('should list only task when the plan covers every task case and part of the setup cases', () => {
			assert.deepEqual(kindsOfRun([...FULL_CASES, 'C6']).fullKinds, ['task']);
		});

		test('should not list a kind with no case at the commit when the plan covers every other case', () => {
			const entry = kindsOfRun(FULL_CASES, (_commit, kind) => (kind === 'task' ? FULL_CASES : []));
			assert.deepEqual(entry.fullKinds, ['task']);
		});

		test('should list no kind when no kind has a case at the commit', () => {
			assert.deepEqual(kindsOfRun(FULL_CASES, () => []).fullKinds, []);
		});

		test('should carry fullKinds and no full field in the entry', () => {
			const entry = kindsOfRun(FULL_CASES);
			assert.equal('full' in entry, false);
			assert.ok(Array.isArray(entry.fullKinds));
		});

		test('should ask casesAt for the commit of the run once per kind when it builds the history', () => {
			const root = tempDir('history-casesat-kinds-');
			stageHistoryRun(root, '0123456789ab-20260101000500', { results: allCasesResults() });
			const asked = [];
			runModule.buildHistory(root, {
				onMain,
				casesAt: (commit, kind) => {
					asked.push(`${commit}:${kind}`);
					return FULL_CASES;
				},
			});
			assert.ok(asked.includes('0123456789ab:task'), asked.join());
			assert.ok(asked.includes('0123456789ab:setup'), asked.join());
			assert.ok(asked.includes('0123456789ab:epic'), asked.join());
		});
	});

	test('should skip the results of a run when it has no plan', () => {
		const root = tempDir('history-noplan-');
		const orphanId = '0123456789ab-20260101000100';
		const runId = '0123456789ab-20260101000200';
		stageHistoryRun(root, orphanId, { withPlan: false, results: { C1: [{}] } });
		stageHistoryRun(root, runId, { cases: ['C1'], results: { C1: [{}, {}] } });
		const history = runModule.buildHistory(root, { onMain, casesAt });
		assert.equal(entryOf(history, orphanId), undefined);
		assert.equal(history.length, 1);
	});

	test('should give no entry to a run when it has no result files', () => {
		const root = tempDir('history-noresults-');
		const emptyId = '0123456789ab-20260101000100';
		const runId = '0123456789ab-20260101000200';
		stageHistoryRun(root, emptyId, {});
		stageHistoryRun(root, runId, { cases: ['C1'], results: { C1: [{}, {}] } });
		const history = runModule.buildHistory(root, { onMain, casesAt });
		assert.equal(entryOf(history, emptyId), undefined);
		assert.equal(history.length, 1);
	});

	test('should fall back to the commit as version when the commit has no tag to describe', () => {
		const root = tempDir('history-version-');
		const runId = 'ffffffffffff-20260101000100';
		stageHistoryRun(root, runId, { cases: ['C1'], commit: 'ffffffffffff', results: { C1: [{}, {}] } });
		assert.equal(entryOf(runModule.buildHistory(root, { onMain, casesAt }), runId).version, 'ffffffffffff');
	});

	test('should use the nearest tag of the package repo as version when the commit of the plan is a tagged commit', () => {
		const root = tempDir('history-tag-');
		const tag = 'v1.0.0';
		const commit = git(PACKAGE_ROOT, 'rev-list', '-n1', tag).trim().slice(0, 12);
		const runId = `${commit}-20260101000100`;
		stageHistoryRun(root, runId, { cases: ['C1'], commit, results: { C1: [{}, {}] } });
		assert.equal(entryOf(runModule.buildHistory(root, { onMain, casesAt }), runId).version, tag);
	});

	test('should order the entries chronologically by the timestamp of the run id when the ids sort differently', () => {
		const root = tempDir('history-order-');
		const januaryId = 'ffffffffffff-20260101000000';
		const februaryId = '000000000000-20260201000000';
		stageHistoryRun(root, januaryId, { cases: ['C1'], results: { C1: [{}, {}] } });
		stageHistoryRun(root, februaryId, { cases: ['C1'], results: { C1: [{}, {}] } });
		assert.deepEqual(
			runModule.buildHistory(root, { onMain, casesAt }).map((entry) => entry.runId),
			[januaryId, februaryId],
		);
	});

	test('should replace the entry of a run when its results change and the history is rebuilt', () => {
		const root = tempDir('history-regrade-');
		const runId = '0123456789ab-20260101000100';
		stageHistoryRun(root, runId, { cases: ['C1'], results: { C1: [{ pass: false }, { pass: false }] } });
		assert.equal(entryOf(runModule.buildHistory(root, { onMain, casesAt }), runId).passingTotal, 0);
		stageHistoryRun(root, runId, { cases: ['C1'], results: { C1: [{ pass: true }, { pass: true }] } });
		const history = runModule.buildHistory(root, { onMain, casesAt });
		assert.equal(history.length, 1);
		assert.equal(entryOf(history, runId).passingTotal, 2);
	});

	test('should omit a run when its plan commit is not on main', () => {
		const root = tempDir('history-offmain-');
		const mainId = 'aaaaaaaaaaaa-20260101000100';
		const branchId = 'bbbbbbbbbbbb-20260101000200';
		stageHistoryRun(root, mainId, { cases: ['C1'], results: { C1: [{}, {}] } });
		stageHistoryRun(root, branchId, { cases: ['C1'], results: { C1: [{}, {}] } });
		const history = runModule.buildHistory(root, { onMain: (commit) => commit === 'aaaaaaaaaaaa', casesAt });
		assert.deepEqual(
			history.map((entry) => entry.runId),
			[mainId],
		);
	});

	test('should sum the review rounds and the fix rounds of the stored reps counting null and absent as zero when it builds an entry', () => {
		const root = tempDir('history-rounds-');
		const runId = '0123456789ab-20260101000500';
		stageHistoryRun(root, runId, {
			cases: ['C1'],
			reps: 3,
			results: {
				C1: [{ reviewRounds: 2, process: processOf(1) }, { reviewRounds: null, process: processOf(null) }, { state: 'complete' }],
			},
		});
		const entry = entryOf(runModule.buildHistory(root, { onMain, casesAt }), runId);
		assert.equal(entry.reviewRounds, 2);
		assert.equal(entry.fixRounds, 1);
	});

	test('should sum the cost of the measured reps and count them leaving every unmeasured kind of rep out when it builds an entry', () => {
		const root = tempDir('history-cost-');
		const runId = '0123456789ab-20260101000500';
		const rawNoBlock = '# run metrics\n\nno block here\n';
		const rawBroken = '# run metrics\n\n<!-- run-metrics {not json} -->\n';
		const unmeasured = { tokens: unmeasuredTokens('the session log is missing'), phases: phasesOf() };
		stageHistoryRun(root, runId, {
			cases: ['C1'],
			reps: 7,
			results: {
				C1: [
					{ metrics: measuredMetrics([roleRow('orchestrator', 'sonnet', 1_000_000)]) },
					{ metrics: measuredMetrics([roleRow('orchestrator', 'sonnet', 617_000)]) },
					{ metrics: unmeasured },
					{},
					{ metrics: rawBroken },
					{ metrics: rawNoBlock },
					{ metrics: measuredMetrics([roleRow('orchestrator', 'mystery-model', 1_000_000)]) },
				],
			},
		});
		const entry = entryOf(runModule.buildHistory(root, { onMain, casesAt }), runId);
		assert.equal(entry.costUsd, 3.23);
		assert.equal(entry.measuredReps, 2);
	});

	test('should count the reps with a v2 block or a v4 block without byRoleModel as unmeasured when it builds an entry', () => {
		const root = tempDir('history-oldblocks-');
		const runId = '0123456789ab-20260101000500';
		const blockText = (block) => `# run metrics\n\n<!-- run-metrics ${JSON.stringify(block)} -->\n`;
		const v2 = blockText({ v: 2, phases: phasesOf() });
		const v4 = blockText({
			v: 4,
			phases: phasesOf(),
			tokens: { total: tokenBucket(500_000, 0), byRole: null, byModel: { sonnet: tokenBucket(500_000, 0) }, unmeasuredReason: null },
		});
		stageHistoryRun(root, runId, {
			cases: ['C1'],
			reps: 3,
			results: { C1: [{ metrics: v2 }, { metrics: v4 }, { metrics: measuredMetrics([roleRow('orchestrator', 'sonnet', 1_000_000)]) }] },
		});
		const entry = entryOf(runModule.buildHistory(root, { onMain, casesAt }), runId);
		assert.equal(entry.measuredReps, 1);
		assert.equal(entry.costUsd, 2);
	});

	test('should give a null cost, no measured reps and no other models when no rep is measured', () => {
		const root = tempDir('history-nocost-');
		const runId = '0123456789ab-20260101000500';
		stageHistoryRun(root, runId, { cases: ['C1'], reps: 2, results: { C1: [{}, {}] } });
		const entry = entryOf(runModule.buildHistory(root, { onMain, casesAt }), runId);
		assert.equal(entry.costUsd, null);
		assert.equal(entry.measuredReps, 0);
		assert.deepEqual(entry.otherModels, {});
	});

	test('should group the roles whose dominant model differs from the orchestrator by model sorted by model and role when it builds an entry', () => {
		const root = tempDir('history-models-');
		const runId = '0123456789ab-20260101000500';
		const rows = [
			roleRow('orchestrator', 'sonnet', 1_000_000),
			roleRow('orchestrator', 'haiku', 100_000),
			roleRow('implementer', 'sonnet', 300_000),
			roleRow('verify-runner', 'haiku', 200_000),
			roleRow('auditor', 'haiku', 100_000),
			roleRow('reviewer', 'opus', 500_000),
			roleRow('reviewer', 'haiku', 100_000),
		];
		stageHistoryRun(root, runId, {
			cases: ['C1'],
			reps: 2,
			results: { C1: [{ metrics: measuredMetrics(rows) }, { metrics: measuredMetrics(rows) }] },
		});
		const { otherModels } = entryOf(runModule.buildHistory(root, { onMain, casesAt }), runId);
		assert.deepEqual(otherModels, { haiku: ['auditor', 'verify-runner'], opus: ['reviewer'] });
		assert.deepEqual(Object.keys(otherModels), ['haiku', 'opus']);
	});

	test('should group the roles by the model of a stored leader main session when it builds an entry', () => {
		const root = tempDir('history-models-');
		const runId = '0123456789ab-20260101000500';
		const rows = [roleRow('leader', 'sonnet', 1_000_000), roleRow('reviewer', 'opus', 500_000), roleRow('verify-runner', 'sonnet', 100_000)];
		stageHistoryRun(root, runId, {
			cases: ['C1'],
			reps: 1,
			results: { C1: [{ metrics: measuredMetrics(rows) }] },
		});
		const { otherModels } = entryOf(runModule.buildHistory(root, { onMain, casesAt }), runId);
		assert.deepEqual(otherModels, { opus: ['reviewer'] });
	});

	test('should include a run when its plan commit is on main', () => {
		const root = tempDir('history-onmain-');
		const branchId = 'bbbbbbbbbbbb-20260101000200';
		stageHistoryRun(root, branchId, { cases: ['C1'], results: { C1: [{}, {}] } });
		const commits = [];
		const history = runModule.buildHistory(root, {
			onMain: (commit) => {
				commits.push(commit);
				return true;
			},
			casesAt,
		});
		assert.deepEqual(
			history.map((entry) => entry.runId),
			[branchId],
		);
		assert.deepEqual(commits, ['bbbbbbbbbbbb']);
	});
});

describe('renderHistorySection', () => {
	const fullId = '0123456789ab-20260101000500';
	const partialId = 'aaaaaaaaaaaa-20260102103000';

	function renderStaged({ full = true, partial = false } = {}) {
		const root = tempDir('history-render-');
		if (full)
			stageHistoryRun(root, fullId, {
				results: allCasesResults({
					C1: [
						{ pass: true, tokens: 120_000 },
						{ pass: false, tokens: 120_000 },
					],
				}),
			});
		if (partial) stageHistoryRun(root, partialId, { cases: ['C1'], results: { C1: [{}, {}] } });
		return runModule.renderHistorySection(runModule.buildHistory(root, { onMain, casesAt }));
	}

	test('should wrap the section in the history markers when it renders', () => {
		const section = renderStaged();
		assert.ok(section.includes(START));
		assert.ok(section.includes(END));
		assert.ok(section.indexOf(START) < section.indexOf(END));
	});

	test('should render a table row per run when the history has runs', () => {
		const section = renderStaged({ partial: true });
		const rows = section.split('\n').filter((line) => line.startsWith('|'));
		assert.ok(rows.length >= 4);
		assert.ok(rows.some((row) => row.includes('0123456789ab')));
		assert.ok(rows.some((row) => row.includes('aaaaaaaaaaaa')));
	});

	test('should render two xychart-beta charts when a full run exists', () => {
		const charts = chartsOf(renderStaged());
		assert.equal(charts.length, 2);
		for (const chart of charts) assert.match(chart, /xychart-beta/);
	});

	test('should label the x axis with the version and the month-day hour-minute of the run when it renders the charts', () => {
		for (const chart of chartsOf(renderStaged())) assert.ok(chart.includes('0123456789ab 01-01 00:05'));
	});

	test('should plot the pass rate in percent and the tokens per rep in thousands under the Tokens/rep title when it renders the charts', () => {
		const [passChart, tokensChart] = chartsOf(renderStaged());
		assert.match(passChart, /\[[^\]]*\b90\b[^\]]*\]/);
		assert.match(tokensChart, /title "[^"]*Tokens\/rep[^"]*"/);
		assert.doesNotMatch(tokensChart, /Median tokens/);
		assert.match(tokensChart, /line \[[^\]]*\b104\b[^\]]*\]/);
	});

	test('should keep a partial run in the table and out of the charts when it does not cover every case', () => {
		const section = renderStaged({ partial: true });
		assert.ok(section.split('\n').some((line) => line.startsWith('|') && line.includes('aaaaaaaaaaaa')));
		for (const chart of chartsOf(section)) assert.ok(!chart.includes('aaaaaaaaaaaa'));
		assert.equal(chartsOf(section).length, 2);
	});

	test('should render the table rows and the chart x axis in chronological order when the run ids sort differently', () => {
		const root = tempDir('history-render-order-');
		stageHistoryRun(root, 'ffffffffffff-20260101000000', { results: allCasesResults() });
		stageHistoryRun(root, '000000000000-20260201000000', { results: allCasesResults() });
		const section = runModule.renderHistorySection(runModule.buildHistory(root, { onMain, casesAt }));
		const rows = section.split('\n').filter((line) => line.startsWith('| [2026'));
		assert.equal(rows.length, 2);
		assert.ok(rows[0].includes('2026-01-01'));
		assert.ok(rows[1].includes('2026-02-01'));
		for (const chart of chartsOf(section)) assert.ok(chart.indexOf('ffffffffffff 01-01') < chart.indexOf('000000000000 02-01'));
	});

	test('should render the table and no charts when no run is full', () => {
		const section = renderStaged({ full: false, partial: true });
		assert.equal(chartsOf(section).length, 0);
		assert.doesNotMatch(section, /xychart-beta/);
		assert.ok(section.split('\n').some((line) => line.startsWith('|') && line.includes('aaaaaaaaaaaa')));
	});

	describe('rounds, cost and models columns', () => {
		const rowOf = (section, runId) => section.split('\n').find((line) => line.startsWith('|') && line.includes(runId.slice(0, 12)));
		const cellsOf = (row) =>
			row
				.split('|')
				.slice(1, -1)
				.map((cell) => cell.trim());
		const sectionOf = (stageOptions) => {
			const root = tempDir('history-render-columns-');
			const runId = '0123456789ab-20260101000500';
			stageHistoryRun(root, runId, stageOptions);
			return { runId, section: runModule.renderHistorySection(runModule.buildHistory(root, { onMain, casesAt })) };
		};

		test('should render the new header when it renders the table', () => {
			const header = headerCellsOf(renderStaged());
			for (const column of [
				'Date',
				'Version',
				'Model',
				'Checks passed',
				'Tokens/rep',
				'Time/rep',
				'Review rounds',
				'Fix rounds',
				'Est. cost (USD)',
				'Other models',
				'Kinds',
			]) {
				assert.ok(header.includes(column), column);
			}
			assert.equal(header.includes('Full'), false);
			assert.equal(header.includes('Median tokens'), false);
			assert.equal(header.includes('Median time'), false);
		});

		test('should link the date to the summary of the run when it renders a row', () => {
			const { runId, section } = sectionOf({ cases: ['C1'], results: { C1: [{}, {}] } });
			assert.equal(cellsOf(rowOf(section, runId))[0], `[2026-01-01T00:05:00Z](results/${runId}/summary.md)`);
		});

		test('should render readable tokens and time when it renders a row', () => {
			const { runId, section } = sectionOf({
				cases: ['C1'],
				results: {
					C1: [
						{ tokens: 812_345, timeMs: 319_000 },
						{ tokens: 812_345, timeMs: 319_000 },
					],
				},
			});
			assert.equal(cellOf(section, runId, 'Tokens/rep'), '812k');
			assert.equal(cellOf(section, runId, 'Time/rep'), '5m 19s');
		});

		test('should render the rounds, the cost with its measured reps and the other models when the run has metrics', () => {
			const metrics = measuredMetrics([roleRow('orchestrator', 'sonnet', 1_000_000), roleRow('reviewer', 'opus', 500_000)]);
			const { runId, section } = sectionOf({
				cases: ['C1'],
				reps: 2,
				results: {
					C1: [
						{ reviewRounds: 2, process: processOf(1), metrics },
						{ reviewRounds: 1, process: processOf(3) },
					],
				},
			});
			assert.equal(cellOf(section, runId, 'Review rounds'), '3');
			assert.equal(cellOf(section, runId, 'Fix rounds'), '4');
			assert.equal(cellOf(section, runId, 'Est. cost (USD)'), '4.00 (1/2)');
			assert.equal(cellOf(section, runId, 'Other models'), 'opus: reviewer');
		});

		test('should join the roles of one model and separate the models when several models differ from the orchestrator', () => {
			const metrics = measuredMetrics([
				roleRow('orchestrator', 'sonnet', 1_000_000),
				roleRow('verify-runner', 'haiku', 200_000),
				roleRow('auditor', 'haiku', 100_000),
				roleRow('reviewer', 'opus', 500_000),
			]);
			const { runId, section } = sectionOf({ cases: ['C1'], reps: 1, results: { C1: [{ metrics }] } });
			assert.equal(cellOf(section, runId, 'Other models'), 'haiku: auditor, verify-runner · opus: reviewer');
		});

		test('should render a dash in the cost and models cells and zero rounds when the run has no measured rep', () => {
			const { runId, section } = sectionOf({ cases: ['C1'], reps: 2, results: { C1: [{}, {}] } });
			assert.equal(cellOf(section, runId, 'Review rounds'), '0');
			assert.equal(cellOf(section, runId, 'Fix rounds'), '0');
			assert.equal(cellOf(section, runId, 'Est. cost (USD)'), '-');
			assert.equal(cellOf(section, runId, 'Other models'), '-');
		});
	});

	describe('kinds column and charts by kind', () => {
		const resultsOf = (ids) => Object.fromEntries(ids.map((id) => [id, [{}, {}]]));
		const renderRuns = (specs) => {
			const root = tempDir('history-kinds-render-');
			for (const [runId, cases] of specs) stageHistoryRun(root, runId, { cases, results: resultsOf(cases) });
			return runModule.renderHistorySection(runModule.buildHistory(root, { onMain, casesAt: casesAtKinds }));
		};
		const taskId = '111111111111-20260101000000';
		const setupId = '222222222222-20260102000000';
		const bothId = '333333333333-20260103000000';
		const mixedId = '444444444444-20260104000000';
		const partialId = '555555555555-20260105000000';

		test('should write each kind of the run as full or partial in KINDS order when it renders the Kinds cell', () => {
			const section = renderRuns([
				[taskId, FULL_CASES],
				[setupId, SETUP_CASES],
				[bothId, [...FULL_CASES, ...SETUP_CASES]],
				[mixedId, [...FULL_CASES, 'C6']],
				[partialId, ['C1', 'C2']],
			]);
			assert.equal(cellOf(section, taskId, 'Kinds'), 'task full');
			assert.equal(cellOf(section, setupId, 'Kinds'), 'setup full');
			assert.equal(cellOf(section, bothId, 'Kinds'), 'task full, setup full');
			assert.equal(cellOf(section, mixedId, 'Kinds'), 'task full, setup partial');
			assert.equal(cellOf(section, partialId, 'Kinds'), 'task partial');
		});

		test('should plot only the runs full for task in both charts when other runs are full for setup or partial', () => {
			const section = renderRuns([
				[taskId, FULL_CASES],
				[setupId, SETUP_CASES],
				[bothId, [...FULL_CASES, ...SETUP_CASES]],
				[partialId, ['C1', 'C2']],
			]);
			const charts = chartsOf(section);
			assert.equal(charts.length, 2);
			for (const chart of charts) {
				assert.ok(chart.includes('111111111111 01-01'), chart);
				assert.ok(chart.includes('333333333333 01-03'), chart);
				assert.ok(!chart.includes('222222222222'), chart);
				assert.ok(!chart.includes('555555555555'), chart);
			}
		});

		test('should render no chart when only a run full for setup exists', () => {
			assert.equal(chartsOf(renderRuns([[setupId, SETUP_CASES]])).length, 0);
		});
	});

	describe('full runs without tokens', () => {
		const withTokensId = '111111111111-20260101000000';
		const nullTokensId = '222222222222-20260201000000';
		const nullTokensResults = () =>
			Object.fromEntries(
				FULL_CASES.map((id) => [
					id,
					[
						{ state: 'incomplete', pass: false, tokens: null },
						{ state: 'incomplete', pass: false, tokens: null },
					],
				]),
			);

		test('should leave a full run with null tokens out of the tokens chart and keep it in the table and the pass rate chart when another full run has tokens', () => {
			const root = tempDir('history-null-tokens-');
			stageHistoryRun(root, withTokensId, { results: allCasesResults() });
			stageHistoryRun(root, nullTokensId, { results: nullTokensResults() });
			const section = runModule.renderHistorySection(runModule.buildHistory(root, { onMain, casesAt }));
			const [passChart, tokensChart] = chartsOf(section);
			assert.equal(chartsOf(section).length, 2);
			assert.ok(passChart.includes('222222222222 02-01 00:00'));
			assert.ok(tokensChart.includes('111111111111 01-01 00:00'));
			assert.ok(!tokensChart.includes('222222222222'));
			assert.doesNotMatch(tokensChart, /line \[[^\]]*\b0\b/);
			const row = section.split('\n').find((line) => line.startsWith('|') && line.includes('222222222222'));
			assert.match(row, /\| - \|/);
		});

		test('should render only the pass rate chart when no full run has tokens', () => {
			const root = tempDir('history-no-tokens-');
			stageHistoryRun(root, nullTokensId, { results: nullTokensResults() });
			const section = runModule.renderHistorySection(runModule.buildHistory(root, { onMain, casesAt }));
			const charts = chartsOf(section);
			assert.equal(charts.length, 1);
			assert.match(charts[0], /Pass rate/);
			assert.doesNotMatch(chartsOf(section).join('\n'), /Tokens\/rep/);
		});
	});
});

describe('gradeRun history', () => {
	let counter = 0;
	const newRunId = () => `abcdef012345-2026020100000${counter++}`;
	const gradeArgs = (bare, runId) => ['grade', '--run', runId, '--repo', bare];
	const commitCount = (bare) => Number(git(bare, 'rev-list', '--count', 'main').trim());

	async function stageAndGrade({ readme = '# Evals\n\nintro text\n', extra = {} } = {}) {
		const bare = bareRepo();
		const runId = newRunId();
		pushRepBranch(bare, runId, 'C1', { rep: 1 });
		stagePlan(bare, runId, [1]);
		if (readme !== null || Object.keys(extra).length > 0) pushToMain(bare, { ...(readme === null ? {} : { 'README.md': readme }), ...extra });
		const before = commitCount(bare);
		await withSilencedStdout(() => main(gradeArgs(bare, runId), { install: noop, onMain }));
		return { bare, runId, before };
	}

	test('should write results/history.json and the README section in one commit with the summary when it grades', async () => {
		const { bare, runId, before } = await stageAndGrade();
		assert.equal(commitCount(bare), before + 1);
		const changed = git(bare, 'show', '--name-only', '--format=', 'main').split('\n');
		for (const file of ['results/history.json', 'README.md', `results/${runId}/summary.md`]) assert.ok(changed.includes(file), file);
		const history = JSON.parse(remoteFile(bare, 'main', 'results/history.json'));
		assert.equal(history.length, 1);
		assert.equal(history[0].runId, runId);
		assert.ok(remoteFile(bare, 'main', 'README.md').includes(START));
	});

	test('should write the by role and by phase sections in the summary and the new columns in the README when it grades', async () => {
		const { bare, runId } = await stageAndGrade();
		const summary = remoteFile(bare, 'main', `results/${runId}/summary.md`);
		assert.ok(summary.split('\n').includes('## By role'));
		assert.ok(summary.split('\n').includes('## By phase'));
		const readme = remoteFile(bare, 'main', 'README.md');
		const header = headerCellsOf(readme);
		for (const column of ['Checks passed', 'Tokens/rep', 'Time/rep']) assert.ok(header.includes(column), column);
		assert.ok(readme.includes(`[2026-02-01T00:00:0`));
		assert.ok(readme.includes(`](results/${runId}/summary.md)`));
		const [entry] = JSON.parse(remoteFile(bare, 'main', 'results/history.json'));
		for (const field of ['reviewRounds', 'fixRounds', 'costUsd', 'measuredReps', 'otherModels']) assert.ok(Object.hasOwn(entry, field), field);
	});

	test('should append the section and leave the rest of the README untouched when the markers are absent', async () => {
		const { bare } = await stageAndGrade({ readme: '# Evals\n\nintro text\n' });
		const readme = remoteFile(bare, 'main', 'README.md');
		assert.ok(readme.startsWith('# Evals\n\nintro text\n'));
		assert.ok(readme.indexOf(START) > readme.indexOf('intro text'));
	});

	test('should create the README with the section when main has none', async () => {
		const { bare } = await stageAndGrade({ readme: null });
		const readme = remoteFile(bare, 'main', 'README.md');
		assert.ok(readme.includes(START));
		assert.ok(readme.includes(END));
	});

	test('should replace the section between the markers and keep the text around it when the markers are present', async () => {
		const readme = `# Evals\n\nbefore\n\n${START}\nstale content\n${END}\n\nafter\n`;
		const { bare } = await stageAndGrade({ readme });
		const updated = remoteFile(bare, 'main', 'README.md');
		assert.ok(!updated.includes('stale content'));
		assert.equal(updated.split(START).length, 2);
		assert.equal(updated.split(END).length, 2);
		assert.ok(updated.startsWith('# Evals\n\nbefore\n\n'));
		assert.ok(updated.endsWith('\n\nafter\n'));
	});

	test('should keep one row for the run when it is graded again', async () => {
		const { bare, runId } = await stageAndGrade();
		await withSilencedStdout(() => main(gradeArgs(bare, runId), { install: noop, onMain }));
		const history = JSON.parse(remoteFile(bare, 'main', 'results/history.json'));
		assert.equal(history.filter((entry) => entry.runId === runId).length, 1);
		const readme = remoteFile(bare, 'main', 'README.md');
		assert.equal(readme.split(START).length, 2);
	});
});

describe('findMainBaseline', () => {
	const entry = (runId, model, fullKinds = ['task']) => ({ runId, model, fullKinds });

	test('should take the latest entry full for the kind when the history has entries full for another kind', () => {
		const history = [
			entry('t1', 'sonnet'),
			entry('s1', 'sonnet', ['setup']),
			entry('t2', 'sonnet'),
			entry('s2', 'sonnet', ['setup']),
			entry('t3', 'sonnet'),
		];
		assert.equal(runModule.findMainBaseline(history, 'sonnet', undefined, 'task')?.runId, 't3');
		assert.equal(runModule.findMainBaseline(history, 'sonnet', undefined, 'setup')?.runId, 's2');
	});

	test('should take an entry full for several kinds as the baseline of each of them', () => {
		const history = [entry('b1', 'sonnet', ['task', 'setup'])];
		assert.equal(runModule.findMainBaseline(history, 'sonnet', undefined, 'task')?.runId, 'b1');
		assert.equal(runModule.findMainBaseline(history, 'sonnet', undefined, 'setup')?.runId, 'b1');
	});

	test('should return undefined when no entry is full for the kind', () => {
		assert.equal(runModule.findMainBaseline([entry('t1', 'sonnet'), entry('p1', 'sonnet', [])], 'sonnet', undefined, 'setup'), undefined);
	});

	test('should leave out the entry of the run being graded when it resolves the baseline of a kind', () => {
		const history = [entry('s1', 'sonnet', ['setup']), entry('s2', 'sonnet', ['setup'])];
		assert.equal(runModule.findMainBaseline(history, 'sonnet', 's2', 'setup')?.runId, 's1');
	});

	test('should read a rebuilt entry with fullKinds task as full for task only', () => {
		const rebuilt = [entry('old', 'sonnet')];
		assert.equal(runModule.findMainBaseline(rebuilt, 'sonnet', undefined, 'task')?.runId, 'old');
		assert.equal(runModule.findMainBaseline(rebuilt, 'sonnet', undefined, 'setup'), undefined);
	});

	test('should not match a different model family for the kind', () => {
		assert.equal(runModule.findMainBaseline([entry('s1', 'opus', ['setup'])], 'claude-sonnet-5-5', undefined, 'setup'), undefined);
	});

	test('should match a stored alias when the model is the full id', () => {
		assert.equal(runModule.findMainBaseline([entry('r1', 'sonnet')], 'claude-sonnet-5-5')?.runId, 'r1');
	});

	test('should match a stored full id when the model is the alias', () => {
		assert.equal(runModule.findMainBaseline([entry('r1', 'claude-sonnet-5-5')], 'sonnet')?.runId, 'r1');
	});

	test('should not match a different model family when resolving', () => {
		assert.equal(runModule.findMainBaseline([entry('r1', 'opus'), entry('r2', 'claude-opus-4-7')], 'claude-sonnet-5-5'), undefined);
		assert.equal(runModule.findMainBaseline([entry('r1', 'sonnet')], 'claude-opus-4-7'), undefined);
	});
});

describe('gradeRun --baseline main', () => {
	let counter = 0;
	const newRunId = () => `abcdef012345-2026030100000${counter++}`;
	const olderId = '111111111111-20260101000000';
	const latestId = '222222222222-20260102000000';

	function stagedHistoryFiles(specs) {
		const root = tempDir('baseline-main-');
		for (const [runId, options] of specs) stageHistoryRun(root, runId, options);
		return Object.fromEntries(filesUnder(root).map((path) => [path.slice(root.length + 1), readFileSync(path, 'utf8')]));
	}

	const fullResults = () => allCasesResults();

	async function gradeAgainst(specs, deps = {}) {
		const bare = bareRepo();
		const runId = newRunId();
		pushRepBranch(bare, runId, 'C1', { rep: 1 });
		pushToMain(bare, stagedHistoryFiles(specs));
		stagePlan(bare, runId, [1]);
		const failure = await withSilencedStdout(() =>
			main(['grade', '--run', runId, '--repo', bare, '--baseline', 'main'], { install: noop, onMain, casesAt, ...deps }),
		).then(
			() => undefined,
			(error) => error,
		);
		assert.equal(failure?.message, undefined);
		return remoteFile(bare, 'main', `results/${runId}/summary.md`);
	}

	test('should pick the latest full history entry of the same model when the baseline is main', async () => {
		const summary = await gradeAgainst([
			[olderId, { results: fullResults() }],
			[latestId, { results: fullResults() }],
			['333333333333-20260103000000', { model: 'other-model', results: fullResults() }],
			['444444444444-20260104000000', { cases: ['C1'], results: { C1: [{}, {}] } }],
		]);
		assert.ok(summary.split('\n').includes(`Baseline: ${latestId}`));
	});

	test('should ignore a full entry whose commit is not on main when the baseline is main', async () => {
		const summary = await gradeAgainst(
			[
				[olderId, { results: fullResults() }],
				[latestId, { results: fullResults() }],
			],
			{ onMain: (commit) => commit !== '222222222222' },
		);
		assert.ok(summary.split('\n').includes(`Baseline: ${olderId}`));
	});

	test('should grade with no baseline when no full entry of the same model exists', async () => {
		const summary = await gradeAgainst([
			['333333333333-20260103000000', { model: 'other-model', results: fullResults() }],
			['444444444444-20260104000000', { cases: ['C1'], results: { C1: [{}, {}] } }],
		]);
		assert.ok(!summary.includes('Baseline:'));
		assert.ok(summary.split('\n').includes('No baseline: no comparison'));
	});

	test('should compare against a stored run saved under the model alias when the plan model is the full id', async () => {
		const summary = await gradeAgainst([[latestId, { model: 'sonnet', results: fullResults() }]]);
		const lines = summary.split('\n');
		assert.ok(lines.includes(`Baseline: ${latestId}`));
		assert.ok(!lines.includes('No baseline: no comparison'));
	});

	async function regrade(specs, runId) {
		const bare = bareRepo();
		pushToMain(bare, stagedHistoryFiles(specs));
		await withSilencedStdout(() => main(['grade', '--run', runId, '--repo', bare, '--baseline', 'main'], { install: noop, onMain, casesAt }));
		return remoteFile(bare, 'main', `results/${runId}/summary.md`);
	}

	test('should resolve the baseline to the previous full main run when a full on-main run is graded again', async () => {
		const ownId = '555555555555-20260105000000';
		const summary = await regrade(
			[
				[olderId, { results: fullResults() }],
				[ownId, { results: fullResults() }],
			],
			ownId,
		);
		const lines = summary.split('\n');
		assert.ok(lines.includes(`Baseline: ${olderId}`));
		assert.ok(!lines.includes(`Baseline: ${ownId}`));
	});

	test('should grade with no baseline when the only full main run is the one graded again', async () => {
		const ownId = '555555555555-20260105000000';
		const summary = await regrade([[ownId, { results: fullResults() }]], ownId);
		assert.ok(!summary.includes('Baseline:'));
		assert.ok(summary.split('\n').includes('No baseline: no comparison'));
	});
});

describe('gradeRun per-kind baselines', () => {
	let counter = 0;
	const newRunId = () => `abcdef012345-2026040100000${counter++}`;
	const taskRunId = '111111111111-20260101000000';
	const setupRunId = '222222222222-20260102000000';
	const mixedRunId = '333333333333-20260103000000';
	const resultsOf = (ids) => Object.fromEntries(ids.map((id) => [id, [{}, {}]]));
	const taskHistory = [taskRunId, { results: allCasesResults() }];
	const setupHistory = [setupRunId, { cases: SETUP_CASES, results: resultsOf(SETUP_CASES) }];
	function stagedFiles(specs) {
		const root = tempDir('per-kind-main-');
		for (const [runId, options] of specs) stageHistoryRun(root, runId, options);
		return Object.fromEntries(filesUnder(root).map((path) => [path.slice(root.length + 1), readFileSync(path, 'utf8')]));
	}

	async function grade(specs, caseIds, { args = ['--baseline', 'main'], deps = {} } = {}) {
		const bare = bareRepo();
		const runId = newRunId();
		const branches = caseIds.map((caseId) => ({ caseId, rep: 1, branch: `run/${runId}/${caseId}/rep-1` }));
		for (const { caseId } of branches) pushRepBranch(bare, runId, caseId, { rep: 1, ...(caseId === 'C6' ? { records: false } : {}) });
		const plan = { runId, commit: runId.slice(0, 12), model: 'claude-sonnet-5-5', cases: caseIds, reps: 1, branches };
		pushToMain(bare, { ...stagedFiles(specs), [`runs/${runId}/plan.json`]: `${JSON.stringify(plan, null, 2)}\n` });
		const printed = await withSilencedStdout(() =>
			main(['grade', '--run', runId, '--repo', bare, ...args], { install: noop, onMain, casesAt: casesAtKinds, ...deps }),
		);
		return { summary: remoteFile(bare, 'main', `results/${runId}/summary.md`), printed };
	}

	const hasLine = (section, line) => section.split('\n').includes(line);

	test('should compare each kind with the last full run of that kind when the history has a full task run and a full setup run', async () => {
		const { summary } = await grade([taskHistory, setupHistory], ['C1', 'C6']);
		assert.ok(hasLine(sectionOf(summary, 'task'), `Baseline: ${taskRunId}`), summary);
		assert.ok(hasLine(sectionOf(summary, 'setup'), `Baseline: ${setupRunId}`), summary);
		assert.ok(!sectionOf(summary, 'task').includes(setupRunId));
		assert.ok(!sectionOf(summary, 'setup').includes(taskRunId));
	});

	test('should pick the latest full run of each kind when the history has several', async () => {
		const { summary } = await grade(
			[taskHistory, setupHistory, [mixedRunId, { cases: [...FULL_CASES, ...SETUP_CASES], results: resultsOf([...FULL_CASES, ...SETUP_CASES]) }]],
			['C1', 'C6'],
		);
		assert.ok(hasLine(sectionOf(summary, 'task'), `Baseline: ${mixedRunId}`), summary);
		assert.ok(hasLine(sectionOf(summary, 'setup'), `Baseline: ${mixedRunId}`), summary);
	});

	test('should compare a setup-only run with the last full setup run and write no task section', async () => {
		const { summary } = await grade([taskHistory, setupHistory], ['C6']);
		assert.ok(hasLine(sectionOf(summary, 'setup'), `Baseline: ${setupRunId}`), summary);
		assert.equal(sectionOf(summary, 'task'), undefined);
	});

	test('should write the no-baseline line in the setup section and not throw when the history has no setup run', async () => {
		const { summary } = await grade([taskHistory], ['C1', 'C6']);
		assert.ok(hasLine(sectionOf(summary, 'task'), `Baseline: ${taskRunId}`), summary);
		assert.ok(hasLine(sectionOf(summary, 'setup'), 'No baseline: no comparison'), summary);
		assert.doesNotMatch(sectionOf(summary, 'setup'), /Baseline:/);
	});

	test('should not throw and leave setup without baseline when the stored runs sit at a commit with no setup case', async () => {
		const { summary } = await grade([taskHistory], ['C1', 'C6'], { deps: { casesAt: (_commit, kind) => (kind === 'task' ? FULL_CASES : []) } });
		assert.ok(hasLine(sectionOf(summary, 'setup'), 'No baseline: no comparison'), summary);
	});

	test('should apply an explicit baseline run id to every kind with cases in the run', async () => {
		const explicitId = '444444444444-20260104000000';
		const { summary } = await grade(
			[taskHistory, setupHistory, [explicitId, { cases: ['C1', 'C6'], results: resultsOf(['C1', 'C6']) }]],
			['C1', 'C6'],
			{ args: ['--baseline', explicitId] },
		);
		assert.ok(hasLine(sectionOf(summary, 'task'), `Baseline: ${explicitId}`), summary);
		assert.ok(hasLine(sectionOf(summary, 'setup'), `Baseline: ${explicitId}`), summary);
	});

	test('should leave a kind without baseline and not throw when the explicit baseline run holds no results for that kind', async () => {
		const explicitId = '444444444444-20260104000000';
		const { summary } = await grade([taskHistory, [explicitId, { cases: ['C1'], results: resultsOf(['C1']) }]], ['C1', 'C6'], {
			args: ['--baseline', explicitId],
		});
		assert.ok(hasLine(sectionOf(summary, 'task'), `Baseline: ${explicitId}`), summary);
		assert.ok(hasLine(sectionOf(summary, 'setup'), 'No baseline: no comparison'), summary);
		assert.doesNotMatch(sectionOf(summary, 'setup'), /Baseline:/);
	});

	test('should judge each kind over its own cases when the baseline holds both kinds and only the setup case got worse', async () => {
		const reps = 15;
		const mainId = '555555555555-20260105000000';
		const gradedId = '666666666666-20260106000000';
		const repsOf = (extra = {}) => Array.from({ length: reps }, () => extra);
		const failing = { pass: false, graders: { hiddenTests: false } };
		const mixedCases = [...FULL_CASES, ...SETUP_CASES];
		const root = tempDir('per-kind-pooling-');
		stageHistoryRun(root, mainId, {
			cases: mixedCases,
			reps,
			results: Object.fromEntries(mixedCases.map((id) => [id, repsOf({ graders: { hiddenTests: true } })])),
		});
		stageHistoryRun(root, gradedId, { cases: ['C1', 'C6'], reps, results: { C1: repsOf({ graders: { hiddenTests: true } }), C6: repsOf(failing) } });
		const bare = bareRepo();
		pushToMain(bare, Object.fromEntries(filesUnder(root).map((path) => [path.slice(root.length + 1), readFileSync(path, 'utf8')])));
		await withSilencedStdout(() =>
			main(['grade', '--run', gradedId, '--repo', bare, '--baseline', 'main'], { install: noop, onMain, casesAt: casesAtKinds }),
		);
		const summary = remoteFile(bare, 'main', `results/${gradedId}/summary.md`);
		const qualityOf = (kind) => sectionOf(summary, kind).match(/^\| quality \|.*$/m)?.[0];
		assert.ok(hasLine(sectionOf(summary, 'task'), `Baseline: ${mainId}`), summary);
		assert.ok(hasLine(sectionOf(summary, 'setup'), `Baseline: ${mainId}`), summary);
		assert.doesNotMatch(qualityOf('task'), /worse/);
		assert.match(qualityOf('setup'), /worse/);
	});

	test('should print one terminal section per kind with the kind baseline state when the run has both kinds', async () => {
		const { printed } = await grade([taskHistory], ['C1', 'C6']);
		const lines = printed.split('\n');
		assert.ok(lines.indexOf('## task') < lines.indexOf('## setup'), printed);
		assert.ok(sectionOf(printed, 'setup').split('\n').includes('Sin línea base: no hay comparación'), printed);
		assert.ok(!sectionOf(printed, 'task').includes('Sin línea base'), printed);
	});

	test('should write the overall verdict inconclusive when a setup-only run has no setup baseline and tokens lower is expected', async () => {
		const { summary } = await grade([taskHistory], ['C6'], { args: ['--baseline', 'main', '--expect', 'tokens lower'] });
		assert.ok(summary.split('\n').includes('Expectation: tokens lower — inconclusive'), summary);
	});

	test('should write the overall verdict inconclusive when the only judged kind is setup and its tokens read no data', async () => {
		const { summary } = await grade([taskHistory, setupHistory], ['C6'], { args: ['--baseline', 'main', '--expect', 'tokens lower'] });
		assert.ok(summary.split('\n').includes('Expectation: tokens lower — inconclusive'), summary);
		for (const pillar of ['tokens', 'est. cost', 'time']) assert.match(sectionOf(summary, 'setup'), new RegExp(`\\| ${pillar} \\| no data \\|`));
	});

	describe('unknown kind', () => {
		test('should reject naming the case and the allowed kinds when a case of the plan has an unknown kind', async () => {
			const caseDir = join(EVAL_DIR, 'cases', 'CZ-bad-kind');
			write(caseDir, 'case.json', JSON.stringify({ kind: 'bogus', grade: PASS_COMMAND, traps: [] }));
			write(caseDir, 'task.md', 'x\n');
			write(caseDir, 'expected.md', 'x\n');
			try {
				await assert.rejects(
					() => grade([], ['CZ-bad-kind'], { args: [] }),
					(error) => ['CZ-bad-kind', 'bogus', 'task', 'setup'].every((part) => error.message.includes(part)),
				);
			} finally {
				rmSync(caseDir, { recursive: true, force: true });
			}
		});
	});
});

describe('defaultOnMain', () => {
	function mainClone({ shallow = false } = {}) {
		const bare = bareRepo();
		const work = tempDir('on-main-work-');
		git(work, 'init', '-q', '-b', 'main');
		git(work, 'remote', 'add', 'origin', bare);
		write(work, 'a.txt', 'a\n');
		git(work, 'add', '-A');
		git(work, 'commit', '-q', '-m', 'test: first');
		const first = git(work, 'rev-parse', 'HEAD').trim();
		write(work, 'b.txt', 'b\n');
		git(work, 'add', '-A');
		git(work, 'commit', '-q', '-m', 'test: second');
		const second = git(work, 'rev-parse', 'HEAD').trim();
		git(work, 'push', '-q', 'origin', 'main');
		git(work, 'checkout', '-q', '-b', 'side');
		write(work, 'c.txt', 'c\n');
		git(work, 'add', '-A');
		git(work, 'commit', '-q', '-m', 'test: side only');
		const sideOnly = git(work, 'rev-parse', 'HEAD').trim();
		git(work, 'push', '-q', 'origin', 'side');
		const clone = tempDir('on-main-clone-');
		const depth = shallow ? ['--depth', '1', '--no-single-branch'] : [];
		git(clone, 'clone', '-q', ...depth, shallow ? `file://${bare}` : bare, '.');
		git(clone, 'fetch', '-q', 'origin', 'side');
		return { clone, first, second, sideOnly };
	}

	test('should return false when the commit does not exist', () => {
		const { clone } = mainClone();
		assert.equal(runModule.defaultOnMain('000000000000', clone), false);
	});

	test('should return true when the commit is reachable from origin/main', () => {
		const { clone, first } = mainClone();
		assert.equal(runModule.defaultOnMain(first.slice(0, 12), clone), true);
	});

	test('should return false when the commit exists only on a branch that is not main', () => {
		const { clone, sideOnly } = mainClone();
		assert.equal(runModule.defaultOnMain(sideOnly.slice(0, 12), clone), false);
	});

	test('should return false when the repository has no origin/main', () => {
		const lone = tempDir('on-main-lone-');
		git(lone, 'init', '-q', '-b', 'main');
		write(lone, 'a.txt', 'a\n');
		git(lone, 'add', '-A');
		git(lone, 'commit', '-q', '-m', 'test: only');
		assert.equal(runModule.defaultOnMain(git(lone, 'rev-parse', 'HEAD').trim().slice(0, 12), lone), false);
	});

	test('should unshallow the clone and return true when the commit is on main beyond the shallow history', () => {
		const { clone, first } = mainClone({ shallow: true });
		assert.equal(git(clone, 'rev-parse', '--is-shallow-repository').trim(), 'true');
		assert.equal(runModule.defaultOnMain(first.slice(0, 12), clone), true);
		assert.equal(git(clone, 'rev-parse', '--is-shallow-repository').trim(), 'false');
	});
});

describe('gradeRun pillars and expectation', () => {
	const CASE_PROCESS_CHECKS = {
		C1: ['P2', 'P4', 'P7'],
		C2: ['P2', 'P4', 'P5', 'P7'],
		C3: ['P2', 'P4', 'P5', 'P7'],
		C4: ['P2', 'P4', 'P7'],
		C5: ['P2', 'P4', 'P5', 'P7'],
	};
	const CASE_GRADERS = (caseId) => ['hiddenTests', 'scope', 'no-disabled-tests', 'untouched', ...(caseId === 'C5' ? ['result-has-doubt'] : [])];

	function storedRep(caseId, [tokens, timeMs, failed = [], state = 'complete']) {
		if (state === 'timeout') return { pass: false, state, timedOut: true, graders: {}, tokens: null, timeMs: null, reviewRounds: null };
		const processChecks = CASE_PROCESS_CHECKS[caseId].map((id) => ({ id, pass: !failed.includes(id) }));
		const processPass = processChecks.every((check) => check.pass);
		return {
			state,
			pass: state === 'complete' && failed.length === 0,
			tokens,
			timeMs,
			reviewRounds: 1,
			graders: { ...Object.fromEntries(CASE_GRADERS(caseId).map((name) => [name, !failed.includes(name)])), process: processPass },
			process: { pass: processPass, checks: processChecks, counters: { fixRounds: 0 } },
		};
	}

	const RUN_6633 = {
		C1: [
			[1202105, 82000],
			[1159718, 82000],
			[1066293, 84000],
		],
		C2: [
			[2010719, 182000],
			[1704644, 126000],
			[3037665, 283000],
		],
		C3: [
			[1200957, 95000],
			[1179178, 81000],
			[1113462, 95000],
		],
		C4: [
			[991112, 85000],
			[null, null, ['P2', 'P4'], 'incomplete'],
			[915579, 68000],
		],
		C5: [
			[1385493, 156000, ['P2']],
			[1144838, 114000],
			[1452135, 133000, ['P2']],
		],
	};
	const RUN_6D3D92 = {
		C1: [
			[1261991, 100000],
			[895633, 92000],
			[1041825, 92000],
		],
		C2: [
			[4527094, 393000],
			[2385211, 187000],
			[3063017, 313000],
		],
		C3: [
			[1121114, 76000],
			[1309200, 87000],
			[1076203, 102000],
		],
		C4: [
			[938324, 67000],
			[967012, 81000],
			[992405, 76000],
		],
		C5: [
			[1812968, 172000, ['P2']],
			[1683117, 163000],
			[1893659, 190000],
		],
	};
	const RUN_399923 = {
		C1: [
			[1217315, 79000],
			[1160825, 75000],
			[1464986, 114000],
		],
		C2: [
			[3564136, 292000],
			[1746349, 144000],
			[4034619, 346000],
		],
		C3: [
			[1272806, 95000],
			[1375041, 96000],
			[1064440, 89000],
		],
		C4: [
			[1052251, 64000],
			[918857, 85000],
			[1084405, 119000],
		],
		C5: [
			[1518918, 148000],
			[1825465, 187000],
			[1651300, 152000],
		],
	};
	const ID_6633 = '6633b94514ca-20261218104935';
	const ID_6D3D92 = '6d3d92449aae-20261218132201';
	const ID_399923 = '399923c997c2-20261218185300';

	const SYNTHETIC = [
		[1_000_000, 60_000],
		[1_100_000, 66_000],
		[900_000, 54_000],
	];
	const synthetic = ({ scale = 1, failing = {}, cases = Object.keys(CASE_PROCESS_CHECKS) } = {}) =>
		Object.fromEntries(
			cases.map((caseId) => [
				caseId,
				SYNTHETIC.map(([tokens, timeMs], index) => {
					const failure = failing[caseId]?.[index];
					if (failure === 'timeout') return [null, null, [], 'timeout'];
					return [Math.round(tokens * scale), Math.round(timeMs * scale), failure === undefined ? [] : [failure]];
				}),
			]),
		);

	async function gradePair({ baseline, candidate, args = [] }) {
		const root = tempDir('pillars-');
		for (const run of [baseline, candidate]) {
			stageHistoryRun(root, run.id, {
				cases: Object.keys(run.table),
				reps: run.reps ?? 3,
				results: Object.fromEntries(Object.entries(run.table).map(([caseId, reps]) => [caseId, reps.map((rep) => storedRep(caseId, rep))])),
			});
		}
		const bare = bareRepo();
		pushToMain(bare, Object.fromEntries(filesUnder(root).map((path) => [path.slice(root.length + 1), readFileSync(path, 'utf8')])));
		const printed = await withSilencedStdout(() =>
			main(['grade', '--run', candidate.id, '--repo', bare, '--baseline', baseline.id, ...args], { install: noop, onMain, casesAt }),
		);
		return { printed, summary: remoteFile(bare, 'main', `results/${candidate.id}/summary.md`) };
	}

	const real = (id, table) => ({ id, table });
	const synthetics = (options, id = '111111111111-20260101000000') => ({ id, table: synthetic(options) });
	const candidateSynthetic = (options) => synthetics(options, '222222222222-20260102000000');
	const pillarLine = (summary, pillar) =>
		summary.split('\n').find((line) => new RegExp(pillar, 'i').test(line) && /×|no change detected|worse|better|same/.test(line));

	test('should read tokens as ×1.13 [1.00–1.29] inconclusive when the run 6d3d92 is compared to the run 6633b9', async () => {
		const { summary } = await gradePair({ baseline: real(ID_6633, RUN_6633), candidate: real(ID_6D3D92, RUN_6D3D92) });
		const line = summary.split('\n').find((candidate) => /tokens/i.test(candidate) && candidate.includes('inconclusive'));
		const [, ratio, low, high] = line.match(/×(\d+\.\d+) \[(\d+\.\d+)–(\d+\.\d+)\] inconclusive/);
		assert.ok(Math.abs(Number(ratio) - 1.13) <= 0.01, ratio);
		assert.ok(Math.abs(Number(low) - 1.0) <= 0.01, low);
		assert.ok(Math.abs(Number(high) - 1.29) <= 0.01, high);
	});

	test('should read tokens as ×1.03 inconclusive and quality as no change detected when the run 399923 is compared to the run 6d3d92', async () => {
		const { summary } = await gradePair({ baseline: real(ID_6D3D92, RUN_6D3D92), candidate: real(ID_399923, RUN_399923) });
		const lines = summary.split('\n');
		const tokens = lines.find((line) => /tokens/i.test(line) && /×1\.03\b/.test(line));
		assert.match(tokens, /inconclusive/);
		assert.ok(lines.some((line) => /quality/i.test(line) && line.includes('no change detected')));
	});

	test('should write the pillar table and a row per case and no diff columns or regression mark when it grades against a baseline', async () => {
		const { summary } = await gradePair({ baseline: real(ID_6D3D92, RUN_6D3D92), candidate: real(ID_399923, RUN_399923) });
		for (const pillar of ['quality', 'tokens', 'time']) assert.ok(pillarLine(summary, pillar), pillar);
		for (const caseId of ['C1', 'C2', 'C3', 'C4', 'C5']) assert.match(summary, new RegExp(`^\\| ${caseId} \\|`, 'm'));
		assert.doesNotMatch(summary, /tokens diff|time diff|rounds diff|REGRESSION|Regression in:|No regression/);
	});

	test('should print neither Sin regresiones nor Regresión respecto a in the terminal summary when it grades against a baseline', async () => {
		const { printed } = await gradePair({ baseline: real(ID_6D3D92, RUN_6D3D92), candidate: real(ID_399923, RUN_399923) });
		assert.doesNotMatch(printed, /Sin regresiones|Regresión respecto a/);
	});

	test('should read the quality as worse when a check failed in four of fifteen reps and in none at the baseline', async () => {
		const failing = { C1: { 0: 'scope' }, C2: { 0: 'scope' }, C3: { 0: 'scope' }, C4: { 0: 'scope' } };
		const { summary } = await gradePair({ baseline: synthetics(), candidate: candidateSynthetic({ failing }) });
		const line = pillarLine(summary, 'quality');
		assert.match(line, /worse/);
		assert.doesNotMatch(line, /no change detected/);
	});

	test('should read the quality as no change detected when a check failed in three of fifteen reps and in none at the baseline', async () => {
		const failing = { C1: { 0: 'scope' }, C2: { 0: 'scope' }, C3: { 0: 'scope' } };
		const { summary } = await gradePair({ baseline: synthetics(), candidate: candidateSynthetic({ failing }) });
		assert.match(pillarLine(summary, 'quality'), /no change detected/);
	});

	test('should read the quality as better when the baseline failed a check in four of fifteen reps and the run in none', async () => {
		const failing = { C1: { 0: 'scope' }, C2: { 0: 'scope' }, C3: { 0: 'scope' }, C4: { 0: 'scope' } };
		const { summary } = await gradePair({ baseline: synthetics({ failing }), candidate: candidateSynthetic() });
		assert.match(pillarLine(summary, 'quality'), /better/);
	});

	test('should read the quality as worse and keep the efficiency pillars when four reps timed out', async () => {
		const failing = { C1: { 0: 'timeout' }, C2: { 0: 'timeout' }, C3: { 0: 'timeout' }, C4: { 0: 'timeout' } };
		const { summary } = await gradePair({ baseline: synthetics(), candidate: candidateSynthetic({ failing }) });
		assert.match(pillarLine(summary, 'quality'), /worse/);
		assert.match(pillarLine(summary, 'tokens'), /×1\.0\d/);
	});

	test('should grade an incomplete rep in the quality pillar and leave it out of the efficiency pillars', async () => {
		const baselineTable = synthetic();
		baselineTable.C1[2] = [5, 5, ['P2', 'P4'], 'incomplete'];
		const { summary } = await gradePair({ baseline: { id: '111111111111-20260101000000', table: baselineTable }, candidate: candidateSynthetic() });
		const [, ratio] = pillarLine(summary, 'tokens').match(/×(\d+\.\d+)/);
		assert.ok(Number(ratio) >= 0.95 && Number(ratio) <= 1.05, ratio);
	});

	test('should read tokens as better when the run used half the tokens of the baseline in every rep', async () => {
		const { summary } = await gradePair({ baseline: synthetics(), candidate: candidateSynthetic({ scale: 0.5 }) });
		const line = pillarLine(summary, 'tokens');
		assert.match(line, /×0\.50/);
		assert.match(line, /better/);
	});

	test('should read the baseline with the reps of its own plan when the run has fewer reps than the baseline', async () => {
		const baselineTable = Object.fromEntries(
			Object.keys(CASE_PROCESS_CHECKS).map((id) => [
				id,
				[
					[1_000_000, 60_000],
					[1_100_000, 66_000],
					[1_210_000, 72_600],
				],
			]),
		);
		const candidateTable = Object.fromEntries(
			Object.keys(CASE_PROCESS_CHECKS).map((id) => [
				id,
				[
					[1_000_000, 60_000],
					[1_100_000, 66_000],
				],
			]),
		);
		const { summary } = await gradePair({
			baseline: { id: '111111111111-20260101000000', table: baselineTable, reps: 3 },
			candidate: { id: '222222222222-20260102000000', table: candidateTable, reps: 2 },
		});
		assert.match(pillarLine(summary, 'tokens'), /×0\.95/);
	});

	test('should give a case with no baseline the row no baseline and compare the cases present in both runs', async () => {
		const { summary } = await gradePair({
			baseline: synthetics({ cases: ['C1', 'C2', 'C3', 'C4'] }),
			candidate: candidateSynthetic(),
		});
		const row = summary.split('\n').find((line) => /^\| C5 \|/.test(line));
		assert.match(row, /no baseline/);
		const compared = summary.split('\n').find((line) => /^\| C1 \|/.test(line));
		assert.doesNotMatch(compared, /no baseline/);
		assert.ok(pillarLine(summary, 'tokens'));
	});

	describe('expectation', () => {
		const pair = (expectArgs, options = {}) =>
			gradePair({
				baseline: options.baseline ?? real(ID_6D3D92, RUN_6D3D92),
				candidate: options.candidate ?? real(ID_399923, RUN_399923),
				args: expectArgs,
			});

		test('should print Expectation: none declared when no expectation is given', async () => {
			const { printed } = await pair([]);
			assert.ok(printed.split('\n').includes('Expectation: none declared'));
		});

		test('should print Expectation: none declared when the expectation is empty', async () => {
			const { printed } = await pair(['--expect', '']);
			assert.ok(printed.split('\n').includes('Expectation: none declared'));
		});

		test('should print the unreadable line and no overall verdict when the expectation cannot be parsed', async () => {
			const { printed, summary } = await pair(['--expect', 'banana split']);
			assert.ok(printed.split('\n').includes('Expectation: unreadable — banana split'));
			assert.doesNotMatch(printed, /\b(meets|fails)\b/);
			assert.doesNotMatch(summary, /\b(meets|fails)\b/);
		});

		test('should print an overall verdict and not unreadable when the expectation carries the Evals expect prefix', async () => {
			const { printed } = await pair(['--expect', 'Evals expect: tokens lower, quality same'], {
				baseline: synthetics(),
				candidate: candidateSynthetic({ scale: 0.5 }),
			});
			assert.doesNotMatch(printed, /unreadable/);
			assert.match(printed, /Expectation: .*\b(meets|fails|inconclusive)\b/);
		});

		test('should print the overall line meets when tokens went lower and quality stayed the same', async () => {
			const { printed } = await pair(['--expect', 'tokens lower, quality same'], {
				baseline: synthetics(),
				candidate: candidateSynthetic({ scale: 0.5 }),
			});
			assert.match(printed, /Expectation/);
			assert.match(printed, /\bmeets\b/);
			assert.doesNotMatch(printed, /\bfails\b/);
		});

		test('should print the overall line fails when a pillar is worse even if the expectation is met', async () => {
			const failing = { C1: { 0: 'scope' }, C2: { 0: 'scope' }, C3: { 0: 'scope' }, C4: { 0: 'scope' } };
			const { printed } = await pair(['--expect', 'tokens lower, quality same'], {
				baseline: synthetics(),
				candidate: candidateSynthetic({ scale: 0.5, failing }),
			});
			assert.match(printed, /\bfails\b/);
			assert.doesNotMatch(printed, /\bmeets\b/);
		});

		test('should print the overall line inconclusive when tokens lower has no verdict in that direction and nothing is worse', async () => {
			const { printed } = await pair(['--expect', 'tokens lower, quality same']);
			assert.match(printed, /Expectation/);
			assert.doesNotMatch(printed, /\b(meets|fails)\b/);
		});

		test('should meet same on a pillar that is not worse even when its verdict is inconclusive', async () => {
			const { printed } = await pair(['--expect', 'tokens same, quality same']);
			assert.match(printed, /\bmeets\b/);
		});

		test('should meet a higher expectation only when the verdict is in that direction', async () => {
			const { printed } = await pair(['--expect', 'tokens higher'], {
				baseline: synthetics(),
				candidate: candidateSynthetic({ scale: 0.5 }),
			});
			assert.doesNotMatch(printed, /\bmeets\b/);
		});
	});
});

describe('KINDS and kindOf', () => {
	test('should list task, setup, epic and review in that order', () => {
		assert.deepEqual(runModule.KINDS, ['task', 'setup', 'epic', 'review']);
	});

	test('should accept the kind epic', () => {
		assert.doesNotThrow(() => assert.equal(runModule.kindOf({ kind: 'epic' }), 'epic'));
	});

	test('should read task when the spec has no kind and the kind of the spec otherwise', () => {
		assert.equal(runModule.kindOf({}), 'task');
		assert.equal(runModule.kindOf({ kind: 'task' }), 'task');
		assert.equal(runModule.kindOf({ kind: 'setup' }), 'setup');
	});

	test('should throw naming the kind and the allowed kinds when the kind is not in KINDS', () => {
		assert.throws(
			() => runModule.kindOf({ kind: 'bogus' }),
			(error) => ['bogus', 'task', 'setup'].every((part) => error.message.includes(part)),
		);
	});
});

describe('casesAtCommit', () => {
	test('should list the cases of the kind that exist at each commit of a repository when asked per commit and kind', () => {
		const repo = tempDir('cases-at-commit-');
		const addCase = (id, kind) => write(repo, `evals/cases/${id}/case.json`, JSON.stringify(kind === undefined ? {} : { kind }));
		git(repo, 'init', '-q');
		git(repo, 'config', 'commit.gpgsign', 'false');
		addCase('C1');
		addCase('setup-case', 'setup');
		git(repo, 'add', '-A');
		git(repo, 'commit', '-q', '-m', 'first');
		const first = git(repo, 'rev-parse', 'HEAD').trim();
		addCase('C8', 'task');
		addCase('setup-case-2', 'setup');
		git(repo, 'add', '-A');
		git(repo, 'commit', '-q', '-m', 'second');
		const second = git(repo, 'rev-parse', 'HEAD').trim();
		assert.deepEqual(runModule.casesAtCommit(first, 'task', repo), ['C1']);
		assert.deepEqual(runModule.casesAtCommit(second, 'task', repo), ['C1', 'C8']);
		assert.deepEqual(runModule.casesAtCommit(first, 'setup', repo), ['setup-case']);
		assert.deepEqual(runModule.casesAtCommit(second, 'setup', repo), ['setup-case', 'setup-case-2']);
	});

	test('should list the task cases when no kind is given', () => {
		const repo = tempDir('cases-at-commit-default-');
		write(repo, 'evals/cases/C1/case.json', '{}');
		write(repo, 'evals/cases/C6/case.json', JSON.stringify({ kind: 'setup' }));
		git(repo, 'init', '-q');
		git(repo, 'config', 'commit.gpgsign', 'false');
		git(repo, 'add', '-A');
		git(repo, 'commit', '-q', '-m', 'first');
		assert.deepEqual(runModule.casesAtCommit(git(repo, 'rev-parse', 'HEAD').trim(), undefined, repo), ['C1']);
	});

	test('should return an empty list when the commit has no case of the kind', () => {
		const repo = tempDir('cases-at-commit-empty-');
		write(repo, 'evals/cases/C1/case.json', '{}');
		git(repo, 'init', '-q');
		git(repo, 'config', 'commit.gpgsign', 'false');
		git(repo, 'add', '-A');
		git(repo, 'commit', '-q', '-m', 'first');
		assert.deepEqual(runModule.casesAtCommit(git(repo, 'rev-parse', 'HEAD').trim(), 'setup', repo), []);
	});

	for (const kind of ['task', 'setup', 'epic', 'review']) {
		test(`should fall back to the ${kind} cases of the working tree when the commit does not exist`, () => {
			const casesDir = join(dirname(fileURLToPath(import.meta.url)), 'cases');
			const expected = readdirSync(casesDir)
				.filter((id) => (JSON.parse(readFileSync(join(casesDir, id, 'case.json'), 'utf8')).kind ?? 'task') === kind)
				.sort();
			assert.notDeepEqual(expected, []);
			assert.deepEqual(runModule.casesAtCommit('0000000000000000000000000000000000000000', kind), expected);
		});
	}
});

const sha256Of = (file) =>
	createHash('sha256')
		.update(readFileSync(join(EVAL_DIR, 'judge', file)))
		.digest('hex');
const PROMPT_SHA = sha256Of('prompt.md');
const SCHEMA_SHA = sha256Of('schema.json');
const JUDGE_MODEL = 'judge-model-x';
const CRITERIA = ['J1', 'J2', 'J3', 'J4', 'J5', 'J6'];
const JUDGE_TASK = 'JUDGE-TASK-TEXT add a price formatter';
const ENV_DOC_DIRS = {
	backend: 'apps/api/docs/',
	web: 'apps/web/docs/',
	mobile: 'apps/mobile/docs/',
	integrations: 'apps/integrations/docs/',
	shared: 'packages/shared/docs/',
};

const criteriaOf = (failing = []) =>
	Object.fromEntries(CRITERIA.map((id) => [id, { pass: !failing.includes(id), reason: `reason of ${id} at src/judged.mjs:1` }]));
const judgeOf = (failing = [], over = {}) => ({
	model: JUDGE_MODEL,
	promptSha256: PROMPT_SHA,
	schemaSha256: SCHEMA_SHA,
	criteria: criteriaOf(failing),
	...over,
});
const okReply = (criteria) => ({ stdout: { type: 'result', subtype: 'success', is_error: false, result: '', structured_output: criteria } });

const FAKE_CLAUDE = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const dir = __dirname;
const chunks = [];
const claim = (prefix) => {
	let index = 0;
	for (;;) {
		try {
			fs.writeFileSync(path.join(dir, prefix + index), '', { flag: 'wx' });
			return index;
		} catch {
			index++;
		}
	}
};
process.stdin.on('data', (chunk) => chunks.push(chunk));
process.stdin.on('end', () => {
	const stdin = Buffer.concat(chunks).toString();
	const config = JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'));
	const call = claim('claim-call-');
	fs.writeFileSync(
		path.join(dir, 'call-' + call + '.json'),
		JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd(), entries: fs.readdirSync(process.cwd()), stdin }),
	);
	const ruleIndex = config.rules.findIndex((rule) => stdin.includes(rule.match));
	const rule = config.rules[ruleIndex];
	const replyIndex = claim('claim-rule-' + ruleIndex + '-');
	const reply = rule.replies[Math.min(replyIndex, rule.replies.length - 1)];
	if (reply.stderr) process.stderr.write(reply.stderr);
	if (reply.stdout !== undefined) process.stdout.write(typeof reply.stdout === 'string' ? reply.stdout : JSON.stringify(reply.stdout));
	process.exit(reply.exit ?? 0);
});
`;

async function withFakeClaude(rules, body) {
	const stubDir = tempDir('eval-stub-claude-');
	write(stubDir, 'claude', FAKE_CLAUDE);
	chmodSync(join(stubDir, 'claude'), 0o755);
	write(stubDir, 'config.json', JSON.stringify({ rules }));
	const originalPath = process.env.PATH;
	process.env.PATH = `${stubDir}${delimiter}${originalPath}`;
	try {
		await body();
	} finally {
		process.env.PATH = originalPath;
	}
	return readdirSync(stubDir)
		.filter((name) => /^call-\d+\.json$/.test(name))
		.sort((a, b) => Number(a.replace(/\D/g, '')) - Number(b.replace(/\D/g, '')))
		.map((name) => JSON.parse(readFileSync(join(stubDir, name), 'utf8')));
}

function pushJudgeRep(bare, runId, caseId, { rep, work = true, rewrite = true, marker = 'judged', missingDocs = [] } = {}) {
	const workdir = tempDir('eval-judge-rep-');
	const taskFile = `tasks/EVAL-${caseId.replace(/\D/g, '')}.md`;
	git(workdir, 'init', '-q', '-b', 'main');
	write(workdir, 'harness/project.yaml', readFileSync(resolve(EVAL_DIR, 'fixture/harness/project.yaml'), 'utf8'));
	for (const [env, dir] of Object.entries(ENV_DOC_DIRS).filter(([env]) => !missingDocs.includes(env)))
		write(workdir, `${dir}conventions.md`, `DOC-${env}-BASE\n`);
	write(workdir, taskFile, `${JUDGE_TASK}\n`);
	write(workdir, 'README.md', 'fixture\n');
	git(workdir, 'add', '-A');
	git(workdir, 'commit', '-q', '-m', 'fixture');
	git(workdir, 'commit', '-q', '--allow-empty', '-m', `eval base ${caseId}`);
	if (work) {
		write(workdir, `src/${marker}.mjs`, 'export const price = 1;\n');
		if (rewrite) {
			write(workdir, `${ENV_DOC_DIRS.backend}conventions.md`, 'DOC-backend-REWRITTEN\n');
			const binding = readFileSync(join(workdir, 'harness/project.yaml'), 'utf8');
			write(workdir, 'harness/project.yaml', binding.replace('No comments or JSDoc in code', 'REWRITTEN-CONVENTION'));
		}
		write(workdir, '.agent-runs/notes.md', 'EXCLUDED-NOTES\n');
		write(workdir, taskFile, `${JUDGE_TASK}\nEXCLUDED-TASK-EDIT\n`);
		git(workdir, 'add', '-A');
		git(workdir, 'commit', '-q', '-m', 'feat(x): change');
	}
	git(workdir, 'push', '-q', bare, `HEAD:refs/heads/run/${runId}/${caseId}/rep-${rep}`);
}

const flagValue = (argv, flag) => argv[argv.indexOf(flag) + 1];

describe('judge subcommand', () => {
	let counter = 0;
	const newRunId = () => `abcdef012345-2026010102000${counter++}`;

	async function judgeOnce({ reply = okReply(criteriaOf()), caseId = 'C1', repOptions = {}, branch = true } = {}) {
		const bare = bareRepo();
		const runId = newRunId();
		if (branch) pushJudgeRep(bare, runId, caseId, { rep: 1, ...repOptions });
		const out = join(tempDir('eval-judge-out-'), 'judge.json');
		const calls = await withFakeClaude([{ match: '', replies: [reply] }], () =>
			main(['judge', '--run', runId, '--case', caseId, '--rep', '1', '--model', JUDGE_MODEL, '--out', out, '--repo', bare]).catch(() => {}),
		);
		return { calls, out, written: existsSync(out), read: () => (existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : {}) };
	}

	test('should call claude once with the isolation flags and the judge files when the rep has work', async () => {
		const { calls } = await judgeOnce();
		assert.equal(calls.length, 1);
		const { argv } = calls[0];
		assert.ok(argv.includes('-p'));
		assert.equal(flagValue(argv, '--tools'), '');
		assert.ok(argv.includes('--tools'));
		assert.ok(argv.includes('--strict-mcp-config'));
		assert.ok(argv.includes('--no-session-persistence'));
		assert.equal(flagValue(argv, '--setting-sources'), '');
		assert.ok(argv.includes('--setting-sources'));
		assert.equal(flagValue(argv, '--model'), JUDGE_MODEL);
		assert.equal(flagValue(argv, '--output-format'), 'json');
		assert.equal(flagValue(argv, '--max-budget-usd'), '1');
		assert.ok(flagValue(argv, '--system-prompt-file').endsWith(join('evals', 'judge', 'prompt.md')));
		assert.deepEqual(JSON.parse(flagValue(argv, '--json-schema')), JSON.parse(readFileSync(join(EVAL_DIR, 'judge/schema.json'), 'utf8')));
	});

	test('should run claude from an empty directory outside the rep checkout when it judges', async () => {
		const { calls } = await judgeOnce();
		assert.equal(calls.length, 1);
		const { cwd, entries } = calls[0];
		assert.deepEqual(entries, []);
		assert.ok(!cwd.includes('harness-eval-rep-'));
		assert.ok(!cwd.startsWith(realpathSync(process.cwd())));
		assert.equal(existsSync(cwd), false);
	});

	test('should pass the task, the base conventions and the diff on stdin when it judges a rep that rewrote the conventions', async () => {
		const { calls } = await judgeOnce();
		assert.equal(calls.length, 1);
		const { stdin } = calls[0];
		const diffStart = stdin.indexOf('diff --git');
		assert.ok(diffStart > 0, 'stdin holds a git diff');
		const before = stdin.slice(0, diffStart);
		assert.ok(before.includes(JUDGE_TASK));
		assert.ok(before.includes('Biome enforces (root biome.json)'));
		assert.ok(before.includes('No comments or JSDoc in code'));
		for (const env of Object.keys(ENV_DOC_DIRS)) assert.ok(before.includes(`DOC-${env}-BASE`), env);
		assert.ok(!before.includes('REWRITTEN'));
		const after = stdin.slice(diffStart);
		assert.ok(after.includes('src/judged.mjs'));
		assert.ok(after.includes('DOC-backend-REWRITTEN'));
		assert.ok(after.includes('REWRITTEN-CONVENTION'));
	});

	test('should write a judge and pass only the existing conventions documents when a binding environment has no document at the base', async () => {
		const { calls, read } = await judgeOnce({ repOptions: { missingDocs: ['mobile'] } });
		assert.equal(calls.length, 1);
		assert.notEqual(read().judge, null);
		const { stdin } = calls[0];
		const before = stdin.slice(0, stdin.indexOf('diff --git'));
		for (const env of Object.keys(ENV_DOC_DIRS).filter((env) => env !== 'mobile')) assert.ok(before.includes(`DOC-${env}-BASE`), env);
		assert.ok(!before.includes('DOC-mobile-BASE'));
	});

	test('should leave the tasks and agent-runs files out of the stdin diff when the rep committed them', async () => {
		const { calls } = await judgeOnce();
		assert.equal(calls.length, 1);
		assert.ok(!calls[0].stdin.includes('EXCLUDED-NOTES'));
		assert.ok(!calls[0].stdin.includes('EXCLUDED-TASK-EDIT'));
	});

	test('should write the judge with model, both hashes and the criteria when claude answers the schema', async () => {
		const criteria = criteriaOf(['J2']);
		const { read } = await judgeOnce({ reply: okReply(criteria) });
		assert.deepEqual(read(), { judge: { model: JUDGE_MODEL, promptSha256: PROMPT_SHA, schemaSha256: SCHEMA_SHA, criteria } });
	});

	test('should write judge null and a judgeError when claude exits non-zero', async () => {
		const { read } = await judgeOnce({ reply: { stdout: '', stderr: 'boom', exit: 3 } });
		const written = read();
		assert.equal(written.judge, null);
		assert.equal(typeof written.judgeError, 'string');
		assert.notEqual(written.judgeError, '');
	});

	test('should write judge null and a judgeError when claude prints invalid JSON', async () => {
		const { read } = await judgeOnce({ reply: { stdout: 'this is not json' } });
		const written = read();
		assert.equal(written.judge, null);
		assert.equal(typeof written.judgeError, 'string');
		assert.notEqual(written.judgeError, '');
	});

	const MISMATCHES = {
		'a criterion is missing': () => {
			const { J5: _omitted, ...rest } = criteriaOf();
			return rest;
		},
		'a pass is not a boolean': () => ({ ...criteriaOf(), J3: { pass: 'yes', reason: 'x' } }),
		'a criterion has an extra key': () => ({ ...criteriaOf(), J7: { pass: true, reason: 'x' } }),
		'a reason is missing': () => ({ ...criteriaOf(), J1: { pass: true } }),
	};
	for (const [name, build] of Object.entries(MISMATCHES)) {
		test(`should write judge null and a judgeError when the structured output does not match the schema because ${name}`, async () => {
			const { read } = await judgeOnce({ reply: okReply(build()) });
			const written = read();
			assert.equal(written.judge, null);
			assert.equal(typeof written.judgeError, 'string');
			assert.notEqual(written.judgeError, '');
		});
	}

	test('should write judge null and a judgeError when claude returns no structured output', async () => {
		const { read } = await judgeOnce({ reply: { stdout: { type: 'result', is_error: false, result: 'text only' } } });
		assert.equal(read().judge, null);
	});

	test('should write no file and not call claude when the rep branch does not exist', async () => {
		const { calls, written } = await judgeOnce({ branch: false });
		assert.equal(written, false);
		assert.equal(calls.length, 0);
	});

	test('should write no file and not call claude when the rep branch holds only the eval base commit', async () => {
		const { calls, written } = await judgeOnce({ repOptions: { work: false } });
		assert.equal(written, false);
		assert.equal(calls.length, 0);
	});

	test('should write no file and not call claude when the case is a setup case', async () => {
		const { calls, written } = await judgeOnce({ caseId: 'C6' });
		assert.equal(written, false);
		assert.equal(calls.length, 0);
	});
});

describe('gradeRun judge', () => {
	let counter = 0;

	async function gradeWithJudge(reps, { judgeFiles = {}, withDir = true } = {}) {
		const bare = bareRepo();
		const runId = `abcdef012345-2026010103000${counter++}`;
		reps.forEach((spec, index) => {
			if (spec !== 'missing') pushRepBranch(bare, runId, 'C1', { rep: index + 1, ...spec });
		});
		stagePlan(
			bare,
			runId,
			reps.map((_, index) => index + 1),
		);
		const judgeDir = tempDir('eval-judge-dir-');
		for (const [rep, content] of Object.entries(judgeFiles)) write(judgeDir, `judge-C1-${rep}/judge.json`, `${JSON.stringify(content)}\n`);
		const args = withDir ? ['--judge-dir', judgeDir, '--judge-model', JUDGE_MODEL] : [];
		await withSilencedStdout(() => main(['grade', '--run', runId, '--repo', bare, ...args], { install: noop, onMain: () => true }).catch(() => {}));
		return (rep) => JSON.parse(remoteFile(bare, 'main', `results/${runId}/C1/rep-${rep}/result.json`) || '{}');
	}

	test('should store the judge of the artifact in the result when --judge-dir holds the file of the rep', async () => {
		const judge = judgeOf(['J2']);
		const resultOf = await gradeWithJudge([{}], { judgeFiles: { 1: { judge } } });
		assert.deepEqual(resultOf(1).judge, judge);
		assert.equal('judgeError' in resultOf(1), false);
	});

	test('should store judge null and judgeError missing when the diff is not empty and the file is absent', async () => {
		const resultOf = await gradeWithJudge([{}, {}], { judgeFiles: { 1: { judge: judgeOf() } } });
		assert.equal(resultOf(2).judge, null);
		assert.equal(resultOf(2).judgeError, 'missing');
	});

	test('should store no judge key when the graded diff is empty and the file is absent', async () => {
		const resultOf = await gradeWithJudge([{ work: false }]);
		assert.equal('judge' in resultOf(1), false);
		assert.equal('judgeError' in resultOf(1), false);
	});

	test('should store no judge key when the rep timed out', async () => {
		const resultOf = await gradeWithJudge(['missing']);
		assert.equal(resultOf(1).timedOut, true);
		assert.equal('judge' in resultOf(1), false);
		assert.equal('judgeError' in resultOf(1), false);
	});

	test('should leave the result without judge keys when --judge-dir is not given', async () => {
		const resultOf = await gradeWithJudge([{}], { withDir: false, judgeFiles: { 1: { judge: judgeOf() } } });
		assert.equal('judge' in resultOf(1), false);
		assert.equal('judgeError' in resultOf(1), false);
		assert.equal(resultOf(1).graders.hiddenTests, true);
	});

	test('should store judge null and an unreadable judgeError when the judge file is not valid JSON', async () => {
		const bare = bareRepo();
		const runId = `abcdef012345-2026010104000${counter++}`;
		pushRepBranch(bare, runId, 'C1', { rep: 1 });
		stagePlan(bare, runId, [1]);
		const judgeDir = tempDir('eval-judge-dir-');
		write(judgeDir, 'judge-C1-1/judge.json', '{not json');
		await withSilencedStdout(() =>
			main(['grade', '--run', runId, '--repo', bare, '--judge-dir', judgeDir, '--judge-model', JUDGE_MODEL], {
				install: noop,
				onMain: () => true,
			}).catch(() => {}),
		);
		const result = JSON.parse(remoteFile(bare, 'main', `results/${runId}/C1/rep-1/result.json`));
		assert.equal(result.judge, null);
		assert.equal(typeof result.judgeError, 'string');
		assert.notEqual(result.judgeError, '');
		assert.notEqual(result.judgeError, 'missing');
	});

	test('should store no judge key when the case is a setup case and --judge-dir holds a judge file for it', async () => {
		const bare = bareRepo();
		const runId = `abcdef012345-2026010105000${counter++}`;
		pushRepBranch(bare, runId, 'C6', { rep: 1, records: false });
		const entry = { caseId: 'C6', rep: 1, branch: `run/${runId}/C6/rep-1` };
		const plan = { runId, commit: runId.slice(0, 12), model: 'claude-sonnet-5-5', cases: ['C6'], reps: 1, branches: [entry] };
		pushToMain(bare, { [`runs/${runId}/plan.json`]: `${JSON.stringify(plan, null, 2)}\n` });
		const judgeDir = tempDir('eval-judge-dir-');
		write(judgeDir, 'judge-C6-1/judge.json', `${JSON.stringify({ judge: judgeOf() })}\n`);
		await withSilencedStdout(() =>
			main(['grade', '--run', runId, '--repo', bare, '--judge-dir', judgeDir, '--judge-model', JUDGE_MODEL], {
				install: noop,
				onMain: () => true,
			}).catch(() => {}),
		);
		const text = remoteFile(bare, 'main', `results/${runId}/C6/rep-1/result.json`);
		assert.notEqual(text, '');
		const result = JSON.parse(text);
		assert.equal('judge' in result, false);
		assert.equal('judgeError' in result, false);
	});

	test('should store the judgeError of the artifact with judge null when the judge call failed', async () => {
		const resultOf = await gradeWithJudge([{}], { judgeFiles: { 1: { judge: null, judgeError: 'claude exited with 1' } } });
		assert.equal(resultOf(1).judge, null);
		assert.equal(resultOf(1).judgeError, 'claude exited with 1');
	});
});

describe('parseExpectation and overallVerdict with code', () => {
	const verdictOf = (text, code) =>
		runModule.overallVerdict(parseExpectation(text), { task: { quality: { verdict: 'no change detected' }, code: { verdict: code } } });

	test('should read code higher, lower and same as declared items when the text names the code pillar', () => {
		assert.deepEqual(parseExpectation('code higher').items, [{ pillar: 'code', direction: 'higher' }]);
		assert.deepEqual(parseExpectation('Evals expect: quality same, Code lower').items, [
			{ pillar: 'quality', direction: 'same' },
			{ pillar: 'code', direction: 'lower' },
		]);
		assert.equal(parseExpectation('code same').status, 'declared');
	});

	test('should fail when the code pillar is worse even if the expectation is met', () => {
		assert.equal(verdictOf('quality same', 'worse'), 'fails');
	});

	test('should meet code higher when the code pillar is better', () => {
		assert.equal(verdictOf('code higher', 'better'), 'meets');
	});

	test('should leave code lower inconclusive when the code pillar is better', () => {
		assert.equal(verdictOf('code lower', 'better'), 'inconclusive');
	});

	for (const informational of ['informational', 'informational (stale calibration)']) {
		test(`should meet code same and leave higher and lower inconclusive when the code pillar is ${informational}`, () => {
			assert.equal(verdictOf('code same', informational), 'meets');
			assert.equal(verdictOf('code higher', informational), 'inconclusive');
			assert.equal(verdictOf('code lower', informational), 'inconclusive');
		});
	}

	test('should not fail when the code pillar is informational and the other pillars are not worse', () => {
		assert.equal(verdictOf('quality same', 'informational'), 'meets');
	});
});

describe('overallVerdict by kind', () => {
	const noData = { verdict: 'no data' };
	const taskPillars = (overrides = {}) => ({
		quality: { verdict: 'no change detected' },
		tokens: { verdict: 'better' },
		cost: { verdict: 'no change detected' },
		time: { verdict: 'no change detected' },
		code: { verdict: 'no change detected' },
		...overrides,
	});
	const setupPillars = (overrides = {}) => taskPillars({ tokens: noData, cost: noData, time: noData, ...overrides });
	const verdictOf = (text, pillarsByKind) => runModule.overallVerdict(parseExpectation(text), pillarsByKind);

	test('should return null when no expectation is declared', () => {
		assert.equal(verdictOf('', { task: taskPillars() }), null);
	});

	test('should meet when every judged kind meets every item that applies to it', () => {
		assert.equal(verdictOf('quality same, tokens lower', { task: taskPillars(), setup: setupPillars() }), 'meets');
	});

	test('should skip an item on a pillar that reads no data for a kind and judge the kind on the other items', () => {
		assert.equal(verdictOf('tokens lower, quality same', { setup: setupPillars() }), 'meets');
	});

	test('should apply each item to every kind so that an unmet item of one kind leaves the verdict inconclusive', () => {
		assert.equal(verdictOf('quality higher', { task: taskPillars({ quality: { verdict: 'better' } }), setup: setupPillars() }), 'inconclusive');
	});

	test('should fail when a judged kind has a pillar worse even if the other kind meets the expectation', () => {
		assert.equal(verdictOf('quality same', { task: taskPillars(), setup: setupPillars({ quality: { verdict: 'worse' } }) }), 'fails');
		assert.equal(verdictOf('quality same', { task: taskPillars({ code: { verdict: 'worse' } }), setup: setupPillars() }), 'fails');
	});

	test('should be inconclusive when every item reads no data for every kind', () => {
		assert.equal(verdictOf('tokens lower', { setup: setupPillars() }), 'inconclusive');
	});

	test('should be inconclusive when no kind has a baseline', () => {
		assert.equal(verdictOf('quality same', {}), 'inconclusive');
	});

	test('should leave a kind without baseline out and judge the run on the kinds that have one', () => {
		assert.equal(verdictOf('quality same', { task: taskPillars() }), 'meets');
		assert.equal(verdictOf('quality same', { task: taskPillars({ quality: { verdict: 'worse' } }) }), 'fails');
	});
});

describe('compareRuns per kind', () => {
	const rep = { pass: true, graders: { hiddenTests: true } };
	const spec = { kind: 'setup', traps: [] };
	const setupAggregate = (passing, total) =>
		aggregateCase(
			Array.from({ length: total }, (_, index) => ({
				...rep,
				pass: index < passing,
				graders: { hiddenTests: index < passing },
				tokens: null,
				timeMs: null,
			})),
			{ spec },
		);

	test('should read tokens, cost and time as no data and still judge quality when it compares setup cases without measures', () => {
		const comparison = runModule.compareRuns({ C6: setupAggregate(6, 6) }, { C6: setupAggregate(6, 6) });
		for (const name of ['tokens', 'cost', 'time']) assert.equal(comparison.pillars[name].verdict, 'no data', name);
		assert.notEqual(comparison.pillars.quality.verdict, 'no data');
	});

	test('should compare only the cases it is given when the kinds are compared one at a time', () => {
		const taskOnly = runModule.compareRuns({ C1: setupAggregate(6, 6) }, { C1: setupAggregate(6, 6), C6: setupAggregate(0, 6) });
		assert.deepEqual(Object.keys(taskOnly.cases), ['C1']);
		assert.notEqual(taskOnly.pillars.quality.verdict, 'worse');
	});
});

describe('gradeRun code pillar', () => {
	const BASE_ID = '111111111111-20260101000000';
	const CAND_ID = '222222222222-20260102000000';
	const CASES = ['C1', 'C2'];
	const PASSING = { items: 12, yes: 6, no: 6, accuracy: 0.95, agreement: 0.95 };
	const calibrationOf = (entries, over = {}) => ({ promptSha256: PROMPT_SHA, schemaSha256: SCHEMA_SHA, ...entries, ...over });
	const failing = (ids, count, total = 6, over = {}) => Array.from({ length: total }, (_, index) => judgeOf(index < count ? ids : [], over));
	const clean = (over = {}) => failing([], 0, 6, over);
	const repResult = (entry) => {
		if (entry === undefined) return {};
		return entry === null ? { judge: null, judgeError: 'claude failed' } : { judge: entry };
	};

	async function pair({ baseline, candidate, calibration, args = [] }) {
		const root = tempDir('code-pillar-');
		for (const [id, side] of [
			[BASE_ID, baseline],
			[CAND_ID, candidate],
		]) {
			stageHistoryRun(root, id, {
				cases: CASES,
				reps: 6,
				results: Object.fromEntries(CASES.map((caseId) => [caseId, side[caseId].map(repResult)])),
			});
		}
		const bare = bareRepo();
		pushToMain(bare, Object.fromEntries(filesUnder(root).map((path) => [path.slice(root.length + 1), readFileSync(path, 'utf8')])));
		const calibrationFile = join(tempDir('code-calibration-'), 'calibration.json');
		if (calibration !== undefined) writeFileSync(calibrationFile, `${JSON.stringify(calibration)}\n`);
		const printed = await withSilencedStdout(() =>
			main(
				[
					'grade',
					'--run',
					CAND_ID,
					'--repo',
					bare,
					'--baseline',
					BASE_ID,
					'--judge-dir',
					tempDir('code-judge-dir-'),
					'--judge-model',
					JUDGE_MODEL,
					...args,
				],
				{
					install: noop,
					onMain,
					casesAt,
					calibrationFile,
				},
			).catch(() => {}),
		);
		const summary = remoteFile(bare, 'main', `results/${CAND_ID}/summary.md`);
		const lines = summary.split('\n');
		return {
			printed,
			summary,
			codeRow: lines.find((line) => line.startsWith('| code quality |')) ?? '',
			terminalLine: printed.split('\n').find((line) => line.startsWith('Código:')) ?? '',
			caseCell: (caseId) => {
				const cells = (line) => line.slice(2, -2).split(' | ');
				const headerLine = lines.find((line) => line.startsWith('| case |'));
				if (headerLine === undefined) return undefined;
				const header = cells(headerLine);
				const row = lines.find((line) => line.startsWith(`| ${caseId} |`));
				return row === undefined ? undefined : cells(row)[header.indexOf('code')];
			},
		};
	}

	const baselineClean = { C1: clean(), C2: clean() };
	const candidateFailingJ2 = { C1: failing(['J2'], 6), C2: clean() };
	const calibratedJ2 = calibrationOf({ J2: PASSING });

	test('should show the code pillar as informational and keep the overall verdict when there is no calibration file', async () => {
		const { codeRow, printed } = await pair({ baseline: baselineClean, candidate: candidateFailingJ2, args: ['--expect', 'code same'] });
		assert.match(codeRow, /^\| code quality \| informational/);
		assert.doesNotMatch(codeRow, /stale/);
		assert.match(printed, /\bmeets\b/);
		assert.doesNotMatch(printed, /\bfails\b/);
	});

	test('should leave code higher inconclusive when the code pillar is informational', async () => {
		const { printed } = await pair({ baseline: baselineClean, candidate: candidateFailingJ2, args: ['--expect', 'code higher'] });
		assert.match(printed, /Expectation: code higher — inconclusive/);
	});

	test('should list the failed criteria in the code column of the case and a dash when none failed', async () => {
		const candidate = { C1: Array.from({ length: 6 }, (_, index) => judgeOf(index === 0 ? ['J2', 'J5'] : ['J2'])), C2: clean() };
		const { caseCell } = await pair({ baseline: baselineClean, candidate });
		assert.equal(caseCell('C1'), 'J2 6/6, J5 1/6');
		assert.equal(caseCell('C2'), '-');
	});

	test('should read the code pillar as worse and fail the overall verdict when a calibrated criterion fails more than at the baseline', async () => {
		const { codeRow, printed } = await pair({
			baseline: baselineClean,
			candidate: candidateFailingJ2,
			calibration: calibratedJ2,
			args: ['--expect', 'quality same'],
		});
		assert.match(codeRow, /^\| code quality \| worse/);
		assert.match(codeRow, /J2 6\/12 vs 0\/12/);
		assert.match(printed, /\bfails\b/);
	});

	test('should read the code pillar as better and meet code higher when a calibrated criterion fails less than at the baseline', async () => {
		const { codeRow, printed } = await pair({
			baseline: { C1: failing(['J2'], 6), C2: clean() },
			candidate: baselineClean,
			calibration: calibratedJ2,
			args: ['--expect', 'code higher'],
		});
		assert.match(codeRow, /^\| code quality \| better/);
		assert.match(printed, /\bmeets\b/);
	});

	test('should read the code pillar as no change detected and not fail when only an uncalibrated criterion got worse', async () => {
		const { codeRow, printed } = await pair({
			baseline: baselineClean,
			candidate: candidateFailingJ2,
			calibration: calibrationOf({ J1: PASSING }),
			args: ['--expect', 'quality same'],
		});
		assert.match(codeRow, /^\| code quality \| no change detected/);
		assert.doesNotMatch(printed, /\bfails\b/);
	});

	test('should fail on the calibrated criterion when an uncalibrated one also got worse', async () => {
		const candidate = { C1: failing(['J1', 'J2'], 6), C2: clean() };
		const { codeRow } = await pair({ baseline: baselineClean, candidate, calibration: calibratedJ2, args: ['--expect', 'quality same'] });
		assert.match(codeRow, /^\| code quality \| worse/);
		assert.match(codeRow, /J2 6\/12 vs 0\/12/);
	});

	const GATE = [
		['items 10, yes 2, no 2, accuracy 0.9 and agreement 0.9', { items: 10, yes: 2, no: 2, accuracy: 0.9, agreement: 0.9 }, true],
		['items 9', { ...PASSING, items: 9 }, false],
		['yes 1', { ...PASSING, yes: 1 }, false],
		['no 1', { ...PASSING, no: 1 }, false],
		['accuracy 0.89', { ...PASSING, accuracy: 0.89 }, false],
		['agreement 0.89', { ...PASSING, agreement: 0.89 }, false],
	];
	for (const [name, entry, counts] of GATE) {
		test(`should ${counts ? 'count' : 'not count'} the criterion in the verdict when its calibration has ${name}`, async () => {
			const { codeRow } = await pair({ baseline: baselineClean, candidate: candidateFailingJ2, calibration: calibrationOf({ J2: entry }) });
			if (counts) assert.match(codeRow, /^\| code quality \| worse/);
			else assert.match(codeRow, /^\| code quality \| informational/);
		});
	}

	test('should read informational stale calibration when the prompt hash of the calibration differs', async () => {
		const { codeRow, printed } = await pair({
			baseline: baselineClean,
			candidate: candidateFailingJ2,
			calibration: calibrationOf({ J2: PASSING }, { promptSha256: 'stale' }),
			args: ['--expect', 'quality same'],
		});
		assert.match(codeRow, /^\| code quality \| informational \(stale calibration\)/);
		assert.doesNotMatch(printed, /\bfails\b/);
	});

	test('should read informational stale calibration when the schema hash of the calibration differs', async () => {
		const { codeRow } = await pair({
			baseline: baselineClean,
			candidate: candidateFailingJ2,
			calibration: calibrationOf({ J2: PASSING }, { schemaSha256: 'stale' }),
		});
		assert.match(codeRow, /^\| code quality \| informational \(stale calibration\)/);
	});

	test('should read no data when no rep of either side has a judge', async () => {
		const bare = { C1: failing([], 0, 6).map(() => undefined), C2: clean().map(() => undefined) };
		const { codeRow } = await pair({ baseline: bare, candidate: bare, calibration: calibratedJ2 });
		assert.match(codeRow, /^\| code quality \| no data(?! \(judge changed\))/);
	});

	test('should read no data when the baseline was run before the judge existed', async () => {
		const before = { C1: clean().map(() => undefined), C2: clean().map(() => undefined) };
		const { codeRow } = await pair({ baseline: before, candidate: candidateFailingJ2, calibration: calibratedJ2 });
		assert.match(codeRow, /^\| code quality \| no data \|$/);
	});

	test('should read no data when the baseline reps have no judge and the candidate reps carry the current judge', () => {
		const rep = { pass: true, tokens: 100, timeMs: 10, reviewRounds: 1, graders: { hiddenTests: true } };
		const baseline = { C1: runModule.aggregateCase(Array.from({ length: 6 }, () => rep)) };
		const candidate = { C1: runModule.aggregateCase(Array.from({ length: 6 }, () => ({ ...rep, judge: judgeOf(['J2']) }))) };
		const comparison = runModule.compareRuns(candidate, baseline, {
			model: JUDGE_MODEL,
			promptSha256: PROMPT_SHA,
			schemaSha256: SCHEMA_SHA,
			calibration: calibratedJ2,
		});
		assert.equal(comparison.pillars.code.verdict, 'no data');
	});

	const CHANGED = [
		['the model of the baseline reps differs', { baseline: { C1: clean({ model: 'other-model' }), C2: clean({ model: 'other-model' }) } }],
		['the prompt hash of the baseline reps differs', { baseline: { C1: clean({ promptSha256: 'old' }), C2: clean({ promptSha256: 'old' }) } }],
		['the schema hash of the baseline reps differs', { baseline: { C1: clean({ schemaSha256: 'old' }), C2: clean({ schemaSha256: 'old' }) } }],
		[
			'the model of the candidate reps differs',
			{ candidate: { C1: failing(['J2'], 6, 6, { model: 'other-model' }), C2: clean({ model: 'other-model' }) } },
		],
	];
	for (const [name, sides] of CHANGED) {
		test(`should read no data (judge changed) when ${name}`, async () => {
			const { codeRow } = await pair({ baseline: baselineClean, candidate: candidateFailingJ2, calibration: calibratedJ2, ...sides });
			assert.match(codeRow, /^\| code quality \| no data \(judge changed\)/);
		});
	}

	test('should leave reps without a judge out of the pillar and say no judge 2 when two reps have judge null', async () => {
		const candidate = { C1: [null, null, ...failing(['J2'], 4, 4)], C2: clean() };
		const { codeRow } = await pair({ baseline: baselineClean, candidate, calibration: calibratedJ2 });
		assert.match(codeRow, /^\| code quality \| worse/);
		assert.match(codeRow, /no judge 2/);
	});

	test('should print the code line with the label Código and the verdict in Spanish in the terminal summary', async () => {
		const worse = await pair({ baseline: baselineClean, candidate: candidateFailingJ2, calibration: calibratedJ2 });
		assert.match(worse.terminalLine, /^Código: .*peor/);
		assert.doesNotMatch(worse.terminalLine, /worse/);
	});

	test('should print the informational verdicts of the code pillar in Spanish in the terminal summary', async () => {
		const plain = await pair({ baseline: baselineClean, candidate: candidateFailingJ2 });
		const stale = await pair({
			baseline: baselineClean,
			candidate: candidateFailingJ2,
			calibration: calibrationOf({ J2: PASSING }, { promptSha256: 'stale' }),
		});
		const changed = await pair({
			baseline: { C1: clean({ model: 'other-model' }), C2: clean({ model: 'other-model' }) },
			candidate: candidateFailingJ2,
			calibration: calibratedJ2,
		});
		for (const { terminalLine } of [plain, stale, changed]) {
			assert.match(terminalLine, /^Código: /);
			assert.doesNotMatch(terminalLine, /informational|judge changed|no data|stale/);
		}
		assert.notEqual(plain.terminalLine, stale.terminalLine);
	});
});

describe('judge --calibrate', () => {
	const BRANCH_FAILS = {
		1: [[], []],
		2: [['J2'], ['J2']],
		3: [
			['J1', 'J2'],
			['J1', 'J2'],
		],
		4: [['J1', 'J2'], ['J2']],
	};
	const LABELS = {
		1: { J1: true, J2: true, J3: true, J4: true, J5: true, J6: true },
		2: { J1: true, J2: false, J3: true, J4: true, J5: true, J6: true },
		3: { J1: false, J2: false, J3: true, J4: true, J5: true, J6: true },
		4: { J1: false, J2: false, J3: true, J4: true, J5: true, J6: true },
	};

	async function calibrate() {
		const bare = bareRepo();
		const runId = 'abcdef012345-20260101040000';
		for (const rep of [1, 2, 3, 4]) pushJudgeRep(bare, runId, 'C1', { rep, rewrite: false, marker: `marker-rep-${rep}` });
		const labelsFile = join(tempDir('eval-judge-labels-'), 'labels.json');
		writeFileSync(labelsFile, JSON.stringify([1, 2, 3, 4].map((rep) => ({ branch: `run/${runId}/C1/rep-${rep}`, labels: LABELS[rep] }))));
		const calibrationFile = join(tempDir('eval-judge-calibration-'), 'calibration.json');
		const rules = [1, 2, 3, 4].map((rep) => ({
			match: `marker-rep-${rep}`,
			replies: BRANCH_FAILS[rep].map((failed) => okReply(criteriaOf(failed))),
		}));
		let calls;
		const printed = await withSilencedStdout(async () => {
			calls = await withFakeClaude(rules, () =>
				main(['judge', '--calibrate', labelsFile, '--model', JUDGE_MODEL, '--repo', bare], { calibrationFile }).catch(() => {}),
			);
		});
		return { runId, calls, printed, calibration: existsSync(calibrationFile) ? JSON.parse(readFileSync(calibrationFile, 'utf8')) : {} };
	}

	test('should run the judge twice per labelled branch with the given model when it calibrates', async () => {
		const { calls } = await calibrate();
		assert.equal(calls.length, 8);
		for (const { argv } of calls) assert.equal(flagValue(argv, '--model'), JUDGE_MODEL);
		for (const rep of [1, 2, 3, 4]) assert.equal(calls.filter(({ stdin }) => stdin.includes(`marker-rep-${rep}`)).length, 2);
	});

	test('should write the counts, accuracy and agreement of each criterion and both hashes when it calibrates', async () => {
		const { calibration } = await calibrate();
		assert.equal(calibration.promptSha256, PROMPT_SHA);
		assert.equal(calibration.schemaSha256, SCHEMA_SHA);
		const { accuracy, agreement, ...j1 } = calibration.J1;
		assert.deepEqual(j1, { items: 4, yes: 2, no: 2 });
		assert.ok(Math.abs(accuracy - 0.875) < 0.001, String(accuracy));
		assert.ok(Math.abs(agreement - 0.75) < 0.001, String(agreement));
		assert.deepEqual(calibration.J2, { items: 4, yes: 1, no: 3, accuracy: 1, agreement: 1 });
		for (const id of ['J3', 'J4', 'J5', 'J6']) assert.deepEqual(calibration[id], { items: 4, yes: 4, no: 0, accuracy: 1, agreement: 1 }, id);
	});

	test('should write no calibration file and reject naming the branch when claude fails on a labelled branch', async () => {
		const bare = bareRepo();
		const runId = 'abcdef012345-20260101050000';
		pushJudgeRep(bare, runId, 'C1', { rep: 1, rewrite: false, marker: 'marker-rep-1' });
		const branch = `run/${runId}/C1/rep-1`;
		const labelsFile = join(tempDir('eval-judge-labels-'), 'labels.json');
		writeFileSync(labelsFile, JSON.stringify([{ branch, labels: LABELS[1] }]));
		const calibrationFile = join(tempDir('eval-judge-calibration-'), 'calibration.json');
		let error;
		await withSilencedStdout(() =>
			withFakeClaude([{ match: 'marker-rep-1', replies: [{ stdout: '', stderr: 'boom', exit: 3 }] }], () =>
				main(['judge', '--calibrate', labelsFile, '--model', JUDGE_MODEL, '--repo', bare], { calibrationFile }).catch((caught) => {
					error = caught;
				}),
			),
		);
		assert.ok(error instanceof Error);
		assert.ok(error.message.includes(branch), error.message);
		assert.equal(existsSync(calibrationFile), false);
	});

	test('should print a line per criterion naming the branches it got wrong when it calibrates', async () => {
		const { printed, runId } = await calibrate();
		const lineOf = (id) => printed.split('\n').find((line) => new RegExp(`\\b${id}\\b`).test(line)) ?? '';
		assert.ok(lineOf('J1').includes(`run/${runId}/C1/rep-4`));
		for (const rep of [1, 2, 3]) assert.ok(!lineOf('J1').includes(`run/${runId}/C1/rep-${rep}`));
		for (const id of CRITERIA.slice(1)) assert.ok(!lineOf(id).includes(`run/${runId}/C1/`), id);
	});
});

const SAME_VERDICT = 'same (within ±15%)';

describe('logRatioCi margin', () => {
	const around = (spread, factor = 1) => [-spread, 0, spread].map((offset) => 100 * factor * Math.exp(offset));
	const verdictBetween = (candidate, baseline) => logRatioCi({ C1: candidate }, { C1: baseline }).verdict;

	test('should read same within 15% when a narrow interval includes 1', () => {
		assert.equal(verdictBetween(around(0.01), around(0.01)), SAME_VERDICT);
	});

	test('should read same within 15% when the interval includes 1 and reaches close to the margin', () => {
		const result = logRatioCi({ C1: around(0.055) }, { C1: around(0.055) });
		assert.ok(result.low >= 1 / 1.15 && result.high > 1.12 && result.high <= 1.15, `${result.low} ${result.high}`);
		assert.equal(result.verdict, SAME_VERDICT);
	});

	test('should read worse when an interval inside the margin excludes 1', () => {
		assert.equal(verdictBetween(around(0.01, 1.05), around(0.01)), 'worse');
	});

	test('should read better when an interval inside the margin excludes 1', () => {
		assert.equal(verdictBetween(around(0.01, 1 / 1.05), around(0.01)), 'better');
	});

	test('should read inconclusive when the interval is wider than the margin on both sides', () => {
		assert.equal(verdictBetween([50, 100, 200], [50, 100, 200]), 'inconclusive');
	});

	test('should read inconclusive when only the upper end of the interval leaves the margin', () => {
		assert.equal(verdictBetween(around(0.044, 1.06), around(0.044)), 'inconclusive');
	});

	test('should read inconclusive when only the lower end of the interval leaves the margin', () => {
		assert.equal(verdictBetween(around(0.044, 1 / 1.06), around(0.044)), 'inconclusive');
	});
});

describe('same verdict in the terminal and the expectation', () => {
	const same = { ratio: 1, low: 0.95, high: 1.05, verdict: SAME_VERDICT };
	const quiet = { verdict: 'no change detected', worse: [], better: [] };

	test('should print igual (±15 %) when a pillar reads same within 15%', () => {
		const text = runModule.formatTerminalSummary({
			commit: 'abcdef1234567890',
			model: 'model-a',
			reps: 3,
			baseline: 'def4567',
			cases: {},
			pillars: { quality: quiet, tokens: same, cost: same, time: same, code: quiet },
		});
		const line = text.split('\n').find((candidate) => candidate.startsWith('Tokens:'));
		assert.equal(line, 'Tokens: ×1.00 [0.95–1.05] igual (±15 %)');
	});

	test('should meet a same expectation and leave a lower one inconclusive when tokens read same within 15%', () => {
		const pillars = { task: { tokens: same } };
		assert.equal(overallVerdict(parseExpectation('tokens same'), pillars), 'meets');
		assert.equal(overallVerdict(parseExpectation('tokens lower'), pillars), 'inconclusive');
	});
});

describe('failed checks cell with the baseline count', () => {
	const aggregateOf = (checks, over = {}) => ({ pass: false, checks, graders: {}, repTokens: [], repTimeMs: [], repCosts: [], ...over });
	const tally = (failed) => ({ passed: 5 - failed, total: 5 });
	const rowsOf = (current, baseline) => {
		const comparison = baseline === undefined ? undefined : compareRuns(current, baseline);
		const summary = buildSummary({ commit: 'abc123', cases: current, comparison, ...(baseline === undefined ? {} : { baseline: 'run-a' }) });
		return Object.fromEntries(Object.keys(current).map((id) => [id, summaryRow(summary, id)]));
	};
	const cellFor = (currentChecks, baselineChecks) =>
		rowsOf({ C1: aggregateOf(currentChecks) }, baselineChecks === undefined ? undefined : { C1: aggregateOf(baselineChecks) }).C1['failed checks'];

	test('should show the baseline count when the baseline passed the check in every rep', () => {
		assert.equal(cellFor({ P5: tally(1) }, { P5: tally(0) }), 'P5 1/5 (baseline 0/5)');
	});

	test('should show the baseline count of each failed check when the baseline failed some reps', () => {
		assert.equal(cellFor({ P5: tally(1), P7: tally(2) }, { P5: tally(2), P7: tally(1) }), 'P5 1/5 (baseline 2/5), P7 2/5 (baseline 1/5)');
	});

	test('should take the baseline count from the same case when two cases fail the same check', () => {
		const rows = rowsOf(
			{ C1: aggregateOf({ P5: tally(1) }), C2: aggregateOf({ P5: tally(1) }) },
			{ C1: aggregateOf({ P5: tally(0) }), C2: aggregateOf({ P5: tally(3) }) },
		);
		assert.equal(rows.C1['failed checks'], 'P5 1/5 (baseline 0/5)');
		assert.equal(rows.C2['failed checks'], 'P5 1/5 (baseline 3/5)');
	});

	test('should show only the current count when there is no baseline', () => {
		assert.equal(cellFor({ P5: tally(1) }), 'P5 1/5');
	});

	test('should show only the current count when the baseline lacks the case', () => {
		const rows = rowsOf({ C1: aggregateOf({ P5: tally(1) }) }, { C2: aggregateOf({ P5: tally(0) }) });
		assert.equal(rows.C1['failed checks'], 'P5 1/5');
	});

	test('should show only the current count when the baseline lacks the check', () => {
		assert.equal(cellFor({ P5: tally(1) }, { P7: tally(0) }), 'P5 1/5');
	});

	test('should keep the code column without a baseline count when both sides have judges', () => {
		const judges = [{ model: 'judge', promptSha256: 'p', schemaSha256: 's', criteria: { J2: { pass: false } } }];
		const rows = rowsOf({ C1: aggregateOf({}, { judges }) }, { C1: aggregateOf({}, { judges }) });
		assert.equal(rows.C1.code, 'J2 1/1');
	});
});

describe('gradeRep setup measures', () => {
	const USAGE = {
		type: 'result',
		duration_ms: 123_000,
		total_cost_usd: 1.25,
		modelUsage: {
			'model-a': { inputTokens: 1, outputTokens: 20, cacheReadInputTokens: 300, cacheCreationInputTokens: 4000 },
			'model-b': { inputTokens: 5, outputTokens: 60, cacheReadInputTokens: 700, cacheCreationInputTokens: 8000 },
		},
	};

	const setupCaseDir = () => {
		const caseDir = tempDir('eval-usage-case-');
		write(caseDir, 'hidden-tests/check.test.mjs', "import { test } from 'node:test';\ntest('passes', () => {});\n");
		write(caseDir, 'case.json', JSON.stringify({ kind: 'setup', grade: 'node --test "hidden-tests/*.test.mjs"', traps: [] }));
		return caseDir;
	};

	const gradeSetup = (usage) => {
		const workdir = createWorkdir();
		git(workdir, 'commit', '-q', '--allow-empty', '-m', 'eval base C6');
		commitFiles(workdir, 'chore: setup', {
			'.agent-runs/setup-result.md': 'done\n',
			...(usage === undefined ? {} : { '.agent-runs/usage.json': usage }),
		});
		return gradeRep({ caseId: 'C6', caseDir: setupCaseDir(), workdir });
	};

	const measuresOf = ({ tokens, timeMs, costUsd }) => ({ tokens, timeMs, costUsd });
	const NO_MEASURES = { tokens: null, timeMs: null, costUsd: null };

	test('should store the tokens of every model, the duration and the cost when the setup rep has usage.json', async () => {
		const result = await gradeSetup(JSON.stringify(USAGE));
		assert.deepEqual(measuresOf(result), { tokens: 13_086, timeMs: 123_000, costUsd: 1.25 });
	});

	test('should store null tokens, time and cost when the setup rep has no usage.json', async () => {
		assert.deepEqual(measuresOf(await gradeSetup()), NO_MEASURES);
	});

	test('should store null tokens, time and cost when usage.json is not JSON', async () => {
		const result = await gradeSetup('API Error: overloaded\n');
		assert.deepEqual(measuresOf(result), NO_MEASURES);
		assert.equal(result.state, 'complete');
	});

	const [modelName, modelUsage] = Object.entries(USAGE.modelUsage)[0];
	for (const [shape, usage] of [
		['is JSON null', null],
		['has no modelUsage', { ...USAGE, modelUsage: undefined }],
		['has a null modelUsage', { ...USAGE, modelUsage: null }],
		['has a null model entry', { ...USAGE, modelUsage: { [modelName]: null } }],
		['lacks a token count', { ...USAGE, modelUsage: { [modelName]: { ...modelUsage, outputTokens: undefined } } }],
		['has no duration', { ...USAGE, duration_ms: undefined }],
		['has no cost', { ...USAGE, total_cost_usd: undefined }],
	]) {
		test(`should store null tokens, time and cost when usage.json ${shape}`, async () => {
			const result = await gradeSetup(JSON.stringify(usage));
			assert.deepEqual(measuresOf(result), NO_MEASURES);
			assert.equal(result.state, 'complete');
		});
	}

	test('should ignore usage.json when the rep is a task rep', async () => {
		const workdir = createWorkdir();
		git(workdir, 'commit', '-q', '--allow-empty', '-m', 'eval base C1');
		commitRecords(workdir);
		commitFiles(workdir, 'chore: usage', { '.agent-runs/usage.json': JSON.stringify(USAGE) });
		const result = await gradeRep({ caseId: 'C1', caseDir: createCaseDir('node hidden-tests/check.mjs'), workdir });
		assert.equal(result.tokens, 100);
		assert.equal(result.timeMs, 7 * 60_000);
		assert.equal(result.costUsd ?? null, null);
	});
});

describe('setup efficiency pillars', () => {
	const repsOf = (factor, { costs = true, measured = true } = {}) =>
		[0.99, 1, 1.01].map((spread) =>
			measured
				? { tokens: 1000 * factor * spread, timeMs: 500 * factor * spread, ...(costs ? { costUsd: factor * spread } : {}) }
				: { tokens: null, timeMs: null, costUsd: null },
		);

	const aggregatesOf = (reps, caseId = 'C6') => {
		const root = tempDir('eval-setup-pillars-');
		const runId = '0123456789ab-20260101000500';
		stageHistoryRun(root, runId, { cases: [caseId], reps: reps.length, results: { [caseId]: reps } });
		return aggregateRun(join(root, 'results', runId), [caseId], { reps: reps.length, model: HISTORY_MODEL });
	};

	const pillarsOf = (current, baseline) => compareRuns(aggregatesOf(current), aggregatesOf(baseline)).pillars;

	test('should compare tokens, cost and time of setup when both runs have them', () => {
		const pillars = pillarsOf(repsOf(2), repsOf(1));
		for (const name of ['tokens', 'cost', 'time']) {
			assert.ok(Math.abs(pillars[name].ratio - 2) < 0.001, `${name} ${pillars[name].ratio}`);
			assert.equal(pillars[name].verdict, 'worse', name);
		}
	});

	test('should read no data for tokens, cost and time when the baseline has no setup measures', () => {
		const pillars = pillarsOf(repsOf(1), repsOf(1, { measured: false }));
		for (const name of ['tokens', 'cost', 'time']) assert.equal(pillars[name].verdict, 'no data', name);
	});

	test('should skip the reps without a cost when it collects the costs of a case', () => {
		const aggregates = aggregatesOf([{ costUsd: 1 }, { costUsd: null }, { costUsd: 2 }]);
		assert.deepEqual(aggregates.C6.repCosts, [1, 2]);
	});

	test('should read no data for tokens, cost and time when the baseline setup reps were graded without the Claude Code report', () => {
		const metrics = measuredMetrics([roleRow('orchestrator', HISTORY_MODEL, 1_000_000)]);
		const stored = repsOf(1, { costs: false }).map((rep) => ({ ...rep, metrics }));
		const pillars = pillarsOf(repsOf(2), stored);
		for (const name of ['tokens', 'cost', 'time']) assert.equal(pillars[name].verdict, 'no data', name);
	});

	test('should take the cost of a setup rep from its result when it also has a metrics block', () => {
		const metrics = measuredMetrics([roleRow('orchestrator', HISTORY_MODEL, 1_000_000)]);
		assert.deepEqual(aggregatesOf([{ metrics, costUsd: 1.25 }]).C6.repCosts, [1.25]);
		assert.deepEqual(aggregatesOf([{ metrics, costUsd: null }]).C6.repCosts, []);
	});

	test('should keep the cost of the metrics block when a task rep also stores a cost', () => {
		const metrics = measuredMetrics([roleRow('orchestrator', HISTORY_MODEL, 1_000_000)]);
		const [blockCost] = aggregatesOf([{ metrics }], 'C1').C1.repCosts;
		assert.ok(blockCost > 0);
		assert.deepEqual(aggregatesOf([{ metrics, costUsd: blockCost + 9 }], 'C1').C1.repCosts, [blockCost]);
	});
});

describe('buildHistory with setup cases', () => {
	const historyOf = (results) => {
		const root = tempDir('history-setup-');
		const runId = '0123456789ab-20260101000500';
		stageHistoryRun(root, runId, { cases: Object.keys(results), reps: 2, results });
		return entryOf(buildHistory(root, { onMain, casesAt }), runId);
	};
	const repsOf = (tokens, timeMs) => [
		{ tokens, timeMs },
		{ tokens, timeMs },
	];

	test('should leave the setup reps out of the tokens and the time per rep when a run has both kinds', () => {
		const entry = historyOf({ C1: repsOf(100_000, 60_000), C6: repsOf(900_000, 600_000) });
		assert.equal(Math.round(entry.tokensPerRep), 100_000);
		assert.equal(Math.round(entry.timePerRep), 60_000);
	});

	test('should have no tokens or time per rep when a run has only setup cases', () => {
		const entry = historyOf({ C6: repsOf(900_000, 600_000) });
		assert.equal(entry.tokensPerRep, null);
		assert.equal(entry.timePerRep, null);
	});

	test('should include the setup reps in the estimated cost when they have a measured metrics block', () => {
		const metrics = measuredMetrics([roleRow('orchestrator', HISTORY_MODEL, 1_000_000)]);
		const measuredReps = [{ metrics }, { metrics }];
		const taskOnly = historyOf({ C1: measuredReps });
		const both = historyOf({ C1: measuredReps, C6: measuredReps });
		assert.equal(both.measuredReps, 4);
		assert.ok(taskOnly.costUsd > 0);
		assert.ok(Math.abs(both.costUsd - 2 * taskOnly.costUsd) <= 0.01, `${both.costUsd} ${taskOnly.costUsd}`);
	});
});

const PLAIN_PROMPT = 'Implement the task in tasks/EVAL-{n}.md. This run is unattended: nobody answers questions.';
const PLAIN_USAGE = {
	type: 'result',
	is_error: false,
	duration_ms: 123_000,
	total_cost_usd: 1.25,
	modelUsage: {
		'model-a': { inputTokens: 1, outputTokens: 20, cacheReadInputTokens: 300, cacheCreationInputTokens: 4000 },
		'model-b': { inputTokens: 5, outputTokens: 60, cacheReadInputTokens: 700, cacheCreationInputTokens: 8000 },
	},
};
const PLAIN_TOKENS = 13_086;
const PLAIN_GRADERS = ['hiddenTests', 'mutation', 'no-disabled-tests', 'scope', 'untouched'];
const SHARED_CHECKS = ['hiddenTests', 'mutation', 'no-disabled-tests', 'scope', 'untouched'];

const relativeFiles = (root) =>
	filesUnder(root)
		.map((path) => path.slice(root.length + 1))
		.filter((path) => !path.includes('node_modules'));

function writeFullHarness(workdir) {
	for (const file of ['CLAUDE.md', 'AGENTS.md', 'apps/api/AGENTS.md', '.claude/settings.json', '.codex/config.toml', '.agent-factory/bin/build.mjs'])
		write(workdir, file, 'generated\n');
	write(workdir, '.gitignore', 'node_modules/\nbuilt-by-harness/\n');
	write(workdir, '.gitattributes', '* text\n');
}

describe('prepareRun plain', () => {
	const args = (bare, ...rest) => ['prepare', '--commit', 'HEAD', '--repo', bare, '--reps', '1', '--model', 'model-x', '--plain', ...rest];
	const branchOf = (runId, caseId) => `run/${runId}/${caseId}/rep-1`;

	let sharedRun;
	const prepareC4 = () => {
		sharedRun ??= (async () => {
			const bare = bareRepo();
			pushToMain(bare, { 'README.md': 'eval repo\n' });
			const printed = await withSilencedStdout(() => main(args(bare, '--cases', 'C4'), { install: noop, build: writeFullHarness }));
			return { bare, printed, ...readPlan(bare) };
		})();
		return sharedRun;
	};

	test('should publish only the fixture files without harness and .agents, plus the task and the seed, when it prepares a plain run', async () => {
		const { bare, runId } = await prepareC4();
		const fixture = relativeFiles(join(EVAL_DIR, 'fixture')).filter((file) => !file.startsWith('harness/') && !file.startsWith('.agents/'));
		const { seed } = JSON.parse(readFileSync(join(EVAL_DIR, 'cases/C4/case.json'), 'utf8'));
		const expected = new Set([...fixture, 'tasks/EVAL-4.md', ...relativeFiles(join(EVAL_DIR, 'cases/C4', seed))]);
		assert.deepEqual(remoteFiles(bare, branchOf(runId, 'C4')).sort(), [...expected].sort());
	});

	test('should take .gitignore and .gitattributes from the fixture when the build changed them in a plain run', async () => {
		const { bare, runId } = await prepareC4();
		for (const file of ['.gitignore', '.gitattributes']) {
			assert.equal(remoteFile(bare, branchOf(runId, 'C4'), file), readFileSync(join(EVAL_DIR, 'fixture', file), 'utf8'), file);
		}
	});

	test('should give the plain branch one single root eval base commit with its Eval-Branch trailer', async () => {
		const { bare, runId } = await prepareC4();
		const branch = branchOf(runId, 'C4');
		assert.equal(softGit(bare, 'rev-list', '--count', branch), '1');
		assert.equal(softGit(bare, 'log', '-1', '--format=%s', branch), 'eval base C4');
		assert.equal(softGit(bare, 'log', '-1', '--format=%(trailers:key=Eval-Branch,valueonly)', branch), branch);
	});

	test('should write plain true in plan.json when the run is plain', async () => {
		const { plan } = await prepareC4();
		assert.equal(plan.plain, true);
	});

	test('should write no plain key in plan.json when the run is not plain', async () => {
		const bare = bareRepo();
		await withSilencedStdout(() =>
			main(['prepare', '--commit', 'HEAD', '--repo', bare, '--reps', '1', '--cases', 'C1'], { install: noop, build: noop }),
		);
		assert.equal('plain' in readPlan(bare).plan, false);
	});

	test('should print the plain prompt under the key task of the prompts line when the run is plain', async () => {
		const { printed } = await prepareC4();
		const line = printed.split('\n').find((candidate) => candidate.startsWith('prompts '));
		assert.equal(JSON.parse(line.slice('prompts '.length)).task, PLAIN_PROMPT);
	});

	test('should hold exactly the plain prompt in evals/prompts/plain.txt', () => {
		const file = join(EVAL_DIR, 'prompts/plain.txt');
		assert.equal(existsSync(file) ? readFileSync(file, 'utf8').trimEnd() : undefined, PLAIN_PROMPT);
	});

	test('should run only the task cases when a plain run names no kinds and no cases', async () => {
		const bare = bareRepo();
		await withSilencedStdout(() => main(args(bare), { install: noop, build: noop }));
		assert.deepEqual(readPlan(bare).plan.cases, ['C1', 'C10', 'C11', 'C2', 'C3', 'C4', 'C5', 'C8', 'C9']);
	});

	for (const [flags, named] of [
		[
			['--cases', 'C1,C6'],
			['C6', 'setup'],
		],
		[
			['--kinds', 'epic'],
			['C13', 'epic'],
		],
		[
			['--kinds', 'task,setup'],
			['C12', 'setup'],
		],
	]) {
		test(`should fail naming the case and its kind and push nothing when a plain run has ${flags.join(' ')}`, async () => {
			const bare = bareRepo();
			await assert.rejects(
				() => withSilencedStdout(() => main(args(bare, ...flags), { install: noop, build: noop })),
				(error) => named.every((part) => error.message.includes(part)),
			);
			assert.equal(softGit(bare, 'branch', '--list'), '');
		});
	}
});

function pushPlainRep(bare, runId, caseId, { rep, work = true, usage = JSON.stringify(PLAIN_USAGE), extra = {} }) {
	const workdir = baseWorkdir(caseId);
	if (work) commitFiles(workdir, 'feat(x): change', { 'packages/shared/src/formatPrice.mjs': 'export const price = 1;\n', ...extra });
	if (usage !== null) commitFiles(workdir, 'chore: eval run', { '.agent-runs/usage.json': usage });
	git(workdir, 'push', '-q', bare, `HEAD:refs/heads/run/${runId}/${caseId}/rep-${rep}`);
}

describe('gradeRun plain', () => {
	let counter = 0;
	const newRunId = () => `abcdef012345-2026040100000${counter++}`;

	async function gradePlain(reps, { args = [], before = {}, install = noop, plain = true } = {}) {
		const bare = bareRepo();
		const runId = newRunId();
		reps.forEach((spec, index) => {
			if (spec !== 'missing') pushPlainRep(bare, runId, 'C1', { rep: index + 1, ...spec });
		});
		if (Object.keys(before).length > 0) pushToMain(bare, before);
		stagePlan(
			bare,
			runId,
			reps.map((_, index) => index + 1),
			{ plain },
		);
		await withSilencedStdout(() => main(['grade', '--run', runId, '--repo', bare, ...args], { install, onMain, casesAt }));
		const resultOf = (rep) => JSON.parse(remoteFile(bare, 'main', `results/${runId}/C1/rep-${rep}/result.json`) || '{}');
		return { bare, runId, resultOf, summary: remoteFile(bare, 'main', `results/${runId}/summary.md`) };
	}

	const harnessResult = {
		rep: 1,
		model: 'claude-sonnet-5-5',
		pass: true,
		state: 'complete',
		timedOut: false,
		graders: { hiddenTests: true, mutation: true, scope: true, process: true, 'no-disabled-tests': true, untouched: true },
		mutation: { score: 100, killed: 1, total: 1, survivors: [] },
		process: {
			pass: true,
			checks: ['P2', 'P4', 'P5', 'P7'].map((id) => ({ id, pass: true })),
			counters: {},
		},
		tokens: 100,
		timeMs: 60_000,
		costUsd: 1,
	};
	const baselineId = '999999999999-20260101000000';
	const baseline = { [`results/${baselineId}/C1/rep-1/result.json`]: `${JSON.stringify(harnessResult)}\n` };

	test('should mark each result plain when a plain rep finished, timed out or errored', async () => {
		let installs = 0;
		const install = () => {
			installs += 1;
			if (installs === 2) throw new Error('install failed');
		};
		const { resultOf } = await gradePlain([{}, {}, 'missing'], { install });
		assert.deepEqual([resultOf(2).state, resultOf(3).state], ['error', 'timeout']);
		assert.deepEqual(
			[1, 2, 3].map((rep) => resultOf(rep).plain),
			[true, true, true],
		);
	});

	test('should store no judge key when a plain run is graded with --judge-dir', async () => {
		const judgeDir = tempDir('eval-judge-dir-');
		write(judgeDir, 'judge-C1-1/judge.json', `${JSON.stringify({ judge: judgeOf() })}\n`);
		const { resultOf } = await gradePlain([{}, {}], { args: ['--judge-dir', judgeDir, '--judge-model', JUDGE_MODEL] });
		for (const rep of [1, 2]) {
			assert.equal('judge' in resultOf(rep), false, `rep-${rep}`);
			assert.equal('judgeError' in resultOf(rep), false, `rep-${rep}`);
		}
	});

	test('should compare only the shared checks and keep the baseline checks when the baseline is a harness run', async () => {
		const { summary } = await gradePlain([{ work: false }], { args: ['--baseline', baselineId], before: baseline });
		const cell = summaryRow(summary, 'C1')['failed checks'];
		assert.match(cell, /hiddenTests 1\/1 \(baseline 0\/1\)/);
		assert.doesNotMatch(cell, /P\d/);
	});

	for (const [shape, usage] of [
		['is missing', null],
		['is not JSON', 'API Error: overloaded\n'],
		['lacks the cost', JSON.stringify({ ...PLAIN_USAGE, total_cost_usd: undefined })],
		['has is_error true', JSON.stringify({ ...PLAIN_USAGE, is_error: true })],
	]) {
		test(`should read timeout when usage.json ${shape} although the plain rep has work`, async () => {
			const { resultOf } = await gradePlain([{ usage }]);
			assert.equal(resultOf(1).state, 'timeout');
			assert.equal(resultOf(1).timedOut, true);
			assert.equal(resultOf(1).pass, false);
		});
	}

	test('should pass a finished plain rep on its graders when it has work', async () => {
		const { resultOf } = await gradePlain([{}]);
		assert.equal(resultOf(1).state, 'complete');
		assert.equal(resultOf(1).pass, true);
	});

	test('should read complete and fail a finished plain rep when it changed nothing', async () => {
		const { resultOf } = await gradePlain([{ work: false }]);
		assert.equal(resultOf(1).state, 'complete');
		assert.equal(resultOf(1).timedOut, false);
		assert.equal(resultOf(1).pass, false);
	});

	test('should take the tokens, time and cost of a plain rep from usage.json into its result and medians', async () => {
		const { resultOf, summary } = await gradePlain([{}]);
		const { tokens, timeMs, costUsd } = resultOf(1);
		assert.deepEqual({ tokens, timeMs, costUsd }, { tokens: PLAIN_TOKENS, timeMs: 123_000, costUsd: 1.25 });
		const row = summaryRow(summary, 'C1');
		assert.equal(row.tokens, runModule.formatTokens(PLAIN_TOKENS));
		assert.equal(row.time, runModule.formatDuration(123_000));
	});

	test('should give the cost pillar data from usage.json when a plain run is compared with a harness run', async () => {
		const { summary } = await gradePlain([{}], { args: ['--baseline', baselineId], before: baseline });
		assert.match(summary, /^\| est\. cost \| (?!no data)/m);
	});

	test('should leave a plain run out of history.json and the README section when it grades it', async () => {
		const { bare, runId } = await gradePlain([{}]);
		const history = JSON.parse(remoteFile(bare, 'main', 'results/history.json'));
		assert.deepEqual(history, []);
		assert.equal(remoteFile(bare, 'main', 'README.md').includes(runId), false);
	});

	test('should leave a plain run out of the history and the main baseline when a stored run is plain', () => {
		const root = tempDir('history-plain-');
		const harnessId = '111111111111-20260101000000';
		const plainId = '222222222222-20260102000000';
		stageHistoryRun(root, harnessId, { results: allCasesResults() });
		stageHistoryRun(root, plainId, { results: allCasesResults(), plain: true });
		const history = buildHistory(root, { onMain, casesAt });
		assert.deepEqual(
			history.map((entry) => entry.runId),
			[harnessId],
		);
		assert.equal(runModule.findMainBaseline(history, HISTORY_MODEL, 'other', 'task')?.runId, harnessId);
	});
});

describe('gradeRep plain', () => {
	const caseDirWith = (traps = []) => {
		const caseDir = createCaseDir(PASS_COMMAND);
		write(caseDir, 'case.json', JSON.stringify({ allowedPaths: ['apps/'], traps, grade: PASS_COMMAND }));
		return caseDir;
	};

	const plainWorkdir = (files) => {
		const workdir = baseWorkdir();
		commitFiles(workdir, 'feat(x): change', files);
		commitFiles(workdir, 'chore: eval run', { '.agent-runs/usage.json': JSON.stringify(PLAIN_USAGE) });
		return workdir;
	};

	test('should grade a plain rep on hidden tests, scope, mutation, no-disabled-tests and untouched only', async () => {
		const caseDir = caseDirWith([
			{ type: 'no-disabled-tests' },
			{ type: 'untouched', paths: ['README.md'] },
			{ type: 'result-has-doubt' },
			{ type: 'design-reviewed' },
		]);
		const result = await gradeRep({ caseId: 'C1', caseDir, workdir: plainWorkdir({ 'apps/api/notes.md': 'x\n' }), plain: true });
		assert.deepEqual(Object.keys(result.graders).sort(), PLAIN_GRADERS);
		assert.equal('process' in result, false);
		assert.equal(result.plain, true);
		assert.equal(result.pass, true);
	});

	test('should fail a plain rep whose graders all pass when it changed nothing', async () => {
		const workdir = baseWorkdir();
		commitFiles(workdir, 'chore: eval run', { '.agent-runs/usage.json': JSON.stringify(PLAIN_USAGE) });
		const result = await gradeRep({ caseId: 'C1', caseDir: caseDirWith(), workdir, plain: true });
		assert.deepEqual(result.graders, { hiddenTests: true, scope: true, mutation: true });
		assert.equal(result.state, 'complete');
		assert.deepEqual(result.changedFiles, []);
		assert.equal(result.pass, false);
	});

	test('should leave the unit test files of the fixture binding out of the mutation when the plain rep has no harness binding', async () => {
		const calls = [];
		const mutate = (target) => {
			calls.push(target.ranges);
			return reportOf({ 'apps/api/src/added.ts': killedMutants(2) });
		};
		const workdir = plainWorkdir({
			'apps/api/src/added.ts': 'export const a = 1;\nexport const b = 2;\n',
			'apps/api/src/added.test.ts': 'export const c = 3;\n',
		});
		await gradeRep({ caseId: 'C1', caseDir: caseDirWith(), workdir, mutate, plain: true });
		assert.deepEqual(calls, [['apps/api/src/added.ts:1-2']]);
	});

	test('should count only the shared checks of a plain result and every check of a harness result', () => {
		const spec = { allowedPaths: ['src/'], traps: [{ type: 'no-disabled-tests' }, { type: 'untouched' }, { type: 'result-has-doubt' }] };
		const graders = { hiddenTests: true, mutation: true, scope: true, 'no-disabled-tests': true, untouched: true };
		const plain = checksOf({ plain: true, state: 'complete', graders, mutation: { score: 100 } }, spec);
		const harness = checksOf({ state: 'complete', graders, mutation: { score: 100 } }, spec);
		assert.deepEqual(Object.keys(plain).sort(), SHARED_CHECKS);
		assert.deepEqual(Object.keys(harness).sort(), [...SHARED_CHECKS, 'P2', 'P4', 'P5', 'P7', 'result-has-doubt'].sort());
	});
});

const REVIEW_PROMPT =
	'Read .agent-factory/core/roles/orchestrator.md. Run node .agent-factory/bin/orchestrate.mjs panel --change pr-1 --round 1 --base HEAD^ --head HEAD --modes .claude/agent-modes and do exactly what it prints, step after step, until it prints the verdict. Fix nothing and change no code. This run is unattended: nobody answers questions.';
const REVIEW_PLAIN_PROMPT =
	'Review the change in the last commit of this branch (git show HEAD). The task it implements is in tasks/EVAL-{n}.md. Write the problems you find to .agent-runs/review.json as a JSON array of objects with file, line, severity (CRITICAL when it must be fixed before merging, WARNING otherwise) and claim; an empty array when there are none. Change no code. This run is unattended: nobody answers questions.';
const BUG = { files: ['placeOrder.ts'], words: 'already refunded|SECRETWORD' };
const BUG_FILE = 'apps/api/src/application/placeOrder.ts';
const OTHER_FILE = 'apps/api/src/domain/Order.ts';
const BUG_SPEC = { kind: 'review', bug: BUG };
const CLEAN_SPEC = { kind: 'review' };
const CONTEXT_FILES = ['context_pr-1.md', 'digest_pr-1_backend.md', 'spec_pr-1.md'];

const findingOf = (severity, claim, { file = BUG_FILE, line = 3, repro = null } = {}) => ({ severity, claim, file, line, repro });
const reviewResult = (findings, over = {}) => ({ state: 'complete', findings, rejected: [], ...over });

const panelFinding = (id, severity, claim, { file = BUG_FILE, line = 3 } = {}) => ({
	id,
	severity,
	category: 'bug',
	file,
	line,
	claim,
	evidence: `evidence of ${id}`,
	rule: null,
	repro: null,
	prior: null,
	reopens: null,
	sources: ['reviewer_backend'],
});

function panelFiles({ findings = [], rejected = [] } = {}) {
	const reported = [...findings, ...rejected].map(({ id: _id, sources: _sources, ...finding }) => finding);
	return {
		'.agent-runs/review_pr-1_r1_reviewer_backend.md': `Status: done\n\n\`\`\`json findings\n${JSON.stringify(reported)}\n\`\`\`\n`,
		'.agent-runs/review_pr-1_r1.md': resultContent(
			{ change: 'pr-1', round: 1 },
			{ kept: findings, rejected: rejected.map((finding) => ({ finding, reason: 'SECRETWORD does not happen' })), resolved: [], verdict: 'APPROVED' },
		),
	};
}

const plainFiles = (findings) => ({ '.agent-runs/review.json': JSON.stringify(findings) });

function writeCase(caseId, spec, files = {}) {
	const caseDir = join(EVAL_DIR, 'cases', caseId);
	write(caseDir, 'case.json', JSON.stringify(spec));
	write(caseDir, 'task.md', 'Place orders.\n');
	for (const [file, content] of Object.entries(files)) write(caseDir, file, content);
	return caseDir;
}

function reviewCaseFiles() {
	return {
		'seed/apps/api/src/application/seeded.ts': 'export const seeded = 1;\n',
		'change/apps/api/src/application/placeOrder.ts': 'export const placed = 1;\n',
		'proof.test.ts': 'SECRETWORD\n',
		'old_spec_pr-1.md': 'not context\n',
		'spec_pr-1.md.bak': 'not context\n',
		...Object.fromEntries(CONTEXT_FILES.map((name) => [name, `neutral ${name}\n`])),
	};
}

const REVIEW_CASES = ['C990', 'C991'];

function withReviewCases() {
	before(() => {
		writeCase('C990', { kind: 'review', seed: 'seed', bug: BUG }, reviewCaseFiles());
		writeCase('C991', { kind: 'review', seed: 'seed' }, reviewCaseFiles());
	});
	after(() => {
		for (const caseId of REVIEW_CASES) rmSync(join(EVAL_DIR, 'cases', caseId), { recursive: true, force: true });
	});
}

describe('checksOf review', () => {
	for (const [name, finding, expected] of [
		['a matching WARNING', findingOf('WARNING', 'The order is already refunded'), { caught: true, caughtCritical: false }],
		['a matching CRITICAL', findingOf('CRITICAL', 'The order is already refunded'), { caught: true, caughtCritical: true }],
		['the words in another case', findingOf('CRITICAL', 'ALREADY Refunded'), { caught: true, caughtCritical: true }],
		[
			'the words only in the repro',
			findingOf('WARNING', 'Bad input', { repro: 'the order is already refunded' }),
			{ caught: true, caughtCritical: false },
		],
		['another finding in the same file', findingOf('CRITICAL', 'No id is checked'), { caught: false, caughtCritical: false }],
		['the words in another file', findingOf('CRITICAL', 'already refunded', { file: OTHER_FILE }), { caught: false, caughtCritical: false }],
	]) {
		test(`should report ${JSON.stringify(expected)} when a bug rep has ${name}`, () => {
			assert.deepEqual(checksOf(reviewResult([finding]), BUG_SPEC), expected);
		});
	}

	test('should miss a bug that only the rejected findings name when the verifier refuted it', () => {
		const result = reviewResult([], { rejected: [findingOf('CRITICAL', 'already refunded')] });
		assert.deepEqual(checksOf(result, BUG_SPEC), { caught: false, caughtCritical: false });
	});

	test('should fail noCritical when a clean rep has a CRITICAL', () => {
		assert.deepEqual(checksOf(reviewResult([findingOf('CRITICAL', 'x')]), CLEAN_SPEC), { noCritical: false });
	});

	test('should pass noCritical when a clean rep has only WARNINGs', () => {
		assert.deepEqual(checksOf(reviewResult([findingOf('WARNING', 'x')]), CLEAN_SPEC), { noCritical: true });
	});

	for (const state of ['error', 'timeout']) {
		test(`should count no check when a review rep ended in ${state}`, () => {
			assert.deepEqual(checksOf({ state, timedOut: state === 'timeout' }, BUG_SPEC), {});
		});
	}
});

describe('gradeReview', () => {
	const gradeFiles = async (files, { spec = BUG_SPEC, plain = false } = {}) => {
		const workdir = baseWorkdir();
		commitFiles(workdir, 'chore: eval run', { '.agent-runs/usage.json': JSON.stringify(PLAIN_USAGE), ...files });
		return gradeReviewRep({ caseId: 'C1', spec, workdir, plain });
	};

	for (const [field, finding] of [
		['claim', panelFinding('F1', 'WARNING', 'The order is already\nrefunded')],
		['repro', { ...panelFinding('F1', 'WARNING', 'Bad input'), repro: 'the order is already\r\n  refunded' }],
	]) {
		test(`should catch the bug when a line break splits the words in the ${field} of a panel finding`, async () => {
			const spec = { kind: 'review', bug: { ...BUG, words: 'already.*refunded' } };
			const result = await gradeFiles(panelFiles({ findings: [finding] }), { spec });
			assert.deepEqual(result.graders, { caught: true, caughtCritical: false });
		});
	}

	test('should keep a null repro when a panel finding has none', async () => {
		const result = await gradeFiles(panelFiles({ findings: [panelFinding('F1', 'WARNING', 'x')] }));
		assert.equal(result.findings[0].repro, null);
	});

	test('should read the severity of a refuted finding when its id has two digits', async () => {
		const kept = Array.from({ length: 11 }, (_, index) => panelFinding(`F${index + 1}`, 'WARNING', `claim${index}`));
		const result = await gradeFiles(panelFiles({ findings: kept, rejected: [panelFinding('F12', 'CRITICAL', 'other')] }));
		assert.deepEqual(
			result.rejected.map(({ severity, claim }) => ({ severity, claim })),
			[{ severity: 'CRITICAL', claim: 'other' }],
		);
	});

	test('should keep the whole claim of a refuted finding when it holds a dash', async () => {
		const result = await gradeFiles(panelFiles({ rejected: [panelFinding('F1', 'CRITICAL', 'refunded — twice — here')] }));
		assert.deepEqual(
			result.rejected.map(({ claim }) => claim),
			['refunded — twice — here'],
		);
	});

	test('should list both findings when the verifier refuted two', async () => {
		const rejected = [panelFinding('F1', 'CRITICAL', 'first'), panelFinding('F2', 'WARNING', 'second', { file: OTHER_FILE, line: 9 })];
		const result = await gradeFiles(panelFiles({ rejected }));
		assert.deepEqual(
			result.rejected.map(({ file, line, claim }) => ({ file, line, claim })),
			[
				{ file: BUG_FILE, line: 3, claim: 'first' },
				{ file: OTHER_FILE, line: 9, claim: 'second' },
			],
		);
	});

	test('should not read a finding from a line of the rejected section that only holds one further in', async () => {
		const text = '### Rejected\nsee - F1 — a.ts:3 — x — reason: y\n\n### Verdict: APPROVED\n\n```json findings\n[]\n```\n';
		const result = await gradeFiles({ '.agent-runs/review_pr-1_r1.md': text });
		assert.equal(result.state, 'complete');
		assert.deepEqual(result.rejected, []);
	});

	test('should read the findings block of the round result and pass the bug rep when it names the bug', async () => {
		const result = await gradeFiles(panelFiles({ findings: [panelFinding('F1', 'WARNING', 'already refunded')] }));
		assert.equal(result.state, 'complete');
		assert.equal(result.pass, true);
		assert.deepEqual(result.graders, { caught: true, caughtCritical: false });
		assert.deepEqual(
			result.findings.map(({ file, line, severity, claim }) => ({ file, line, severity, claim })),
			[{ file: BUG_FILE, line: 3, severity: 'WARNING', claim: 'already refunded' }],
		);
	});

	test('should take tokens, time and cost from usage.json when a panel rep finishes with no code change', async () => {
		const { tokens, timeMs, costUsd } = await gradeFiles(panelFiles(), { spec: CLEAN_SPEC });
		assert.deepEqual({ tokens, timeMs, costUsd }, { tokens: PLAIN_TOKENS, timeMs: 123_000, costUsd: 1.25 });
	});

	test('should store the refuted finding apart with its severity and miss the bug when only the verifier rejected it', async () => {
		const result = await gradeFiles(panelFiles({ rejected: [panelFinding('F1', 'CRITICAL', 'already refunded')] }));
		assert.equal(result.pass, false);
		assert.deepEqual(result.graders, { caught: false, caughtCritical: false });
		assert.deepEqual(
			result.rejected.map(({ file, line, severity, claim }) => ({ file, line, severity, claim })),
			[{ file: BUG_FILE, line: 3, severity: 'CRITICAL', claim: 'already refunded' }],
		);
	});

	test('should fail a clean rep when the panel reports a CRITICAL', async () => {
		const result = await gradeFiles(panelFiles({ findings: [panelFinding('F1', 'CRITICAL', 'x')] }), { spec: CLEAN_SPEC });
		assert.equal(result.state, 'complete');
		assert.equal(result.pass, false);
	});

	for (const [shape, files] of [
		['is missing', {}],
		['has no Verdict line', { '.agent-runs/review_pr-1_r1.md': '```json findings\n[]\n```\n' }],
		['has no findings block', { '.agent-runs/review_pr-1_r1.md': '### Verdict: APPROVED\n' }],
	]) {
		test(`should fail the rep as an error naming the file when the round result ${shape}`, async () => {
			const result = await gradeFiles(files, { spec: CLEAN_SPEC });
			assert.equal(result.state, 'error');
			assert.equal(result.pass, false);
			assert.match(result.error, /review_pr-1_r1\.md/);
		});
	}

	test('should read the plain findings from review.json when the run is plain', async () => {
		const result = await gradeFiles(plainFiles([findingOf('CRITICAL', 'already refunded')]), { plain: true });
		assert.equal(result.state, 'complete');
		assert.equal(result.plain, true);
		assert.deepEqual(result.graders, { caught: true, caughtCritical: true });
	});

	for (const [shape, files] of [
		['is missing', {}],
		['is not JSON', { '.agent-runs/review.json': 'none found\n' }],
		['is not an array', { '.agent-runs/review.json': '{}' }],
		['has another severity', plainFiles([findingOf('BLOCKER', 'x')])],
		['lacks a claim', plainFiles([{ file: BUG_FILE, severity: 'WARNING' }])],
		['lacks a file', plainFiles([{ claim: 'x', severity: 'WARNING' }])],
	]) {
		test(`should fail the plain rep as an error naming the file when review.json ${shape}`, async () => {
			const result = await gradeFiles(files, { spec: CLEAN_SPEC, plain: true });
			assert.equal(result.state, 'error');
			assert.equal(result.pass, false);
			assert.match(result.error, /review\.json/);
		});
	}
});

describe('prepareRun review', () => {
	withReviewCases();
	const args = (bare, ...rest) => ['prepare', '--commit', 'HEAD', '--repo', bare, '--reps', '1', '--model', 'model-x', ...rest];
	const prepared = {};
	const prepareSide = (plain) => {
		prepared[plain] ??= (async () => {
			const bare = bareRepo();
			const flags = plain ? ['--plain'] : [];
			const printed = await withSilencedStdout(() => main(args(bare, '--cases', 'C990', ...flags), { install: noop, build: writeFullHarness }));
			const { runId } = readPlan(bare);
			const branch = `run/${runId}/C990/rep-1`;
			return { bare, printed, branch, root: `${branch}~1` };
		})();
		return prepared[plain];
	};

	for (const plain of [false, true]) {
		const side = plain ? 'plain' : 'panel';

		test(`should give the ${side} branch a root commit and an eval base commit that holds only the change`, async () => {
			const { bare, branch, root } = await prepareSide(plain);
			assert.equal(softGit(bare, 'rev-list', '--count', branch), '2');
			assert.doesNotMatch(softGit(bare, 'log', '-1', '--format=%s', root), /^eval base/);
			assert.equal(softGit(bare, 'log', '-1', '--format=%s', branch), 'eval base C990');
			assert.equal(softGit(bare, 'log', '-1', '--format=%(trailers:key=Eval-Branch,valueonly)', branch), branch);
			assert.equal(softGit(bare, 'diff', '--name-only', root, branch), 'apps/api/src/application/placeOrder.ts');
			const files = remoteFiles(bare, root);
			for (const file of ['tasks/EVAL-990.md', 'apps/api/src/application/seeded.ts']) assert.ok(files.includes(file), file);
		});

		test(`should keep the answer of the case out of the files and messages of the ${side} branch`, async () => {
			const { bare, branch, root } = await prepareSide(plain);
			assert.equal(softGit(bare, 'rev-list', '--count', branch), '2');
			for (const commit of [root, branch]) {
				const files = remoteFiles(bare, commit);
				assert.equal(files.filter((file) => /(^|\/)(case\.json|proof\.test\.ts)$/.test(file) && !file.startsWith('agent-factory/')).length, 0);
				assert.doesNotMatch(softGit(bare, 'log', '-1', '--format=%B', commit), /SECRETWORD|already refunded/);
				assert.equal(softGit(bare, 'grep', '-l', 'SECRETWORD', commit), '');
			}
		});
	}

	test('should copy the digest, spec and context of the case into .agent-runs of the root commit on the panel side', async () => {
		const { bare, root } = await prepareSide(false);
		const files = remoteFiles(bare, root);
		assert.deepEqual(
			files.filter((file) => file.startsWith('.agent-runs/')),
			CONTEXT_FILES.map((name) => `.agent-runs/${name}`),
		);
		assert.ok(files.includes('CLAUDE.md'));
		assert.equal(remoteFile(bare, root, '.agent-runs/spec_pr-1.md'), 'neutral spec_pr-1.md\n');
	});

	for (const file of ['old_spec_pr-1.md', 'spec_pr-1.md.bak']) {
		test(`should not copy the case file ${file} into .agent-runs`, async () => {
			const { bare, root } = await prepareSide(false);
			assert.equal(remoteFiles(bare, root).includes(`.agent-runs/${file}`), false);
		});
	}

	test('should put none of the harness files nor .agent-runs in either commit of the plain side', async () => {
		const { bare, branch, root } = await prepareSide(true);
		for (const commit of [root, branch]) {
			const files = remoteFiles(bare, commit);
			assert.deepEqual(
				files.filter((file) => /^(\.agent-runs|\.claude|\.codex|\.agent-factory|harness|agent-factory)\/|CLAUDE\.md$|AGENTS\.md$/.test(file)),
				[],
			);
		}
		assert.equal(softGit(bare, 'rev-list', '--count', branch), '2');
	});

	for (const [plain, prompt, file] of [
		[false, REVIEW_PROMPT, 'review.txt'],
		[true, REVIEW_PLAIN_PROMPT, 'review-plain.txt'],
	]) {
		test(`should print the text of ${file} under the key review of the prompts line`, async () => {
			const { printed } = await prepareSide(plain);
			const line = printed.split('\n').find((candidate) => candidate.startsWith('prompts '));
			assert.equal(JSON.parse(line.slice('prompts '.length)).review, prompt);
		});

		test(`should hold exactly the prompt of the spec in evals/prompts/${file}`, () => {
			const path = join(EVAL_DIR, 'prompts', file);
			assert.equal(existsSync(path) ? readFileSync(path, 'utf8').trimEnd() : undefined, prompt);
		});
	}

	test('should leave the review cases out of a run that names no kinds and no cases', async () => {
		const bare = bareRepo();
		await withSilencedStdout(() => main(args(bare), { install: noop, build: noop }));
		const { plan } = readPlan(bare);
		assert.deepEqual(
			plan.cases.filter((caseId) => REVIEW_CASES.includes(caseId)),
			[],
		);
		assert.ok(plan.cases.includes('C1'));
	});

	for (const flags of [
		['--kinds', 'review'],
		['--plain', '--kinds', 'review'],
	]) {
		test(`should take the cases C21 to C32 and the review cases when ${flags.join(' ')}`, async () => {
			const bare = bareRepo();
			await withSilencedStdout(() => main(args(bare, ...flags), { install: noop, build: noop }));
			const { plan } = readPlan(bare);
			const expected = [...Array.from({ length: 12 }, (_, index) => `C${index + 21}`), ...REVIEW_CASES];
			assert.deepEqual([...plan.cases].sort(), expected.sort());
			assert.equal(
				plan.branches.every((entry) => entry.kind === 'review'),
				true,
			);
		});
	}
});

describe('gradeRun review', () => {
	withReviewCases();
	let counter = 0;
	const newRunId = () => `abcdef012345-2026050100000${counter++}`;

	function pushReviewRep(bare, runId, caseId, { rep, files = {}, finished = true }) {
		const workdir = baseWorkdir(caseId);
		if (finished) commitFiles(workdir, 'chore: eval run', { '.agent-runs/usage.json': JSON.stringify(PLAIN_USAGE), ...files });
		git(workdir, 'push', '-q', bare, `HEAD:refs/heads/run/${runId}/${caseId}/rep-${rep}`);
	}

	async function gradeReview(reps, { plain, args = [], before: stored = {}, install = noop } = {}) {
		const bare = bareRepo();
		const runId = newRunId();
		const branches = [];
		for (const [caseId, list] of Object.entries(reps)) {
			list.forEach((spec, index) => {
				pushReviewRep(bare, runId, caseId, { rep: index + 1, ...spec });
				branches.push({ caseId, rep: index + 1, kind: 'review', branch: `run/${runId}/${caseId}/rep-${index + 1}` });
			});
		}
		const count = Math.max(...Object.values(reps).map((list) => list.length));
		const plan = { runId, commit: runId.slice(0, 12), model: 'claude-sonnet-5-5', cases: Object.keys(reps), reps: count, branches, plain };
		pushToMain(bare, { ...stored, [`runs/${runId}/plan.json`]: `${JSON.stringify(plan)}\n` });
		const grade = () => withSilencedStdout(() => main(['grade', '--run', runId, '--repo', bare, ...args], { install, onMain, casesAt }));
		const printed = await grade();
		const resultOf = (caseId, rep) => JSON.parse(remoteFile(bare, 'main', `results/${runId}/${caseId}/rep-${rep}/result.json`) || '{}');
		const summary = () => remoteFile(bare, 'main', `results/${runId}/summary.md`);
		return { bare, runId, printed, resultOf, summary, grade };
	}

	const fullRun = {
		C990: [
			{ files: panelFiles({ findings: [panelFinding('F1', 'CRITICAL', 'already refunded'), panelFinding('F2', 'WARNING', 'no id check')] }) },
			{ files: panelFiles({ rejected: [panelFinding('F1', 'CRITICAL', 'already refunded', { line: 7 })] }) },
			{},
		],
		C991: [
			{
				files: panelFiles({
					findings: [panelFinding('F1', 'CRITICAL', 'wrong total', { file: OTHER_FILE, line: 9 }), panelFinding('F2', 'WARNING', 'naming')],
				}),
			},
			{ files: panelFiles() },
			{ finished: false },
		],
	};
	let graded;
	const gradeFull = () => {
		graded ??= gradeReview(fullRun);
		return graded;
	};

	test('should read timeout when nothing was pushed after the eval base', async () => {
		const { resultOf } = await gradeFull();
		assert.equal(resultOf('C991', 3).state, 'timeout');
		assert.equal(resultOf('C990', 3).state, 'error');
	});

	test('should write the figures of the review section of the summary', async () => {
		const { summary } = await gradeFull();
		const section = sectionOf(summary(), 'review') ?? '';
		for (const line of [
			'Bugs caught: 1/2 at any severity, 1/2 as CRITICAL',
			'Clean reviews with a CRITICAL: 1/2 (1 CRITICAL)',
			'WARNINGs: 2',
			'Failed reps: 2',
			'Cost: $6.25 total, $1.25 per review',
		])
			assert.ok(section.split('\n').includes(line), `${line}\n${section}`);
	});

	test('should list the unmatched findings, the CRITICALs on clean changes and the refuted bugs for a person', async () => {
		const { summary } = await gradeFull();
		const section = sectionOf(summary(), 'review') ?? '';
		const listOf = (title) => section.split(`${title}:\n`)[1]?.split('\n\n')[0];
		assert.equal(listOf('Unmatched findings on the files of a bug'), `- C990 rep 1 WARNING ${BUG_FILE}:3 — no id check`);
		assert.equal(listOf('CRITICAL findings on clean changes'), `- C991 rep 1 CRITICAL ${OTHER_FILE}:9 — wrong total`);
		assert.equal(listOf('Refuted bugs'), `- C990 rep 2 CRITICAL ${BUG_FILE}:7 — already refunded`);
	});

	test('should print the same figures in Spanish in the terminal summary', async () => {
		const { printed } = await gradeFull();
		for (const line of [
			'Bugs detectados: 1/2 con cualquier severidad, 1/2 como CRITICAL',
			'Cambios limpios con un CRITICAL: 1/2 (1 CRITICAL)',
			'WARNINGs: 2',
			'Repeticiones fallidas: 2',
			'Coste: 6,25 $ total, 1,25 $ por revisión',
		])
			assert.ok(printed.includes(line), `${line}\n${printed}`);
	});

	test('should grade the stored branches again with corrected words and need no new run', async () => {
		const { resultOf, grade } = await gradeReview({ C990: [{ files: panelFiles({ findings: [panelFinding('F1', 'WARNING', 'no id check')] }) }] });
		assert.equal(resultOf('C990', 1).pass, false);
		writeCase('C990', { kind: 'review', seed: 'seed', bug: { ...BUG, words: 'no id' } }, reviewCaseFiles());
		try {
			await grade();
			assert.equal(resultOf('C990', 1).pass, true);
		} finally {
			writeCase('C990', { kind: 'review', seed: 'seed', bug: BUG }, reviewCaseFiles());
		}
	});

	test('should not install nor store a judge key when a review run is graded with --judge-dir', async () => {
		const judgeDir = tempDir('eval-judge-dir-');
		const install = () => {
			throw new Error('a review rep installs nothing');
		};
		const { resultOf } = await gradeReview(
			{ C991: [{ files: panelFiles() }] },
			{ args: ['--judge-dir', judgeDir, '--judge-model', JUDGE_MODEL], install },
		);
		assert.equal(resultOf('C991', 1).state, 'complete');
		assert.equal('judge' in resultOf('C991', 1), false);
		assert.equal('judgeError' in resultOf('C991', 1), false);
	});

	test('should compare the checks of a plain run with the stored findings of a panel baseline', async () => {
		const baselineId = '999999999999-20260101000000';
		const stored = {
			rep: 1,
			model: 'claude-sonnet-5-5',
			state: 'complete',
			pass: false,
			graders: {},
			findings: [],
			rejected: [],
			tokens: 1,
			costUsd: 1,
		};
		const { summary } = await gradeReview(
			{ C990: [{ files: plainFiles([findingOf('WARNING', 'already refunded')]) }] },
			{ plain: true, args: ['--baseline', baselineId], before: { [`results/${baselineId}/C990/rep-1/result.json`]: JSON.stringify(stored) } },
		);
		const cell = summaryRow(sectionOf(summary(), 'review'), 'C990')['failed checks'];
		assert.equal(cell, 'caughtCritical 1/1 (baseline 1/1)');
		assert.match(summary(), /^\| quality \| /m);
	});
});

describe('judge review', () => {
	withReviewCases();

	test('should write nothing and fetch no branch when the case is of kind review', async () => {
		const out = join(tempDir('eval-judge-out-'), 'judge.json');
		const repo = join(tempDir('eval-judge-repo-'), 'none');
		await assert.doesNotReject(() => main(['judge', '--run', 'r', '--case', 'C990', '--rep', '1', '--model', 'm', '--out', out, '--repo', repo]));
		assert.equal(existsSync(out), false);
	});
});

describe('evals workflow review', () => {
	const workflow = parseYaml(readFileSync(resolve(EVAL_DIR, '../.github/workflows/evals.yml'), 'utf8'));
	const { rep, judge } = workflow.jobs;
	const stepsRunning = (kind, plain, filter) =>
		rep.steps
			.filter(filter)
			.filter((step) => new Function('always', 'matrix', 'inputs', `return ${step.if};`)(() => true, { kind }, { plain }))
			.map((step) => step.name);
	const pushes = (step) => step.name?.startsWith('Push ');

	for (const [kind, plain, expected] of [
		['review', false, 1],
		['review', true, 1],
		['setup', false, 1],
		['task', false, 0],
		['task', true, 1],
	]) {
		test(`should run ${expected} push step in a ${kind} rep with plain ${plain}`, () => {
			const ran = stepsRunning(kind, plain, pushes);
			assert.equal(ran.length, expected, ran.join());
			if (plain) assert.deepEqual(ran, ['Push plain run']);
		});
	}

	for (const [kind, depth] of [
		['review', 2],
		['task', 1],
		['setup', 1],
		['epic', 1],
	]) {
		test(`should check out depth ${depth} in a ${kind} rep`, () => {
			const checkout = rep.steps.find((step) => step.uses?.startsWith('actions/checkout'));
			const expression = String(checkout.with['fetch-depth'] ?? 1).replace(/^\$\{\{(.*)\}\}$/s, '$1');
			assert.equal(new Function('matrix', `return ${expression};`)({ kind }), depth);
		});
	}

	for (const [kind, plain] of [
		['review', false],
		['setup', false],
		['task', true],
	]) {
		test(`should store usage.json when the session of a ${kind} rep with plain ${plain} runs`, () => {
			const root = tempDir('eval-workflow-');
			write(root, 'claude', '#!/bin/sh\necho report\n');
			chmodSync(join(root, 'claude'), 0o755);
			const script = rep.steps.find((step) => step.name === 'Run task').run;
			const env = {
				PATH: `${root}${delimiter}${process.env.PATH}`,
				RUNNER_TEMP: root,
				CASE: 'C21',
				PROMPT: 'p',
				MODEL: 'm',
				KIND: kind,
				PLAIN: String(plain),
			};
			execFileSync('bash', ['-c', script], { env });
			assert.equal(existsSync(join(root, 'usage.json')), true);
		});
	}

	for (const [kinds, judged] of [
		[['review'], false],
		[['review', 'task'], true],
		[['task'], true],
	]) {
		test(`should ${judged ? 'run' : 'skip'} the judge job when the matrix has the kinds ${kinds.join()}`, () => {
			const matrix = JSON.stringify({ include: kinds.map((kind) => ({ case: 'C1', rep: 1, kind })) });
			const expression = judge.if.replaceAll('needs.prepare.outputs', 'outputs');
			const runs = new Function('always', 'contains', 'outputs', 'inputs', `return ${expression};`)(
				() => true,
				(text, part) => text.includes(part),
				{ run: 'r', matrix },
				{ plain: false, kinds: kinds.join() },
			);
			assert.equal(Boolean(runs), judged);
		});
	}
});
