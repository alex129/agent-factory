import { type Document, isMap, isScalar, isSeq } from 'yaml';
import { PROJECT_TOKEN } from './constants.ts';
import { idOf } from './yaml-nodes.ts';

export type Replacement = (dottedKey: string, location: string) => unknown;

type Rewrite = { replacementFor: Replacement; changes: string[] };

function rewriteScalar(node: { value: unknown }, location: string, { replacementFor, changes }: Rewrite) {
	if (typeof node.value !== 'string') return;
	const value = node.value.replace(PROJECT_TOKEN, (token, dottedKey) => {
		const replacement = replacementFor(dottedKey, location);
		if (replacement === undefined) return token;
		changes.push(`rewrote ${location}: ${token} -> ${replacement}`);
		return String(replacement);
	});
	if (value !== node.value) node.value = value;
}

function walk(node: unknown, location: string, rewrite: Rewrite) {
	if (isScalar(node)) rewriteScalar(node, location, rewrite);
	else if (isMap(node)) {
		for (const pair of node.items) {
			const key = (pair.key as { value?: unknown }).value;
			walk(pair.value, location === '' ? String(key) : `${location}.${key}`, rewrite);
		}
	} else if (isSeq(node)) {
		node.items.forEach((item, index) => {
			walk(item, `${location}[${idOf(item) ?? index}]`, rewrite);
		});
	}
}

export function rewriteReferences(doc: Document, replacementFor: Replacement, changes: string[]) {
	walk(doc.contents, '', { replacementFor, changes });
}
