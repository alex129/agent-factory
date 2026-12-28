import { testKinds } from '../project-binding/test-declarations.ts';
import { endLine, METRICS, RUNS } from '../run-state/record.ts';
import { halt } from './blocks.ts';
import { failureText, runLogged } from './command-log.ts';
import { unique } from './environments.ts';
import { metrics, write } from './io.ts';
import { requiredPlan } from './plan.ts';
import { accept, accepted } from './run-record.ts';
import { recordEnd } from './terminal.ts';
import type { Run } from './types.ts';

const MARK = 'ready';
const LOG = `${RUNS}/ready.log`;

function readyCommands(run: Run): string[] {
	const planned = new Set(requiredPlan(run).entries.flatMap((entry) => entry.envs.map((env) => env.env)));
	const kinds = testKinds(run.binding).filter((kind) => planned.has(kind.environment));
	return unique(kinds.flatMap((kind) => kind.ready ?? []));
}

function stopNotReady(run: Run, command: string): never {
	recordEnd(run, 'early');
	return halt(run, {
		id: MARK,
		title: 'stopped: a ready command failed before any code was written',
		notes: [`ready failed: ${failureText(run, command, LOG)}`, 'Fix it, then run `next` again.'],
		last: true,
	});
}

function forgetEarlyEnd(run: Run) {
	const lines = metrics(run).split('\n');
	const kept = lines.filter((line) => line !== endLine('early'));
	if (kept.length < lines.length) write(run, METRICS, kept.join('\n'));
}

export function proveReady(run: Run) {
	if (accepted(run, MARK) || /^implement start /m.test(metrics(run))) return;
	const commands = readyCommands(run);
	const failed = commands.find((command) => !runLogged(run, command, LOG));
	if (failed !== undefined) stopNotReady(run, failed);
	forgetEarlyEnd(run);
	if (commands.length > 0) accept(run, MARK);
}
