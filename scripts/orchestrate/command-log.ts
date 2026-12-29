import { spawnSync } from 'node:child_process';
import { OUTPUT_MAX_BUFFER } from '../run-state/git.ts';
import { read, write } from './io.ts';
import type { Run } from './types.ts';

const TAIL_LINES = 40;

export function runLogged(run: Run, command: string, log: string): boolean {
	const ran = spawnSync('bash', ['-c', command], { cwd: run.cwd, encoding: 'utf8', maxBuffer: OUTPUT_MAX_BUFFER });
	if (ran.status === 0) return true;
	write(run, log, `${ran.stdout}${ran.stderr}`);
	return false;
}

export function failureText(run: Run, command: string, log: string): string {
	const tail = read(run, log).trimEnd().split('\n').slice(-TAIL_LINES).join('\n');
	return `${command}\n${tail}\n(whole output: ${log})`;
}
