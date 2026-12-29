import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { estimateCost } from '../../scripts/run-metrics/aggregate.ts';
import { casesAtCommit, kindsOfCases } from './cases.ts';
import { checksTotals } from './checks.ts';
import { byRunTime, runDate } from './history-rules.ts';
import { renderHistorySection, withHistorySection } from './history-section.ts';
import { geometricMean, sumOf } from './numbers.ts';
import { readPlan } from './plan-file.ts';
import { readPrices } from './prices.ts';
import { defaultOnMain, describeVersion } from './repo.ts';
import { aggregateRun, type Selection, storedBlocks, storedReps } from './results.ts';
import { otherModelsOf } from './role-models.ts';
import { KINDS } from './spec.ts';
import type { Aggregates, HistoryEntry, Kind, Plan } from './types.ts';

const PERCENT = 100;

export interface HistorySources {
	onMain?: (commit: string) => boolean;
	casesAt?: (commit: string, kind: Kind) => string[];
}

function measuredFields(runDir: string, cases: string[], selection: Selection) {
	const measured = storedBlocks(runDir, cases, selection).filter((block) => block !== null);
	const prices = readPrices();
	const cost = () => sumOf(measured.map((block) => estimateCost(block.tokens, prices)));
	return {
		costUsd: measured.length === 0 ? null : Math.round(cost() * PERCENT) / PERCENT,
		measuredReps: measured.length,
		otherModels: otherModelsOf(measured),
	};
}

interface Run {
	runId: string;
	plan: Plan;
	runDir: string;
	aggregates: Aggregates;
	casesAt: NonNullable<HistorySources['casesAt']>;
}

function historyEntry({ runId, plan, runDir, aggregates, casesAt }: Run): HistoryEntry {
	const { commit, model, cases, reps } = plan;
	const stored = Object.fromEntries(cases.map((id) => [id, storedReps(runDir, id, { reps, model }).map(({ result }) => result)]));
	const passing = Object.fromEntries(Object.keys(aggregates).map((id) => [id, stored[id]?.filter((result) => result.pass === true).length ?? 0]));
	const allStored = Object.values(stored).flat();
	const checks = checksTotals(Object.values(aggregates));
	const kinds = kindsOfCases(cases);
	const taskAggregates = Object.entries(aggregates).flatMap(([id, aggregate]) => (kinds[id] === 'task' ? [aggregate] : []));
	const { costUsd, measuredReps, otherModels } = measuredFields(runDir, cases, { reps, model });
	return {
		runId,
		date: runDate(runId),
		version: describeVersion(commit),
		model,
		cases,
		reps,
		passing,
		passingTotal: Object.values(passing).reduce((sum, count) => sum + count, 0),
		tokensPerRep: geometricMean(taskAggregates.flatMap((aggregate) => aggregate.repTokens)),
		timePerRep: geometricMean(taskAggregates.flatMap((aggregate) => aggregate.repTimeMs)),
		checksPassed: checks.passed,
		checksTotal: checks.total,
		fullKinds: KINDS.filter((kind) => {
			const atCommit = casesAt(commit, kind);
			return atCommit.length > 0 && atCommit.every((id) => cases.includes(id));
		}),
		reviewRounds: sumOf(allStored.map((result) => result.reviewRounds)),
		fixRounds: sumOf(allStored.map((result) => result.process?.counters?.fixRounds)),
		costUsd,
		measuredReps,
		otherModels,
	};
}

export function buildHistory(mainDir: string, { onMain = defaultOnMain, casesAt = casesAtCommit }: HistorySources = {}) {
	const resultsRoot = join(mainDir, 'results');
	if (!existsSync(resultsRoot)) return [];
	const history: HistoryEntry[] = [];
	for (const runId of readdirSync(resultsRoot).sort(byRunTime)) {
		const plan = readPlan(mainDir, runId);
		if (plan === undefined || plan.plain === true) continue;
		if (!onMain(plan.commit)) continue;
		const runDir = join(resultsRoot, runId);
		const aggregates = aggregateRun(runDir, plan.cases, { reps: plan.reps, model: plan.model });
		if (Object.keys(aggregates).length === 0) continue;
		history.push(historyEntry({ runId, plan, runDir, aggregates, casesAt }));
	}
	return history;
}

export function writeHistory(mainDir: string, sources: HistorySources) {
	const history = buildHistory(mainDir, sources);
	writeFileSync(join(mainDir, 'results', 'history.json'), `${JSON.stringify(history, null, 2)}\n`);
	const readmeFile = join(mainDir, 'README.md');
	const readme = existsSync(readmeFile) ? readFileSync(readmeFile, 'utf8') : '';
	const kinds = kindsOfCases(history.flatMap((entry) => entry.cases));
	writeFileSync(readmeFile, withHistorySection(readme, renderHistorySection(history, kinds)));
}
