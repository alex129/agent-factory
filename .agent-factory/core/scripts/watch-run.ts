import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { COMMAND_MAX_BUFFER } from './diff-size.ts';
import { loadRepositoryBinding, resolveProjectKey } from './project-binding.ts';
import { SERVER_ERROR } from './retry.ts';

const TESTS_KIND = 'tests';
const KINDS = [TESTS_KIND];
const DEFAULT_DEADLINE_MINUTES: Record<string, number> = { [TESTS_KIND]: 45 };
const NOT_FOUND_MINUTES: Record<string, number> = { [TESTS_KIND]: 5 };
const REQUIRED_OPTIONS: Record<string, string[]> = { [TESTS_KIND]: ['repo', 'sha'] };
const DEFAULT_INTERVAL_SECONDS = 60;
const OPTION_KEYS: Record<string, string> = {
	'--repo': 'repo',
	'--sha': 'sha',
	'--deadline-minutes': 'deadlineMinutes',
	'--interval-seconds': 'intervalSeconds',
};
const COMPLETED_STATUS = 'completed';
const TESTS_LISTING_SIZE = 20;
const API_RETRIES = 3;
const API_PAUSE_MS = 30_000;
const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60_000;
const EXIT_OUTCOME = 0;
const EXIT_API_ERROR = 1;
const EXIT_USAGE = 2;
const USAGE = ['Usage:', '  watch-run.mjs tests --repo <owner/repo> --sha <sha> [--deadline-minutes <n>] [--interval-seconds <n>]'].join('\n');

type ApiRun = {
	id: number;
	name?: string;
	status?: string;
	conclusion?: string | null;
	html_url?: string | null;
	head_sha?: string | null;
	created_at?: string | null;
	run_attempt?: number | null;
	run_started_at?: string;
	started_at?: string | null;
	completed_at?: string | null;
};

type RunState = { state: string; run?: ApiRun };

type Sleep = (ms: number) => unknown;

type Retry = { exec: (args: string[]) => unknown; sleep: Sleep; retries?: number; pauseMs?: number };

type Watch<Value> = Pick<Context, 'sleep' | 'now' | 'intervalMs'> & {
	poll: () => Promise<{ done: boolean; value?: Value }>;
	deadlineMs: number;
};

type Options = ReturnType<typeof parseWatchArgs>;

type Context = {
	retry: Retry;
	sleep: Sleep;
	now: () => number;
	intervalMs: number;
	elapsedMs: () => number;
	remainingMs: () => number;
};

type Result = { outcome: string; polls?: number; reason?: string; run?: ApiRun; gate?: unknown };

type Dependencies = {
	exec?: Retry['exec'];
	sleep?: Sleep;
	now?: () => number;
	loadBinding?: () => unknown;
	stdout?: { write: (text: string) => unknown };
	stderr?: { write: (text: string) => unknown };
};

export class WatchUsageError extends Error {}

function readOptions(rest: string[]): Record<string, string> {
	const options: Record<string, string> = {};
	for (let index = 0; index < rest.length; index += 2) {
		const key = OPTION_KEYS[rest[index]];
		if (key === undefined) throw new WatchUsageError(`unknown argument: ${rest[index]}`);
		const value = rest[index + 1];
		if (value === undefined || value.startsWith('--')) throw new WatchUsageError(`${rest[index]} needs a value`);
		options[key] = value;
	}
	return options;
}

function positiveNumber(options: Record<string, string>, key: string, fallback: number): number {
	if (options[key] === undefined) return fallback;
	const value = Number(options[key]);
	if (!Number.isFinite(value) || value <= 0) throw new WatchUsageError(`${key} must be a positive number`);
	return value;
}

