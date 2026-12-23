import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BASE_BRANCH, git, QUIET } from './git.ts';
import { PACKAGE_ROOT } from './paths.ts';

const COMMIT_LENGTH = 12;

export function tempDirectory(prefix: string) {
	return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

export function resolveCommit(ref: string) {
	return git(PACKAGE_ROOT, ['rev-parse', `--short=${COMMIT_LENGTH}`, ref]).trim();
}

export function describeVersion(commit: string) {
	try {
		return git(PACKAGE_ROOT, ['describe', '--tags', '--abbrev=0', commit], QUIET).trim();
	} catch {
		return commit;
	}
}

export function defaultOnMain(commit: string, cwd = PACKAGE_ROOT) {
	try {
		if (git(cwd, ['rev-parse', '--is-shallow-repository'], QUIET).trim() === 'true') {
			git(cwd, ['fetch', '--unshallow', 'origin', 'main'], QUIET);
		}
		git(cwd, ['merge-base', '--is-ancestor', commit, 'origin/main'], QUIET);
		return true;
	} catch {
		return false;
	}
}

export function checkoutMain(repo: string) {
	const dir = tempDirectory('harness-eval-main-');
	git(dir, ['init', '-q', '-b', BASE_BRANCH]);
	git(dir, ['remote', 'add', 'origin', repo]);
	if (git(dir, ['ls-remote', '--heads', 'origin', BASE_BRANCH]).trim() !== '') {
		git(dir, ['fetch', '-q', 'origin', BASE_BRANCH]);
		git(dir, ['checkout', '-q', '-B', BASE_BRANCH, 'FETCH_HEAD']);
	}
	return dir;
}

export function pushMain(dir: string, message: string) {
	git(dir, ['add', '-A']);
	if (spawnSync('git', ['diff', '--cached', '--quiet'], { cwd: dir }).status === 0) return;
	git(dir, ['commit', '-q', '-m', message]);
	git(dir, ['push', '-q', 'origin', `HEAD:refs/heads/${BASE_BRANCH}`]);
}

export function checkoutRep(repo: string, branch: string) {
	const workdir = tempDirectory('harness-eval-rep-');
	git(workdir, ['init', '-q', '-b', BASE_BRANCH]);
	git(workdir, ['remote', 'add', 'origin', repo]);
	try {
		if (git(workdir, ['ls-remote', '--heads', 'origin', branch]).trim() === '') {
			rmSync(workdir, { recursive: true, force: true });
			return null;
		}
		git(workdir, ['fetch', '-q', 'origin', branch]);
		git(workdir, ['checkout', '-q', '-f', 'FETCH_HEAD']);
	} catch (error) {
		rmSync(workdir, { recursive: true, force: true });
		throw error;
	}
	return workdir;
}

export function evalBase(workdir: string) {
	const base = git(workdir, ['log', '--grep', '^eval base ', '--format=%H', '-1']).trim();
	const head = git(workdir, ['rev-parse', 'HEAD']).trim();
	return { base, head, unchanged: base === head };
}
