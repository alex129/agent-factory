import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { createTempDir, disposeFixtureProjects, gitInit } from '../scripts/fixture-project.mjs';
import { detectLintConfig, detectProject } from './project-detection.ts';
import { deriveTelemetry } from './project-values.ts';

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

describe('detectProject on a pnpm monorepo', () => {
	test('should detect the package manager when the lockfile exists', () => {
		const { binding } = detectProject(createPnpmMonorepo());
		assert.equal(binding.toolchain.package_manager, 'pnpm');
	});

	test('should detect no environments, no code roots and no unit test runner when the project is a monorepo', () => {
		const { binding } = detectProject(createPnpmMonorepo());
		assert.equal(binding.environments, undefined);
		assert.equal(binding.code_roots, undefined);
		assert.equal(binding.toolchain.unit_test_runner, undefined);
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
		const { binding, baseBranchCandidates } = detectProject(createPnpmMonorepo());
		assert.equal(binding.ci.base_branch, 'main');
		assert.deepEqual(baseBranchCandidates, ['main']);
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
	test('should detect npm from package-lock.json and derive the install command', () => {
		const { binding } = detectProject(createNpmProject());
		assert.equal(binding.toolchain.package_manager, 'npm');
		assert.match(binding.ci.install, /^npm ci/);
	});

	test('should detect no environments, no code roots and no unit test runner when the project has no workspaces', () => {
		const { binding } = detectProject(createNpmProject());
		assert.equal(binding.environments, undefined);
		assert.equal(binding.code_roots, undefined);
		assert.equal(binding.toolchain.unit_test_runner, undefined);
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

	test('should list the Biome config as lint_config when the root has a Biome config', () => {
		const { binding } = detectProject(createProject('af-detect-lint-biome', ['biome.json']));
		assert.deepEqual(binding.ci.lint_config, ['biome.json']);
	});

	test('should list the ESLint and Prettier configs as lint_config when the root has both', () => {
		const { binding } = detectProject(createProject('af-detect-lint-both', ['eslint.config.js', '.prettierrc']));
		assert.deepEqual([...(binding.ci.lint_config ?? [])].sort(), ['.prettierrc', 'eslint.config.js']);
	});

	test('should leave lint_config out when the root has no linter config', () => {
		const { binding } = detectProject(createProject('af-detect-lint-none', []));
		assert.equal(Object.hasOwn(binding.ci ?? {}, 'lint_config'), false);
	});

	test('should return every linter and formatter config of the root when detectLintConfig reads it', () => {
		const configs = ['biome.json', 'biome.jsonc', 'eslint.config.mjs', '.eslintrc.json', '.prettierrc', 'prettier.config.js'];
		const others = ['tsconfig.json', 'apps/web/biome.json', 'my-biome.json'];
		const found = detectLintConfig(createProject('af-detect-lint-all', [...configs, ...others]));
		assert.deepEqual([...found].sort(), [...configs].sort());
	});

	test('should return an empty list when detectLintConfig finds no linter config', () => {
		assert.deepEqual(detectLintConfig(createProject('af-detect-lint-empty', [])), []);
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
