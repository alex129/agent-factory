import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { estimateCost } from '../../scripts/run-metrics/aggregate.ts';
import { parseRunMetrics, RunMetricsError } from '../../scripts/run-metrics/parse-comment.ts';
import { aggregateCase } from './aggregate.ts';
import { caseSpec } from './cases.ts';
import { readJsonFile } from './files.ts';
import { readPrices } from './prices.ts';
import { kindOf } from './spec.ts';
import type { Aggregates, MetricsBlock, Prices, RepResult } from './types.ts';

export interface Selection {
	reps: number;
	model: string;
}

export function storedReps(resultsDir: string, caseId: string, { reps, model }: Selection) {
	const caseDir = join(resultsDir, caseId);
	if (!existsSync(caseDir)) return [];
	return readdirSync(caseDir)
		.filter((name) => Number(name.replace('rep-', '')) <= reps && existsSync(join(caseDir, name, 'result.json')))
		.map((name) => ({ dir: join(caseDir, name), result: readJsonFile(join(caseDir, name, 'result.json')) as RepResult }))
		.filter(({ result }) => (result.model ?? model) === model);
}

function readBlock(file: string) {
	try {
		return parseRunMetrics(readFileSync(file, 'utf8')) as MetricsBlock | null;
	} catch (error) {
		if (error instanceof RunMetricsError) return null;
		throw error;
	}
}

function isMeasured(block: MetricsBlock, prices: Prices) {
	const { tokens } = block;
	return tokens !== undefined && Array.isArray(tokens.byRoleModel) && tokens.unmeasuredReason === null && estimateCost(tokens, prices) !== null;
}

function measuredBlock(repDir: string, prices: Prices): MetricsBlock | null {
	const file = join(repDir, 'metrics.md');
	if (!existsSync(file)) return null;
	const block = readBlock(file);
	return block === null || !isMeasured(block, prices) ? null : block;
}

export function storedBlocks(resultsDir: string, caseIds: string[], selection: Selection) {
	const prices = readPrices();
	return caseIds.flatMap((id) => storedReps(resultsDir, id, selection).map(({ dir }) => measuredBlock(dir, prices)));
}

function withReportedMeasures(result: RepResult): RepResult {
	return 'costUsd' in result ? result : { ...result, tokens: null, timeMs: null };
}

export function aggregateRun(resultsDir: string, caseIds: string[], selection: Selection) {
	const aggregates: Aggregates = {};
	const prices = readPrices();
	for (const id of caseIds) {
		const stored = storedReps(resultsDir, id, selection);
		if (stored.length === 0) continue;
		const spec = caseSpec(id);
		const isSetup = kindOf(spec ?? {}, id) === 'setup';
		const costs = stored.map(({ dir, result }) => {
			const block = isSetup ? null : measuredBlock(dir, prices);
			return block === null ? (result.costUsd ?? null) : estimateCost(block.tokens, prices);
		});
		aggregates[id] = aggregateCase(
			stored.map(({ result }) => (isSetup ? withReportedMeasures(result) : result)),
			{ spec, costs },
		);
	}
	return aggregates;
}
