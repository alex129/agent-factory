import { bucketTotal, isTokenBucket, TOKEN_FIELDS } from './buckets.ts';
import { NOT_MEASURED_TELEMETRY_OFF } from './collect.ts';
import { EMPTY_CELL, formatCachePercent, formatDollars } from './format.ts';
import type { Bucket, RunCosts, TokenSummary, TotalCost } from './types.ts';

const TOKEN_TABLE_COLUMNS = ['agentes', 'entrada', 'salida', 'lectura caché', 'escritura caché', '% caché', 'total', 'coste'];
const TOKEN_TABLE_HEADER_RULE = '|---|---|---|---|---|---|---|---|---|';
const ROLE_TABLE = { caption: '**Tokens por rol**', label: 'rol' };
const TOTAL_LABEL = 'total';
const NO_PRICE = 'sin precio';
const PARTIAL_COST_SUFFIX = ' (parcial)';
const BLANK_LINE_BREAK = '\n\n';

export function costCell(dollars: number | null | undefined) {
	return dollars === null || dollars === undefined ? NO_PRICE : formatDollars(dollars);
}

export function totalCostCell(total: TotalCost | null | undefined) {
	if (total === null || total === undefined || total.dollars === null) return NO_PRICE;
	return total.partial ? `${formatDollars(total.dollars)}${PARTIAL_COST_SUFFIX}` : formatDollars(total.dollars);
}

function tokenRow(label: string, bucket: Bucket, cost: string) {
	const cells = [
		label,
		Number.isFinite(bucket.agents) ? String(bucket.agents) : EMPTY_CELL,
		...TOKEN_FIELDS.map((field) => String(bucket[field])),
		formatCachePercent(bucket.cacheRatio as number | null),
		String(bucketTotal(bucket)),
		cost,
	];
	return `| ${cells.join(' | ')} |`;
}

function captionedTable({ caption, label }: { caption: string; label: string }, rows: string[]) {
	const header = `| ${[label, ...TOKEN_TABLE_COLUMNS].join(' | ')} |`;
	return `${caption}${BLANK_LINE_BREAK}${[header, TOKEN_TABLE_HEADER_RULE, ...rows].join('\n')}`;
}

export function renderTokensTable(tokens: TokenSummary | null | undefined, costs: RunCosts | null = null) {
	if (!isTokenBucket(tokens?.total)) return `Tokens: no medido (${tokens?.unmeasuredReason ?? NOT_MEASURED_TELEMETRY_OFF})\n`;
	const totalRow = tokenRow(TOTAL_LABEL, tokens?.total as Bucket, totalCostCell(costs?.total));
	const roleRows = Object.entries(tokens?.byRole ?? {}).map(([role, bucket]) => tokenRow(role, bucket, costCell(costs?.byRole?.[role])));
	return `${captionedTable(ROLE_TABLE, [...roleRows, totalRow])}\n`;
}
