import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { describe, test } from 'node:test';
import { BurnInUsageError, burnInCommand, formatBurnInReport, main, parseBurnInArgs, runBurnIn } from './burn-in.mjs';

const WEB_FILE = 'e2e/a/b.integration.test.ts';

const binding = {
	tests: {
		verification: {
			burn_in_web: 'pnpm --filter web exec playwright test --retries=0 <file>…',
			burn_in_backend: 'pnpm test:backend:integration:debug <file>…',
		},
	},
};

function settle(fn) {
	try {
		return { value: fn() };
	} catch (error) {
		return { error };
	}
}

async function settleAsync(fn) {
	try {
		return { value: await fn() };
	} catch (error) {
		return { error };
	}
}

function scriptedRuns(results) {
	let clock = 1_000_000;
	const calls = [];
	const logs = [];
	return {
		calls,
		logs,
		now: () => clock,
		execute: async (argv) => {
			const result = results[calls.length];
			calls.push(argv);
			clock += result.ms;
			return { code: result.code, output: result.output };
		},
		writeLog: (n, output) => {
			logs.push({ n, output });
			return `/tmp/burn-in/run-${n}.log`;
		},
	};
}

function outputLines(count) {
	return Array.from({ length: count }, (_, index) => `line ${index + 1}`).join('\n');
}

function reportLines(report) {
	return typeof report === 'string' ? report.split('\n').filter((line) => line !== '') : [];
}

function stream() {
	const chunks = [];
	return { chunks, write: (chunk) => chunks.push(String(chunk)), text: () => chunks.join('') };
}

describe('parseBurnInArgs', () => {
	test('should return the env and the files when given an env and one file', () => {
		const result = settle(() => parseBurnInArgs(['web', WEB_FILE]));
		assert.deepEqual(result.value, { env: 'web', files: [WEB_FILE] });
	});

	test('should throw BurnInUsageError when the env is unknown', () => {
		const result = settle(() => parseBurnInArgs(['desktop', WEB_FILE]));
		assert.ok(result.error instanceof BurnInUsageError, `expected BurnInUsageError, received ${result.error?.constructor?.name}`);
	});

	test('should throw BurnInUsageError when no file is given', () => {
		const result = settle(() => parseBurnInArgs(['web']));
		assert.ok(result.error instanceof BurnInUsageError, `expected BurnInUsageError, received ${result.error?.constructor?.name}`);
	});
});

describe('burnInCommand', () => {
	test('should build the playwright argv with the files when the env is web', () => {
		const files = [WEB_FILE];
		const result = settle(() => burnInCommand(binding, 'web', files));
		assert.deepEqual(result.value, ['pnpm', '--filter', 'web', 'exec', 'playwright', 'test', '--retries=0', WEB_FILE]);
	});

	test('should build the integration debug script argv with the files when the env is backend', () => {
		const file = 'tests/integration/a/b.integration.test.ts';
		const result = settle(() => burnInCommand(binding, 'backend', [file]));
		assert.deepEqual(result.value, ['pnpm', 'test:backend:integration:debug', file]);
	});
});

