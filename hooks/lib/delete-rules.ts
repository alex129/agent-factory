import { basename, resolve, sep } from 'node:path';
import { type Context, canonical } from './danger-context.ts';
import { hasShortFlag } from './git-rules.ts';
import { findStartPaths } from './shell-unwrap.ts';
import { baseName, isOption } from './shell-words.ts';

const HOME_PREFIX = /^(~|\$HOME|\$\{HOME\})(?=\/|$)/;
const UNPROVABLE = /[$`]|^~/;
const GLOB = /[*?[]/;
const LITERAL_DANGEROUS = new Set(['/', '.', '..', '*']);

export const TARGET_DANGEROUS = 'dangerous';
export const TARGET_UNPROVABLE = 'unprovable';
const TARGET_SAFE = 'safe';

function rmTargets(argv: string[]): string[] {
	if (baseName(argv[0]) !== 'rm') return [];
	const args = argv.slice(1);
	const options: string[] = [];
	const operands: string[] = [];
	for (let i = 0; i < args.length; i++) {
		if (args[i] === '--') {
			operands.push(...args.slice(i + 1));
			break;
		}
		(isOption(args[i]) ? options : operands).push(args[i]);
	}
	const recursive = options.includes('--recursive') || hasShortFlag(options, 'r') || hasShortFlag(options, 'R');
	return recursive ? operands : [];
}

function findDeleteTargets(argv: string[]): string[] {
	if (baseName(argv[0]) !== 'find' || !argv.includes('-delete')) return [];
	const starts = findStartPaths(argv);
	return starts.length > 0 ? starts : ['.'];
}

const withoutTrailingSlashes = (word: string) => (word.length > 1 ? word.replace(/\/+$/, '') || '/' : word);

const isAncestorOrSelf = (candidate: string, path: string) => candidate === path || candidate === sep || path.startsWith(`${candidate}${sep}`);

const isStrictlyInside = (path: string, container: string) => path.startsWith(`${container}${sep}`);

function isDangerousPath(resolved: string, context: Context) {
	return canonical(resolved).some(
		(path) =>
			basename(path) === '.git' ||
			context.homes.includes(path) ||
			context.cwds.includes(path) ||
			context.roots().some((root) => isAncestorOrSelf(path, root)),
	);
}

function isDangerousGlob(pattern: string, context: Context) {
	const components = pattern.split('/');
	const firstGlob = components.findIndex((component) => GLOB.test(component));
	if (components.slice(firstGlob).includes('..')) return true;
	const prefix = components.slice(0, firstGlob).join('/');
	const directory = resolve(context.cwd, prefix || '.');
	if (isDangerousPath(directory, context)) return true;
	return !canonical(directory).some((path) => context.roots().some((root) => isStrictlyInside(path, root)));
}

function targetVerdict(operand: string, context: Context) {
	const word = withoutTrailingSlashes(operand);
	if (LITERAL_DANGEROUS.has(word)) return TARGET_DANGEROUS;
	const expanded = word.replace(HOME_PREFIX, context.home);
	if (UNPROVABLE.test(expanded)) return TARGET_UNPROVABLE;
	const dangerous = GLOB.test(expanded) ? isDangerousGlob(expanded, context) : isDangerousPath(resolve(context.cwd, expanded), context);
	return dangerous ? TARGET_DANGEROUS : TARGET_SAFE;
}

export const recursiveDeleteRule = (verdict: string) => (context: Context) => (argv: string[]) =>
	[...rmTargets(argv), ...findDeleteTargets(argv)].some((target) => targetVerdict(target, context) === verdict);
