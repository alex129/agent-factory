import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { matchTemplate, singleSimpleCommand } from './command-template.mjs';
import { projectRoot } from './project-root.mjs';

export const BINDING_RELATIVE_PATH = '.agent-factory/binding.json';

const FILE_WITH_EXTENSION = /\.[A-Za-z0-9]+$/;
const FILE_EXTENSION = /\.[A-Za-z0-9]+$/;
const GLOB_WILDCARD = /[*?]/;

export const bindingUnavailableMessage = `${BINDING_RELATIVE_PATH} is missing or unreadable, so this hook cannot read the project binding; run \`pnpm harness:build\` to generate it.`;

function assertBindingShape(binding) {
	const { environments, tests, ci } = binding ?? {};
	const valid =
		Array.isArray(environments) &&
		Array.isArray(tests?.unit?.files) &&
		typeof tests?.unit?.run_file === 'string' &&
		Array.isArray(tests?.kinds) &&
		typeof tests?.verification?.package_typecheck === 'string' &&
		typeof ci?.lint_files === 'string' &&
		typeof ci?.format_files === 'string';
	if (!valid) throw new Error(`${BINDING_RELATIVE_PATH} does not have the expected shape`);
}

export function loadAgentFactoryBinding(root) {
	const binding = JSON.parse(readFileSync(posix.join(root.replaceAll('\\', '/'), BINDING_RELATIVE_PATH), 'utf8'));
	assertBindingShape(binding);
	return binding;
}

const matchesAny = (path, globs) => globs.some((glob) => posix.matchesGlob(path, glob));

function isKindFile(binding, file) {
	const bases = ['', ...binding.environments.flatMap((environment) => environment.paths)];
	return binding.tests.kinds.some((kind) =>
		bases.some((base) => {
			const candidate = posix.join(base, file);
			return matchesAny(candidate, kind.files) || (kind.dir !== undefined && matchesAny(posix.join(kind.dir, candidate), kind.files));
		}),
	);
}

function unitFileAllowed(binding, captures, file) {
	if (file.endsWith('/') || GLOB_WILDCARD.test(file) || !FILE_EXTENSION.test(posix.basename(file)) || isKindFile(binding, file)) return false;
	return binding.environments.some(
		(environment) =>
			environment.paths.some((path) => matchesAny(posix.join(path, file), binding.tests.unit.files)) &&
			(captures.unit === undefined || environment.unit_projects.includes(captures.unit)),
	);
}

function kindFilesAllowed(kind, files) {
	return files.every((file) => matchesAny(posix.join(kind.dir ?? '', file), kind.files));
}

function kindsFor(binding) {
	return binding.tests.kinds.filter((kind) => kind.captures || kind.in_session);
}

function forms(binding) {
	return [
		binding.tests.unit.run_file,
		binding.tests.verification.package_typecheck,
		...kindsFor(binding).map((kind) => kind.run),
		binding.ci.lint_files,
		binding.ci.format_files,
	];
}

export function allowedFormsMessage(binding, role) {
	return `the ${role} may run only, as a single command with no chaining, pipes, redirects or substitutions:\n${forms(binding)
		.map((form) => `  ${form}`)
		.join('\n')}`;
}

function isAllowed(binding, argv) {
	const unit = matchTemplate(binding.tests.unit.run_file, argv);
	if (unit?.files.length > 0 && unit.files.every((file) => unitFileAllowed(binding, unit, file))) return true;
	if (matchTemplate(binding.tests.verification.package_typecheck, argv)) return true;
	const kindAllowed = kindsFor(binding).some((kind) => {
		const matched = matchTemplate(kind.run, argv);
		return matched?.files.length > 0 && kindFilesAllowed(kind, matched.files);
	});
	if (kindAllowed) return true;
	return [binding.ci.lint_files, binding.ci.format_files].some((template) => {
		const matched = matchTemplate(template, argv);
		return matched?.files.length > 0 && matched.files.every((file) => FILE_WITH_EXTENSION.test(file));
	});
}

export function decideScopedRun(binding, role, command) {
	const argv = singleSimpleCommand(command);
	if (argv !== undefined && isAllowed(binding, argv)) return { allowed: true };
	return {
		allowed: false,
		message: `this is not a scoped run; ${allowedFormsMessage(binding, role)}\n\nCommand rejected: ${command}\n\nScoped checks are feedback, not the gate. The orchestrator runs the full block-level verification once for the whole block. Unscoped runs, directory or glob paths, extra flags, package selectors, the root type check, package test scripts, integration and e2e suites all belong to the orchestrator.`,
	};
}

function run() {
	const payload = JSON.parse(readFileSync(0, 'utf8'));
	let binding;
	try {
		binding = loadAgentFactoryBinding(projectRoot(payload, process.env));
	} catch {
		process.stderr.write(`Blocked: ${bindingUnavailableMessage}\n`);
		process.exitCode = 2;
		return;
	}
	const verdict = decideScopedRun(binding, process.argv[2], payload?.tool_input?.command ?? '');
	if (verdict.allowed) return;
	process.stderr.write(`Blocked: ${verdict.message}\n`);
	process.exitCode = 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) run();
