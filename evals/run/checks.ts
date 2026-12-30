import { sumOf } from './numbers.ts';
import { reviewChecks } from './review.ts';
import { checkIdsOf, kindOf, PROCESS_CHECK_IDS } from './spec.ts';
import type { Aggregate, CaseSpec, Checks, Judge, RepResult } from './types.ts';

function tally(outcomes: [string, boolean][]) {
	const checks: Checks = {};
	for (const [id, pass] of outcomes) {
		checks[id] = { passed: (checks[id]?.passed ?? 0) + (pass ? 1 : 0), total: (checks[id]?.total ?? 0) + 1 };
	}
	return checks;
}

export function checksOf(result: RepResult, spec: Partial<CaseSpec>): Record<string, boolean> {
	if (kindOf(spec) === 'review') return reviewChecks(result, spec);
	const failedAll = result.timedOut === true || result.state === 'timeout' || result.state === 'error' || result.error !== undefined;
	const passed = (id: string) =>
		PROCESS_CHECK_IDS.includes(id) ? result.process?.checks?.find((check) => check.id === id)?.pass !== false : result.graders?.[id] === true;
	const ids = checkIdsOf(spec, result.plain).filter((id) => id !== 'mutation' || 'mutation' in result);
	return Object.fromEntries(ids.map((id) => [id, !failedAll && passed(id)]));
}

export function sumChecks(results: RepResult[], spec: Partial<CaseSpec>) {
	return tally(results.flatMap((result) => Object.entries(checksOf(result, spec))));
}

export function judgeChecks(judges: Pick<Judge, 'criteria'>[]) {
	return tally(judges.flatMap(({ criteria }) => Object.entries(criteria).map(([id, { pass }]): [string, boolean] => [id, pass])));
}

export function failuresByCheck(aggregates: Pick<Aggregate, 'checks'>[]) {
	const failures: Record<string, { failed: number; total: number }> = {};
	for (const aggregate of aggregates) {
		for (const [id, { passed, total }] of Object.entries(aggregate.checks ?? {})) {
			failures[id] = { failed: (failures[id]?.failed ?? 0) + total - passed, total: (failures[id]?.total ?? 0) + total };
		}
	}
	return failures;
}

export function checksTotals(aggregates: Pick<Aggregate, 'checks'>[]) {
	const entries = aggregates.flatMap((aggregate) => Object.values(aggregate.checks ?? {}));
	return { passed: sumOf(entries.map(({ passed }) => passed)), total: sumOf(entries.map(({ total }) => total)) };
}
