import { sumChecks } from './checks.ts';
import { isMeasure, median, medianOrNull, sumOf } from './numbers.ts';
import { reviewTally } from './review-report.ts';
import { kindOf } from './spec.ts';
import type { Aggregate, CaseSpec, HiddenTestCounts, RepResult } from './types.ts';

export const PROCESS_COUNTERS = ['fixRounds', 'verificationFailures', 'agents', 'decisions', 'doubts'];

function counterMedian(key: string, processed: RepResult[]) {
	const values = processed.map((result) => result.process?.counters[key]);
	if (key !== 'agents') return median(values.map((value) => value ?? 0));
	const measured = values.filter((value): value is number => Number.isFinite(value));
	return measured.length === 0 ? null : median(measured);
}

function sumHiddenTestCounts(results: RepResult[]) {
	const counted = results
		.map((result) => result.hiddenTestCounts)
		.filter((counts): counts is HiddenTestCounts => counts !== null && counts !== undefined);
	return counted.length === 0 ? null : { passed: sumOf(counted.map((counts) => counts.passed)), total: sumOf(counted.map((counts) => counts.total)) };
}

function gradersOf(results: RepResult[], processed: RepResult[]) {
	const graderNames = [...new Set(results.flatMap((result) => Object.keys(result.graders ?? {})))];
	return Object.fromEntries(
		graderNames.map((name) => [name, (name === 'process' ? processed : results).every((result) => result.graders?.[name] === true)]),
	);
}

function processSummary(processed: RepResult[]) {
	const failed = processed.flatMap((result) => (result.process?.checks ?? []).filter((check) => !check.pass).map((check) => check.id));
	return {
		processFailures: [...new Set(failed)].sort(),
		counters: processed.length === 0 ? undefined : Object.fromEntries(PROCESS_COUNTERS.map((key) => [key, counterMedian(key, processed)])),
	};
}

function stateOf(result: RepResult) {
	return result.state ?? (result.timedOut === true ? 'timeout' : 'complete');
}

function isComplete(result: RepResult) {
	return stateOf(result) === 'complete' && result.timedOut !== true && result.error === undefined;
}

export function aggregateCase(
	results: RepResult[],
	{ spec, costs = [] }: { spec?: CaseSpec | undefined; costs?: (number | null)[] } = {},
): Aggregate {
	const processed = results.filter((result) => result.process !== undefined);
	const graders = gradersOf(results, processed);
	const states = results.map(stateOf);
	const completeIndexes = results.flatMap((result, index) => (isComplete(result) ? [index] : []));
	const completed = results.filter(isComplete);
	const repTokens = completed.map((result) => result.tokens).filter(isMeasure);
	const repTimeMs = completed.map((result) => result.timeMs).filter(isMeasure);
	return {
		pass: results.every((result) => result.pass === true),
		passing: results.filter((result) => result.pass === true).length,
		checks: spec === undefined ? undefined : sumChecks(results, spec),
		...(spec !== undefined && kindOf(spec) === 'review' ? { review: reviewTally(results, spec) } : {}),
		hiddenTestCounts: sumHiddenTestCounts(results),
		judges: results.flatMap((result) => (result.judge ? [result.judge] : [])),
		judgeNull: results.filter((result) => result.judge === null).length,
		repTokens,
		repTimeMs,
		repCosts: completeIndexes.map((index) => costs[index]).filter(isMeasure),
		graders,
		...processSummary(processed),
		tokens: medianOrNull(repTokens),
		timeMs: medianOrNull(repTimeMs),
		reviewRounds: medianOrNull(completed.map((result) => result.reviewRounds)),
		reps: results.length,
		timedOut: results.filter((result) => result.timedOut === true).length,
		incomplete: states.filter((state) => state === 'incomplete').length,
		states,
		mutationScore: medianOrNull(results.map((result) => result.mutation?.score).filter((score) => Number.isFinite(score))),
		mutationErrors: results.filter((result) => result.mutation?.error !== undefined).length,
	};
}
