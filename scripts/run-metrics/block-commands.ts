import { dirname, join } from 'node:path';
import { USAGE_LOG_NAME } from '../../hooks/lib/usage-log.ts';
import { branchDiffSize, worktreeDiffSize } from '../diff-size.ts';
import { buildRunMetricsBlock, renderRunMetricsComment } from '../run-metrics-block.ts';
import { renderMetricsSection, renderUnavailableSection } from '../run-metrics-section.ts';
import {
	BASE_FLAG,
	BLOCK_COMMAND,
	CODEX_FLAG,
	DIFF_COMMAND,
	EXIT_FAILURE,
	EXIT_OK,
	EXIT_USAGE,
	errorDetail,
	FLAG_PREFIX,
	isFlagValue,
	readEventsLog,
	readOptionalText,
	readPriceTable,
	SECTION_COMMAND,
	TABLE_FLAG,
	TOKENS_COMMAND,
	USAGE,
	WORKTREE_FLAG,
} from './cli.ts';
import { collectRunEvents, summarizeCollectedRun } from './collect.ts';
import { REFS_LOG_NAME } from './lsp.ts';
import { costsOfRun } from './pricing.ts';
import { renderTokensTable } from './tokens-table.ts';
import type { BlockInputs, Output, RunMetricsBlock } from './types.ts';

const MISSING_METRICS_REASON = 'sin fichero de métricas';
const EMPTY_METRICS_REASON = 'fichero de métricas vacío';
const TOKENS_FLAGS = [CODEX_FLAG, TABLE_FLAG];
const TOKENS_OPERANDS = 2;
const BLOCK_OPERANDS = 2;

export interface CommandOutput extends Output {
	pricesFile: string;
}

interface BlockArguments {
	operands: string[];
	diffArgs: string[];
	codex: boolean;
}

type Render = (block: RunMetricsBlock, inputs: BlockInputs, pricesFile: string) => string;

function sessionLogBeside(metricsFile: string) {
	return readOptionalText(join(dirname(metricsFile), USAGE_LOG_NAME));
}

function defaultPrices(pricesFile: string) {
	return readPriceTable(pricesFile).prices;
}

export function runTokens(args: string[], { stdout, stderr, pricesFile }: CommandOutput) {
	const operands = args.filter((argument) => !TOKENS_FLAGS.includes(argument));
	if (operands.length !== TOKENS_OPERANDS) {
		stderr.write(`run-metrics: ${TOKENS_COMMAND} takes an events log and a metrics file\n${USAGE}\n`);
		return EXIT_USAGE;
	}
	const [log, metricsFile] = operands as [string, string];
	const run = collectRunEvents({
		events: args.includes(CODEX_FLAG) ? null : readEventsLog(log),
		sessionLog: sessionLogBeside(metricsFile),
		metricsText: readOptionalText(metricsFile) ?? '',
		codex: args.includes(CODEX_FLAG),
	});
	const tokens = summarizeCollectedRun(run);
	stdout.write(args.includes(TABLE_FLAG) ? renderTokensTable(tokens, costsOfRun(run, defaultPrices(pricesFile))) : `${JSON.stringify(tokens)}\n`);
	return EXIT_OK;
}

function diffMeasurement(args: string[]) {
	const [flag, base] = args;
	if (args.length === 1 && flag === WORKTREE_FLAG) return (cwd: string) => worktreeDiffSize({ cwd });
	if (args.length === 2 && flag === BASE_FLAG && isFlagValue(base)) return (cwd: string) => branchDiffSize({ cwd, base });
	return null;
}

export function runDiff(args: string[], { stdout, stderr }: Output) {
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

function readBlockArgument(args: string[], index: number, parsed: BlockArguments) {
	const argument = args[index] as string;
	if (argument === CODEX_FLAG) parsed.codex = true;
	else if (argument === WORKTREE_FLAG) parsed.diffArgs.push(argument);
	else if (argument === BASE_FLAG) {
		const base = args[index + 1];
		if (!isFlagValue(base)) return null;
		parsed.diffArgs.push(argument, base);
		return index + 1;
	} else if (argument.startsWith(FLAG_PREFIX)) return null;
	else parsed.operands.push(argument);
	return index;
}

function parseBlockArgs(args: string[]) {
	const parsed: BlockArguments = { operands: [], diffArgs: [], codex: false };
	for (let index = 0; index < args.length; index++) {
		const consumed = readBlockArgument(args, index, parsed);
		if (consumed === null) return null;
		index = consumed;
	}
	if (parsed.operands.length !== BLOCK_OPERANDS) return null;
	if (parsed.diffArgs.length > 0 && diffMeasurement(parsed.diffArgs) === null) return null;
	return parsed;
}

function measuredDiff(diffArgs: string[]) {
	const measure = diffMeasurement(diffArgs);
	if (measure === null) return { diff: null, diffError: null };
	try {
		return { diff: measure(process.cwd()), diffError: null };
	} catch (error) {
		return { diff: null, diffError: `error: ${errorDetail(error)}` };
	}
}

function runInputsOf({ operands, codex }: BlockArguments): BlockInputs {
	const [log, metricsFile] = operands as [string, string];
	return {
		metricsText: readOptionalText(metricsFile),
		events: codex ? null : readEventsLog(log),
		sessionLog: sessionLogBeside(metricsFile),
		refsLog: readOptionalText(join(dirname(metricsFile), REFS_LOG_NAME)),
		codex,
	};
}

function unavailableReasonOf(metricsText: string | null) {
	if (metricsText === null) return MISSING_METRICS_REASON;
	return metricsText.trim() === '' ? EMPTY_METRICS_REASON : null;
}

function runWithBlock(command: string, render: Render) {
	return (args: string[], { stdout, stderr, pricesFile }: CommandOutput) => {
		const parsed = parseBlockArgs(args);
		if (parsed === null) {
			stderr.write(
				`run-metrics: ${command} takes an events log, a metrics file and optionally ${CODEX_FLAG} and ${BASE_FLAG} <ref> or ${WORKTREE_FLAG}\n${USAGE}\n`,
			);
			return EXIT_USAGE;
		}
		const inputs = runInputsOf(parsed);
		stdout.write(render(buildRunMetricsBlock({ ...inputs, ...measuredDiff(parsed.diffArgs) }), inputs, pricesFile));
		return EXIT_OK;
	};
}

function renderSectionOfRun(block: RunMetricsBlock, inputs: BlockInputs, pricesFile: string) {
	const reason = unavailableReasonOf(inputs.metricsText);
	if (reason !== null) return renderUnavailableSection(reason);
	return renderMetricsSection(block, costsOfRun(collectRunEvents(inputs), defaultPrices(pricesFile)));
}

export const runBlock = runWithBlock(BLOCK_COMMAND, (block) => `${renderRunMetricsComment(block)}\n`);
export const runSection = runWithBlock(SECTION_COMMAND, renderSectionOfRun);
