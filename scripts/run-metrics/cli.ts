import { readFileSync } from 'node:fs';
import { parseJsonLines } from '../../hooks/lib/json-lines.ts';

export const BASE_FLAG = '--base';
export const WORKTREE_FLAG = '--worktree';
export const CODEX_FLAG = '--codex';
export const TABLE_FLAG = '--table';
export const FLAG_PREFIX = '--';
export const TOKENS_COMMAND = 'tokens';
export const BLOCK_COMMAND = 'block';
export const SECTION_COMMAND = 'section';
export const ENTRIES_COMMAND = 'entries';
export const DIFF_COMMAND = 'diff';
export const CONTEXT_COMMAND = 'context';
export const THRESHOLD_FLAG = '--threshold';
export const PRICES_FLAG = '--prices';
export const JSON_FLAG = '--json';
export const EXIT_OK = 0;
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;
export const USAGE = [
	'usage: node .agent-factory/bin/run-metrics.mjs [--json] [--prices <file>]',
	'       node .agent-factory/bin/run-metrics.mjs tokens <events log> <metrics file> [--codex] [--table]',
	'       node .agent-factory/bin/run-metrics.mjs block <events log> <metrics file> [--codex] [--base <ref> | --worktree]',
	'       node .agent-factory/bin/run-metrics.mjs section <events log> <metrics file> [--codex] [--base <ref> | --worktree]',
	'       node .agent-factory/bin/run-metrics.mjs entries <metrics file> <doubts|decisions|follow-ups>',
	'       node .agent-factory/bin/run-metrics.mjs diff --base <ref> | --worktree',
	'       node .agent-factory/bin/run-metrics.mjs context <events log> <agent id> [--threshold <n>]',
].join('\n');

export function errorDetail(error: unknown) {
	const failure = error as { stderr?: unknown; message?: unknown } | null | undefined;
	return failure?.stderr ? String(failure.stderr).trim() : String(failure?.message ?? error);
}

export function readOptionalText(file: string) {
	try {
		return readFileSync(file, 'utf8');
	} catch {
		return null;
	}
}

export function readEventsLog(file: string) {
	const text = readOptionalText(file);
	return text === null ? null : parseJsonLines(text);
}

export function isFlagValue(value: unknown): value is string {
	return typeof value === 'string' && !value.startsWith(FLAG_PREFIX);
}

export function readPriceTable(file: string) {
	try {
		return { prices: JSON.parse(readFileSync(file, 'utf8')), error: null };
	} catch (error) {
		return { prices: null, error: errorDetail(error) };
	}
}
