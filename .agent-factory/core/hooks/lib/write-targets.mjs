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
const RECURSIVE_LETTERS = new Set(['r', 'R', 'a']);
const VALUE_LETTERS = new Set(['t', 'S']);
const SHARED_LONG_OPTIONS = {
	backup: 'flag',
	context: 'flag',
	debug: 'flag',
	force: 'flag',
	interactive: 'flag',
	'no-clobber': 'flag',
	'no-target-directory': 'no-target-directory',
	'strip-trailing-slashes': 'flag',
	suffix: 'value',
	'target-directory': 'target-directory',
	update: 'flag',
	verbose: 'flag',
	help: 'flag',
	version: 'flag',
};
const TRANSFER_LONG_OPTIONS = {
	cp: {
		...SHARED_LONG_OPTIONS,
		archive: 'recursive',
		recursive: 'recursive',
		'attributes-only': 'flag',
		'copy-contents': 'flag',
		dereference: 'flag',
		link: 'flag',
		'keep-directory-symlink': 'flag',
		'no-dereference': 'flag',
		'no-preserve': 'value',
		'one-file-system': 'flag',
		parents: 'parents',
		preserve: 'flag',
		reflink: 'flag',
		'remove-destination': 'flag',
		sparse: 'value',
		'symbolic-link': 'flag',
	},
	mv: { ...SHARED_LONG_OPTIONS, exchange: 'flag', 'no-copy': 'flag' },
};
const GIT_FILE_RESTORERS = new Set(['checkout', 'restore', 'rm', 'mv']);
const GIT_GLOBAL_VALUE_OPTIONS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--config-env', '--super-prefix']);
const IN_PLACE = /^(-[A-Za-z]*i|--in-place)/;
const SED_SCRIPT_OPTION = /^(?:-[^-]*[ef]|--expression|--file)/;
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

function longOption(table, name) {
	if (Object.hasOwn(table, name)) return [name];
	return Object.keys(table).filter((candidate) => candidate.startsWith(name));
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
function transferOperands(command, args) {
	const table = TRANSFER_LONG_OPTIONS[command];
	const operands = [];
	let valued;
	let noTargetDirectory = false;
	let recursive = false;
	let parents = false;
	for (let index = 0; index < args.length; index++) {
		const word = args[index];
		if (word === '--') {
			operands.push(...args.slice(index + 1));
			break;
		}
		if (word.startsWith('--')) {
			const [name, ...assigned] = word.slice(2).split('=');
			const inline = assigned.length > 0 ? assigned.join('=') : undefined;
			const matches = longOption(table, name);
			if (matches.some((match) => table[match] === 'no-target-directory')) noTargetDirectory = true;
			if (matches.some((match) => table[match] === 'recursive')) recursive = true;
			if (matches.length === 1 && table[matches[0]] === 'parents') parents = true;
			if (matches.length === 1 && table[matches[0]] === 'target-directory') valued = inline ?? args[++index];
			else if (matches.length === 1 && table[matches[0]] === 'value' && inline === undefined) index++;
		} else if (SHORT_CLUSTER.test(word)) {
			for (let position = 1; position < word.length; position++) {
				const letter = word[position];
				if (letter === 'T') noTargetDirectory = true;
				if (RECURSIVE_LETTERS.has(letter)) recursive = true;
				if (!VALUE_LETTERS.has(letter)) continue;
				const value = word.slice(position + 1) || args[++index];
				if (letter === 't') valued = value;
				break;
			}
		} else {
			operands.push(word);
		}
	}
	const targetDirectory = valued !== undefined;
	return {
		sources: targetDirectory ? operands : operands.slice(0, -1),
		destination: targetDirectory ? valued : operands.at(-1),
		targetDirectory,
		noTargetDirectory: noTargetDirectory && !targetDirectory,
		recursive,
		parents,
	};
}

function transferTargets(name, args) {
	const { sources, destination, targetDirectory, noTargetDirectory, recursive: parsedRecursive, parents } = transferOperands(name, args);
	const sourceTargets = name === 'mv' ? sources.map((path) => ({ path, wholeDirectory: true })) : [];
	if (!isNonEmptyString(destination)) return sourceTargets;
	const recursive = name === 'cp' && parsedRecursive;
	return [
		...sourceTargets,
		{
			path: destination,
			sources,
			recursive,
			parents: name === 'cp' && parents,
			directory: targetDirectory || (!noTargetDirectory && destination.endsWith('/')),
			noTargetDirectory,
		},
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
	const subcommand = args.findIndex((word, index) => !word.startsWith('-') && !GIT_GLOBAL_VALUE_OPTIONS.has(args[index - 1]));
	if (subcommand < 0 || !GIT_FILE_RESTORERS.has(args[subcommand])) return [];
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
