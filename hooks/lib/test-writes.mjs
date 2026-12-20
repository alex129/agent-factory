import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, posix, resolve } from 'node:path';
import { projectRoot } from './project-root.mjs';
import { isNonEmptyString, readings, realPath, UNRESOLVED_TARGET, writeTargets } from './write-targets.mjs';

const RUNS_DIRECTORY = '.agent-runs';
const LOCK_FILE_NAME = /^red-lock_.+\.md$/;
const BULLET = /^-\s+/;
const BACKTICKS = /^`+|`+$/g;
const LOCKED_FILE =
	'the file is listed in a red lock file: the red tests of this entry are fixed until the leader deletes the lock. Report a wrong red test under Disputed tests instead.';
const LOCK_WRITE = 'a red lock file belongs to the leader; the developer never writes, deletes or moves it.';

function lockFiles(root) {
	try {
		return readdirSync(join(root, RUNS_DIRECTORY))
			.filter((name) => LOCK_FILE_NAME.test(name))
			.map((name) => join(root, RUNS_DIRECTORY, name));
	} catch {
		return [];
	}
}

function lockedPaths(root, locks) {
	const paths = new Set();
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

const GLOB = /[*?[{]/;
const PATHSPEC_MAGIC = /(?<=^|\/):/;

function ancestors(path) {
	const chain = [];
	let current = dirname(path);
	while (!chain.includes(current)) {
		chain.push(current);
		current = dirname(current);
	}
	return chain;
}

function matches(candidate, path) {
	if (candidate === path) return true;
	if (!GLOB.test(candidate)) return false;
	try {
		return posix.matchesGlob(path, candidate);
	} catch {
		return true;
	}
}

function reaches(candidate, wholeDirectory, paths) {
	return [...paths].some((path) => matches(candidate, path) || (wholeDirectory && ancestors(path).some((ancestor) => matches(candidate, ancestor))));
}

function isDirectory(path) {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
}

function rejection(target, cwd, { root, locked, locks }) {
	const { path, directories, wholeDirectory, directory, sources = [], recursive, parents, pathspec } = target;
	if (pathspec && PATHSPEC_MAGIC.test(path)) return LOCKED_FILE;
	const reached = readings(path, directories, cwd);
	if (reached === undefined) return UNRESOLVED_TARGET;
	const real = reached.map(realPath);
	const runs = join(root, RUNS_DIRECTORY);
	const copied = real
		.filter((reading) => directory || isDirectory(reading))
		.flatMap((reading) => sources.map((source) => ({ candidate: join(reading, parents ? source : basename(source)), whole: recursive })));
	const overwritten = recursive ? real.filter(isDirectory).map((candidate) => ({ candidate, whole: true })) : [];
	const candidates = [...real.map((candidate) => ({ candidate, whole: wholeDirectory })), ...overwritten, ...copied];
	const resolved = candidates.map(({ candidate, whole }) => ({ candidate: realPath(resolve(cwd, candidate)), whole }));
	if (real.some((reading) => LOCK_FILE_NAME.test(basename(reading)) && dirname(reading) === runs)) return LOCK_WRITE;
	if (resolved.some(({ candidate, whole }) => reaches(candidate, whole, locks))) return LOCK_WRITE;
	return resolved.some(({ candidate, whole }) => reaches(candidate, whole, locked)) ? LOCKED_FILE : undefined;
}

function run() {
	const payload = JSON.parse(readFileSync(0, 'utf8'));
	const root = realpathSync(projectRoot(payload, process.env));
	const locks = lockFiles(root);
	if (locks.length === 0) return;
	const context = { root, locked: lockedPaths(root, locks), locks: new Set(locks.map(realPath)) };
	const cwd = isNonEmptyString(payload?.cwd) ? payload.cwd : root;
	const rejected = writeTargets(payload?.tool_input ?? {})
		.map((target) => ({ path: target.path, reason: rejection(target, cwd, context) }))
		.find((verdict) => verdict.reason !== undefined);
	if (rejected === undefined) return;
	process.stderr.write(`Blocked: ${rejected.reason}\nTarget rejected: ${rejected.path}\n`);
	process.exitCode = 2;
}

run();
