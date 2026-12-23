import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appendRecordLines, metricsPath, readMetrics } from './files.ts';
import { ENTRY_PREFIXES, entryLine, RUNS, registeredIds } from './record.ts';
import { Refusal } from './refusal.ts';
import type { CommandContext, CommandResult } from './types.ts';

function nextId(cwd: string, prefix: string): string {
	const files = readdirSync(join(cwd, RUNS)).map((name) => name.match(/^entry_(.+)\.md$/)?.[1]);
	const numbers = [...registeredIds(readMetrics(cwd)), ...files]
		.filter((id): id is string => id?.startsWith(prefix) === true && /^\d+$/.test(id.slice(1)))
		.map((id) => Number(id.slice(1)));
	return `${prefix}${Math.max(0, ...numbers) + 1}`;
}

export function entry(args: string[], { cwd, input }: CommandContext): CommandResult {
	const [kind] = args;
	if (args.length !== 1 || !Object.hasOwn(ENTRY_PREFIXES, kind) || !input?.trim()) {
		throw new Refusal('entry needs <decision|followup|doubt> and the text on stdin');
	}
	mkdirSync(join(cwd, RUNS), { recursive: true });
	const id = nextId(cwd, ENTRY_PREFIXES[kind]);
	writeFileSync(join(cwd, RUNS, `entry_${id}.md`), `${input.replace(/\n+$/, '')}\n`);
	appendRecordLines(metricsPath(cwd), [entryLine(kind, id)]);
	return { code: 0, stdout: `${id}\n`, stderr: '' };
}
