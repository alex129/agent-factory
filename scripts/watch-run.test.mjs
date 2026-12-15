import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { createProjectWithoutCore, disposeFixtureProjects } from './fixture-project.mjs';
import { ghApiWithRetry, main, parseWatchArgs, testsRunState, WatchUsageError, watchUntil } from './watch-run.mjs';

process.chdir(createProjectWithoutCore());
after(disposeFixtureProjects);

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

function pickKeys(value, keys) {
	return value === undefined ? undefined : Object.fromEntries(keys.map((key) => [key, value[key]]));
}

function fakeClock(start) {
	let clock = start;
	const sleeps = [];
	return {
		sleeps,
		now: () => clock,
		sleep: async (ms) => {
			sleeps.push(ms);
			if (sleeps.length > 1000) {
				throw new Error('fake clock: too many sleeps');
			}
			clock += ms;
		},
	};
}

function ghError(status, reason) {
	const message = `gh: ${reason} (HTTP ${status})`;
	return Object.assign(new Error(`Command failed: gh api\n${message}`), { stderr: `${message}\n`, status: 1 });
}

function argsText(args) {
	return [args].flat(Number.POSITIVE_INFINITY).join(' ');
}

function stream() {
	const chunks = [];
	return { chunks, write: (chunk) => chunks.push(String(chunk)), text: () => chunks.join('') };
}

function outputLines(text) {
	return text.split('\n').filter((line) => line !== '');
}

describe('parseWatchArgs', () => {
	test('should default to a 45 minute deadline when the kind is tests', () => {
		const result = settle(() => parseWatchArgs(['tests', '--repo', 'o/r', '--sha', 's']));
		assert.deepEqual(pickKeys(result.value, ['kind', 'repo', 'sha', 'deadlineMinutes', 'intervalSeconds']), {
			kind: 'tests',
			repo: 'o/r',
			sha: 's',
			deadlineMinutes: 45,
			intervalSeconds: 60,
		});
	});

	test('should take the deadline and the interval from the options when they are given', () => {
		const result = settle(() => parseWatchArgs(['tests', '--repo', 'o/r', '--sha', 's', '--deadline-minutes', '5', '--interval-seconds', '10']));
		assert.deepEqual(pickKeys(result.value, ['deadlineMinutes', 'intervalSeconds']), { deadlineMinutes: 5, intervalSeconds: 10 });
	});

	test('should throw WatchUsageError when a required option is missing', () => {
		const result = settle(() => parseWatchArgs(['tests', '--repo', 'o/r']));
		assert.ok(result.error instanceof WatchUsageError, `expected WatchUsageError, received ${result.error?.constructor?.name}`);
	});

	test('should throw WatchUsageError when the kind is unknown', () => {
		const result = settle(() => parseWatchArgs(['deploy', '--repo', 'o/r', '--sha', 's']));
		assert.ok(result.error instanceof WatchUsageError, `expected WatchUsageError, received ${result.error?.constructor?.name}`);
	});
});

describe('testsRunState', () => {
	test('should be missing when no run has the workflow name', () => {
		const result = settle(() => testsRunState([{ id: 1, name: 'Lint', status: 'completed', conclusion: 'success' }], 'Tests'));
		assert.equal(result.value?.state, 'missing');
	});

	test('should be pending when the workflow run is in progress and another workflow completed', () => {
		const runs = [
			{ id: 1, name: 'Lint', status: 'completed', conclusion: 'success' },
			{ id: 2, name: 'Tests', status: 'in_progress', conclusion: null },
		];
		const result = settle(() => testsRunState(runs, 'Tests'));
		assert.equal(result.value?.state, 'pending');
	});

	test('should be completed with the run when the workflow run completed', () => {
		const testsRun = { id: 9, name: 'Tests', status: 'completed', conclusion: 'success' };
		const runs = [{ id: 1, name: 'Lint', status: 'in_progress', conclusion: null }, testsRun];
		const result = settle(() => testsRunState(runs, 'Tests'));
		assert.equal(result.value?.state, 'completed');
		assert.deepEqual(result.value.run, testsRun);
	});
});

