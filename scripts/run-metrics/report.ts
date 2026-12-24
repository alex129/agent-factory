import { aggregate, estimateCost, type GroupSummary, medianOrNull, TOKENS_SCHEMA_VERSIONS } from './aggregate.ts';
import { bucketTotal, isTokenBucket } from './buckets.ts';
import { EMPTY_CELL, formatCachePercent, formatDollars, MINUTE_MS, roundToOneDecimal } from './format.ts';
import type { Bucket, MeasuredPullRequest, PriceTable, RunMetricsBlock, WorkflowRun } from './types.ts';

export interface Workflow {
	label: string;
	name: string;
}

interface ReportSources {
	prices: PriceTable | null;
	workflowRuns: WorkflowRun[];
	workflows: Workflow[];
}

function durationBetween(start: string | null, end: string | null) {
	if (!start || !end) return null;
	const duration = Date.parse(end) - Date.parse(start);
	return Number.isFinite(duration) && duration >= 0 ? duration : null;
}

function formatDuration(milliseconds: number | null) {
	return milliseconds === null ? EMPTY_CELL : `${(milliseconds / MINUTE_MS).toFixed(1)} min`;
}

function formatNumber(value: number | null) {
	return value === null ? EMPTY_CELL : String(roundToOneDecimal(value));
}

function tokenAggregateTable(group: GroupSummary) {
	const { measured, unmeasured, total, cacheRatio: ratio, perChangedLine } = group.tokens;
	const cells = [
		measured,
		unmeasured,
		formatNumber(total.median),
		formatNumber(total.p90),
		formatCachePercent(ratio.median),
		formatNumber(perChangedLine.median),
	];
	return [
		'| tokens measured | unmeasured | median tokens | p90 tokens | median % caché | median tokens per changed line |',
		'|---|---|---|---|---|---|',
		`| ${cells.join(' | ')} |`,
	].join('\n');
}

function groupTable(title: string, group: GroupSummary) {
	return `## ${title} — ${group.runs} runs\n${tokenAggregateTable(group)}`;
}

function totalTokensOf(run: RunMetricsBlock) {
	const total = run.tokens?.total;
	return TOKENS_SCHEMA_VERSIONS.includes(run.v) && isTokenBucket(total) ? bucketTotal(total as Bucket) : null;
}

function costOf(run: RunMetricsBlock, prices: PriceTable | null) {
	return TOKENS_SCHEMA_VERSIONS.includes(run.v) ? estimateCost(run.tokens, prices) : null;
}

function cellOrEmpty(value: unknown) {
	return typeof value === 'string' && value !== '' ? value : EMPTY_CELL;
}

function perRunTable(measured: MeasuredPullRequest[], prices: PriceTable | null) {
	const rows = measured.map(({ pullRequest, run }) => {
		const tokens = totalTokensOf(run);
		const cells = [
			`#${pullRequest.number}`,
			cellOrEmpty(run.issue),
			cellOrEmpty(run.lane),
			cellOrEmpty(run.size),
			cellOrEmpty((run as { verdict?: unknown }).verdict),
			tokens === null ? EMPTY_CELL : String(tokens),
			formatDollars(costOf(run, prices)),
		];
		return `| ${cells.join(' | ')} |`;
	});
	return ['## runs', '| PR | issue | lane | size | verdict | tokens | estimated $ |', '|---|---|---|---|---|---|---|', ...rows].join('\n');
}

function presentValues(values: (number | null)[]) {
	return values.filter((value) => value !== null);
}

function workflowTable(workflowRuns: WorkflowRun[], workflows: Workflow[]) {
	const rows = workflows.map(({ label, name }) => {
		const ofWorkflow = workflowRuns.filter((run) => run?.name === name);
		const queue = presentValues(ofWorkflow.map((run) => durationBetween(run.createdAt, run.firstJobStartedAt)));
		const running = presentValues(ofWorkflow.map((run) => durationBetween(run.firstJobStartedAt, run.updatedAt)));
		return `| ${label} | ${ofWorkflow.length} | ${formatDuration(medianOrNull(queue))} | ${formatDuration(medianOrNull(running))} |`;
	});
	return ['## workflow runs', '| workflow | runs | median queue | median run |', '|---|---|---|---|', ...rows].join('\n');
}

export function formatTables(measured: MeasuredPullRequest[], { prices, workflowRuns, workflows }: ReportSources) {
	const summary = aggregate(measured.map(({ run }) => run));
	const sections = [
		groupTable('total', summary.total),
		...Object.entries(summary.byLane).map(([lane, group]) => groupTable(`lane ${lane}`, group)),
		...Object.entries(summary.bySize).map(([size, group]) => groupTable(`size ${size}`, group)),
		perRunTable(measured, prices),
		workflowTable(workflowRuns, workflows),
	];
	return `${sections.join('\n\n')}\n`;
}
