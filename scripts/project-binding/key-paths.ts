import { PROJECT_BINDING_FILE } from '../binding-text-reader.ts';
import { isPlainObject } from '../plain-object.ts';

export function bindingError(keyPath: string, problem: string) {
	return new Error(`${PROJECT_BINDING_FILE}: ${keyPath} ${problem}`);
}

export function hintedProblem(problem: string, hint: string | undefined) {
	return hint === undefined ? problem : `${problem} — ${hint}`;
}

export function childPath(parent: string, key: string) {
	return parent === '' ? key : `${parent}.${key}`;
}

export function itemPath(parent: string, item: unknown, index: number, idKey?: string) {
	const id = idKey !== undefined && isPlainObject(item) && typeof item[idKey] === 'string' ? item[idKey] : String(index);
	return `${parent}[${id}]`;
}
