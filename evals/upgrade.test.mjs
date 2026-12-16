import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const CHECKOUT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = join(CHECKOUT, 'evals', 'upgrade-fixture');
const UPGRADE_TAG_PATTERN = 'v2.*';
const CLI = join(CHECKOUT, 'bin', 'agent-factory.mjs');
const GIT_ENV = {
	...process.env,
	GIT_AUTHOR_NAME: 'upgrade',
	GIT_AUTHOR_EMAIL: 'upgrade@example.com',
	GIT_COMMITTER_NAME: 'upgrade',
	GIT_COMMITTER_EMAIL: 'upgrade@example.com',
};

const root = mkdtempSync(join(tmpdir(), 'upgrade-test-'));
let counter = 0;

after(() => rmSync(root, { recursive: true, force: true }));

function run(command, args, cwd, options = {}) {
	return spawnSync(command, args, { cwd, encoding: 'utf8', env: GIT_ENV, ...options });
}

function freshDir(name) {
	counter += 1;
	const dir = join(root, `${counter}-${name}`);
	mkdirSync(dir, { recursive: true });
	return dir;
}

function step(label, tag, cwd, command, args) {
	const result = run(command, args, cwd);
	assert.equal(result.status, 0, `upgrade from ${tag} failed at step ${label}\n${result.stdout}\n${result.stderr}`);
}

function cli(label, tag, cwd, cliPath, args) {
	step(label, tag, cwd, process.execPath, [cliPath, ...args]);
}

function fixtureCopy(name) {
	const dir = freshDir(name);
	cpSync(FIXTURE, dir, { recursive: true });
	step('git-init', 'fixture', dir, 'git', ['init', '-q']);
	return dir;
}

function extractTag(tag) {
	const dir = freshDir(`tag-${tag}`);
	const archive = run('git', ['archive', tag], CHECKOUT, { encoding: 'buffer', maxBuffer: 1 << 30 });
	assert.equal(archive.status, 0, `git archive ${tag} failed\n${archive.stderr}`);
	const extract = run('tar', ['-x', '-C', dir], CHECKOUT, { input: archive.stdout, encoding: 'buffer' });
	assert.equal(extract.status, 0, `tar extract ${tag} failed\n${extract.stderr}`);
	symlinkSync(join(CHECKOUT, 'node_modules'), join(dir, 'node_modules'));
	return dir;
}

function oldInstall(tag) {
	const tagDir = extractTag(tag);
	const project = fixtureCopy(`old-${tag}`);
	cli('old-init', tag, project, join(tagDir, 'bin', 'agent-factory.mjs'), ['init', '--from', tagDir]);
	return project;
}

function upgrade(tag, mode) {
	const project = oldInstall(tag);
	let target = project;
	if (mode === 'update') {
		target = freshDir(`copy-${tag}`);
		cpSync(project, target, { recursive: true });
	}
	cli(mode, tag, target, CLI, [mode, '--from', CHECKOUT]);
	cli('build', tag, target, CLI, ['build']);
	cli('check', tag, target, CLI, ['check']);
}

const tags = run('git', ['tag', '--list', UPGRADE_TAG_PATTERN, '--sort=v:refname'], CHECKOUT).stdout.split('\n').filter(Boolean);

if (tags.length === 0) {
	test('should find v2 tags when upgrading', () => {
		assert.fail('no v2.* tags found: run `git fetch --tags`');
	});
}

for (const tag of tags) {
	test(`should upgrade from ${tag} when running init over the old install`, () => {
		upgrade(tag, 'init');
	});
	test(`should upgrade from ${tag} when running update over the old install`, () => {
		upgrade(tag, 'update');
	});
}

test('should install fresh when running init on the fixture', () => {
	const project = fixtureCopy('fresh');
	cli('init', 'fresh', project, CLI, ['init', '--from', CHECKOUT]);
	cli('build', 'fresh', project, CLI, ['build']);
	cli('check', 'fresh', project, CLI, ['check']);
});
