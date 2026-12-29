import { lastEnd } from '../run-state/record.ts';
import { Refusal } from '../run-state/refusal.ts';
import { main as runState } from '../run-state/main.ts';
import { halt } from './blocks.ts';
import { endRun, isAnswered, isEndRun, replayEndRuns } from './end-run.ts';
import { has, metrics, read, write } from './io.ts';
import { STOPPED, SUMMARY } from './paths.ts';
import { revertPlanner, writeResult } from './result.ts';
import { accept, accepted, once } from './run-record.ts';
import { Stop } from './signals.ts';
import type { Run } from './types.ts';
import { describeVerdict } from './verdicts.ts';

export type Ending = { stop: string | null; end: string; delivery: number };

export function recordEnd(run: Run, end: string): string | null {
	if (lastEnd(metrics(run)) === end) return null;
	const result = runState([`end=${end}`], { cwd: run.cwd, now: run.now });
	return result.code === 0 ? null : result.stderr.trim();
}

function requireSummary(run: Run, stop: string | null, fragments: string[]) {
	if (has(run, SUMMARY)) return;
	halt(run, {
		id: 'summary',
		title: stop ? `stopped: ${stop}; write ${SUMMARY}` : `write ${SUMMARY}`,
		fragments: [...fragments, 'summary'],
		notes: run.plan && /^round 1 /m.test(metrics(run)) ? describeVerdict(run, 'none', run.round) : [],
	});
}

const stoppedMark = (delivery: number) => `end_stopped${delivery}`;

const stoppedRun = (reason: string) => new Stop(reason, 'early');

function stopRedRecord(run: Run, delivery: number, reason: string): never {
	write(run, STOPPED, `${reason}\n`);
	accept(run, stoppedMark(delivery));
	throw stoppedRun(reason);
}

function throwRecordedStop(run: Run, delivery: number) {
	if (!accepted(run, stoppedMark(delivery))) return;
	replayEndRuns(run, delivery);
	throw stoppedRun(read(run, STOPPED).trim());
}

function closeRun(run: Run, { end, delivery }: Ending) {
	const approving = end === 'approved' && Boolean(run.plan);
	const replayed = approving && isEndRun(run, delivery);
	if (replayed) replayEndRuns(run, delivery);
	let refusal = recordEnd(run, end);
	const isRed = () => approving && Boolean(refusal?.includes('verified green'));
	if (!replayed && isRed()) {
		endRun(run);
		replayEndRuns(run, delivery);
		refusal = recordEnd(run, end);
	}
	if (isRed()) stopRedRecord(run, delivery, refusal as string);
	if (refusal && end !== 'early') throw new Refusal(refusal);
}

export function terminal(run: Run, ending: Ending, fragments: string[] = []) {
	if (run.plan) revertPlanner(run);
	if (ending.end === 'approved') throwRecordedStop(run, ending.delivery);
	if (isAnswered(run, ending.delivery)) return replayEndRuns(run, ending.delivery);
	requireSummary(run, ending.stop, fragments);
	closeRun(run, ending);
	if (/^review start /m.test(metrics(run))) once(run, /^review end /m, 'review:end');
	writeResult(run, ending);
}
