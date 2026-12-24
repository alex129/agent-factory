import { isPlainObject } from '../plain-object.ts';

const LIST_SEPARATOR = ', ';

export class MissingProjectKeyError extends Error {
	key: string;

	constructor(key: string) {
		super(`unknown project key "${key}"`);
		this.key = key;
	}
}

function isScalar(value: unknown) {
	return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

function isEntryList(value: unknown): value is Record<string, unknown>[] {
	return Array.isArray(value) && value.every((item) => isPlainObject(item) && typeof item.id === 'string');
}

export function childOf(value: unknown, segment: string): { found: true; child: unknown } | { found: false } {
	if (isPlainObject(value) && segment in value) return { found: true, child: value[segment] };
	if (isEntryList(value)) {
		const entry = value.find((item) => item.id === segment);
		if (entry !== undefined) return { found: true, child: entry };
	}
	return { found: false };
}

export function resolveProjectKey(binding: unknown, dottedKey: string): string {
	let value = binding;
	for (const segment of dottedKey.split('.')) {
		const step = childOf(value, segment);
		if (!step.found) throw new MissingProjectKeyError(dottedKey);
		value = step.child;
	}
	if (isScalar(value)) return String(value);
	if (Array.isArray(value) && value.every(isScalar)) return value.map(String).join(LIST_SEPARATOR);
	throw new Error(`project key "${dottedKey}" is not a scalar or a list of scalars`);
}
