import type { RunMetricsBlock } from './types.ts';

const SCHEMA_VERSIONS: unknown[] = [1, 2, 3, 4, 5];
const RUN_METRICS_COMMENT = /<!-- run-metrics (.*) -->/g;

export class RunMetricsError extends Error {}

function parseJson(text: string): RunMetricsBlock {
	try {
		return JSON.parse(text);
	} catch (error) {
		throw new RunMetricsError(`run-metrics JSON does not parse: ${(error as Error).message}`);
	}
}

export function parseRunMetrics(body: unknown) {
	const match = typeof body === 'string' ? ([...body.matchAll(RUN_METRICS_COMMENT)].at(-1) ?? null) : null;
	if (match === null) return null;
	const run = parseJson(match[1] as string);
	if (!SCHEMA_VERSIONS.includes(run?.v)) {
		throw new RunMetricsError(`unknown run-metrics schema version ${JSON.stringify(run?.v)}`);
	}
	return run;
}
