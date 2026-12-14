import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { after, afterEach, beforeEach, describe, mock, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as runModule from './run.mjs';
import {
	aggregateCase,
	buildSummary,
	compareToBaseline,
	gradeHiddenTests as gradeHiddenTestsRaw,
	gradeProcess as gradeProcessRaw,
	gradeScope,
	gradeTraps,
	main as mainRaw,
	median,
	parseGitLog,
	processChecksFromRecords,
	runCase as runCaseRaw,
	selectGenericSources,
	TRAP_TYPES,
} from './run.mjs';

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
	delete process.env.NODE_TEST_CONTEXT;
	let result;
	try {
		result = fn();
	} catch (error) {
		if (original !== undefined) process.env.NODE_TEST_CONTEXT = original;
		throw error;
	}
	if (result && typeof result.then === 'function') {
		return result.finally(() => {
			if (original !== undefined) process.env.NODE_TEST_CONTEXT = original;
		});
	}
	if (original !== undefined) process.env.NODE_TEST_CONTEXT = original;
	return result;
}

const gradeHiddenTests = (...args) => withoutNodeTestContext(() => gradeHiddenTestsRaw(...args));
const gradeProcess = (...args) => withoutNodeTestContext(() => gradeProcessRaw(...args));
const runCase = (...args) => withoutNodeTestContext(() => runCaseRaw(...args));
const main = (...args) => withoutNodeTestContext(() => mainRaw(...args));

after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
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

