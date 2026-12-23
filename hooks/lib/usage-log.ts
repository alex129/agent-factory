import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type JsonRecord, parseJsonLines } from './json-lines.ts';
import { isNonEmptyString } from './project-root.ts';

export const SESSION_EVENT = 'session';
export const AGENT_EVENT = 'agent';
export const USAGE_LOG_NAME = 'tokens.md';
const AGENT_RECORDING_EVENTS = new Set<unknown>(['SubagentStart', 'SubagentStop']);

type Payload = { session_id?: unknown; hook_event_name?: unknown; agent_id?: unknown; agent_type?: unknown };

type Agent = { agentId: string; agentType: string };

export function usageLogPath(root: string) {
	return join(root, '.agent-runs', USAGE_LOG_NAME);
}

const isSessionRecordOf = (session: string) => (record: JsonRecord) => record.event === SESSION_EVENT && record.session === session;

const isAgentRecordOf = (session: string, agentId: string) => (record: JsonRecord) =>
	record.event === AGENT_EVENT && record.session === session && record.agentId === agentId;

function agentOf(payload: Payload | null): Agent | null {
	if (!AGENT_RECORDING_EVENTS.has(payload?.hook_event_name)) return null;
	if (!isNonEmptyString(payload?.agent_id) || !isNonEmptyString(payload?.agent_type)) return null;
	return { agentId: payload.agent_id, agentType: payload.agent_type };
}

function missingRecords(records: JsonRecord[], session: string, agent: Agent | null) {
	const missing: JsonRecord[] = [];
	if (!records.some(isSessionRecordOf(session))) missing.push({ event: SESSION_EVENT, session });
	if (agent !== null && !records.some(isAgentRecordOf(session, agent.agentId))) {
		missing.push({ event: AGENT_EVENT, session, agentId: agent.agentId, agentType: agent.agentType });
	}
	return missing;
}

export function recordSession(payload: Payload | null, { root }: { root: string }) {
	const session = payload?.session_id;
	if (!isNonEmptyString(session)) return;
	const log = usageLogPath(root);
	if (!existsSync(log)) return;
	const missing = missingRecords(parseJsonLines(readFileSync(log, 'utf8')), session, agentOf(payload));
	if (missing.length === 0) return;
	appendFileSync(log, missing.map((record) => `${JSON.stringify(record)}\n`).join(''));
}
