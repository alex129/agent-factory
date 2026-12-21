import { segments, withoutHeredocs, words } from './shell-unwrap.mjs';

const FILE_PLACEHOLDER = '<file>';
const FILES_PLACEHOLDER = '<file>…';
const FILE_LIST_FORM = '<file> <file> …';
const PLACEHOLDER = /(<[^>]+>)/;
const WHOLE_PLACEHOLDER = /^<[^>]+>$/;
const FILE_WORD = /^[A-Za-z0-9_@][A-Za-z0-9_@/.+()[\]-]*$/;
const CAPTURES = {
	'<pkg>': '(?<pkg>[A-Za-z0-9@][A-Za-z0-9@_/-]*(?:\\.[A-Za-z0-9@_/-]+)*)',
	'<unit project>': '(?<unit>[A-Za-z0-9_.-]+)',
	'<title>': '(?<title>[A-Za-z0-9 _.,:+/@#-]+)',
};
const QUOTED_TEXT = /'[^']*'|"(?:\\.|[^"\\])*"/g;
const UNQUOTED_GLOB = /[*?[\]{}~&;|<>`$()]/;
const ESCAPABLE = /[.*+?^${}()|[\]\\]/g;
const COMPOSITE_SEPARATOR = ' && ';

function readWord(text, start, closer) {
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

function wordElement(word, lenient) {
	if (word === FILE_PLACEHOLDER || word === FILES_PLACEHOLDER) return { files: true };
	if (lenient && WHOLE_PLACEHOLDER.test(word)) return { any: true };
	return { pattern: wordPattern(word, lenient) };
}

function parseElements(text, start, closer, lenient) {
	const elements = [];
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

function wordPattern(word, lenient) {
	const source = word
		.split(PLACEHOLDER)
		.map((part) => {
			if (lenient && WHOLE_PLACEHOLDER.test(part)) return '.+';
			return CAPTURES[part] ?? part.replace(ESCAPABLE, '\\$&');
		})
		.join('');
	return new RegExp(`^${source}$`);
}

const parseTemplate = (template, lenient) => parseElements(template.replace(FILE_LIST_FORM, FILES_PLACEHOLDER), 0, undefined, lenient).elements;

const isFileWord = (word) => FILE_WORD.test(word) && !word.split('/').includes('..');

function matchFrom(elements, argv, position, captures) {
	if (elements.length === 0) return position === argv.length ? captures : undefined;
	const [element, ...rest] = elements;
	if (element.optional) return matchFrom([...element.optional, ...rest], argv, position, captures) ?? matchFrom(rest, argv, position, captures);
	if (element.files || element.any) {
		let end = position;
		while (end < argv.length && (element.any || isFileWord(argv[end]))) end++;
		for (let stop = end; stop > position; stop--) {
			const found = matchFrom(rest, argv, stop, element.files ? { ...captures, files: argv.slice(position, stop) } : captures);
			if (found) return found;
		}
		return undefined;
	}
	const matched = position < argv.length ? element.pattern.exec(argv[position]) : null;
	return matched ? matchFrom(rest, argv, position + 1, { ...captures, ...matched.groups }) : undefined;
}

export const matchTemplate = (template, argv, lenient = false) => matchFrom(parseTemplate(template, lenient), argv, 0, { files: [] });

const SPECIAL_WORD = /[*?[\]{}~&;|<>`$()'"\\]/;
const TRAILING_REDIRECTION = /\s*(?:\d*|&)>>?\s*(?:&\d+-?|[^\s<>&;|()$`*?[\]{}~'"]+)\s*$/;
const UNSAFE_TEXT = /[$`*?[\]{}~()<>;|&'"]/;
const EXPANDING_DOUBLE_QUOTE = /^"(?:\\.|[^"\\])*[$`]/;

const quoteWord = (word) => (word === '' || (!/\s/.test(word) && SPECIAL_WORD.test(word)) ? `'${word.replaceAll("'", "'\\''")}'` : word);

export const joinArgv = (argv) => argv.map(quoteWord).join(' ');

export function plainCommandText(raw) {
	let expands = false;
	const masked = raw.replace(QUOTED_TEXT, (span) => {
		if (EXPANDING_DOUBLE_QUOTE.test(span)) expands = true;
		return 'Q'.repeat(span.length);
	});
	if (expands) return null;
	let end = masked.length;
	for (;;) {
		const cut = TRAILING_REDIRECTION.exec(masked.slice(0, end));
		if (cut === null) break;
		end = cut.index;
	}
	return UNSAFE_TEXT.test(masked.slice(0, end)) ? null : raw.slice(0, end).trim();
}

export function singleSimpleCommand(command) {
	if (UNQUOTED_GLOB.test(command.replace(QUOTED_TEXT, ''))) return undefined;
	const parts = segments(withoutHeredocs(command));
	return parts.length === 1 ? words(parts[0]) : undefined;
}

export function commandMatchesTemplate(template, command) {
	const parts = template.split(COMPOSITE_SEPARATOR);
	const commands = segments(withoutHeredocs(command));
	if (parts.length !== commands.length) return false;
	return parts.every((part, index) => {
		const argv = singleSimpleCommand(commands[index]);
		return argv !== undefined && matchTemplate(part, argv, true) !== undefined;
	});
}

export const matchesCommandTemplate = (command, templates) => templates.some((template) => commandMatchesTemplate(template, command));
