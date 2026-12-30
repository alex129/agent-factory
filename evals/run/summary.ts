import { caseTableLines } from './case-table.ts';
import { PILLARS } from './expectation.ts';
import { expectationLine, pillarText } from './format.ts';
import { metricsSections } from './metrics-sections.ts';
import { reviewSummaryLines } from './review-report.ts';
import { KINDS } from './spec.ts';
import type { Aggregate, Comparison, Expectation, Kind, MetricsBlock, PillarName, Pillars, Prices } from './types.ts';

const PILLAR_LABELS: Record<PillarName, string> = { quality: 'quality', tokens: 'tokens', cost: 'est. cost', time: 'time', code: 'code quality' };

export interface KindSummary {
	baseline?: string | undefined;
	cases: Record<string, Aggregate>;
	comparison?: Comparison | undefined;
}

interface Summary {
	commit: string;
	model?: string;
	blocks?: (MetricsBlock | null)[];
	prices: Prices;
	expectation?: Expectation;
	overall?: string | null;
	kinds: Record<Kind, KindSummary>;
}

export function kindsInOrder<Data>(kinds: Record<Kind, Data>) {
	return KINDS.flatMap((kind): [Kind, Data][] => {
		const data = kinds[kind];
		return data === undefined ? [] : [[kind, data]];
	});
}

function pillarLines(pillars: Pillars) {
	return ['| pillar | verdict |', '|---|---|', ...PILLARS.map((name) => `| ${PILLAR_LABELS[name]} | ${pillarText(name, pillars[name])} |`)];
}

function kindLines(kind: Kind, { baseline, cases, comparison }: KindSummary) {
	const lines = [`## ${kind}`, ''];
	if (baseline !== undefined) lines.push(`Baseline: ${baseline}`, '');
	else lines.push('No baseline: no comparison', '');
	if (comparison !== undefined) lines.push(...pillarLines(comparison.pillars), '');
	lines.push(...caseTableLines(cases, comparison), '');
	if (kind === 'review') lines.push(...reviewSummaryLines(cases));
	return lines;
}

export function buildSummary({ commit, model, blocks, prices, expectation, overall, kinds }: Summary) {
	const present = kindsInOrder(kinds);
	const reps = Math.max(0, ...present.flatMap(([, { cases }]) => Object.values(cases).map((data) => data.reps ?? 0)));
	const lines = [`# Harness eval ${commit}`, ''];
	if (model !== undefined) lines.push(`Model: ${model}, reps: ${reps}`, '');
	if (expectation !== undefined) lines.push(expectationLine(expectation, overall), '');
	for (const [kind, data] of present) lines.push(...kindLines(kind, data));
	if (blocks !== undefined) lines.push(...metricsSections(blocks, prices));
	return `${lines.join('\n').trimEnd()}\n`;
}
