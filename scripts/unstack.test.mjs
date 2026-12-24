import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { createProjectWithoutCore, disposeFixtureProjects } from './fixture-project.mjs';
import { main as runEngine } from './orchestrate.ts';
import { main as runState } from './run-state.ts';

after(() => disposeFixtureProjects());

function git(root, ...args) {
	const settings = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false'];
	const result = spawnSync('git', [...settings, ...args], { cwd: root, encoding: 'utf8' });
	assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
	return result.stdout.trim();
}

function repositoryWithoutRemote() {
	const root = createProjectWithoutCore();
	git(root, 'add', '-A');
	git(root, 'commit', '--quiet', '--allow-empty', '-m', 'base');
	git(root, 'branch', '--force', 'main', 'HEAD');
	git(root, 'checkout', '--quiet', '-b', 'upper');
	const result = runState(['init', 'issue=EVAL-1', 'base=main'], { cwd: root, now: () => new Date() });
	assert.equal(result.code, 0, result.stderr);
	return root;
}

const unstack = (root, blocker, merged) =>
	runEngine(['unstack', '--blocker', blocker, '--merged', merged, '--modes', 'modes'], { cwd: root, now: () => new Date() });

const record = (root) => readFileSync(join(root, '.agent-runs', 'metrics_none.md'), 'utf8');

describe('unstack in a repository with no remote', () => {
	test('should sync against the local project base when the merged commit is on it', () => {
		const root = repositoryWithoutRemote();
		const merged = git(root, 'rev-parse', 'main');

		const result = unstack(root, merged, merged);

		assert.equal(result.code, 0, result.stderr);
		assert.match(result.stdout, /^Step: unstacked — .* over main$/m);
		assert.match(record(root), /^base main\nbase main$|^base main$[\s\S]*^base main$/m);
	});

	test('should refuse and write nothing when the blocker head is not a known commit', () => {
		const root = repositoryWithoutRemote();
		const before = record(root);

		const result = unstack(root, '0123456789012345678901234567890123456789', git(root, 'rev-parse', 'main'));

		assert.equal(result.code, 1);
		assert.match(result.stderr, /--blocker 0123456789012345678901234567890123456789 is not a known commit/);
		assert.equal(record(root), before);
	});
});