export function parseWatchArgs(argv: string[]) {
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

export function testsRunState(runs: ApiRun[], workflowName: string): RunState {
	const run = runs.find((candidate) => candidate.name === workflowName);
	if (run === undefined) return { state: 'missing' };
	if (run.status === COMPLETED_STATUS) return { state: 'completed', run };
	return { state: 'pending', run };
}

export async function watchUntil<Value>({ poll, deadlineMs, intervalMs, sleep, now }: Watch<Value>) {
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

type CommandError = { stderr?: unknown; message?: unknown } | null | undefined;

function isServerError(error: unknown): boolean {
	const failure = error as CommandError;
	return SERVER_ERROR.test(String(failure?.stderr ?? '')) || SERVER_ERROR.test(String(failure?.message ?? ''));
}

export async function ghApiWithRetry(path: string, { exec, sleep, retries = API_RETRIES, pauseMs = API_PAUSE_MS }: Retry) {
	for (let attempt = 0; ; attempt += 1) {
		try {
			return JSON.parse((await exec(['api', path])) as string);
		} catch (error) {
			if (attempt >= retries || !isServerError(error)) throw error;
			await sleep(pauseMs);
		}
	}
}

function ghCommand(args: string[]): string {
	return execFileSync('gh', args, { encoding: 'utf8', maxBuffer: COMMAND_MAX_BUFFER, stdio: ['ignore', 'pipe', 'pipe'] });
}

function sleepFor(ms: number) {
	return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

function ciNames(binding: unknown) {
	return {
		testsWorkflowName: resolveProjectKey(binding, 'ci.names.tests'),
		gateName: resolveProjectKey(binding, 'ci.names.gate'),
	};
}

function runFields(run: ApiRun | null | undefined) {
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

function isCheckOfRun(checkRun: ApiRun, runId: number): boolean {
	return String(checkRun.html_url ?? '').includes(`/actions/runs/${runId}/`);
}

function completionRank(checkRun: ApiRun): number {
	const completedAt = Date.parse(checkRun.completed_at ?? '');
	return Number.isNaN(completedAt) ? Number.NEGATIVE_INFINITY : completedAt;
}

function isLaterCheck(candidate: ApiRun, current: ApiRun): boolean {
	const candidateRank = completionRank(candidate);
	const currentRank = completionRank(current);
	if (candidateRank !== currentRank) return candidateRank > currentRank;
	return Number(candidate.id) > Number(current.id);
}

function latestGateCheck(checkRuns: ApiRun[], runId: number): ApiRun | undefined {
	const ofRun = checkRuns.filter((checkRun) => isCheckOfRun(checkRun, runId));
	const scoped = ofRun.length > 0 ? ofRun : checkRuns;
	const completed = scoped.filter((checkRun) => checkRun.status === COMPLETED_STATUS);
	const candidates = completed.length > 0 ? completed : scoped;
	if (candidates.length === 0) return undefined;
	return candidates.reduce((latest, checkRun) => (isLaterCheck(checkRun, latest) ? checkRun : latest));
}

function gateFields(checkRun: ApiRun | undefined) {
	if (checkRun === undefined) return null;
	return { id: checkRun.id, status: checkRun.status, conclusion: checkRun.conclusion ?? null, html_url: checkRun.html_url ?? null };
}

function hasFinishedGate(checkRuns: ApiRun[], run: ApiRun): boolean {
	const attemptStart = Date.parse(run.run_started_at ?? '');
	return checkRuns.some(
		(checkRun) => isCheckOfRun(checkRun, run.id) && checkRun.status === COMPLETED_STATUS && Date.parse(checkRun.started_at ?? '') >= attemptStart,
	);
}

async function watchTests(options: Options, names: ReturnType<typeof ciNames>, context: Context): Promise<Result> {
	const api = (path: string) => ghApiWithRetry(`repos/${options.repo}/${path}`, context.retry);
	const listing = `actions/runs?head_sha=${options.sha}&per_page=${TESTS_LISTING_SIZE}`;
	const notFoundMs = Math.min(NOT_FOUND_MINUTES[TESTS_KIND], options.deadlineMinutes) * MS_PER_MINUTE;
	let latest: RunState = { state: 'missing' };
	const gateListing = `commits/${options.sha}/check-runs?check_name=${encodeURIComponent(names.gateName)}&filter=all`;
	const watch = await watchUntil({
		poll: async () => {
			latest = testsRunState((await api(listing)).workflow_runs ?? [], names.testsWorkflowName);
			const missingTooLong = latest.state === 'missing' && context.elapsedMs() >= notFoundMs;
			const gateDone =
				latest.state === 'pending' &&
				latest.run?.run_started_at !== undefined &&
				hasFinishedGate((await api(gateListing)).check_runs ?? [], latest.run);
			return { done: latest.state === 'completed' || gateDone || missingTooLong, value: latest };
		},
		deadlineMs: context.remainingMs(),
		intervalMs: context.intervalMs,
		sleep: context.sleep,
		now: context.now,
	});
	const { run, state } = latest;
	if (state === 'missing' || run === undefined)
		return { outcome: 'not-found', polls: watch.polls, reason: `no ${names.testsWorkflowName} run of the sha appeared` };
	if (watch.outcome === 'deadline')
		return { outcome: 'deadline', run, polls: watch.polls, reason: 'the run did not complete before the watch deadline' };
	const checks = await api(gateListing);
	return { outcome: 'completed', run, polls: watch.polls, gate: gateFields(latestGateCheck(checks.check_runs ?? [], run.id)) };
}

function roundedMinutes(ms: number): number {
	return Math.round((ms / MS_PER_MINUTE) * 10) / 10;
}

function resultLine(options: Options, result: Result, elapsedMs: number): string {
	const { run, ...rest } = result;
	return `${JSON.stringify({ kind: options.kind, ...rest, ...runFields(run), elapsedMinutes: roundedMinutes(elapsedMs) })}\n`;
}

export async function main(
	argv: string[],
	{
		exec = ghCommand,
		sleep = sleepFor,
		now = Date.now,
		loadBinding = loadRepositoryBinding,
		stdout = process.stdout,
		stderr = process.stderr,
	}: Dependencies = {},
): Promise<number> {
	let options: Options;
	try {
		options = parseWatchArgs(argv);
	} catch (error) {
		if (!(error instanceof WatchUsageError)) throw error;
		stderr.write(`watch-run: ${error.message}\n${USAGE}\n`);
		return EXIT_USAGE;
	}
	const startedAt = now();
	const deadlineMs = options.deadlineMinutes * MS_PER_MINUTE;
	const context: Context = {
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
		const failure = error as CommandError;
		const reason = String(failure?.stderr ?? '').trim() || String(failure?.message ?? error);
		stdout.write(resultLine(options, { outcome: 'error', reason }, context.elapsedMs()));
		return EXIT_API_ERROR;
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	process.exitCode = await main(process.argv.slice(2));
}
