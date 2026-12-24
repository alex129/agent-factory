import { type Document, isMap, type YAMLMap } from 'yaml';
import { isPlainObject } from '../plain-object.ts';
import { plainValueOf } from './yaml-nodes.ts';

const RETIRED_ROLES = ['implementer', 'test-writer'];
const MERGED_ROLE = 'developer';
const RENAMED_ROLE = { from: 'leader', to: 'orchestrator' };
const ROLE_SECTIONS = [
	{ path: ['role_skills'], batches: false },
	{ path: ['role_batch_skills'], batches: true },
	{ path: ['hooks', 'roles'], batches: false },
];

type BatchLists = Record<string, unknown[]>;

type Lists = unknown[] | BatchLists;

type Section = { map: YAMLMap; label: string; batches: boolean };

const mergedList = (first: unknown[], second: unknown[]) => [...new Set([...first, ...second])];

function mergedRole(current: Lists, incoming: Lists) {
	if (Array.isArray(current) && Array.isArray(incoming)) return mergedList(current, incoming);
	const merged: BatchLists = { ...(current as BatchLists) };
	for (const [batch, list] of Object.entries(incoming as BatchLists)) merged[batch] = mergedList(merged[batch] ?? [], list);
	return merged;
}

function isWellShaped(value: unknown, batches: boolean): value is Lists {
	return batches ? isPlainObject(value) && Object.values(value).every(Array.isArray) : Array.isArray(value);
}

function migrateRenamedRole({ map, label }: Section, changes: string[]) {
	if (!map.has(RENAMED_ROLE.from)) return false;
	if (map.has(RENAMED_ROLE.to)) {
		const oldValue = plainValueOf(map.get(RENAMED_ROLE.from, true));
		map.delete(RENAMED_ROLE.from);
		changes.push(`removed ${label}.${RENAMED_ROLE.from} (${RENAMED_ROLE.to} already set; its value was ${JSON.stringify(oldValue)})`);
	} else {
		map.set(RENAMED_ROLE.to, map.get(RENAMED_ROLE.from));
		map.delete(RENAMED_ROLE.from);
		changes.push(`moved ${label}.${RENAMED_ROLE.from} -> ${label}.${RENAMED_ROLE.to}`);
	}
	return true;
}

function mergedRoleOf({ map, batches }: Section): unknown {
	if (map.has(MERGED_ROLE)) return plainValueOf(map.get(MERGED_ROLE, true));
	return batches ? {} : [];
}

function mergeRetiredRole(doc: Document, section: Section, retired: string, changes: string[]) {
	const { map, label, batches } = section;
	if (!map.has(retired)) return false;
	const incoming: unknown = plainValueOf(map.get(retired, true));
	const current = mergedRoleOf(section);
	if (!isWellShaped(incoming, batches) || !isWellShaped(current, batches)) return false;
	map.set(MERGED_ROLE, doc.createNode(mergedRole(current, incoming)));
	map.delete(retired);
	changes.push(`moved ${label}.${retired} -> ${label}.${MERGED_ROLE}`);
	return true;
}

function migrateSection(doc: Document, section: Section, changes: string[]) {
	let modified = migrateRenamedRole(section, changes);
	for (const retired of RETIRED_ROLES) modified = mergeRetiredRole(doc, section, retired, changes) || modified;
	return modified;
}

export function migrateRoleKeys(doc: Document, changes: string[]) {
	let modified = false;
	for (const { path: sectionPath, batches } of ROLE_SECTIONS) {
		const map = doc.getIn(sectionPath);
		if (!isMap(map)) continue;
		modified = migrateSection(doc, { map, label: sectionPath.join('.'), batches }, changes) || modified;
	}
	return modified;
}
