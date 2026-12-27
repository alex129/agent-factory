import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { createProjectWithoutCore } from '../fixture-project.mjs';

export const REPO = 'apps/api/src/orders/repo.ts';
export const USE = 'apps/api/src/orders/use.ts';
export const OTHER = 'apps/api/src/orders/other.ts';
export const RECORD = '.agent-runs/refs.jsonl';
export const REPO_LINES = [
	'export class Repo {',
	'\tsave() {',
	'\t\treturn 1;',
	'\t}',
	'',
	'\tfind() {',
	'\t\treturn 2;',
	'\t}',
	'}',
	'',
	'export function free() {',
	'\treturn 3;',
	'}',
	'',
	'export {};',
];
export function write(root, path, text) {
	mkdirSync(dirname(join(root, path)), { recursive: true });
	writeFileSync(join(root, path), text);
}

export const read = (root, path) => readFileSync(join(root, path), 'utf8');

export function git(root, ...args) {
	const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
	assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
	return result.stdout.trim();
}

export function project({ lsp = { languages: ['typescript'] }, files = {}, runs = true } = {}) {
	const root = createProjectWithoutCore();
	const bindingFile = join(root, 'harness', 'project.yaml');
	const binding = parseYaml(readFileSync(bindingFile, 'utf8'));
	if (lsp) binding.lsp = lsp;
	writeFileSync(bindingFile, stringifyYaml(binding, { lineWidth: 0 }));
	write(root, REPO, `${REPO_LINES.join('\n')}\n`);
	for (const [path, text] of Object.entries(files)) write(root, path, text);
	git(root, 'config', 'user.email', 'test@example.com');
	git(root, 'config', 'user.name', 'Test');
	git(root, 'config', 'commit.gpgsign', 'false');
	git(root, 'add', '-A');
	git(root, 'commit', '--quiet', '-m', 'base');
	if (runs) mkdirSync(join(root, '.agent-runs'), { recursive: true });
	return root;
}
