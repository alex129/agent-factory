import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Baselines } from './baselines.ts';
import { compareRuns } from './compare.ts';
import { overallVerdict } from './expectation.ts';
import { expectationLine } from './format.ts';
import { readPrices } from './prices.ts';
import { aggregateRun, storedBlocks } from './results.ts';
import { buildSummary, type KindSummary } from './summary.ts';
import { formatTerminalSummary } from './terminal.ts';
import type { Expectation, JudgeReference, Kind, Plan } from './types.ts';

interface Report {
	runDir: string;
	runId: string;
	plan: Plan;
	runKinds: Kind[];
	idsOfKind: (kind: Kind) => string[];
	baselines: Baselines;
	judge: JudgeReference;
	expectation: Expectation;
}

function kindSummaries({ runDir, plan, runKinds, idsOfKind, baselines, judge }: Report) {
	const kinds: Record<Kind, KindSummary> = {};
	for (const kind of runKinds) {
		const cases = aggregateRun(runDir, idsOfKind(kind), { reps: plan.reps, model: plan.model });
		const baseline = baselines[kind];
		const comparison = baseline === undefined ? undefined : compareRuns(cases, baseline.cases, judge);
		kinds[kind] = { baseline: baseline?.id, cases, comparison };
	}
	return kinds;
}

export function writeSummary(report: Report) {
	const { runDir, runId, plan, expectation } = report;
	const { model, reps, cases: caseIds } = plan;
	const kinds = kindSummaries(report);
	const overall = overallVerdict(
		expectation,
		Object.fromEntries(Object.entries(kinds).flatMap(([kind, { comparison }]) => (comparison === undefined ? [] : [[kind, comparison.pillars]]))),
	);
	const blocks = storedBlocks(runDir, caseIds, { reps, model });
	writeFileSync(join(runDir, 'summary.md'), buildSummary({ commit: runId, model, blocks, prices: readPrices(), expectation, overall, kinds }));
	return { kinds, overall };
}

export function terminalReport({ plan, expectation }: Report, { kinds, overall }: ReturnType<typeof writeSummary>) {
	const { commit, model, reps } = plan;
	return formatTerminalSummary({
		commit,
		model,
		reps,
		kinds: Object.fromEntries(
			Object.entries(kinds).map(([kind, { baseline, cases, comparison }]) => [kind, { baseline, cases, pillars: comparison?.pillars }]),
		),
		expectationText: expectationLine(expectation, overall),
	});
}
