import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const GIT_ROOT_TIMEOUT_MS = 2000;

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

export const isNonEmptyString = (value) => typeof value === 'string' && value !== '';

export function repositoryRoot(cwd) {
	return gitTopLevel(resolve(isNonEmptyString(cwd) ? cwd : process.cwd()));
}

export function projectRoot(payload, env) {
	if (isNonEmptyString(env.CLAUDE_PROJECT_DIR)) return env.CLAUDE_PROJECT_DIR;
	return repositoryRoot(payload?.cwd);
}
