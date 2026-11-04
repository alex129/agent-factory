import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const DONE_MODE = 'done';
export const ASK_EVENT = 'ask';
export const DONE_EVENT = 'done';
const GIT_ROOT_TIMEOUT_MS = 2000;

const progressDirectory = (root) => join(root, 'openspec', 'progress');

export function approvalLogPath(root) {
	return join(progressDirectory(root), 'approvals.md');
}

function gitTopLevel(cwd) {
	const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
	try {
		const root = execFileSync('git', ['rev-parse', '--show-toplevel'], {
			cwd,
			env,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'ignore'],
			timeout: GIT_ROOT_TIMEOUT_MS,
		}).trim();
		return root || cwd;
	} catch {
		return cwd;
	}
}

const isNonEmptyString = (value) => typeof value === 'string' && value !== '';

export function repositoryRoot(cwd) {
	return gitTopLevel(resolve(isNonEmptyString(cwd) ? cwd : process.cwd()));
}

export function projectRoot(payload, env) {
	if (isNonEmptyString(env.CLAUDE_PROJECT_DIR)) return env.CLAUDE_PROJECT_DIR;
	return repositoryRoot(payload?.cwd);
}

const toolCallOf = (payload) => ({
	id: payload?.tool_use_id ?? null,
	session: payload?.session_id ?? null,
	command: payload?.tool_input?.command,
});

const appendRecord = (root, record) => appendFileSync(approvalLogPath(root), `${JSON.stringify(record)}\n`);

export function recordAsk(payload, { root, now, rule }) {
	if (!existsSync(progressDirectory(root))) return;
	const { id, session, command } = toolCallOf(payload);
	appendRecord(root, { event: ASK_EVENT, id, session, command, rule, at: now.toISOString() });
}

export function parseApprovalRecords(text) {
	return text.split('\n').flatMap((line) => {
		try {
			const record = JSON.parse(line);
			return record !== null && typeof record === 'object' ? [record] : [];
		} catch {
			return [];
		}
	});
}

export function sameToolCall(call, record) {
	return (call.id ?? null) !== null ? record.id === call.id : record.session === call.session && record.command === call.command;
}

function hasOpenAsk(records, call) {
	const matches = records.filter((record) => sameToolCall(call, record));
	const asks = matches.filter((record) => record.event === ASK_EVENT).length;
	const dones = matches.filter((record) => record.event === DONE_EVENT).length;
	return asks > dones;
}

export function recordDone(payload, { root, now }) {
	const log = approvalLogPath(root);
	if (!existsSync(log)) return;
	const call = toolCallOf(payload);
	if (typeof call.command !== 'string') return;
	if (!hasOpenAsk(parseApprovalRecords(readFileSync(log, 'utf8')), call)) return;
	appendRecord(root, { event: DONE_EVENT, id: call.id, session: call.session, command: call.command, at: now.toISOString() });
}

function runDone() {
	const payload = JSON.parse(readFileSync(0, 'utf8'));
	recordDone(payload, { root: projectRoot(payload, process.env), now: new Date() });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && process.argv[2] === DONE_MODE) {
	try {
		runDone();
	} catch {
		process.exitCode = 0;
	}
}