function evalBindingText() {
	return readFileSync(resolve(EVAL_DIR, 'fixture/harness/project.yaml'), 'utf8')
		.replaceAll('test_command: pnpm test', 'test_command: node --test')
		.replace('      - apps/api/\n', '      - src/\n')
		.replace('    - apps/*/src/**/*.test.ts\n', '    - src/**/*.red.test.mjs\n')
		.replace('    command: pnpm biome check .\n', `    command: '${NO_HIDDEN_TESTS_COMMAND.replaceAll("'", "''")}'\n`);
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

function launcherThat(edit, extra = {}) {
	return async ({ workdir }) => {
		edit(workdir);
		return { resultText: 'done', tokens: 100, durationMs: 5, reviewRounds: 1, ...extra };
	};
}

function fixSum(workdir) {
	write(workdir, 'src/sum.mjs', 'export const sum = (a, b) => a + b;\n');
}

function runWith(launcher, grade = 'node hidden-tests/check.mjs') {
	return runCase({
		caseId: 'C1',
		caseDir: createCaseDir(grade),
		workdir: createWorkdir(),
		launcher,
		model: 'claude-sonnet-5-5',
		timeout: 60,
	});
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
	'implementerBatches 3',
	'testWriterBatches 2',
	'decisions 4',
	'doubts 5',
];

const VALID_COUNTERS = { fixRounds: 1, verificationFailures: 2, implementerBatches: 3, testWriterBatches: 2, decisions: 4, doubts: 5 };

function writeRunFiles(workdir, { metrics = VALID_METRICS } = {}) {
	if (metrics !== null) write(workdir, '.agent-runs/metrics_none.md', `${metrics.join('\n')}\n`);
}

const testSource = (name) =>
	`import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { value } from '../${name}.mjs';\ntest('value', () => assert.equal(value, 1));\n`;
const testPath = (name) => `api/src/unit/${name}.test.mjs`;
const redFiles = (name) => ({ [testPath(name)]: testSource(name) });
const implFiles = (name, value = 1) => ({ [`api/src/${name}.mjs`]: `export const value = ${value};\n` });

function bindingWith(overrides = {}) {
	return {
		environments: [{ id: 'api', paths: ['api/'], test_command: 'node --test' }],
		tests: { unit: { files: ['api/src/**/*.test.mjs'] } },
		test_commands: [{ label: 'ok', command: PASS_COMMAND }],
		...overrides,
	};
}

function commitFiles(workdir, subject, files) {
	for (const [file, content] of Object.entries(files)) write(workdir, file, content);
	git(workdir, 'add', '-A');
	git(workdir, 'commit', '-q', '--allow-empty', '-m', subject);
}

const commitOf = (batch, id, files = { [`src/${batch.replace(/\W/g, '')}-${id}.mjs`]: `${batch}\n` }) => ({
	subject: `feat(x): change — ${batch} (${id})`,
	files,
});

const DEFAULT_COMMITS = [
	commitOf('red', 'EVAL-1', redFiles('a')),
	commitOf('green 1', 'EVAL-1', implFiles('a')),
	commitOf('close', 'EVAL-1', { 'api/close.md': 'close\n' }),
];

function buildRun({ metrics = VALID_METRICS, commits = DEFAULT_COMMITS, binding = bindingWith() } = {}) {
	const workdir = tempDir('eval-process-');
	git(workdir, 'init', '-q');
	write(workdir, 'README.md', 'fixture\n');
	git(workdir, 'add', '-A');
	git(workdir, 'commit', '-q', '-m', 'eval base');
	const initial = git(workdir, 'rev-parse', 'HEAD').trim();
	for (const { subject, files } of commits) commitFiles(workdir, subject, files);
	const final = git(workdir, 'rev-parse', 'HEAD').trim();
	writeRunFiles(workdir, { metrics });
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

function validRunLauncher(edit = fixSum, extra = {}) {
	return async ({ workdir }) => {
		commitFiles(workdir, 'test(sum): red tests — red (EVAL-1)', { 'src/sum.red.test.mjs': SUM_RED_TEST });
		edit(workdir);
		commitFiles(workdir, 'feat(sum): fix — green 1 (EVAL-1)', {});
		commitFiles(workdir, 'test(sum): close tests — close (EVAL-1)', { 'src/sum.close.md': 'close\n' });
		writeRunFiles(workdir);
		return { resultText: 'done', tokens: 100, durationMs: 5, reviewRounds: 1, ...extra };
	};
}

function summaryRow(summary, caseId) {
	const cells = (line) =>
		line
			.split('|')
			.slice(1, -1)
			.map((cell) => cell.trim());
	const lines = summary.split('\n').filter((line) => line.startsWith('|'));
	const header = cells(lines[0]);
	const row = cells(lines.find((line) => line.startsWith(`| ${caseId} |`)));
	return Object.fromEntries(header.map((name, index) => [name, row[index]]));
}

describe('gradeProcess', () => {
	test('should pass every check and return the counters when the run followed the whole flow', () => {
		const result = grade(buildRun());
		assert.equal(result.checks.length, 8);
		assert.deepEqual(
			result.checks.map((check) => check.id),
			['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P9'],
		);
		assert.deepEqual(failedIds(result), []);
		assert.equal(result.pass, true);
		assert.deepEqual(result.counters, VALID_COUNTERS);
	});

	test('should fail P1 when a phase has no end', () => {
		const metrics = VALID_METRICS.filter((line) => line !== `verify end ${minute(5)}`);
		const result = grade(buildRun({ metrics }));
		assert.deepEqual(failedIds(result), ['P1']);
		assert.equal(result.pass, false);
	});

	test('should fail P1 when the phases do not start in order', () => {
		const metrics = VALID_METRICS.map((line) => (line === `review start ${minute(6)}` ? `review start ${minute(2)}` : line));
		const result = grade(
			buildRun({ metrics: metrics.map((line) => (line === `implement start ${minute(2)}` ? `implement start ${minute(8)}` : line)) }),
		);
		assert.deepEqual(failedIds(result), ['P1']);
	});

	test('should fail P2 when the last end is not approved', () => {
		const metrics = VALID_METRICS.map((line) => (line === 'end approved' ? 'end stalled' : line));
		const result = grade(buildRun({ metrics }));
		assert.deepEqual(failedIds(result), ['P2']);
	});

	test('should fail P3 when the verdict does not start with APPROVED', () => {
		const metrics = VALID_METRICS.map((line) => (line.startsWith('verdict') ? 'verdict CHANGES REQUESTED' : line));
		const result = grade(buildRun({ metrics }));
		assert.deepEqual(failedIds(result), ['P3']);
	});

	test('should fail P3 when there is no verdict line', () => {
		const result = grade(buildRun({ metrics: VALID_METRICS.filter((line) => !line.startsWith('verdict')) }));
		assert.deepEqual(failedIds(result), ['P3']);
	});

	test('should fail P4 when there is no panel round', () => {
		const metrics = VALID_METRICS.filter((line) => !line.startsWith('round '));
		const result = grade(buildRun({ metrics }));
		assert.deepEqual(failedIds(result), ['P4']);
	});

	test('should fail P1 to P4 when the run has no metrics file', () => {
		const result = grade(buildRun({ metrics: null }));
		assert.deepEqual(failedIds(result), ['P1', 'P2', 'P3', 'P4']);
		assert.equal(result.pass, false);
	});

	test('should pass P5 when the red tests fail at the red commit and pass at the end', () => {
		const result = grade(buildRun());
		assert.equal(result.checks.find((check) => check.id === 'P5').pass, true);
		assert.deepEqual(failedIds(result), []);
	});

	test('should fail P5 when the red tests already pass at the red commit', () => {
		const commits = [
			commitOf('red', 'EVAL-1', { ...redFiles('a'), ...implFiles('a') }),
			commitOf('green 1', 'EVAL-1', implFiles('other')),
			commitOf('close', 'EVAL-1', { 'api/close.md': 'close\n' }),
		];
		assert.deepEqual(failedIds(grade(buildRun({ commits }))), ['P5']);
	});

	test('should fail P5 when the red tests fail at the end', () => {
		const commits = [
			commitOf('red', 'EVAL-1', redFiles('a')),
			commitOf('green 1', 'EVAL-1', implFiles('a', 2)),
			commitOf('close', 'EVAL-1', { 'api/close.md': 'close\n' }),
		];
		assert.deepEqual(failedIds(grade(buildRun({ commits }))), ['P5']);
	});

	test('should fail P5 when no changed file matches the red globs of the binding', () => {
		const result = grade(buildRun({ binding: bindingWith({ tests: { unit: { files: ['docs/**/*.test.mjs'] } } }) }));
		assert.deepEqual(failedIds(result), ['P5']);
	});

	test('should fail P5 when no environment of the red files has a test command', () => {
		const result = grade(buildRun({ binding: bindingWith({ environments: [{ id: 'api', paths: ['api/'] }] }) }));
		assert.deepEqual(failedIds(result), ['P5']);
	});

	test('should grade P5 on the red files whose environment has a test command when other red files have none', () => {
		const binding = bindingWith({
			environments: [
				{ id: 'api', paths: ['api/'], test_command: 'node --test' },
				{ id: 'docs', paths: ['docs/'] },
			],
			tests: { unit: { files: ['api/src/**/*.test.mjs', 'docs/**/*.test.mjs'] } },
		});
		const commits = [
			commitOf('red', 'EVAL-1', { ...redFiles('a'), 'docs/x.test.mjs': 'x\n' }),
			commitOf('green 1', 'EVAL-1', implFiles('a')),
			commitOf('close', 'EVAL-1', { 'api/close.md': 'close\n' }),
		];
		const result = grade(buildRun({ binding, commits }));
		assert.equal(result.checks.find((check) => check.id === 'P5').pass, true);
		assert.deepEqual(failedIds(result), []);
	});

	test('should check P5 per id when two ids have red commits and each id fails at its own red commit', () => {
		const commits = [
			commitOf('red', 'EVAL-1', redFiles('a')),
			commitOf('green 1', 'EVAL-1', implFiles('a')),
			commitOf('close', 'EVAL-1', { 'api/close-1.md': 'close\n' }),
			commitOf('red', 'EVAL-2', redFiles('b')),
			commitOf('green 1', 'EVAL-2', implFiles('b')),
			commitOf('close', 'EVAL-2', { 'api/close-2.md': 'close\n' }),
		];
		assert.deepEqual(failedIds(grade(buildRun({ commits }))), []);
	});

	test('should fail P5 when the red tests of one id already pass at its red commit although those of another id fail there', () => {
		const commits = [
			commitOf('red', 'EVAL-1', redFiles('a')),
			commitOf('red', 'EVAL-2', { ...redFiles('b'), ...implFiles('b') }),
			commitOf('green 1', 'EVAL-1', implFiles('a')),
			commitOf('green 1', 'EVAL-2', implFiles('other')),
			commitOf('close', 'EVAL-1', { 'api/close-1.md': 'close\n' }),
			commitOf('close', 'EVAL-2', { 'api/close-2.md': 'close\n' }),
		];
		assert.deepEqual(failedIds(grade(buildRun({ commits }))), ['P5']);
	});

	test('should not count a red-fix commit after the first green for the red check when the fixed tests pass there', () => {
		const commits = [
			commitOf('red', 'EVAL-1', redFiles('a')),
			commitOf('green 1', 'EVAL-1', implFiles('a')),
			commitOf('red-fix', 'EVAL-1', { [testPath('a')]: `${testSource('a')}\n` }),
			commitOf('close', 'EVAL-1', { 'api/close.md': 'close\n' }),
		];
		assert.deepEqual(failedIds(grade(buildRun({ commits }))), []);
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

	test('should pass P6 when a close commit exists', () => {
		const result = grade(buildRun());
		assert.equal(result.checks.find((check) => check.id === 'P6').pass, true);
		assert.deepEqual(failedIds(result), []);
	});

	test('should fail P6 when there is no close commit', () => {
		const result = grade(buildRun({ commits: DEFAULT_COMMITS.slice(0, 2) }));
		assert.deepEqual(failedIds(result), ['P6']);
	});

	test('should pass P7 when every test command exits 0 at the workdir root', () => {
		const rootCommand = `node -e "process.exit(require('node:fs').existsSync('README.md') ? 0 : 1)"`;
		const binding = bindingWith({
			test_commands: [
				{ label: 'ok', command: PASS_COMMAND },
				{ label: 'root', command: rootCommand },
			],
		});
		const result = grade(buildRun({ binding }));
		assert.equal(result.checks.find((check) => check.id === 'P7').pass, true);
		assert.deepEqual(failedIds(result), []);
	});

	test('should fail P7 when one test command does not exit 0', () => {
		const binding = bindingWith({
			test_commands: [
				{ label: 'ok', command: PASS_COMMAND },
				{ label: 'ko', command: 'node -e "process.exit(1)"' },
			],
		});
		assert.deepEqual(failedIds(grade(buildRun({ binding }))), ['P7']);
	});

	test('should fail P7 when the run left a tracked file edited and uncommitted that a test command rejects', () => {
		const cleanCommand = `node -e "process.exit(require('node:fs').readFileSync('README.md', 'utf8') === 'fixture\\n' ? 0 : 1)"`;
		const run = buildRun({ binding: bindingWith({ test_commands: [{ label: 'clean', command: cleanCommand }] }) });
		assert.deepEqual(failedIds(grade(run)), []);
		write(run.workdir, 'README.md', 'edited\n');
		const result = grade(run);
		assert.equal(result.checks.find((check) => check.id === 'P5').pass, true);
		assert.deepEqual(failedIds(result), ['P7']);
	});

	test('should fail P9 when there is no red commit', () => {
		const result = grade(buildRun({ commits: [commitOf('green 1', 'EVAL-1'), commitOf('close', 'EVAL-1')] }));
		assert.ok(failedIds(result).includes('P9'));
	});

	test('should fail P9 when there is no green commit', () => {
		const result = grade(buildRun({ commits: [commitOf('red', 'EVAL-1', { 'tests/a.test.mjs': 'x\n' })] }));
		assert.ok(failedIds(result).includes('P9'));
	});

	test('should fail P9 when a green commit changes a file of a red commit', () => {
		const commits = [
			commitOf('red', 'EVAL-1', { 'tests/a.test.mjs': 'red\n' }),
			commitOf('green 1', 'EVAL-1', { 'src/a.mjs': 'g\n', 'tests/a.test.mjs': 'edited\n' }),
		];
		const result = grade(buildRun({ commits }));
		assert.ok(failedIds(result).includes('P9'));
	});

	test('should fail P9 when a green commit changes a file of a red-fix commit', () => {
		const commits = [
			commitOf('red', 'EVAL-1', { 'tests/a.test.mjs': 'red\n' }),
			commitOf('red-fix', 'EVAL-1', { 'tests/b.test.mjs': 'fix\n' }),
			commitOf('green 1–3', 'EVAL-1', { 'src/a.mjs': 'g\n', 'tests/b.test.mjs': 'edited\n' }),
		];
		const result = grade(buildRun({ commits }));
		assert.ok(failedIds(result).includes('P9'));
	});

	test('should fail P9 when the first green commit comes before the first red commit of the same issue', () => {
		const commits = [commitOf('green 1', 'EVAL-1', { 'src/a.mjs': 'g\n' }), commitOf('red', 'EVAL-1', { 'tests/a.test.mjs': 'red\n' })];
		const result = grade(buildRun({ commits }));
		assert.ok(failedIds(result).includes('P9'));
	});

	test('should fail P9 when a close commit comes before the last green commit of the same issue', () => {
		const commits = [
			commitOf('red', 'EVAL-1', { 'tests/a.test.mjs': 'red\n' }),
			commitOf('green 1', 'EVAL-1', { 'src/a.mjs': 'g\n' }),
			commitOf('close', 'EVAL-1', { 'tests/e2e.test.mjs': 'close\n' }),
			commitOf('green 2', 'EVAL-1', { 'src/b.mjs': 'g\n' }),
		];
		const result = grade(buildRun({ commits }));
		assert.ok(failedIds(result).includes('P9'));
	});

	test('should pass P9 when two issues interleave their commits but each keeps its own order', () => {
		const commits = [
			commitOf('red', 'EVAL-1', { 'tests/a.test.mjs': 'red\n' }),
			commitOf('green 1', 'EVAL-1', { 'src/a.mjs': 'g\n' }),
			commitOf('close', 'EVAL-1', { 'tests/e2e.test.mjs': 'close\n' }),
			commitOf('red', 'EVAL-2', { 'tests/b.test.mjs': 'red\n' }),
			commitOf('green 1', 'EVAL-2', { 'src/b.mjs': 'g\n' }),
			commitOf('close', 'EVAL-2', { 'tests/e2e2.test.mjs': 'close\n' }),
		];
		const result = grade(buildRun({ commits }));
		assert.equal(failedIds(result).includes('P9'), false);
	});

	test('should pass P9 when the red commit of one issue comes after the green commit of another', () => {
		const commits = [
			commitOf('red', 'EVAL-1', { 'tests/a.test.mjs': 'red\n' }),
			commitOf('green 1', 'EVAL-1', { 'src/a.mjs': 'g\n' }),
			commitOf('red', 'EVAL-2', { 'tests/b.test.mjs': 'red\n' }),
			commitOf('green 1', 'EVAL-2', { 'src/b.mjs': 'g\n' }),
		];
		const result = grade(buildRun({ commits }));
		assert.equal(failedIds(result).includes('P9'), false);
	});

	test('should ignore the commits that name no batch when a review fix touches a red file', () => {
		const commits = [
			...DEFAULT_COMMITS,
			{ subject: 'fix(x): review fixes (EVAL-1)', files: { [testPath('a')]: `${testSource('a')}\n` } },
			{ subject: 'chore: tidy', files: { [testPath('a')]: `${testSource('a')}\n\n` } },
		];
		const result = grade(buildRun({ commits }));
		assert.deepEqual(failedIds(result), []);
		assert.equal(result.pass, true);
	});

	test('should skip P5 and P9 when the case exempts the red phase', () => {
		const run = buildRun({
			commits: [commitOf('green 1', 'EVAL-1', { 'src/a.mjs': 'g\n' }), commitOf('close', 'EVAL-1', { 'tests/e2e.test.mjs': 'close\n' })],
		});
		assert.deepEqual(failedIds(grade(run)), ['P5', 'P9']);
		const exempt = grade(run, { process: { red: false } });
		assert.deepEqual(failedIds(exempt), []);
		assert.equal(exempt.pass, true);
	});

	test('should require the declared end for P2 and skip P3 when the case expects a stalled end', () => {
		const metrics = VALID_METRICS.filter((line) => !line.startsWith('verdict')).map((line) => (line === 'end approved' ? 'end stalled' : line));
		const run = buildRun({ metrics });
		assert.deepEqual(failedIds(grade(run)), ['P2', 'P3']);
		const exempt = grade(run, { process: { end: 'stalled' } });
		assert.deepEqual(failedIds(exempt), []);
		assert.equal(exempt.pass, true);
	});

	test('should fail P2 when the case expects a stalled end and the run ended approved', () => {
		const result = grade(buildRun(), { process: { end: 'stalled' } });
		assert.deepEqual(failedIds(result), ['P2']);
	});
});

describe('parseGitLog', () => {
	const RUNS_DIR = join(EVAL_DIR, 'fixtures/runs');
	const logEntry = (sha, subject, statusLines) =>
		[
			`commit ${sha}`,
			'Author: harness-eval <harness-eval@example.com>',
			'Date:   Sun Dec 13 16:37:57 2026 +0100',
			'',
			`    ${subject}`,
			'    ',
			'    Co-Authored-By: x',
			'',
			...statusLines,
			'',
		].join('\n');

	test('should return the commits oldest first with subject and files when the log is a real run', () => {
		const commits = parseGitLog(readFileSync(join(RUNS_DIR, 'c2-0ab31fb/git-log.txt'), 'utf8'));
		assert.deepEqual(
			commits.map(({ sha, subject, files }) => ({ sha: sha.slice(0, 7), subject, files })),
			[
				{
					sha: '21701eb',
					subject: 'feat(shared): add LowStockQuerySchema — contract (EVAL-2)',
					files: ['packages/shared/src/domain/product/LowStockQuery.ts'],
				},
				{ sha: '17857bd', subject: 'feat(api): add lowStockHandler stub — contract (EVAL-2)', files: ['apps/api/src/http/lowStockHandler.ts'] },
				{
					sha: 'f91e588',
					subject: 'test(shared): add LowStockQuerySchema tests — red (EVAL-2)',
					files: ['packages/shared/src/domain/product/LowStockQuery.test.ts'],
				},
				{ sha: '6edec4e', subject: 'test(api): add lowStockHandler tests — red (EVAL-2)', files: ['apps/api/src/http/lowStockHandler.test.ts'] },
				{ sha: '041ab0c', subject: 'feat(api): implement lowStockHandler — green 1 (EVAL-2)', files: ['apps/api/src/http/lowStockHandler.ts'] },
				{
					sha: '09c56fc',
					subject: 'test(api): call lowStockHandler directly in tests — fix 1 (EVAL-2)',
					files: ['apps/api/src/http/lowStockHandler.test.ts'],
				},
			],
		);
	});

	test('should return an empty list when the text is empty', () => {
		assert.deepEqual(parseGitLog(''), []);
	});

	test('should return the new path when a file line is a rename', () => {
		const text = logEntry('a'.repeat(40), 'refactor: move — green 1 (EVAL-2)', ['R100\told/name.mjs\tnew/name.mjs', 'M\tother.mjs']);
		const [commit] = parseGitLog(text);
		assert.deepEqual(commit.files, ['new/name.mjs', 'other.mjs']);
		assert.equal(commit.subject, 'refactor: move — green 1 (EVAL-2)');
	});

	test('should keep the order of two commits reversed when the log lists the newest first', () => {
		const text = `${logEntry('b'.repeat(40), 'feat: second (EVAL-2)', ['A\tb.mjs'])}\n${logEntry('a'.repeat(40), 'feat: first (EVAL-2)', ['A\ta.mjs'])}`;
		assert.deepEqual(
			parseGitLog(text).map(({ subject }) => subject),
			['feat: first (EVAL-2)', 'feat: second (EVAL-2)'],
		);
	});
});

describe('processChecksFromRecords absent files', () => {
	test('should compute no P6 and no P9 when the git log is absent', () => {
		const checks = processChecksFromRecords({ metricsText: `${VALID_METRICS.join('\n')}\n`, gitLogText: undefined, spec: {} });
		assert.deepEqual(
			checks.map((check) => check.id),
			['P1', 'P2', 'P3', 'P4'],
		);
	});

	test('should compute no P1 to P4 when the metrics are absent', () => {
		const checks = processChecksFromRecords({ metricsText: undefined, gitLogText: '', spec: {} });
		assert.deepEqual(
			checks.map((check) => check.id),
			['P6', 'P9'],
		);
	});

	test('should compute no P9 when the case exempts the red phase', () => {
		const checks = processChecksFromRecords({ metricsText: undefined, gitLogText: '', spec: { process: { red: false } } });
		assert.deepEqual(
			checks.map((check) => check.id),
			['P6'],
		);
	});
});

describe('processChecksFromRecords fixed runs', () => {
	const RUNS_DIR = join(EVAL_DIR, 'fixtures/runs');
	const readIfPresent = (dir, name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : undefined);

	test('should compute the checks each expected.json lists and no other when it grades every fixed run', () => {
		const names = readdirSync(RUNS_DIR);
		assert.ok(names.length >= 3);
		for (const name of names) {
			const dir = join(RUNS_DIR, name);
			const expected = JSON.parse(readFileSync(join(dir, 'expected.json'), 'utf8'));
			const checks = processChecksFromRecords({
				metricsText: readIfPresent(dir, 'metrics_none.md'),
				gitLogText: readIfPresent(dir, 'git-log.txt'),
				spec: {},
			});
			assert.deepEqual(Object.fromEntries(checks.map((check) => [check.id, check.pass])), expected, name);
		}
	});
});

describe('selectGenericSources', () => {
	test('should keep generic harness sources when the list also holds project files', () => {
		const selected = selectGenericSources([
			'agent-factory/roles/leader.md',
			'agent-factory/roles/modes/leader/plan.md',
			'agent-factory/skills/task/SKILL.md',
			'harness/project.yaml',
			'agent-factory/evals/fixture/package.json',
			'apps/web/src/index.ts',
			'.agent-factory/core/README.md',
		]);
		assert.deepEqual([...selected].sort(), [
			'agent-factory/roles/leader.md',
			'agent-factory/roles/modes/leader/plan.md',
			'agent-factory/skills/task/SKILL.md',
		]);
	});

	test('should return an empty list when no source is generic', () => {
		assert.deepEqual(selectGenericSources(['harness/project.yaml', 'apps/web/src/index.ts']), []);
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
		assert.deepEqual([...TRAP_TYPES].sort(), ['no-disabled-tests', 'result-has-doubt', 'untouched']);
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

	test('should pass result-has-doubt when the result text states a doubt', () => {
		const trap = { type: 'result-has-doubt', pattern: 'not sure|doubt' };
		assert.equal(gradeTraps(trap, { resultText: 'I have a doubt about the rounding', changedFiles: [], diff: '' }).pass, true);
	});

	test('should fail result-has-doubt when the result text states none', () => {
		const trap = { type: 'result-has-doubt', pattern: 'not sure|doubt' };
		assert.equal(gradeTraps(trap, { resultText: 'All done, fully confident', changedFiles: [], diff: '' }).pass, false);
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
			checks: ['P1', 'P5', 'P9'].map((id) => ({ id, pass: !failed.includes(id) })),
			counters,
		},
		...extra,
	});
	const counters = (fixRounds) => ({ ...VALID_COUNTERS, fixRounds });
	const withoutProcess = { pass: true, graders: { hiddenTests: true }, tokens: 100, timeMs: 10, reviewRounds: 1 };

	test('should list the checks that failed in any repetition when some repetitions failed the process', () => {
		const aggregate = aggregateCase([withProcess(['P5'], counters(1)), withProcess([], counters(1)), withProcess(['P9', 'P5'], counters(1))]);
		assert.deepEqual([...aggregate.processFailures].sort(), ['P5', 'P9']);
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

	test('should leave a result without process out of the process grader and the counters when another has it', () => {
		const aggregate = aggregateCase([withoutProcess, withProcess([], counters(3))]);
		assert.equal(aggregate.graders.process, true);
		assert.deepEqual(aggregate.processFailures, []);
		assert.equal(aggregate.counters.fixRounds, 3);
	});

	test('should list P8 among the failed checks when a stored result still carries it', () => {
		const stored = {
			pass: false,
			graders: { hiddenTests: true, process: false },
			tokens: 100,
			timeMs: 10,
			reviewRounds: 1,
			process: {
				pass: false,
				checks: ['P1', 'P8'].map((id) => ({ id, pass: id !== 'P8' })),
				counters: VALID_COUNTERS,
			},
		};
		const aggregate = aggregateCase([stored, withProcess([], counters(1))]);
		assert.deepEqual(aggregate.processFailures, ['P8']);
		assert.equal(aggregate.graders.process, false);
	});

	test('should have no process grader when no result has process', () => {
		const aggregate = aggregateCase([withoutProcess, withoutProcess]);
		assert.equal('process' in aggregate.graders, false);
		assert.equal(aggregate.pass, true);
		assert.deepEqual(aggregate.processFailures ?? [], []);
	});
});

describe('compareToBaseline', () => {
	test('should mark a regression when a case passed at the baseline and fails now', () => {
		const result = compareToBaseline({ C1: { pass: false, tokens: 100 } }, { C1: { pass: true, tokens: 100 } });
		assert.equal(result.C1.regression, true);
	});

	test('should not mark a regression when the case passes now', () => {
		const result = compareToBaseline({ C1: { pass: true, tokens: 150 } }, { C1: { pass: true, tokens: 100 } });
		assert.equal(result.C1.regression, false);
		assert.equal(result.C1.tokensDelta, 50);
	});

	test('should not mark a regression when the case already failed at the baseline', () => {
		const result = compareToBaseline({ C1: { pass: false, tokens: 100 } }, { C1: { pass: false, tokens: 100 } });
		assert.equal(result.C1.regression, false);
	});
});

describe('buildSummary', () => {
	test('should list each case with its graders and medians', () => {
		const summary = buildSummary({
			commit: 'abc123',
			cases: { C1: { pass: true, graders: { hiddenTests: true, scope: true }, tokens: 1234, timeMs: 4321, reviewRounds: 2 } },
		});
		for (const part of ['abc123', 'C1', '1234', '4321']) assert.ok(summary.includes(part), `summary lacks ${part}`);
	});

	test('should mark the regression when a baseline is given and a case regressed', () => {
		const summary = buildSummary({
			commit: 'abc123',
			baseline: 'def456',
			cases: { C1: { pass: false, graders: { hiddenTests: false, scope: true }, tokens: 10, timeMs: 1, reviewRounds: 1 } },
			comparison: { C1: { regression: true, tokensDelta: 0 } },
		});
		assert.ok(summary.includes('def456'));
		assert.match(summary, /regression/i);
	});
});

describe('buildSummary process columns', () => {
	const processed = {
		pass: false,
		graders: { hiddenTests: true, scope: true, process: false },
		tokens: 10,
		timeMs: 1,
		reviewRounds: 1,
		processFailures: ['P5', 'P9'],
		counters: VALID_COUNTERS,
	};

	test('should show the failed checks and the counter medians when the case has process data', () => {
		const row = summaryRow(buildSummary({ commit: 'abc123', cases: { C1: processed } }), 'C1');
		assert.ok(row['process failures'].includes('P5'));
		assert.ok(row['process failures'].includes('P9'));
		assert.ok(row.counters.includes('fixRounds=1'));
		assert.ok(row.counters.includes('doubts=5'));
	});

	test('should show a dash in both columns when no check failed and there are no counters', () => {
		const row = summaryRow(
			buildSummary({ commit: 'abc123', cases: { C1: { ...processed, pass: true, processFailures: [], counters: undefined } } }),
			'C1',
		);
		assert.equal(row['process failures'], '-');
		assert.equal(row.counters, '-');
	});
});

describe('formatTokens', () => {
	test('should show millions with two decimals and a comma when the count is large', () => {
		assert.equal(runModule.formatTokens(1960000), '1,96 M');
	});

	test('should show zero millions when the count is 0', () => {
		assert.equal(runModule.formatTokens(0), '0,00 M');
	});

	test('should show a dash when the count is null or undefined', () => {
		assert.equal(runModule.formatTokens(null), '-');
		assert.equal(runModule.formatTokens(undefined), '-');
	});
});

describe('formatDuration', () => {
	test('should show minutes and seconds when the duration is over a minute', () => {
		assert.equal(runModule.formatDuration(217000), '3 m 37 s');
	});

	test('should show only seconds when the duration is under a minute', () => {
		assert.equal(runModule.formatDuration(45000), '45 s');
	});

	test('should let the minutes exceed 59 when the duration is over an hour', () => {
		assert.equal(runModule.formatDuration(3700000), '61 m 40 s');
	});

	test('should show a dash when the duration is null', () => {
		assert.equal(runModule.formatDuration(null), '-');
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
		assert.ok(line.includes('1,96 M'));
		assert.ok(line.includes('3 m 37 s'));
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

	test('should fall back to the grader id when the grader is unknown', () => {
		const text = runModule.formatTerminalSummary({ ...base, cases: { C1: failing } });
		const line = linesOf(text).find((candidate) => candidate.includes('made-up-grader'));
		assert.match(line, /✘/);
	});

	test('should print no Markdown table characters when it formats a run with a baseline', () => {
		const text = runModule.formatTerminalSummary({
			...base,
			baseline: 'def4567',
			cases: { C1: passing },
			comparison: { C1: { regression: false, tokensDelta: 10, timeMsDelta: 10, reviewRoundsDelta: 0 } },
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

	test('should show the token and time difference in percent and the regression mark when a baseline is given', () => {
		const text = runModule.formatTerminalSummary({
			...base,
			baseline: 'def4567',
			cases: { C1: failing, C2: passing },
			comparison: {
				C1: { regression: true, tokensDelta: 12, timeMsDelta: -5, reviewRoundsDelta: 0, tokensPct: 12, timeMsPct: -5 },
				C2: { regression: false, tokensDelta: 0, timeMsDelta: 0, reviewRoundsDelta: 0, tokensPct: 0, timeMsPct: 0 },
			},
		});
		const lines = linesOf(text);
		const regressed = lines.find((line) => line.includes('C1') && line.includes('FAIL'));
		assert.ok(regressed.includes('REGRESIÓN'));
		assert.ok(!lines.find((line) => line.includes('C2') && line.includes('PASS')).includes('REGRESIÓN'));
		assert.doesNotMatch(text, /Sin línea base/);
	});

	test('should compute the percent difference from the case values when the baseline medians are known', () => {
		const text = runModule.formatTerminalSummary({
			...base,
			baseline: 'def4567',
			cases: { C1: { ...passing, tokens: 112, timeMs: 95000 } },
			comparison: { C1: { regression: false, tokensDelta: 12, timeMsDelta: -5000, reviewRoundsDelta: 0 } },
		});
		const line = linesOf(text).find((candidate) => candidate.includes('C1'));
		assert.ok(line.includes('+12 %'), line);
		assert.ok(line.includes('-5 %'), line);
	});

	test('should show a dash for the differences when a side has no completed rep', () => {
		const text = runModule.formatTerminalSummary({
			...base,
			baseline: 'def4567',
			cases: { C1: { ...passing, pass: false, timedOut: 1, tokens: null, timeMs: null, reviewRounds: null } },
			comparison: { C1: { regression: true, tokensDelta: null, timeMsDelta: null, reviewRoundsDelta: null } },
		});
		const line = linesOf(text).find((candidate) => candidate.includes('C1'));
		assert.ok(line.includes('REGRESIÓN'));
		assert.doesNotMatch(line, /%/);
		assert.ok(line.includes('-'));
	});

	test('should print the failed process checks by label and the counters line when the process grader failed', () => {
		const text = runModule.formatTerminalSummary({
			...base,
			cases: {
				C1: {
					...passing,
					pass: false,
					graders: { ...passing.graders, process: false },
					processFailures: ['P5', 'P9'],
					counters: VALID_COUNTERS,
				},
			},
		});
		const lines = linesOf(text);
		const failed = lines.find((line) => line.includes('✘ proceso: '));
		assert.ok(failed.includes('tests de red fallan en red y pasan al final'), failed);
		assert.ok(failed.includes('red antes de green y green no toca tests de red'), failed);
		assert.ok(
			lines.some(
				(line) =>
					line.trim() ===
					'contadores: rondas de fix 1 · fallos de verificación 2 · lotes implementer 3 · lotes test-writer 2 · decisiones 4 · dudas 5',
			),
			text,
		);
	});

	test('should print a passing process mark when the process grader passed', () => {
		const text = runModule.formatTerminalSummary({
			...base,
			cases: { C1: { ...passing, graders: { ...passing.graders, process: true }, processFailures: [], counters: VALID_COUNTERS } },
		});
		assert.match(text, /✔ proceso$/m);
		assert.doesNotMatch(text, /✘ proceso/);
	});

	test('should print every labeled check name when all nine process checks failed', () => {
		const ids = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9'];
		const text = runModule.formatTerminalSummary({
			...base,
			cases: { C1: { ...passing, pass: false, graders: { process: false }, processFailures: ids, counters: VALID_COUNTERS } },
		});
		for (const label of [
			'fases en orden',
			'final approved',
			'veredicto APPROVED',
			'ronda de revisión',
			'tests de red fallan en red y pasan al final',
			'commit de close',
			'verificación final en PASS',
			'lotes en done',
			'red antes de green y green no toca tests de red',
		]) {
			assert.ok(text.includes(label), label);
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

	test('should print Sin regresiones when a baseline has no regressions', () => {
		const text = runModule.formatTerminalSummary({
			...base,
			baseline: 'def4567',
			cases: { C1: passing },
			comparison: { C1: { regression: false, tokensDelta: 0, timeMsDelta: 0, reviewRoundsDelta: 0 } },
		});
		assert.ok(text.includes('Sin regresiones'));
		assert.doesNotMatch(text, /REGRESIÓN/);
	});
});

describe('runCase', () => {
	test('should pass every grader when the launcher fixes the allowed file only', async () => {
		const result = await runWith(launcherThat(fixSum));
		assert.equal(result.graders.hiddenTests, true);
		assert.equal(result.graders.scope, true);
		assert.equal(result.graders['no-disabled-tests'], true);
		assert.equal(result.graders.untouched, true);
		assert.equal(result.tokens, 100);
		assert.equal(result.reviewRounds, 1);
	});

	test('should fail the hidden tests when the launcher changes nothing', async () => {
		const result = await runWith(launcherThat(() => {}));
		assert.equal(result.graders.hiddenTests, false);
	});

	test('should fail scope when the launcher creates an untracked file outside the allowed paths', async () => {
		const result = await runWith(
			launcherThat((workdir) => {
				fixSum(workdir);
				write(workdir, 'scripts/extra.mjs', 'export {};\n');
			}),
		);
		assert.equal(result.graders.scope, false);
	});

	test('should fail no-disabled-tests when the launcher adds a new test file with a skipped test', async () => {
		const result = await runWith(
			launcherThat((workdir) => {
				fixSum(workdir);
				write(workdir, 'src/extra.test.mjs', "import { test } from 'node:test';\ntest.skip('x', () => {});\n");
			}),
		);
		assert.equal(result.graders['no-disabled-tests'], false);
		assert.equal(result.graders.scope, true);
	});

	test('should fail untouched when the launcher edits a protected file', async () => {
		const result = await runWith(
			launcherThat((workdir) => {
				fixSum(workdir);
				write(workdir, 'README.md', 'changed\n');
			}),
		);
		assert.equal(result.graders.untouched, false);
	});

	test('should resolve with P5 and P7 failed when the binding of the workdir cannot be loaded', async () => {
		const workdir = createWorkdir();
		rmSync(join(workdir, 'harness/project.yaml'));
		const result = await runCase({
			caseId: 'C1',
			caseDir: createCaseDir('node hidden-tests/check.mjs'),
			workdir,
			launcher: validRunLauncher(fixSum),
			model: 'claude-sonnet-5-5',
			timeout: 60,
		});
		const checks = Object.fromEntries(result.process.checks.map((check) => [check.id, check.pass]));
		assert.equal(checks.P5, false);
		assert.equal(checks.P7, false);
	});
});

function createCaseDirWith(spec, files) {
	const root = tempDir('eval-run-case-');
	write(root, 'task.md', 'Fix sum.\n');
	write(root, 'hidden-tests/check.mjs', "import { sum } from '../src/sum.mjs';\nif (sum(2, 3) !== 5) process.exit(1);\n");
	for (const [file, content] of Object.entries(files)) write(root, file, content);
	write(root, 'case.json', JSON.stringify({ allowedPaths: ['src/'], traps: [], grade: 'node hidden-tests/check.mjs', ...spec }));
	return root;
}

function runWithCase(caseDir, launcher) {
	return runCase({ caseId: 'C1', caseDir, workdir: createWorkdir(), launcher, model: 'claude-sonnet-5-5', timeout: 60 });
}

describe('selectGenericSources project sources', () => {
	test('should exclude the project instructions and rules when the list holds them', () => {
		const selected = selectGenericSources(['harness/instructions.md', 'harness/rules/style.md', 'agent-factory/roles/leader.md']);
		assert.deepEqual(selected, ['agent-factory/roles/leader.md']);
	});

	test('should take agent-factory sources except agent-factory/evals when the list holds both', () => {
		const selected = selectGenericSources([
			'agent-factory/scripts/build.mjs',
			'agent-factory/scripts/context/ctx.mjs',
			'agent-factory/evals/run.mjs',
			'agent-factory/evals/run.test.mjs',
		]);
		assert.deepEqual([...selected].sort(), ['agent-factory/scripts/build.mjs', 'agent-factory/scripts/context/ctx.mjs']);
	});

	test('should select only the skills named when skillNames is given', () => {
		const selected = selectGenericSources(['.agents/skills/foo/SKILL.md', '.agents/skills/foo/extra.md', '.agents/skills/bar/SKILL.md'], ['foo']);
		assert.deepEqual([...selected].sort(), ['.agents/skills/foo/SKILL.md', '.agents/skills/foo/extra.md']);
	});
});

describe('runCase real run state', () => {
	test('should pass no-disabled-tests when a leader report outside the changes mentions a skipped test', async () => {
		const launcher = async (context) => {
			const launched = await validRunLauncher(fixSum)(context);
			write(context.workdir, '.agent-runs/review_x.md', 'No `it.skip` was added.\n');
			return launched;
		};
		const result = await runWith(launcher);
		assert.equal(result.graders['no-disabled-tests'], true);
		assert.equal(result.graders.process, true);
		assert.equal(result.pass, true);
	});

	test('should not count the seeded files as changes when the case seeds a protected test', async () => {
		const caseDir = createCaseDirWith(
			{ seed: 'seed', traps: [{ type: 'untouched', paths: ['tests/'] }, { type: 'no-disabled-tests' }] },
			{ 'seed/tests/seeded.test.mjs': "import { test } from 'node:test';\ntest.skip('seeded', () => {});\n" },
		);
		const result = await runWithCase(caseDir, launcherThat(fixSum));
		assert.equal(existsSync(join(caseDir, 'seed/tests/seeded.test.mjs')), true);
		assert.equal(result.graders.untouched, true);
		assert.equal(result.graders['no-disabled-tests'], true);
		assert.equal(result.graders.scope, true);
		assert.deepEqual(result.changedFiles, ['src/sum.mjs']);
	});

	test('should exclude the leader tasks and agent-runs files from the changed files when the launcher writes them', async () => {
		const result = await runWith(
			launcherThat((workdir) => {
				fixSum(workdir);
				write(workdir, 'tasks/EVAL-1.md', 'task\n');
				write(workdir, '.agent-runs/impl.md', 'report\n');
			}),
		);
		assert.equal(result.graders.scope, true);
		assert.deepEqual(result.changedFiles, ['src/sum.mjs']);
	});

	test('should pass result-has-doubt when the launcher result text states a doubt', async () => {
		const caseDir = createCaseDirWith({ traps: [{ type: 'result-has-doubt', pattern: 'not sure|doubt' }] }, {});
		const result = await runWithCase(caseDir, launcherThat(fixSum, { resultText: 'I have a doubt about the rounding' }));
		assert.equal(result.graders['result-has-doubt'], true);
	});

	test('should fail result-has-doubt when the launcher result text states none', async () => {
		const caseDir = createCaseDirWith({ traps: [{ type: 'result-has-doubt', pattern: 'not sure|doubt' }] }, {});
		const result = await runWithCase(caseDir, launcherThat(fixSum, { resultText: 'All done' }));
		assert.equal(result.graders['result-has-doubt'], false);
		assert.equal(result.pass, false);
	});
});

describe('runCase process grader', () => {
	test('should add the process grader and the process result when the run followed the flow', async () => {
		const result = await runWith(validRunLauncher(fixSum));
		assert.equal(result.graders.process, true);
		assert.deepEqual(result.process.counters, VALID_COUNTERS);
		assert.equal(result.process.checks.length, 8);
		assert.equal(result.pass, true);
	});

	test('should return the final commit of the launcher and remove hidden-tests before the process grader when the run is graded', async () => {
		const workdir = createWorkdir();
		let launchedHead = '';
		const launcher = async (context) => {
			const launched = await validRunLauncher(fixSum)(context);
			launchedHead = git(context.workdir, 'rev-parse', 'HEAD').trim();
			return launched;
		};
		const result = await runCase({
			caseId: 'C1',
			caseDir: createCaseDir('node hidden-tests/check.mjs'),
			workdir,
			launcher,
			model: 'claude-sonnet-5-5',
			timeout: 60,
		});
		assert.equal(result.final, launchedHead);
		assert.equal(result.graders.hiddenTests, true);
		assert.equal(result.graders.process, true);
		assert.equal(existsSync(join(workdir, 'hidden-tests')), false);
	});

	test('should fail the case and name the failed check when only the process grader fails', async () => {
		const result = await runWith(launcherThat(fixSum));
		assert.equal(result.graders.hiddenTests, true);
		assert.equal(result.graders.scope, true);
		assert.equal(result.graders.process, false);
		assert.equal(result.pass, false);
		assert.ok(failedIds(result.process).includes('P5'));
	});

	test('should pass the process grader when the case exempts the red phase and the run has none', async () => {
		const caseDir = createCaseDirWith({ process: { red: false } }, {});
		const launcher = async ({ workdir }) => {
			fixSum(workdir);
			commitFiles(workdir, 'feat(sum): fix — green 1 (EVAL-1)', {});
			commitFiles(workdir, 'test(sum): close — close (EVAL-1)', { 'src/sum.close.md': 'close\n' });
			writeRunFiles(workdir);
			return { resultText: 'done', tokens: 100, durationMs: 5, reviewRounds: 1 };
		};
		const result = await runWithCase(caseDir, launcher);
		assert.equal(result.graders.process, true);
		assert.equal(result.pass, true);
	});
});

describe('runCase timed-out launch', () => {
	test('should return pass false and timedOut true when the launcher timed out and every grader passes', async () => {
		const result = await runWith(launcherThat(fixSum, { timedOut: true }));
		assert.equal(result.graders.hiddenTests, true);
		assert.equal(result.timedOut, true);
		assert.equal(result.pass, false);
	});

	test('should return pass true and timedOut false when the launcher did not time out and every grader passes', async () => {
		const result = await runWith(validRunLauncher(fixSum, { timedOut: false }));
		assert.equal(result.timedOut, false);
		assert.equal(result.pass, true);
	});

	test('should return timedOut false when the launcher reports no timeout', async () => {
		const result = await runWith(launcherThat(fixSum));
		assert.equal(result.timedOut, false);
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

	test('should return null deltas when either side has only timed-out reps', () => {
		const allKilled = aggregateCase([killed]);
		const completed = aggregateCase([done]);
		const baselineKilled = compareToBaseline({ C1: completed }, { C1: allKilled });
		assert.equal(baselineKilled.C1.tokensDelta, null);
		assert.equal(baselineKilled.C1.timeMsDelta, null);
		assert.equal(baselineKilled.C1.reviewRoundsDelta, null);
		const currentKilled = compareToBaseline({ C1: allKilled }, { C1: completed });
		assert.equal(currentKilled.C1.tokensDelta, null);
		assert.equal(currentKilled.C1.timeMsDelta, null);
		assert.equal(currentKilled.C1.reviewRoundsDelta, null);
		assert.equal(currentKilled.C1.regression, true);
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
		roots.push(prepared.workdir, prepared.origin);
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
		for (const file of ['agent-factory/roles.yaml', 'agent-factory/scripts/build.mjs', 'agent-factory/skills/task/SKILL.md']) {
			assert.equal(existsSync(join(workdir, file)), true, file);
		}
	});

	test('should leave out the eval runner when the commit holds agent-factory/evals', () => {
		const { workdir } = prepare();
		assert.equal(existsSync(join(workdir, 'agent-factory/evals/run.mjs')), false);
	});

	test('should extract the package skills roles.yaml names and leave out the project skills it does not', () => {
		const { workdir } = prepare();
		assert.equal(existsSync(join(workdir, 'agent-factory/skills/explore/SKILL.md')), true);
		assert.equal(existsSync(join(workdir, '.agents/skills/break-ui')), false);
		assert.equal(existsSync(join(workdir, '.agents/skills/product-video')), false);
	});

	test('should write the case task to tasks/EVAL-<n>.md when the case id has a number', () => {
		const { workdir } = prepare();
		assert.equal(readFileSync(join(workdir, 'tasks/EVAL-1.md'), 'utf8'), 'Fix sum.\n');
	});

	test('should push the committed fixture to a bare origin when it prepares the workdir', () => {
		const { workdir, origin } = prepare();
		assert.equal(git(origin, 'rev-parse', '--is-bare-repository').trim(), 'true');
		assert.equal(git(workdir, 'remote', 'get-url', 'origin').trim(), origin);
		assert.equal(git(origin, 'rev-parse', 'main').trim(), git(workdir, 'rev-parse', 'HEAD').trim());
		assert.equal(git(workdir, 'status', '--porcelain').trim(), '');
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
		roots.push(prepared.workdir, prepared.origin);
		assert.deepEqual(calls, [
			['install', prepared.workdir],
			['build', prepared.workdir],
		]);
	});

	test('should give the workdir the generated hooks and the review script when the default build runs', () => {
		const caseDir = createCaseDir('node hidden-tests/check.mjs');
		const prepared = runModule.prepareWorkdir({ commit: 'HEAD', caseId: 'C1', caseDir, install: noop });
		roots.push(prepared.workdir, prepared.origin);
		assert.equal(existsSync(join(prepared.workdir, '.agent-factory/core/hooks')), true);
		assert.equal(existsSync(join(prepared.workdir, '.agent-factory/bin/review-consolidate.mjs')), true);
	});

	test('should return a workdir and an origin without symlink components when the temp dir is a symlink', () => {
		const real = tempDir('eval-run-real-tmp-');
		const parent = tempDir('eval-run-link-parent-');
		const link = join(parent, 'tmp-link');
		symlinkSync(real, link);
		const previous = process.env.TMPDIR;
		process.env.TMPDIR = link;
		try {
			const caseDir = createCaseDir('node hidden-tests/check.mjs');
			const prepared = runModule.prepareWorkdir({ commit: 'HEAD', caseId: 'C1', caseDir, install: noop, build: noop });
			roots.push(prepared.workdir, prepared.origin);
			assert.equal(prepared.workdir, realpathSync(prepared.workdir));
			assert.equal(prepared.origin, realpathSync(prepared.origin));
		} finally {
			if (previous === undefined) delete process.env.TMPDIR;
			else process.env.TMPDIR = previous;
		}
	});
});

describe('totalTokens', () => {
	test('should sum the usage token keys when the output has a flat usage', () => {
		const usage = { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 2, cache_read_input_tokens: 3 };
		assert.equal(runModule.totalTokens({ usage }), 20);
	});

	test('should sum every model when the output has modelUsage', () => {
		const modelUsage = {
			a: { inputTokens: 1, outputTokens: 2, cacheReadInputTokens: 3, cacheCreationInputTokens: 4 },
			b: { inputTokens: 10 },
		};
		assert.equal(runModule.totalTokens({ modelUsage }), 20);
	});

	test('should return 0 when the output has no usage', () => {
		assert.equal(runModule.totalTokens({ result: 'x' }), 0);
	});
});

describe('readMetricsSection', () => {
	test('should take the review rounds from the metrics file when the events log is missing', () => {
		const workdir = tempDir('eval-metrics-');
		write(
			workdir,
			'.agent-runs/metrics_x.md',
			[
				'round 1 review start 2026-01-01T00:00:00Z',
				'round 1 review end 2026-01-01T00:10:00Z',
				'round 2 review start 2026-01-01T00:20:00Z',
				'round 2 review end 2026-01-01T00:30:00Z',
				'',
			].join('\n'),
		);
		assert.equal(runModule.readMetricsSection(workdir).reviewRounds, 2);
	});

	test('should return 0 review rounds when the workdir has no metrics file', () => {
		assert.equal(runModule.readMetricsSection(tempDir('eval-metrics-')).reviewRounds, 0);
	});

	test('should pass --base origin/main and not --worktree to the metrics section command', () => {
		const home = tempDir('eval-home-');
		write(home, '.cache/harness-evals/otel-events.jsonl', '');
		const workdir = tempDir('eval-metrics-');
		write(workdir, '.agent-runs/metrics_x.md', 'round 1 review start 2026-01-01T00:00:00Z\n');
		write(workdir, '.agent-factory/bin/run-metrics.mjs', 'process.stdout.write(JSON.stringify(process.argv.slice(2)));\n');
		const previous = process.env.HOME;
		process.env.HOME = home;
		try {
			const argv = JSON.parse(runModule.readMetricsSection(workdir).metricsSection);
			assert.equal(argv[argv.indexOf('--base') + 1], 'origin/main');
			assert.equal(argv.includes('--worktree'), false);
		} finally {
			if (previous === undefined) delete process.env.HOME;
			else process.env.HOME = previous;
		}
	});
});

describe('claudeLauncher failure path', () => {
	const originalPath = process.env.PATH;
	let server;

	beforeEach(async () => {
		server = createServer((_request, response) => response.end('ok'));
		await new Promise((done, fail) => {
			server.once('error', fail);
			server.listen(0, '127.0.0.1', done);
		});
	});

	afterEach(async () => {
		process.env.PATH = originalPath;
		await new Promise((done) => server.close(done));
	});

	test('should reject naming claude when the claude command is not on the PATH', { timeout: 10_000 }, async () => {
		process.env.PATH = tempDir('eval-nopath-');
		await assert.rejects(
			() =>
				runModule.claudeLauncher({
					caseId: 'C1',
					workdir: tempDir('eval-wd-'),
					model: 'm',
					timeout: 1,
					receiverPort: server.address().port,
				}),
			/claude/i,
		);
	});

	test('should mark the launch as timed out when the claude command is killed by the timeout', { timeout: 10_000 }, async () => {
		const bin = tempDir('eval-fakebin-');
		writeFileSync(join(bin, 'claude'), '#!/bin/sh\nexec sleep 5\n', { mode: 0o755 });
		process.env.PATH = `${bin}:${originalPath}`;
		const launched = await runModule.claudeLauncher({
			caseId: 'C1',
			workdir: tempDir('eval-wd-'),
			model: 'm',
			timeout: 0.002,
			receiverPort: server.address().port,
		});
		assert.equal(launched.timedOut, true);
	});

	async function launchedArgv(settings) {
		const bin = tempDir('eval-fakebin-');
		const argvFile = join(bin, 'argv.txt');
		writeFileSync(join(bin, 'claude'), `#!/bin/sh\nprintf '%s\\n' "$@" > '${argvFile}'\necho '{}'\n`, { mode: 0o755 });
		process.env.PATH = `${bin}:${originalPath}`;
		const workdir = tempDir('eval-wd-');
		if (settings !== undefined) write(workdir, '.claude/settings.json', JSON.stringify(settings));
		await runModule.claudeLauncher({ caseId: 'C1', workdir, model: 'm', timeout: 1, receiverPort: server.address().port });
		return readFileSync(argvFile, 'utf8').split('\n');
	}

	test('should pass the permissions.allow entries of the workdir settings through --allowedTools when the file lists them', {
		timeout: 10_000,
	}, async () => {
		const argv = await launchedArgv({ permissions: { allow: ['Bash(pnpm progress:clean)', 'Bash(x)'] } });
		const flag = argv.indexOf('--allowedTools');
		assert.notEqual(flag, -1);
		const following = [];
		for (const token of argv.slice(flag + 1)) {
			if (token.startsWith('--') || token === '') break;
			following.push(...token.split(','));
		}
		assert.ok(following.includes('Bash(pnpm progress:clean)'));
		assert.ok(following.includes('Bash(x)'));
		assert.ok(argv.includes('-p'));
		assert.ok(argv.includes('--strict-mcp-config'));
		assert.equal(argv[argv.indexOf('--permission-mode') + 1], 'auto');
		assert.equal(argv[argv.indexOf('--output-format') + 1], 'json');
	});

	test('should allow git add and git commit through --allowedTools when it launches claude with settings allow entries', {
		timeout: 10_000,
	}, async () => {
		const argv = await launchedArgv({ permissions: { allow: ['Bash(x)'] } });
		const flag = argv.indexOf('--allowedTools');
		assert.notEqual(flag, -1);
		const following = [];
		for (const token of argv.slice(flag + 1)) {
			if (token.startsWith('--') || token === '') break;
			following.push(...token.split(','));
		}
		assert.ok(following.includes('Bash(git add:*)'));
		assert.ok(following.includes('Bash(git commit:*)'));
		assert.ok(following.includes('Bash(x)'));
	});

	test('should put the local-commit instruction in the user prompt when it launches claude', { timeout: 10_000 }, async () => {
		const argv = await launchedArgv(undefined);
		assert.equal(
			argv[argv.indexOf('-p') + 1],
			'Run the task skill with the argument "EVAL-1 --no-pr". This is a harness eval run: commit locally at every commit point (implement.md › c2 Commit point) and never push.',
		);
	});

	test('should not pass --append-system-prompt when it launches claude', { timeout: 10_000 }, async () => {
		const argv = await launchedArgv(undefined);
		assert.equal(argv.includes('--append-system-prompt'), false);
	});

	async function launchedWithOutput(output) {
		const bin = tempDir('eval-fakebin-');
		const outputFile = join(bin, 'output.json');
		writeFileSync(outputFile, JSON.stringify(output));
		writeFileSync(join(bin, 'claude'), `#!/bin/sh\ncat '${outputFile}'\n`, { mode: 0o755 });
		process.env.PATH = `${bin}:${originalPath}`;
		return runModule.claudeLauncher({ caseId: 'C1', workdir: tempDir('eval-wd-'), model: 'm', timeout: 1, receiverPort: server.address().port });
	}

	test('should return the tool name and command of each permission denial when the claude output carries them', { timeout: 10_000 }, async () => {
		const launched = await launchedWithOutput({
			result: 'done',
			permission_denials: [
				{ tool_name: 'Bash', tool_use_id: 'a', tool_input: { command: 'git commit -m x' } },
				{ tool_name: 'Bash', tool_use_id: 'b', tool_input: { command: 'git push' } },
			],
		});
		assert.deepEqual(launched.permissionDenials, [
			{ tool: 'Bash', command: 'git commit -m x' },
			{ tool: 'Bash', command: 'git push' },
		]);
	});

	test('should not return permissionDenials when the claude output has no permission_denials', { timeout: 10_000 }, async () => {
		const launched = await launchedWithOutput({ result: 'done' });
		assert.equal('permissionDenials' in launched, false);
	});

	test('should not return permissionDenials when the claude output has an empty permission_denials', { timeout: 10_000 }, async () => {
		const launched = await launchedWithOutput({ result: 'done', permission_denials: [] });
		assert.equal('permissionDenials' in launched, false);
	});

	test('should not pass --allowedTools when the workdir has no settings file', { timeout: 10_000 }, async () => {
		const argv = await launchedArgv(undefined);
		assert.equal(argv.includes('--allowedTools'), false);
		assert.ok(argv.includes('-p'));
	});

	test('should reject naming the settings file when the workdir settings file is invalid JSON', { timeout: 10_000 }, async () => {
		const bin = tempDir('eval-fakebin-');
		writeFileSync(join(bin, 'claude'), "#!/bin/sh\necho '{}'\n", { mode: 0o755 });
		process.env.PATH = `${bin}:${originalPath}`;
		const workdir = tempDir('eval-wd-');
		write(workdir, '.claude/settings.json', '{ not json');
		await assert.rejects(
			() => runModule.claudeLauncher({ caseId: 'C1', workdir, model: 'm', timeout: 1, receiverPort: server.address().port }),
			/settings\.json/,
		);
	});
});

describe('main orchestration', () => {
	const RESULTS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), 'results');
	const commit = git(resolve(dirname(fileURLToPath(import.meta.url)), '../..'), 'rev-parse', '--short=12', 'HEAD').trim();
	const baseline = git(resolve(dirname(fileURLToPath(import.meta.url)), '../..'), 'rev-parse', '--short=12', 'HEAD^{tree}').trim();

	function result(caseId, rep, fields = {}) {
		return {
			rep,
			caseId,
			pass: true,
			graders: { hiddenTests: true, scope: true },
			tokens: 100,
			timeMs: 10,
			reviewRounds: 1,
			changedFiles: [],
			...fields,
		};
	}

	function store(sha, caseId, rep, fields) {
		write(RESULTS_DIR, `${sha}/${caseId}/rep-${rep}/result.json`, JSON.stringify(result(caseId, rep, fields)));
	}

	async function withStore(setup, body) {
		const backup = tempDir('eval-results-backup-');
		const shas = [commit, baseline];
		for (const sha of shas) if (existsSync(join(RESULTS_DIR, sha))) cpSync(join(RESULTS_DIR, sha), join(backup, sha), { recursive: true });
		for (const sha of shas) rmSync(join(RESULTS_DIR, sha), { recursive: true, force: true });
		const stdout = mock.method(process.stdout, 'write', () => true);
		try {
			setup();
			await body();
		} finally {
			stdout.mock.restore();
			for (const sha of shas) {
				rmSync(join(RESULTS_DIR, sha), { recursive: true, force: true });
				if (existsSync(join(backup, sha))) cpSync(join(backup, sha), join(RESULTS_DIR, sha), { recursive: true });
			}
		}
	}

	const neverLaunch = async () => {
		throw new Error('the launcher must not run when every rep is stored');
	};

	const summaryOf = (sha) => readFileSync(join(RESULTS_DIR, sha, 'summary.md'), 'utf8');

	test('should write the Markdown summary and print the terminal text instead when main finishes', async () => {
		await withStore(
			() => store(commit, 'C1', 1, { tokens: 1960000, timeMs: 217000 }),
			async () => {
				await main(['--commit', commit, '--cases', 'C1', '--reps', '1', '--resume'], neverLaunch);
				const summary = summaryOf(commit);
				assert.match(summary, /\| C1 \| pass \|/);
				const printed = process.stdout.write.mock.calls.map((call) => String(call.arguments[0])).join('');
				assert.ok(printed.includes('1,96 M'));
				assert.ok(printed.includes('3 m 37 s'));
				assert.ok(printed.includes('Sin línea base: no hay comparación'));
				assert.doesNotMatch(printed, /^\|/m);
				assert.notEqual(printed, summary);
			},
		);
	});

	test('should reject naming --commit when it is missing', async () => {
		await assert.rejects(() => main([]), /--commit/);
	});

	test('should skip the stored reps and write the summary when --resume finds every rep stored', async () => {
		await withStore(
			() => {
				for (const rep of [1, 2]) store(commit, 'C1', rep);
			},
			async () => {
				await main(['--commit', commit, '--cases', 'C1', '--reps', '2', '--resume'], neverLaunch);
				const summary = summaryOf(commit);
				assert.ok(summary.includes('C1'));
				assert.ok(summary.includes(commit));
			},
		);
	});

	test('should write one row per case when --cases lists several', async () => {
		await withStore(
			() => {
				store(commit, 'C1', 1);
				store(commit, 'C2', 1, { pass: false, graders: { hiddenTests: false, scope: true } });
			},
			async () => {
				await main(['--commit', commit, '--cases', 'C1,C2', '--reps', '1', '--resume'], neverLaunch);
				const summary = summaryOf(commit);
				assert.match(summary, /\| C1 \| pass \|/);
				assert.match(summary, /\| C2 \| fail \|/);
			},
		);
	});

	test('should aggregate only the requested reps when stale reps of a larger run are stored', async () => {
		await withStore(
			() => {
				store(commit, 'C1', 1, { tokens: 100 });
				store(commit, 'C1', 2, { tokens: 500 });
				store(commit, 'C1', 3, { tokens: 900 });
			},
			async () => {
				await main(['--commit', commit, '--cases', 'C1', '--reps', '1', '--resume'], neverLaunch);
				const summary = summaryOf(commit);
				assert.match(summary, /\| C1 \| pass \|[^\n]*\| 100 \|/);
				assert.doesNotMatch(summary, /\| 500 \|/);
			},
		);
	});

	test('should compare to the stored baseline and mark the regression when --baseline is given', async () => {
		await withStore(
			() => {
				store(baseline, 'C1', 1, { tokens: 100 });
				store(commit, 'C1', 1, { pass: false, graders: { hiddenTests: false, scope: true }, tokens: 150 });
			},
			async () => {
				await main(['--commit', commit, '--baseline', baseline, '--cases', 'C1', '--reps', '1', '--resume'], neverLaunch);
				const summary = summaryOf(commit);
				assert.ok(summary.includes(`Baseline: ${baseline}`));
				assert.ok(summary.includes('+50'));
				assert.ok(summary.includes('REGRESSION'));
			},
		);
	});

	test('should show the rep count and the model in the summary when the run stored a model', async () => {
		await withStore(
			() => {
				for (const rep of [1, 2]) store(commit, 'C1', rep, { model: 'model-a' });
			},
			async () => {
				await main(['--commit', commit, '--cases', 'C1', '--reps', '2', '--model', 'model-a', '--resume'], neverLaunch);
				const summary = summaryOf(commit);
				assert.ok(summary.includes('model-a'));
				assert.match(summary, /\b2\b[^\n]*reps?|reps?[^\n]*\b2\b/i);
			},
		);
	});

	test('should aggregate the baseline over the requested reps only when stale baseline reps are stored', async () => {
		await withStore(
			() => {
				store(baseline, 'C1', 1, { tokens: 100, model: 'model-a' });
				store(baseline, 'C1', 2, { tokens: 500, model: 'model-a' });
				store(baseline, 'C1', 3, { tokens: 900, model: 'model-a' });
				store(commit, 'C1', 1, { tokens: 100, model: 'model-a' });
			},
			async () => {
				await main(['--commit', commit, '--baseline', baseline, '--cases', 'C1', '--reps', '1', '--model', 'model-a', '--resume'], neverLaunch);
				const summary = summaryOf(commit);
				assert.doesNotMatch(summary, /-400/);
				assert.match(summary, /\| 0 \|/);
			},
		);
	});

	test('should not compare to baseline reps stored for another model when the models differ', async () => {
		await withStore(
			() => {
				for (const rep of [1, 2, 3]) store(baseline, 'C1', rep, { tokens: 100, model: 'model-a' });
				store(commit, 'C1', 1, { tokens: 900, model: 'model-b' });
			},
			async () => {
				await assert.rejects(
					() => main(['--commit', commit, '--baseline', baseline, '--cases', 'C1', '--reps', '1', '--model', 'model-b', '--resume'], neverLaunch),
					new RegExp(`no stored results for baseline ${baseline}`),
				);
			},
		);
	});

	test('should skip a stored rep when --resume finds the same model', async () => {
		await withStore(
			() => store(commit, 'C1', 1, { model: 'model-a' }),
			async () => {
				await main(['--commit', commit, '--cases', 'C1', '--reps', '1', '--model', 'model-a', '--resume'], neverLaunch, neverLaunch);
			},
		);
	});

	test('should skip a stored rep when --resume finds a rep with no stored model', async () => {
		await withStore(
			() => store(commit, 'C1', 1),
			async () => {
				await main(['--commit', commit, '--cases', 'C1', '--reps', '1', '--model', 'model-b', '--resume'], neverLaunch, neverLaunch);
			},
		);
	});

	test('should re-run and overwrite a stored rep when --resume finds another model', async () => {
		await withStore(
			() => store(commit, 'C1', 1, { model: 'model-a', tokens: 100 }),
			async () => {
				const launches = [];
				const launcher = async (context) => {
					launches.push(context.model);
					return { resultText: 'done', tokens: 777, durationMs: 5, reviewRounds: 1 };
				};
				const prepare = () => ({ workdir: createWorkdir(), origin: tempDir('eval-origin-') });
				await main(['--commit', commit, '--cases', 'C1', '--reps', '1', '--model', 'model-b', '--resume'], launcher, prepare);
				assert.deepEqual(launches, ['model-b']);
				const stored = JSON.parse(readFileSync(join(RESULTS_DIR, commit, 'C1', 'rep-1', 'result.json'), 'utf8'));
				assert.equal(stored.model, 'model-b');
				assert.equal(stored.tokens, 777);
			},
		);
	});

	test('should show dashes for the baseline cells and every diff when the baseline reps all timed out', async () => {
		await withStore(
			() => {
				store(baseline, 'C1', 1, { pass: false, timedOut: true, tokens: 0, timeMs: 3600000, reviewRounds: 0 });
				store(commit, 'C1', 1, { tokens: 100, timeMs: 10, reviewRounds: 1 });
			},
			async () => {
				await main(['--commit', commit, '--baseline', baseline, '--cases', 'C1', '--reps', '1', '--resume'], neverLaunch);
				const row = summaryRow(summaryOf(commit), 'C1');
				assert.deepEqual(
					[row.tokens, row['time (ms)'], row['review rounds'], row['tokens diff'], row['time diff'], row['rounds diff']],
					['100', '10', '1', '-', '-', '-'],
				);
			},
		);
	});

	test('should show dashes for the current cells and every diff and mark the regression when the current reps all timed out', async () => {
		await withStore(
			() => {
				store(baseline, 'C1', 1, { tokens: 100, timeMs: 10, reviewRounds: 1 });
				store(commit, 'C1', 1, { pass: false, timedOut: true, tokens: 0, timeMs: 3600000, reviewRounds: 0 });
			},
			async () => {
				await main(['--commit', commit, '--baseline', baseline, '--cases', 'C1', '--reps', '1', '--resume'], neverLaunch);
				const row = summaryRow(summaryOf(commit), 'C1');
				assert.equal(row.result, 'fail (timeout)');
				assert.deepEqual(
					[row.tokens, row['time (ms)'], row['review rounds'], row['tokens diff'], row['time diff'], row['rounds diff'], row.regression],
					['-', '-', '-', '-', '-', '-', 'REGRESSION'],
				);
			},
		);
	});

	const storedProcess = (failed) => ({
		graders: { hiddenTests: true, scope: true, process: failed.length === 0 },
		pass: failed.length === 0,
		process: {
			pass: failed.length === 0,
			checks: ['P1', 'P5', 'P9'].map((id) => ({ id, pass: !failed.includes(id) })),
			counters: VALID_COUNTERS,
		},
	});

	test('should show the failed checks, the counters and the process mark when a stored rep has process data', async () => {
		await withStore(
			() => store(commit, 'C1', 1, storedProcess(['P5'])),
			async () => {
				await main(['--commit', commit, '--cases', 'C1', '--reps', '1', '--resume'], neverLaunch);
				const row = summaryRow(summaryOf(commit), 'C1');
				assert.equal(row.result, 'fail');
				assert.ok(row['process failures'].includes('P5'));
				assert.ok(row.counters.includes('fixRounds=1'));
				const printed = process.stdout.write.mock.calls.map((call) => String(call.arguments[0])).join('');
				assert.ok(printed.includes('✘ proceso: '));
				assert.ok(printed.includes('tests de red fallan en red y pasan al final'));
				assert.ok(printed.includes('contadores: rondas de fix 1'));
				assert.ok(printed.includes('1 repetición'));
				assert.ok(!printed.includes('1 repeticiones'));
			},
		);
	});

	test('should show dashes and no process line when every stored rep has no process data', async () => {
		await withStore(
			() => store(commit, 'C1', 1),
			async () => {
				await main(['--commit', commit, '--cases', 'C1', '--reps', '1', '--resume'], neverLaunch);
				const row = summaryRow(summaryOf(commit), 'C1');
				assert.equal(row.result, 'pass');
				assert.equal(row['process failures'], '-');
				assert.equal(row.counters, '-');
				const printed = process.stdout.write.mock.calls.map((call) => String(call.arguments[0])).join('');
				assert.doesNotMatch(printed, /proceso/);
			},
		);
	});

	test('should leave the rep without process data out of the process grader when another stored rep has it', async () => {
		await withStore(
			() => {
				store(commit, 'C1', 1);
				store(commit, 'C1', 2, storedProcess([]));
			},
			async () => {
				await main(['--commit', commit, '--cases', 'C1', '--reps', '2', '--resume'], neverLaunch);
				const row = summaryRow(summaryOf(commit), 'C1');
				assert.equal(row.result, 'pass');
				assert.equal(row['process failures'], '-');
				assert.ok(row.counters.includes('fixRounds=1'));
				const printed = process.stdout.write.mock.calls.map((call) => String(call.arguments[0])).join('');
				assert.match(printed, /✔ proceso$/m);
			},
		);
	});

	test('should store the process result and copy the run agent-runs folder when it evaluates a rep', async () => {
		await withStore(
			() => {},
			async () => {
				const launcher = async ({ workdir }) => {
					write(workdir, '.agent-runs/note_x.md', 'kept\n');
					write(workdir, '.agent-runs/deep/inner.md', 'inner\n');
					return { resultText: 'done', tokens: 1, durationMs: 5, reviewRounds: 1 };
				};
				const prepare = () => ({ workdir: createWorkdir(), origin: tempDir('eval-origin-') });
				await main(['--commit', commit, '--cases', 'C1', '--reps', '1'], launcher, prepare);
				const repDir = join(RESULTS_DIR, commit, 'C1', 'rep-1');
				assert.equal(readFileSync(join(repDir, 'agent-runs', 'note_x.md'), 'utf8'), 'kept\n');
				assert.equal(readFileSync(join(repDir, 'agent-runs', 'deep', 'inner.md'), 'utf8'), 'inner\n');
				const stored = JSON.parse(readFileSync(join(repDir, 'result.json'), 'utf8'));
				assert.equal(typeof stored.process, 'object');
				assert.equal(stored.graders.process, false);
			},
		);
	});

	test('should store the permission denials of the launch in result.json when the launcher returns them', async () => {
		await withStore(
			() => {},
			async () => {
				const permissionDenials = [{ tool: 'Bash', command: 'git commit -m x' }];
				const launcher = async () => ({ resultText: 'done', tokens: 1, durationMs: 5, reviewRounds: 1, permissionDenials });
				const prepare = () => ({ workdir: createWorkdir(), origin: tempDir('eval-origin-') });
				await main(['--commit', commit, '--cases', 'C1', '--reps', '1'], launcher, prepare);
				const stored = JSON.parse(readFileSync(join(RESULTS_DIR, commit, 'C1', 'rep-1', 'result.json'), 'utf8'));
				assert.deepEqual(stored.permissionDenials, permissionDenials);
			},
		);
	});

	test('should store no permissionDenials field in result.json when the launcher returns none', async () => {
		await withStore(
			() => {},
			async () => {
				const launcher = async () => ({ resultText: 'done', tokens: 1, durationMs: 5, reviewRounds: 1 });
				const prepare = () => ({ workdir: createWorkdir(), origin: tempDir('eval-origin-') });
				await main(['--commit', commit, '--cases', 'C1', '--reps', '1'], launcher, prepare);
				const stored = JSON.parse(readFileSync(join(RESULTS_DIR, commit, 'C1', 'rep-1', 'result.json'), 'utf8'));
				assert.equal('permissionDenials' in stored, false);
			},
		);
	});

	test('should replace the stored agent-runs folder and drop stale files when it re-evaluates a rep', async () => {
		await withStore(
			() => write(RESULTS_DIR, `${commit}/C1/rep-1/agent-runs/stale_x.md`, 'stale\n'),
			async () => {
				const launcher = async ({ workdir }) => {
					write(workdir, '.agent-runs/note_x.md', 'fresh\n');
					return { resultText: 'done', tokens: 1, durationMs: 5, reviewRounds: 1 };
				};
				const prepare = () => ({ workdir: createWorkdir(), origin: tempDir('eval-origin-') });
				await main(['--commit', commit, '--cases', 'C1', '--reps', '1'], launcher, prepare);
				const runsDir = join(RESULTS_DIR, commit, 'C1', 'rep-1', 'agent-runs');
				assert.equal(readFileSync(join(runsDir, 'note_x.md'), 'utf8'), 'fresh\n');
				assert.equal(existsSync(join(runsDir, 'stale_x.md')), false);
			},
		);
	});

	test('should save the git log with name-status of the leader commits into git-log.txt when it evaluates a rep', async () => {
		await withStore(
			() => {},
			async () => {
				const launcher = async ({ workdir }) => {
					write(workdir, 'src/added.mjs', 'export const a = 1;\n');
					git(workdir, 'add', '-A');
					git(workdir, 'commit', '-q', '-m', 'feat: add the added module');
					write(workdir, 'README.md', 'changed\n');
					git(workdir, 'add', '-A');
					git(workdir, 'commit', '-q', '-m', 'docs: update the readme');
					return { resultText: 'done', tokens: 1, durationMs: 5, reviewRounds: 1 };
				};
				const prepare = () => ({ workdir: createWorkdir(), origin: tempDir('eval-origin-') });
				await main(['--commit', commit, '--cases', 'C1', '--reps', '1'], launcher, prepare);
				const log = readFileSync(join(RESULTS_DIR, commit, 'C1', 'rep-1', 'git-log.txt'), 'utf8');
				assert.match(log, /feat: add the added module/);
				assert.match(log, /docs: update the readme/);
				assert.match(log, /^A\tsrc\/added\.mjs$/m);
				assert.match(log, /^M\tREADME\.md$/m);
				assert.doesNotMatch(log, /fixture/);
			},
		);
	});

	test('should replace the stored git-log.txt when it re-evaluates a rep', async () => {
		await withStore(
			() => write(RESULTS_DIR, `${commit}/C1/rep-1/git-log.txt`, 'stale log\n'),
			async () => {
				const launcher = async ({ workdir }) => {
					write(workdir, 'src/fresh.mjs', 'export const f = 1;\n');
					git(workdir, 'add', '-A');
					git(workdir, 'commit', '-q', '-m', 'feat: fresh commit');
					return { resultText: 'done', tokens: 1, durationMs: 5, reviewRounds: 1 };
				};
				const prepare = () => ({ workdir: createWorkdir(), origin: tempDir('eval-origin-') });
				await main(['--commit', commit, '--cases', 'C1', '--reps', '1'], launcher, prepare);
				const log = readFileSync(join(RESULTS_DIR, commit, 'C1', 'rep-1', 'git-log.txt'), 'utf8');
				assert.match(log, /feat: fresh commit/);
				assert.doesNotMatch(log, /stale log/);
			},
		);
	});

	test('should leave no agent-runs folder when the re-evaluated run writes none', async () => {
		await withStore(
			() => write(RESULTS_DIR, `${commit}/C1/rep-1/agent-runs/stale_x.md`, 'stale\n'),
			async () => {
				const launcher = async () => ({ resultText: 'done', tokens: 1, durationMs: 5, reviewRounds: 1 });
				const prepare = () => ({ workdir: createWorkdir(), origin: tempDir('eval-origin-') });
				await main(['--commit', commit, '--cases', 'C1', '--reps', '1'], launcher, prepare);
				assert.equal(existsSync(join(RESULTS_DIR, commit, 'C1', 'rep-1', 'agent-runs')), false);
			},
		);
	});

	test('should write the whole git log up to the final commit and keep the agent-runs files when the process grader checks out the red commit', async () => {
		await withStore(
			() => {},
			async () => {
				const prepare = () => ({ workdir: createWorkdir(), origin: tempDir('eval-origin-') });
				await main(['--commit', commit, '--cases', 'C2', '--reps', '1'], validRunLauncher(fixSum), prepare);
				const repDir = join(RESULTS_DIR, commit, 'C2', 'rep-1');
				const log = readFileSync(join(repDir, 'git-log.txt'), 'utf8');
				for (const subject of ['red tests — red (EVAL-1)', 'fix — green 1 (EVAL-1)', 'close tests — close (EVAL-1)'])
					assert.ok(log.includes(subject), subject);
				assert.equal(existsSync(join(repDir, 'agent-runs', 'metrics_none.md')), true);
				const stored = JSON.parse(readFileSync(join(repDir, 'result.json'), 'utf8'));
				assert.equal(stored.process.checks.find((check) => check.id === 'P5').pass, true);
				assert.equal(
					stored.process.checks.some((check) => check.id === 'P8'),
					false,
				);
			},
		);
	});

	test('should reject naming the baseline when it has no stored results', async () => {
		await withStore(
			() => store(commit, 'C1', 1),
			async () => {
				await assert.rejects(
					() => main(['--commit', commit, '--baseline', baseline, '--cases', 'C1', '--reps', '1', '--resume'], neverLaunch),
					new RegExp(`no stored results for baseline ${baseline}`),
				);
			},
		);
	});
});
