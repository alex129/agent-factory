import { spawnSync } from 'node:child_process';
import { COMMAND_MAX_BUFFER, runGit } from '../diff-size.ts';
import { nulFields } from './ctx-text.ts';

export function gitGrep(root: string, args: string[]) {
	const result = spawnSync('git', ['grep', ...args], { cwd: root, encoding: 'utf8', maxBuffer: COMMAND_MAX_BUFFER });
	if (result.status === 0) return result.stdout;
	if (result.status === 1) return '';
	throw new Error(`git grep failed: ${(result.stderr ?? '').trim()}`);
}

export function trackedAndUntrackedFiles(root: string) {
	return nulFields(runGit(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']));
}

export function untrackedFiles(root: string) {
	return nulFields(runGit(root, ['ls-files', '-z', '--others', '--exclude-standard']));
}
