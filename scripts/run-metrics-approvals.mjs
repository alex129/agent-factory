import { ASK_EVENT, DONE_EVENT, sameToolCall } from '../../harness/hooks/lib/approval-log.mjs';
import { parseJsonLines } from '../../harness/hooks/lib/json-lines.mjs';
import { MINUTE_MS, roundToOneDecimal, spanDuration } from './run-metrics-time.mjs';

const MASK = '***';
const COMMAND_LENGTH_LIMIT = 120;
const TRUNCATION_MARK = '…';
const SECRET_ASSIGNMENT = /(^|\s)([A-Za-z_][A-Za-z0-9_]*)=(?:"[^"]*"|'[^']*'|\S+)/g;
const SECRET_JOINED_FLAG = /(^|\s)(--?[A-Za-z][A-Za-z0-9_-]*)=(?:"[^"]*"|'[^']*'|\S+)/g;
const SECRET_SPACED_FLAG = /(^|\s)(--?[A-Za-z][A-Za-z0-9_-]*)(\s+)(?:"[^"]*"|'[^']*'|[^\s"'-]\S*)/g;
const SECRET_NAME = /token|secret|password|passwd|key|credential/i;
const BEARER_TOKEN = /\bBearer\s+\S+/g;
const GITHUB_TOKEN = /gh[pousr]_[A-Za-z0-9]{20,}/g;
const API_KEY = /sk-[A-Za-z0-9_-]{16,}/g;
const URL_USERINFO = /:\/\/[^\s/@:]+:[^\s/@]+@/g;

export function maskCommand(command) {
	return command
		.replace(URL_USERINFO, `://${MASK}@`)
		.replace(BEARER_TOKEN, `Bearer ${MASK}`)
		.replace(GITHUB_TOKEN, MASK)
		.replace(API_KEY, MASK)
		.replace(SECRET_ASSIGNMENT, (assignment, lead, name) => (SECRET_NAME.test(name) ? `${lead}${name}=${MASK}` : assignment))
		.replace(SECRET_JOINED_FLAG, (flag, lead, name) => (SECRET_NAME.test(name) ? `${lead}${name}=${MASK}` : flag))
		.replace(SECRET_SPACED_FLAG, (flag, lead, name, gap) => (SECRET_NAME.test(name) ? `${lead}${name}${gap}${MASK}` : flag));
}

function truncatedCommand(command) {
	if (command.length <= COMMAND_LENGTH_LIMIT) return command;
	return `${command.slice(0, COMMAND_LENGTH_LIMIT - TRUNCATION_MARK.length)}${TRUNCATION_MARK}`;
}

function entryOf(ask) {
	const command = typeof ask.command === 'string' ? truncatedCommand(maskCommand(ask.command)) : null;
	return { rule: typeof ask.rule === 'string' ? ask.rule : null, command, waitMinutes: null };
}

export function summarizeApprovals(text) {
	const records = parseJsonLines(text);
	const openAsks = [];
	const entries = [];
	let waitMs = 0;
	for (const record of records) {
		if (record.event === ASK_EVENT) {
			const entry = entryOf(record);
			entries.push(entry);
			openAsks.push({ ask: record, entry });
		} else if (record.event === DONE_EVENT) {
			const index = openAsks.findIndex(({ ask }) => sameToolCall(record, ask) && spanDuration({ start: ask.at, end: record.at }) !== null);
			if (index === -1) continue;
			const [{ ask, entry }] = openAsks.splice(index, 1);
			const wait = spanDuration({ start: ask.at, end: record.at });
			waitMs += wait;
			entry.waitMinutes = roundToOneDecimal(wait / MINUTE_MS);
		}
	}
	return { count: entries.length, waitMinutes: roundToOneDecimal(waitMs / MINUTE_MS), entries };
}
