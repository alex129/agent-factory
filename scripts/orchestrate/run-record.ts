import { main as runState } from '../run-state/main.ts';
import { ENTRY_PREFIXES, isAccepted } from '../run-state/record.ts';
import { Refusal } from '../run-state/refusal.ts';
import { metrics, read, runFiles } from './io.ts';
import type { Run } from './types.ts';

export function ops(run: Run, ...names: string[]) {
	const result = runState(names, { cwd: run.cwd, now: run.now });
	if (result.code !== 0) throw new Refusal(`run-state ${names.join(' ')}: ${result.stderr.trim()}`);
}

export function once(run: Run, pattern: RegExp, ...names: string[]) {
	if (!pattern.test(metrics(run))) ops(run, ...names);
}

export const accepted = (run: Run, name: string) => isAccepted(metrics(run), name);

export function accept(run: Run, name: string) {
	if (!accepted(run, name)) ops(run, `accept:${name}`);
}

export function register(run: Run, kind: 'decision' | 'followup' | 'doubt', text: string) {
	const files = runFiles(run, new RegExp(`^entry_${ENTRY_PREFIXES[kind]}\\d+\\.md$`));
	if (files.some((file) => read(run, file).trim() === text)) return;
	const result = runState(['entry', kind], { cwd: run.cwd, now: run.now, input: text });
	if (result.code !== 0) throw new Refusal(`run-state entry ${kind}: ${result.stderr.trim()}`);
}
