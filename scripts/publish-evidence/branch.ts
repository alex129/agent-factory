import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { git } from '../run-state/git.ts';
import { evidencePath } from './comment.ts';
import type { Page } from './gallery.ts';

const TRIES = 5;

export type Evidence = { branch: string; pr: string; sha: string; captures: string[]; pages: Page[]; openPulls: () => string[] };

function run(cwd: string, args: string[], env?: NodeJS.ProcessEnv): string {
	const result = git(cwd, args, env);
	if (result.status !== 0) throw new Error(`git ${args[0]} failed: ${result.stderr.trim()}`);
	return result.stdout.trim();
}

const refOf = (branch: string) => `refs/heads/${branch}`;

function remoteTip(cwd: string, branch: string): string {
	const tip = run(cwd, ['ls-remote', 'origin', refOf(branch)]).split('\t')[0];
	if (tip !== '') run(cwd, ['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', 'origin', refOf(branch)]);
	return tip;
}

function keptFolders(cwd: string, tip: string, { pr, openPulls }: Evidence) {
	if (tip === '') return [];
	const open = new Set(openPulls().filter((number) => number !== pr));
	return run(cwd, ['ls-tree', tip])
		.split('\n')
		.flatMap((line) => {
			const [, tree, name, number] = line.match(/^040000 tree (\S+)\t(pr-(\d+))$/) ?? [];
			return open.has(number) ? [{ tree, name }] : [];
		});
}

function commitOf(cwd: string, tip: string, evidence: Evidence): string {
	const directory = mkdtempSync(join(tmpdir(), 'publish-evidence-'));
	try {
		const env = { ...process.env, GIT_INDEX_FILE: join(directory, 'index') };
		for (const { tree, name } of keptFolders(cwd, tip, evidence)) run(cwd, ['read-tree', `--prefix=${name}/`, tree], env);
		const add = (path: string, source: string) => {
			const blob = run(cwd, ['hash-object', '-w', '--no-filters', '--', source]);
			run(cwd, ['update-index', '--add', '--cacheinfo', `100644,${blob},${path}`], env);
		};
		for (const capture of evidence.captures) add(evidencePath(evidence, capture), capture);
		for (const { path, content } of evidence.pages) {
			const source = join(directory, 'page');
			writeFileSync(source, content);
			add(path, source);
		}
		return run(cwd, ['commit-tree', run(cwd, ['write-tree'], env), '-m', 'chore: publish UI evidence']);
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}

export function pushEvidence(cwd: string, evidence: Evidence) {
	const ref = refOf(evidence.branch);
	let refusal = '';
	for (let attempt = 0; attempt < TRIES; attempt += 1) {
		const tip = remoteTip(cwd, evidence.branch);
		if (tip !== '' && git(cwd, ['cat-file', '-e', `${tip}^{commit}`]).status !== 0) {
			refusal = 'the branch moved while it was fetched';
			continue;
		}
		const commit = commitOf(cwd, tip, evidence);
		const pushed = git(cwd, ['push', `--force-with-lease=${ref}:${tip}`, 'origin', `${commit}:${ref}`]);
		if (pushed.status === 0) return;
		refusal = pushed.stderr.trim();
	}
	throw new Error(`the push of ${evidence.branch} failed ${TRIES} times: ${refusal}`);
}
