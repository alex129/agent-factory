// biome-ignore lint/style/noExcessiveLinesPerFile: pre-existing: removed by the refactor issue
const HEREDOC = /<<-?[ \t]*(['"]?)([A-Za-z_]\w*)\1([^\n]*)\n(?:[\s\S]*?\n)?[ \t]*\2[ \t]*(?=\n|$)/g;
const SEPARATORS = new Set([';', '\n', '|', '&']);
const SUBSHELL_PARENS = new Set(['(', ')']);
const SUBSTITUTION_OPENERS = new Set(['$', '<', '>']);
const SHELL_RESERVED_PREFIXES = new Set(['{', '}', '!', 'if', 'then', 'elif', 'else', 'fi', 'do', 'done', 'while', 'until', 'esac']);
const SHELL_HEADER_WORDS = new Set(['for', 'select', 'case']);
const FUNCTION_KEYWORD = 'function';
const COPROC_KEYWORD = 'coproc';
const TIMEOUT_OPTIONS_WITH_VALUE = new Set(['-s', '--signal', '-k', '--kill-after']);
const XARGS_REPLACE_OPTIONS = new Set(['-I', '-i', '--replace']);
export const RUNTIME_OPERAND = '$XARGS_INPUT';
const PNPM_BUILTIN_COMMANDS = new Set([
	'add',
	'audit',
	'bin',
	'c',
	'cache',
	'cat-file',
	'cat-index',
	'catalog',
	'completion',
	'config',
	'create',
	'dedupe',
	'deploy',
	'doctor',
	'dlx',
	'env',
	'exec',
	'fetch',
	'find-hash',
	'i',
	'ignored-builds',
	'import',
	'init',
	'install',
	'install-test',
	'it',
	'licenses',
	'link',
	'list',
	'ln',
	'ls',
	'outdated',
	'pack',
	'patch',
	'patch-commit',
	'patch-remove',
	'prune',
	'publish',
	'rb',
	'rebuild',
	'recursive',
	'remove',
	'rm',
	'root',
	'run',
	'self-update',
	'server',
	'setup',
	'start',
	'store',
	't',
	'test',
	'tst',
	'un',
	'uninstall',
	'unlink',
	'up',
	'update',
	'upgrade',
	'why',
	'help',
	'approve-builds',
	'stage',
	'sbom',
	'version',
]);
const ASSIGNMENT = /^[A-Za-z_]\w*=/;
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh']);
const SHELL_COMMAND_FLAG = /^-[A-Za-z]*c[A-Za-z]*$/;
const LOOKUP_FLAG = /^-[vV]$/;
const MAX_DEPTH = 8;
const PREFIXES = {
	env: new Set(['-u', '--unset', '-C', '--chdir', '-S', '--split-string']),
	command: new Set(),
	exec: new Set(['-a']),
	sudo: new Set(['-u', '-g', '-C', '-h', '-p', '-U', '-r', '-t', '-D']),
	doas: new Set(['-u', '-C']),
	nohup: new Set(),
	nice: new Set(['-n']),
	time: new Set(['-f', '-o']),
	xargs: new Set(['-I', '-n', '-L', '-P', '-d', '-E', '-s', '-a']),
};
const NPX_OPTIONS_WITH_VALUE = new Set(['-p', '--package', '--cache', '--userconfig']);
const NPX_SHELL_FLAGS = new Set(['-c', '--call']);
const PNPM_OPTIONS_WITH_VALUE = new Set([
	'--filter',
	'-F',
	'--filter-prod',
	'-C',
	'--dir',
	'--reporter',
	'--loglevel',
	'--package',
	'--workspace-concurrency',
	'--resume-from',
	'--test-pattern',
	'--changed-files-ignore-pattern',
]);
const PNPM_RUNNER_SUBCOMMANDS = new Set(['exec', 'dlx']);
const PNPM_SHELL_FLAGS = new Set(['-c', '--shell-mode']);
const FIND_ACTIONS = new Set(['-exec', '-execdir', '-ok', '-okdir']);
const FIND_ACTION_TERMINATORS = new Set([';', '+']);
const FIND_SYMLINK_OPTIONS = new Set(['-H', '-L', '-P']);
const FIND_PLACEHOLDER = '{}';
const FIND_DEFAULT_START = '.';

export const withoutHeredocs = (command) => command.replace(HEREDOC, (_match, _quote, _tag, restOfLine) => restOfLine);

const isRedirectAmpersand = (command, index) => command[index - 1] === '>' || command[index - 1] === '<' || command[index + 1] === '>';

const isDoubledOperator = (command, index) => (command[index] === '&' || command[index] === '|') && command[index + 1] === command[index];

const isPipeWithStderr = (command, index) => command[index] === '|' && command[index + 1] === '&';

const opensSubstitution = (command, index) => command[index] === '(' && SUBSTITUTION_OPENERS.has(command[index - 1]);

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
export function segments(command) {
	const out = [];
	let current = '';
	let quote = null;
	let substitutionDepth = 0;
	for (let i = 0; i < command.length; i++) {
		const c = command[i];
		if (quote) {
			current += c;
			if (c === '\\' && quote === '"') {
				current += command[i + 1] ?? '';
				i++;
			} else if (c === quote) {
				quote = null;
			}
			continue;
		}
		if (c === '"' || c === "'") {
			quote = c;
			current += c;
			continue;
		}
		if (c === '\\') {
			const next = command[i + 1] ?? '';
			current += next === '\n' ? ' ' : c + next;
			i++;
			continue;
		}
		if (c === '&' && isRedirectAmpersand(command, i)) {
			current += c;
			continue;
		}
		if (SUBSHELL_PARENS.has(c)) {
			if (substitutionDepth > 0 || opensSubstitution(command, i)) {
				substitutionDepth += c === '(' ? 1 : -1;
				current += c;
				continue;
			}
			out.push(current);
			current = '';
			continue;
		}
		if (SEPARATORS.has(c)) {
			if (isDoubledOperator(command, i) || isPipeWithStderr(command, i)) i++;
			out.push(current);
			current = '';
			continue;
		}
		current += c;
	}
	out.push(current);
	return out.filter((segment) => segment.trim());
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
export function words(segment) {
	const out = [];
	let i = 0;
	const n = segment.length;
	while (i < n) {
		while (i < n && /\s/.test(segment[i])) i++;
		if (i >= n) break;
		let text = '';
		while (i < n && !/\s/.test(segment[i])) {
			const c = segment[i];
			if (c === "'") {
				const close = segment.indexOf("'", i + 1);
				const end = close < 0 ? n : close;
				text += segment.slice(i + 1, end);
				i = end + 1;
				continue;
			}
			if (c === '"') {
				i++;
				while (i < n && segment[i] !== '"') {
					if (segment[i] === '\\' && /["\\$`]/.test(segment[i + 1] ?? '')) {
						text += segment[i + 1];
						i += 2;
						continue;
					}
					text += segment[i++];
				}
				i++;
				continue;
			}
			if (c === '\\') {
				text += segment[i + 1] ?? '';
				i += 2;
				continue;
			}
			text += c;
			i++;
		}
		out.push(text);
	}
	return out;
}

export const baseName = (word) => word.replace(/^.*\//, '');

export const isOption = (word) => word.startsWith('-') && word !== '-';

const END_OF_OPTIONS = '--';

export function skipOptions(argv, start, optionsWithValue) {
	const seen = new Set();
	let i = start;
	while (i < argv.length && isOption(argv[i])) {
		const option = argv[i];
		seen.add(option.replace(/=.*$/, ''));
		i += optionsWithValue.has(option) ? 2 : 1;
		if (option === END_OF_OPTIONS) break;
	}
	return { next: i, seen };
}

export function positionals(args, optionsWithValue) {
	const out = [];
	let i = 0;
	while (i < args.length) {
		const { next, seen } = skipOptions(args, i, optionsWithValue);
		if (seen.has(END_OF_OPTIONS)) return [...out, ...args.slice(next)];
		if (next >= args.length) break;
		out.push(args[next]);
		i = next + 1;
	}
	return out;
}

const hasAny = (seen, flags) => [...flags].some((flag) => seen.has(flag));

const shellString = (argv, start) => ({ inner: argv.slice(start).join(' ') });

function shellInvocation(argv, start) {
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

const hasLiteralOperand = (argv) => argv.slice(1).some((word) => !isOption(word));

function withXargsInput(argv, fedByXargs) {
	if (!fedByXargs || argv.length === 0 || hasLiteralOperand(argv)) return argv;
	return [...argv, RUNTIME_OPERAND];
}

function pnpmImplicitBin(argv, start) {
	const global = skipOptions(argv, start, PNPM_OPTIONS_WITH_VALUE);
	const subcommand = argv[global.next];
	if (subcommand === undefined || PNPM_BUILTIN_COMMANDS.has(subcommand)) return null;
	return global.next;
}

const opensCompoundAt = (argv, index) => SHELL_RESERVED_PREFIXES.has(argv[index] ?? '');

const coprocBodyStart = (argv, index) => (opensCompoundAt(argv, index + 2) ? index + 2 : index + 1);

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
function peel(argv) {
	let i = 0;
	let fedByXargs = false;
	while (i < argv.length) {
		const word = argv[i];
		const name = baseName(word);
		if (SHELL_RESERVED_PREFIXES.has(word)) {
			i++;
			continue;
		}
		if (SHELL_HEADER_WORDS.has(word)) return { argv: [] };
		if (word === FUNCTION_KEYWORD) {
			i += 2;
			continue;
		}
		if (word === COPROC_KEYWORD) {
			i = coprocBodyStart(argv, i);
			continue;
		}
		if (ASSIGNMENT.test(word)) {
			i++;
			continue;
		}
		if (name === 'command' && LOOKUP_FLAG.test(argv[i + 1] ?? '')) break;
		if (name === 'timeout') {
			i = skipOptions(argv, i + 1, TIMEOUT_OPTIONS_WITH_VALUE).next + 1;
			continue;
		}
		if (Object.hasOwn(PREFIXES, name)) {
			const options = skipOptions(argv, i + 1, PREFIXES[name]);
			if (name === 'xargs') fedByXargs = !hasAny(options.seen, XARGS_REPLACE_OPTIONS);
			i = options.next;
			continue;
		}
		if (name === 'eval') return shellString(argv, i + 1);
		if (SHELLS.has(name)) return shellInvocation(argv, i);
		if (name === 'npx') {
			const { next, seen } = skipOptions(argv, i + 1, NPX_OPTIONS_WITH_VALUE);
			if (hasAny(seen, NPX_SHELL_FLAGS)) return shellString(argv, next);
			i = next;
			continue;
		}
		if (name === 'pnpm') {
			const bin = pnpmImplicitBin(argv, i + 1);
			if (bin !== null) {
				i = bin;
				continue;
			}
			const global = skipOptions(argv, i + 1, PNPM_OPTIONS_WITH_VALUE);
			if (!PNPM_RUNNER_SUBCOMMANDS.has(argv[global.next] ?? '')) break;
			const runner = skipOptions(argv, global.next + 1, PNPM_OPTIONS_WITH_VALUE);
			if (hasAny(runner.seen, PNPM_SHELL_FLAGS)) return shellString(argv, runner.next);
			i = runner.next;
			continue;
		}
		break;
	}
	return { argv: withXargsInput(argv.slice(i), fedByXargs) };
}

export function findStartPaths(argv) {
	let i = 1;
	while (i < argv.length) {
		const word = argv[i];
		if (FIND_SYMLINK_OPTIONS.has(word) || /^-O\d*$/.test(word)) {
			i++;
			continue;
		}
		if (word === '-D') {
			i += 2;
			continue;
		}
		break;
	}
	const starts = [];
	while (i < argv.length && !/^[-(!]/.test(argv[i])) starts.push(argv[i++]);
	return starts;
}

const actionEnd = (argv, start) => {
	let end = start;
	while (end < argv.length && !FIND_ACTION_TERMINATORS.has(argv[end])) end++;
	return end;
};

function findActionSegments(argv, depth) {
	const starts = findStartPaths(argv);
	const placeholderTargets = starts.length > 0 ? starts : [FIND_DEFAULT_START];
	const out = [];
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

function expandWords(argvWords, depth) {
	if (depth > MAX_DEPTH) return argvWords.length > 0 ? [argvWords] : [];
	const peeled = peel(argvWords);
	if (peeled.inner !== undefined) return expandAt(peeled.inner, depth + 1);
	const argv = peeled.argv;
	if (argv.length === 0) return [];
	if (baseName(argv[0]) === 'find') return [argv, ...findActionSegments(argv, depth)];
	return [argv];
}

function expandAt(command, depth) {
	return segments(withoutHeredocs(String(command ?? ''))).flatMap((segment) => expandWords(words(segment), depth));
}

export const expand = (command) => expandAt(command, 0);
