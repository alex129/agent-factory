import { gitGrep } from '../context/ctx-git.ts';
import { nulFields } from '../context/ctx-text.ts';
import type { ChangedFile } from './changed.ts';
import type { Target } from './options.ts';
import type { Answer, Session } from './serena.ts';
import { type FoundSymbol, touchedSymbols } from './symbols.ts';

export const SYMBOL_LIMIT = 50;
const FIND_DEPTH = 3;
const UNDECLARED_LANGUAGE = 'Cannot extract symbols from file';

export type Use = { path: string; line: number };

export type Result = Target & { uses: Use[]; namedIn?: string[]; error?: string };

export type Unread = { file: string; symbol?: string; error: string };

const REFERENCE_LINE = /^\s*>\s*(\d+):/m;
const OVERLOAD_INDEX = /\[\d+\]$/;

function referenceLines(node: unknown): number[] {
	if (node === null || typeof node !== 'object') return [];
	return Object.entries(node).flatMap(([key, value]) => {
		if (key !== 'content_around_reference') return referenceLines(value);
		const match = REFERENCE_LINE.exec(String(value));
		return match === null ? [] : [Number(match[1]) + 1];
	});
}

function usesOf(answer: string): Use[] {
	const byFile = Object.entries(JSON.parse(answer) as Record<string, unknown>);
	const uses = byFile.flatMap(([path, found]) => referenceLines(found).map((line) => ({ path, line })));
	const unique = [...new Map(uses.map((use) => [`${use.path}:${use.line}`, use])).values()];
	return unique.sort((left, right) => Number(left.path > right.path) - Number(left.path < right.path) || left.line - right.line);
}

function filesNaming(root: string, { file, symbol }: Target) {
	const name = (symbol.split('/').at(-1) as string).replace(OVERLOAD_INDEX, '');
	const files = nulFields(gitGrep(root, ['-l', '-z', '-w', '-F', '--untracked', '-e', name]));
	return files.filter((candidate) => candidate !== file);
}

function resultOf(root: string, target: Target, answer: Answer): Result {
	if (answer.isError) return { ...target, uses: [], error: answer.text };
	const uses = usesOf(answer.text);
	return uses.length > 0 ? { ...target, uses } : { ...target, uses, namedIn: filesNaming(root, target) };
}

export async function referencesOf(session: Session, root: string, targets: Target[]) {
	const results: Result[] = [];
	for (const target of targets) {
		const answer = await session.ask('find_referencing_symbols', { name_path: target.symbol, relative_path: target.file });
		results.push(resultOf(root, target, answer));
	}
	return results;
}

async function foundSymbols(session: Session, file: string) {
	const found: FoundSymbol[] = [];
	const unread: Unread[] = [];
	const overview = await session.ask('get_symbols_overview', { relative_path: file, depth: 0 });
	if (overview.isError) {
		if (!overview.text.includes(UNDECLARED_LANGUAGE)) unread.push({ file, error: overview.text });
		return { found, unread };
	}
	const names = [...new Set(Object.values(JSON.parse(overview.text) as Record<string, string[]>).flat())];
	for (const name of names) {
		const answer = await session.ask('find_symbol', { name_path_pattern: name, relative_path: file, depth: FIND_DEPTH });
		if (answer.isError) {
			unread.push({ file, symbol: name, error: answer.text });
			continue;
		}
		const matches = JSON.parse(answer.text) as FoundSymbol[];
		found.push(...matches.filter((symbol) => symbol.name_path.replace(OVERLOAD_INDEX, '') === name));
	}
	return { found, unread };
}

export async function changedTargets(session: Session, files: ChangedFile[]) {
	const targets: Target[] = [];
	const unread: Unread[] = [];
	for (const { file, lines } of files) {
		if (lines !== 'all' && lines.length === 0) continue;
		const symbols = await foundSymbols(session, file);
		targets.push(...touchedSymbols(symbols.found, lines).map((symbol) => ({ file, symbol })));
		unread.push(...symbols.unread);
	}
	return { targets, unread };
}
