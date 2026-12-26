import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { recordedEpic } from '../run-state/record.ts';
import { Refusal } from '../run-state/refusal.ts';
import { unique } from './environments.ts';
import { metrics, remove } from './io.ts';
import { ENGINE, PROTECTED_LOCK } from './paths.ts';
import { Halt } from './signals.ts';
import type { Run, Step } from './types.ts';

function modeFile(run: Run, folder: string, name: string, label: string): string {
	const file = resolve(run.cwd, run.modes, 'orchestrator', folder, `${name}.md`);
	if (!existsSync(file)) throw new Refusal(`${label} ${file} is missing: run next with --modes <dir>`);
	return readFileSync(file, 'utf8');
}

const fragment = (run: Run, name: string) => modeFile(run, 'steps', name, 'step fragment').replace(/\s+$/, '');

export function template(run: Run, name: string, values: Record<string, string>): string {
	const text = modeFile(run, 'launch', name, 'launch template');
	return Object.entries(values).reduce((result, [key, value]) => result.split(`<<${key}>>`).join(value), text);
}

const thenLine = (run: Run) => `Then: ${ENGINE} next --modes ${run.modes}${run.noPr ? ' --no-pr' : ''}`;

function nextLines(run: Run, id: string): string[] {
	const epic = id === 'done' ? recordedEpic(metrics(run)) : undefined;
	return epic === undefined ? [] : [`Next: /explore-implement ${epic}${run.noPr ? ' --no-pr' : ''}`];
}

export function block(run: Run, { id, title, fragments = [], notes = [], launches = [], commands = [], last = false }: Step): string {
	if (id === 'done' || id === 'stopped') remove(run, PROTECTED_LOCK);
	return [
		`Step: ${id} — ${title}`,
		...fragments.map((name) => fragment(run, name)),
		...notes,
		...launches.map((launch) => `Launch: ${launch.role} ${launch.file}   (all in one message; the agent's prompt is \`Prompt: ${launch.file}\`)`),
		...unique([...run.pushes, ...commands]).map((command) => `Run: ${command}`),
		...nextLines(run, id),
		...(last ? [] : [run.follow ?? thenLine(run)]),
	].join('\n');
}

export function halt(run: Run, step: Step): never {
	throw new Halt(block(run, step));
}