describe('watchUntil', () => {
	test('should return the value after three polls and sleep only between polls when the third poll is done', async () => {
		const clock = fakeClock(0);
		const answers = [{ done: false }, { done: false }, { done: true, value: 'X' }];
		let polls = 0;
		const poll = async () => answers[polls++];
		const result = await settleAsync(() => watchUntil({ poll, deadlineMs: 600_000, intervalMs: 60_000, sleep: clock.sleep, now: clock.now }));
		assert.deepEqual(pickKeys(result.value, ['outcome', 'value', 'polls']), { outcome: 'done', value: 'X', polls: 3 });
		assert.deepEqual(clock.sleeps, [60_000, 60_000]);
	});

	test('should return deadline when the poll never finishes before the deadline', async () => {
		const clock = fakeClock(0);
		const poll = async () => ({ done: false });
		const result = await settleAsync(() => watchUntil({ poll, deadlineMs: 300_000, intervalMs: 60_000, sleep: clock.sleep, now: clock.now }));
		assert.equal(result.value?.outcome, 'deadline');
		assert.ok(clock.now() >= 300_000, `clock stopped at ${clock.now()}`);
		assert.ok(clock.now() <= 360_000, `clock overshot to ${clock.now()}`);
	});
});

describe('ghApiWithRetry', () => {
	function scriptedExec(steps) {
		const calls = [];
		return {
			calls,
			exec: (...args) => {
				const step = steps[Math.min(calls.length, steps.length - 1)];
				calls.push(args);
				if (step instanceof Error) {
					throw step;
				}
				return step;
			},
		};
	}

	test('should resolve the parsed JSON after pausing between retries when two 5xx errors precede success', async () => {
		const gh = scriptedExec([ghError(502, 'Bad Gateway'), ghError(502, 'Bad Gateway'), '{"ok":true,"items":[1]}']);
		const clock = fakeClock(0);
		const result = await settleAsync(() =>
			ghApiWithRetry('repos/o/r/actions/runs', { exec: gh.exec, sleep: clock.sleep, retries: 3, pauseMs: 30_000 }),
		);
		assert.deepEqual(result.value, { ok: true, items: [1] });
		assert.equal(gh.calls.length, 3);
		assert.match(argsText(gh.calls[0]), /repos\/o\/r\/actions\/runs/);
		assert.deepEqual(clock.sleeps, [30_000, 30_000]);
	});

	test('should reject at once without pausing when the error is a 404', async () => {
		const gh = scriptedExec([ghError(404, 'Not Found'), '{}']);
		const clock = fakeClock(0);
		const result = await settleAsync(() =>
			ghApiWithRetry('repos/o/r/actions/runs', { exec: gh.exec, sleep: clock.sleep, retries: 3, pauseMs: 30_000 }),
		);
		assert.equal(gh.calls.length, 1);
		assert.match(String(result.error?.stderr ?? result.error?.message), /HTTP 404/);
		assert.deepEqual(clock.sleeps, []);
	});

	test('should reject after the last retry when every attempt fails with a 5xx', async () => {
		const gh = scriptedExec([
			ghError(502, 'Bad Gateway'),
			ghError(503, 'Service Unavailable'),
			ghError(500, 'Server Error'),
			ghError(502, 'Bad Gateway'),
		]);
		const clock = fakeClock(0);
		const result = await settleAsync(() =>
			ghApiWithRetry('repos/o/r/actions/runs', { exec: gh.exec, sleep: clock.sleep, retries: 3, pauseMs: 30_000 }),
		);
		assert.equal(gh.calls.length, 4);
		assert.match(String(result.error?.stderr ?? result.error?.message), /HTTP 5\d\d/);
		assert.deepEqual(clock.sleeps, [30_000, 30_000, 30_000]);
	});
});

