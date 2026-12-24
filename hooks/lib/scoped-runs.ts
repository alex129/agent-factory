import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { type Captures, matchTemplate, singleSimpleCommand } from './command-template.ts';

export const BINDING_RELATIVE_PATH = '.agent-factory/binding.json';

const FILE_WITH_EXTENSION = /\.[A-Za-z0-9]+$/;
const GLOB_WILDCARD = /[*?]/;

export const bindingUnavailableMessage = `${BINDING_RELATIVE_PATH} is missing or unreadable, so this hook cannot read the project binding; run \`pnpm harness:build\` to generate it.`;

type Kind = { run: string; files: string[]; dir?: string; captures?: unknown; in_session?: unknown; checks?: string[] };

type Unit = { files: string[]; run_file: string; unit_projects?: string[] };

type Environment = { paths: string[]; unit?: Unit; checks?: string[] };

export type Binding = {
	environments: Environment[];
	tests: { kinds: Kind[]; verification: { package_typecheck: string } };
	ci: { lint_files: string; format_files: string; base_branch?: string; main_branch?: string };
	harness_checks?: string[];
	conventions?: { sources?: string[]; generated?: string[] };
};

function assertBindingShape(binding: Binding | null | undefined) {
	const { environments, tests, ci } = binding ?? ({} as Binding);
	const valid =
		Array.isArray(environments) &&
		Array.isArray(tests?.kinds) &&
		typeof tests?.verification?.package_typecheck === 'string' &&
		typeof ci?.lint_files === 'string' &&
		typeof ci?.format_files === 'string';
	if (!valid) throw new Error(`${BINDING_RELATIVE_PATH} does not have the expected shape`);
}

export function loadAgentFactoryBinding(root: string): Binding {
	const binding = JSON.parse(readFileSync(posix.join(root.replaceAll('\\', '/'), BINDING_RELATIVE_PATH), 'utf8'));
	assertBindingShape(binding);
	return binding;
}

const matchesAny = (path: string, globs: string[]) => globs.some((glob) => posix.matchesGlob(path, glob));

function isKindFile(binding: Binding, file: string) {
	const bases = ['', ...binding.environments.flatMap((environment) => environment.paths)];
	return binding.tests.kinds.some((kind) =>
		bases.some((base) => {
			const candidate = posix.join(base, file);
			return matchesAny(candidate, kind.files) || (kind.dir !== undefined && matchesAny(posix.join(kind.dir, candidate), kind.files));
		}),
	);
}

function unitFileAllowed(binding: Binding, { paths, unit }: Environment & { unit: Unit }, captures: Captures, file: string) {
	if (file.endsWith('/') || GLOB_WILDCARD.test(file) || !FILE_WITH_EXTENSION.test(posix.basename(file)) || isKindFile(binding, file)) return false;
	return (
		paths.some((path) => matchesAny(posix.join(path, file), unit.files)) &&
		(captures.unit === undefined || (unit.unit_projects ?? []).includes(captures.unit as string))
	);
}

const hasUnit = (environment: Environment): environment is Environment & { unit: Unit } => environment.unit !== undefined;

export function unitRunFiles(binding: Partial<Binding> | undefined): string[] {
	const runs = (binding?.environments ?? []).filter(hasUnit).map((environment) => environment.unit.run_file);
	return [...new Set(runs)].filter((run) => typeof run === 'string');
}

function unitRunAllowed(binding: Binding, argv: string[]) {
	return binding.environments.filter(hasUnit).some((environment) => {
		const matched = matchTemplate(environment.unit.run_file, argv);
		return matched !== undefined && matched.files.length > 0 && matched.files.every((file) => unitFileAllowed(binding, environment, matched, file));
	});
}

function kindFilesAllowed(kind: Kind, files: string[]) {
	return files.every((file) => matchesAny(posix.join(kind.dir ?? '', file), kind.files));
}

function kindsFor(binding: Binding) {
	return binding.tests.kinds.filter((kind) => kind.captures || kind.in_session);
}

function forms(binding: Binding) {
	return [
		...unitRunFiles(binding),
		binding.tests.verification.package_typecheck,
		...kindsFor(binding).map((kind) => kind.run),
		binding.ci.lint_files,
		binding.ci.format_files,
	];
}

export function allowedFormsMessage(binding: Binding, role: string) {
	return `the ${role} may run only, as a single command with no chaining, pipes, redirects or substitutions:\n${forms(binding)
		.map((form) => `  ${form}`)
		.join('\n')}`;
}

function isAllowed(binding: Binding, argv: string[]) {
	if (unitRunAllowed(binding, argv)) return true;
	if (matchTemplate(binding.tests.verification.package_typecheck, argv)) return true;
	const kindAllowed = kindsFor(binding).some((kind) => {
		const matched = matchTemplate(kind.run, argv);
		return matched !== undefined && matched.files.length > 0 && kindFilesAllowed(kind, matched.files);
	});
	if (kindAllowed) return true;
	return [binding.ci.lint_files, binding.ci.format_files].some((template) => {
		const matched = matchTemplate(template, argv);
		return matched !== undefined && matched.files.length > 0 && matched.files.every((file) => FILE_WITH_EXTENSION.test(file));
	});
}

export function decideScopedRun(binding: Binding, role: string, command: string): { allowed: boolean; message?: string } {
	const argv = singleSimpleCommand(command);
	if (argv !== undefined && isAllowed(binding, argv)) return { allowed: true };
	return {
		allowed: false,
		message: `this is not a scoped run; ${allowedFormsMessage(binding, role)}\n\nCommand rejected: ${command}\n\nScoped checks are feedback, not the gate. The orchestrator runs the full block-level verification once for the whole block. Unscoped runs, directory or glob paths, extra flags, package selectors, the root type check, package test scripts, the suites of the test kinds all belong to the orchestrator.`,
	};
}
