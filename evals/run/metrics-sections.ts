import { bucketCost, bucketTotal, PHASES, priceOf } from '../../scripts/run-metrics-tokens.mjs';
import { formatDuration, formatTokens } from './format.ts';
import { median } from './numbers.ts';
import { readPrices } from './prices.ts';
import { sumRoleModels } from './role-models.ts';
import type { MetricsBlock, Prices } from './types.ts';

function byRoleLines(blocks: MetricsBlock[], prices: Prices) {
	const rows = sumRoleModels(blocks).map((row) => {
		const price = priceOf(row.model, prices);
		return { ...row, tokens: bucketTotal(row), cost: price === null ? null : bucketCost(row, price) };
	});
	rows.sort((a, b) => (b.cost ?? -1) - (a.cost ?? -1));
	return [
		'| role | model | tokens | est. cost (USD) |',
		'|---|---|---|---|',
		...rows.map((row) => `| ${row.role} | ${row.model} | ${formatTokens(row.tokens)} | ${row.cost === null ? '-' : row.cost.toFixed(2)} |`),
	];
}

function phaseDurations(blocks: MetricsBlock[], phase: string) {
	return blocks.flatMap((block) => {
		const { start, end } = block.phases?.[phase] ?? {};
		return start && end ? [Date.parse(end) - Date.parse(start)] : [];
	});
}

function byPhaseLines(blocks: MetricsBlock[]) {
	const rows = PHASES.map((phase: string) => ({ phase, durations: phaseDurations(blocks, phase) })).filter(({ durations }) => durations.length > 0);
	return [
		'| phase | median | reps |',
		'|---|---|---|',
		...rows.map(({ phase, durations }) => `| ${phase} | ${formatDuration(median(durations))} | ${durations.length} |`),
	];
}

function sectionsOf(measured: MetricsBlock[], total: number) {
	if (measured.length === 0) return ['## By role', '', 'No measured reps.', '', '## By phase', '', 'No measured reps.'];
	return [
		'## By role',
		'',
		...byRoleLines(measured, readPrices()),
		'',
		`Measured reps: ${measured.length}/${total}`,
		'',
		'## By phase',
		'',
		...byPhaseLines(measured),
	];
}

export function metricsSections(blocks: (MetricsBlock | null)[]) {
	const measured = blocks.filter((block) => block !== null);
	return ['', '<details>', '<summary>By role and by phase</summary>', '', ...sectionsOf(measured, blocks.length), '', '</details>'];
}
