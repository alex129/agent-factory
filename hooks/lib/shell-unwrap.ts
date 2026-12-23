import { PNPM_BUILTIN_COMMANDS, PNPM_OPTIONS_WITH_VALUE, PREFIXES, SHELL_HEADER_WORDS, SHELL_RESERVED_PREFIXES } from './shell-tables.ts';
import { baseName, isOption, segments, skipOptions, withoutHeredocs, words } from './shell-words.ts';

const FUNCTION_KEYWORD = 'function';
const COPROC_KEYWORD = 'coproc';
const TIMEOUT_OPTIONS_WITH_VALUE = new Set(['-s', '--signal', '-k', '--kill-after']);
const XARGS_REPLACE_OPTIONS = new Set(['-I', '-i', '--replace']);
export const RUNTIME_OPERAND = '$XARGS_INPUT';
const ASSIGNMENT = /^[A-Za-z_]\w*=/;
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh']);
const SHELL_COMMAND_FLAG = /^-[A-Za-z]*c[A-Za-z]*$/;
const LOOKUP_FLAG = /^-[vV]$/;
const MAX_DEPTH = 8;
const NPX_OPTIONS_WITH_VALUE = new Set(['-p', '--package', '--cache', '--userconfig']);
const NPX_SHELL_FLAGS = new Set(['-c', '--call']);
const PNPM_RUNNER_SUBCOMMANDS = new Set(['exec', 'dlx']);
const PNPM_SHELL_FLAGS = new Set(['-c', '--shell-mode']);
const FIND_ACTIONS = new Set(['-exec', '-execdir', '-ok', '-okdir']);
const FIND_ACTION_TERMINATORS = new Set([';', '+']);
const FIND_SYMLINK_OPTIONS = new Set(['-H', '-L', '-P']);
const FIND_PLACEHOLDER = '{}';
const FIND_DEFAULT_START = '.';

type Peeled = { argv: string[]; inner?: undefined } | { inner: string; argv?: undefined };

type Step = { next: number; fedByXargs?: boolean } | { done: Peeled } | { stop: true };

const hasAny = (seen: Set<string>, flags: Set<string>) => [...flags].some((flag) => seen.has(flag));

const shellString = (argv: string[], start: number): Peeled => ({ inner: argv.slice(start).join(' ') });

function shellInvocation(argv: string[], start: number): Peeled {
	for (let j = start + 1; j < argv.length; j++) {
		const option = argv[j];
		if (!option.startsWith('-') && !option.startsWith('+')) break;
		if (option === '-o' || option === '+o') {
			j++;
			continue;
		}
		if (SHELL_COMMAND_FLAG.test(option)) return { inner: argv[j + 1] ?? '' };
	}
	return { argv: argv.slice(start) };
}

const hasLiteralOperand = (argv: string[]) => argv.slice(1).some((word) => !isOption(word));

function withXargsInput(argv: string[], fedByXargs: boolean) {
	if (!fedByXargs || argv.length === 0 || hasLiteralOperand(argv)) return argv;
	return [...argv, RUNTIME_OPERAND];
}

const opensCompoundAt = (argv: string[], index: number) => SHELL_RESERVED_PREFIXES.has(argv[index] ?? '');

const coprocBodyStart = (argv: string[], index: number) => (opensCompoundAt(argv, index + 2) ? index + 2 : index + 1);

function keywordStep(argv: string[], i: number): Step | undefined {
	const word = argv[i];
	if (SHELL_RESERVED_PREFIXES.has(word)) return { next: i + 1 };
	if (SHELL_HEADER_WORDS.has(word)) return { done: { argv: [] } };
	if (word === FUNCTION_KEYWORD) return { next: i + 2 };
	if (word === COPROC_KEYWORD) return { next: coprocBodyStart(argv, i) };
	return ASSIGNMENT.test(word) ? { next: i + 1 } : undefined;
}

