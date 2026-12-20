import { readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, isAbsolute, posix, relative, sep } from 'node:path';
import { projectRoot } from './project-root.mjs';
import { bindingUnavailableMessage, loadAgentFactoryBinding } from './scoped-runs.mjs';
import { isNonEmptyString, readings, realPath, UNRESOLVED_TARGET, writeTargets } from './write-targets.mjs';

const TEST_FILE_NAME = /\.(test|spec)\./;
const GLOB_CHARACTER = /[*?[{]/;
const PATHSPEC_PATTERN = /[*?[]|(?:^|\/):/;
const TEST_WRITE = 'the implementer never writes tests or test support; the test-writer does. Report it under Issues instead.';

function protectedPathMatcher(binding) {
	const globs = [...binding.tests.support, ...binding.tests.kinds.flatMap((kind) => kind.files), binding.tests.ui_evidence_dir];
	const prefixes = [];
	const patterns = [];
	for (const glob of globs) {
		const literal = glob.replace(/\*\*$/, '');
		(GLOB_CHARACTER.test(literal) ? patterns : prefixes).push(literal);
	}
	return (path) => {
		const parts = path.split('/');
		const ancestors = parts.map((_, index) => parts.slice(0, index + 1).join('/'));
		return (
			prefixes.some((prefix) => `${path}/`.startsWith(prefix)) ||
			ancestors.some((ancestor) => patterns.some((pattern) => posix.matchesGlob(ancestor, pattern)))
		);
	};
}

function isTestSupport(reading, { root, isProtected }) {
	const fromRoot = relative(root, realPath(reading));
	if (fromRoot.startsWith('..') || isAbsolute(fromRoot)) return false;
	return isProtected(fromRoot.split(sep).join('/'));
}

function fileKind(path) {
	try {
		const stats = statSync(path);
		return stats.isFile() ? 'file' : stats.isDirectory() ? 'directory' : 'other';
	} catch {
		return 'missing';
	}
}

function mayRestoreTests(reading, pathspec) {
	const kind = fileKind(reading);
	return kind !== 'file' && (kind === 'directory' || PATHSPEC_PATTERN.test(pathspec));
}

function rejection({ path, directories, pathspec }, cwd, context) {
	if (TEST_FILE_NAME.test(basename(path))) return TEST_WRITE;
	const reached = readings(path, directories, cwd);
	if (reached === undefined) return UNRESOLVED_TARGET;
	const touchesTests = (reading) => isTestSupport(reading, context) || (pathspec === true && mayRestoreTests(reading, path));
	return reached.some(touchesTests) ? TEST_WRITE : undefined;
}

function run() {
	const payload = JSON.parse(readFileSync(0, 'utf8'));
	const root = realpathSync(projectRoot(payload, process.env));
	let binding;
	try {
		binding = loadAgentFactoryBinding(root);
	} catch {
		process.stderr.write(`Blocked: ${bindingUnavailableMessage}\n`);
		process.exitCode = 2;
		return;
	}
	const context = { root, isProtected: protectedPathMatcher(binding) };
	const cwd = isNonEmptyString(payload?.cwd) ? payload.cwd : root;
	const rejected = writeTargets(payload?.tool_input ?? {})
		.map((target) => ({ path: target.path, reason: rejection(target, cwd, context) }))
		.find((verdict) => verdict.reason !== undefined);
	if (rejected === undefined) return;
	process.stderr.write(`Blocked: ${rejected.reason}\nTarget rejected: ${rejected.path}\n`);
	process.exitCode = 2;
}

run();
