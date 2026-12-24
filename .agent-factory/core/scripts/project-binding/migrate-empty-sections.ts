import { type Document, isMap, isSeq, type YAMLMap } from 'yaml';
import { rewriteReferences } from './rewrite-references.ts';
import { idOf, keyNameOf } from './yaml-nodes.ts';

function dropNoneGraphKeys(doc: Document, graph: YAMLMap, changes: string[]) {
	let modified = false;
	for (const key of graph.items.map((pair) => keyNameOf(pair.key))) {
		const value = graph.get(key);
		if (value !== 'none') continue;
		rewriteReferences(doc, (dottedKey) => (dottedKey === `graph.${key}` ? value : undefined), changes);
		graph.delete(key);
		changes.push(`removed graph.${key} (none)`);
		modified = true;
	}
	return modified;
}

function dropUnsetGraph(doc: Document, graph: YAMLMap, changes: string[]) {
	if (graph.has('setup') || graph.has('install')) return false;
	for (const pair of graph.items) {
		const key = keyNameOf(pair.key);
		const value = graph.get(key);
		rewriteReferences(doc, (dottedKey) => (dottedKey === `graph.${key}` ? value : undefined), changes);
	}
	doc.delete('graph');
	changes.push('removed graph (no setup or install)');
	return true;
}

export function dropEmptyGraph(doc: Document, changes: string[]) {
	const graph = doc.get('graph', true);
	if (!isMap(graph)) return false;
	const droppedKeys = dropNoneGraphKeys(doc, graph, changes);
	return dropUnsetGraph(doc, graph, changes) || droppedKeys;
}

export function dropEmptyUi(doc: Document, changes: string[]) {
	const environments = doc.get('environments', true);
	if (!isSeq(environments)) return false;
	let modified = false;
	environments.items.forEach((environment, index) => {
		if (!isMap(environment)) return;
		const ui = environment.get('ui', true);
		if (!isMap(ui) || ui.items.length > 0) return;
		environment.delete('ui');
		changes.push(`removed environments[${idOf(environment) ?? index}].ui`);
		modified = true;
	});
	return modified;
}
