import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readJsonFile } from './files.ts';
import { buildHistory, type HistorySources } from './history.ts';
import { findMainBaseline } from './history-rules.ts';
import { aggregateRun } from './results.ts';
import type { Aggregates, Kind, Plan } from './types.ts';

export type Baselines = Record<Kind, { id: string; cases: Aggregates }>;

interface Request {
	mainDir: string;
	baseline: string | undefined;
	runId: string;
	model: string;
	runKinds: Kind[];
	idsOfKind: (kind: Kind) => string[];
	sources: HistorySources;
}

function readPlan(mainDir: string, runId: string): Plan | undefined {
	const file = join(mainDir, 'runs', runId, 'plan.json');
	return existsSync(file) ? readJsonFile(file) : undefined;
}

export function loadBaselines({ mainDir, baseline, runId, model, runKinds, idsOfKind, sources }: Request) {
	const history = baseline === 'main' ? buildHistory(mainDir, sources) : [];
	const baselines: Baselines = {};
	for (const kind of runKinds) {
		const mainEntry = baseline === 'main' ? findMainBaseline(history, model, runId, kind) : undefined;
		const baselineId = baseline === 'main' ? mainEntry?.runId : baseline;
		if (baselineId === undefined) continue;
		const baselinePlan = readPlan(mainDir, baselineId);
		const reps = baselinePlan?.reps ?? Number.POSITIVE_INFINITY;
		const selection = { reps, model: mainEntry?.model ?? baselinePlan?.model ?? model };
		const cases = aggregateRun(join(mainDir, 'results', baselineId), idsOfKind(kind), selection);
		if (Object.keys(cases).length === 0) continue;
		baselines[kind] = { id: baselineId, cases };
	}
	if (baseline !== 'main' && baseline !== undefined && Object.keys(baselines).length === 0)
		throw new Error(`no stored results for baseline ${baseline}`);
	return baselines;
}
