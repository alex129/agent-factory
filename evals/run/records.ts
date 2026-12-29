import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isPlainObject } from '../../scripts/plain-object.ts';
import { parseMetricsFile } from '../../scripts/run-metrics-block.ts';
import { parseRunMetrics } from '../../scripts/run-metrics/parse-comment.ts';
import { bucketTotal } from '../../scripts/run-metrics-tokens.ts';
import { readIfExists } from './files.ts';
import { sumOf } from './numbers.ts';

const NON_SUBAGENT_ROLES = ['orchestrator', 'leader', 'auxiliary'];

export function runFileNames(workdir: string) {
	const runsDir = join(workdir, '.agent-runs');
	return existsSync(runsDir) ? readdirSync(runsDir) : [];
}

export function readRunMetricsText(workdir: string) {
	const metricsFile = runFileNames(workdir).find((name) => name.startsWith('metrics_'));
	return metricsFile === undefined ? '' : readFileSync(join(workdir, '.agent-runs', metricsFile), 'utf8');
}

export function readArchivedMetricsText(workdir: string) {
	const doneDir = join(workdir, '.agent-runs', 'done');
	const issues = existsSync(doneDir) ? readdirSync(doneDir) : [];
	return issues.map((issue) => readIfExists(join(doneDir, issue, 'metrics_none.md'))).join('\n');
}

export function subagentsOf(workdir: string) {
	const byRole = parseRunMetrics(readIfExists(join(workdir, '.agent-runs', 'metrics.md')))?.tokens?.byRole;
	if (byRole === null || typeof byRole !== 'object') return null;
	const buckets = Object.entries(byRole as Record<string, { agents: number }>).filter(([role]) => !NON_SUBAGENT_ROLES.includes(role));
	return buckets.every(([, bucket]) => Number.isFinite(bucket.agents)) ? buckets.reduce((sum, [, bucket]) => sum + bucket.agents, 0) : null;
}

function tokensOf(metricsSection: string | undefined) {
	const total = parseRunMetrics(metricsSection)?.tokens?.total;
	return total === null || total === undefined ? null : bucketTotal(total);
}

function elapsedMs(phases: Record<string, { start?: string | null; end?: string | null }>) {
	const start = Date.parse(phases.plan?.start ?? '');
	const ends = Object.values(phases)
		.map((span) => Date.parse(span.end ?? ''))
		.filter(Number.isFinite);
	return Number.isFinite(start) && ends.length > 0 ? Math.max(...ends) - start : null;
}

const MODEL_TOKEN_FIELDS = ['inputTokens', 'outputTokens', 'cacheReadInputTokens', 'cacheCreationInputTokens'] as const;

type ModelUsage = Record<(typeof MODEL_TOKEN_FIELDS)[number], number>;

interface Usage {
	modelUsage: Record<string, ModelUsage>;
	duration_ms: number;
	total_cost_usd: number;
	is_error?: unknown;
}

function isModelUsage(value: unknown) {
	return isPlainObject(value) && MODEL_TOKEN_FIELDS.every((field) => Number.isFinite(value[field]));
}

function isUsage(value: unknown): value is Usage {
	return (
		isPlainObject(value) &&
		Number.isFinite(value.duration_ms) &&
		Number.isFinite(value.total_cost_usd) &&
		isPlainObject(value.modelUsage) &&
		Object.values(value.modelUsage).every(isModelUsage)
	);
}

function parseUsage(text: string): Usage | null {
	try {
		const usage: unknown = JSON.parse(text);
		return isUsage(usage) ? usage : null;
	} catch {
		return null;
	}
}

function modelTokens({ inputTokens, outputTokens, cacheReadInputTokens, cacheCreationInputTokens }: ModelUsage) {
	return bucketTotal({ input: inputTokens, output: outputTokens, cacheRead: cacheReadInputTokens, cacheCreation: cacheCreationInputTokens });
}

function usageOf(workdir: string) {
	return parseUsage(readIfExists(join(workdir, '.agent-runs', 'usage.json')) ?? '');
}

export function hasFinishedSession(workdir: string) {
	const usage = usageOf(workdir);
	return usage !== null && usage.is_error !== true;
}

export function readUsage(workdir: string) {
	const usage = usageOf(workdir);
	if (usage === null) return { tokens: null, timeMs: null, costUsd: null };
	return { tokens: sumOf(Object.values(usage.modelUsage).map(modelTokens)), timeMs: usage.duration_ms, costUsd: usage.total_cost_usd };
}

export function readRunRecords(workdir: string) {
	const runsDir = join(workdir, '.agent-runs');
	const metricsSection = readIfExists(join(runsDir, 'metrics.md'));
	const processMetrics = parseMetricsFile(readIfExists(join(runsDir, 'metrics_none.md')));
	return {
		tokens: tokensOf(metricsSection),
		resultText: readIfExists(join(runsDir, 'result.txt')),
		timeMs: elapsedMs(processMetrics.phases),
		reviewRounds: processMetrics.rounds.length as number,
		metricsSection,
		ended: processMetrics.endReason !== null,
	};
}
