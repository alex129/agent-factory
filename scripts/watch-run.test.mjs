import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
	ghApiWithRetry,
	main,
	parseWatchArgs,
	pickDispatchedRun,
	preflightRunState,
	testsRunState,
	WatchUsageError,
	watchUntil,
} from './watch-run.mjs';
import * as watchRunModule from './watch-run.mjs';

const DISPATCHED_AT = '2026-11-11T10:00:00Z';

const PREFLIGHT_ARGV = ['preflight', '--repo', 'o/r', '--branch', 'b', '--sha', 's', '--dispatched-at', DISPATCHED_AT];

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
	test('should default to a 100 minute deadline and a 60 second interval when the kind is preflight', () => {
		const result = settle(() => parseWatchArgs(PREFLIGHT_ARGV));
		assert.deepEqual(pickKeys(result.value, ['kind', 'repo', 'branch', 'sha', 'dispatchedAt', 'deadlineMinutes', 'intervalSeconds']), {
			kind: 'preflight',
			repo: 'o/r',
			branch: 'b',
			sha: 's',
			dispatchedAt: DISPATCHED_AT,
			deadlineMinutes: 100,
			intervalSeconds: 60,
		});
	});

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
		const result = settle(() => parseWatchArgs([...PREFLIGHT_ARGV, '--deadline-minutes', '5', '--interval-seconds', '10']));
		assert.deepEqual(pickKeys(result.value, ['deadlineMinutes', 'intervalSeconds']), { deadlineMinutes: 5, intervalSeconds: 10 });
	});

	test('should throw WatchUsageError when a required option is missing', () => {
		const result = settle(() => parseWatchArgs(['preflight', '--repo', 'o/r', '--branch', 'b', '--dispatched-at', DISPATCHED_AT]));
		assert.ok(result.error instanceof WatchUsageError, `expected WatchUsageError, received ${result.error?.constructor?.name}`);
	});

	test('should throw WatchUsageError when the kind is unknown', () => {
		const result = settle(() => parseWatchArgs(['deploy', '--repo', 'o/r', '--sha', 's']));
		assert.ok(result.error instanceof WatchUsageError, `expected WatchUsageError, received ${result.error?.constructor?.name}`);
	});
});

describe('pickDispatchedRun', () => {
	test('should pick the newest run of the sha created at or after the dispatch when several match', () => {
		const runs = [
			{ id: 1, head_sha: 's', created_at: '2026-11-11T09:59:00Z' },
			{ id: 2, head_sha: 'other', created_at: '2026-11-11T10:05:00Z' },
			{ id: 3, head_sha: 's', created_at: '2026-11-11T10:01:00Z' },
			{ id: 4, head_sha: 's', created_at: '2026-11-11T10:03:00Z' },
		];
		const result = settle(() => pickDispatchedRun(runs, { sha: 's', dispatchedAt: DISPATCHED_AT }));
		assert.equal(result.value?.id, 4);
	});

	test('should pick a run created exactly at the dispatch time when it is the only match', () => {
		const runs = [{ id: 5, head_sha: 's', created_at: DISPATCHED_AT }];
		const result = settle(() => pickDispatchedRun(runs, { sha: 's', dispatchedAt: DISPATCHED_AT }));
		assert.equal(result.value?.id, 5);
	});

	test('should return null when only older runs or runs of another sha exist', () => {
		const runs = [
			{ id: 1, head_sha: 's', created_at: '2026-11-11T09:59:59Z' },
			{ id: 2, head_sha: 'other', created_at: '2026-11-11T10:05:00Z' },
		];
		const result = settle(() => pickDispatchedRun(runs, { sha: 's', dispatchedAt: DISPATCHED_AT }));
		assert.equal(result.value, null);
	});
});

