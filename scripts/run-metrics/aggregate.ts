import { bucketTotal, groupsBy, isTokenBucket } from './buckets.ts';
import { numberOrZero } from './format.ts';
import { bucketCost, priceOf } from './pricing.ts';
import type { Bucket, PriceTable, RunMetricsBlock } from './types.ts';

export const TOKENS_SCHEMA_VERSIONS = [3, 4, 5];
const UNKNOWN_SIZE = 'unknown';
const TWO_DECIMALS_FACTOR = 100;
const P90_NUMERATOR = 9;
const P90_DENOMINATOR = 10;

type TokenRun = RunMetricsBlock & { tokens: { total: Bucket } };

export interface GroupSummary {
	runs: number;
	tokens: ReturnType<typeof tokenStats>;
}

function sortedAscending(values: number[]) {
	return [...values].sort((left, right) => left - right);
}

export function median(sorted: number[]) {
	const middle = Math.floor(sorted.length / 2);
	const upper = sorted[middle] as number;
	return sorted.length % 2 === 1 ? upper : ((sorted[middle - 1] as number) + upper) / 2;
}

export function medianOrNull(values: number[]) {
	return values.length === 0 ? null : median(sortedAscending(values));
}

function nearestRankP90(sorted: number[]) {
	return sorted[Math.ceil((P90_NUMERATOR * sorted.length) / P90_DENOMINATOR) - 1] as number;
}

function medianAndP90(values: number[]) {
	if (values.length === 0) return { median: null, p90: null };
	const sorted = sortedAscending(values);
	return { median: median(sorted), p90: nearestRankP90(sorted) };
}

function changedLines(run: RunMetricsBlock) {
	return numberOrZero(run.diff?.added) + numberOrZero(run.diff?.removed);
}

function isMeasuredRun(run: RunMetricsBlock): run is TokenRun {
	return isTokenBucket(run.tokens?.total);
}

function tokenStats(tokenRuns: RunMetricsBlock[]) {
	const measured = tokenRuns.filter(isMeasuredRun);
	const { median: middle, p90 } = medianAndP90(measured.map((run) => bucketTotal(run.tokens.total)));
	const ratios = measured.map((run) => run.tokens.total.cacheRatio).filter((ratio) => Number.isFinite(ratio)) as number[];
	const perLine = measured.filter((run) => changedLines(run) > 0).map((run) => bucketTotal(run.tokens.total) / changedLines(run));
	return {
		measured: measured.length,
		unmeasured: tokenRuns.length - measured.length,
		total: { median: middle, p90 },
		cacheRatio: { median: medianOrNull(ratios) },
		perChangedLine: { median: medianOrNull(perLine) },
	};
}

function summarize(runs: RunMetricsBlock[]): GroupSummary {
	return {
		runs: runs.length,
		tokens: tokenStats(runs.filter((run) => TOKENS_SCHEMA_VERSIONS.includes(run.v))),
	};
}

function summarizeBy(runs: RunMetricsBlock[], keyOf: (run: RunMetricsBlock) => string) {
	return Object.fromEntries([...groupsBy(runs, keyOf)].map(([key, group]) => [key, summarize(group)]));
}

export function aggregate(runs: RunMetricsBlock[]) {
	return {
		total: summarize(runs),
		byLane: summarizeBy(runs, (run) => run.lane as string),
		bySize: summarizeBy(runs, (run) => run.size ?? UNKNOWN_SIZE),
	};
}

export function estimateCost(tokens: object | null | undefined, prices: PriceTable | null | undefined) {
	const { total, byModel } = (tokens ?? {}) as { total?: unknown; byModel?: Record<string, Bucket> };
	if (!isTokenBucket(total) || !isTokenBucket(byModel)) return null;
	const priced = Object.entries(byModel as Record<string, Bucket>).map(([model, bucket]) => ({ bucket, price: priceOf(model, prices) }));
	let dollars = 0;
	for (const { bucket, price } of priced) {
		if (price === null) return null;
		dollars += bucketCost(bucket, price);
	}
	return Math.round(dollars * TWO_DECIMALS_FACTOR) / TWO_DECIMALS_FACTOR;
}
