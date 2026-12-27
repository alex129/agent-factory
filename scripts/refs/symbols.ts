import type { ChangedFile } from './changed.ts';

type BodyLocation = { start_line: number; end_line: number };

type Member = { name: string; body_location?: BodyLocation; children?: Record<string, Member[]> };

export type FoundSymbol = { name_path: string; kind: string; body_location?: BodyLocation; children?: Record<string, Member[]> };

type Placed = { path: string; kind: string; body_location?: BodyLocation; children?: Record<string, Member[]> };

const METHOD_KINDS = ['Method', 'Constructor'];
const CONTAINER_KINDS = ['Module', 'Namespace'];

const holds = (location: BodyLocation | undefined, line: number) =>
	location !== undefined && line > location.start_line && line <= location.end_line + 1;

const linesOf = ({ body_location: location }: FoundSymbol) =>
	location === undefined ? [] : Array.from({ length: location.end_line - location.start_line + 1 }, (_, index) => location.start_line + 1 + index);

const childrenOf = ({ path, children = {} }: Placed): Placed[] =>
	Object.entries(children).flatMap(([kind, members]) => members.map((member) => ({ ...member, kind, path: `${path}/${member.name}` })));

const descendantsOf = (symbol: Placed): Placed[] => childrenOf(symbol).flatMap((child) => [child, ...descendantsOf(child)]);

function containedAt(symbol: Placed, line: number): string {
	if (!CONTAINER_KINDS.includes(symbol.kind)) return symbol.path;
	const child = childrenOf(symbol).find((candidate) => holds(candidate.body_location, line));
	return child === undefined ? symbol.path : containedAt(child, line);
}

function symbolAt(found: FoundSymbol[], line: number) {
	const top = found.find((symbol) => holds(symbol.body_location, line));
	if (top === undefined) return undefined;
	const placed = { ...top, path: top.name_path };
	const method = descendantsOf(placed).findLast((inner) => METHOD_KINDS.includes(inner.kind) && holds(inner.body_location, line));
	return method?.path ?? containedAt(placed, line);
}

export function touchedSymbols(found: FoundSymbol[], lines: ChangedFile['lines']): string[] {
	const asked = lines === 'all' ? found.flatMap(linesOf) : lines;
	return [...new Set(asked.map((line) => symbolAt(found, line)).filter((name) => name !== undefined))];
}