describe('runBurnIn', () => {
	const command = ['pnpm', '--filter', 'web', 'exec', 'playwright', 'test', '--retries=0', WEB_FILE];

	test('should run three times and record seconds and log paths when every run passes', async () => {
		const script = scriptedRuns([
			{ code: 0, output: 'first', ms: 41_000 },
			{ code: 0, output: 'second', ms: 38_000 },
			{ code: 0, output: 'third', ms: 39_000 },
		]);
		const result = await settleAsync(() => runBurnIn({ command, runs: 3, execute: script.execute, writeLog: script.writeLog, now: script.now }));
		assert.equal(result.value?.passed, true);
		assert.equal(script.calls.length, 3);
		assert.deepEqual(script.calls[0], command);
		assert.equal(result.value.total, 3);
		assert.deepEqual(
			result.value.runs.map((run) => ({ passed: run.passed, seconds: run.seconds, logPath: run.logPath })),
			[
				{ passed: true, seconds: 41, logPath: '/tmp/burn-in/run-1.log' },
				{ passed: true, seconds: 38, logPath: '/tmp/burn-in/run-2.log' },
				{ passed: true, seconds: 39, logPath: '/tmp/burn-in/run-3.log' },
			],
		);
		assert.deepEqual(script.logs, [
			{ n: 1, output: 'first' },
			{ n: 2, output: 'second' },
			{ n: 3, output: 'third' },
		]);
	});

	test('should stop after the failing run when run 2 fails', async () => {
		const script = scriptedRuns([
			{ code: 0, output: 'first', ms: 41_000 },
			{ code: 1, output: 'boom', ms: 39_000 },
			{ code: 0, output: 'third', ms: 39_000 },
		]);
		const result = await settleAsync(() => runBurnIn({ command, runs: 3, execute: script.execute, writeLog: script.writeLog, now: script.now }));
		assert.equal(result.value?.passed, false);
		assert.equal(script.calls.length, 2);
		assert.equal(result.value.total, 3);
		assert.equal(result.value.runs.length, 2);
		assert.equal(result.value.runs[1].passed, false);
		assert.equal(result.value.runs[1].seconds, 39);
		assert.equal(result.value.runs[1].output, 'boom');
		assert.equal(result.value.runs[1].logPath, '/tmp/burn-in/run-2.log');
	});
});

describe('formatBurnInReport', () => {
	test('should print one line per run and a pass summary without any run output when every run passes', () => {
		const summary = {
			passed: true,
			total: 3,
			runs: [
				{ passed: true, seconds: 41, logPath: '/tmp/burn-in/run-1.log', output: 'SECRET-OUTPUT-1' },
				{ passed: true, seconds: 38, logPath: '/tmp/burn-in/run-2.log', output: 'SECRET-OUTPUT-2' },
				{ passed: true, seconds: 39, logPath: '/tmp/burn-in/run-3.log', output: 'SECRET-OUTPUT-3' },
			],
		};
		const result = settle(() => formatBurnInReport(summary, { env: 'web', files: [WEB_FILE], tailLines: 80 }));
		const lines = reportLines(result.value);
		assert.deepEqual(lines, ['run 1/3 pass 41s', 'run 2/3 pass 38s', 'run 3/3 pass 39s', 'burn-in web: 3/3 pass (41s, 38s, 39s) — 1 file']);
		assert.doesNotMatch(result.value, /SECRET-OUTPUT/);
	});

	test('should print the log path and exactly the last tailLines lines of the failed run when run 2 fails', () => {
		const summary = {
			passed: false,
			total: 3,
			runs: [
				{ passed: true, seconds: 41, logPath: '/tmp/burn-in/run-1.log', output: 'PASSING-RUN-OUTPUT' },
				{ passed: false, seconds: 39, logPath: '/tmp/burn-in/run-2.log', output: outputLines(200) },
			],
		};
		const result = settle(() => formatBurnInReport(summary, { env: 'web', files: [WEB_FILE], tailLines: 80 }));
		const lines = reportLines(result.value);
		assert.ok(lines.includes('run 2/3 fail 39s — log /tmp/burn-in/run-2.log'), `received ${JSON.stringify(lines.slice(0, 3))}`);
		const tail = lines.filter((line) => /^line \d+$/.test(line));
		assert.equal(tail.length, 80);
		assert.equal(tail[0], 'line 121');
		assert.equal(tail.at(-1), 'line 200');
		assert.ok(!lines.includes('line 120'));
		assert.doesNotMatch(result.value, /PASSING-RUN-OUTPUT/);
		assert.equal(lines.at(-1), 'burn-in web: FAIL at run 2/3');
	});
});

