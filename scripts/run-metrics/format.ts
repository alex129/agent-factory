export const EMPTY_CELL = '—';
export const MINUTE_MS = 60_000;
const ONE_DECIMAL_FACTOR = 10;
const PERCENT = 100;

export function numberOrZero(value: unknown): number {
	return Number.isFinite(value) ? (value as number) : 0;
}

export function roundToOneDecimal(value: number) {
	return Math.round(value * ONE_DECIMAL_FACTOR) / ONE_DECIMAL_FACTOR;
}

export function formatCachePercent(ratio: number | null) {
	return ratio === null ? EMPTY_CELL : `${(ratio * PERCENT).toFixed(1)}%`;
}

export function formatDollars(dollars: number | null) {
	return dollars === null ? EMPTY_CELL : `$${dollars.toFixed(2)}`;
}
