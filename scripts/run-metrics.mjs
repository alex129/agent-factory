import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { ASK_EVENT, DONE_EVENT, parseApprovalRecords, sameToolCall } from '../../harness/hooks/lib/approval-log.mjs';

const SCHEMA_VERSIONS = [1, 2];
const V2_SCHEMA_VERSION = 2;
const PHASES = ['plan', 'implement', 'verify', 'review', 'curate', 'deliver', 'ci'];
const ROUND_KINDS = ['first', 'fix', 'polish', 'leftover', 'guardrails', 'post-approval'];
const QUALITY_SIGNALS = {
	critical: (run) => sumOverRounds(run, 'critical'),
	warning: (run) => sumOverRounds(run, 'warning'),
	confirmedCritical: (run) => sumOverRounds(run, 'confirmedCritical'),
	ciFixRounds: (run) => numberOrZero(run.quality?.ciFixRounds),
	preflightRounds: (run) => numberOrZero(run.quality?.preflightRounds),
	approvals: (run) => numberOrZero(run.approvals?.count),
	approvalWaitMinutes: (run) => numberOrZero(run.approvals?.waitMinutes),
};
const ONE_DECIMAL_FACTOR = 10;
const APPROVALS_COMMAND = 'approvals';
const MISSING_FILE_CODE = 'ENOENT';
const UNKNOWN_SIZE = 'unknown';
const RUN_METRICS_COMMENT = /<!-- run-metrics (.*) -->/g;
const P90_NUMERATOR = 9;
const P90_DENOMINATOR = 10;
const MINUTE_MS = 60_000;
const EMPTY_CELL = '—';
const JSON_FLAG = '--json';
const EXIT_OK = 0;
const EXIT_FAILURE = 1;
const EXIT_USAGE = 2;
const USAGE = ['usage: node scripts/harness/run-metrics.mjs [--json]', '       node scripts/harness/run-metrics.mjs approvals <file>'].join('\n');
const PULLS_PER_PAGE = 100;
const FIRST_PAGE = 1;
const PULLS_ENDPOINT = `repos/{owner}/{repo}/pulls?state=all&per_page=${PULLS_PER_PAGE}`;
const PULL_FIELDS = '.[] | {number, body}';
const GH_MAX_BUFFER = 256 * 1024 * 1024;

export class RunMetricsError extends Error {}

export function parseRunMetrics(body) {
	const match = typeof body === 'string' ? ([...body.matchAll(RUN_METRICS_COMMENT)].at(-1) ?? null) : null;
	if (!match) return null;
	const run = parseJson(match[1]);
	if (!SCHEMA_VERSIONS.includes(run?.v)) {
		throw new RunMetricsError(`unknown run-metrics schema version ${JSON.stringify(run?.v)}`);
	}
	return run;
}

function parseJson(text) {
	try {
		return JSON.parse(text);
	} catch (error) {
		throw new RunMetricsError(`run-metrics JSON does not parse: ${error.message}`);
	}
}

export function aggregate(runs) {
	return {
		total: summarize(runs),
		byLane: summarizeBy(runs, (run) => run.lane),
		bySize: summarizeBy(runs, (run) => run.size ?? UNKNOWN_SIZE),
	};
}

function summarizeBy(runs, keyOf) {
	const groups = new Map();
	for (const run of runs) {
		const key = keyOf(run);
		groups.set(key, [...(groups.get(key) ?? []), run]);
	}
	return Object.fromEntries([...groups].map(([key, group]) => [key, summarize(group)]));
}

function summarize(runs) {
	const v2Runs = runs.filter((run) => run.v === V2_SCHEMA_VERSION);
	return {
		runs: runs.length,
		resumed: runs.filter((run) => run.resumed === true).length,
		phases: Object.fromEntries(PHASES.map((phase) => [phase, durationStats(observedDurations(runs, phase))])),
		v2Runs: v2Runs.length,
		rounds: roundStats(v2Runs),
		quality: qualityStats(v2Runs),
	};
}

