import { copyFileSync, existsSync, mkdtempSync, rmSync, statSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { git } from './git.ts';
import { RUNS } from './record.ts';
import { Refusal } from './refusal.ts';

function copyIndex(cwd: string, index: string) {
	const source = git(cwd, ['rev-parse', '--git-path', 'index']);
	if (source.status !== 0) return;
	const file = resolve(cwd, source.stdout.trim());
	if (!existsSync(file)) return;
	const seconds = Number(statSync(file, { bigint: true }).mtimeMs / 1000n);
	copyFileSync(file, index);
	utimesSync(index, seconds, seconds);
}

export function worktreeTree(cwd: string): string {
	const directory = mkdtempSync(join(tmpdir(), 'run-state-index-'));
	try {
		const index = join(directory, 'index');
		copyIndex(cwd, index);
		const env = { ...process.env, GIT_INDEX_FILE: index };
		const added = git(cwd, ['add', '-A'], env);
		const pruned = added.status === 0 ? git(cwd, ['rm', '-r', '-f', '-q', '--cached', '--ignore-unmatch', '--', RUNS], env) : added;
		const written = pruned.status === 0 ? git(cwd, ['write-tree'], env) : pruned;
		if (written.status !== 0) throw new Refusal(`cannot compute the tree of the worktree: ${written.stderr.trim()}`);
		return written.stdout.trim();
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}
