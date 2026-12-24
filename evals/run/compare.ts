import { significantChanges, verdictOf } from './changes.ts';
import { failuresByCheck } from './checks.ts';
import { codePillar } from './code-pillar.ts';
import { geometricMean } from './numbers.ts';
import { logRatioCi, NO_DATA } from './statistics.ts';
import type { Aggregate, Aggregates, CaseDiff, Comparison, JudgeReference, Pillar } from './types.ts';

function ratioOf(current: number[], baseline: number[]) {
	const now = geometricMean(current);
	const before = geometricMean(baseline);
	return now === null || before === null ? null : now / before;
}

function qualityPillar(current: Aggregate[], baseline: Aggregate[]): Pillar {
	const now = failuresByCheck(current);
	const changes = significantChanges(now, failuresByCheck(baseline));
	const worse = changes.filter((change) => change.direction === 'worse').map((change) => change.text);
	const better = changes.filter((change) => change.direction === 'better').map((change) => change.text);
	if (Object.keys(now).length === 0) return { verdict: NO_DATA, worse, better };
	return { verdict: verdictOf(worse, better), worse, better };
}

interface Sides {
	shared: string[];
	current: Aggregates;
	baseline: Aggregates;
}

function efficiencyPillar({ shared, current, baseline }: Sides, field: 'repTokens' | 'repCosts' | 'repTimeMs'): Pillar {
	const byCase = (aggregates: Aggregates) => Object.fromEntries(shared.map((id) => [id, aggregates[id]?.[field] ?? []]));
	return logRatioCi(byCase(current), byCase(baseline)) ?? { ratio: null, low: null, high: null, verdict: NO_DATA };
}

function caseDiff(current: Aggregate, baseline: Aggregate | undefined): CaseDiff {
	if (baseline === undefined) return { baseline: false };
	return {
		baseline: true,
		tokensRatio: ratioOf(current.repTokens, baseline.repTokens),
		timeRatio: ratioOf(current.repTimeMs, baseline.repTimeMs),
		checks: baseline.checks,
	};
}

export function compareRuns(current: Aggregates, baseline: Aggregates, judge: JudgeReference = {}): Comparison {
	const shared = Object.keys(current).filter((id) => baseline[id] !== undefined);
	const sides = { shared, current, baseline };
	const picked = (aggregates: Aggregates) => shared.flatMap((id) => aggregates[id] ?? []);
	return {
		cases: Object.fromEntries(Object.entries(current).map(([id, aggregate]) => [id, caseDiff(aggregate, baseline[id])])),
		pillars: {
			quality: qualityPillar(picked(current), picked(baseline)),
			tokens: efficiencyPillar(sides, 'repTokens'),
			cost: efficiencyPillar(sides, 'repCosts'),
			time: efficiencyPillar(sides, 'repTimeMs'),
			code: codePillar(picked(current), picked(baseline), judge),
		},
	};
}
