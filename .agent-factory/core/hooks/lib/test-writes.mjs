import { readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path';
import { projectRoot } from './project-root.mjs';
import { bindingUnavailableMessage, loadAgentFactoryBinding } from './scoped-runs.mjs';
import { baseName, expand, positionals } from './shell-unwrap.mjs';

const TEST_FILE_NAME = /\.(test|spec)\./;
const GLOB_CHARACTER = /[*?[{]/;
const PATCH_TARGET = /^\*\*\*[ \t]+(?:Add File:|Update File:|Delete File:|Move to:)[ \t]*(.*?)\s*$/;
const REDIRECT_OPERATOR = />>?\|?/g;
const NO_OPTIONS_WITH_VALUE = new Set();
const IN_PLACE_EDITORS = {
	sed: new Set(['-e', '--expression', '-f', '--file', '-l', '--line-length']),
	perl: new Set(['-e', '-E']),
};
const EVERY_OPERAND_WRITERS = new Set(['tee', 'rm', 'unlink', 'mv']);
const GIT_FILE_RESTORERS = new Set(['checkout', 'restore']);
const IN_PLACE = /^(-[A-Za-z]*i|--in-place)/;
const SED_SCRIPT_OPTION = /^(?:-[^-]*[ef]|--expression|--file)/;
const TARGET_DIRECTORY = /^(?:-t|--target-directory=?)(.*)$/;
const PATHSPEC_PATTERN = /[*?[]|(?:^|\/):/;
const DIRECTORY_CHANGERS = new Set(['cd', 'pushd']);
const STACK_OPERAND = /^[+-]\d*$/;
const MAX_READINGS = 64;
const TEST_WRITE = 'the implementer never writes tests or test support; the test-writer does. Report it under Issues instead.';
const UNRESOLVED_TARGET = `the command changes directory in more ways than the hook follows (over ${MAX_READINGS} readings of a relative write target); write to an absolute path or drop the directory changes.`;

const isNonEmptyString = (value) => typeof value === 'string' && value !== '';

function realPath(path) {
	try {
		return realpathSync(path);
	} catch {
		const parent = dirname(path);
		return parent === path ? path : join(realPath(parent), basename(path));
	}
}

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

function readings(path, directories, cwd) {
	let suffixes = new Set([join(path)]);
	for (const directory of [...directories].reverse()) {
		const prefixed = [...suffixes].map((suffix) => (isAbsolute(suffix) ? suffix : join(directory, suffix)));
		suffixes = new Set([...suffixes, ...prefixed]);
		if (suffixes.size > MAX_READINGS) return undefined;
	}
	return [...suffixes].map((suffix) => resolve(cwd, suffix));
}

function rejection({ path, directories, pathspec }, cwd, context) {
	if (TEST_FILE_NAME.test(basename(path))) return TEST_WRITE;
	const reached = readings(path, directories, cwd);
	if (reached === undefined) return UNRESOLVED_TARGET;
	const touchesTests = (reading) => isTestSupport(reading, context) || (pathspec === true && mayRestoreTests(reading, path));
	return reached.some(touchesTests) ? TEST_WRITE : undefined;
}

const within = (directory, path) => (isAbsolute(path) ? path : join(directory, path));

function patchTargets(text) {
	return text.split('\n').flatMap((line) => {
		const match = PATCH_TARGET.exec(line);
		return match ? [match[1]] : [];
	});
}

function redirectTargets(argv, clobberTarget) {
	return argv.flatMap((word, index) => {
		const [, ...afterOperators] = word.split(REDIRECT_OPERATOR);
		return afterOperators.flatMap((target, position) => {
			if (target !== '') return [target];
			const isLast = position === afterOperators.length - 1;
			const next = argv[index + 1] ?? clobberTarget;
			return isLast && next !== undefined ? [next] : [];
		});
	});
}

function cpTargets(args) {
	const index = args.findIndex((word) => TARGET_DIRECTORY.test(word));
	if (index < 0) return positionals(args, NO_OPTIONS_WITH_VALUE).slice(-1);
	const glued = TARGET_DIRECTORY.exec(args[index])[1];
	return [glued !== '' ? glued : args[index + 1]].filter(isNonEmptyString);
}

function writerOperandTargets(argv) {
	const name = baseName(argv[0] ?? '');
	const args = argv.slice(1);
	if (EVERY_OPERAND_WRITERS.has(name)) return positionals(args, NO_OPTIONS_WITH_VALUE);
	if (name === 'cp') return cpTargets(args);
	if (!Object.hasOwn(IN_PLACE_EDITORS, name) || !args.some((word) => IN_PLACE.test(word))) return [];
	const operands = positionals(args, IN_PLACE_EDITORS[name]);
	return name === 'sed' && !args.some((word) => SED_SCRIPT_OPTION.test(word)) ? operands.slice(1) : operands;
}

function gitPathspecs(argv) {
	if (baseName(argv[0] ?? '') !== 'git') return [];
	const args = argv.slice(1);
	const subcommand = args.findIndex((word) => GIT_FILE_RESTORERS.has(word));
	if (subcommand < 0) return [];
	const directory = args
		.slice(0, subcommand)
		.reduce((current, word, index, globals) => (globals[index - 1] === '-C' ? within(current, word) : current), '');
	return positionals(args.slice(subcommand + 1), NO_OPTIONS_WITH_VALUE).map((pathspec) => within(directory, pathspec));
}

function changedDirectory(argv) {
	if (!DIRECTORY_CHANGERS.has(baseName(argv[0] ?? ''))) return undefined;
	const [target] = positionals(argv.slice(1), NO_OPTIONS_WITH_VALUE);
	return target === undefined || STACK_OPERAND.test(target) ? undefined : target;
}

function commandTargets(command) {
	const commands = expand(command);
	const directories = commands.map(changedDirectory).filter(isNonEmptyString);
	const targets = commands.flatMap((argv, index) => [
		...[...redirectTargets(argv, commands[index + 1]?.[0]), ...writerOperandTargets(argv)].map((path) => ({ path, directories })),
		...gitPathspecs(argv).map((path) => ({ path, directories, pathspec: true })),
	]);
	return command.includes('apply_patch') ? [...targets, ...patchTargets(command).map((path) => ({ path, directories }))] : targets;
}

function writeTargets(toolInput) {
	const paths = [toolInput.file_path, toolInput.notebook_path].filter(isNonEmptyString);
	if (isNonEmptyString(toolInput.patch)) paths.push(...patchTargets(toolInput.patch));
	const targets = paths.map((path) => ({ path, directories: [] }));
	if (isNonEmptyString(toolInput.command)) targets.push(...commandTargets(toolInput.command));
	return targets;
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