describe('preflightRunState', () => {
	test('should be cancelled when the run was cancelled', () => {
		const run = { id: 7, status: 'completed', conclusion: 'cancelled' };
		const result = settle(() => preflightRunState(run, [{ name: 'Preflight', status: 'completed', conclusion: 'cancelled' }], 'Preflight'));
		assert.equal(result.value?.state, 'cancelled');
	});

	test('should be completed with the result job when the result job completed', () => {
		const run = { id: 7, status: 'in_progress', conclusion: null };
		const resultJob = { name: 'Preflight', status: 'completed', conclusion: 'failure' };
		const jobs = [{ name: 'Lint', status: 'completed', conclusion: 'success' }, resultJob];
		const result = settle(() => preflightRunState(run, jobs, 'Preflight'));
		assert.equal(result.value?.state, 'completed');
		assert.deepEqual(result.value.resultJob, resultJob);
	});

	test('should be pending when only another job completed', () => {
		const run = { id: 7, status: 'in_progress', conclusion: null };
		const jobs = [
			{ name: 'Lint', status: 'completed', conclusion: 'success' },
			{ name: 'Preflight', status: 'in_progress', conclusion: null },
		];
		const result = settle(() => preflightRunState(run, jobs, 'Preflight'));
		assert.equal(result.value?.state, 'pending');
	});

	test('should be pending when the result job does not exist yet', () => {
		const run = { id: 7, status: 'in_progress', conclusion: null };
		const result = settle(() => preflightRunState(run, [{ name: 'Lint', status: 'completed', conclusion: 'success' }], 'Preflight'));
		assert.equal(result.value?.state, 'pending');
	});
});

describe('preflightRunState stall', () => {
	const CREATED_AT = '2026-11-11T10:00:00Z';
	const queuedRun = { id: 7, status: 'queued', conclusion: null, created_at: CREATED_AT };
	const minutesAfterCreation = (minutes) => Date.parse(CREATED_AT) + minutes * 60_000;

	test('should export a ten minute stall threshold', () => {
		assert.equal(watchRunModule.STALL_MINUTES, 10);
	});

	test('should be stalled when every job is still queued exactly ten minutes after the run was created', () => {
		const jobs = [
			{ name: 'Lint', status: 'queued', conclusion: null },
			{ name: 'Preflight', status: 'queued', conclusion: null },
		];
		const result = settle(() => preflightRunState(queuedRun, jobs, 'Preflight', minutesAfterCreation(10)));
		assert.equal(result.value?.state, 'stalled');
	});

	test('should be stalled when the run has no job ten minutes after it was created', () => {
		const result = settle(() => preflightRunState(queuedRun, [], 'Preflight', minutesAfterCreation(12)));
		assert.equal(result.value?.state, 'stalled');
	});

	test('should be stalled when every job is queued, waiting or pending ten minutes after the run was created', () => {
		const jobs = [
			{ name: 'Lint', status: 'waiting', conclusion: null },
			{ name: 'Unit', status: 'pending', conclusion: null },
			{ name: 'Preflight', status: 'queued', conclusion: null },
		];
		const result = settle(() => preflightRunState(queuedRun, jobs, 'Preflight', minutesAfterCreation(10)));
		assert.equal(result.value?.state, 'stalled');
	});

	test('should be pending when every job is still queued just under ten minutes after the run was created', () => {
		const jobs = [{ name: 'Preflight', status: 'queued', conclusion: null }];
		const result = settle(() => preflightRunState(queuedRun, jobs, 'Preflight', minutesAfterCreation(10) - 1000));
		assert.equal(result.value?.state, 'pending');
	});

	test('should be pending and never stalled when one job has started, however long the run has waited', () => {
		const jobs = [
			{ name: 'Lint', status: 'in_progress', conclusion: null },
			{ name: 'Preflight', status: 'queued', conclusion: null },
		];
		const result = settle(() => preflightRunState({ ...queuedRun, status: 'in_progress' }, jobs, 'Preflight', minutesAfterCreation(60)));
		assert.equal(result.value?.state, 'pending');
	});

	test('should be pending and never stalled when one job has already completed, however long the run has waited', () => {
		const jobs = [
			{ name: 'Lint', status: 'completed', conclusion: 'success' },
			{ name: 'Preflight', status: 'queued', conclusion: null },
		];
		const result = settle(() => preflightRunState({ ...queuedRun, status: 'in_progress' }, jobs, 'Preflight', minutesAfterCreation(60)));
		assert.equal(result.value?.state, 'pending');
	});

	test('should stay pending when the time is not given, whatever the jobs', () => {
		const result = settle(() => preflightRunState(queuedRun, [{ name: 'Preflight', status: 'queued', conclusion: null }], 'Preflight'));
		assert.equal(result.value?.state, 'pending');
	});

	test('should never be stalled when the run is already completed, even with every job queued long after its creation', () => {
		const jobs = [{ name: 'Preflight', status: 'queued', conclusion: null }];
		const completedRun = { ...queuedRun, status: 'completed', conclusion: 'failure' };

		const withJobs = settle(() => preflightRunState(completedRun, jobs, 'Preflight', minutesAfterCreation(30)));
		const withoutJobs = settle(() => preflightRunState(completedRun, [], 'Preflight', minutesAfterCreation(30)));

		assert.equal(withJobs.error, undefined);
		assert.notEqual(withJobs.value?.state, 'stalled');
		assert.equal(withoutJobs.error, undefined);
		assert.notEqual(withoutJobs.value?.state, 'stalled');
	});

	test('should be cancelled and not stalled when the run was cancelled with every job still queued long after its creation', () => {
		const jobs = [{ name: 'Preflight', status: 'queued', conclusion: null }];
		const result = settle(() =>
			preflightRunState({ ...queuedRun, status: 'completed', conclusion: 'cancelled' }, jobs, 'Preflight', minutesAfterCreation(30)),
		);
		assert.equal(result.value?.state, 'cancelled');
	});

	test('should be pending and never stalled when the run has no readable creation time', () => {
		const jobs = [{ name: 'Preflight', status: 'queued', conclusion: null }];
		const withoutCreation = { id: 7, status: 'queued', conclusion: null };

		const missing = settle(() => preflightRunState(withoutCreation, jobs, 'Preflight', minutesAfterCreation(60)));
		const unreadable = settle(() => preflightRunState({ ...queuedRun, created_at: 'not-a-date' }, jobs, 'Preflight', minutesAfterCreation(60)));

		assert.equal(missing.value?.state, 'pending');
		assert.equal(unreadable.value?.state, 'pending');
	});

	test('should be stalled when the only job is still requested eleven minutes after the run was created', () => {
		const jobs = [{ name: 'Preflight', status: 'requested' }];
		const result = settle(() => preflightRunState(queuedRun, jobs, 'Preflight', minutesAfterCreation(11)));
		assert.equal(result.value?.state, 'stalled');
	});

	test('should be pending when a requested job sits beside a job that has started', () => {
		const jobs = [
			{ name: 'Lint', status: 'in_progress', conclusion: null },
			{ name: 'Preflight', status: 'requested', conclusion: null },
		];
		const result = settle(() => preflightRunState({ ...queuedRun, status: 'in_progress' }, jobs, 'Preflight', minutesAfterCreation(30)));
		assert.equal(result.value?.state, 'pending');
	});

	test('should be stalled for a run still in progress whose jobs have none started ten minutes after its creation', () => {
		const jobs = [{ name: 'Preflight', status: 'waiting', conclusion: null }];
		const result = settle(() => preflightRunState({ ...queuedRun, status: 'in_progress' }, jobs, 'Preflight', minutesAfterCreation(15)));
		assert.equal(result.value?.state, 'stalled');
	});
});

