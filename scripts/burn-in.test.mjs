import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { describe, test } from 'node:test';
import { BurnInUsageError, burnInCommand, formatBurnInReport, main, parseBurnInArgs, runBurnIn } from './burn-in.mjs';

const WEB_FILE = 'e2e/a/b.integration.test.ts';

const binding = {
	schema_version: '1.0',
	environments: [
		{ id: 'web', verification: { burn_in: 'pnpm --filter web exec playwright test --retries=0 <file>…' } },
		{ id: 'backend', verification: { burn_in: 'pnpm test:backend:integration:debug <file>…' } },
	],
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
		const result = settle(() => parseBurnInArgs(['web', WEB_FILE], ['web', 'backend']));
		assert.deepEqual(result.value, { env: 'web', files: [WEB_FILE] });
	});

	test('should throw BurnInUsageError when the env is unknown', () => {
		const result = settle(() => parseBurnInArgs(['desktop', WEB_FILE], ['integrations', 'api']));
		assert.ok(result.error instanceof BurnInUsageError, `expected BurnInUsageError, received ${result.error?.constructor?.name}`);
		const message = String(result.error?.message);
		assert.deepEqual(
			['desktop', 'integrations', 'api'].filter((name) => !message.includes(name)),
			[],
			`the usage error does not name the id and the declared environments: ${message}`,
		);
	});

	test('should throw BurnInUsageError when no file is given', () => {
		const result = settle(() => parseBurnInArgs(['web'], ['web', 'backend']));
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
		const noPlaceholder = {
			schema_version: '1.0',
			environments: [{ id: 'web', verification: { burn_in: 'pnpm --filter web exec playwright test --retries=0' } }],
		};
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

describe('several files', () => {
	const SECOND_WEB_FILE = 'e2e/a/c.integration.test.ts';

	test('should put every file in the argv when two files are given', () => {
		assert.deepEqual(burnInCommand(binding, 'web', [WEB_FILE, SECOND_WEB_FILE]), [
			'pnpm',
			'--filter',
			'web',
			'exec',
			'playwright',
			'test',
			'--retries=0',
			WEB_FILE,
			SECOND_WEB_FILE,
		]);
	});

	test('should run both files on every run and report two files when main gets two files', async () => {
		const script = scriptedRuns([
			{ code: 0, output: 'a', ms: 10_000 },
			{ code: 0, output: 'b', ms: 11_000 },
			{ code: 0, output: 'c', ms: 12_000 },
		]);
		const stdout = stream();
		const code = await main(['web', WEB_FILE, SECOND_WEB_FILE], {
			execute: script.execute,
			writeLog: script.writeLog,
			now: script.now,
			loadBinding: () => binding,
			stdout,
			stderr: stream(),
		});
		assert.equal(code, 0);
		assert.equal(script.calls.length, 3);
		for (const argv of script.calls) {
			assert.deepEqual(argv.slice(-2), [WEB_FILE, SECOND_WEB_FILE]);
		}
		assert.equal(reportLines(stdout.text()).at(-1), 'burn-in web: 3/3 pass (10s, 11s, 12s) — 2 files');
	});
});

describe('runBurnIn onRun', () => {
	test('should call onRun once per executed run in order with the run record and the planned total when run 2 fails', async () => {
		const script = scriptedRuns([
			{ code: 0, output: 'first', ms: 41_000 },
			{ code: 1, output: 'boom', ms: 39_000 },
			{ code: 0, output: 'third', ms: 39_000 },
		]);
		const calls = [];
		await runBurnIn({
			command: ['pnpm'],
			runs: 3,
			execute: script.execute,
			writeLog: script.writeLog,
			now: script.now,
			onRun: (run, total) => calls.push({ run, total }),
		});
		assert.deepEqual(
			calls.map(({ run, total }) => ({ n: run.n, passed: run.passed, seconds: run.seconds, logPath: run.logPath, total })),
			[
				{ n: 1, passed: true, seconds: 41, logPath: '/tmp/burn-in/run-1.log', total: 3 },
				{ n: 2, passed: false, seconds: 39, logPath: '/tmp/burn-in/run-2.log', total: 3 },
			],
		);
	});
});

describe('main streamed output', () => {
	function mainDeps(script, stdout) {
		return { execute: script.execute, writeLog: script.writeLog, now: script.now, loadBinding: () => binding, stdout, stderr: stream() };
	}

	test('should write each run line to stdout before the next run starts', async () => {
		const script = scriptedRuns([
			{ code: 0, output: 'a', ms: 41_000 },
			{ code: 0, output: 'b', ms: 38_000 },
			{ code: 0, output: 'c', ms: 39_000 },
		]);
		const stdout = stream();
		const seenAtStart = [];
		const execute = script.execute;
		script.execute = (argv) => {
			seenAtStart.push(stdout.text());
			return execute(argv);
		};
		await main(['web', WEB_FILE], mainDeps(script, stdout));
		assert.equal(seenAtStart[1], 'run 1/3 pass 41s\n');
		assert.equal(seenAtStart[2], 'run 1/3 pass 41s\nrun 2/3 pass 38s\n');
	});

	test('should write the failed run line before its tail and the summary when run 2 fails', async () => {
		const script = scriptedRuns([
			{ code: 0, output: 'a', ms: 41_000 },
			{ code: 1, output: 'boom', ms: 39_000 },
		]);
		const stdout = stream();
		const code = await main(['web', WEB_FILE], mainDeps(script, stdout));
		assert.equal(stdout.text(), 'run 1/3 pass 41s\nrun 2/3 fail 39s — log /tmp/burn-in/run-2.log\nboom\nburn-in web: FAIL at run 2/3\n');
		assert.equal(code, 1);
	});

	test('should print the unchanged full report when every run passes', async () => {
		const script = scriptedRuns([
			{ code: 0, output: 'a', ms: 41_000 },
			{ code: 0, output: 'b', ms: 38_000 },
			{ code: 0, output: 'c', ms: 39_000 },
		]);
		const stdout = stream();
		const code = await main(['web', WEB_FILE], mainDeps(script, stdout));
		assert.equal(stdout.text(), 'run 1/3 pass 41s\nrun 2/3 pass 38s\nrun 3/3 pass 39s\nburn-in web: 3/3 pass (41s, 38s, 39s) — 1 file\n');
		assert.equal(code, 0);
	});

	test('should print the same seconds in the run line and the summary when the clock reads straddle a half second', async () => {
		let clock = 0;
		const now = () => {
			clock += 1;
			return clock;
		};
		const stdout = stream();
		const code = await main(['web', WEB_FILE], {
			execute: async () => {
				clock += 41_497;
				return { code: 0, output: '' };
			},
			writeLog: (n) => {
				clock += 10;
				return `/tmp/burn-in/run-${n}.log`;
			},
			now,
			loadBinding: () => binding,
			stdout,
			stderr: stream(),
		});
		const lines = reportLines(stdout.text());
		const streamed = lines.filter((line) => line.startsWith('run ')).map((line) => line.split(' ')[3]);
		const summary = lines
			.at(-1)
			.match(/\((.*)\)/)?.[1]
			.split(', ');
		assert.equal(code, 0);
		assert.deepEqual(streamed, summary);
	});
});

describe('main default executor', () => {
	function bindingRunning(template) {
		return { schema_version: '1.0', environments: [{ id: 'web', verification: { burn_in: `${template} <file>…` } }] };
	}

	async function runWithDefaultExecutor(template) {
		const logs = [];
		const stdout = stream();
		const code = await main(['web', WEB_FILE], {
			writeLog: (n, output) => {
				logs.push({ n, output });
				return `/tmp/burn-in/run-${n}.log`;
			},
			loadBinding: () => bindingRunning(template),
			stdout,
			stderr: stream(),
		});
		return { code, logs, lines: reportLines(stdout.text()) };
	}

	test('should pass every run when the command exits 0', async () => {
		const result = await runWithDefaultExecutor("node -e process.stdout.write('ok')");
		assert.equal(result.code, 0);
		assert.deepEqual(
			result.logs.map((log) => log.output),
			['ok', 'ok', 'ok'],
		);
		assert.match(result.lines.at(-1), /^burn-in web: 3\/3 pass \(\d+s, \d+s, \d+s\) — 1 file$/);
	});

	test('should fail the run and capture both stdout and stderr when the command exits non-zero', async () => {
		const result = await runWithDefaultExecutor("node -e process.stdout.write('OUT-TEXT\\n');process.stderr.write('ERR-TEXT\\n');process.exit(3)");
		assert.equal(result.code, 1);
		assert.equal(result.logs.length, 1);
		assert.match(result.logs[0].output, /OUT-TEXT/);
		assert.match(result.logs[0].output, /ERR-TEXT/);
		assert.ok(result.lines.includes('OUT-TEXT'));
		assert.ok(result.lines.includes('ERR-TEXT'));
		assert.equal(result.lines.at(-1), 'burn-in web: FAIL at run 1/3');
	});

	test('should fail the run when the command is killed by a signal', async () => {
		const result = await runWithDefaultExecutor("node -e process.kill(process.pid,'SIGKILL')");
		assert.equal(result.code, 1);
		assert.equal(result.logs.length, 1);
		assert.equal(result.lines.at(-1), 'burn-in web: FAIL at run 1/3');
	});

	test('should fail the run with the spawn error in its log when the command does not exist', async () => {
		const result = await runWithDefaultExecutor('fluxput-burn-in-missing-command');
		assert.equal(result.code, 1);
		assert.equal(result.logs.length, 1);
		assert.match(result.logs[0].output, /ENOENT/);
		assert.equal(result.lines.at(-1), 'burn-in web: FAIL at run 1/3');
	});
});

describe('environments declared by the binding', () => {
	const INTEGRATIONS_FILE = 'tests/integration/sync/push.integration.test.ts';
	const declaredBinding = {
		environments: [
			{ id: 'integrations', verification: { burn_in: 'pnpm --filter integrations exec vitest run --retry=0 <file>…' } },
			{ id: 'api', verification: { burn_in: 'npm --prefix services/api run test:integration -- <file>…' } },
		],
	};

	function declaredDeps(results) {
		const script = scriptedRuns(results);
		const stdout = stream();
		const stderr = stream();
		return { script, stdout, stderr, deps: { execute: script.execute, writeLog: script.writeLog, now: script.now, loadBinding: () => declaredBinding, stdout, stderr } };
	}

	test('should run the burn-in command of an environment the binding declares when the id is not a built-in one', async () => {
		const run = declaredDeps([
			{ code: 0, output: 'a', ms: 10_000 },
			{ code: 0, output: 'b', ms: 10_000 },
			{ code: 0, output: 'c', ms: 10_000 },
		]);
		const result = await settleAsync(() => main(['integrations', INTEGRATIONS_FILE], run.deps));
		assert.equal(result.value, 0, `${run.stderr.text()}${result.error?.message ?? ''}`);
		assert.deepEqual(run.script.calls[0], ['pnpm', '--filter', 'integrations', 'exec', 'vitest', 'run', '--retry=0', INTEGRATIONS_FILE]);
	});

	test('should fail naming the id and the declared environments without running anything when the binding does not declare the id', async () => {
		const run = declaredDeps([]);
		const result = await settleAsync(() => main(['desktop', INTEGRATIONS_FILE], run.deps));
		const message = `${run.stderr.text()}${result.error?.message ?? ''}`;
		assert.notEqual(result.value, 0);
		assert.equal(run.script.calls.length, 0);
		assert.deepEqual(
			['desktop', 'integrations', 'api'].filter((name) => !message.includes(name)),
			[],
			message,
		);
	});
});
