import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseJsonLines } from './json-lines.mjs';

const MODULE_FILE = 'approval-log.mjs';
const DONE_MODE = 'done';
export const ASK_EVENT = 'ask';
export const DONE_EVENT = 'done';
export const APPROVALS_LOG_NAME = 'approvals.md';
const GIT_ROOT_TIMEOUT_MS = 2000;

const progressDirectory = (root) => join(root, 'openspec', 'progress');

export function approvalLogPath(root) {
	return join(progressDirectory(root), APPROVALS_LOG_NAME);
}

function gitTopLevel(cwd) {
	const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
	try {
		return execFileSync('git', ['rev-parse', '--show-toplevel'], {
			cwd,
			env,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'ignore'],
			timeout: GIT_ROOT_TIMEOUT_MS,
		}).trim();
	} catch {
		return '';
	}
}

export const isNonEmptyString = (value) => typeof value === 'string' && value !== '';

const resolvedCwd = (cwd) => resolve(isNonEmptyString(cwd) ? cwd : process.cwd());

export function repositoryRoot(cwd) {
	const directory = resolvedCwd(cwd);
	return gitTopLevel(directory) || directory;
}

export function projectRoot(payload, env) {
	const topLevel = gitTopLevel(resolvedCwd(payload?.cwd));
	if (topLevel !== '') return topLevel;
	if (isNonEmptyString(env.CLAUDE_PROJECT_DIR)) return env.CLAUDE_PROJECT_DIR;
	return null;
}

const toolCallOf = (payload) => ({
	id: payload?.tool_use_id ?? null,
	session: payload?.session_id ?? null,
	command: payload?.tool_input?.command,
});

const appendRecord = (root, record) => appendFileSync(approvalLogPath(root), `${JSON.stringify(record)}\n`);

export function recordAsk(payload, { root, now, rule }) {
	if (root === null || !existsSync(progressDirectory(root))) return;
	const { id, session, command } = toolCallOf(payload);
	appendRecord(root, { event: ASK_EVENT, id, session, command, rule, at: now.toISOString() });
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
	if (root === null) return;
	const log = approvalLogPath(root);
	if (!existsSync(log)) return;
	const call = toolCallOf(payload);
	if (typeof call.command !== 'string') return;
	if (!hasOpenAsk(parseJsonLines(readFileSync(log, 'utf8')), call)) return;
	appendRecord(root, { event: DONE_EVENT, id: call.id, session: call.session, command: call.command, at: now.toISOString() });
}

function runDone() {
	const payload = JSON.parse(readFileSync(0, 'utf8'));
	recordDone(payload, { root: projectRoot(payload, process.env), now: new Date() });
}

if (process.argv[1] && basename(process.argv[1]) === MODULE_FILE && import.meta.url === pathToFileURL(process.argv[1]).href && process.argv[2] === DONE_MODE) {
	try {
		runDone();
	} catch {
		process.exitCode = 0;
	}
}
