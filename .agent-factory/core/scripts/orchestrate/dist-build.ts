import { spawnSync } from 'node:child_process';
import { OUTPUT_MAX_BUFFER } from '../run-state/git.ts';
import { RUNS } from '../run-state/record.ts';
import { read, write } from './io.ts';
import { accept, accepted } from './run-record.ts';
import { Stop } from './signals.ts';
import type { Run } from './types.ts';

const TAIL_LINES = 40;

function failure(run: Run, command: string, log: string): Stop {
	const tail = read(run, log).trimEnd().split('\n').slice(-TAIL_LINES).join('\n');
	return new Stop(`dist_build failed: ${command}\n${tail}\n(whole output: ${log})`, 'early', { failed: 'dist_build' });
}

export function buildDist(run: Run, number: number) {
	const command = run.binding.tests.verification.dist_build;
	if (command === undefined || command === 'none') return;
	const mark = `dist_build_run${number}`;
	const log = `${RUNS}/${mark}.log`;
	if (accepted(run, `${mark}_failed`)) throw failure(run, command, log);
	if (accepted(run, mark)) return;
	const built = spawnSync('bash', ['-c', command], { cwd: run.cwd, encoding: 'utf8', maxBuffer: OUTPUT_MAX_BUFFER });
	if (built.status === 0) return accept(run, mark);
	write(run, log, `${built.stdout}${built.stderr}`);
	accept(run, `${mark}_failed`);
	throw failure(run, command, log);
}
