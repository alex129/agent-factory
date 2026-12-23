import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { createPackageCopy, createTempDir, disposeFixtureProjects } from '../scripts/fixture-project.mjs';

after(disposeFixtureProjects);

const VERSION = '9.8.7';
const ASSET_URL = `https://github.com/alex129/agent-factory/releases/download/v${VERSION}/agent-factory.tgz`;
const ARGS = ['update', '--from', 'somewhere', 'v1.2.3'];

const REQUIRE_FS = "const { readFileSync, writeFileSync } = require('node:fs');";
const IMPORT_FS = "import { readFileSync, writeFileSync } from 'node:fs';";

function recorder(loadFs, record, exitCode) {
	return [
		loadFs,
		'const input = readFileSync(0, "utf8");',
		`writeFileSync(${JSON.stringify(record)}, JSON.stringify({ args: process.argv.slice(2), allowRemote: process.env.npm_config_allow_remote ?? null, input }));`,
		"process.stdout.write('child stdout');",
		"process.stderr.write('child stderr');",
		`process.exit(${exitCode});`,
		'',
	].join('\n');
}

function packageWithoutDist() {
	const pkg = createPackageCopy();
	rmSync(join(pkg, 'dist'), { recursive: true, force: true });
	const manifestFile = join(pkg, 'package.json');
	const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
	writeFileSync(manifestFile, JSON.stringify({ ...manifest, version: VERSION }));
	return pkg;
}

function fakeNpx(exitCode) {
	const dir = createTempDir('af-npx');
	const record = join(dir, 'record.json');
	writeFileSync(join(dir, 'npx'), `#!/usr/bin/env node\n${recorder(REQUIRE_FS, record, exitCode)}`);
	chmodSync(join(dir, 'npx'), 0o755);
	return { dir, record };
}

function fakeBundle(pkg, exitCode) {
	const record = join(createTempDir('af-bundle'), 'record.json');
	mkdirSync(join(pkg, 'dist'));
	writeFileSync(join(pkg, 'dist', 'agent-factory.mjs'), recorder(IMPORT_FS, record, exitCode));
	return record;
}

function launch(launcher, npx) {
	const { npm_config_allow_remote: _inherited, ...env } = process.env;
	return spawnSync(process.execPath, [launcher, ...ARGS], {
		cwd: createTempDir('af-launch'),
		encoding: 'utf8',
		input: 'parent stdin',
		env: { ...env, PATH: `${npx.dir}${delimiter}${env.PATH}` },
	});
}

function launcherOf(pkg) {
	return join(pkg, 'bin', 'launcher.mjs');
}

function readRecord(file) {
	return JSON.parse(readFileSync(file, 'utf8'));
}

describe('launcher with no dist', () => {
	test('should call npx with the release asset of its own version, its arguments and remote tarballs allowed when dist is absent', () => {
		const npx = fakeNpx(0);
		const result = launch(launcherOf(packageWithoutDist()), npx);
		assert.equal(result.status, 0, result.stderr);
		const { args, allowRemote } = readRecord(npx.record);
		assert.deepEqual(args, ['--yes', ASSET_URL, ...ARGS]);
		assert.equal(allowRemote, 'all');
	});

	test('should pass stdio and the exit code of npx through when dist is absent', () => {
		const npx = fakeNpx(7);
		const result = launch(launcherOf(packageWithoutDist()), npx);
		assert.equal(result.status, 7, result.stderr);
		assert.equal(result.stdout, 'child stdout');
		assert.equal(result.stderr, 'child stderr');
		assert.equal(readRecord(npx.record).input, 'parent stdin');
	});

	test('should still launch when it is reached through a symlink as npm links a bin', () => {
		const npx = fakeNpx(0);
		const link = join(createTempDir('af-link'), 'agent-factory');
		symlinkSync(launcherOf(packageWithoutDist()), link);
		const result = launch(link, npx);
		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(readRecord(npx.record).args, ['--yes', ASSET_URL, ...ARGS]);
	});
});

describe('launcher with a built dist', () => {
	test('should run the bundle of dist with its arguments and never call npx when the bundle exists', () => {
		const pkg = packageWithoutDist();
		const record = fakeBundle(pkg, 0);
		const npx = fakeNpx(0);
		const result = launch(launcherOf(pkg), npx);
		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(readRecord(record).args, ARGS);
		assert.ok(!existsSync(npx.record), 'npx was called');
	});

	test('should pass stdio and the exit code of the bundle through when the bundle exists', () => {
		const pkg = packageWithoutDist();
		const record = fakeBundle(pkg, 3);
		const result = launch(launcherOf(pkg), fakeNpx(0));
		assert.equal(result.status, 3, result.stderr);
		assert.equal(result.stdout, 'child stdout');
		assert.equal(result.stderr, 'child stderr');
		assert.equal(readRecord(record).input, 'parent stdin');
	});
});
