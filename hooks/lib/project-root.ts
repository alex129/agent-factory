import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const GIT_TIMEOUT_MS = 2000;

export function gitOutput(cwd: string, args: string[]): string {
	const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
	try {
		return execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: GIT_TIMEOUT_MS }).trim();
	} catch {
		return '';
	}
}

export const gitTopLevel = (cwd: string): string => gitOutput(cwd, ['rev-parse', '--show-toplevel']);

export const isNonEmptyString = (value: unknown): value is string => typeof value === 'string' && value !== '';

export function repositoryRoot(cwd: unknown): string {
	const directory = resolve(isNonEmptyString(cwd) ? cwd : process.cwd());
	return gitTopLevel(directory) || directory;
}

export function projectRoot(payload: { cwd?: unknown } | null | undefined, env: NodeJS.ProcessEnv): string {
	if (isNonEmptyString(env.CLAUDE_PROJECT_DIR)) return env.CLAUDE_PROJECT_DIR;
	return repositoryRoot(payload?.cwd);
}
