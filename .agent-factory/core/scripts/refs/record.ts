import { appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { importingFiles } from '../context/ctx-consumers.ts';
import { REFS_LOG_NAME } from '../run-metrics/lsp.ts';
import type { RefsRecord } from '../run-metrics/types.ts';
import { RUNS } from '../run-state/record.ts';
import type { Result } from './ask.ts';

type Call = { form: RefsRecord['form']; results: Result[]; ms: number; ok: boolean };

function newFilesOf(root: string, results: Result[]) {
	const found = results.flatMap(({ file, uses }) => {
		if (uses.length === 0) return [];
		const known = new Set([file, ...importingFiles(root, file)]);
		return uses.map((use) => use.path).filter((path) => !known.has(path));
	});
	return new Set(found).size;
}

export function recordCall(root: string, { form, results, ms, ok }: Call) {
	const directory = join(root, RUNS);
	if (!existsSync(directory)) return;
	const line: RefsRecord = {
		form,
		symbols: results.length,
		references: results.reduce((total, { uses }) => total + uses.length, 0),
		newFiles: newFilesOf(root, results),
		empty: results.filter((result) => result.namedIn !== undefined).length,
		ms,
		ok,
	};
	appendFileSync(join(directory, REFS_LOG_NAME), `${JSON.stringify(line)}\n`);
}
