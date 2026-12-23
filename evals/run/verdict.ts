import type { Judge } from './types.ts';

interface Schema {
	properties: Record<string, unknown>;
}

function isCriterion(criterion: unknown) {
	if (criterion === null || typeof criterion !== 'object') return false;
	const { pass, reason } = criterion as Record<string, unknown>;
	return Object.keys(criterion).sort().join() === 'pass,reason' && typeof pass === 'boolean' && typeof reason === 'string';
}

export function criteriaMatch(value: unknown, schema: Schema): value is Judge['criteria'] {
	const ids = Object.keys(schema.properties);
	if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
	if (Object.keys(value).length !== ids.length || !ids.every((id) => id in value)) return false;
	return ids.every((id) => isCriterion((value as Record<string, unknown>)[id]));
}
