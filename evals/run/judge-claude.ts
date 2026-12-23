import { type SpawnSyncReturns, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sha256Of } from './files.ts';
import { MAX_BUFFER } from './git.ts';
import { JUDGE_PROMPT_FILE, JUDGE_SCHEMA_FILE } from './paths.ts';
import type { Judged } from './types.ts';
import { criteriaMatch } from './verdict.ts';

const JUDGE_TIMEOUT_MS = 15 * 60 * 1000;

interface Call {
	claude: string;
	model: string;
	input: string;
}

function callClaude({ claude, model, input }: Call, schemaText: string) {
	const cwd = mkdtempSync(join(tmpdir(), 'harness-eval-judge-'));
	try {
		return spawnSync(
			claude,
			[
				'-p',
				'--model',
				model,
				'--tools',
				'',
				'--strict-mcp-config',
				'--setting-sources',
				'',
				'--no-session-persistence',
				'--system-prompt-file',
				JUDGE_PROMPT_FILE,
				'--json-schema',
				schemaText,
				'--output-format',
				'json',
				'--max-budget-usd',
				'1',
			],
			{ cwd, input, encoding: 'utf8', maxBuffer: MAX_BUFFER, timeout: JUDGE_TIMEOUT_MS },
		);
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
}

function judgedReply(run: SpawnSyncReturns<string>, model: string, schemaText: string): Judged {
	if (run.error) return { judge: null, judgeError: `claude failed: ${run.error.message}` };
	if (run.status !== 0) return { judge: null, judgeError: `claude exited with ${run.status}: ${(run.stderr ?? '').trim().slice(0, 500)}` };
	let reply: { structured_output?: unknown } | null;
	try {
		reply = JSON.parse(run.stdout);
	} catch (error) {
		return { judge: null, judgeError: `claude printed invalid JSON: ${(error as Error).message}` };
	}
	const criteria = reply?.structured_output;
	if (!criteriaMatch(criteria, JSON.parse(schemaText))) return { judge: null, judgeError: 'structured output does not match the schema' };
	return { judge: { model, promptSha256: sha256Of(JUDGE_PROMPT_FILE), schemaSha256: sha256Of(JUDGE_SCHEMA_FILE), criteria } };
}

export function runJudge(call: Call) {
	const schemaText = readFileSync(JUDGE_SCHEMA_FILE, 'utf8');
	return judgedReply(callClaude(call, schemaText), call.model, schemaText);
}