function prefixStep(argv: string[], i: number): Step | undefined {
	const name = baseName(argv[i]);
	if (name === 'command' && LOOKUP_FLAG.test(argv[i + 1] ?? '')) return { stop: true };
	if (name === 'timeout') return { next: skipOptions(argv, i + 1, TIMEOUT_OPTIONS_WITH_VALUE).next + 1 };
	if (!Object.hasOwn(PREFIXES, name)) return undefined;
	const options = skipOptions(argv, i + 1, PREFIXES[name]);
	return { next: options.next, ...(name === 'xargs' ? { fedByXargs: !hasAny(options.seen, XARGS_REPLACE_OPTIONS) } : {}) };
}

function npxStep(argv: string[], i: number): Step {
	const { next, seen } = skipOptions(argv, i + 1, NPX_OPTIONS_WITH_VALUE);
	return hasAny(seen, NPX_SHELL_FLAGS) ? { done: shellString(argv, next) } : { next };
}

function pnpmStep(argv: string[], i: number): Step {
	const global = skipOptions(argv, i + 1, PNPM_OPTIONS_WITH_VALUE);
	const subcommand = argv[global.next];
	if (subcommand !== undefined && !PNPM_BUILTIN_COMMANDS.has(subcommand)) return { next: global.next };
	if (!PNPM_RUNNER_SUBCOMMANDS.has(subcommand ?? '')) return { stop: true };
	const runner = skipOptions(argv, global.next + 1, PNPM_OPTIONS_WITH_VALUE);
	return hasAny(runner.seen, PNPM_SHELL_FLAGS) ? { done: shellString(argv, runner.next) } : { next: runner.next };
}

function runnerStep(argv: string[], i: number): Step {
	const name = baseName(argv[i]);
	if (name === 'eval') return { done: shellString(argv, i + 1) };
	if (SHELLS.has(name)) return { done: shellInvocation(argv, i) };
	if (name === 'npx') return npxStep(argv, i);
	return name === 'pnpm' ? pnpmStep(argv, i) : { stop: true };
}

function peel(argv: string[]): Peeled {
	let i = 0;
	let fedByXargs = false;
	while (i < argv.length) {
		const step: Step = keywordStep(argv, i) ?? prefixStep(argv, i) ?? runnerStep(argv, i);
		if ('done' in step) return step.done;
		if ('stop' in step) break;
		fedByXargs = step.fedByXargs ?? fedByXargs;
		i = step.next;
	}
	return { argv: withXargsInput(argv.slice(i), fedByXargs) };
}

export function findStartPaths(argv: string[]): string[] {
	let i = 1;
	while (i < argv.length) {
		const word = argv[i];
		if (FIND_SYMLINK_OPTIONS.has(word) || /^-O\d*$/.test(word)) i++;
		else if (word === '-D') i += 2;
		else break;
	}
	const starts: string[] = [];
	while (i < argv.length && !/^[-(!]/.test(argv[i])) starts.push(argv[i++]);
	return starts;
}

const actionEnd = (argv: string[], start: number) => {
	let end = start;
	while (end < argv.length && !FIND_ACTION_TERMINATORS.has(argv[end])) end++;
	return end;
};

function findActionSegments(argv: string[], depth: number): string[][] {
	const starts = findStartPaths(argv);
	const placeholderTargets = starts.length > 0 ? starts : [FIND_DEFAULT_START];
	const out: string[][] = [];
	for (let i = 1; i < argv.length; i++) {
		if (!FIND_ACTIONS.has(argv[i])) continue;
		const end = actionEnd(argv, i + 1);
		for (const segment of expandWords(argv.slice(i + 1, end), depth + 1)) {
			out.push(segment.flatMap((word) => (word === FIND_PLACEHOLDER ? placeholderTargets : [word])));
		}
		i = end;
	}
	return out;
}

function expandWords(argvWords: string[], depth: number): string[][] {
	if (depth > MAX_DEPTH) return argvWords.length > 0 ? [argvWords] : [];
	const peeled = peel(argvWords);
	if (peeled.inner !== undefined) return expandAt(peeled.inner, depth + 1);
	const argv = peeled.argv;
	if (argv.length === 0) return [];
	if (baseName(argv[0]) === 'find') return [argv, ...findActionSegments(argv, depth)];
	return [argv];
}

function expandAt(command: string, depth: number): string[][] {
	return segments(withoutHeredocs(String(command ?? ''))).flatMap((segment) => expandWords(words(segment), depth));
}

export const expand = (command: string) => expandAt(command, 0);