function observedDurations(runs, phase) {
	return runs.map((run) => spanDuration(run.phases?.[phase])).filter((duration) => duration !== null);
}

function spanDuration(span) {
	if (!span?.start || !span?.end) return null;
	const duration = Date.parse(span.end) - Date.parse(span.start);
	return Number.isFinite(duration) && duration >= 0 ? duration : null;
}

function durationStats(durations) {
	if (durations.length === 0) return { count: 0, median: null, p90: null };
	const sorted = sortedAscending(durations);
	return { count: sorted.length, median: median(sorted), p90: nearestRankP90(sorted) };
}

function sortedAscending(values) {
	return [...values].sort((left, right) => left - right);
}

function median(sorted) {
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function nearestRankP90(sorted) {
	return sorted[Math.ceil((P90_NUMERATOR * sorted.length) / P90_DENOMINATOR) - 1];
}

function roundsOf(run) {
	return Array.isArray(run.rounds) ? run.rounds.filter((round) => round !== null && typeof round === 'object') : [];
}

function roundStats(v2Runs) {
	const rounds = v2Runs.flatMap(roundsOf);
	return Object.fromEntries(
		ROUND_KINDS.map((kind) => {
			const ofKind = rounds.filter((round) => round.kind === kind);
			const { median: middle, p90 } = durationStats(ofKind.map(spanDuration).filter((duration) => duration !== null));
			return [kind, { count: ofKind.length, resumed: ofKind.filter((round) => round.resumed === true).length, median: middle, p90 }];
		}),
	);
}

function numberOrZero(value) {
	return Number.isFinite(value) ? value : 0;
}

function sumOverRounds(run, field) {
	return roundsOf(run).reduce((sum, round) => sum + numberOrZero(round[field]), 0);
}

function qualityStats(v2Runs) {
	return Object.fromEntries(
		Object.entries(QUALITY_SIGNALS).map(([signal, signalOfRun]) => {
			const values = v2Runs.map(signalOfRun);
			const total = values.reduce((sum, value) => sum + value, 0);
			return [signal, { total, median: values.length === 0 ? null : median(sortedAscending(values)) }];
		}),
	);
}

export function summarizeApprovals(text) {
	const records = parseApprovalRecords(text);
	const openAsks = [];
	let count = 0;
	let waitMs = 0;
	for (const record of records) {
		if (record.event === ASK_EVENT) {
			count++;
			openAsks.push(record);
		} else if (record.event === DONE_EVENT) {
			const index = openAsks.findIndex((ask) => sameToolCall(record, ask) && spanDuration({ start: ask.at, end: record.at }) !== null);
			if (index === -1) continue;
			const [ask] = openAsks.splice(index, 1);
			waitMs += spanDuration({ start: ask.at, end: record.at });
		}
	}
	return { count, waitMinutes: roundToOneDecimal(waitMs / MINUTE_MS) };
}

function roundToOneDecimal(value) {
	return Math.round(value * ONE_DECIMAL_FACTOR) / ONE_DECIMAL_FACTOR;
}

function fetchPullRequestPage(page) {
	const output = execFileSync('gh', ['api', `${PULLS_ENDPOINT}&page=${page}`, '--jq', PULL_FIELDS], {
		encoding: 'utf8',
		maxBuffer: GH_MAX_BUFFER,
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	return output
		.split('\n')
		.filter((line) => line.trim() !== '')
		.map((line) => JSON.parse(line));
}

function fetchPullRequestsFromGitHub() {
	const pullRequests = [];
	for (let page = FIRST_PAGE; ; page++) {
		const rows = fetchPullRequestPage(page);
		pullRequests.push(...rows);
		if (rows.length < PULLS_PER_PAGE) return pullRequests;
	}
}

function collectRuns(pullRequests, stderr) {
	const runs = [];
	for (const { number, body } of pullRequests) {
		try {
			const run = parseRunMetrics(body);
			if (run) runs.push(run);
		} catch (error) {
			if (!(error instanceof RunMetricsError)) throw error;
			stderr.write(`run-metrics: skipped PR #${number}: ${error.message}\n`);
		}
	}
	return runs;
}

function formatDuration(milliseconds) {
	return milliseconds === null ? EMPTY_CELL : `${(milliseconds / MINUTE_MS).toFixed(1)} min`;
}

function formatNumber(value) {
	return value === null ? EMPTY_CELL : String(roundToOneDecimal(value));
}

function phaseTable(group) {
	const rows = PHASES.map((phase) => {
		const { count, median: middle, p90 } = group.phases[phase];
		return `| ${phase} | ${count} | ${formatDuration(middle)} | ${formatDuration(p90)} |`;
	});
	return ['| phase | count | median | p90 |', '|---|---|---|---|', ...rows].join('\n');
}

function roundKindTable(group) {
	const rows = ROUND_KINDS.map((kind) => {
		const { count, resumed, median: middle, p90 } = group.rounds[kind];
		return `| ${kind} | ${count} | ${resumed} | ${formatDuration(middle)} | ${formatDuration(p90)} |`;
	});
	return ['| round kind | count | resumed | median | p90 |', '|---|---|---|---|---|', ...rows].join('\n');
}

function qualityTable(group) {
	const rows = Object.keys(QUALITY_SIGNALS).map((signal) => {
		const { total, median: middle } = group.quality[signal];
		return `| ${signal} | ${formatNumber(total)} | ${formatNumber(middle)} |`;
	});
	return ['| signal | total | median per run |', '|---|---|---|', ...rows].join('\n');
}

function groupTable(title, group) {
	return [`## ${title} — ${group.runs} runs, ${group.resumed} resumed\n${phaseTable(group)}`, roundKindTable(group), qualityTable(group)].join(
		'\n\n',
	);
}

function formatTables(summary) {
	const sections = [
		groupTable('total', summary.total),
		...Object.entries(summary.byLane).map(([lane, group]) => groupTable(`lane ${lane}`, group)),
		...Object.entries(summary.bySize).map(([size, group]) => groupTable(`size ${size}`, group)),
	];
	return `${sections.join('\n\n')}\n`;
}

function readApprovalsLog(file) {
	try {
		return readFileSync(file, 'utf8');
	} catch (error) {
		if (error?.code === MISSING_FILE_CODE) return '';
		throw error;
	}
}

function runApprovals(operands, { stdout, stderr }) {
	if (operands.length !== 1) {
		stderr.write(`run-metrics: ${APPROVALS_COMMAND} takes exactly one file\n${USAGE}\n`);
		return EXIT_USAGE;
	}
	let text;
	try {
		text = readApprovalsLog(operands[0]);
	} catch (error) {
		stderr.write(`run-metrics: could not read the approvals log: ${String(error?.message ?? error)}\n`);
		return EXIT_FAILURE;
	}
	stdout.write(`${JSON.stringify(summarizeApprovals(text))}\n`);
	return EXIT_OK;
}

export function main(argv, { fetchPullRequests = fetchPullRequestsFromGitHub, stdout = process.stdout, stderr = process.stderr } = {}) {
	if (argv[0] === APPROVALS_COMMAND) return runApprovals(argv.slice(1), { stdout, stderr });
	const unknown = argv.filter((argument) => argument !== JSON_FLAG);
	if (unknown.length > 0) {
		stderr.write(`run-metrics: unknown argument ${unknown[0]}\n${USAGE}\n`);
		return EXIT_USAGE;
	}
	let pullRequests;
	try {
		pullRequests = fetchPullRequests();
	} catch (error) {
		const detail = error?.stderr ? String(error.stderr).trim() : String(error?.message ?? error);
		stderr.write(`run-metrics: could not read the pull requests: ${detail}\n`);
		return EXIT_FAILURE;
	}
	const summary = aggregate(collectRuns(pullRequests, stderr));
	stdout.write(argv.includes(JSON_FLAG) ? `${JSON.stringify(summary, null, 2)}\n` : formatTables(summary));
	return EXIT_OK;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	process.exitCode = main(process.argv.slice(2));
}
