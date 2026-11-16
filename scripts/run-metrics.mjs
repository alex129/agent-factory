import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { APPROVALS_LOG_NAME } from '../hooks/lib/approval-log.mjs';
import { parseJsonLines } from '../hooks/lib/json-lines.mjs';
import { USAGE_LOG_NAME } from '../hooks/lib/usage-log.mjs';
import { branchDiffSize, COMMAND_MAX_BUFFER, worktreeDiffSize } from './diff-size.mjs';
import { loadRepositoryBinding, resolveProjectKey } from './project-binding.mjs';
import { resolveProjectRoot } from './project-root.mjs';
import { summarizeApprovals } from './run-metrics-approvals.mjs';
import {
	agentContextUsage,
	buildRunMetricsBlock,
	harnessVersionAtGit,
	isHarnessVersion,
	lookedUpHarnessVersion,
	POST_MERGE_REASON_KEY,
	renderRunMetricsComment,
} from './run-metrics-block.mjs';
import { budgetThreshold, isOverBudget, repositoryCostBudget } from './run-metrics-budget.mjs';
import { postMergeBugsLine, postMergeBugsPrefix, qualitySignalsPrefix, renderMetricsSection } from './run-metrics-section.mjs';
import { MINUTE_MS, roundToOneDecimal, spanDuration } from './run-metrics-time.mjs';
import {
	bucketCost,
	bucketTotal,
	collectRunEvents,
	costsOfRun,
	EMPTY_CELL,
	formatCachePercent,
	formatDollars,
	isTokenBucket,
	numberOrZero,
	PHASES,
	priceOf,
	renderTokensTable,
	repositoryMetricsLabels,
	summarizeCollectedRun,
} from './run-metrics-tokens.mjs';

const SCHEMA_VERSIONS = [1, 2, 3, 4];
const ROUND_SCHEMA_VERSIONS = [2, 3, 4];
const TOKENS_SCHEMA_VERSIONS = [3, 4];
const HARNESS_VERSION_FALLBACK_SCHEMA_VERSIONS = [4];
const ROUND_KINDS = ['first', 'fix', 'polish', 'leftover', 'guardrails', 'post-approval'];
const QUALITY_SIGNALS = {
	critical: (run) => sumOverRounds(run, 'critical'),
	warning: (run) => sumOverRounds(run, 'warning'),
	confirmedCritical: (run) => sumOverRounds(run, 'confirmedCritical'),
	ciFixRounds: (run) => numberOrZero(run.quality?.ciFixRounds),
	preflightRounds: (run) => numberOrZero(run.quality?.preflightRounds),
	approvals: (run) => numberOrZero(run.approvals?.count),
	approvalWaitMinutes: (run) => numberOrZero(run.approvals?.waitMinutes),
	preflightStalls: (run) => numberOrZero(run.quality?.preflightStalls),
};
const TWO_DECIMALS_FACTOR = 100;
const IDLE_SHARE_DENOMINATOR = 2;
const UNKNOWN_HARNESS_VERSION = 'unknown';
const DEFAULT_PRICES_FILE = join(dirname(fileURLToPath(import.meta.url)), 'model-prices.json');
const REPORTED_WORKFLOWS = [
	{ label: 'Preflight', nameKey: 'ci.names.preflight' },
	{ label: 'CI', nameKey: 'ci.names.tests' },
];
const APPROVALS_COMMAND = 'approvals';
const BLOCK_COMMAND = 'block';
const SECTION_COMMAND = 'section';
const PRICES_FLAG = '--prices';
const COMPARE_FLAG = '--compare';
const COMPARED_VERSIONS = 2;
const COMPARED_SIZES = ['S', 'M'];
const ALL_SIZES = 'all';
const IMPLEMENTER_ROLE = 'implementer';
const TEST_WRITER_ROLE = 'test-writer';
const MISSING_FILE_CODE = 'ENOENT';
const UNKNOWN_SIZE = 'unknown';
const RUN_METRICS_COMMENT = /<!-- run-metrics (.*) -->/g;
const P90_NUMERATOR = 9;
const P90_DENOMINATOR = 10;
const JSON_FLAG = '--json';
const EXIT_OK = 0;
const EXIT_FAILURE = 1;
const EXIT_USAGE = 2;
const TOKENS_COMMAND = 'tokens';
const DIFF_COMMAND = 'diff';
const CODEX_FLAG = '--codex';
const TABLE_FLAG = '--table';
const BASE_FLAG = '--base';
const WORKTREE_FLAG = '--worktree';
const TOKENS_FLAGS = [CODEX_FLAG, TABLE_FLAG];
const FLAG_PREFIX = '--';
const TOKENS_OPERANDS = 2;
const BLOCK_OPERANDS = 2;
const CONTEXT_COMMAND = 'context';
const CONTEXT_OPERANDS = 2;
const THRESHOLD_FLAG = '--threshold';
const DEFAULT_CONTEXT_THRESHOLD = 200_000;
const INTEGER_ARGUMENT = /^\d+$/;
const POST_MERGE_COMMAND = 'post-merge';
const ISSUE_ID = /^[A-Z]+-\d+$/;
const ISSUE_NUMBER_SEPARATOR = '-';
const NO_RUN_OVER_BUDGET = 'No run over budget.';
const USAGE = [
	'usage: node .agent-factory/scripts/run-metrics.mjs [--json] [--prices <file>] [--compare <versionA> <versionB>]',
	'       node .agent-factory/scripts/run-metrics.mjs approvals <file>',
	'       node .agent-factory/scripts/run-metrics.mjs tokens <events log> <metrics file> [--codex] [--table]',
	'       node .agent-factory/scripts/run-metrics.mjs block <events log> <metrics file> [--codex] [--base <ref> | --worktree]',
	'       node .agent-factory/scripts/run-metrics.mjs section <events log> <metrics file> [--codex] [--base <ref> | --worktree]',
	'       node .agent-factory/scripts/run-metrics.mjs diff --base <ref> | --worktree',
	'       node .agent-factory/scripts/run-metrics.mjs context <events log> <agent id> [--threshold <n>]',
	'       node .agent-factory/scripts/run-metrics.mjs post-merge <body file> [<issue id>…]',
].join('\n');
const PULLS_PER_PAGE = 100;
const FIRST_PAGE = 1;
const PULLS_ENDPOINT = `repos/{owner}/{repo}/pulls?state=all&per_page=${PULLS_PER_PAGE}`;
const PULL_FIELDS = '.[] | {number, body, head: .head.ref}';
const WORKFLOW_RUNS_ENDPOINT = 'repos/{owner}/{repo}/actions/runs';
const WORKFLOW_RUN_FIELDS = '.workflow_runs[] | {id, name, createdAt: .created_at, updatedAt: .updated_at}';
const FIRST_JOB_START_FIELDS = '{startedAt: ([.jobs[].started_at | select(. != null)] | min)}';

