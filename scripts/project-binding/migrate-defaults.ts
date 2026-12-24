import { type Document, isMap, type YAMLMap } from 'yaml';
import { RETIRED_DEFAULTS } from './retired-keys.ts';

export function addMissingDefaults(doc: Document, defaultsMap: YAMLMap, parentPath: string[], changes: string[]) {
	for (const pair of defaultsMap.items) {
		const keyPath = [...parentPath, String((pair.key as { value?: unknown }).value ?? pair.key)];
		if (!doc.hasIn(keyPath)) {
			doc.setIn(keyPath, pair.value);
			changes.push(`added ${keyPath.join('.')}`);
		} else if (isMap(pair.value) && isMap(doc.getIn(keyPath, true))) {
			addMissingDefaults(doc, pair.value, keyPath, changes);
		}
	}
}

export function applyRetiredDefaults(doc: Document, defaults: Document, changes: string[]) {
	for (const { key, previous } of RETIRED_DEFAULTS) {
		const keyPath = key.split('.');
		const current = doc.getIn(keyPath);
		if (typeof current !== 'string' || !previous.includes(current) || !defaults.hasIn(keyPath)) continue;
		doc.setIn(keyPath, defaults.getIn(keyPath, true));
		changes.push(`updated ${key} (previous default)`);
	}
}

export function markReportsToTranslate(doc: Document, changes: string[], from: number) {
	const language = doc.getIn(['reports', 'language']);
	if (typeof language !== 'string' || language === 'en') return;
	const languageName = doc.getIn(['reports', 'language_name']) ?? language;
	for (let index = from; index < changes.length; index++) {
		if (/^(added reports\.|updated reports\.)/.test(changes[index])) changes[index] += ` — to decide: translate it to ${languageName}`;
	}
}
