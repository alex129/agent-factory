import { realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { baseName, expand, positionals } from './shell-unwrap.mjs';

const PATCH_TARGET = /^\*\*\*[ \t]+(?:Add File:|Update File:|Delete File:|Move to:)[ \t]*(.*?)\s*$/;
const REDIRECT_OPERATOR = />>?\|?/g;
const NO_OPTIONS_WITH_VALUE = new Set();
const IN_PLACE_EDITORS = {
	sed: new Set(['-e', '--expression', '-f', '--file', '-l', '--line-length']),
	perl: new Set(['-e', '-E']),
};
const EVERY_OPERAND_WRITERS = new Set(['tee', 'rm', 'unlink']);
const DIRECTORY_REMOVERS = new Set(['rm', 'unlink']);
const TRANSFERRERS = new Set(['cp', 'mv']);
const RECURSIVE_COPY = /^(-[A-Za-z]*[rRa][A-Za-z]*|--recursive|--archive)$/;
const GIT_FILE_RESTORERS = new Set(['checkout', 'restore']);
const IN_PLACE = /^(-[A-Za-z]*i|--in-place)/;
const SED_SCRIPT_OPTION = /^(?:-[^-]*[ef]|--expression|--file)/;
const TARGET_DIRECTORY = /^--target-directory=?(.*)$/;
const SHORT_CLUSTER = /^-[^-]/;
const DIRECTORY_CHANGERS = new Set(['cd', 'pushd']);
const STACK_OPERAND = /^[+-]\d*$/;
const MAX_READINGS = 64;

export const UNRESOLVED_TARGET = `the command changes directory in more ways than the hook follows (over ${MAX_READINGS} readings of a relative write target); write to an absolute path or drop the directory changes.`;

export const isNonEmptyString = (value) => typeof value === 'string' && value !== '';

export function realPath(path) {
	try {
		return realpathSync(path);
	} catch {
		const parent = dirname(path);
		return parent === path ? path : join(realPath(parent), basename(path));
	}
}

export function readings(path, directories, cwd) {
	let suffixes = new Set([join(path)]);
	for (const directory of [...directories].reverse()) {
		const prefixed = [...suffixes].map((suffix) => (isAbsolute(suffix) ? suffix : join(directory, suffix)));
		suffixes = new Set([...suffixes, ...prefixed]);
		if (suffixes.size > MAX_READINGS) return undefined;
	}
	return [...suffixes].map((suffix) => resolve(cwd, suffix));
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

function transferOperands(args) {
	const rest = [];
	let valued;
	let noTargetDirectory = false;
	for (let index = 0; index < args.length; index++) {
		const word = args[index];
		if (word === '--') {
			rest.push(...args.slice(index));
			break;
		}
		if (word === '--no-target-directory') {
			noTargetDirectory = true;
		} else if (TARGET_DIRECTORY.test(word)) {
			valued = TARGET_DIRECTORY.exec(word)[1] || args[++index];
		} else if (SHORT_CLUSTER.test(word)) {
			const position = word.indexOf('t');
			const cluster = position < 0 ? word : word.slice(0, position);
			if (cluster.includes('T')) noTargetDirectory = true;
			if (position >= 0) valued = word.slice(position + 1) || args[++index];
			rest.push(cluster);
		} else {
			rest.push(word);
		}
	}
	const targetDirectory = valued !== undefined;
	const operands = positionals(rest, NO_OPTIONS_WITH_VALUE);
	return {
		sources: targetDirectory ? operands : operands.slice(0, -1),
		destination: targetDirectory ? valued : operands.at(-1),
		targetDirectory,
		noTargetDirectory: noTargetDirectory && !targetDirectory,
		flags: rest,
	};
}

function transferTargets(name, args) {
	const { sources, destination, targetDirectory, noTargetDirectory, flags } = transferOperands(args);
	const sourceTargets = name === 'mv' ? sources.map((path) => ({ path, wholeDirectory: true })) : [];
	if (!isNonEmptyString(destination)) return sourceTargets;
	const recursive = name === 'cp' && flags.some((word) => RECURSIVE_COPY.test(word));
	return [
		...sourceTargets,
		{ path: destination, sources, recursive, directory: targetDirectory || (!noTargetDirectory && destination.endsWith('/')), noTargetDirectory },
	];
}

function writerOperandTargets(argv) {
	const name = baseName(argv[0] ?? '');
	const args = argv.slice(1);
	if (EVERY_OPERAND_WRITERS.has(name)) {
		return positionals(args, NO_OPTIONS_WITH_VALUE).map((path) => ({ path, wholeDirectory: DIRECTORY_REMOVERS.has(name) }));
	}
	if (TRANSFERRERS.has(name)) return transferTargets(name, args);
	if (!Object.hasOwn(IN_PLACE_EDITORS, name) || !args.some((word) => IN_PLACE.test(word))) return [];
	const operands = positionals(args, IN_PLACE_EDITORS[name]);
	return (name === 'sed' && !args.some((word) => SED_SCRIPT_OPTION.test(word)) ? operands.slice(1) : operands).map((path) => ({ path }));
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
		...redirectTargets(argv, commands[index + 1]?.[0]).map((path) => ({ path, directories })),
		...writerOperandTargets(argv).map((target) => ({ directories, ...target })),
		...gitPathspecs(argv).map((path) => ({ path, directories, pathspec: true, wholeDirectory: true })),
	]);
	return command.includes('apply_patch') ? [...targets, ...patchTargets(command).map((path) => ({ path, directories }))] : targets;
}

export function writeTargets(toolInput) {
	const paths = [toolInput.file_path, toolInput.notebook_path].filter(isNonEmptyString);
	if (isNonEmptyString(toolInput.patch)) paths.push(...patchTargets(toolInput.patch));
	const targets = paths.map((path) => ({ path, directories: [] }));
	if (isNonEmptyString(toolInput.command)) targets.push(...commandTargets(toolInput.command));
	return targets;
}
