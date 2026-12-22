import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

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
const EXEC_PREFIXES = { pnpm: 'pnpm exec', npm: 'npx', yarn: 'yarn', bun: 'bunx' };
const BASE_BRANCHES = ['main', 'master', 'develop', 'trunk'];
const ORIGIN_PREFIX = 'refs/remotes/origin/';
const GITHUB = { forge: 'GitHub', forge_cli: 'gh', forge_url: 'https://github.com' };
const FILES = '<file> <file> …';
const LINT_CONFIG_FILES = [/^biome\.jsonc?$/, /^eslint\.config\./, /^\.eslintrc/, /^\.prettierrc/, /^prettier\.config\./];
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

function slugify(text) {
	return text
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
}

export function detectLintConfig(projectRoot) {
	return readdirSync(projectRoot).filter((name) => LINT_CONFIG_FILES.some((pattern) => pattern.test(name)));
}

function detectFormatter(projectRoot, manager) {
	const configs = detectLintConfig(projectRoot);
	if (configs.length === 0) return {};
	const has = (pattern) => configs.some((name) => pattern.test(name));
	const exec = EXEC_PREFIXES[manager] ?? EXEC_PREFIXES.npm;
	if (has(/^biome\.jsonc?$/)) {
		return {
			pre_commit_format: `${exec} biome format --write`,
			format_files: `${exec} biome check --write --files-ignore-unknown=true --no-errors-on-unmatched ${FILES}`,
			lint_files: `${exec} biome lint ${FILES}`,
			lint_config: configs,
		};
	}
	const eslint = has(/^eslint\.config\./) || has(/^\.eslintrc/);
	const prettier = has(/^\.prettierrc/) || has(/^prettier\.config\./);
	const formatter = { lint_config: configs };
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
	put('toolchain', 'package_manager', manager);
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
