import { mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runRecord } from '../../hooks/lib/run-record.ts';
import { git, headSha } from '../run-state/git.ts';
import { RUNS } from '../run-state/record.ts';
import { Refusal } from '../run-state/refusal.ts';
import { halt } from './blocks.ts';
import { environmentOfFile, isUnder, outsideRuns, owns } from './environments.ts';
import { gitOut, has } from './io.ts';
import { resumed } from './launches.ts';
import { blockStart, currentBranchName } from './repository.ts';
import { ops, register } from './run-record.ts';
import { sleep } from '../retry.ts';
import type { Entry, Run } from './types.ts';

const COMMIT_MUTEX = `${RUNS}/commit.lock`;
const MUTEX_TIMEOUT_MS = 30_000;
const MUTEX_RETRY_MS = 200;
const TRAILER = 'Agent-Environment';

function acquire(mutex: string) {
	const deadline = Date.now() + MUTEX_TIMEOUT_MS;
	for (;;) {
		try {
			mkdirSync(mutex);
			return;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
			if (Date.now() > deadline) throw new Refusal(`${COMMIT_MUTEX} is still held after 30 s: remove it when no commit is running`);
			sleep(MUTEX_RETRY_MS);
		}
	}
}

export function withMutex<Result>(run: Run, action: () => Result): Result {
	const mutex = join(run.cwd, COMMIT_MUTEX);
	mkdirSync(dirname(mutex), { recursive: true });
	acquire(mutex);
	try {
		return action();
	} finally {
		rmSync(mutex, { recursive: true, force: true });
	}
}

export function commitPaths(run: Run, paths: string[], message: string, env: string): { sha?: string | null; error?: string } {
	const known = paths.filter((path) => has(run, path) || gitOut(run, 'ls-files', '--', path) !== '');
	if (known.length === 0) return { sha: null };
	const added = git(run.cwd, ['add', '--', ...known]);
	if (added.status !== 0) return { error: added.stderr.trim() };
	if (git(run.cwd, ['diff', '--cached', '--quiet']).status === 0) return { sha: null };
	const committed = git(run.cwd, ['commit', '-m', message, '-m', `${TRAILER}: ${env}`]);
	if (committed.status !== 0) {
		git(run.cwd, ['reset', '--quiet', '--', ...known]);
		return { error: `${committed.stdout}${committed.stderr}`.trim() };
	}
	return { sha: headSha(run.cwd) };
}

export const subject = (entry: Entry, batch: string) => `${entry.type}(${entry.scope}): ${entry.summary} — ${batch} (${entry.id})`;

function dirtyFiles(run: Run, envs: string[], held: string[]): string[] {
	const status = git(run.cwd, ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all']).stdout;
	return outsideRuns(status.split('\0').map((line) => line.slice(3))).filter((file) => owns(run, envs, file) || !owns(run, held, file));
}

export function launchCommits(run: Run, env: string, messages: string[]): string[][] {
	const log = gitOut(
		run,
		...['-c', 'core.quotePath=false', 'log', '--no-renames', '--diff-merges=first-parent', '--name-only'],
		`--format=%x01%s%x02%(trailers:key=${TRAILER},valueonly,separator=%x2C)`,
		`${blockStart(run)}..HEAD`,
	);
	const wanted = messages.map((message) => `${message}\x02${env}`);
	return log
		.split('\x01')
		.map((commit) => commit.split('\n'))
		.filter(([identity]) => wanted.includes(identity))
		.map(([, ...files]) => files);
}

export type CommitPoint = { env: string; envs: string[]; held: string[]; entry: Entry; batch: string; phase: string; name: string };

function registerCrossing(run: Run, { env, envs, entry, batch }: CommitPoint, files: string[]) {
	const { allowed } = runRecord(run.cwd);
	const permitted = (file: string) => allowed.some((path) => isUnder(path, file));
	const foreign = files.filter((file) => environmentOfFile(run, file) !== undefined && !owns(run, envs, file) && !permitted(file));
	if (foreign.length > 0) register(run, 'decision', `${subject(entry, batch)} [${env}] holds files of another environment: ${foreign.join(', ')}`);
}

export function commitPoint(run: Run, point: CommitPoint) {
	const { env, envs, held, entry, batch, phase, name } = point;
	if (resumed(run) && launchCommits(run, env, [subject(entry, batch)]).length > 0) return;
	const files = dirtyFiles(run, envs, held);
	const result = withMutex(run, () => {
		const committed = commitPaths(run, files, subject(entry, batch), env);
		if (committed.sha) ops(run, `batch:${phase}`);
		return committed;
	});
	if (result.error)
		halt(run, {
			id: 'commit-rejected',
			title: `the commit of ${name} was rejected: continue its developer with the hook output, then run next`,
			fragments: ['decide-developer'],
			notes: [result.error],
		});
	if (result.sha === null) return;
	registerCrossing(run, point, files);
	if (!run.noPr) run.pushes.push(`git push -u origin ${currentBranchName(run)}`);
}
