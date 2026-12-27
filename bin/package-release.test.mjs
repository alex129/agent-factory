import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { createPackageCopy, createProjectWithoutCore, createTempDir, disposeFixtureProjects, PACKAGE_DIR } from '../scripts/fixture-project.mjs';

after(disposeFixtureProjects);

const SCRIPT_ENTRIES = [
	'build',
	'check',
	'ctx',
	'run-metrics',
	'watch-run',
	'review-consolidate',
	'otel-receiver',
	'diff-size',
	'run-state',
	'orchestrate',
	'probe-tests',
	'publish-evidence',
	'refs',
];
const HOOK_ENTRIES = [
	'block-convention-writes',
	'block-non-progress-writes',
	'block-source-writes',
	'block-test-writes',
	'block-unscoped-runs',
	'block-verification',
	'codex-dispatch',
	'danger-guard',
	'record-agent-session',
	'require-end',
	'require-report',
	'require-run-record',
	'require-verify-wrapper',
	'start-otel-receiver',
];
const HOOK_FILES = [...HOOK_ENTRIES.map((entry) => `${entry}.mjs`), 'LICENSE.rsc-harness'].sort();
const SCRIPT_FILES = [...SCRIPT_ENTRIES.map((entry) => `${entry}.mjs`), 'model-prices.json'];
const BIN_FILES = [...SCRIPT_FILES, ...HOOK_FILES.map((name) => `hooks/${name}`)];
const BIN_LISTING = [...SCRIPT_FILES, 'hooks'].sort();

function readJson(file) {
	return JSON.parse(readFileSync(join(PACKAGE_DIR, file), 'utf8'));
}

describe('type checking setup', () => {
	test('should run biome ci, then tsc, then the node tests when the test script runs', () => {
		assert.match(readJson('package.json').scripts.test, /^biome ci \. && tsc -p \. && node --test /);
	});

	test('should set noExplicitAny and noTsIgnore to error in biome.json', () => {
		const { suspicious } = readJson('biome.json').linter.rules;
		assert.equal(suspicious?.noExplicitAny, 'error');
		assert.equal(suspicious?.noTsIgnore, 'error');
	});

	test('should declare the launcher as the package bin', () => {
		assert.deepEqual(readJson('package.json').bin, { 'agent-factory': 'bin/launcher.mjs' });
	});
});

function releaseOptions(name) {
	const plugin = readJson('.releaserc.json').plugins.find((entry) => [entry].flat()[0] === name);
	return [plugin].flat()[1] ?? {};
}

describe('release assets and tracked files', () => {
	test('should pack the npm tarball into dist when a release runs', () => {
		assert.equal(releaseOptions('@semantic-release/npm').tarballDir, 'dist');
	});

	test('should attach the tarball of dist as agent-factory.tgz when a release is published', () => {
		assert.deepEqual(releaseOptions('@semantic-release/github').assets, [{ path: 'dist/*.tgz', name: 'agent-factory.tgz' }]);
	});

	test('should commit only package.json when a release commits', () => {
		assert.deepEqual(releaseOptions('@semantic-release/git').assets, ['package.json']);
	});

	test('should build the scripts in the release workflow', () => {
		assert.match(readFileSync(join(PACKAGE_DIR, '.github', 'workflows', 'release.yml'), 'utf8'), /run: pnpm build:scripts\n/);
	});

	test('should track no file under dist when git lists the checkout', () => {
		assert.equal(execFileSync('git', ['ls-files', 'dist'], { cwd: PACKAGE_DIR, encoding: 'utf8' }), '');
	});
});

describe('release build and packed install', () => {
	let pkg;
	let built;
	let packed;
	let installed;

	before(() => {
		pkg = createPackageCopy();
		symlinkSync(join(PACKAGE_DIR, 'node_modules'), join(pkg, 'node_modules'));
		mkdirSync(join(pkg, 'dist', 'bin'), { recursive: true });
		writeFileSync(join(pkg, 'dist', 'old.mjs'), 'export const old = 1\n');
		writeFileSync(join(pkg, 'dist', 'bin', 'old.mjs'), 'export const old = 1\n');
		built = spawnSync(readJson('package.json').scripts['build:scripts'], { cwd: pkg, shell: true, encoding: 'utf8' });
		const destination = createTempDir('af-pack');
		const output = execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', destination], {
			cwd: pkg,
			encoding: 'utf8',
			env: { ...process.env, npm_config_offline: 'true' },
		});
		const [tarball] = JSON.parse(output);
		packed = tarball.files.map((file) => file.path);
		installed = join(createTempDir('af-install'), 'node_modules', 'agent-factory');
		mkdirSync(installed, { recursive: true });
		rmSync(join(pkg, 'node_modules'));
		execFileSync('tar', ['-xzf', join(destination, tarball.filename), '-C', installed, '--strip-components=1']);
	});

	test('should write the script bundles to dist/bin and the CLI bundle to dist, removing stale files', () => {
		assert.equal(built.status, 0, built.stderr);
		assert.deepEqual(readdirSync(join(pkg, 'dist')).sort(), ['agent-factory.mjs', 'bin']);
		assert.deepEqual(readdirSync(join(pkg, 'dist', 'bin')).sort(), BIN_LISTING);
		assert.deepEqual(readdirSync(join(pkg, 'dist', 'bin', 'hooks')).sort(), HOOK_FILES);
	});

	test('should pack the launcher, the CLI bundle and every script bundle', () => {
		for (const file of ['bin/launcher.mjs', 'dist/agent-factory.mjs', ...BIN_FILES.map((name) => `dist/bin/${name}`)]) {
			assert.ok(packed.includes(file), `${file} is missing from the package`);
		}
	});

	test('should pack the reference doc that update installs as the core README', () => {
		assert.ok(packed.includes('docs/reference.md'), 'docs/reference.md is missing from the package');
	});

	test('should print only the CLI usage when the packed CLI runs with no argument and no dependency installed', () => {
		assert.ok(!existsSync(join(installed, 'node_modules')));
		const result = spawnSync(process.execPath, [join(installed, 'bin', 'launcher.mjs')], {
			cwd: createTempDir('af-run'),
			encoding: 'utf8',
		});
		assert.equal(result.status, 1, result.stderr);
		assert.equal(result.stdout, '');
		assert.equal(result.stderr, 'agent-factory: unknown command (none); usage: agent-factory <init|update|build|check> [--from <dir>] [<tag>]\n');
	});

	test('should install the prebuilt script bundles when the packed CLI runs update', () => {
		const project = createProjectWithoutCore();
		const tag = 'v9.9.9';
		const result = spawnSync(process.execPath, [join(installed, 'bin', 'launcher.mjs'), 'update', tag], {
			cwd: project,
			encoding: 'utf8',
			env: { ...process.env, AGENT_FACTORY_TAG: tag },
		});
		assert.equal(result.status, 0, result.stderr);
		const binDir = join(project, '.agent-factory', 'bin');
		assert.deepEqual(readdirSync(binDir).sort(), BIN_LISTING);
		assert.deepEqual(readdirSync(join(binDir, 'hooks')).sort(), HOOK_FILES);
		for (const name of BIN_FILES) {
			assert.equal(readFileSync(join(binDir, name), 'utf8'), readFileSync(join(installed, 'dist', 'bin', name), 'utf8'), `${name} differs`);
		}
	});
});
