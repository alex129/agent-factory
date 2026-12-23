import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { guard, isEntry } from './lib/hook-entry.ts';
import { decideNonProgressWrites } from './lib/non-progress-writes.ts';
import { lenientText, type Payload, parsePayload } from './lib/payload.ts';
import { gitTopLevel, isNonEmptyString } from './lib/project-root.ts';
import { decideSourceWrites } from './lib/source-writes.ts';

const BLOCK_MESSAGE =
	'Blocked: no run record for this branch (.agent-runs/metrics_none.md is missing or belongs to another branch), so no code can be written. Reply blocked naming the missing run record; the orchestrator starts it with node .agent-factory/bin/run-state.mjs init (orchestrator step 1) and relaunches you.';
const PATH_FIELDS = ['file_path', 'notebook_path'];

function hasRunRecord(root: string, runState: string) {
	return spawnSync(process.execPath, [runState, 'check-run'], { cwd: root, stdio: 'ignore' }).status === 0;
}

function relativeTo(root: string, payload: Payload): Payload {
	const toolInput = payload.tool_input;
	if (typeof toolInput !== 'object' || toolInput === null || Array.isArray(toolInput)) return payload;
	const prefix = `${root}/`;
	const relative = Object.entries(toolInput).map(([name, value]) => [
		name,
		PATH_FIELDS.includes(name) && typeof value === 'string' && value.startsWith(prefix) ? value.slice(prefix.length) : value,
	]);
	return { ...payload, tool_input: Object.fromEntries(relative) };
}

function writesCode(payload: Payload) {
	try {
		return decideNonProgressWrites(payload, process.env) !== undefined || decideSourceWrites(payload, process.env) !== undefined;
	} catch {
		return true;
	}
}

function payloadOf(input: string): Payload | undefined {
	try {
		return parsePayload(input);
	} catch {
		return undefined;
	}
}

function decide(input: string): string | undefined {
	const payload = payloadOf(input);
	const { CLAUDE_PROJECT_DIR: directory } = process.env;
	const root = isNonEmptyString(directory) ? directory : gitTopLevel(lenientText(payload, 'cwd') || '.');
	if (root === '') return undefined;
	const runState = join(root, '.agent-factory', 'bin', 'run-state.mjs');
	if (!existsSync(runState) || hasRunRecord(root, runState)) return undefined;
	return payload === undefined || writesCode(relativeTo(root, payload)) ? BLOCK_MESSAGE : undefined;
}

if (isEntry(import.meta.url)) guard('require-run-record', decide);
