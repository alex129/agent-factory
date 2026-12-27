import { uniqueSorted } from '../context/ctx-text.ts';
import type { Result, Unread } from './ask.ts';

const LISTED = 30;

export type Answered = { results: Result[]; unread: Unread[]; notAsked: number };

function useLines({ uses }: Result) {
	const listed = uses.slice(0, LISTED).map(({ path, line }) => `${path}:${line}`);
	return uses.length > LISTED ? [...listed, `… ${uses.length - LISTED} more`] : listed;
}

function bodyOf(result: Result) {
	const { error, uses, namedIn = [] } = result;
	if (error !== undefined) return [`error: ${error}`];
	if (uses.length > 0) return useLines(result);
	if (namedIn.length === 0) return ['no use found by LSP or by name'];
	return [`no use found by LSP; the name appears in ${namedIn.length} files: ${namedIn.slice(0, LISTED).join(', ')}`];
}

function unreadBlock({ file, symbol, error }: Unread) {
	const place = symbol === undefined ? file : `${file}#${symbol}`;
	return `## references ${place}\nerror: ${error}`;
}

export function textOf({ results, unread, notAsked }: Answered) {
	const blocks = results.map((result) => [`## references ${result.file}#${result.symbol}`, ...bodyOf(result)].join('\n'));
	blocks.push(...unread.map(unreadBlock));
	if (notAsked > 0) blocks.push(`not asked: ${notAsked}`);
	return blocks.length === 0 ? 'no changed symbol' : blocks.join('\n\n');
}

export const filesOf = ({ results }: Answered) => uniqueSorted(results.flatMap(({ uses }) => uses.map((use) => use.path)));
