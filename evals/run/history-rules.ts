import { stampOf } from './options.ts';
import type { HistoryEntry, Kind } from './types.ts';

export function byRunTime(a: string, b: string) {
	return stampOf(a).localeCompare(stampOf(b)) || a.localeCompare(b);
}

export function runDate(runId: string) {
	const [, y, mo, d, h, mi, s] = stampOf(runId).match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/) ?? [];
	return `${y}-${mo}-${d}T${h}:${mi}:${s}Z`;
}

export function findMainBaseline(history: HistoryEntry[], model: string, excludeRunId: string, kind: Kind = 'task') {
	const sameFamily = (other: string) => other === model || other.includes(model) || model.includes(other);
	return history.findLast((entry) => entry.fullKinds.includes(kind) && sameFamily(entry.model) && entry.runId !== excludeRunId);
}
