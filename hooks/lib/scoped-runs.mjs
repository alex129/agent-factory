import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { projectRoot } from './project-root.mjs';
import { segments, withoutHeredocs, words } from './shell-unwrap.mjs';

export const BINDING_RELATIVE_PATH = '.agent-factory/binding.json';

const IMPLEMENTER = 'implementer';
const FILE_PLACEHOLDER = '<file>';
const FILES_PLACEHOLDER = '<file>…';
const FILE_LIST_FORM = '<file> <file> …';
const PLACEHOLDER = /(<[^>]+>)/;
const FILE_WORD = /^[A-Za-z0-9_@][A-Za-z0-9_@/.+()[\]-]*$/;
const FILE_WITH_EXTENSION = /\.[A-Za-z0-9]+$/;
const CAPTURES = {
	'<pkg>': '(?<pkg>[A-Za-z0-9@][A-Za-z0-9@_/-]*(?:\\.[A-Za-z0-9@_/-]+)*)',
	'<unit project>': '(?<unit>[A-Za-z0-9_.-]+)',
	'<title>': '(?<title>[A-Za-z0-9 _.,:+/@#-]+)',
};
const FILE_EXTENSION = /\.[A-Za-z0-9]+$/;
const GLOB_WILDCARD = /[*?]/;
const QUOTED_TEXT = /'[^']*'|"(?:\\.|[^"\\])*"/g;
const UNQUOTED_GLOB = /[*?[\]{}~&;|<>`$()]/;
const ESCAPABLE = /[.*+?^${}()|[\]\\]/g;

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

function readWord(text, start, closer) {
	let word = '';
	let i = start;
	while (i < text.length && !/\s/.test(text[i]) && text[i] !== closer) {
		if (text[i] === '<') {
			const end = text.indexOf('>', i);
			word += text.slice(i, end + 1);
			i = end + 1;
			continue;
		}
		if (text[i] !== "'") word += text[i];
		i++;
	}
	return { word, next: i };
}

function parseElements(text, start, closer) {
	const elements = [];
	let i = start;
	while (i < text.length) {
		if (/\s/.test(text[i])) {
			i++;
			continue;
		}
		if (text[i] === closer) return { elements, next: i + 1 };
		if (text[i] === '[') {
			const inner = parseElements(text, i + 1, ']');
			elements.push({ optional: inner.elements });
			i = inner.next;
			continue;
		}
		const { word, next } = readWord(text, i, closer);
		elements.push(word === FILE_PLACEHOLDER || word === FILES_PLACEHOLDER ? { files: true } : { pattern: wordPattern(word) });
		i = next;
	}
	return { elements, next: i };
}

function wordPattern(word) {
	const source = word
		.split(PLACEHOLDER)
		.map((part) => CAPTURES[part] ?? part.replace(ESCAPABLE, '\\$&'))
		.join('');
	return new RegExp(`^${source}$`);
}

const parseTemplate = (template) => parseElements(template.replace(FILE_LIST_FORM, FILES_PLACEHOLDER), 0, undefined).elements;

const isFileWord = (word) => FILE_WORD.test(word) && !word.split('/').includes('..');

function matchFrom(elements, argv, position, captures) {
	if (elements.length === 0) return position === argv.length ? captures : undefined;
	const [element, ...rest] = elements;
	if (element.optional) return matchFrom([...element.optional, ...rest], argv, position, captures) ?? matchFrom(rest, argv, position, captures);
	if (element.files) {
		let end = position;
		while (end < argv.length && isFileWord(argv[end])) end++;
		for (let stop = end; stop > position; stop--) {
			const found = matchFrom(rest, argv, stop, { ...captures, files: argv.slice(position, stop) });
			if (found) return found;
		}
		return undefined;
	}
	const matched = position < argv.length ? element.pattern.exec(argv[position]) : null;
	return matched ? matchFrom(rest, argv, position + 1, { ...captures, ...matched.groups }) : undefined;
}

const matchTemplate = (template, argv) => matchFrom(parseTemplate(template), argv, 0, { files: [] });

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

function kindsFor(binding, role) {
	return binding.tests.kinds.filter((kind) => kind.captures || (role !== IMPLEMENTER && kind.in_session));
}

function forms(binding, role) {
	const checks = role === IMPLEMENTER ? [] : [binding.ci.lint_files];
	return [
		binding.tests.unit.run_file,
		binding.tests.verification.package_typecheck,
		...kindsFor(binding, role).map((kind) => kind.run),
		...checks,
		binding.ci.format_files,
	];
}

export function allowedFormsMessage(binding, role) {
	return `the ${role} may run only, as a single command with no chaining, pipes, redirects or substitutions:\n${forms(binding, role)
		.map((form) => `  ${form}`)
		.join('\n')}`;
}

function isAllowed(binding, role, argv) {
	const unit = matchTemplate(binding.tests.unit.run_file, argv);
	if (unit?.files.length > 0 && unit.files.every((file) => unitFileAllowed(binding, unit, file))) return true;
	if (matchTemplate(binding.tests.verification.package_typecheck, argv)) return true;
	const kindAllowed = kindsFor(binding, role).some((kind) => {
		const matched = matchTemplate(kind.run, argv);
		return matched?.files.length > 0 && kindFilesAllowed(kind, matched.files);
	});
	if (kindAllowed) return true;
	const fileChecks = role === IMPLEMENTER ? [binding.ci.format_files] : [binding.ci.lint_files, binding.ci.format_files];
	return fileChecks.some((template) => {
		const matched = matchTemplate(template, argv);
		return matched?.files.length > 0 && matched.files.every((file) => FILE_WITH_EXTENSION.test(file));
	});
}

function singleSimpleCommand(command) {
	if (UNQUOTED_GLOB.test(command.replace(QUOTED_TEXT, ''))) return undefined;
	const parts = segments(withoutHeredocs(command));
	return parts.length === 1 ? words(parts[0]) : undefined;
}

export function decideScopedRun(binding, role, command) {
	const argv = singleSimpleCommand(command);
	if (argv !== undefined && isAllowed(binding, role, argv)) return { allowed: true };
	return {
		allowed: false,
		message: `this is not a scoped run; ${allowedFormsMessage(binding, role)}\n\nCommand rejected: ${command}\n\nScoped checks are feedback, not the gate. The leader runs the full block-level verification once for the whole block. Unscoped runs, directory or glob paths, extra flags, package selectors, the root type check, package test scripts, integration and e2e suites all belong to the leader.`,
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
