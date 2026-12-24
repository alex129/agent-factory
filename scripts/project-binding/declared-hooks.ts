import fs from 'node:fs';
import path from 'node:path';
import { type Document, isMap, isScalar, isSeq, parseDocument } from 'yaml';
import { PROJECT_BINDING_FILE } from '../binding-text-reader.ts';

function hookLists(doc: Document) {
	const roles = doc.getIn(['hooks', 'roles']);
	return [
		['hooks', 'global'],
		['hooks', 'session_start'],
		['hooks', 'stop'],
		...(isMap(roles) ? roles.items.map((pair) => ['hooks', 'roles', String(pair.key)]) : []),
	];
}

function hookName(item: unknown) {
	return String(isScalar(item) ? item.value : item)
		.trim()
		.split(/\s+/)[0];
}

function dropFromList(doc: Document, list: string[], names: string[], dropped: Set<string>) {
	const items = doc.getIn(list);
	if (!isSeq(items)) return;
	const kept = items.items.filter((item) => {
		const name = hookName(item);
		if (!names.includes(name)) return true;
		dropped.add(name);
		return false;
	});
	if (kept.length !== items.items.length) items.items = kept;
}

export function dropDeclaredHooks(projectRoot: string, names: string[]) {
	const file = path.join(projectRoot, PROJECT_BINDING_FILE);
	if (!fs.existsSync(file)) return [];
	const doc: Document = parseDocument(fs.readFileSync(file, 'utf8'));
	if (doc.errors.length > 0) return [];
	const dropped = new Set<string>();
	for (const list of hookLists(doc)) dropFromList(doc, list, names, dropped);
	if (dropped.size > 0) fs.writeFileSync(file, String(doc));
	return [...dropped];
}
