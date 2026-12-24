import { isPlainObject } from '../plain-object.ts';
import { PROJECT_TOKEN } from './constants.ts';
import { childOf, MissingProjectKeyError, resolveProjectKey } from './project-keys.ts';
import { retiredKeyHint } from './retired-keys.ts';
import { type TestedEnvironment, testKinds } from './test-declarations.ts';
import { BINDING_SCHEMA } from './schema.ts';
import type { Schema } from './schema-types.ts';
import { indentBlock, leadingWhitespace } from './tokens.ts';

const PROJECT_BLOCK_LINE = /^\{\{project-block:(.*)\}\}$/;
const PROJECT_IF_LINE = /^(\s*)\{\{project-if:([^}]*)\}\} (.*)$/;
const PROJECT_UNLESS_LINE = /^(\s*)\{\{project-unless:([^}]*)\}\} (.*)$/;

export type BlockRenderers<T> = Record<string, (binding: T) => string>;

type Guard = { binding: unknown; file: string; tokenName: string };

function schemaAllowsPath(schema: Schema, segments: string[]) {
	let current: Schema | undefined = schema;
	return segments.every((segment) => {
		if (current?.fields !== undefined) {
			if (!Object.hasOwn(current.fields, segment)) return false;
			current = current.fields[segment];
			return true;
		}
		if (current?.of !== undefined) {
			current = current.of;
			return true;
		}
		return current?.type === 'object';
	});
}

function isNonEmpty(value: unknown) {
	if (typeof value === 'string' || Array.isArray(value)) return value.length > 0;
	if (isPlainObject(value)) return Object.keys(value).length > 0;
	return true;
}

function unknownProjectKey({ file, tokenName }: Guard, dottedKey: string) {
	const hint = retiredKeyHint(dottedKey);
	return new Error(`${file}: unknown project key {{${tokenName}:${dottedKey}}}${hint === undefined ? '' : ` (${hint})`}`);
}

const DERIVED_KEYS: Record<string, (binding: { environments: TestedEnvironment[] }) => unknown> = { test_kinds: testKinds };

function projectKeyIsFilled(guard: Guard, dottedKey: string) {
	const derived = DERIVED_KEYS[dottedKey];
	if (derived !== undefined) return isNonEmpty(derived(guard.binding as { environments: TestedEnvironment[] }));
	let value = guard.binding;
	for (const segment of dottedKey.split('.')) {
		const step = childOf(value, segment);
		if (!step.found) {
			const retired = retiredKeyHint(dottedKey) !== undefined;
			if (retired || !schemaAllowsPath(BINDING_SCHEMA, dottedKey.split('.'))) throw unknownProjectKey(guard, dottedKey);
			return false;
		}
		value = step.child;
	}
	return value !== 'none' && isNonEmpty(value);
}

type ConditionalLine = { kept: boolean; indent: string; rest: string };

function guardedLine(line: string, binding: unknown, file: string): ConditionalLine | null {
	const conditional = line.match(PROJECT_IF_LINE);
	if (conditional !== null) {
		const [, indent, dottedKey, rest] = conditional;
		return { kept: projectKeyIsFilled({ binding, file, tokenName: 'project-if' }, dottedKey), indent, rest };
	}
	const negated = line.match(PROJECT_UNLESS_LINE);
	if (negated !== null) {
		const [, indent, dottedKey, rest] = negated;
		return { kept: !projectKeyIsFilled({ binding, file, tokenName: 'project-unless' }, dottedKey), indent, rest };
	}
	return null;
}

function conditionalLine(line: string, binding: unknown, file: string): ConditionalLine | null {
	const outer = guardedLine(line, binding, file);
	if (outer === null || !outer.kept) return outer;
	const inner = conditionalLine(outer.rest, binding, file);
	return inner === null ? outer : { ...inner, indent: outer.indent };
}

export function renderProjectBlocks<T>(text: string, binding: T, blockRenderers: BlockRenderers<T>, file: string) {
	return text
		.split('\n')
		.flatMap((line) => {
			const conditional = conditionalLine(line, binding, file);
			if (conditional !== null) return conditional.kept ? [`${conditional.indent}${conditional.rest}`] : [];
			const match = line.trim().match(PROJECT_BLOCK_LINE);
			if (match === null) return [line];
			const name = match[1];
			if (!Object.hasOwn(blockRenderers, name)) throw new Error(`${file}: unknown project block {{project-block:${name}}}`);
			return [indentBlock(blockRenderers[name](binding), leadingWhitespace(line))];
		})
		.join('\n');
}

function missingKeyOf(read: () => unknown, token: string, file: string) {
	try {
		read();
		return [];
	} catch (error) {
		if (error instanceof MissingProjectKeyError) return [error.key];
		throw new Error(`${file}: cannot resolve ${token}: ${(error as Error).message}`);
	}
}

function keptLines(text: string, binding: unknown, file: string) {
	return text.split('\n').flatMap((line) => {
		const conditional = conditionalLine(line, binding, file);
		if (conditional === null) return [line];
		return conditional.kept ? [conditional.rest] : [];
	});
}

export function findMissingProjectKeys<T>(text: string, binding: T, file: string, blockRenderers: BlockRenderers<T> = {}) {
	const lines = keptLines(text, binding, file);
	const tokenKeys = lines.flatMap((line) => [...line.matchAll(PROJECT_TOKEN)].map((match) => match[1]));
	const blockKeys = lines.flatMap((line) => {
		const name = line.trim().match(PROJECT_BLOCK_LINE)?.[1];
		return name !== undefined && Object.hasOwn(blockRenderers, name)
			? missingKeyOf(() => blockRenderers[name](binding), `{{project-block:${name}}}`, file)
			: [];
	});
	const keys = [...tokenKeys.flatMap((key) => missingKeyOf(() => resolveProjectKey(binding, key), `{{project:${key}}}`, file)), ...blockKeys];
	return [...new Set(keys)].map((key) => ({ file, key }));
}
