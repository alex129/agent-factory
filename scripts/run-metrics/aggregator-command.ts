import { aggregate } from './aggregate.ts';
import { EXIT_FAILURE, EXIT_OK, EXIT_USAGE, errorDetail, isFlagValue, JSON_FLAG, PRICES_FLAG, readPriceTable, USAGE } from './cli.ts';
import { reportedWorkflows } from './github.ts';
import { parseRunMetrics, RunMetricsError } from './parse-comment.ts';
import { formatTables } from './report.ts';
import type { MeasuredPullRequest, Output, PullRequest, WorkflowRun, Writer } from './types.ts';

export interface Fetchers {
	fetchPullRequests: () => PullRequest[];
	fetchWorkflowRuns: (pullRequest: PullRequest) => WorkflowRun[];
}

export interface AggregatorContext extends Fetchers, Output {
	pricesFile: string;
}

function collectRuns(pullRequests: PullRequest[], stderr: Writer) {
	const measured: MeasuredPullRequest[] = [];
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

function collectWorkflowRuns(measured: MeasuredPullRequest[], fetchWorkflowRuns: Fetchers['fetchWorkflowRuns'], stderr: Writer) {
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

function parseAggregatorArgs(argv: string[], pricesFile: string) {
	const options = { json: false, pricesFile, error: null as string | null };
	for (let index = 0; index < argv.length; index++) {
		const argument = argv[index];
		if (argument === JSON_FLAG) options.json = true;
		else if (argument === PRICES_FLAG) {
			const value = argv[index + 1];
			if (!isFlagValue(value)) return { ...options, error: `${PRICES_FLAG} takes a file` };
			options.pricesFile = value;
			index++;
		} else return { ...options, error: `unknown argument ${argument}` };
	}
	return options;
}

function readPullRequests(fetchPullRequests: Fetchers['fetchPullRequests']) {
	try {
		return { pullRequests: fetchPullRequests(), error: null };
	} catch (error) {
		return { pullRequests: null, error: errorDetail(error) };
	}
}

function readSources(options: { json: boolean; pricesFile: string }, context: AggregatorContext) {
	const priceTable = options.json ? { prices: null, error: null } : readPriceTable(options.pricesFile);
	if (priceTable.error !== null) return { failure: `could not read the price table: ${priceTable.error}` };
	const read = readPullRequests(context.fetchPullRequests);
	if (read.pullRequests === null) return { failure: `could not read the pull requests: ${read.error}` };
	return { failure: null, prices: priceTable.prices, pullRequests: read.pullRequests };
}

export function runAggregate(argv: string[], context: AggregatorContext) {
	const { fetchWorkflowRuns, stdout, stderr } = context;
	const options = parseAggregatorArgs(argv, context.pricesFile);
	if (options.error !== null) {
		stderr.write(`run-metrics: ${options.error}\n${USAGE}\n`);
		return EXIT_USAGE;
	}
	const sources = readSources(options, context);
	if (sources.failure !== null) {
		stderr.write(`run-metrics: ${sources.failure}\n`);
		return EXIT_FAILURE;
	}
	const measured = collectRuns(sources.pullRequests, stderr);
	if (options.json) {
		stdout.write(`${JSON.stringify(aggregate(measured.map(({ run }) => run)), null, 2)}\n`);
		return EXIT_OK;
	}
	const workflowRuns = collectWorkflowRuns(measured, fetchWorkflowRuns, stderr);
	stdout.write(formatTables(measured, { prices: sources.prices, workflowRuns, workflows: reportedWorkflows() }));
	return EXIT_OK;
}
