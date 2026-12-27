import { parseJsonLines } from '../../hooks/lib/json-lines.ts';
import type { LspTotals, RefsRecord } from './types.ts';

export const REFS_LOG_NAME = 'refs.jsonl';

export function lspTotalsOf(refsLog: string): LspTotals {
	const records = parseJsonLines(refsLog) as unknown as RefsRecord[];
	const total = (key: 'symbols' | 'references' | 'newFiles' | 'empty' | 'ms') => records.reduce((sum, record) => sum + record[key], 0);
	return {
		calls: records.length,
		failed: records.filter((record) => !record.ok).length,
		symbols: total('symbols'),
		references: total('references'),
		newFiles: total('newFiles'),
		empty: total('empty'),
		ms: total('ms'),
	};
}
