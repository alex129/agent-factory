import { type ExecFileSyncOptions, execFileSync } from 'node:child_process';

export const MAX_BUFFER = 512 * 1024 * 1024;
export const BASE_BRANCH = 'main';
export const QUIET: ExecFileSyncOptions = { stdio: ['ignore', 'pipe', 'ignore'] };
const GIT_IDENTITY = ['-c', 'user.name=harness-eval', '-c', 'user.email=harness-eval@example.com'];

export function git(cwd: string, args: string[], options: ExecFileSyncOptions = {}) {
	return String(execFileSync('git', [...GIT_IDENTITY, ...args], { cwd, encoding: 'utf8', maxBuffer: MAX_BUFFER, ...options }));
}
