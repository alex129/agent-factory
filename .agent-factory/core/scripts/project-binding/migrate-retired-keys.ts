import { type Document, isScalar } from 'yaml';
import { type FoundKey, findRetiredKey, type NodePath } from './find-retired-key.ts';
import { resolveProjectKey } from './project-keys.ts';
import { RETIRED_KEYS, type RetiredKey } from './retired-keys.ts';
import { rewriteReferences } from './rewrite-references.ts';
import { plainValueOf } from './yaml-nodes.ts';

type Move = { found: FoundKey; renamedTo: string; oldKey: string; newKey: string; newPath: NodePath };

function dottedLabel(label: string) {
	return label.replace(/\[([^\]]*)\]/g, '.$1');
}

function valueBeforeRemoval(before: unknown, dottedKey: string) {
	try {
		return resolveProjectKey(before, dottedKey);
	} catch {
		return undefined;
	}
}

function removeRetired(doc: Document, retired: RetiredKey, found: FoundKey, changes: string[]) {
	const oldKey = dottedLabel(found.label);
	const before: unknown = doc.toJS();
	rewriteReferences(doc, (dottedKey) => (dottedKey === oldKey ? valueBeforeRemoval(before, dottedKey) : undefined), changes);
	doc.deleteIn(found.path);
	const decideNote = retired.decide === true ? ` — to decide: ${retired.hint?.replace(/^removed: /, '')}` : '';
	changes.push(`removed ${found.label}${decideNote}`);
}

function moveOf(retired: RetiredKey, found: FoundKey, renamedTo: string): Move {
	const base = retired.key.includes('[]') ? found.holderPath : [];
	const oldKey = dottedLabel(found.label);
	const newKey = [...oldKey.split('.').slice(0, base.length === 0 ? 0 : -1), renamedTo].join('.');
	return { found, renamedTo, oldKey, newKey, newPath: [...base, ...renamedTo.split('.')] };
}

function dropSuperseded(doc: Document, move: Move, changes: string[]) {
	const { found, renamedTo, oldKey, newKey } = move;
	const oldNode = doc.getIn(found.path, true);
	const oldValue: unknown = isScalar(oldNode) ? oldNode.value : plainValueOf(oldNode);
	doc.deleteIn(found.path);
	changes.push(`removed ${found.label} (${renamedTo} already set; its value was ${JSON.stringify(oldValue)})`);
	rewriteReferences(
		doc,
		(dottedKey, location) => {
			if (dottedKey !== oldKey) return undefined;
			if (dottedLabel(location) === newKey && typeof oldValue === 'string') return oldValue;
			return `{{project:${newKey}}}`;
		},
		changes,
	);
}

function renameRetired(doc: Document, move: Move, changes: string[]) {
	const { found, renamedTo, oldKey, newKey, newPath } = move;
	if (doc.hasIn(newPath)) {
		dropSuperseded(doc, move, changes);
		return;
	}
	doc.setIn(newPath, doc.getIn(found.path, true));
	doc.deleteIn(found.path);
	changes.push(`renamed ${found.label} -> ${renamedTo}`);
	rewriteReferences(doc, (dottedKey) => (dottedKey === oldKey ? `{{project:${newKey}}}` : undefined), changes);
}

export function applyRetiredKeys(doc: Document, changes: string[]) {
	let modified = false;
	for (const retired of RETIRED_KEYS) {
		for (const found of findRetiredKey(doc, retired.key.split('.'))) {
			if (retired.renamedTo === undefined) removeRetired(doc, retired, found, changes);
			else renameRetired(doc, moveOf(retired, found, retired.renamedTo), changes);
			modified = true;
		}
	}
	return modified;
}
