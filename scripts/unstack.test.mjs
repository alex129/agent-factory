import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { devNull } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { createProjectWithoutCore, disposeFixtureProjects } from './fixture-project.mjs';
import { main as runEngine } from './orchestrate.ts';
import { main as runState } from './run-state.ts';

process.env.GIT_CONFIG_GLOBAL = devNull;
process.env.GIT_CONFIG_SYSTEM = devNull;

after(() => disposeFixtureProjects());

function git(root, ...args) {
	const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
	assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
	return result.stdout.trim();
}

function commitFile(root, path, text) {
	writeFileSync(join(root, path), text);
	git(root, 'add', '--', path);
	git(root, 'commit', '--quiet', '-m', path);
	return git(root, 'rev-parse', 'HEAD');
}

function repositoryWithoutRemote() {
	const root = createProjectWithoutCore();
	git(root, 'config', 'user.email', 'test@example.com');
	git(root, 'config', 'user.name', 'Test');
	git(root, 'config', 'commit.gpgsign', 'false');
	git(root, 'add', '-A');
	git(root, 'commit', '--quiet', '--allow-empty', '-m', 'base');
	git(root, 'checkout', '--quiet', '-B', 'main');
	git(root, 'checkout', '--quiet', '-b', 'blocker');
	const blocker = commitFile(root, 'shared.txt', 'lower\n');
	git(root, 'checkout', '--quiet', '-b', 'upper');
	commitFile(root, 'shared.txt', 'upper\n');
	commitFile(root, 'upper.txt', 'upper\n');
	git(root, 'checkout', '--quiet', 'main');
	git(root, 'merge', '--quiet', '--squash', 'blocker');
	git(root, 'commit', '--quiet', '-m', 'squash');
	const merged = git(root, 'rev-parse', 'HEAD');
	git(root, 'checkout', '--quiet', 'upper');
	const result = runState(['init', 'issue=EVAL-1', 'base=blocker'], { cwd: root, now: () => new Date() });
	assert.equal(result.code, 0, result.stderr);
	return { root, blocker, merged };
}

const unstack = (root, blocker, merged) =>
	runEngine(['unstack', '--blocker', blocker, '--merged', merged, '--modes', 'modes'], { cwd: root, now: () => new Date() });

const record = (root) => readFileSync(join(root, '.agent-runs', 'metrics_none.md'), 'utf8');

describe('unstack in a repository with no remote', () => {
	test('should leave only the upper change against the local project base when the blocker was squashed into it', () => {
		const { root, blocker, merged } = repositoryWithoutRemote();

		const result = unstack(root, blocker, merged);

		assert.equal(result.code, 0, result.stderr);
		assert.match(result.stdout, /^Step: unstacked — .* over main$/m);
		assert.deepEqual(git(root, 'diff', '--name-only', 'main', 'HEAD').split('\n'), ['shared.txt', 'upper.txt']);
		assert.equal(readFileSync(join(root, 'shared.txt'), 'utf8'), 'upper\n');
		assert.equal(git(root, 'merge-base', 'main', 'HEAD'), merged);
		assert.equal(record(root).trimEnd().split('\n').at(-1), 'base main');
	});

	test('should refuse and write nothing when the blocker head is not a known commit', () => {
		const { root, merged } = repositoryWithoutRemote();
		const before = record(root);

		const result = unstack(root, '0123456789012345678901234567890123456789', merged);

		assert.equal(result.code, 1);
		assert.match(result.stderr, /--blocker 0123456789012345678901234567890123456789 is not a known commit/);
		assert.equal(record(root), before);
	});
});
