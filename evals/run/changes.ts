import { fisherOneSided } from './statistics.ts';

const SIGNIFICANCE = 0.05;

type Failures = Record<string, { failed: number; total: number }>;

export function significantChanges(now: Failures, before: Failures) {
	return Object.entries(now).flatMap(([id, current]) => {
		const previous = before[id];
		if (previous === undefined) return [];
		const text = `${id} ${current.failed}/${current.total} vs ${previous.failed}/${previous.total}`;
		if (fisherOneSided(previous.failed, previous.total, current.failed, current.total) < SIGNIFICANCE) {
			return [{ id, text, direction: 'worse' }];
		}
		if (fisherOneSided(current.failed, current.total, previous.failed, previous.total) < SIGNIFICANCE) {
			return [{ id, text, direction: 'better' }];
		}
		return [];
	});
}

export function verdictOf(worse: string[], better: string[]) {
	if (worse.length > 0) return 'worse';
	return better.length > 0 ? 'better' : 'no change detected';
}
