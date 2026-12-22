// biome-ignore lint/style/noExcessiveLinesPerFile: pre-existing: removed by the refactor issue
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseJsonLines } from '../hooks/lib/json-lines.mjs';
import { USAGE_LOG_NAME } from '../hooks/lib/usage-log.mjs';
import { branchDiffSize, COMMAND_MAX_BUFFER, worktreeDiffSize } from './diff-size.mjs';
import { loadRepositoryBinding, resolveProjectKey } from './project-binding.mjs';
import { agentContextUsage, buildRunMetricsBlock, registeredEntries, renderRunMetricsComment } from './run-metrics-block.mjs';
import { renderMetricsSection, renderUnavailableSection } from './run-metrics-section.mjs';
import {
	bucketCost,
	bucketTotal,
	collectRunEvents,
	costsOfRun,
	EMPTY_CELL,
	formatCachePercent,
	formatDollars,
	isTokenBucket,
	MINUTE_MS,
	numberOrZero,
	priceOf,
	renderTokensTable,
	roundToOneDecimal,
	summarizeCollectedRun,
} from './run-metrics-tokens.mjs';

const SCHEMA_VERSIONS = [1, 2, 3, 4, 5];
const TOKENS_SCHEMA_VERSIONS = [3, 4, 5];
const MISSING_METRICS_REASON = 'sin fichero de métricas';
const EMPTY_METRICS_REASON = 'fichero de métricas vacío';
const TWO_DECIMALS_FACTOR = 100;
const DEFAULT_PRICES_FILE = join(dirname(fileURLToPath(import.meta.url)), 'model-prices.json');
const REPORTED_WORKFLOWS = [{ label: 'CI', nameKey: 'ci.names.tests' }];
const BLOCK_COMMAND = 'block';
const SECTION_COMMAND = 'section';
const ENTRIES_COMMAND = 'entries';
const ENTRIES_OPERANDS = 2;
const PRICES_FLAG = '--prices';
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
const DEFAULT_CONTEXT_THRESHOLD = 350_000;
const INTEGER_ARGUMENT = /^\d+$/;
const USAGE = [
	'usage: node .agent-factory/bin/run-metrics.mjs [--json] [--prices <file>]',
	'       node .agent-factory/bin/run-metrics.mjs tokens <events log> <metrics file> [--codex] [--table]',
	'       node .agent-factory/bin/run-metrics.mjs block <events log> <metrics file> [--codex] [--base <ref> | --worktree]',
	'       node .agent-factory/bin/run-metrics.mjs section <events log> <metrics file> [--codex] [--base <ref> | --worktree]',
	'       node .agent-factory/bin/run-metrics.mjs entries <metrics file> <doubts|decisions|follow-ups>',
	'       node .agent-factory/bin/run-metrics.mjs diff --base <ref> | --worktree',
	'       node .agent-factory/bin/run-metrics.mjs context <events log> <agent id> [--threshold <n>]',
].join('\n');
const PULLS_PER_PAGE = 100;
const FIRST_PAGE = 1;
const PULLS_ENDPOINT = `repos/{owner}/{repo}/pulls?state=all&per_page=${PULLS_PER_PAGE}`;
const PULL_FIELDS = '.[] | {number, body, head: .head.ref}';
const WORKFLOW_RUNS_ENDPOINT = 'repos/{owner}/{repo}/actions/runs';
const WORKFLOW_RUN_FIELDS = '.workflow_runs[] | {id, name, createdAt: .created_at, updatedAt: .updated_at}';
const FIRST_JOB_START_FIELDS = '{startedAt: ([.jobs[].started_at | select(. != null)] | min)}';

export class RunMetricsError extends Error {}

