import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { createTempDir, disposeFixtureProjects, gitInit } from '../scripts/fixture-project.mjs';
import { deriveTelemetry, detectProject } from './project-detection.mjs';

after(disposeFixtureProjects);

function git(root, ...args) {
	const result = spawnSync('git', ['-c', 'user.name=tester', '-c', 'user.email=tester@example.com', ...args], { cwd: root, encoding: 'utf8' });
	assert.equal(result.status, 0, result.stderr);
}

function writeJson(root, file, value) {
	mkdirSync(join(root, file, '..'), { recursive: true });
	writeFileSync(join(root, file), `${JSON.stringify(value, null, 2)}\n`);
}

function writeText(root, file, text) {
	mkdirSync(join(root, file, '..'), { recursive: true });
	writeFileSync(join(root, file), text);
}

function createPnpmMonorepo() {
	const root = createTempDir('af-detect-pnpm');
	gitInit(root);
	writeText(root, 'pnpm-lock.yaml', "lockfileVersion: '9.0'\n");
	writeText(root, 'pnpm-workspace.yaml', "packages:\n  - 'apps/*'\n");
	writeJson(root, 'package.json', { name: 'acme', private: true, devDependencies: { vitest: '^2.0.0' } });
	const scripts = { test: 'vitest run', lint: 'biome lint .', typecheck: 'tsc --noEmit' };
	writeJson(root, 'apps/web/package.json', { name: '@acme/web', scripts });
	writeJson(root, 'apps/api/package.json', { name: '@acme/api', scripts });
	writeJson(root, 'biome.json', {});
	writeText(root, '.github/workflows/tests.yml', 'name: Tests\non: push\njobs: {}\n');
	git(root, 'commit', '--allow-empty', '--quiet', '-m', 'initial');
	git(root, 'branch', '-M', 'main');
	git(root, 'remote', 'add', 'origin', 'https://github.com/acme/acme.git');
	git(root, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
	return root;
}

function createNpmProject() {
	const root = createTempDir('af-detect-npm');
	gitInit(root);
	writeText(root, 'package-lock.json', '{}\n');
	writeText(root, 'eslint.config.js', 'export default [];\n');
	writeJson(root, 'package.json', {
		name: 'solo',
		scripts: { test: 'jest', lint: 'eslint .' },
		devDependencies: { jest: '^29.0.0' },
	});
	return root;
}

describe('detectProject with same-named workspace packages', () => {
	test('should give distinct environment ids when two workspace packages share a directory name', () => {
		const root = createTempDir('af-detect-dup');
		gitInit(root);
		writeText(root, 'pnpm-lock.yaml', "lockfileVersion: '9.0'\n");
		writeText(root, 'pnpm-workspace.yaml', "packages:\n  - 'apps/*'\n  - 'packages/*'\n");
		writeJson(root, 'package.json', { name: 'acme', private: true });
		writeJson(root, 'apps/api/package.json', { name: 'api-app', scripts: { test: 'vitest run' } });
		writeJson(root, 'packages/api/package.json', { name: 'api-lib', scripts: { test: 'jest' } });
		const { binding } = detectProject(root);
		const ids = binding.environments.map((environment) => environment.id);
		assert.equal(ids.length, 2);
		assert.equal(new Set(ids).size, 2, ids.join(','));
	});
});

describe('detectProject on a pnpm monorepo', () => {
	test('should detect the package manager and the unit test runner when the lockfile and the dependency exist', () => {
		const { binding } = detectProject(createPnpmMonorepo());
		assert.equal(binding.toolchain.package_manager, 'pnpm');
		assert.equal(binding.toolchain.unit_test_runner, 'vitest');
	});

	test('should detect one environment per workspace package when apps hold packages', () => {
		const { binding } = detectProject(createPnpmMonorepo());
		assert.deepEqual(binding.environments.map((environment) => environment.id).sort(), ['api', 'web']);
		const web = binding.environments.find((environment) => environment.id === 'web');
		assert.deepEqual(web.paths, ['apps/web/']);
	});

	test('should list the workspace directories as code roots when the project is a monorepo', () => {
		const { binding } = detectProject(createPnpmMonorepo());
		assert.deepEqual([...binding.code_roots].sort(), ['apps/api/', 'apps/web/']);
	});

	test('should derive the test command and the checks from the test, lint and typecheck scripts', () => {
		const { binding } = detectProject(createPnpmMonorepo());
		const web = binding.environments.find((environment) => environment.id === 'web');
		assert.match(web.test_command, /pnpm/);
		assert.match(web.test_command, /test/);
		assert.ok(web.checks.some((command) => /lint/.test(command)));
		assert.ok(web.checks.some((command) => /typecheck/.test(command)));
	});

	test('should detect the forge from the workflows and the git remote', () => {
		const { binding } = detectProject(createPnpmMonorepo());
		assert.equal(binding.ci.forge, 'GitHub');
		assert.equal(binding.ci.forge_cli, 'gh');
		assert.equal(binding.ci.forge_url, 'https://github.com');
	});

	test('should derive the install command from the package manager', () => {
		const { binding } = detectProject(createPnpmMonorepo());
		assert.match(binding.ci.install, /^pnpm install/);
	});

	test('should read the base branch from origin HEAD', () => {
		const { binding } = detectProject(createPnpmMonorepo());
		assert.equal(binding.ci.base_branch, 'main');
	});

	test('should detect the formatter from biome.json', () => {
		const { binding } = detectProject(createPnpmMonorepo());
		assert.match(binding.ci.pre_commit_format, /biome/);
		assert.notEqual(binding.ci.format_files, undefined);
		assert.notEqual(binding.ci.lint_files, undefined);
	});

	test('should leave the migrations out when no migration folder exists', () => {
		const { binding } = detectProject(createPnpmMonorepo());
		assert.equal(binding.migrations, undefined);
	});
});

describe('detectProject on a single-package npm project', () => {
	test('should detect npm and jest from package-lock.json and the dependencies', () => {
		const { binding } = detectProject(createNpmProject());
		assert.equal(binding.toolchain.package_manager, 'npm');
		assert.equal(binding.toolchain.unit_test_runner, 'jest');
		assert.match(binding.ci.install, /^npm ci/);
	});

	test('should detect a single environment with its scripts when the project has no workspaces', () => {
		const { binding } = detectProject(createNpmProject());
		assert.equal(binding.environments.length, 1);
		assert.match(binding.environments[0].test_command, /npm/);
		assert.ok(binding.environments[0].checks.some((command) => /lint/.test(command)));
		assert.ok(binding.code_roots.length > 0);
	});

	test('should detect the eslint configuration when eslint.config.js exists', () => {
		const { binding } = detectProject(createNpmProject());
		assert.notEqual(binding.ci.lint_files, undefined);
		assert.notEqual(binding.ci.lint_files, 'none');
	});

	test('should detect no forge and no base branch when there is no CI and no remote', () => {
		const { binding, baseBranchCandidates } = detectProject(createNpmProject());
		assert.equal(binding.ci.forge, undefined);
		assert.equal(binding.ci.forge_url, undefined);
		assert.equal(binding.ci.base_branch, undefined);
		assert.deepEqual(baseBranchCandidates, []);
	});
});

describe('detectProject on an empty project', () => {
	test('should return an empty binding and no candidates when nothing is detected', () => {
		const root = createTempDir('af-detect-empty');
		gitInit(root);
		const detected = detectProject(root);
		assert.deepEqual(detected.binding, {});
		assert.deepEqual(detected.baseBranchCandidates, []);
	});

	test('should return an empty binding when the root is not a git repository', () => {
		const root = createTempDir('af-detect-nogit');
		assert.deepEqual(detectProject(root).binding, {});
	});
});

describe('detectProject base branch candidates', () => {
	test('should list main and develop when both branches exist', () => {
		const root = createTempDir('af-detect-branches');
		gitInit(root);
		git(root, 'commit', '--allow-empty', '--quiet', '-m', 'initial');
		git(root, 'branch', '-M', 'main');
		git(root, 'branch', 'develop');
		const { baseBranchCandidates } = detectProject(root);
		assert.deepEqual([...baseBranchCandidates].sort(), ['develop', 'main']);
	});
});

describe('deriveTelemetry', () => {
	test('should derive the receiver id and the events log from the product name', () => {
		assert.deepEqual(deriveTelemetry('My Product'), {
			receiver_id: 'my-product-otel-receiver',
			events_log: '~/.cache/my-product/otel-events.jsonl',
		});
	});

	test('should slugify punctuation and case when the name has them', () => {
		const telemetry = deriveTelemetry('Acme Shop!');
		assert.equal(telemetry.receiver_id, 'acme-shop-otel-receiver');
		assert.equal(telemetry.events_log, '~/.cache/acme-shop/otel-events.jsonl');
	});
});

describe('detectProject formatter and migrations', () => {
	function createProject(label, files) {
		const root = createTempDir(label);
		gitInit(root);
		writeText(root, 'package-lock.json', '{}\n');
		writeJson(root, 'package.json', { name: 'solo' });
		for (const file of files) writeText(root, file, '{}\n');
		return root;
	}

	test('should detect prettier commands with the package manager runner when only a prettier config exists', () => {
		const { binding } = detectProject(createProject('af-detect-prettier', ['.prettierrc']));
		assert.equal(binding.ci.pre_commit_format, 'npx prettier --write');
		assert.equal(binding.ci.format_files, 'npx prettier --write <file> <file> …');
		assert.equal(binding.ci.lint_files, 'npx prettier --check <file> <file> …');
	});

	test('should format with prettier and lint with eslint when both configs exist', () => {
		const { binding } = detectProject(createProject('af-detect-both', ['.prettierrc', 'eslint.config.js']));
		assert.equal(binding.ci.format_files, 'npx prettier --write <file> <file> …');
		assert.equal(binding.ci.lint_files, 'npx eslint <file> <file> …');
	});

	test('should detect no formatter commands when no formatter config exists', () => {
		const { binding } = detectProject(createProject('af-detect-none', []));
		assert.equal(binding.ci?.format_files, undefined);
		assert.equal(binding.ci?.lint_files, undefined);
	});

	test('should detect prisma migrations when the prisma migrations folder exists', () => {
		const { binding } = detectProject(createProject('af-detect-prisma', ['prisma/migrations/a.sql']));
		assert.deepEqual(binding.migrations, { tool: 'prisma', folder: 'prisma/migrations/' });
	});

	test('should detect drizzle migrations when the drizzle folder exists', () => {
		const { binding } = detectProject(createProject('af-detect-drizzle', ['drizzle/a.sql']));
		assert.deepEqual(binding.migrations, { tool: 'drizzle', folder: 'drizzle/' });
	});

	test('should detect no migrations when no migrations folder exists', () => {
		const { binding } = detectProject(createProject('af-detect-nomig', []));
		assert.equal(binding.migrations, undefined);
	});
});