describe('main outcomes', () => {
	const START = Date.parse('2026-11-11T10:00:10Z');
	const TESTS_ARGV = ['tests', '--repo', 'o/r', '--sha', 's'];

	function routedExec(routes) {
		const counters = routes.map(() => 0);
		const calls = [];
		return {
			calls,
			exec: (...args) => {
				const text = argsText(args);
				calls.push(text);
				const index = routes.findIndex(([pattern]) => pattern.test(text));
				if (index === -1) {
					throw new Error(`unexpected gh call: ${text}`);
				}
				const responses = routes[index][1];
				const response = responses[Math.min(counters[index], responses.length - 1)];
				counters[index] += 1;
				if (response instanceof Error) {
					throw response;
				}
				return JSON.stringify(response);
			},
		};
	}

	async function watch(argv, gh) {
		const clock = fakeClock(START);
		const stdout = stream();
		const stderr = stream();
		const code = await main(argv, { exec: gh.exec, sleep: clock.sleep, now: clock.now, stdout, stderr });
		return { code, clock, stdout, lines: outputLines(stdout.text()), elapsedMs: clock.now() - START };
	}

	const testsInProgress = { id: 90, name: 'Tests', head_sha: 's', status: 'in_progress', conclusion: null };
	const testsCompleted = { ...testsInProgress, status: 'completed', conclusion: 'success' };
	const lint = { id: 91, name: 'Lint', head_sha: 's', status: 'completed', conclusion: 'success' };

	test('should print one JSON line carrying the gate conclusion when the Tests run completes after a pending poll', async () => {
		const gh = routedExec([
			[/check-runs/, [{ total_count: 1, check_runs: [{ id: 5, name: 'CI', status: 'completed', conclusion: 'failure', html_url: 'https://x/5' }] }]],
			[
				/actions\/runs\?head_sha=s/,
				[{ workflow_runs: [lint, testsInProgress] }, { workflow_runs: [lint, testsInProgress] }, { workflow_runs: [lint, testsCompleted] }],
			],
		]);
		const result = await watch(TESTS_ARGV, gh);
		assert.equal(result.code, 0);
		assert.equal(result.stdout.chunks.length, 1);
		assert.equal(result.lines.length, 1);
		const line = JSON.parse(result.lines[0]);
		assert.equal(line.kind, 'tests');
		assert.equal(line.outcome, 'completed');
		assert.equal(line.runId, 90);
		assert.equal(line.conclusion, 'success');
		assert.equal(line.gate?.conclusion, 'failure');
		assert.ok(
			gh.calls.some((call) => /check-runs\?check_name=CI/.test(call)),
			`received ${JSON.stringify(gh.calls)}`,
		);
	});

	test('should print one not-found JSON line after five minutes when no Tests run of the sha appears', async () => {
		const gh = routedExec([[/actions\/runs\?head_sha=s/, [{ workflow_runs: [lint] }]]]);
		const result = await watch(TESTS_ARGV, gh);
		assert.equal(result.code, 0);
		assert.equal(result.stdout.chunks.length, 1);
		assert.equal(JSON.parse(result.lines[0]).outcome, 'not-found');
		assert.ok(result.elapsedMs >= 5 * 60_000 && result.elapsedMs <= 6 * 60_000, `watched for ${result.elapsedMs} ms`);
	});

	test('should print one deadline JSON line when the Tests run is still pending at the deadline', async () => {
		const gh = routedExec([[/actions\/runs\?head_sha=s/, [{ workflow_runs: [testsInProgress] }]]]);
		const result = await watch([...TESTS_ARGV, '--deadline-minutes', '10'], gh);
		assert.equal(result.code, 0);
		assert.equal(result.stdout.chunks.length, 1);
		const line = JSON.parse(result.lines[0]);
		assert.equal(line.outcome, 'deadline');
		assert.equal(line.runId, 90);
		assert.ok(result.elapsedMs >= 10 * 60_000 && result.elapsedMs <= 11 * 60_000, `watched for ${result.elapsedMs} ms`);
		assert.ok(!gh.calls.some((call) => /check-runs/.test(call)));
	});

	test('should exit 1 with one error JSON line when the API keeps failing with a server error', async () => {
		const gh = routedExec([[/actions\/runs\?head_sha=s/, [ghError(502, 'Bad Gateway')]]]);
		const result = await watch(TESTS_ARGV, gh);
		assert.equal(result.code, 1);
		assert.equal(result.stdout.chunks.length, 1);
		const line = JSON.parse(result.lines[0]);
		assert.equal(line.outcome, 'error');
		assert.match(line.reason, /HTTP 502/);
		assert.equal(gh.calls.length, 4);
		assert.deepEqual(result.clock.sleeps, [30_000, 30_000, 30_000]);
	});

	test('should exit 2 and print nothing on stdout when the arguments are invalid', async () => {
		const gh = routedExec([]);
		const result = await watch(['tests', '--repo', 'o/r'], gh);
		assert.equal(result.code, 2);
		assert.equal(result.stdout.chunks.length, 0);
		assert.equal(gh.calls.length, 0);
	});

	test('should report the latest completed gate check of the watched run and its attempt when the gate ran twice', async () => {
		const testsRun = { id: 42, name: 'Tests', head_sha: 'abc', status: 'completed', conclusion: 'success', run_attempt: 2 };
		const gh = routedExec([
			[
				/check-runs/,
				[
					{
						total_count: 2,
						check_runs: [
							{
								id: 1,
								name: 'CI',
								status: 'completed',
								conclusion: 'failure',
								completed_at: '2026-11-11T10:00:00Z',
								html_url: 'https://github.com/o/r/actions/runs/42/job/1',
							},
							{
								id: 2,
								name: 'CI',
								status: 'completed',
								conclusion: 'success',
								completed_at: '2026-11-11T10:30:00Z',
								html_url: 'https://github.com/o/r/actions/runs/42/job/2',
							},
						],
					},
				],
			],
			[/actions\/runs\?head_sha=abc/, [{ workflow_runs: [testsRun] }]],
		]);
		const result = await watch(['tests', '--repo', 'o/r', '--sha', 'abc'], gh);
		assert.equal(result.code, 0);
		const line = JSON.parse(result.lines[0]);
		assert.equal(line.outcome, 'completed');
		assert.equal(line.gate?.id, 2);
		assert.equal(line.gate?.conclusion, 'success');
		assert.equal(line.run_attempt, 2);
	});

	test('should report the latest completed gate check of the sha when no check run names the watched run', async () => {
		const testsRun = { id: 42, name: 'Tests', head_sha: 'abc', status: 'completed', conclusion: 'success', run_attempt: 1 };
		const gh = routedExec([
			[
				/check-runs/,
				[
					{
						total_count: 2,
						check_runs: [
							{
								id: 1,
								name: 'CI',
								status: 'completed',
								conclusion: 'failure',
								completed_at: '2026-11-11T10:00:00Z',
								html_url: 'https://github.com/o/r/runs/1',
							},
							{
								id: 2,
								name: 'CI',
								status: 'completed',
								conclusion: 'success',
								completed_at: '2026-11-11T10:30:00Z',
								html_url: 'https://github.com/o/r/runs/2',
							},
						],
					},
				],
			],
			[/actions\/runs\?head_sha=abc/, [{ workflow_runs: [testsRun] }]],
		]);
		const result = await watch(['tests', '--repo', 'o/r', '--sha', 'abc'], gh);
		assert.equal(result.code, 0);
		assert.equal(JSON.parse(result.lines[0]).gate?.id, 2);
	});

	test('should print a completed line with a null gate when the sha has no gate check run', async () => {
		const gh = routedExec([
			[/check-runs/, [{ total_count: 0, check_runs: [] }]],
			[/actions\/runs\?head_sha=s/, [{ workflow_runs: [testsCompleted] }]],
		]);
		const result = await watch(TESTS_ARGV, gh);
		assert.equal(result.code, 0);
		assert.equal(result.stdout.chunks.length, 1);
		const line = JSON.parse(result.lines[0]);
		assert.equal(line.outcome, 'completed');
		assert.equal(line.runId, 90);
		assert.ok('gate' in line, `received ${result.lines[0]}`);
		assert.equal(line.gate, null);
	});

	describe('gate finished while the run is in progress', () => {
		const RUN_STARTED_AT = '2026-11-11T10:00:00Z';
		const runningAttempt = { ...testsInProgress, run_started_at: RUN_STARTED_AT };
		const gateCheck = (overrides) => ({
			id: 5,
			name: 'CI',
			status: 'completed',
			conclusion: 'success',
			started_at: '2026-11-11T10:01:00Z',
			completed_at: '2026-11-11T10:05:00Z',
			html_url: 'https://github.com/o/r/actions/runs/90/job/5',
			...overrides,
		});
		const checkRuns = (check) => [/check-runs/, [{ total_count: 1, check_runs: [check] }]];
		const listing = (...runs) => [/actions\/runs\?head_sha=s/, runs.map((run) => ({ workflow_runs: [run] }))];

		test('should print a completed line with the gate without waiting for the run when the gate of the run finished while the run is in progress', async () => {
			const gh = routedExec([checkRuns(gateCheck({})), listing(runningAttempt)]);
			const result = await watch(TESTS_ARGV, gh);
			assert.equal(result.code, 0);
			assert.equal(result.lines.length, 1);
			const line = JSON.parse(result.lines[0]);
			assert.equal(line.outcome, 'completed');
			assert.equal(line.runId, 90);
			assert.equal(line.status, 'in_progress');
			assert.deepEqual(line.gate, {
				id: 5,
				status: 'completed',
				conclusion: 'success',
				html_url: 'https://github.com/o/r/actions/runs/90/job/5',
			});
			assert.ok(line.polls <= 2, `polled ${line.polls} times`);
			assert.ok(result.elapsedMs < 5 * 60_000, `watched for ${result.elapsedMs} ms`);
		});

		test('should keep polling until the deadline when the completed gate check belongs to a previous attempt of the run', async () => {
			const previousAttempt = gateCheck({ started_at: '2026-11-10T09:00:00Z', completed_at: '2026-11-10T09:05:00Z', conclusion: 'failure' });
			const gh = routedExec([checkRuns(previousAttempt), listing(runningAttempt)]);
			const result = await watch([...TESTS_ARGV, '--deadline-minutes', '10'], gh);
			assert.equal(result.code, 0);
			assert.equal(result.lines.length, 1);
			const line = JSON.parse(result.lines[0]);
			assert.equal(line.outcome, 'deadline');
			assert.equal(line.runId, 90);
			assert.ok(result.elapsedMs >= 10 * 60_000 && result.elapsedMs <= 11 * 60_000, `watched for ${result.elapsedMs} ms`);
		});

		test('should print a completed line only once the run completes when the completed gate check belongs to a previous attempt of the run', async () => {
			const previousAttempt = gateCheck({ started_at: '2026-11-10T09:00:00Z', completed_at: '2026-11-10T09:05:00Z', conclusion: 'failure' });
			const gh = routedExec([
				checkRuns(previousAttempt),
				listing(runningAttempt, runningAttempt, { ...runningAttempt, status: 'completed', conclusion: 'success' }),
			]);
			const result = await watch(TESTS_ARGV, gh);
			assert.equal(result.code, 0);
			const line = JSON.parse(result.lines[0]);
			assert.equal(line.outcome, 'completed');
			assert.equal(line.status, 'completed');
			assert.equal(line.conclusion, 'success');
			assert.equal(line.polls, 3);
			assert.ok(result.elapsedMs >= 2 * 60_000, `watched for ${result.elapsedMs} ms`);
		});

		test('should keep polling until the deadline when the completed gate check is not of the watched run', async () => {
			const otherRun = gateCheck({ html_url: 'https://github.com/o/r/actions/runs/77/job/5' });
			const gh = routedExec([checkRuns(otherRun), listing(runningAttempt)]);
			const result = await watch([...TESTS_ARGV, '--deadline-minutes', '10'], gh);
			assert.equal(result.code, 0);
			const line = JSON.parse(result.lines[0]);
			assert.equal(line.outcome, 'deadline');
			assert.ok(result.elapsedMs >= 10 * 60_000 && result.elapsedMs <= 11 * 60_000, `watched for ${result.elapsedMs} ms`);
		});

		test('should print a completed line carrying the failure conclusion when the gate of the run failed while the run is in progress', async () => {
			const gh = routedExec([checkRuns(gateCheck({ conclusion: 'failure' })), listing(runningAttempt)]);
			const result = await watch(TESTS_ARGV, gh);
			const line = JSON.parse(result.lines[0]);
			assert.equal(line.outcome, 'completed');
			assert.equal(line.status, 'in_progress');
			assert.equal(line.gate?.conclusion, 'failure');
		});

		test('should treat a gate that started exactly when the attempt started as finished when the run is in progress', async () => {
			const gh = routedExec([checkRuns(gateCheck({ started_at: RUN_STARTED_AT })), listing(runningAttempt)]);
			const result = await watch(TESTS_ARGV, gh);
			const line = JSON.parse(result.lines[0]);
			assert.equal(line.outcome, 'completed');
			assert.equal(line.gate?.id, 5);
			assert.equal(line.polls, 1);
		});

		test('should keep polling until the deadline when the gate started one second before the attempt started', async () => {
			const gh = routedExec([checkRuns(gateCheck({ started_at: '2026-11-11T09:59:59Z' })), listing(runningAttempt)]);
			const result = await watch([...TESTS_ARGV, '--deadline-minutes', '10'], gh);
			const line = JSON.parse(result.lines[0]);
			assert.equal(line.outcome, 'deadline');
			assert.ok(result.elapsedMs >= 10 * 60_000 && result.elapsedMs <= 11 * 60_000, `watched for ${result.elapsedMs} ms`);
		});

		test('should keep polling until the deadline when the completed gate check has no started_at', async () => {
			const { started_at: _omitted, ...withoutStart } = gateCheck({});
			const gh = routedExec([checkRuns(withoutStart), listing(runningAttempt)]);
			const result = await watch([...TESTS_ARGV, '--deadline-minutes', '10'], gh);
			const line = JSON.parse(result.lines[0]);
			assert.equal(line.outcome, 'deadline');
			assert.ok(result.elapsedMs >= 10 * 60_000 && result.elapsedMs <= 11 * 60_000, `watched for ${result.elapsedMs} ms`);
		});

		test('should keep polling until the deadline when the gate check of the run is still in progress', async () => {
			const gh = routedExec([checkRuns(gateCheck({ status: 'in_progress', conclusion: null })), listing(runningAttempt)]);
			const result = await watch([...TESTS_ARGV, '--deadline-minutes', '10'], gh);
			assert.equal(JSON.parse(result.lines[0]).outcome, 'deadline');
		});

		test('should not query the gate checks when the pending run has no run_started_at', async () => {
			const gh = routedExec([checkRuns(gateCheck({})), listing(testsInProgress)]);
			const result = await watch([...TESTS_ARGV, '--deadline-minutes', '10'], gh);
			assert.equal(JSON.parse(result.lines[0]).outcome, 'deadline');
			assert.ok(!gh.calls.some((call) => /check-runs/.test(call)));
		});
	});
});

