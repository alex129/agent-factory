import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RELEASED_VERSION = '1.0.0';
const COPY_EXCLUDED = new Set(['.git', 'node_modules']);
const FIXTURES = ['sample-project', 'second-project'];
const EXPECTED_DIR = 'expected';
const PROJECT_DIR_VARIABLE = 'CLAUDE_PROJECT_DIR';

const roots = [];
let released = '';

function tempDir(prefix) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
	roots.push(root);
	return root;
}

function envWithoutProjectDir() {
	const env = { ...process.env };
	delete env[PROJECT_DIR_VARIABLE];
	return env;
}

function runReleasedCli(args) {
	const result = spawnSync(process.execPath, [join(released, 'bin', 'agent-factory.mjs'), ...args], {
		cwd: released,
		env: envWithoutProjectDir(),
		encoding: 'utf8',
		timeout: 120_000,
	});
	return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
}

function filesUnder(root, relativeDir = '') {
	const absolute = join(root, relativeDir);
	if (!existsSync(absolute)) return [];
	return readdirSync(absolute)
		.sort()
		.flatMap((name) => {
			const relative = relativeDir === '' ? name : `${relativeDir}/${name}`;
			return statSync(join(root, relative)).isDirectory() ? filesUnder(root, relative) : [relative];
		});
}

function differingFiles(out, expected) {
	const built = filesUnder(out);
	const listed = filesUnder(expected);
	return [
		...built.filter((relative) => !listed.includes(relative)).map((relative) => `extra: ${relative}`),
		...listed.filter((relative) => !built.includes(relative)).map((relative) => `missing: ${relative}`),
		...built
			.filter((relative) => listed.includes(relative) && !readFileSync(join(out, relative)).equals(readFileSync(join(expected, relative))))
			.map((relative) => `differs: ${relative}`),
	];
}

before(() => {
	released = tempDir('release-bump-package-');
	for (const entry of readdirSync(PACKAGE_ROOT).filter((name) => !COPY_EXCLUDED.has(name))) {
		cpSync(join(PACKAGE_ROOT, entry), join(released, entry), { recursive: true, verbatimSymlinks: true });
	}
	symlinkSync(join(PACKAGE_ROOT, 'node_modules'), join(released, 'node_modules'), 'dir');
	const manifest = JSON.parse(readFileSync(join(released, 'package.json'), 'utf8'));
	assert.notEqual(manifest.version, RELEASED_VERSION);
	const prepare = spawnSync('npm', ['version', RELEASED_VERSION, '--no-git-tag-version'], {
		cwd: released,
		env: { ...envWithoutProjectDir(), GIT_CEILING_DIRECTORIES: dirname(released) },
		encoding: 'utf8',
		timeout: 300_000,
	});
	assert.equal(prepare.status, 0, `npm version failed: ${prepare.stdout}\n${prepare.stderr}`);
});

after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe('the package after the release prepare step runs npm version with no git tag', () => {
	test('should write the released tag to the version file of the package and of every fixture expected output when npm version runs the version script', () => {
		const versionFiles = ['.agent-factory/version', ...FIXTURES.map((name) => `fixtures/${name}/${EXPECTED_DIR}/.agent-factory/version`)];
		assert.deepEqual(
			versionFiles.map((relative) => [relative, readFileSync(join(released, relative), 'utf8')]),
			versionFiles.map((relative) => [relative, `v${RELEASED_VERSION}\n`]),
		);
		assert.equal(JSON.parse(readFileSync(join(released, 'package.json'), 'utf8')).version, RELEASED_VERSION);
	});

	test('should exit zero when check runs on the package', () => {
		const result = runReleasedCli(['check', '--project', released]);
		assert.equal(result.status, 0, result.output);
	});

	test('should build every fixture into outputs equal to its committed expected outputs', () => {
		const differences = FIXTURES.flatMap((name) => {
			const out = tempDir(`release-bump-${name}-`);
			const result = runReleasedCli(['build', '--project', join(released, 'fixtures', name), '--out', out]);
			assert.equal(result.status, 0, `the build of fixtures/${name} failed: ${result.output}`);
			return differingFiles(out, join(released, 'fixtures', name, EXPECTED_DIR)).map((difference) => `${name}: ${difference}`);
		});
		assert.deepEqual(differences, []);
	});
});
