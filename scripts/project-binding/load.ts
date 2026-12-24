import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYamlText } from 'yaml';
import { repositoryRoot } from '../../hooks/lib/project-root.ts';
import { PROJECT_BINDING_FILE } from '../binding-text-reader.ts';
import { isPlainObject } from '../plain-object.ts';
import { bindingError } from './key-paths.ts';
import { assertLiteralValues, resolveBindingReferences } from './references.ts';
import type { ProjectBinding } from './types.ts';
import { validateProjectBinding } from './validate.ts';

export function parseProjectBinding(text: string): ProjectBinding {
	const raw: unknown = parseYamlText(text);
	if (!isPlainObject(raw)) throw bindingError('the binding', 'must be a mapping');
	assertLiteralValues(raw);
	const binding: unknown = resolveBindingReferences(raw);
	validateProjectBinding(binding);
	return binding;
}

export function harnessCommandWithoutTest({ harness, harness_test: test }: { harness?: string; harness_test?: string }) {
	const suffix = ` && ${test}`;
	return test !== undefined && harness?.endsWith(suffix) ? harness.slice(0, -suffix.length) : undefined;
}

export function loadProjectBinding(repoRoot: string) {
	const file = path.join(repoRoot, PROJECT_BINDING_FILE);
	if (!fs.existsSync(file)) throw new Error(`${PROJECT_BINDING_FILE} does not exist under ${repoRoot}`);
	const text = fs.readFileSync(file, 'utf8');
	try {
		parseYamlText(text);
	} catch (error) {
		throw new Error(`${PROJECT_BINDING_FILE}: ${(error as Error).message}`);
	}
	return parseProjectBinding(text);
}

const repositoryBindingCache = new Map<string, ProjectBinding>();

export function loadRepositoryBinding() {
	const root = repositoryRoot(process.cwd());
	const binding = repositoryBindingCache.get(root) ?? loadProjectBinding(root);
	repositoryBindingCache.set(root, binding);
	return binding;
}

export function environmentsByTasksRank<T extends { tasks_rank: number }>(binding: { environments: T[] }) {
	return [...binding.environments].sort((first, second) => first.tasks_rank - second.tasks_rank);
}
