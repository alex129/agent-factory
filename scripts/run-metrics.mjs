import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const SCHEMA_VERSION = 1;
const PHASES = ['plan', 'implement', 'verify', 'review', 'curate', 'deliver', 'ci'];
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
const USAGE = 'usage: node scripts/harness/run-metrics.mjs [--json]';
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
	if (run?.v !== SCHEMA_VERSION) {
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
	return {
		runs: runs.length,
		resumed: runs.filter((run) => run.resumed === true).length,
		phases: Object.fromEntries(PHASES.map((phase) => [phase, phaseStats(observedDurations(runs, phase))])),
	};
}

function observedDurations(runs, phase) {
	return runs.map((run) => phaseDuration(run.phases?.[phase])).filter((duration) => duration !== null);
}

function phaseDuration(span) {
	if (!span?.start || !span?.end) return null;
	const duration = Date.parse(span.end) - Date.parse(span.start);
	return Number.isFinite(duration) && duration >= 0 ? duration : null;
}

function phaseStats(durations) {
	if (durations.length === 0) return { count: 0, median: null, p90: null };
	const sorted = [...durations].sort((left, right) => left - right);
	return { count: sorted.length, median: median(sorted), p90: nearestRankP90(sorted) };
}

function median(sorted) {
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function nearestRankP90(sorted) {
	return sorted[Math.ceil((P90_NUMERATOR * sorted.length) / P90_DENOMINATOR) - 1];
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

function groupTable(title, group) {
	const rows = PHASES.map((phase) => {
		const { count, median: middle, p90 } = group.phases[phase];
		return `| ${phase} | ${count} | ${formatDuration(middle)} | ${formatDuration(p90)} |`;
	});
	return [`## ${title} — ${group.runs} runs, ${group.resumed} resumed`, '| phase | count | median | p90 |', '|---|---|---|---|', ...rows].join('\n');
}

function formatTables(summary) {
	const sections = [
		groupTable('total', summary.total),
		...Object.entries(summary.byLane).map(([lane, group]) => groupTable(`lane ${lane}`, group)),
		...Object.entries(summary.bySize).map(([size, group]) => groupTable(`size ${size}`, group)),
	];
	return `${sections.join('\n\n')}\n`;
}

export function main(argv, { fetchPullRequests = fetchPullRequestsFromGitHub, stdout = process.stdout, stderr = process.stderr } = {}) {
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
