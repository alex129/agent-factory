export const MINUTE_MS = 60_000;
const ONE_DECIMAL_FACTOR = 10;

export function spanDuration(span) {
	if (!span?.start || !span?.end) return null;
	const duration = Date.parse(span.end) - Date.parse(span.start);
	return Number.isFinite(duration) && duration >= 0 ? duration : null;
}

export function roundToOneDecimal(value) {
	return Math.round(value * ONE_DECIMAL_FACTOR) / ONE_DECIMAL_FACTOR;
}
