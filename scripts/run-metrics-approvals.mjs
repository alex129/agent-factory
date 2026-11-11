import { ASK_EVENT, DONE_EVENT, sameToolCall } from '../../harness/hooks/lib/approval-log.mjs';
import { parseJsonLines } from '../../harness/hooks/lib/json-lines.mjs';
import { MINUTE_MS, roundToOneDecimal, spanDuration } from './run-metrics-time.mjs';

export function summarizeApprovals(text) {
	const records = parseJsonLines(text);
	const openAsks = [];
	let count = 0;
	let waitMs = 0;
	for (const record of records) {
		if (record.event === ASK_EVENT) {
			count++;
			openAsks.push(record);
		} else if (record.event === DONE_EVENT) {
			const index = openAsks.findIndex((ask) => sameToolCall(record, ask) && spanDuration({ start: ask.at, end: record.at }) !== null);
			if (index === -1) continue;
			const [ask] = openAsks.splice(index, 1);
			waitMs += spanDuration({ start: ask.at, end: record.at });
		}
	}
	return { count, waitMinutes: roundToOneDecimal(waitMs / MINUTE_MS) };
}
