import { readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { gitOutput, repositoryRoot } from './project-root.ts';

export type Context = {
	cwd: string;
	home: string;
	homes: string[];
	cwds: string[];
	roots: () => string[];
	protectedBranches: () => string[];
	currentBranch: () => string;
};

export function canonical(path: string): string[] {
	try {
		return [path, realpathSync.native(path)];
	} catch {
		return [path];
	}
}

function readProtectedBranches(projectDirectory: string): string[] {
	try {
		const binding = JSON.parse(readFileSync(resolve(projectDirectory, '.agent-factory', 'binding.json'), 'utf8'));
		return [binding?.ci?.base_branch, binding?.ci?.main_branch].filter((branch) => typeof branch === 'string' && branch !== '');
	} catch {
		return [];
	}
}

export function targetContext(cwd: string, projectDirectory: string): Context {
	let root: string[] | null = null;
	let branches: string[] | null = null;
	const home = homedir();
	return {
		cwd,
		home,
		homes: canonical(home),
		cwds: canonical(cwd),
		roots: () => {
			root = root ?? canonical(repositoryRoot(cwd));
			return root;
		},
		protectedBranches: () => {
			branches = branches ?? readProtectedBranches(projectDirectory);
			return branches;
		},
		currentBranch: () => gitOutput(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']),
	};
}
