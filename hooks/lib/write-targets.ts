import { realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { isNonEmptyString } from './project-root.ts';
import { expand } from './shell-unwrap.ts';
import { baseName, positionals } from './shell-words.ts';
import { transferTargets, type WriteTarget } from './transfer-targets.ts';

export type ToolInput = { command?: unknown; file_path?: unknown; notebook_path?: unknown; patch?: unknown };

const PATCH_TARGET = /^\*\*\*[ \t]+(?:Add File:|Update File:|Delete File:|Move to:)[ \t]*(.*?)\s*$/;
const REDIRECT_OPERATOR = />>?\|?/g;
const NO_OPTIONS_WITH_VALUE = new Set<string>();
const IN_PLACE_EDITORS: Record<string, Set<string>> = {
	sed: new Set(['-e', '--expression', '-f', '--file', '-l', '--line-length']),
	perl: new Set(['-e', '-E']),
};
const EVERY_OPERAND_WRITERS = new Set(['tee', 'rm', 'unlink']);
const DIRECTORY_REMOVERS = new Set(['rm', 'unlink']);
const TRANSFERRERS = new Set(['cp', 'mv']);
const GIT_FILE_RESTORERS = new Set(['checkout', 'restore', 'rm', 'mv']);
const GIT_GLOBAL_VALUE_OPTIONS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--config-env', '--super-prefix']);
const IN_PLACE = /^(-[A-Za-z]*i|--in-place)/;
const SED_SCRIPT_OPTION = /^(?:-[^-]*[ef]|--expression|--file)/;
const DIRECTORY_CHANGERS = new Set(['cd', 'pushd']);
const STACK_OPERAND = /^[+-]\d*$/;
const MAX_READINGS = 64;

export const UNRESOLVED_TARGET = `the command changes directory in more ways than the hook follows (over ${MAX_READINGS} readings of a relative write target); write to an absolute path or drop the directory changes.`;

export function realPath(path: string): string {
	try {
		return realpathSync(path);
	} catch {
		const parent = dirname(path);
		return parent === path ? path : join(realPath(parent), basename(path));
	}
}

export function readings(path: string, directories: string[], cwd: string): string[] | undefined {
	let suffixes = new Set([join(path)]);
	for (const directory of [...directories].reverse()) {
		const prefixed = [...suffixes].map((suffix) => (isAbsolute(suffix) ? suffix : join(directory, suffix)));
		suffixes = new Set([...suffixes, ...prefixed]);
		if (suffixes.size > MAX_READINGS) return undefined;
	}
	return [...suffixes].map((suffix) => resolve(cwd, suffix));
}

const within = (directory: string, path: string) => (isAbsolute(path) ? path : join(directory, path));

function patchTargets(text: string): string[] {
	return text.split('\n').flatMap((line) => {
		const match = PATCH_TARGET.exec(line);
		return match ? [match[1]] : [];
	});
}

function redirectTargets(argv: string[], clobberTarget: string | undefined): string[] {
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

function writerOperandTargets(argv: string[]): WriteTarget[] {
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

function gitPathspecs(argv: string[]): string[] {
	if (baseName(argv[0] ?? '') !== 'git') return [];
	const args = argv.slice(1);
	const subcommand = args.findIndex((word, index) => !word.startsWith('-') && !GIT_GLOBAL_VALUE_OPTIONS.has(args[index - 1]));
	if (subcommand < 0 || !GIT_FILE_RESTORERS.has(args[subcommand])) return [];
	const directory = args
		.slice(0, subcommand)
		.reduce((current, word, index, globals) => (globals[index - 1] === '-C' ? within(current, word) : current), '');
	return positionals(args.slice(subcommand + 1), NO_OPTIONS_WITH_VALUE).map((pathspec) => within(directory, pathspec));
}

function changedDirectory(argv: string[]): string | undefined {
	if (!DIRECTORY_CHANGERS.has(baseName(argv[0] ?? ''))) return undefined;
	const [target] = positionals(argv.slice(1), NO_OPTIONS_WITH_VALUE);
	return target === undefined || STACK_OPERAND.test(target) ? undefined : target;
}

function commandTargets(command: string): WriteTarget[] {
	const commands = expand(command);
	const directories = commands.map(changedDirectory).filter(isNonEmptyString);
	const targets: WriteTarget[] = commands.flatMap((argv, index) => [
		...redirectTargets(argv, commands[index + 1]?.[0]).map((path) => ({ path, directories })),
		...writerOperandTargets(argv).map((target) => ({ directories, ...target })),
		...gitPathspecs(argv).map((path) => ({ path, directories, pathspec: true, wholeDirectory: true })),
	]);
	return command.includes('apply_patch') ? [...targets, ...patchTargets(command).map((path) => ({ path, directories }))] : targets;
}

export function writeTargets(toolInput: ToolInput): WriteTarget[] {
	const paths = [toolInput.file_path, toolInput.notebook_path].filter(isNonEmptyString);
	if (isNonEmptyString(toolInput.patch)) paths.push(...patchTargets(toolInput.patch));
	const targets: WriteTarget[] = paths.map((path) => ({ path, directories: [] }));
	if (isNonEmptyString(toolInput.command)) targets.push(...commandTargets(toolInput.command));
	return targets;
}
