import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';

const LOCKFILES = [
	['pnpm-lock.yaml', 'pnpm'],
	['package-lock.json', 'npm'],
	['yarn.lock', 'yarn'],
	['bun.lock', 'bun'],
	['bun.lockb', 'bun'],
];
const INSTALL_COMMANDS = {
	pnpm: 'pnpm install --frozen-lockfile',
	npm: 'npm ci',
	yarn: 'yarn install --frozen-lockfile',
	bun: 'bun install --frozen-lockfile',
};
const DIRECTORY_FLAGS = { pnpm: '--dir', npm: '--prefix', yarn: '--cwd', bun: '--cwd' };
const EXEC_PREFIXES = { pnpm: 'pnpm exec', npm: 'npx', yarn: 'yarn', bun: 'bunx' };
const TEST_RUNNERS = ['vitest', 'jest'];
const CHECK_SCRIPTS = ['test', 'lint', 'typecheck'];
const DEFAULT_WORKSPACES = ['apps/*', 'packages/*'];
const BASE_BRANCHES = ['main', 'master', 'develop', 'trunk'];
const ORIGIN_PREFIX = 'refs/remotes/origin/';
const ROOT_PATH = './';
const GITHUB = { forge: 'GitHub', forge_cli: 'gh', forge_url: 'https://github.com' };
const FILES = '<file> <file> …';
const MIGRATION_FOLDERS = [
	['prisma/migrations', 'prisma'],
	['drizzle', 'drizzle'],
];

export function readJson(file) {
	try {
		return JSON.parse(readFileSync(file, 'utf8'));
	} catch {
		return undefined;
	}
}

function readYamlFile(file) {
	try {
		return parseYaml(readFileSync(file, 'utf8'));
	} catch {
		return undefined;
	}
}

function slugify(text) {
	return text
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
}

function packageDirectories(projectRoot, pattern) {
	if (pattern.startsWith('!')) return [];
	const trimmed = pattern.replace(/\/\**$/, '');
	if (trimmed === pattern.replace(/\/$/, '')) return existsSync(path.join(projectRoot, trimmed, 'package.json')) ? [trimmed] : [];
	const parent = path.join(projectRoot, trimmed);
	if (!existsSync(parent)) return [];
	return readdirSync(parent, { withFileTypes: true })
		.filter((entry) => entry.isDirectory() && existsSync(path.join(parent, entry.name, 'package.json')))
		.map((entry) => `${trimmed}/${entry.name}`);
}

function workspaceDirectories(projectRoot, rootPackage) {
	const declared = readYamlFile(path.join(projectRoot, 'pnpm-workspace.yaml'))?.packages;
	const fromPackage = Array.isArray(rootPackage?.workspaces) ? rootPackage.workspaces : rootPackage?.workspaces?.packages;
	const patterns = declared ?? fromPackage ?? DEFAULT_WORKSPACES;
	return [...new Set(patterns.flatMap((pattern) => packageDirectories(projectRoot, pattern)))];
}

function scriptCommand(manager, directory, script) {
	const prefix = directory === ROOT_PATH ? '' : ` ${DIRECTORY_FLAGS[manager]} ${directory.replace(/\/$/, '')}`;
	return `${manager}${prefix} run ${script}`;
}

function detectEnvironment(manager, directory, manifest, id) {
	const scripts = manifest?.scripts ?? {};
	const environment = { id, label: `${id.charAt(0).toUpperCase()}${id.slice(1)}`, paths: [directory] };
	if (manager === undefined) return environment;
	if (scripts.test !== undefined) environment.test_command = scriptCommand(manager, directory, 'test');
	const checks = CHECK_SCRIPTS.filter((script) => scripts[script] !== undefined).map((script) => scriptCommand(manager, directory, script));
	if (checks.length > 0) environment.checks = checks;
	return environment;
}

