import { isPlainObject } from '../plain-object.ts';
import { PROJECT_TOKEN } from './constants.ts';
import { bindingError, childPath, itemPath } from './key-paths.ts';
import { leftoverTestKeyProblems } from './leftover-test-keys.ts';
import { retiredKeyHint } from './retired-keys.ts';
import { BINDING_SCHEMA } from './schema.ts';
import type { Schema, SchemaType } from './schema-types.ts';
import type { ProjectBinding } from './types.ts';

const TOML_BREAKING_SEQUENCE = "'''";

const MISSING_KEY_HINTS: Record<string, string | undefined> = {
	'environments[].ui.source': "the environment's UI source folder, e.g. `apps/web/src`; an environment with no UI drops `ui`",
	'reports.templates.doubt': 'add reports.templates.doubt; see the template project.yaml',
};

const HARNESS_DOCS_FIX =
	'add harness.docs (path: .agent-factory/core/, read_in_full: [README.md]) to harness/project.yaml; `agent-factory update` adds it when the harness section is missing';

const TYPE_NAMES: Record<SchemaType, string> = {
	string: 'a string',
	number: 'a number',
	boolean: 'a boolean',
	object: 'a mapping',
	list: 'a list',
	map: 'a mapping',
	'rule-app-rank': 'false or a non-negative integer (the rule-app rank)',
};

type Position = { keyPath: string; strict: boolean };

function hasType(value: unknown, type: SchemaType) {
	if (type === 'list') return Array.isArray(value);
	if (type === 'object' || type === 'map') return isPlainObject(value);
	if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
	if (type === 'rule-app-rank') return value === false || (typeof value === 'number' && Number.isInteger(value) && value >= 0);
	return typeof value === type;
}

function valueProblem(value: unknown, schema: Schema) {
	if (!hasType(value, schema.type)) return `must be ${TYPE_NAMES[schema.type]}`;
	if (schema.nonEmpty === true && String(value).trim() === '') return 'must not be empty';
	return undefined;
}

function hintedProblem(problem: string, hint: string | undefined) {
	return hint === undefined ? problem : `${problem} — ${hint}`;
}

function genericPath(keyPath: string) {
	return keyPath.replace(/\[[^\]]*\]/g, '[]');
}

function reportUnknownKeys(value: object, fields: Record<string, Schema>, keyPath: string, problems: string[]) {
	const unknownKeys = Object.keys(value)
		.filter((key) => !Object.hasOwn(fields, key))
		.sort();
	for (const key of unknownKeys) {
		const unknownPath = childPath(keyPath, key);
		problems.push(bindingError(unknownPath, hintedProblem('is not a known key', retiredKeyHint(genericPath(unknownPath)))).message);
	}
}

function validateFields(value: Record<string, unknown>, fields: Record<string, Schema>, at: Position, problems: string[]) {
	if (at.strict) reportUnknownKeys(value, fields, at.keyPath, problems);
	validateDeclaredFields(value, fields, at, problems);
}

function validateDeclaredFields(value: Record<string, unknown>, fields: Record<string, Schema>, at: Position, problems: string[]) {
	for (const [key, fieldSchema] of Object.entries(fields)) {
		const fieldPath = childPath(at.keyPath, key);
		if (key in value) validateAgainst(value[key], fieldSchema, { keyPath: fieldPath, strict: at.strict }, problems);
		else if (fieldSchema.optional !== true) {
			problems.push(bindingError(fieldPath, hintedProblem('is missing', MISSING_KEY_HINTS[genericPath(fieldPath)])).message);
		}
	}
}

function validateItems(value: unknown, schema: Schema & { of: Schema }, at: Position, problems: string[]) {
	if (schema.type === 'map') {
		for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
			validateAgainst(item, schema.of, { keyPath: childPath(at.keyPath, key), strict: at.strict }, problems);
		}
		return;
	}
	(value as unknown[]).forEach((item, index) => {
		validateAgainst(item, schema.of, { keyPath: itemPath(at.keyPath, item, index, schema.idKey), strict: at.strict }, problems);
	});
	if (schema.uniqueIds === true) reportRepeatedIds(value as unknown[], at.keyPath, problems);
}

function reportRepeatedIds(items: unknown[], keyPath: string, problems: string[]) {
	const ids = items.flatMap((item) => (isPlainObject(item) ? [item.id] : []));
	const repeated = new Set(ids.filter((id, index) => ids.indexOf(id) !== index));
	for (const id of repeated) problems.push(bindingError(keyPath, `declares the id "${id}" twice`).message);
}

function validateAgainst(value: unknown, schema: Schema, at: Position, problems: string[]) {
	const problem = valueProblem(value, schema);
	if (problem !== undefined) {
		problems.push(bindingError(at.keyPath, problem).message);
		return;
	}
	const inside = { keyPath: at.keyPath, strict: at.strict || schema.strict === true };
	const fields = schema.variant?.(value as Record<string, unknown>) ?? schema.fields;
	if (fields !== undefined) validateFields(value as Record<string, unknown>, fields, inside, problems);
	const { of } = schema;
	if (of !== undefined) validateItems(value, { ...schema, of }, inside, problems);
}

function childEntries(value: unknown, keyPath: string): [unknown, string][] {
	if (Array.isArray(value)) return value.map((item, index) => [item, itemPath(keyPath, item, index, 'id')]);
	if (isPlainObject(value)) return Object.entries(value).map(([key, child]) => [child, childPath(keyPath, key)]);
	return [];
}

function assertNoTomlBreakingValue(value: unknown, keyPath: string) {
	if (typeof value === 'string' && value.includes(TOML_BREAKING_SEQUENCE)) {
		throw bindingError(keyPath, `contains ${TOML_BREAKING_SEQUENCE}, which would break a Codex TOML output`);
	}
	for (const [child, path] of childEntries(value, keyPath)) assertNoTomlBreakingValue(child, path);
}

function lacksHarnessDocs(binding: Record<string, unknown>) {
	const partial = binding as { harness?: unknown; tests?: { verification?: { harness?: unknown } } };
	return partial.tests?.verification?.harness !== undefined && partial.harness === undefined;
}

export function validateProjectBinding(binding: unknown): asserts binding is ProjectBinding {
	if (!isPlainObject(binding)) throw bindingError('the binding', 'must be a mapping');
	const problems: string[] = [];
	validateAgainst(binding, BINDING_SCHEMA, { keyPath: '', strict: false }, problems);
	problems.push(...leftoverTestKeyProblems(binding));
	const fixes: string[] = [];
	if (lacksHarnessDocs(binding)) {
		problems.push(bindingError('harness.docs', 'is missing, required when tests.verification.harness is set').message);
		fixes.push(HARNESS_DOCS_FIX);
	}
	if (problems.length > 0) {
		const error: Error & { fix?: string } = new Error(problems.join('\n'));
		if (fixes.length > 0) error.fix = fixes.join('\n');
		throw error;
	}
	assertNoTomlBreakingValue(binding, '');
}

export function holdsReference(value: unknown) {
	return typeof value === 'string' && new RegExp(PROJECT_TOKEN.source).test(value);
}
