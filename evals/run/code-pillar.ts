import { significantChanges, verdictOf } from './changes.ts';
import { failuresByCheck, judgeChecks } from './checks.ts';
import { sumOf } from './numbers.ts';
import { NO_DATA } from './statistics.ts';
import type { Aggregate, Calibration, Judge, JudgeReference, Pillar } from './types.ts';

export const NO_DATA_JUDGE_CHANGED = 'no data (judge changed)';
export const INFORMATIONAL = 'informational';
export const STALE_CALIBRATION = 'informational (stale calibration)';
const COUNTING_GATE = { items: 10, yes: 2, no: 2, accuracy: 0.9, agreement: 0.9 };

function countingCriteria(calibration: Calibration | undefined) {
	return Object.entries(calibration ?? {})
		.filter(([id, entry]) => {
			const scores = entry as Record<string, number>;
			return /^J\d+$/.test(id) && Object.entries(COUNTING_GATE).every(([key, minimum]) => (scores[key] ?? Number.NaN) >= minimum);
		})
		.map(([id]) => id);
}

function sameJudge(recorded: Judge, judge: JudgeReference) {
	return recorded.model === judge.model && recorded.promptSha256 === judge.promptSha256 && recorded.schemaSha256 === judge.schemaSha256;
}

function isStale({ calibration, promptSha256, schemaSha256 }: JudgeReference) {
	return calibration !== undefined && (calibration.promptSha256 !== promptSha256 || calibration.schemaSha256 !== schemaSha256);
}

export function codePillar(current: Aggregate[], baseline: Aggregate[], judge: JudgeReference): Pillar {
	const sides = [current, baseline].map((aggregates) => aggregates.flatMap((aggregate) => aggregate.judges ?? []));
	const noJudge = sumOf([...current, ...baseline].map((aggregate) => aggregate.judgeNull ?? 0));
	const worse: string[] = [];
	const better: string[] = [];
	const notCounted: string[] = [];
	const result = { worse, better, notCounted, noJudge };
	if (sides.some((judges) => judges.length === 0)) return { ...result, verdict: NO_DATA };
	const matching = sides.map((judges) => judges.filter((recorded) => sameJudge(recorded, judge)));
	if (matching.some((judges) => judges.length === 0)) return { ...result, verdict: NO_DATA_JUDGE_CHANGED };
	const stale = isStale(judge);
	const counting = stale ? [] : countingCriteria(judge.calibration);
	const [now = {}, before = {}] = matching.map((judges) => failuresByCheck([{ checks: judgeChecks(judges) }]));
	for (const { id, text, direction } of significantChanges(now, before)) {
		if (!counting.includes(id)) notCounted.push(text);
		else if (direction === 'worse') worse.push(text);
		else better.push(text);
	}
	if (counting.length === 0) return { ...result, verdict: stale ? STALE_CALIBRATION : INFORMATIONAL };
	return { ...result, verdict: verdictOf(worse, better) };
}
