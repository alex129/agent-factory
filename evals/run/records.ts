import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseMetricsFile } from '../../scripts/run-metrics-block.ts';
import { parseRunMetrics } from '../../scripts/run-metrics/parse-comment.ts';
import { bucketTotal } from '../../scripts/run-metrics-tokens.ts';
import { readIfExists } from './files.ts';

const NON_SUBAGENT_ROLES = ['orchestrator', 'leader', 'auxiliary'];

export function runFileNames(workdir: string) {
	const runsDir = join(workdir, '.agent-runs');
	return existsSync(runsDir) ? readdirSync(runsDir) : [];
}

export function readRunMetricsText(workdir: string) {
	const metricsFile = runFileNames(workdir).find((name) => name.startsWith('metrics_'));
	return metricsFile === undefined ? '' : readFileSync(join(workdir, '.agent-runs', metricsFile), 'utf8');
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

export function readUsage(_workdir: string): { tokens: number | null; timeMs: number | null; costUsd: number | null } {
	throw new Error('not implemented: readUsage');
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