function detectEnvironments(projectRoot, manager, rootPackage) {
	const directories = workspaceDirectories(projectRoot, rootPackage);
	if (directories.length > 0) {
		const names = directories.map((directory) => slugify(path.basename(directory)));
		return directories.map((directory, index) => {
			const id = names.indexOf(names[index]) === names.lastIndexOf(names[index]) ? names[index] : slugify(directory);
			return detectEnvironment(manager, `${directory}/`, readJson(path.join(projectRoot, directory, 'package.json')), id);
		});
	}
	if (rootPackage === undefined) return [];
	const id = slugify(String(rootPackage.name ?? '').replace(/^@[^/]*\//, '')) || 'app';
	return [detectEnvironment(manager, ROOT_PATH, rootPackage, id)];
}

function detectTestRunner(projectRoot, rootPackage, environments) {
	const manifests = [rootPackage, ...environments.map((environment) => readJson(path.join(projectRoot, environment.paths[0], 'package.json')))];
	const dependencies = manifests.flatMap((manifest) => Object.keys({ ...manifest?.dependencies, ...manifest?.devDependencies }));
	return TEST_RUNNERS.find((runner) => dependencies.includes(runner));
}

function detectFormatter(projectRoot, manager) {
	const has = (pattern) => readdirSync(projectRoot).some((name) => pattern.test(name));
	const exec = EXEC_PREFIXES[manager] ?? EXEC_PREFIXES.npm;
	if (has(/^biome\.jsonc?$/)) {
		return {
			pre_commit_format: `${exec} biome format --write`,
			format_files: `${exec} biome check --write --files-ignore-unknown=true --no-errors-on-unmatched ${FILES}`,
			lint_files: `${exec} biome lint ${FILES}`,
		};
	}
	const eslint = has(/^eslint\.config\./) || has(/^\.eslintrc/);
	const prettier = has(/^\.prettierrc/) || has(/^prettier\.config\./);
	const formatter = {};
	if (prettier) formatter.pre_commit_format = `${exec} prettier --write`;
	if (prettier) formatter.format_files = `${exec} prettier --write ${FILES}`;
	else if (eslint) formatter.format_files = `${exec} eslint --fix ${FILES}`;
	if (eslint) formatter.lint_files = `${exec} eslint ${FILES}`;
	else if (prettier) formatter.lint_files = `${exec} prettier --check ${FILES}`;
	return formatter;
}

function detectMigrations(projectRoot) {
	const found = MIGRATION_FOLDERS.find(([folder]) => existsSync(path.join(projectRoot, folder)));
	return found === undefined ? undefined : { tool: found[1], folder: `${found[0]}/` };
}

function detectGit(projectRoot, run) {
	const git = (...args) => {
		const result = run('git', args, { cwd: projectRoot, encoding: 'utf8' });
		return result.status === 0 ? result.stdout.trim() : undefined;
	};
	const remote = git('remote', 'get-url', 'origin');
	const originHead = git('symbolic-ref', 'refs/remotes/origin/HEAD');
	const branches = (git('for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes/origin') ?? '')
		.split('\n')
		.map((ref) => ref.replace(/^refs\/heads\//, '').replace(ORIGIN_PREFIX, ''))
		.filter((branch) => BASE_BRANCHES.includes(branch));
	const resolved = originHead?.startsWith(ORIGIN_PREFIX) ? originHead.slice(ORIGIN_PREFIX.length) : undefined;
	return { remote, resolved, candidates: resolved === undefined ? [...new Set(branches)] : [resolved] };
}

export function detectProject(projectRoot, { run = spawnSync } = {}) {
	const binding = {};
	const put = (section, key, value) => {
		if (value === undefined) return;
		binding[section] = { ...binding[section], [key]: value };
	};
	const manager = LOCKFILES.find(([file]) => existsSync(path.join(projectRoot, file)))?.[1];
	const rootPackage = readJson(path.join(projectRoot, 'package.json'));
	const environments = detectEnvironments(projectRoot, manager, rootPackage);
	put('toolchain', 'package_manager', manager);
	put('toolchain', 'unit_test_runner', detectTestRunner(projectRoot, rootPackage, environments));
	if (environments.length > 0) {
		binding.environments = environments;
		binding.code_roots = environments.map((environment) => environment.paths[0]);
	}
	const { remote, resolved, candidates } = detectGit(projectRoot, run);
	const githubWorkflows = existsSync(path.join(projectRoot, '.github', 'workflows'));
	if (githubWorkflows || /github\.com/.test(remote ?? '')) for (const [key, value] of Object.entries(GITHUB)) put('ci', key, value);
	put('ci', 'install', INSTALL_COMMANDS[manager]);
	put('ci', 'base_branch', resolved ?? (candidates.length === 1 ? candidates[0] : undefined));
	for (const [key, value] of Object.entries(detectFormatter(projectRoot, manager))) put('ci', key, value);
	const migrations = detectMigrations(projectRoot);
	if (migrations !== undefined) binding.migrations = migrations;
	return { binding, baseBranchCandidates: candidates };
}

export function deriveTelemetry(productName) {
	const slug = slugify(productName);
	return { receiver_id: `${slug}-otel-receiver`, events_log: `~/.cache/${slug}/otel-events.jsonl` };
}
