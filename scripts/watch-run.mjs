import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { COMMAND_MAX_BUFFER } from './diff-size.mjs';
import { loadRepositoryBinding, resolveProjectKey } from './project-binding.mjs';

const TESTS_KIND = 'tests';
const KINDS = [TESTS_KIND];
const DEFAULT_DEADLINE_MINUTES = { [TESTS_KIND]: 45 };
const NOT_FOUND_MINUTES = { [TESTS_KIND]: 5 };
const REQUIRED_OPTIONS = { [TESTS_KIND]: ['repo', 'sha'] };
const DEFAULT_INTERVAL_SECONDS = 60;
const OPTION_KEYS = {
	'--repo': 'repo',
	'--sha': 'sha',
	'--deadline-minutes': 'deadlineMinutes',
	'--interval-seconds': 'intervalSeconds',
};
const COMPLETED_STATUS = 'completed';
const TESTS_LISTING_SIZE = 20;
const API_RETRIES = 3;
const API_PAUSE_MS = 30_000;
const SERVER_ERROR = /HTTP 5\d\d/;
const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60_000;
const EXIT_OUTCOME = 0;
const EXIT_API_ERROR = 1;
const EXIT_USAGE = 2;
const USAGE = ['Usage:', '  watch-run.mjs tests --repo <owner/repo> --sha <sha> [--deadline-minutes <n>] [--interval-seconds <n>]'].join('\n');

export class WatchUsageError extends Error {}

function readOptions(rest) {
	const options = {};
	for (let index = 0; index < rest.length; index += 2) {
		const key = OPTION_KEYS[rest[index]];
		if (key === undefined) throw new WatchUsageError(`unknown argument: ${rest[index]}`);
		const value = rest[index + 1];
		if (value === undefined || value.startsWith('--')) throw new WatchUsageError(`${rest[index]} needs a value`);
		options[key] = value;
	}
	return options;
}

function positiveNumber(options, key, fallback) {
	if (options[key] === undefined) return fallback;
	const value = Number(options[key]);
	if (!Number.isFinite(value) || value <= 0) throw new WatchUsageError(`${key} must be a positive number`);
	return value;
}

export function parseWatchArgs(argv) {
	const [kind, ...rest] = argv;
	if (!KINDS.includes(kind)) throw new WatchUsageError(`unknown kind: ${kind ?? '(none)'}`);
	const options = readOptions(rest);
	const missing = REQUIRED_OPTIONS[kind].filter((key) => options[key] === undefined);
	if (missing.length > 0) throw new WatchUsageError(`${kind} needs ${missing.join(', ')}`);
	return {
		kind,
		repo: options.repo,
		sha: options.sha,
		deadlineMinutes: positiveNumber(options, 'deadlineMinutes', DEFAULT_DEADLINE_MINUTES[kind]),
		intervalSeconds: positiveNumber(options, 'intervalSeconds', DEFAULT_INTERVAL_SECONDS),
	};
}

export function testsRunState(runs, workflowName) {
	const run = runs.find((candidate) => candidate.name === workflowName);
	if (run === undefined) return { state: 'missing' };
	if (run.status === COMPLETED_STATUS) return { state: 'completed', run };
	return { state: 'pending', run };
}

export async function watchUntil({ poll, deadlineMs, intervalMs, sleep, now }) {
	const startedAt = now();
	let polls = 0;
	while (true) {
		polls += 1;
		const answer = await poll();
		if (answer.done) return { outcome: 'done', value: answer.value, polls };
		if (now() - startedAt >= deadlineMs) return { outcome: 'deadline', polls };
		await sleep(intervalMs);
	}
}

function isServerError(error) {
	return SERVER_ERROR.test(String(error?.stderr ?? '')) || SERVER_ERROR.test(String(error?.message ?? ''));
}

export async function ghApiWithRetry(path, { exec, sleep, retries = API_RETRIES, pauseMs = API_PAUSE_MS }) {
	for (let attempt = 0; ; attempt += 1) {
		try {
			return JSON.parse(await exec(['api', path]));
		} catch (error) {
			if (attempt >= retries || !isServerError(error)) throw error;
			await sleep(pauseMs);
		}
	}
}

function ghCommand(args) {
	return execFileSync('gh', args, { encoding: 'utf8', maxBuffer: COMMAND_MAX_BUFFER, stdio: ['ignore', 'pipe', 'pipe'] });
}

