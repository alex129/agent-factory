import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runAggregate } from './run-metrics/aggregator-command.ts';
import { runBlock, runDiff, runSection, runTokens } from './run-metrics/block-commands.ts';
import { BLOCK_COMMAND, CONTEXT_COMMAND, DIFF_COMMAND, ENTRIES_COMMAND, SECTION_COMMAND, TOKENS_COMMAND } from './run-metrics/cli.ts';
import { runContext, runEntries } from './run-metrics/entry-commands.ts';
import { fetchPullRequestsFromGitHub, fetchWorkflowRunsFromGitHub } from './run-metrics/github.ts';

export { aggregate, estimateCost, median } from './run-metrics/aggregate.ts';
export { parseRunMetrics, RunMetricsError } from './run-metrics/parse-comment.ts';

const DEFAULT_PRICES_FILE = join(dirname(fileURLToPath(import.meta.url)), 'model-prices.json');
const COMMANDS = {
	[TOKENS_COMMAND]: runTokens,
	[BLOCK_COMMAND]: runBlock,
	[SECTION_COMMAND]: runSection,
	[ENTRIES_COMMAND]: runEntries,
	[DIFF_COMMAND]: runDiff,
	[CONTEXT_COMMAND]: runContext,
};

export function main(
	argv: string[],
	{
		fetchPullRequests = fetchPullRequestsFromGitHub,
		fetchWorkflowRuns = fetchWorkflowRunsFromGitHub,
		stdout = process.stdout,
		stderr = process.stderr,
	} = {},
) {
	const [command = ''] = argv;
	const output = { stdout, stderr, pricesFile: DEFAULT_PRICES_FILE };
	if (Object.hasOwn(COMMANDS, command)) return COMMANDS[command as keyof typeof COMMANDS](argv.slice(1), output);
	return runAggregate(argv, { ...output, fetchPullRequests, fetchWorkflowRuns });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	process.exitCode = main(process.argv.slice(2));
}
