import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, posix, resolve } from 'node:path';
import { isNonEmptyString, projectRoot } from './project-root.ts';
import { PROTECTED_LOCK_NAME } from './protected-lock.ts';
import type { WriteTarget } from './transfer-targets.ts';
import { readings, realPath, type ToolInput, UNRESOLVED_TARGET, writeTargets } from './write-targets.ts';

const RUNS_DIRECTORY = '.agent-runs';
const LOCK_FILE_NAME = /^red-lock_.+\.md$/;
const BULLET = /^-\s+/;
const BACKTICKS = /^`+|`+$/g;
const LOCKED_FILE =
	'the file is listed in a red lock file: the red tests of this entry are fixed until the orchestrator engine deletes the lock. Report a wrong red test under Disputed tests instead.';
const PROTECTED_FILE = 'the issue gives this test as the rule, so no launch of this run edits it: put new cases in another test file.';
const LOCK_WRITE = 'a red lock file is written only by orchestrate.mjs; the developer never writes, deletes or moves it.';
const GLOB = /[*?[{]/;
const PATHSPEC_UNSAFE = /[*?[\\]|(?<=^|\/):/;

type Locks = { root: string; locked: Set<string>; guarded: Set<string>; locks: Set<string> };

type Candidate = { candidate: string; whole: boolean | undefined };

function lockFiles(root: string) {
	try {
		return readdirSync(join(root, RUNS_DIRECTORY))
			.filter((name) => LOCK_FILE_NAME.test(name))
			.map((name) => join(root, RUNS_DIRECTORY, name));
	} catch {
		return [];
	}
}

function lockedPaths(root: string, locks: string[]) {
	const paths = new Set<string>();
	for (const lock of locks) {
		for (const line of readFileSync(lock, 'utf8').split('\n')) {
			const trimmed = line.trim();
			if (trimmed === '' || trimmed.startsWith('#')) continue;
			const path = trimmed.replace(BULLET, '').replace(BACKTICKS, '').trim();
			if (path !== '') paths.add(realPath(resolve(root, path)));
		}
	}
	return paths;
}

function ancestors(path: string) {
	const chain: string[] = [];
	let current = dirname(path);
	while (!chain.includes(current)) {
		chain.push(current);
		current = dirname(current);
	}
	return chain;
}

function matches(candidate: string, path: string) {
	if (candidate === path) return true;
	if (!GLOB.test(candidate)) return false;
	try {
		return posix.matchesGlob(path, candidate);
	} catch {
		return true;
	}
}

function reaches({ candidate, whole }: Candidate, paths: Set<string>) {
	return [...paths].some((path) => matches(candidate, path) || (whole && ancestors(path).some((ancestor) => matches(candidate, ancestor))));
}

function isDirectory(path: string) {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
}

function candidatesOf(target: WriteTarget, real: string[], cwd: string): Candidate[] {
	const { wholeDirectory, directory, sources = [], recursive, parents, noTargetDirectory } = target;
	const copied = real
		.filter((reading) => directory || isDirectory(reading))
		.flatMap((reading) => sources.map((source) => ({ candidate: join(reading, parents ? source : basename(source)), whole: recursive })));
	const candidates = [...real.map((candidate) => ({ candidate, whole: wholeDirectory || noTargetDirectory })), ...copied];
	return candidates.map(({ candidate, whole }) => ({ candidate: realPath(resolve(cwd, candidate)), whole }));
}

function rejection(target: WriteTarget, cwd: string, { root, locked, guarded, locks }: Locks) {
	const { path, directories = [], pathspec } = target;
	if (pathspec && PATHSPEC_UNSAFE.test(path)) return LOCKED_FILE;
	const reached = readings(path, directories, cwd);
	if (reached === undefined) return UNRESOLVED_TARGET;
	const real = reached.map(realPath);
	const runs = join(root, RUNS_DIRECTORY);
	const resolved = candidatesOf(target, real, cwd);
	if (real.some((reading) => LOCK_FILE_NAME.test(basename(reading)) && dirname(reading) === runs)) return LOCK_WRITE;
	if (resolved.some((candidate) => reaches(candidate, locks))) return LOCK_WRITE;
	if (resolved.some((candidate) => reaches(candidate, guarded))) return PROTECTED_FILE;
	return resolved.some((candidate) => reaches(candidate, locked)) ? LOCKED_FILE : undefined;
}

export function decideTestWrites(payload: { cwd?: unknown; tool_input?: ToolInput } | null, env: NodeJS.ProcessEnv): string | undefined {
	const root = realpathSync(projectRoot(payload, env));
	const locks = lockFiles(root);
	if (locks.length === 0) return undefined;
	const guarded = lockedPaths(
		root,
		locks.filter((lock) => basename(lock) === PROTECTED_LOCK_NAME),
	);
	const context = { root, locked: lockedPaths(root, locks), guarded, locks: new Set(locks.map(realPath)) };
	const cwd = isNonEmptyString(payload?.cwd) ? payload.cwd : root;
	const rejected = writeTargets(payload?.tool_input ?? {})
		.map((target) => ({ path: target.path, reason: rejection(target, cwd, context) }))
		.find((verdict) => verdict.reason !== undefined);
	return rejected === undefined ? undefined : `Blocked: ${rejected.reason}\nTarget rejected: ${rejected.path}`;
}