describe('main', () => {
	function deps(results) {
		const script = scriptedRuns(results);
		const stdout = stream();
		const stderr = stream();
		return {
			script,
			stdout,
			stderr,
			deps: { execute: script.execute, writeLog: script.writeLog, now: script.now, loadBinding: () => binding, stdout, stderr },
		};
	}

	test('should exit 0 and print the pass report when every run passes', async () => {
		const run = deps([
			{ code: 0, output: 'a', ms: 41_000 },
			{ code: 0, output: 'b', ms: 38_000 },
			{ code: 0, output: 'c', ms: 39_000 },
		]);
		const result = await settleAsync(() => main(['web', WEB_FILE], run.deps));
		assert.equal(result.value, 0);
		assert.deepEqual(run.script.calls[0], ['pnpm', '--filter', 'web', 'exec', 'playwright', 'test', '--retries=0', WEB_FILE]);
		assert.match(run.stdout.text(), /burn-in web: 3\/3 pass \(41s, 38s, 39s\) — 1 file/);
	});

	test('should exit 1 and print the failure report when a run fails', async () => {
		const run = deps([
			{ code: 0, output: 'a', ms: 41_000 },
			{ code: 1, output: 'failure detail', ms: 39_000 },
		]);
		const result = await settleAsync(() => main(['web', WEB_FILE], run.deps));
		assert.equal(result.value, 1);
		assert.equal(run.script.calls.length, 2);
		assert.match(run.stdout.text(), /burn-in web: FAIL at run 2\/3/);
	});

	test('should exit 2 without running anything when the arguments are invalid', async () => {
		const run = deps([]);
		const result = await settleAsync(() => main(['desktop', WEB_FILE], run.deps));
		assert.equal(result.value, 2);
		assert.equal(run.script.calls.length, 0);
	});
});

describe('burnInCommand without a files placeholder', () => {
	test('should throw naming the placeholder when the template has no files placeholder', () => {
		const noPlaceholder = { tests: { verification: { burn_in_web: 'pnpm --filter web exec playwright test --retries=0' } } };
		assert.throws(() => burnInCommand(noPlaceholder, 'web', [WEB_FILE]), /<file>…/);
	});
});

describe('formatBurnInReport edge cases', () => {
	test('should print every output line of the failed run when it has fewer lines than tailLines', () => {
		const summary = {
			passed: false,
			total: 3,
			runs: [{ passed: false, seconds: 12, logPath: '/tmp/burn-in/run-1.log', output: `${outputLines(5)}\n` }],
		};
		const lines = reportLines(formatBurnInReport(summary, { env: 'mobile', files: ['e2e/x.integration.test.ts'], tailLines: 80 }));
		assert.deepEqual(lines, [
			'run 1/3 fail 12s — log /tmp/burn-in/run-1.log',
			'line 1',
			'line 2',
			'line 3',
			'line 4',
			'line 5',
			'burn-in mobile: FAIL at run 1/3',
		]);
	});

	test('should count the files in the pass summary when several files ran', () => {
		const summary = {
			passed: true,
			total: 3,
			runs: [
				{ passed: true, seconds: 50, logPath: '/tmp/burn-in/run-1.log', output: '' },
				{ passed: true, seconds: 51, logPath: '/tmp/burn-in/run-2.log', output: '' },
				{ passed: true, seconds: 52, logPath: '/tmp/burn-in/run-3.log', output: '' },
			],
		};
		const files = ['tests/integration/a/b.integration.test.ts', 'tests/integration/a/c.integration.test.ts'];
		const lines = reportLines(formatBurnInReport(summary, { env: 'backend', files, tailLines: 80 }));
		assert.equal(lines.at(-1), 'burn-in backend: 3/3 pass (50s, 51s, 52s) — 2 files');
	});
});

describe('main default log writer', () => {
	test('should write the failed run output to the log file named in the report when no writeLog is injected', async (t) => {
		const script = scriptedRuns([{ code: 1, output: 'FULL-LOG-OF-RUN-1\nsecond line\n', ms: 7_000 }]);
		const stdout = stream();
		const stderr = stream();
		const code = await main(['web', WEB_FILE], { execute: script.execute, now: script.now, loadBinding: () => binding, stdout, stderr });
		const failLine = reportLines(stdout.text()).find((line) => line.startsWith('run 1/3 fail 7s — log '));
		assert.ok(failLine, `received ${stdout.text()}`);
		const logPath = failLine.slice('run 1/3 fail 7s — log '.length);
		t.after(() => rmSync(logPath, { force: true }));
		assert.equal(code, 1);
		assert.ok(isAbsolute(logPath));
		assert.equal(readFileSync(logPath, 'utf8'), 'FULL-LOG-OF-RUN-1\nsecond line\n');
	});
});
