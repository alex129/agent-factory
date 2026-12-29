import { RUNS } from '../run-state/record.ts';
import { failureText, runLogged } from './command-log.ts';
import { accept, accepted } from './run-record.ts';
import { Stop } from './signals.ts';
import type { Run } from './types.ts';

function failure(run: Run, command: string, log: string): Stop {
	return new Stop(`dist_build failed: ${failureText(run, command, log)}`, 'early', { failed: 'dist_build' });
}

export function buildDist(run: Run, number: number) {
	const command = run.binding.tests.verification.dist_build;
	if (command === undefined || command === 'none') return;
	const mark = `dist_build_run${number}`;
	const log = `${RUNS}/${mark}.log`;
	if (accepted(run, `${mark}_failed`)) throw failure(run, command, log);
	if (accepted(run, mark)) return;
	if (runLogged(run, command, log)) return accept(run, mark);
	accept(run, `${mark}_failed`);
	throw failure(run, command, log);
}
