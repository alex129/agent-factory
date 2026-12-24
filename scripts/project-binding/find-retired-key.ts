import { type Document, isMap, isSeq } from 'yaml';
import { idOf } from './yaml-nodes.ts';

export type NodePath = (string | number)[];

export type FoundKey = { path: NodePath; holderPath: NodePath; label: string };

type Position = { path: NodePath; labels: string[] };

function walkList(child: unknown, rest: string[], at: Position & { name: string }, found: FoundKey[]) {
	if (!isSeq(child)) return;
	child.items.forEach((item, index) => {
		walk(item, rest, { path: [...at.path, index], labels: [...at.labels, `${at.name}[${idOf(item) ?? index}]`] }, found);
	});
}

function walk(node: unknown, rest: string[], at: Position, found: FoundKey[]) {
	if (!isMap(node)) return;
	const [segment, ...tail] = rest;
	const isList = segment.endsWith('[]');
	const name = isList ? segment.slice(0, -2) : segment;
	if (!node.has(name)) return;
	const child = node.get(name, true);
	const path = [...at.path, name];
	if (isList) walkList(child, tail, { path, labels: at.labels, name }, found);
	else if (tail.length === 0) found.push({ path, holderPath: at.path, label: [...at.labels, name].join('.') });
	else walk(child, tail, { path, labels: [...at.labels, name] }, found);
}

export function findRetiredKey(doc: Document, segments: string[]) {
	const found: FoundKey[] = [];
	walk(doc.contents, segments, { path: [], labels: [] }, found);
	return found;
}
