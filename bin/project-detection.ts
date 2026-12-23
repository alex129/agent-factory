import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { type Binding, type Detected, formatterFor } from './project-values.ts';
import type { Run } from './release.ts';

const LOCKFILES: [file: string, manager: string][] = [
	['pnpm-lock.yaml', 'pnpm'],
	['package-lock.json', 'npm'],
	['yarn.lock', 'yarn'],
	['bun.lock', 'bun'],
	['bun.lockb', 'bun'],
];
const INSTALL_COMMANDS: Record<string, string> = {
	pnpm: 'pnpm install --frozen-lockfile',
	npm: 'npm ci',
	yarn: 'yarn install --frozen-lockfile',
	bun: 'bun install --frozen-lockfile',
};
const BASE_BRANCHES = ['main', 'master', 'develop', 'trunk'];
const ORIGIN_PREFIX = 'refs/remotes/origin/';
const GITHUB = { forge: 'GitHub', forge_cli: 'gh', forge_url: 'https://github.com' };
const LINT_CONFIG_FILES = [/^biome\.jsonc?$/, /^eslint\.config\./, /^\.eslintrc/, /^\.prettierrc/, /^prettier\.config\./];
const MIGRATION_FOLDERS: [folder: string, tool: string][] = [
	['prisma/migrations', 'prisma'],
	['drizzle', 'drizzle'],
];

export function readJson(file: string) {
	try {
		return JSON.parse(readFileSync(file, 'utf8'));
	} catch {
		return undefined;
	}
}

export function detectLintConfig(projectRoot: string) {
	return readdirSync(projectRoot).filter((name) => LINT_CONFIG_FILES.some((pattern) => pattern.test(name)));
}

function detectMigrations(projectRoot: string) {
	const found = MIGRATION_FOLDERS.find(([folder]) => existsSync(path.join(projectRoot, folder)));
	return found === undefined ? undefined : { tool: found[1], folder: `${found[0]}/` };
}

function detectGit(projectRoot: string, run: Run) {
	const git = (...args: string[]) => {
		const result = run('git', args, { cwd: projectRoot, encoding: 'utf8' });
		return result.status === 0 ? String(result.stdout).trim() : undefined;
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

export function detectProject(projectRoot: string, { run = spawnSync }: { run?: Run } = {}): Detected {
	const binding: Binding = {};
	const put = (section: string, key: string, value: unknown) => {
		if (value === undefined) return;
		binding[section] = { ...binding[section], [key]: value };
	};
	const manager = LOCKFILES.find(([file]) => existsSync(path.join(projectRoot, file)))?.[1];
	put('toolchain', 'package_manager', manager);
	const { remote, resolved, candidates } = detectGit(projectRoot, run);
	const githubWorkflows = existsSync(path.join(projectRoot, '.github', 'workflows'));
	if (githubWorkflows || /github\.com/.test(remote ?? '')) for (const [key, value] of Object.entries(GITHUB)) put('ci', key, value);
	put('ci', 'install', INSTALL_COMMANDS[manager ?? '']);
	put('ci', 'base_branch', resolved ?? (candidates.length === 1 ? candidates[0] : undefined));
	for (const [key, value] of Object.entries(formatterFor(detectLintConfig(projectRoot), manager))) put('ci', key, value);
	const migrations = detectMigrations(projectRoot);
	if (migrations !== undefined) binding.migrations = migrations;
	return { binding, baseBranchCandidates: candidates };
}
