import { lastEnd } from '../run-state/record.ts';
import { Refusal } from '../run-state/refusal.ts';
import { main as runState } from '../run-state/main.ts';
import { halt } from './blocks.ts';
import { endRun, isAnswered, isEndRun, replayEndRuns } from './end-run.ts';
import { has, metrics } from './io.ts';
import { SUMMARY } from './paths.ts';
import { revertPlanner, writeResult } from './result.ts';
import { once } from './run-record.ts';
import type { Run } from './types.ts';
import { describeVerdict } from './verdicts.ts';

export type Ending = { stop: string | null; end: string; delivery: number };

function recordEnd(run: Run, end: string): string | null {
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

function closeRun(run: Run, { end, delivery }: Ending) {
	let refusal = recordEnd(run, end);
	while (end === 'approved' && run.plan && (refusal?.includes('verified green') || isEndRun(run, delivery))) {
		endRun(run);
		refusal = recordEnd(run, end);
	}
	if (refusal && end !== 'early') throw new Refusal(refusal);
}

export function terminal(run: Run, ending: Ending, fragments: string[] = []) {
	if (run.plan) revertPlanner(run);
	if (isAnswered(run, ending.delivery)) return replayEndRuns(run, ending.delivery);
	requireSummary(run, ending.stop, fragments);
	closeRun(run, ending);
	if (/^review start /m.test(metrics(run))) once(run, /^review end /m, 'review:end');
	writeResult(run, ending);
}
