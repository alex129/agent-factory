import { launchPrefix } from '../run-state/record.ts';
import { has, metrics } from './io.ts';
import { attempts } from './launches.ts';
import { answerFile } from './paths.ts';
import { accept, accepted } from './run-record.ts';
import type { Run } from './types.ts';
import { verificationEnvironments, verifyWithRetry } from './verification.ts';

export const deliverName = (turn: number) => (turn === 1 ? 'deliver' : `deliver-r${turn}`);

const nextEndRun = (run: Run) => `end_run${run.verifyRuns + 1}`;

export function endRun(run: Run) {
	accept(run, nextEndRun(run));
	verifyWithRetry(run, verificationEnvironments(run, run.files));
}

export function isEndRun(run: Run, turn: number): boolean {
	if (accepted(run, nextEndRun(run))) return true;
	const lines = metrics(run).split('\n');
	const delivery = lines.findIndex((line) => line.startsWith(launchPrefix(`${deliverName(turn)} `)));
	return lines.slice(0, delivery + 1).some((line) => line.startsWith(launchPrefix(`verify_run${run.verifyRuns + 1}_`)));
}

export function replayEndRuns(run: Run, turn: number) {
	while (isEndRun(run, turn)) endRun(run);
}

export function isAnswered(run: Run, turn: number): boolean {
	const name = deliverName(turn);
	return attempts(run, name) > 0 && has(run, answerFile(name));
}