function sleepFor(ms) {
	return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

function ciNames(binding) {
	return {
		testsWorkflowName: resolveProjectKey(binding, 'ci.names.tests'),
		gateName: resolveProjectKey(binding, 'ci.names.gate'),
	};
}

function runFields(run) {
	if (run === undefined || run === null) return {};
	return {
		runId: run.id,
		url: run.html_url ?? null,
		status: run.status ?? null,
		conclusion: run.conclusion ?? null,
		head_sha: run.head_sha ?? null,
		created_at: run.created_at ?? null,
		run_attempt: run.run_attempt ?? null,
	};
}

function isCheckOfRun(checkRun, runId) {
	return String(checkRun.html_url ?? '').includes(`/actions/runs/${runId}/`);
}

function completionRank(checkRun) {
	const completedAt = Date.parse(checkRun.completed_at ?? '');
	return Number.isNaN(completedAt) ? Number.NEGATIVE_INFINITY : completedAt;
}

function isLaterCheck(candidate, current) {
	const candidateRank = completionRank(candidate);
	const currentRank = completionRank(current);
	if (candidateRank !== currentRank) return candidateRank > currentRank;
	return Number(candidate.id) > Number(current.id);
}

function latestGateCheck(checkRuns, runId) {
	const ofRun = checkRuns.filter((checkRun) => isCheckOfRun(checkRun, runId));
	const scoped = ofRun.length > 0 ? ofRun : checkRuns;
	const completed = scoped.filter((checkRun) => checkRun.status === COMPLETED_STATUS);
	const candidates = completed.length > 0 ? completed : scoped;
	if (candidates.length === 0) return undefined;
	return candidates.reduce((latest, checkRun) => (isLaterCheck(checkRun, latest) ? checkRun : latest));
}

function gateFields(checkRun) {
	if (checkRun === undefined) return null;
	return { id: checkRun.id, status: checkRun.status, conclusion: checkRun.conclusion ?? null, html_url: checkRun.html_url ?? null };
}

function hasFinishedGate(checkRuns, run) {
	const attemptStart = Date.parse(run.run_started_at);
	return checkRuns.some(
		(checkRun) => isCheckOfRun(checkRun, run.id) && checkRun.status === COMPLETED_STATUS && Date.parse(checkRun.started_at ?? '') >= attemptStart,
	);
}

async function watchTests(options, names, context) {
	const api = (path) => ghApiWithRetry(`repos/${options.repo}/${path}`, context.retry);
	const listing = `actions/runs?head_sha=${options.sha}&per_page=${TESTS_LISTING_SIZE}`;
	const notFoundMs = Math.min(NOT_FOUND_MINUTES[TESTS_KIND], options.deadlineMinutes) * MS_PER_MINUTE;
	let latest = { state: 'missing' };
	const gateListing = `commits/${options.sha}/check-runs?check_name=${encodeURIComponent(names.gateName)}&filter=all`;
	const watch = await watchUntil({
		poll: async () => {
			latest = testsRunState((await api(listing)).workflow_runs ?? [], names.testsWorkflowName);
			const missingTooLong = latest.state === 'missing' && context.elapsedMs() >= notFoundMs;
			const gateDone =
				latest.state === 'pending' &&
				latest.run.run_started_at !== undefined &&
				hasFinishedGate((await api(gateListing)).check_runs ?? [], latest.run);
			return { done: latest.state === 'completed' || gateDone || missingTooLong, value: latest };
		},
		deadlineMs: context.remainingMs(),
		intervalMs: context.intervalMs,
		sleep: context.sleep,
		now: context.now,
	});
	if (latest.state === 'missing')
		return { outcome: 'not-found', polls: watch.polls, reason: `no ${names.testsWorkflowName} run of the sha appeared` };
	if (watch.outcome === 'deadline')
		return { outcome: 'deadline', run: latest.run, polls: watch.polls, reason: 'the run did not complete before the watch deadline' };
	const checks = await api(gateListing);
	return { outcome: 'completed', run: latest.run, polls: watch.polls, gate: gateFields(latestGateCheck(checks.check_runs ?? [], latest.run.id)) };
}

function roundedMinutes(ms) {
	return Math.round((ms / MS_PER_MINUTE) * 10) / 10;
}

function resultLine(options, result, elapsedMs) {
	const { run, ...rest } = result;
	return `${JSON.stringify({ kind: options.kind, ...rest, ...runFields(run), elapsedMinutes: roundedMinutes(elapsedMs) })}\n`;
}

export async function main(
	argv,
	{ exec = ghCommand, sleep = sleepFor, now = Date.now, loadBinding = loadRepositoryBinding, stdout = process.stdout, stderr = process.stderr } = {},
) {
	let options;
	try {
		options = parseWatchArgs(argv);
	} catch (error) {
		if (!(error instanceof WatchUsageError)) throw error;
		stderr.write(`watch-run: ${error.message}\n${USAGE}\n`);
		return EXIT_USAGE;
	}
	const startedAt = now();
	const deadlineMs = options.deadlineMinutes * MS_PER_MINUTE;
	const context = {
		retry: { exec, sleep, retries: API_RETRIES, pauseMs: API_PAUSE_MS },
		sleep,
		now,
		intervalMs: options.intervalSeconds * MS_PER_SECOND,
		elapsedMs: () => now() - startedAt,
		remainingMs: () => Math.max(0, deadlineMs - (now() - startedAt)),
	};
	try {
		const names = ciNames(loadBinding());
		const result = await watchTests(options, names, context);
		stdout.write(resultLine(options, result, context.elapsedMs()));
		return EXIT_OUTCOME;
	} catch (error) {
		const reason = String(error?.stderr ?? '').trim() || String(error?.message ?? error);
		stdout.write(resultLine(options, { outcome: 'error', reason }, context.elapsedMs()));
		return EXIT_API_ERROR;
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	process.exitCode = await main(process.argv.slice(2));
}
