import { isPlainObject } from '../plain-object.ts';
import { PROJECT_TOKEN } from './constants.ts';
import { bindingError, childPath, itemPath } from './key-paths.ts';
import { resolveProjectKey } from './project-keys.ts';
import { holdsReference } from './validate.ts';

const LITERAL_ENVIRONMENT_FIELDS = ['id', 'label', 'tasks_rank'];
const LITERAL_TELEMETRY_FIELDS = ['receiver_id', 'events_log'];
const LITERAL_ONLY_PROBLEM = 'must be a literal value, not a {{project:…}} reference: a dependency-free reader reads it';

type Resolution = { binding: unknown; chain: string[] };

function environmentsIn(binding: Record<string, unknown>) {
	const environments = Array.isArray(binding.environments) ? binding.environments : [];
	return environments.map((environment: unknown, index) => ({
		record: isPlainObject(environment) ? environment : {},
		path: itemPath('environments', environment, index, 'id'),
	}));
}

function literalValuesOf(binding: Record<string, unknown>): [string, unknown][] {
	const environments = environmentsIn(binding);
	const telemetry = isPlainObject(binding.telemetry) ? binding.telemetry : {};
	return [
		...environments.flatMap(({ record, path }) => LITERAL_ENVIRONMENT_FIELDS.map((field): [string, unknown] => [`${path}.${field}`, record[field]])),
		...environments.flatMap(({ record, path }) =>
			(Array.isArray(record.paths) ? record.paths : []).map((value: unknown, index): [string, unknown] => [`${path}.paths[${index}]`, value]),
		),
		...LITERAL_TELEMETRY_FIELDS.map((field): [string, unknown] => [`telemetry.${field}`, telemetry[field]]),
	];
}

export function assertLiteralValues(binding: Record<string, unknown>) {
	for (const [keyPath, value] of literalValuesOf(binding)) {
		if (holdsReference(value)) throw bindingError(keyPath, LITERAL_ONLY_PROBLEM);
	}
}

function referencedText(resolution: Resolution, token: string, dottedKey: string, keyPath: string): string {
	const { binding, chain } = resolution;
	if (chain.includes(dottedKey)) throw bindingError(keyPath, `references ${token} in a cycle: ${[...chain, dottedKey].join(' → ')}`);
	let target: string;
	try {
		target = resolveProjectKey(binding, dottedKey);
	} catch (error) {
		throw bindingError(keyPath, `cannot resolve ${token}: ${(error as Error).message}`);
	}
	chain.push(dottedKey);
	const resolved = resolveText(resolution, target, dottedKey);
	chain.pop();
	return resolved;
}

function resolveText(resolution: Resolution, text: string, keyPath: string): string {
	return text.replace(PROJECT_TOKEN, (token, dottedKey) => referencedText(resolution, token, dottedKey, keyPath));
}

function resolveValue(resolution: Resolution, value: unknown, keyPath: string): unknown {
	if (typeof value === 'string') return resolveText(resolution, value, keyPath);
	if (Array.isArray(value)) return value.map((item, index) => resolveValue(resolution, item, itemPath(keyPath, item, index, 'id')));
	if (isPlainObject(value)) {
		return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, resolveValue(resolution, child, childPath(keyPath, key))]));
	}
	return value;
}

export function resolveBindingReferences<T>(binding: T): T {
	return resolveValue({ binding, chain: [] }, binding, '') as T;
}
