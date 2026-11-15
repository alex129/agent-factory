import { execFileSync } from 'node:child_process';

function gitTopLevel(cwd) {
	try {
		return execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
	} catch {
		return '';
	}
}

export function resolveProjectRoot({ cwd = process.cwd(), env = process.env } = {}) {
	const topLevel = gitTopLevel(cwd);
	if (topLevel !== '') return topLevel;
	const projectDir = env.CLAUDE_PROJECT_DIR;
	if (typeof projectDir === 'string' && projectDir !== '') return projectDir;
	throw new Error(`cannot resolve the project root: ${cwd} is not inside a git work tree and CLAUDE_PROJECT_DIR is not set`);
}

let cachedRoot = null;

export function projectRoot() {
	if (cachedRoot === null) cachedRoot = resolveProjectRoot();
	return cachedRoot;
}