describe('parseWatchArgs validation', () => {
	const invalid = [
		['an unknown flag', ['tests', '--repo', 'o/r', '--sha', 's', '--foo', 'x']],
		['a flag without a value at the end', ['tests', '--repo', 'o/r', '--sha']],
		['a flag followed by another flag', ['tests', '--sha', '--repo', 'o/r']],
		['a zero deadline', ['tests', '--repo', 'o/r', '--sha', 's', '--deadline-minutes', '0']],
		['a negative deadline', ['tests', '--repo', 'o/r', '--sha', 's', '--deadline-minutes', '-5']],
		['a non-numeric deadline', ['tests', '--repo', 'o/r', '--sha', 's', '--deadline-minutes', 'abc']],
		['a non-numeric interval', ['tests', '--repo', 'o/r', '--sha', 's', '--interval-seconds', 'NaN']],
		['no kind', []],
	];

	for (const [label, argv] of invalid) {
		test(`should throw WatchUsageError when given ${label}`, () => {
			assert.throws(() => parseWatchArgs(argv), WatchUsageError);
		});
	}

	const missingValue = [
		['a required flag whose value is another flag', ['tests', '--repo', 'o/r', '--sha', '--deadline-minutes'], '--sha'],
		['an optional flag without a value at the end', ['tests', '--repo', 'o/r', '--sha', 'abc', '--deadline-minutes'], '--deadline-minutes'],
	];

	for (const [label, argv, flag] of missingValue) {
		test(`should throw WatchUsageError naming the flag that needs a value when given ${label}`, () => {
			assert.throws(
				() => parseWatchArgs(argv),
				(error) => error instanceof WatchUsageError && error.message === `${flag} needs a value`,
			);
		});
	}
});
