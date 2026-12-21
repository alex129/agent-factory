import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { createProjectWithoutCore, createTempDir, disposeFixtureProjects } from './fixture-project.mjs';
import { panel } from './orchestrate.mjs';

const NOW = () => new Date('2026-03-04T05:06:07Z');

after(() => disposeFixtureProjects());

function write(root, path, text) {
	mkdirSync(dirname(join(root, path)), { recursive: true });
	writeFileSync(join(root, path), text);
}

function git(root, ...args) {
	const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
	assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
	return result.stdout.trim();
}

function commit(root, message) {
	git(root, 'add', '-A');
	git(root, 'commit', '--quiet', '-m', message);
	return git(root, 'rev-parse', 'HEAD');
}

function createReview(changedPath) {
	const root = createProjectWithoutCore();
	git(root, 'config', 'user.email', 'test@example.com');
	git(root, 'config', 'user.name', 'Test');
	git(root, 'config', 'commit.gpgsign', 'false');
	write(root, '.gitignore', '.agent-runs/\n');
	const base = commit(root, 'base');
	write(root, changedPath, 'changed\n');
	const head = commit(root, 'head');
	git(root, 'checkout', '--quiet', base);
	write(root, '.agent-runs/digest_pr-7_backend.md', '## Intent\nreview\n\n## Skills\n- `.claude/skills/review-probe/SKILL.md`\n');
	write(root, '.agent-runs/context_pr-7.md', 'PR CONTEXT PROBE\n');
	const modes = createTempDir('af-review-modes');
	write(modes, 'orchestrator/launch/reviewer.md', 'Report: <<report>>\nDigest: <<digest>>\n');
	const output = panel(['--change', 'pr-7', '--round', '1', '--base', base, '--head', head, '--modes', modes], { cwd: root, now: NOW });
	const launchFile = output.match(/^Launch: reviewer (\S+)/m)?.[1];
	assert.ok(launchFile, output);
	return { base, head, output, launch: readFileSync(join(root, launchFile), 'utf8') };
}

describe('panel of a pull request head that is not checked out', () => {
	test('should scope the reviewer to the diff up to the head when the changed file is in an environment', () => {
		const { base, head, output, launch } = createReview('apps/api/src/orders/total.ts');

		assert.ok(launch.includes(`Diff: git diff ${base} ${head} --stat; git diff ${base} ${head} -- apps/api/`), launch);
		assert.ok(output.includes(`--head ${head}`), output);
	});

	test('should give the reviewer the context file and the skills of its digest when the review is a pull request', () => {
		const { launch } = createReview('apps/api/src/orders/total.ts');

		assert.ok(launch.includes('PR CONTEXT PROBE'), launch);
		assert.ok(launch.includes('## Skills\n- `.claude/skills/review-probe/SKILL.md`'), launch);
	});

	test('should give the reviewer the whole diff when no changed path belongs to an environment', () => {
		const { base, head, launch } = createReview('NOTES.md');

		assert.ok(launch.includes(`git diff ${base} ${head} -- .;`), launch);
	});
});
