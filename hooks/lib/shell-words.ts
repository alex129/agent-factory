const HEREDOC = /<<-?[ \t]*(['"]?)([A-Za-z_]\w*)\1([^\n]*)\n(?:[\s\S]*?\n)?[ \t]*\2[ \t]*(?=\n|$)/g;
const SEPARATORS = new Set([';', '\n', '|', '&']);
const SUBSHELL_PARENS = new Set(['(', ')']);
const SUBSTITUTION_OPENERS = new Set(['$', '<', '>']);
const END_OF_OPTIONS = '--';

export const withoutHeredocs = (command: string) => command.replace(HEREDOC, (_match, _quote, _tag, restOfLine) => restOfLine);

const isRedirectAmpersand = (command: string, index: number) =>
	command[index - 1] === '>' || command[index - 1] === '<' || command[index + 1] === '>';

const isDoubledOperator = (command: string, index: number) =>
	(command[index] === '&' || command[index] === '|') && command[index + 1] === command[index];

const isPipeWithStderr = (command: string, index: number) => command[index] === '|' && command[index + 1] === '&';

const opensSubstitution = (command: string, index: number) => command[index] === '(' && SUBSTITUTION_OPENERS.has(command[index - 1]);

type Splitter = { out: string[]; current: string; quote: string | null; substitutionDepth: number };

function cut(state: Splitter) {
	state.out.push(state.current);
	state.current = '';
}

function takeQuoted(state: Splitter, command: string, index: number): number {
	const c = command[index];
	state.current += c;
	if (c === '\\' && state.quote === '"') {
		state.current += command[index + 1] ?? '';
		return index + 1;
	}
	if (c === state.quote) state.quote = null;
	return index;
}

function takeParen(state: Splitter, command: string, index: number) {
	const c = command[index];
	if (state.substitutionDepth === 0 && !opensSubstitution(command, index)) {
		cut(state);
		return;
	}
	state.substitutionDepth += c === '(' ? 1 : -1;
	state.current += c;
}

function takeEscape(state: Splitter, command: string, index: number): number {
	const next = command[index + 1] ?? '';
	state.current += next === '\n' ? ' ' : command[index] + next;
	return index + 1;
}

function takeSeparator(state: Splitter, command: string, index: number): number {
	cut(state);
	return isDoubledOperator(command, index) || isPipeWithStderr(command, index) ? index + 1 : index;
}

function takeUnquoted(state: Splitter, command: string, index: number): number {
	const c = command[index];
	if (c === '\\') return takeEscape(state, command, index);
	if (c === '"' || c === "'") {
		state.quote = c;
		state.current += c;
		return index;
	}
	if (c === '&' && isRedirectAmpersand(command, index)) {
		state.current += c;
		return index;
	}
	if (SUBSHELL_PARENS.has(c)) {
		takeParen(state, command, index);
		return index;
	}
	if (SEPARATORS.has(c)) return takeSeparator(state, command, index);
	state.current += c;
	return index;
}

export function segments(command: string): string[] {
	const state: Splitter = { out: [], current: '', quote: null, substitutionDepth: 0 };
	for (let i = 0; i < command.length; i++) {
		i = state.quote ? takeQuoted(state, command, i) : takeUnquoted(state, command, i);
	}
	cut(state);
	return state.out.filter((segment) => segment.trim());
}

function doubleQuoted(segment: string, start: number) {
	let text = '';
	let i = start;
	while (i < segment.length && segment[i] !== '"') {
		if (segment[i] === '\\' && /["\\$`]/.test(segment[i + 1] ?? '')) {
			text += segment[i + 1];
			i += 2;
			continue;
		}
		text += segment[i++];
	}
	return { text, next: i + 1 };
}

function wordPiece(segment: string, i: number): { text: string; next: number } {
	const c = segment[i];
	if (c === "'") {
		const close = segment.indexOf("'", i + 1);
		const end = close < 0 ? segment.length : close;
		return { text: segment.slice(i + 1, end), next: end + 1 };
	}
	if (c === '"') return doubleQuoted(segment, i + 1);
	if (c === '\\') return { text: segment[i + 1] ?? '', next: i + 2 };
	return { text: c, next: i + 1 };
}

export function words(segment: string): string[] {
	const out: string[] = [];
	let i = 0;
	while (i < segment.length) {
		while (i < segment.length && /\s/.test(segment[i])) i++;
		if (i >= segment.length) break;
		let text = '';
		while (i < segment.length && !/\s/.test(segment[i])) {
			const piece = wordPiece(segment, i);
			text += piece.text;
			i = piece.next;
		}
		out.push(text);
	}
	return out;
}

export const baseName = (word: string) => word.replace(/^.*\//, '');

export const isOption = (word: string) => word.startsWith('-') && word !== '-';

export function skipOptions(argv: string[], start: number, optionsWithValue: Set<string>) {
	const seen = new Set<string>();
	let i = start;
	while (i < argv.length && isOption(argv[i])) {
		const option = argv[i];
		seen.add(option.replace(/=.*$/, ''));
		i += optionsWithValue.has(option) ? 2 : 1;
		if (option === END_OF_OPTIONS) break;
	}
	return { next: i, seen };
}

export function positionals(args: string[], optionsWithValue: Set<string>): string[] {
	const out: string[] = [];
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