describe('testsRunState', () => {
	test('should be missing when no run has the workflow name', () => {
		const result = settle(() => testsRunState([{ id: 1, name: 'Preflight', status: 'completed', conclusion: 'success' }], 'Tests'));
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

describe('main', () => {
	const run = { id: 77, name: 'Preflight', head_sha: 's', created_at: '2026-11-11T10:00:30Z', status: 'in_progress', conclusion: null };

	function scriptedGh({ listing, jobsResponses }) {
		const calls = [];
		let jobsCalls = 0;
		return {
			calls,
			exec: (...args) => {
				const text = argsText(args);
				calls.push(text);
				if (/\/jobs/.test(text)) {
					const response = jobsResponses[Math.min(jobsCalls, jobsResponses.length - 1)];
					jobsCalls += 1;
					return JSON.stringify(response);
				}
				if (/actions\/runs\/\d+/.test(text)) {
					return JSON.stringify(run);
				}
				return JSON.stringify(listing);
			},
		};
	}

	test('should print exactly one JSON line with the result job when the preflight result job completes on the second poll', async () => {
		const gh = scriptedGh({
			listing: { total_count: 1, workflow_runs: [run] },
			jobsResponses: [
				{ jobs: [{ name: 'Preflight', status: 'queued', conclusion: null }] },
				{ jobs: [{ name: 'Preflight', status: 'completed', conclusion: 'failure' }] },
			],
		});
		const clock = fakeClock(Date.parse('2026-11-11T10:00:10Z'));
		const stdout = stream();
		const stderr = stream();
		const result = await settleAsync(() => main(PREFLIGHT_ARGV, { exec: gh.exec, sleep: clock.sleep, now: clock.now, stdout, stderr }));
		assert.equal(result.value, 0);
		const lines = outputLines(stdout.text());
		assert.equal(lines.length, 1);
		const line = JSON.parse(lines[0]);
		assert.equal(line.outcome, 'completed');
		assert.equal(line.runId, 77);
		assert.equal(line.resultJob?.conclusion, 'failure');
	});

	test('should print exactly one not-found JSON line when the dispatched run never appears', async () => {
		const gh = scriptedGh({ listing: { total_count: 0, workflow_runs: [] }, jobsResponses: [{ jobs: [] }] });
		const clock = fakeClock(Date.parse('2026-11-11T10:00:10Z'));
		const stdout = stream();
		const stderr = stream();
		const result = await settleAsync(() => main(PREFLIGHT_ARGV, { exec: gh.exec, sleep: clock.sleep, now: clock.now, stdout, stderr }));
		const lines = outputLines(stdout.text());
		assert.equal(lines.length, 1, `received ${JSON.stringify(result)}`);
		assert.equal(JSON.parse(lines[0]).outcome, 'not-found');
		assert.ok(clock.now() - Date.parse('2026-11-11T10:00:10Z') <= 4 * 60_000, `watched for ${clock.now()} ms`);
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

	test('should print one cancelled JSON line when the dispatched preflight run is cancelled', async () => {
		const run = { id: 77, name: 'Preflight', head_sha: 's', created_at: '2026-11-11T10:00:30Z', status: 'in_progress', conclusion: null };
		const cancelled = { ...run, status: 'completed', conclusion: 'cancelled' };
		const gh = routedExec([
			[/\/jobs/, [{ jobs: [{ name: 'Preflight', status: 'queued', conclusion: null }] }]],
			[/actions\/runs\/77/, [run, cancelled]],
			[/actions\/workflows\/preflight\.yml\/runs/, [{ workflow_runs: [run] }]],
		]);
		const result = await watch(PREFLIGHT_ARGV, gh);
		assert.equal(result.code, 0);
		assert.equal(result.stdout.chunks.length, 1);
		const line = JSON.parse(result.lines[0]);
		assert.equal(line.outcome, 'cancelled');
		assert.equal(line.runId, 77);
		assert.equal(line.resultJob, undefined);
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

	test('should print one deadline line with the run when the dispatched preflight run is found but never finishes', async () => {
		const run = { id: 77, name: 'Preflight', head_sha: 's', created_at: '2026-11-11T10:00:30Z', status: 'in_progress', conclusion: null };
		const gh = routedExec([
			[/\/jobs/, [{ jobs: [{ name: 'Preflight', status: 'queued', conclusion: null }] }]],
			[/actions\/runs\/77/, [run]],
			[/actions\/workflows\/preflight\.yml\/runs/, [{ workflow_runs: [run] }]],
		]);
		const result = await watch([...PREFLIGHT_ARGV, '--deadline-minutes', '5'], gh);
		assert.equal(result.code, 0);
		assert.equal(result.stdout.chunks.length, 1);
		const line = JSON.parse(result.lines[0]);
		assert.equal(line.outcome, 'deadline');
		assert.equal(line.runId, 77);
		assert.ok(result.elapsedMs >= 5 * 60_000 && result.elapsedMs <= 6 * 60_000, `watched for ${result.elapsedMs} ms`);
	});

	test('should print one stalled JSON line with the run and its reason when no job of the dispatched preflight run starts within ten minutes', async () => {
		const run = { id: 77, name: 'Preflight', head_sha: 's', created_at: '2026-11-11T10:00:30Z', status: 'queued', conclusion: null };
		const gh = routedExec([
			[
				/\/jobs/,
				[
					{
						jobs: [
							{ name: 'Lint', status: 'queued', conclusion: null },
							{ name: 'Preflight', status: 'queued', conclusion: null },
						],
					},
				],
			],
			[/actions\/runs\/77/, [run]],
			[/actions\/workflows\/preflight\.yml\/runs/, [{ workflow_runs: [run] }]],
		]);
		const result = await watch(PREFLIGHT_ARGV, gh);
		assert.equal(result.code, 0);
		assert.equal(result.stdout.chunks.length, 1);
		const line = JSON.parse(result.lines[0]);
		assert.equal(line.outcome, 'stalled');
		assert.equal(line.kind, 'preflight');
		assert.equal(line.runId, 77);
		assert.equal(line.created_at, '2026-11-11T10:00:30Z');
		assert.equal(line.reason, 'no job of the run started within 10 minutes');
		assert.ok(Number.isInteger(line.polls) && line.polls > 1, `received polls ${line.polls}`);
		assert.ok(Number.isFinite(line.elapsedMinutes), `received elapsedMinutes ${line.elapsedMinutes}`);
		const sinceCreation = START + result.elapsedMs - Date.parse('2026-11-11T10:00:30Z');
		assert.ok(sinceCreation >= 10 * 60_000 && sinceCreation <= 11 * 60_000, `stalled ${sinceCreation} ms after the run was created`);
	});

	test('should print one stalled JSON line when the dispatched preflight run still has no job ten minutes after its creation', async () => {
		const run = { id: 77, name: 'Preflight', head_sha: 's', created_at: '2026-11-11T10:00:30Z', status: 'queued', conclusion: null };
		const gh = routedExec([
			[/\/jobs/, [{ jobs: [] }]],
			[/actions\/runs\/77/, [run]],
			[/actions\/workflows\/preflight\.yml\/runs/, [{ workflow_runs: [run] }]],
		]);
		const result = await watch(PREFLIGHT_ARGV, gh);
		assert.equal(result.code, 0);
		assert.equal(result.lines.length, 1);
		assert.equal(JSON.parse(result.lines[0]).outcome, 'stalled');
	});

	test('should print one stalled JSON line when every job of the dispatched preflight run stays requested for ten minutes', async () => {
		const run = { id: 77, name: 'Preflight', head_sha: 's', created_at: '2026-11-11T10:00:30Z', status: 'queued', conclusion: null };
		const gh = routedExec([
			[
				/\/jobs/,
				[
					{
						jobs: [
							{ name: 'Lint', status: 'requested', conclusion: null },
							{ name: 'Preflight', status: 'requested', conclusion: null },
						],
					},
				],
			],
			[/actions\/runs\/77/, [run]],
			[/actions\/workflows\/preflight\.yml\/runs/, [{ workflow_runs: [run] }]],
		]);
		const result = await watch(PREFLIGHT_ARGV, gh);
		assert.equal(result.code, 0);
		assert.equal(result.lines.length, 1);
		const line = JSON.parse(result.lines[0]);
		assert.equal(line.outcome, 'stalled');
		assert.equal(line.reason, 'no job of the run started within 10 minutes');
		const sinceCreation = START + result.elapsedMs - Date.parse('2026-11-11T10:00:30Z');
		assert.ok(sinceCreation >= 10 * 60_000 && sinceCreation <= 11 * 60_000, `stalled ${sinceCreation} ms after the run was created`);
	});

	test('should never report a stall but the deadline when one job of the dispatched preflight run has started', async () => {
		const run = { id: 77, name: 'Preflight', head_sha: 's', created_at: '2026-11-11T10:00:30Z', status: 'in_progress', conclusion: null };
		const gh = routedExec([
			[
				/\/jobs/,
				[
					{
						jobs: [
							{ name: 'Lint', status: 'in_progress', conclusion: null },
							{ name: 'Preflight', status: 'queued', conclusion: null },
						],
					},
				],
			],
			[/actions\/runs\/77/, [run]],
			[/actions\/workflows\/preflight\.yml\/runs/, [{ workflow_runs: [run] }]],
		]);
		const result = await watch([...PREFLIGHT_ARGV, '--deadline-minutes', '20'], gh);
		assert.equal(result.code, 0);
		assert.equal(result.stdout.chunks.length, 1);
		const line = JSON.parse(result.lines[0]);
		assert.equal(line.outcome, 'deadline');
		assert.ok(result.elapsedMs >= 20 * 60_000, `watched for ${result.elapsedMs} ms`);
	});
});

describe('parseWatchArgs validation', () => {
	const invalid = [
		['an unknown flag', [...PREFLIGHT_ARGV, '--foo', 'x']],
		['a flag without a value at the end', ['tests', '--repo', 'o/r', '--sha']],
		['a flag followed by another flag', ['tests', '--sha', '--repo', 'o/r']],
		['a zero deadline', ['tests', '--repo', 'o/r', '--sha', 's', '--deadline-minutes', '0']],
		['a negative deadline', ['tests', '--repo', 'o/r', '--sha', 's', '--deadline-minutes', '-5']],
		['a non-numeric deadline', ['tests', '--repo', 'o/r', '--sha', 's', '--deadline-minutes', 'abc']],
		['a non-numeric interval', ['tests', '--repo', 'o/r', '--sha', 's', '--interval-seconds', 'NaN']],
		['an unparsable dispatch time', ['preflight', '--repo', 'o/r', '--branch', 'b', '--sha', 's', '--dispatched-at', 'not-a-date']],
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
