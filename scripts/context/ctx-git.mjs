import { spawnSync } from 'node:child_process';
import { COMMAND_MAX_BUFFER, runGit } from '../diff-size.mjs';
import { nulFields } from './ctx-text.mjs';

export function gitGrep(root, args) {
	const result = spawnSync('git', ['grep', ...args], { cwd: root, encoding: 'utf8', maxBuffer: COMMAND_MAX_BUFFER });
	if (result.status === 0) return result.stdout;
	if (result.status === 1) return '';
	throw new Error(`git grep failed: ${(result.stderr ?? '').trim()}`);
}

export function trackedAndUntrackedFiles(root) {
	return nulFields(runGit(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']));
}

export function untrackedFiles(root) {
	return nulFields(runGit(root, ['ls-files', '-z', '--others', '--exclude-standard']));
}