export function parseRunMetrics(body) {
	const match = typeof body === 'string' ? ([...body.matchAll(RUN_METRICS_COMMENT)].at(-1) ?? null) : null;
	if (match === null) return null;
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

function summarize(runs) {
	return {
		runs: runs.length,
		tokens: tokenStats(runs.filter((run) => TOKENS_SCHEMA_VERSIONS.includes(run.v))),
	};
}

function changedLines(run) {
	return numberOrZero(run.diff?.added) + numberOrZero(run.diff?.removed);
}

function tokenStats(tokenRuns) {
	const measured = tokenRuns.filter((run) => isTokenBucket(run.tokens?.total));
	const { median: middle, p90 } = medianAndP90(measured.map((run) => bucketTotal(run.tokens.total)));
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

export function estimateCost(tokens, prices) {
	if (!isTokenBucket(tokens?.total) || !isTokenBucket(tokens?.byModel)) return null;
	const priced = Object.entries(tokens.byModel).map(([model, bucket]) => ({ bucket, price: priceOf(model, prices) }));
	if (priced.some(({ price }) => price === null)) return null;
	const dollars = priced.reduce((sum, { bucket, price }) => sum + bucketCost(bucket, price), 0);
	return Math.round(dollars * TWO_DECIMALS_FACTOR) / TWO_DECIMALS_FACTOR;
}

function medianAndP90(values) {
	if (values.length === 0) return { median: null, p90: null };
	const sorted = sortedAscending(values);
	return { median: median(sorted), p90: nearestRankP90(sorted) };
}

function sortedAscending(values) {
	return [...values].sort((left, right) => left - right);
}

export function median(sorted) {
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function nearestRankP90(sorted) {
	return sorted[Math.ceil((P90_NUMERATOR * sorted.length) / P90_DENOMINATOR) - 1];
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

function durationBetween(start, end) {
	if (!start || !end) return null;
	const duration = Date.parse(end) - Date.parse(start);
	return Number.isFinite(duration) && duration >= 0 ? duration : null;
}

function formatDuration(milliseconds) {
	return milliseconds === null ? EMPTY_CELL : `${(milliseconds / MINUTE_MS).toFixed(1)} min`;
}

function formatNumber(value) {
	return value === null ? EMPTY_CELL : String(roundToOneDecimal(value));
}

function tokenAggregateTable(group) {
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
		'| tokens measured | unmeasured | median tokens | p90 tokens | median % caché | median tokens per changed line |',
		'|---|---|---|---|---|---|',
		`| ${cells.join(' | ')} |`,
	].join('\n');
}

function groupTable(title, group) {
	return `## ${title} — ${group.runs} runs\n${tokenAggregateTable(group)}`;
}

function totalTokensOf(run) {
	return TOKENS_SCHEMA_VERSIONS.includes(run.v) && isTokenBucket(run.tokens?.total) ? bucketTotal(run.tokens.total) : null;
}

function costOf(run, prices) {
	return TOKENS_SCHEMA_VERSIONS.includes(run.v) ? estimateCost(run.tokens, prices) : null;
}

function cellOrEmpty(value) {
	return typeof value === 'string' && value !== '' ? value : EMPTY_CELL;
}

function perRunTable(measured, prices) {
	const rows = measured.map(({ pullRequest, run }) => {
		const tokens = totalTokensOf(run);
		const cells = [
			`#${pullRequest.number}`,
			cellOrEmpty(run.issue),
			cellOrEmpty(run.lane),
			cellOrEmpty(run.size),
			cellOrEmpty(run.verdict),
			tokens === null ? EMPTY_CELL : String(tokens),
			formatDollars(costOf(run, prices)),
		];
		return `| ${cells.join(' | ')} |`;
	});
	return ['## runs', '| PR | issue | lane | size | verdict | tokens | estimated $ |', '|---|---|---|---|---|---|---|', ...rows].join('\n');
}

function presentValues(values) {
	return values.filter((value) => value !== null);
}

function workflowTable(workflowRuns) {
	const rows = reportedWorkflows().map(({ label, name }) => {
		const ofWorkflow = workflowRuns.filter((run) => run?.name === name);
		const queue = presentValues(ofWorkflow.map((run) => durationBetween(run.createdAt, run.firstJobStartedAt)));
		const running = presentValues(ofWorkflow.map((run) => durationBetween(run.firstJobStartedAt, run.updatedAt)));
		return `| ${label} | ${ofWorkflow.length} | ${formatDuration(medianOrNull(queue))} | ${formatDuration(medianOrNull(running))} |`;
	});
	return ['## workflow runs', '| workflow | runs | median queue | median run |', '|---|---|---|---|', ...rows].join('\n');
}

function formatTables(measured, { prices, workflowRuns }) {
	const summary = aggregate(measured.map(({ run }) => run));
	const sections = [
		groupTable('total', summary.total),
		...Object.entries(summary.byLane).map(([lane, group]) => groupTable(`lane ${lane}`, group)),
		...Object.entries(summary.bySize).map(([size, group]) => groupTable(`size ${size}`, group)),
		perRunTable(measured, prices),
		workflowTable(workflowRuns),
	];
	return `${sections.join('\n\n')}\n`;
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
		stdout.write(`${JSON.stringify(measure(process.cwd()))}\n`);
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

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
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
		return { diff: diffMeasurement(diffArgs)(process.cwd()), diffError: null };
	} catch (error) {
		return { diff: null, diffError: `error: ${errorDetail(error)}` };
	}
}

function runInputsOf({ operands, codex }) {
	const [log, metricsFile] = operands;
	return {
		metricsText: readOptionalText(metricsFile),
		events: codex ? null : readEventsLog(log),
		sessionLog: readOptionalText(join(dirname(metricsFile), USAGE_LOG_NAME)),
		codex,
	};
}

function unavailableReasonOf(metricsText) {
	if (metricsText === null) return MISSING_METRICS_REASON;
	return metricsText.trim() === '' ? EMPTY_METRICS_REASON : null;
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
		stdout.write(render(buildRunMetricsBlock({ ...inputs, ...measuredDiff(parsed.diffArgs) }), inputs));
		return EXIT_OK;
	};
}

function renderSectionOfRun(block, inputs) {
	const reason = unavailableReasonOf(inputs.metricsText);
	if (reason !== null) return renderUnavailableSection(reason);
	return renderMetricsSection(block, costsOfRun(collectRunEvents(inputs), defaultPrices()));
}

const runBlock = runWithBlock(BLOCK_COMMAND, (block) => `${renderRunMetricsComment(block)}\n`);
const runSection = runWithBlock(SECTION_COMMAND, renderSectionOfRun);

function entriesHeadings(binding) {
	return {
		doubts: { heading: '## Doubts', kind: 'doubt' },
		decisions: { heading: '## Decisions', kind: 'decision' },
		'follow-ups': { heading: `## ${resolveProjectKey(binding, 'reports.sections.follow_ups')}`, kind: 'followup' },
	};
}

function runEntries(args, { stdout, stderr }) {
	if (args.length !== ENTRIES_OPERANDS) {
		stderr.write(`run-metrics: ${ENTRIES_COMMAND} takes a metrics file and one of doubts, decisions, follow-ups\n${USAGE}\n`);
		return EXIT_USAGE;
	}
	const [metricsFile, operand] = args;
	const binding = loadRepositoryBinding();
	const headings = entriesHeadings(binding);
	if (!Object.hasOwn(headings, operand)) {
		stderr.write(`run-metrics: unknown ${ENTRIES_COMMAND} operand "${operand}": use doubts, decisions or follow-ups\n`);
		return EXIT_FAILURE;
	}
	const metricsText = readOptionalText(metricsFile);
	if (metricsText === null) {
		stderr.write(`run-metrics: could not read the metrics file ${metricsFile}\n`);
		return EXIT_FAILURE;
	}
	const { heading, kind } = headings[operand];
	const open = registeredEntries(metricsText).filter((entry) => entry.kind === kind && (kind === 'decision' || !entry.closed));
	const bodies = [];
	for (const { id } of open) {
		const text = readOptionalText(join(dirname(metricsFile), `entry_${id}.md`));
		if (text === null) {
			stderr.write(`run-metrics: missing entry file entry_${id}.md next to ${metricsFile}\n`);
			return EXIT_FAILURE;
		}
		bodies.push({ text: text.trimEnd(), whatChange: kind === 'doubt' && text.split('\n')[0].includes('what-change') });
	}
	const ordered = [...bodies.filter(({ whatChange }) => whatChange), ...bodies.filter(({ whatChange }) => !whatChange)];
	const body = ordered.length === 0 ? resolveProjectKey(binding, 'reports.none') : ordered.map(({ text }) => text).join('\n\n');
	stdout.write(`${heading}\n\n${body}\n`);
	return EXIT_OK;
}

function parseAggregatorArgs(argv) {
	const options = { json: false, pricesFile: DEFAULT_PRICES_FILE, error: null };
	for (let index = 0; index < argv.length; index++) {
		const argument = argv[index];
		if (argument === JSON_FLAG) options.json = true;
		else if (argument === PRICES_FLAG) {
			if (!isFlagValue(argv[index + 1])) return { ...options, error: `${PRICES_FLAG} takes a file` };
			options.pricesFile = argv[++index];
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

function runAggregate(argv, { fetchPullRequests, fetchWorkflowRuns, stdout, stderr }) {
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
	stdout.write(formatTables(measured, { prices: priceTable.prices, workflowRuns }));
	return EXIT_OK;
}

export function main(
	argv,
	{
		fetchPullRequests = fetchPullRequestsFromGitHub,
		fetchWorkflowRuns = fetchWorkflowRunsFromGitHub,
		stdout = process.stdout,
		stderr = process.stderr,
	} = {},
) {
	if (argv[0] === TOKENS_COMMAND) return runTokens(argv.slice(1), { stdout, stderr });
	if (argv[0] === BLOCK_COMMAND) return runBlock(argv.slice(1), { stdout, stderr });
	if (argv[0] === SECTION_COMMAND) return runSection(argv.slice(1), { stdout, stderr });
	if (argv[0] === ENTRIES_COMMAND) return runEntries(argv.slice(1), { stdout, stderr });
	if (argv[0] === DIFF_COMMAND) return runDiff(argv.slice(1), { stdout, stderr });
	if (argv[0] === CONTEXT_COMMAND) return runContext(argv.slice(1), { stdout, stderr });
	return runAggregate(argv, { fetchPullRequests, fetchWorkflowRuns, stdout, stderr });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	process.exitCode = main(process.argv.slice(2));
}
