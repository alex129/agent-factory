import { segments, withoutHeredocs, words } from './shell-words.ts';

const FILE_PLACEHOLDER = '<file>';
const FILES_PLACEHOLDER = '<file>…';
const FILE_LIST_FORM = '<file> <file> …';
const PLACEHOLDER = /(<[^>]+>)/;
const WHOLE_PLACEHOLDER = /^<[^>]+>$/;
const FILE_WORD = /^[A-Za-z0-9_@][A-Za-z0-9_@/.+()[\]-]*$/;
const CAPTURES: Record<string, string> = {
	'<pkg>': '(?<pkg>[A-Za-z0-9@][A-Za-z0-9@_/-]*(?:\\.[A-Za-z0-9@_/-]+)*)',
	'<unit project>': '(?<unit>[A-Za-z0-9_.-]+)',
	'<title>': '(?<title>[A-Za-z0-9 _.,:+/@#-]+)',
};
const QUOTED_TEXT = /'[^']*'|"(?:\\.|[^"\\])*"/g;
const UNQUOTED_GLOB = /[*?[\]{}~&;|<>`$()]/;
const ESCAPABLE = /[.*+?^${}()|[\]\\]/g;
const COMPOSITE_SEPARATOR = ' && ';

type Element = { files?: true; any?: true; optional?: Element[]; pattern?: RegExp };

export type Captures = { files: string[]; [name: string]: string | string[] | undefined };

function readWord(text: string, start: number, closer: string | undefined) {
	let word = '';
	let i = start;
	while (i < text.length && !/\s/.test(text[i]) && text[i] !== closer) {
		if (text[i] === '<') {
			const end = text.indexOf('>', i);
			word += text.slice(i, end + 1);
			i = end + 1;
			continue;
		}
		if (text[i] !== "'") word += text[i];
		i++;
	}
	return { word, next: i };
}

function wordPattern(word: string, lenient: boolean): RegExp {
	const source = word
		.split(PLACEHOLDER)
		.map((part) => {
			if (lenient && WHOLE_PLACEHOLDER.test(part)) return '.+';
			return CAPTURES[part] ?? part.replace(ESCAPABLE, '\\$&');
		})
		.join('');
	return new RegExp(`^${source}$`);
}

function wordElement(word: string, lenient: boolean): Element {
	if (word === FILE_PLACEHOLDER || word === FILES_PLACEHOLDER) return { files: true };
	if (lenient && WHOLE_PLACEHOLDER.test(word)) return { any: true };
	return { pattern: wordPattern(word, lenient) };
}

function parseElements(text: string, start: number, closer: string | undefined, lenient: boolean): { elements: Element[]; next: number } {
	const elements: Element[] = [];
	let i = start;
	while (i < text.length) {
		if (/\s/.test(text[i])) {
			i++;
			continue;
		}
		if (text[i] === closer) return { elements, next: i + 1 };
		if (text[i] === '[') {
			const inner = parseElements(text, i + 1, ']', lenient);
			elements.push({ optional: inner.elements });
			i = inner.next;
			continue;
		}
		const { word, next } = readWord(text, i, closer);
		elements.push(wordElement(word, lenient));
		i = next;
	}
	return { elements, next: i };
}

const parseTemplate = (template: string, lenient: boolean) =>
	parseElements(template.replace(FILE_LIST_FORM, FILES_PLACEHOLDER), 0, undefined, lenient).elements;

const isFileWord = (word: string) => FILE_WORD.test(word) && !word.split('/').includes('..');

type Match = { elements: Element[]; argv: string[]; position: number; captures: Captures };

function matchRun({ elements, argv, position, captures }: Match): Captures | undefined {
	const [element, ...rest] = elements;
	let end = position;
	while (end < argv.length && (element.any || isFileWord(argv[end]))) end++;
	for (let stop = end; stop > position; stop--) {
		const next = element.files ? { ...captures, files: argv.slice(position, stop) } : captures;
		const found = matchFrom({ elements: rest, argv, position: stop, captures: next });
		if (found) return found;
	}
	return undefined;
}

function matchFrom(match: Match): Captures | undefined {
	const { elements, argv, position, captures } = match;
	if (elements.length === 0) return position === argv.length ? captures : undefined;
	const [element, ...rest] = elements;
	if (element.optional) {
		return matchFrom({ ...match, elements: [...element.optional, ...rest] }) ?? matchFrom({ ...match, elements: rest });
	}
	if (element.files || element.any) return matchRun(match);
	const matched = position < argv.length ? element.pattern?.exec(argv[position]) : null;
	return matched ? matchFrom({ elements: rest, argv, position: position + 1, captures: { ...captures, ...matched.groups } }) : undefined;
}

export const matchTemplate = (template: string, argv: string[], lenient = false) =>
	matchFrom({ elements: parseTemplate(template, lenient), argv, position: 0, captures: { files: [] } });

const SPECIAL_WORD = /[*?[\]{}~&;|<>`$()'"\\]/;
export const PLAIN_CHARACTERS = '[A-Za-z0-9_./:@%+=,-]';
const ALLOWED_WORD = `(?:${PLAIN_CHARACTERS}|'[^']*')+(?![^\\s>])`;
const ALLOWED_REDIRECTION = `\\s*(?:2?>>?\\s*${PLAIN_CHARACTERS}+|2>&1)`;
const ALLOWED_TEXT = new RegExp(`^(${ALLOWED_WORD}(?:\\s+(?!\\d+>)${ALLOWED_WORD})*)(?:${ALLOWED_REDIRECTION})*\\s*$`);

const quoteWord = (word: string) => (word === '' || (!/\s/.test(word) && SPECIAL_WORD.test(word)) ? `'${word.replaceAll("'", "'\\''")}'` : word);

export const joinArgv = (argv: string[]) => argv.map(quoteWord).join(' ');

export const plainCommandText = (raw: string): string | null => ALLOWED_TEXT.exec(raw.trim())?.[1] ?? null;

export function singleSimpleCommand(command: string): string[] | undefined {
	if (UNQUOTED_GLOB.test(command.replace(QUOTED_TEXT, ''))) return undefined;
	const parts = segments(withoutHeredocs(command));
	return parts.length === 1 ? words(parts[0]) : undefined;
}

export function commandMatchesTemplate(template: string, command: string): boolean {
	const parts = template.split(COMPOSITE_SEPARATOR);
	const commands = segments(withoutHeredocs(command));
	if (parts.length !== commands.length) return false;
	return parts.every((part, index) => {
		const argv = singleSimpleCommand(commands[index]);
		return argv !== undefined && matchTemplate(part, argv, true) !== undefined;
	});
}

export const matchesCommandTemplate = (command: string, templates: string[]) =>
	templates.some((template) => commandMatchesTemplate(template, command));
