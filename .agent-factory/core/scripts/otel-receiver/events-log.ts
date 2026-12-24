import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isPlainObject } from '../plain-object.ts';
import { parsePayload } from './payload.ts';

const EVENTS_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const SCRIPT_NAME = 'otel-receiver';

export function appendEvents(receiverId: string, logPath: string, events: object[]) {
	if (events.length === 0) return;
	try {
		mkdirSync(path.dirname(logPath), { recursive: true });
		appendFileSync(logPath, events.map((event) => `${JSON.stringify(event)}\n`).join(''));
	} catch (error) {
		process.stderr.write(`${receiverId}: cannot append to ${logPath}: ${(error as Error).message}\n`);
	}
}

export function createEventsLog(receiverId: string, logPath: string) {
	try {
		mkdirSync(path.dirname(logPath), { recursive: true });
		appendFileSync(logPath, '');
	} catch (error) {
		process.stderr.write(`${receiverId}: cannot create ${logPath}: ${(error as Error).message}\n`);
	}
}

function isRetainedEvent(event: unknown, oldestKept: number) {
	if (!isPlainObject(event)) return false;
	if (typeof event.timestamp !== 'string') return true;
	const at = Date.parse(event.timestamp);
	return !Number.isFinite(at) || at >= oldestKept;
}

export function pruneEventsLog(logPath: string, now: Date) {
	try {
		if (!existsSync(logPath)) return;
		const text = readFileSync(logPath, 'utf8');
		const oldestKept = now.getTime() - EVENTS_RETENTION_MS;
		const kept = text
			.split('\n')
			.map(parsePayload)
			.filter((event) => isRetainedEvent(event, oldestKept));
		const content = kept.map((event) => `${JSON.stringify(event)}\n`).join('');
		if (content === text) return;
		const temporary = `${logPath}.${process.pid}.tmp`;
		writeFileSync(temporary, content);
		renameSync(temporary, logPath);
	} catch (error) {
		process.stderr.write(`${SCRIPT_NAME}: cannot prune ${logPath}: ${(error as Error).message}\n`);
	}
}
