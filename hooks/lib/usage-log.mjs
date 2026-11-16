import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isNonEmptyString, projectRoot } from './approval-log.mjs';
import { parseJsonLines } from './json-lines.mjs';

const MODULE_FILE = 'usage-log.mjs';
const RECORD_MODE = 'record';
export const SESSION_EVENT = 'session';
export const AGENT_EVENT = 'agent';
export const CTX_EVENT = 'ctx';
export const USAGE_LOG_NAME = 'tokens.md';
const SUBAGENT_STOP = 'SubagentStop';

export function usageLogPath(root) {
	return join(root, 'openspec', 'progress', USAGE_LOG_NAME);
}

const isSessionRecordOf = (session) => (record) => record.event === SESSION_EVENT && record.session === session;

const isAgentRecordOf = (session, agentId) => (record) => record.event === AGENT_EVENT && record.session === session && record.agentId === agentId;

function agentOf(payload) {
	if (payload?.hook_event_name !== SUBAGENT_STOP) return null;
	if (!isNonEmptyString(payload.agent_id) || !isNonEmptyString(payload.agent_type)) return null;
	return { agentId: payload.agent_id, agentType: payload.agent_type };
}

function missingRecords(records, session, agent) {
	const missing = [];
	if (!records.some(isSessionRecordOf(session))) missing.push({ event: SESSION_EVENT, session });
	if (agent !== null && !records.some(isAgentRecordOf(session, agent.agentId))) {
		missing.push({ event: AGENT_EVENT, session, agentId: agent.agentId, agentType: agent.agentType });
	}
	return missing;
}

export function recordSession(payload, { root }) {
	const session = payload?.session_id;
	if (!isNonEmptyString(session)) return;
	const log = usageLogPath(root);
	if (!existsSync(log)) return;
	const missing = missingRecords(parseJsonLines(readFileSync(log, 'utf8')), session, agentOf(payload));
	if (missing.length === 0) return;
	appendFileSync(log, missing.map((record) => `${JSON.stringify(record)}\n`).join(''));
}

export function recordContextCall(options, { root, at }) {
	const log = usageLogPath(root);
	if (!existsSync(log)) return;
	appendFileSync(log, `${JSON.stringify({ event: CTX_EVENT, options, at })}\n`);
}

function runRecord() {
	const payload = JSON.parse(readFileSync(0, 'utf8'));
	const root = projectRoot(payload, process.env);
	if (root !== null) recordSession(payload, { root });
}

if (process.argv[1] && basename(process.argv[1]) === MODULE_FILE && import.meta.url === pathToFileURL(process.argv[1]).href && process.argv[2] === RECORD_MODE) {
	try {
		runRecord();
	} catch {
		process.exitCode = 0;
	}
}
