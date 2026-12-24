import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { runGit } from '../diff-size.ts';
import { type CodeLines, ruleLines } from './ctx-conventions.ts';
import { gitGrep, untrackedFiles } from './ctx-git.ts';
import { type Arguments, DIFF_OPTION, RULES_OPTION, SIBLINGS_OPTION, UsageError } from './ctx-options.ts';
import { isFile, NUL_CHARACTER, section, textLines } from './ctx-text.ts';

const UNTRACKED_STATUS = '?';
const RENAME_OR_COPY = /^[RC]/;
const STRING_LITERAL = /(["'`])((?:(?!\1)[^\\\n])+)\1/g;
const CLASS_TOKEN = /^(?:[a-z0-9!]|-[a-z]+-)[a-z0-9:/.[\]%#_-]*$/;
const CLASS_MARKER = /[-:]/;
const DOC_FILE = /\.mdx?$/;
const MAX_LITERALS = 10;
const MAX_SIBLINGS_PER_LITERAL = 20;
const MAX_UNTRACKED_BYTES = 1024 * 1024;

interface Change {
	status: string;
	paths: string[];
}

type AddedLines = Map<string, string[]>;

function mergeBaseOf(root: string, base: string) {
	try {
		return runGit(root, ['merge-base', base, 'HEAD']).trim();
	} catch {
		throw new UsageError(`cannot find the merge-base of ${base} and HEAD`);
	}
}

function trackedChanges(root: string, mergeBase: string) {
	const fields = runGit(root, ['diff', '--name-status', '-z', '--no-color', mergeBase]).split(NUL_CHARACTER);
	const changes: Change[] = [];
	let index = 0;
	while (index < fields.length && fields[index] !== '') {
		const status = fields[index] as string;
		const pathCount = RENAME_OR_COPY.test(status) ? 2 : 1;
		changes.push({ status, paths: fields.slice(index + 1, index + 1 + pathCount) });
		index += 1 + pathCount;
	}
	return changes;
}

function untrackedChanges(root: string): Change[] {
	return untrackedFiles(root).map((file) => ({ status: UNTRACKED_STATUS, paths: [file] }));
}

function addedLinesOfDiff(root: string, mergeBase: string) {
	const added: AddedLines = new Map();
	let current: string | null = null;
	let inHeader = false;
	const output = runGit(root, ['diff', '-U0', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', mergeBase]);
	for (const line of output.split('\n')) {
		if (line.startsWith('diff --git ')) {
			inHeader = true;
			current = null;
		} else if (inHeader && line.startsWith('+++ ')) {
			current = line.startsWith('+++ b/') ? line.slice('+++ b/'.length) : null;
		} else if (line.startsWith('@@')) {
			inHeader = false;
		} else if (!inHeader && current !== null && line.startsWith('+')) {
			added.set(current, [...(added.get(current) ?? []), line.slice(1)]);
		}
	}
	return added;
}

function untrackedText(root: string, file: string) {
	const absolute = path.join(root, file);
	if (!isFile(absolute) || statSync(absolute).size > MAX_UNTRACKED_BYTES) return null;
	const text = readFileSync(absolute, 'utf8');
	return text.includes(NUL_CHARACTER) ? null : text;
}

function addedLinesOf(root: string, mergeBase: string, untracked: Change[]) {
	const added = addedLinesOfDiff(root, mergeBase);
	for (const { paths } of untracked) {
		const file = paths[0] as string;
		const text = untrackedText(root, file);
		if (text !== null) added.set(file, textLines(text));
	}
	return added;
}

function codeLinesOf(added: AddedLines) {
	return [...added].filter(([file]) => !DOC_FILE.test(file));
}

function isClassString(literal: string) {
	const tokens = literal.trim().split(/\s+/);
	return tokens.length >= 2 && tokens.every((token) => CLASS_TOKEN.test(token)) && tokens.some((token) => CLASS_MARKER.test(token));
}

function classLiteralsOf(codeLines: CodeLines) {
	const literals = codeLines.flatMap(([, lines]) =>
		lines.flatMap((line) => [...line.matchAll(STRING_LITERAL)].map((match) => match[2] as string).filter(isClassString)),
	);
	return [...new Set(literals)].slice(0, MAX_LITERALS);
}

function siblingMatches(root: string, literal: string, changedFiles: Set<string>) {
	return gitGrep(root, ['-n', '-z', '-F', '--untracked', '-e', literal])
		.split('\n')
		.filter((line) => line !== '')
		.map((line) => line.split(NUL_CHARACTER))
		.filter(([file]) => !changedFiles.has(file))
		.slice(0, MAX_SIBLINGS_PER_LITERAL)
		.map(([file, lineNumber]) => `  ${file}:${lineNumber}`);
}

function siblingLines(root: string, codeLines: CodeLines, changedFiles: Set<string>) {
	return classLiteralsOf(codeLines).flatMap((literal) => {
		const matches = siblingMatches(root, literal, changedFiles);
		return matches.length > 0 ? [JSON.stringify(literal), ...matches] : [];
	});
}

export function diffContext(root: string, values: Arguments) {
	const base = values.get(DIFF_OPTION) as string;
	const mergeBase = mergeBaseOf(root, base);
	const untracked = untrackedChanges(root);
	const changes = [...trackedChanges(root, mergeBase), ...untracked];
	const sections = [
		section(
			`## diff ${base}`,
			changes.map(({ status, paths }) => [status, ...paths].join('\t')),
		),
	];
	if (!values.has(SIBLINGS_OPTION) && !values.has(RULES_OPTION)) return sections;
	const codeLines = codeLinesOf(addedLinesOf(root, mergeBase, untracked));
	if (values.has(SIBLINGS_OPTION)) {
		const changedFiles = new Set(changes.flatMap(({ paths }) => paths));
		sections.push(section('## siblings', siblingLines(root, codeLines, changedFiles)));
	}
	if (values.has(RULES_OPTION)) sections.push(section('## rules', ruleLines(root, codeLines)));
	return sections;
}
