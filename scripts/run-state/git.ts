import { spawnSync } from 'node:child_process';

export const OUTPUT_MAX_BUFFER = 256 * 1024 * 1024;

export function git(cwd: string, args: string[], env: NodeJS.ProcessEnv = process.env) {
	return spawnSync('git', args, { cwd, env, encoding: 'utf8', maxBuffer: OUTPUT_MAX_BUFFER });
}

export function gitText(cwd: string, args: string[]): string {
	const result = git(cwd, args);
	return result.status === 0 ? result.stdout.trim() : '';
}

export const headSha = (cwd: string): string | null => gitText(cwd, ['rev-parse', 'HEAD']) || null;

export const currentBranch = (cwd: string): string | null => gitText(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']) || null;