export class RunMetricsError extends Error {}

function lastRunMetricsComment(body) {
	return typeof body === 'string' ? ([...body.matchAll(RUN_METRICS_COMMENT)].at(-1) ?? null) : null;
}

export function parseRunMetrics(body) {
	const match = lastRunMetricsComment(body);
	return match === null ? null : runMetricsOfComment(match);
}

function runMetricsOfComment(match) {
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

function groupBy(runs, keyOf) {
	const groups = new Map();
	for (const run of runs) {
		const key = keyOf(run);
		groups.set(key, [...(groups.get(key) ?? []), run]);
	}
	return groups;
}

function summarizeBy(runs, keyOf) {
	return Object.fromEntries([...groupBy(runs, keyOf)].map(([key, group]) => [key, summarize(group)]));
}

function harnessVersionOf(run, harnessVersionAt = null) {
	if (isHarnessVersion(run.harnessVersion)) return run.harnessVersion;
	if (harnessVersionAt === null || !HARNESS_VERSION_FALLBACK_SCHEMA_VERSIONS.includes(run.v)) return UNKNOWN_HARNESS_VERSION;
	return lookedUpHarnessVersion(harnessVersionAt, run.phases?.plan?.start ?? null) ?? UNKNOWN_HARNESS_VERSION;
}

function harnessVersionAtRepository(planStart) {
	return harnessVersionAtGit({ planStart, cwd: resolveProjectRoot() });
}

function withResolvedHarnessVersions(measured, harnessVersionAt) {
	return measured.map(({ pullRequest, run }) => ({ pullRequest, run: { ...run, harnessVersion: harnessVersionOf(run, harnessVersionAt) } }));
}

export function harnessCohorts(runs) {
	return Object.fromEntries(groupBy(runs, harnessVersionOf));
}

function summarize(runs) {
	const roundRuns = runs.filter((run) => ROUND_SCHEMA_VERSIONS.includes(run.v));
	return {
		runs: runs.length,
		resumed: runs.filter((run) => run.resumed === true).length,
		phases: Object.fromEntries(PHASES.map((phase) => [phase, phaseStats(runs, phase)])),
		v2Runs: roundRuns.length,
		rounds: roundStats(roundRuns),
		quality: qualityStats(roundRuns),
		tokens: tokenStats(runs.filter((run) => TOKENS_SCHEMA_VERSIONS.includes(run.v))),
	};
}

function changedLines(run) {
	return numberOrZero(run.diff?.added) + numberOrZero(run.diff?.removed);
}

function tokenStats(tokenRuns) {
	const measured = tokenRuns.filter((run) => isTokenBucket(run.tokens?.total));
	const { median: middle, p90 } = durationStats(measured.map((run) => bucketTotal(run.tokens.total)));
	return {
		measured: measured.length,
		unmeasured: tokenRuns.length - measured.length,
		total: { median: middle, p90 },
		cacheRatio: { median: medianOrNull(measured.map((run) => run.tokens.total.cacheRatio).filter(Number.isFinite)) },
		perChangedLine: {
			median: medianOrNull(measured.filter((run) => changedLines(run) > 0).map((run) => bucketTotal(run.tokens.total) / changedLines(run))),
		},
	};
}

function medianOrNull(values) {
	return values.length === 0 ? null : median(sortedAscending(values));
}

function isMostlyIdle(span) {
	return Number.isFinite(span.idleMinutes) && span.idleMinutes * MINUTE_MS > spanDuration(span) / IDLE_SHARE_DENOMINATOR;
}

function phaseStats(runs, phase) {
	const observed = runs.map((run) => run.phases?.[phase]).filter((span) => spanDuration(span) !== null);
	const kept = observed.filter((span) => !isMostlyIdle(span));
	return { ...durationStats(kept.map(spanDuration)), excludedIdle: observed.length - kept.length };
}

export function estimateCost(tokens, prices) {
	if (!isTokenBucket(tokens?.total) || !isTokenBucket(tokens?.byModel)) return null;
	const priced = Object.entries(tokens.byModel).map(([model, bucket]) => ({ bucket, price: priceOf(model, prices) }));
	if (priced.some(({ price }) => price === null)) return null;
	const dollars = priced.reduce((sum, { bucket, price }) => sum + bucketCost(bucket, price), 0);
	return Math.round(dollars * TWO_DECIMALS_FACTOR) / TWO_DECIMALS_FACTOR;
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

function roundStats(roundRuns) {
	const rounds = roundRuns.flatMap(roundsOf);
	return Object.fromEntries(
		ROUND_KINDS.map((kind) => {
			const ofKind = rounds.filter((round) => round.kind === kind);
			const { median: middle, p90 } = durationStats(ofKind.map(spanDuration).filter((duration) => duration !== null));
			return [
				kind,
				{
					count: ofKind.length,
					resumed: ofKind.filter((round) => round.resumed === true).length,
					median: middle,
					p90,
					refuted: ofKind.reduce((sum, round) => sum + numberOrZero(round.refuted), 0),
				},
			];
		}),
	);
}

function sumOverRounds(run, field) {
	return roundsOf(run).reduce((sum, round) => sum + numberOrZero(round[field]), 0);
}

function qualityStats(roundRuns) {
	return Object.fromEntries(
		Object.entries(QUALITY_SIGNALS).map(([signal, signalOfRun]) => {
			const values = roundRuns.map(signalOfRun);
			const total = values.reduce((sum, value) => sum + value, 0);
			return [signal, { total, median: medianOrNull(values) }];
		}),
	);
}

function ghJsonLines(endpoint, jqFilter) {
	const output = execFileSync('gh', ['api', endpoint, '--jq', jqFilter], {
		encoding: 'utf8',
		maxBuffer: COMMAND_MAX_BUFFER,
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	return output
		.split('\n')
		.filter((line) => line.trim() !== '')
		.map((line) => JSON.parse(line));
}

function fetchPullRequestPage(page) {
	return ghJsonLines(`${PULLS_ENDPOINT}&page=${page}`, PULL_FIELDS);
}

function reportedWorkflows() {
	const binding = loadRepositoryBinding();
	return REPORTED_WORKFLOWS.map(({ label, nameKey }) => ({ label, name: resolveProjectKey(binding, nameKey) }));
}

function firstJobStartOf(runId) {
	const [jobStart] = ghJsonLines(`${WORKFLOW_RUNS_ENDPOINT}/${runId}/jobs?per_page=${PULLS_PER_PAGE}`, FIRST_JOB_START_FIELDS);
	return typeof jobStart?.startedAt === 'string' ? jobStart.startedAt : null;
}

function fetchWorkflowRunsFromGitHub({ head }) {
	if (typeof head !== 'string' || head === '') return [];
	const names = reportedWorkflows().map(({ name }) => name);
	return ghJsonLines(`${WORKFLOW_RUNS_ENDPOINT}?branch=${encodeURIComponent(head)}&per_page=${PULLS_PER_PAGE}`, WORKFLOW_RUN_FIELDS)
		.filter((run) => names.includes(run.name))
		.map(({ id, name, createdAt, updatedAt }) => ({ name, createdAt, firstJobStartedAt: firstJobStartOf(id), updatedAt }));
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
	const measured = [];
	for (const pullRequest of pullRequests) {
		try {
			const run = parseRunMetrics(pullRequest.body);
			if (run) measured.push({ pullRequest, run });
		} catch (error) {
			if (!(error instanceof RunMetricsError)) throw error;
			stderr.write(`run-metrics: skipped PR #${pullRequest.number}: ${error.message}\n`);
		}
	}
	return measured;
}

function errorDetail(error) {
	return error?.stderr ? String(error.stderr).trim() : String(error?.message ?? error);
}

function collectWorkflowRuns(measured, fetchWorkflowRuns, stderr) {
	return measured.flatMap(({ pullRequest }) => {
		try {
			const runs = fetchWorkflowRuns(pullRequest);
			return Array.isArray(runs) ? runs : [];
		} catch (error) {
			stderr.write(`run-metrics: could not read the workflow runs of PR #${pullRequest.number}: ${errorDetail(error)}\n`);
			return [];
		}
	});
}

function formatDuration(milliseconds) {
	return milliseconds === null ? EMPTY_CELL : `${(milliseconds / MINUTE_MS).toFixed(1)} min`;
}

function formatNumber(value) {
	return value === null ? EMPTY_CELL : String(roundToOneDecimal(value));
}

function phaseTable(group) {
	const rows = PHASES.map((phase) => {
		const { count, median: middle, p90, excludedIdle } = group.phases[phase];
		return `| ${phase} | ${count} | ${formatDuration(middle)} | ${formatDuration(p90)} | ${excludedIdle} |`;
	});
	return ['| phase | count | median | p90 | excluded idle |', '|---|---|---|---|---|', ...rows].join('\n');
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

function tokenAggregateTable(group, labels) {
	const { measured, unmeasured, total, cacheRatio: ratio, perChangedLine } = group.tokens;
	const cells = [
		measured,
		unmeasured,
		formatNumber(total.median),
		formatNumber(total.p90),
		formatCachePercent(ratio.median),
		formatNumber(perChangedLine.median),
	];
	return [
		`| tokens measured | unmeasured | median tokens | p90 tokens | ${labels.median_cache_percent} | median tokens per changed line |`,
		'|---|---|---|---|---|---|',
		`| ${cells.join(' | ')} |`,
	].join('\n');
}

function groupTable(title, group, labels) {
	return [
		`## ${title} — ${group.runs} runs, ${group.resumed} resumed\n${phaseTable(group)}`,
		roundKindTable(group),
		qualityTable(group),
		tokenAggregateTable(group, labels),
	].join('\n\n');
}

function totalTokensOf(run) {
	return TOKENS_SCHEMA_VERSIONS.includes(run.v) && isTokenBucket(run.tokens?.total) ? bucketTotal(run.tokens.total) : null;
}

function wallClockOf(run) {
	const durations = PHASES.map((phase) => spanDuration(run.phases?.[phase])).filter((duration) => duration !== null);
	return durations.length === 0 ? null : durations.reduce((sum, duration) => sum + duration, 0);
}

function costOf(run, prices) {
	return TOKENS_SCHEMA_VERSIONS.includes(run.v) ? estimateCost(run.tokens, prices) : null;
}

function cellOrEmpty(value) {
	return typeof value === 'string' && value !== '' ? value : EMPTY_CELL;
}

function postMergeBugsCell(run) {
	const bugs = run.quality?.postMerge?.bugs;
	return Array.isArray(bugs) ? String(bugs.length) : EMPTY_CELL;
}

function perRunTable(measured, prices) {
	const rows = measured.map(({ pullRequest, run }) => {
		const tokens = totalTokensOf(run);
		const cells = [
			`#${pullRequest.number}`,
			cellOrEmpty(run.issue),
			harnessVersionOf(run),
			cellOrEmpty(run.lane),
			cellOrEmpty(run.size),
			cellOrEmpty(run.verdict),
			formatDuration(wallClockOf(run)),
			tokens === null ? EMPTY_CELL : String(tokens),
			formatDollars(costOf(run, prices)),
			postMergeBugsCell(run),
		];
		return `| ${cells.join(' | ')} |`;
	});
	return [
		'## runs',
		'| PR | issue | harness version | lane | size | verdict | wall-clock | tokens | estimated $ | post-merge bugs |',
		'|---|---|---|---|---|---|---|---|---|---|',
		...rows,
	].join('\n');
}

function overBudgetTable(measured, prices, budget) {
	const rows = measured.flatMap(({ pullRequest, run }) => {
		const cost = costOf(run, prices);
		if (!isOverBudget(run.size, cost, budget)) return [];
		const cells = [`#${pullRequest.number}`, cellOrEmpty(run.issue), run.size, formatDollars(cost), formatDollars(budgetThreshold(budget, run.size))];
		return [`| ${cells.join(' | ')} |`];
	});
	if (rows.length === 0) return ['## over budget', NO_RUN_OVER_BUDGET].join('\n');
	return ['## over budget', '| PR | issue | size | estimated $ | threshold $ |', '|---|---|---|---|---|', ...rows].join('\n');
}

function comparedCohorts(runs, compare) {
	const cohorts = harnessCohorts(runs);
	if (compare === null) return Object.entries(cohorts).map(([version, cohort]) => ({ version, size: ALL_SIZES, cohort }));
	return compare.flatMap((version) => {
		const cohort = cohorts[version] ?? [];
		return [
			{ version, size: ALL_SIZES, cohort },
			...COMPARED_SIZES.map((size) => ({ version, size, cohort: cohort.filter((run) => run.size === size) })),
		];
	});
}

function presentValues(values) {
	return values.filter((value) => value !== null);
}

function roleCacheReadOf(run, role) {
	if (!TOKENS_SCHEMA_VERSIONS.includes(run.v)) return null;
	const cacheRead = run.tokens?.byRole?.[role]?.cacheRead;
	return Number.isFinite(cacheRead) ? cacheRead : null;
}

function harnessComparisonTable(runs, prices, compare) {
	const rows = comparedCohorts(runs, compare).map(({ version, size, cohort }) => {
		const cells = [
			version,
			size,
			cohort.length,
			formatDuration(medianOrNull(presentValues(cohort.map(wallClockOf)))),
			formatNumber(medianOrNull(presentValues(cohort.map(totalTokensOf)))),
			formatDollars(medianOrNull(presentValues(cohort.map((run) => costOf(run, prices))))),
			formatNumber(medianOrNull(presentValues(cohort.map((run) => roleCacheReadOf(run, IMPLEMENTER_ROLE))))),
			formatNumber(medianOrNull(presentValues(cohort.map((run) => roleCacheReadOf(run, TEST_WRITER_ROLE))))),
		];
		return `| ${cells.join(' | ')} |`;
	});
	return [
		'## harness version comparison',
		'| harness version | size | runs | median wall-clock | median tokens | median estimated $ | median implementer cache read | median test-writer cache read |',
		'|---|---|---|---|---|---|---|---|',
		...rows,
	].join('\n');
}

function ctxOptionRows(runs) {
	const options = new Map();
	for (const byOption of runs.map((run) => run.ctx?.byOption ?? {})) {
		for (const [option, calls] of Object.entries(byOption)) {
			const seen = options.get(option) ?? { runs: 0, calls: 0 };
			options.set(option, { runs: seen.runs + 1, calls: seen.calls + numberOrZero(calls) });
		}
	}
	return [...options].sort(([leftOption, left], [rightOption, right]) => right.calls - left.calls || leftOption.localeCompare(rightOption));
}

function ctxOptionsTable(runs) {
	const rows = ctxOptionRows(runs).map(([option, { runs: optionRuns, calls }]) => `| ${option} | ${optionRuns} | ${calls} |`);
	return ['## ctx options', '| option | runs | calls |', '|---|---|---|', ...rows].join('\n');
}

function isStalledWorkflowRun(run) {
	return (run.firstJobStartedAt ?? null) === null;
}

function workflowTable(workflowRuns) {
	const rows = reportedWorkflows().map(({ label, name }) => {
		const ofWorkflow = workflowRuns.filter((run) => run?.name === name);
		const queue = presentValues(ofWorkflow.map((run) => spanDuration({ start: run.createdAt, end: run.firstJobStartedAt })));
		const running = presentValues(ofWorkflow.map((run) => spanDuration({ start: run.firstJobStartedAt, end: run.updatedAt })));
		const stalled = ofWorkflow.filter(isStalledWorkflowRun).length;
		return `| ${label} | ${ofWorkflow.length} | ${stalled} | ${formatDuration(medianOrNull(queue))} | ${formatDuration(medianOrNull(running))} |`;
	});
	return ['## workflow runs', '| workflow | runs | stalled | median queue | median run |', '|---|---|---|---|---|', ...rows].join('\n');
}

function formatTables(measured, { prices, compare, workflowRuns, budget, labels }) {
	const runs = measured.map(({ run }) => run);
	const summary = aggregate(runs);
	const sections = [
		groupTable('total', summary.total, labels),
		...Object.entries(summary.byLane).map(([lane, group]) => groupTable(`lane ${lane}`, group, labels)),
		...Object.entries(summary.bySize).map(([size, group]) => groupTable(`size ${size}`, group, labels)),
		perRunTable(measured, prices),
		overBudgetTable(measured, prices, budget),
		harnessComparisonTable(runs, prices, compare),
		ctxOptionsTable(runs),
		workflowTable(workflowRuns),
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

function readOptionalText(file) {
	try {
		return readFileSync(file, 'utf8');
	} catch {
		return null;
	}
}

function readEventsLog(file) {
	const text = readOptionalText(file);
	return text === null ? null : parseJsonLines(text);
}

function runTokens(args, { stdout, stderr }) {
	const operands = args.filter((argument) => !TOKENS_FLAGS.includes(argument));
	if (operands.length !== TOKENS_OPERANDS) {
		stderr.write(`run-metrics: ${TOKENS_COMMAND} takes an events log and a metrics file\n${USAGE}\n`);
		return EXIT_USAGE;
	}
	const [log, metricsFile] = operands;
	const run = collectRunEvents({
		events: args.includes(CODEX_FLAG) ? null : readEventsLog(log),
		sessionLog: readOptionalText(join(dirname(metricsFile), USAGE_LOG_NAME)),
		metricsText: readOptionalText(metricsFile) ?? '',
		codex: args.includes(CODEX_FLAG),
	});
	const tokens = summarizeCollectedRun(run);
	stdout.write(args.includes(TABLE_FLAG) ? renderTokensTable(tokens, costsOfRun(run, defaultPrices())) : `${JSON.stringify(tokens)}\n`);
	return EXIT_OK;
}

function defaultPrices() {
	return readPriceTable(DEFAULT_PRICES_FILE).prices;
}

function isFlagValue(value) {
	return typeof value === 'string' && !value.startsWith(FLAG_PREFIX);
}

function diffMeasurement(args) {
	if (args.length === 1 && args[0] === WORKTREE_FLAG) return (cwd) => worktreeDiffSize({ cwd });
	if (args.length === 2 && args[0] === BASE_FLAG && isFlagValue(args[1])) return (cwd) => branchDiffSize({ cwd, base: args[1] });
	return null;
}

function runDiff(args, { stdout, stderr }) {
	const measure = diffMeasurement(args);
	if (measure === null) {
		stderr.write(`run-metrics: ${DIFF_COMMAND} takes ${BASE_FLAG} <ref> or ${WORKTREE_FLAG}\n${USAGE}\n`);
		return EXIT_USAGE;
	}
	try {
		stdout.write(`${JSON.stringify(measure(resolveProjectRoot()))}\n`);
		return EXIT_OK;
	} catch (error) {
		stderr.write(`run-metrics: could not measure the diff: ${errorDetail(error)}\n`);
		return EXIT_FAILURE;
	}
}

function parseContextArgs(args) {
	const operands = [];
	let threshold = DEFAULT_CONTEXT_THRESHOLD;
	for (let index = 0; index < args.length; index++) {
		const argument = args[index];
		if (argument === THRESHOLD_FLAG) {
			const value = args[++index];
			if (!INTEGER_ARGUMENT.test(value ?? '')) return null;
			threshold = Number(value);
		} else if (argument.startsWith(FLAG_PREFIX)) return null;
		else operands.push(argument);
	}
	return operands.length === CONTEXT_OPERANDS ? { operands, threshold } : null;
}

function runContext(args, { stdout, stderr }) {
	const parsed = parseContextArgs(args);
	if (parsed === null) {
		stderr.write(`run-metrics: ${CONTEXT_COMMAND} takes an events log, an agent id and optionally ${THRESHOLD_FLAG} <n>\n${USAGE}\n`);
		return EXIT_USAGE;
	}
	const [log, agentId] = parsed.operands;
	stdout.write(`${JSON.stringify(agentContextUsage({ events: readEventsLog(log), agentId, threshold: parsed.threshold }))}\n`);
	return EXIT_OK;
}

function parseBlockArgs(args) {
	const operands = [];
	const diffArgs = [];
	let codex = false;
	for (let index = 0; index < args.length; index++) {
		const argument = args[index];
		if (argument === CODEX_FLAG) codex = true;
		else if (argument === WORKTREE_FLAG) diffArgs.push(argument);
		else if (argument === BASE_FLAG) {
			if (!isFlagValue(args[index + 1])) return null;
			diffArgs.push(argument, args[++index]);
		} else if (argument.startsWith(FLAG_PREFIX)) return null;
		else operands.push(argument);
	}
	if (operands.length !== BLOCK_OPERANDS) return null;
	if (diffArgs.length > 0 && diffMeasurement(diffArgs) === null) return null;
	return { operands, diffArgs, codex };
}

function measuredDiff(diffArgs) {
	if (diffArgs.length === 0) return { diff: null, diffError: null };
	try {
		return { diff: diffMeasurement(diffArgs)(resolveProjectRoot()), diffError: null };
	} catch (error) {
		return { diff: null, diffError: `error: ${errorDetail(error)}` };
	}
}

function runInputsOf({ operands, codex }) {
	const [log, metricsFile] = operands;
	const directory = dirname(metricsFile);
	return {
		metricsText: readOptionalText(metricsFile) ?? '',
		events: codex ? null : readEventsLog(log),
		sessionLog: readOptionalText(join(directory, USAGE_LOG_NAME)),
		approvalsText: readOptionalText(join(directory, APPROVALS_LOG_NAME)) ?? '',
		codex,
		labels: repositoryMetricsLabels(),
	};
}

function blockOfRun(inputs, diffArgs) {
	return buildRunMetricsBlock({
		metricsText: inputs.metricsText,
		events: inputs.events,
		sessionLog: inputs.sessionLog,
		approvalsText: inputs.approvalsText,
		...measuredDiff(diffArgs),
		codex: inputs.codex,
		harnessVersionAt: harnessVersionAtRepository,
		labels: inputs.labels,
	});
}

function runWithBlock(command, render) {
	return (args, { stdout, stderr }) => {
		const parsed = parseBlockArgs(args);
		if (parsed === null) {
			stderr.write(
				`run-metrics: ${command} takes an events log, a metrics file and optionally ${CODEX_FLAG} and ${BASE_FLAG} <ref> or ${WORKTREE_FLAG}\n${USAGE}\n`,
			);
			return EXIT_USAGE;
		}
		const inputs = runInputsOf(parsed);
		stdout.write(render(blockOfRun(inputs, parsed.diffArgs), inputs));
		return EXIT_OK;
	};
}

function renderSectionOfRun(block, inputs) {
	return renderMetricsSection(block, costsOfRun(collectRunEvents(inputs), defaultPrices()), repositoryCostBudget());
}

function issueNumberOf(id) {
	return Number(id.slice(id.lastIndexOf(ISSUE_NUMBER_SEPARATOR) + 1));
}

function sortedUniqueIssueIds(ids) {
	return [...new Set(ids)].sort((left, right) => issueNumberOf(left) - issueNumberOf(right) || left.localeCompare(right));
}

function withoutPostMergeNullReason(nullReasons) {
	return Object.fromEntries(Object.entries(nullReasons).filter(([key]) => key !== POST_MERGE_REASON_KEY));
}

function withPostMergeBugs(run, bugs) {
	const updated = { ...run, quality: { ...run.quality, postMerge: { bugs } } };
	if (run.nullReasons !== null && typeof run.nullReasons === 'object') updated.nullReasons = withoutPostMergeNullReason(run.nullReasons);
	return updated;
}

function withReplacedComment(body, match, run) {
	return `${body.slice(0, match.index)}${renderRunMetricsComment(run)}${body.slice(match.index + match[0].length)}`;
}

function withPostMergeLine(body, bugs) {
	const labels = repositoryMetricsLabels();
	const lines = body.split('\n');
	const existing = lines.findIndex((line) => line.startsWith(postMergeBugsPrefix(labels)));
	if (existing >= 0) return lines.toSpliced(existing, 1, postMergeBugsLine(bugs, labels)).join('\n');
	const signals = lines.findIndex((line) => line.startsWith(qualitySignalsPrefix(labels)));
	if (signals >= 0) return lines.toSpliced(signals + 1, 0, postMergeBugsLine(bugs, labels)).join('\n');
	return body;
}

function parsePostMergeArgs(args) {
	const [bodyFile, ...ids] = args;
	if (bodyFile === undefined || !ids.every((id) => ISSUE_ID.test(id))) return null;
	return { bodyFile, ids };
}

function withPostMergeBugsRecorded(body, match, run, ids) {
	const bugs = sortedUniqueIssueIds(ids);
	return withPostMergeLine(withReplacedComment(body, match, withPostMergeBugs(run, bugs)), bugs);
}

function readBodyFile(bodyFile) {
	try {
		return { body: readFileSync(bodyFile, 'utf8') };
	} catch (error) {
		return { failure: `could not read the body: ${String(error?.message ?? error)}` };
	}
}

function postMergeInputOf(bodyFile) {
	const { body, failure } = readBodyFile(bodyFile);
	if (failure !== undefined) return { failure };
	const match = lastRunMetricsComment(body);
	if (match === null) return { failure: 'the body has no run-metrics comment' };
	try {
		return { body, match, run: runMetricsOfComment(match) };
	} catch (error) {
		if (!(error instanceof RunMetricsError)) throw error;
		return { failure: error.message };
	}
}

function runPostMerge(args, { stdout, stderr }) {
	const parsed = parsePostMergeArgs(args);
	if (parsed === null) {
		stderr.write(`run-metrics: ${POST_MERGE_COMMAND} takes a body file and issue ids like ABC-123\n${USAGE}\n`);
		return EXIT_USAGE;
	}
	const { body, match, run, failure } = postMergeInputOf(parsed.bodyFile);
	if (failure !== undefined) {
		stderr.write(`run-metrics: ${POST_MERGE_COMMAND}: ${failure}\n`);
		return EXIT_FAILURE;
	}
	stdout.write(withPostMergeBugsRecorded(body, match, run, parsed.ids));
	return EXIT_OK;
}

const runBlock = runWithBlock(BLOCK_COMMAND, (block) => `${renderRunMetricsComment(block)}\n`);
const runSection = runWithBlock(SECTION_COMMAND, renderSectionOfRun);

function parseAggregatorArgs(argv) {
	const options = { json: false, pricesFile: DEFAULT_PRICES_FILE, compare: null, error: null };
	for (let index = 0; index < argv.length; index++) {
		const argument = argv[index];
		if (argument === JSON_FLAG) options.json = true;
		else if (argument === PRICES_FLAG) {
			if (!isFlagValue(argv[index + 1])) return { ...options, error: `${PRICES_FLAG} takes a file` };
			options.pricesFile = argv[++index];
		} else if (argument === COMPARE_FLAG) {
			const versions = argv.slice(index + 1, index + 1 + COMPARED_VERSIONS);
			if (versions.length !== COMPARED_VERSIONS || !versions.every(isFlagValue)) {
				return { ...options, error: `${COMPARE_FLAG} takes two harness versions` };
			}
			options.compare = versions;
			index += COMPARED_VERSIONS;
		} else return { ...options, error: `unknown argument ${argument}` };
	}
	return options;
}

function readPriceTable(file) {
	try {
		return { prices: JSON.parse(readFileSync(file, 'utf8')), error: null };
	} catch (error) {
		return { prices: null, error: errorDetail(error) };
	}
}

function readPullRequests(fetchPullRequests) {
	try {
		return { pullRequests: fetchPullRequests(), error: null };
	} catch (error) {
		return { pullRequests: null, error: errorDetail(error) };
	}
}

function runAggregate(argv, { fetchPullRequests, fetchWorkflowRuns, harnessVersionAt, budget, stdout, stderr }) {
	const options = parseAggregatorArgs(argv);
	if (options.error !== null) {
		stderr.write(`run-metrics: ${options.error}\n${USAGE}\n`);
		return EXIT_USAGE;
	}
	const priceTable = options.json ? { prices: null, error: null } : readPriceTable(options.pricesFile);
	if (priceTable.error !== null) {
		stderr.write(`run-metrics: could not read the price table: ${priceTable.error}\n`);
		return EXIT_FAILURE;
	}
	const read = readPullRequests(fetchPullRequests);
	if (read.error !== null) {
		stderr.write(`run-metrics: could not read the pull requests: ${read.error}\n`);
		return EXIT_FAILURE;
	}
	const measured = collectRuns(read.pullRequests, stderr);
	if (options.json) {
		stdout.write(`${JSON.stringify(aggregate(measured.map(({ run }) => run)), null, 2)}\n`);
		return EXIT_OK;
	}
	const workflowRuns = collectWorkflowRuns(measured, fetchWorkflowRuns, stderr);
	stdout.write(
		formatTables(withResolvedHarnessVersions(measured, harnessVersionAt), {
			prices: priceTable.prices,
			compare: options.compare,
			workflowRuns,
			budget,
			labels: repositoryMetricsLabels(),
		}),
	);
	return EXIT_OK;
}

export function main(
	argv,
	{
		fetchPullRequests = fetchPullRequestsFromGitHub,
		fetchWorkflowRuns = fetchWorkflowRunsFromGitHub,
		harnessVersionAt = harnessVersionAtRepository,
		budget = repositoryCostBudget(),
		stdout = process.stdout,
		stderr = process.stderr,
	} = {},
) {
	if (argv[0] === POST_MERGE_COMMAND) return runPostMerge(argv.slice(1), { stdout, stderr });
	if (argv[0] === APPROVALS_COMMAND) return runApprovals(argv.slice(1), { stdout, stderr });
	if (argv[0] === TOKENS_COMMAND) return runTokens(argv.slice(1), { stdout, stderr });
	if (argv[0] === BLOCK_COMMAND) return runBlock(argv.slice(1), { stdout, stderr });
	if (argv[0] === SECTION_COMMAND) return runSection(argv.slice(1), { stdout, stderr });
	if (argv[0] === DIFF_COMMAND) return runDiff(argv.slice(1), { stdout, stderr });
	if (argv[0] === CONTEXT_COMMAND) return runContext(argv.slice(1), { stdout, stderr });
	return runAggregate(argv, { fetchPullRequests, fetchWorkflowRuns, harnessVersionAt, budget, stdout, stderr });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	process.exitCode = main(process.argv.slice(2));
}
