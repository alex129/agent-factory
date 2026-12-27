import { appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { importingFiles } from '../context/ctx-consumers.ts';
import { REFS_LOG_NAME } from '../run-metrics/lsp.ts';
import type { RefsRecord } from '../run-metrics/types.ts';
import { RUNS } from '../run-state/record.ts';
import type { Result } from './ask.ts';

type Call = { form: RefsRecord['form']; results: Result[]; ms: number; ok: boolean };

function newFilesOf(root: string, results: Result[]) {
	const used = results.filter(({ uses }) => uses.length > 0);
	const declaring = [...new Set(used.map(({ file }) => file))];
	const found = declaring.flatMap((file) => {
		const known = new Set([file, ...importingFiles(root, file)]);
		const paths = used.filter((result) => result.file === file).flatMap(({ uses }) => uses.map((use) => use.path));
		return paths.filter((path) => !known.has(path));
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
