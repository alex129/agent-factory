import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, isAbsolute, join, posix, relative, resolve, sep } from 'node:path';
import { projectRoot } from './project-root.mjs';
import { bindingUnavailableMessage, loadAgentFactoryBinding } from './scoped-runs.mjs';
import { baseName, expand, positionals } from './shell-unwrap.mjs';
import { isNonEmptyString, readings, realPath, UNRESOLVED_TARGET, writeTargets } from './write-targets.mjs';

const METRICS_FILE = '.agent-runs/metrics_none.md';
const RUN_STATE_SCRIPT = 'run-state.mjs';
const ENGINE_SCRIPT = 'orchestrate.mjs';
const DEVELOPER_OPS = { [RUN_STATE_SCRIPT]: 'reply', [ENGINE_SCRIPT]: 'red' };
const CONVENTIONS_LINE = /^conventions (.*)$/m;
const ISSUE_LINE = /^issue (.*)$/m;
const SETUP_ISSUE = 'setup';
const RUN_RECORD_WRITE =
	'only the orchestrator, the `red` op of orchestrate.mjs and the `reply` op of run-state.mjs write the run record; report what you need recorded under Issues instead.';
const GENERATED_WRITE =
	'generated copies and the project binding are never written by an implementation, only by the setup run when its record lists them; report it under Issues instead.';
const CONVENTION_WRITE =
	'an implementation never changes the project conventions without the issue granting it with `Convention changes:`; report it under Issues instead.';

const GLOB_CHARACTER = /[*?[{]/;
const PATHSPEC_MAGIC = /[*?[{]|(?<=^|\/):/;

const stripSlash = (path) => path.replace(/\/+$/, '');
const isPattern = (path, pathspec) => (pathspec ? PATHSPEC_MAGIC : GLOB_CHARACTER).test(path);

function covers(entries, path) {
	return entries.some((entry) => path === entry || path.startsWith(`${entry}/`));
}

function runRecord(root) {
	const file = join(root, METRICS_FILE);
	const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
	const line = CONVENTIONS_LINE.exec(text)?.[1] ?? '';
	return {
		issue: ISSUE_LINE.exec(text)?.[1]?.trim(),
		allowed: line
			.split(',')
			.map((entry) => stripSlash(entry.trim()))
			.filter(isNonEmptyString),
	};
}

function relativePath(root, reading) {
	const fromRoot = relative(root, realPath(reading));
	return fromRoot.startsWith('..') || isAbsolute(fromRoot) ? undefined : fromRoot.split(sep).join('/');
}

function reasonFor(path, { sources, generated, allowed, issue }) {
	if (path === METRICS_FILE) return RUN_RECORD_WRITE;
	if (covers(generated, path) && !(issue === SETUP_ISSUE && covers(allowed, path))) return GENERATED_WRITE;
	return covers(sources, path) && !covers(allowed, path) ? CONVENTION_WRITE : undefined;
}

function reasonWithin(directory, context) {
	const inside = (entry) => directory === '' || entry.startsWith(`${directory}/`);
	return [METRICS_FILE, ...context.sources, ...context.generated]
		.filter(inside)
		.map((entry) => reasonFor(entry, context))
		.find((reason) => reason !== undefined);
}

function isDirectory(path) {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
}

function reasonForPattern(pattern, { pathspec, wholeDirectory }, context) {
	const index = pattern.search(pathspec ? PATHSPEC_MAGIC : GLOB_CHARACTER);
	const prefix = pattern.slice(0, index);
	const inside = (entry) => pattern.startsWith(`${entry}/`);
	const pathspecMatches = (entry) => entry.startsWith(prefix) || inside(entry);
	const shellMatches = (entry) => {
		const candidates = wholeDirectory ? [entry, ...ancestors(entry)] : [entry];
		return inside(entry) || candidates.some((candidate) => posix.matchesGlob(candidate, pattern));
	};
	return [METRICS_FILE, ...context.sources, ...context.generated]
		.filter(pathspec ? pathspecMatches : shellMatches)
		.map((entry) => reasonFor(entry, context))
		.find((reason) => reason !== undefined);
}

function ancestors(entry) {
	const parts = entry.split('/').slice(0, -1);
	return parts.map((_, position) => parts.slice(0, position + 1).join('/'));
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
function reasonForTarget(target, reading, cwd, context) {
	const fromRoot = relativePath(context.root, reading);
	if (fromRoot === undefined) return undefined;
	const hasPattern = isPattern(fromRoot, target.pathspec);
	if (target.sources === undefined) {
		if (hasPattern) return reasonForPattern(fromRoot, target, context);
		return reasonFor(fromRoot, context) ?? (target.wholeDirectory ? reasonWithin(fromRoot, context) : undefined);
	}
	if (hasPattern) return reasonForPattern(fromRoot, { wholeDirectory: true }, context);
	if (target.parents)
		return target.sources
			.map((source) => reasonForSource(target, source, join(reading, source), cwd, context))
			.find((reason) => reason !== undefined);
	if (target.noTargetDirectory) {
		const contained = target.recursive || target.sources.some((source) => isSourceDirectory(source, target.directories, cwd));
		return reasonFor(fromRoot, context) ?? (contained ? reasonWithin(fromRoot, context) : undefined);
	}
	if (!target.directory && !isDirectory(reading)) {
		return reasonFor(fromRoot, context) ?? (target.recursive ? reasonWithin(fromRoot, context) : undefined);
	}
	return target.sources
		.map((source) => reasonForSource(target, source, resolve(reading, basename(source)), cwd, context))
		.find((reason) => reason !== undefined);
}

// biome-ignore lint/complexity/useMaxParams: pre-existing: removed by the refactor issue
function reasonForSource(target, source, destination, cwd, context) {
	const written = relativePath(context.root, destination);
	if (written === undefined) return undefined;
	const wholeDirectory = target.recursive || isSourceDirectory(source, target.directories, cwd);
	if (isPattern(written, false)) return reasonForPattern(written, { wholeDirectory }, context);
	return reasonFor(written, context) ?? (wholeDirectory ? reasonWithin(written, context) : undefined);
}

function isSourceDirectory(source, directories, cwd) {
	const reached = readings(source, directories, cwd);
	return reached === undefined || reached.some(isDirectory);
}

function rejection(target, cwd, context) {
	const reached = readings(target.path, target.directories, cwd);
	if (reached === undefined) return UNRESOLVED_TARGET;
	return reached.map((reading) => reasonForTarget(target, reading, cwd, context)).find((reason) => reason !== undefined);
}

function runRecordScript(command) {
	return expand(command)
		.map((argv) => {
			const [first, ...rest] = argv;
			const [entry, operation] = baseName(first ?? '') === 'node' ? positionals(rest, new Set()) : [first, ...positionals(rest, new Set())];
			const script = baseName(entry ?? '');
			return Object.hasOwn(DEVELOPER_OPS, script) && operation !== DEVELOPER_OPS[script] ? script : undefined;
		})
		.find((script) => script !== undefined);
}

function run() {
	const payload = JSON.parse(readFileSync(0, 'utf8'));
	const root = realpathSync(projectRoot(payload, process.env));
	let binding;
	try {
		binding = loadAgentFactoryBinding(root);
	} catch {
		process.stderr.write(`Blocked: ${bindingUnavailableMessage}\n`);
		process.exitCode = 2;
		return;
	}
	const toolInput = payload?.tool_input ?? {};
	const script = isNonEmptyString(toolInput.command) ? runRecordScript(toolInput.command) : undefined;
	if (script !== undefined) {
		process.stderr.write(`Blocked: ${RUN_RECORD_WRITE}\nTarget rejected: ${script}\n`);
		process.exitCode = 2;
		return;
	}
	const normalise = (entries) => (Array.isArray(entries) ? entries.map(stripSlash) : []);
	const record = runRecord(root);
	const context = {
		root,
		issue: record.issue,
		sources: normalise(binding.conventions?.sources),
		generated: normalise(binding.conventions?.generated),
		allowed: record.allowed,
	};
	const cwd = isNonEmptyString(payload?.cwd) ? payload.cwd : root;
	const rejected = writeTargets(toolInput)
		.map((target) => ({ path: target.path, reason: rejection(target, cwd, context) }))
		.find((verdict) => verdict.reason !== undefined);
	if (rejected === undefined) return;
	process.stderr.write(`Blocked: ${rejected.reason}\nTarget rejected: ${rejected.path}\n`);
	process.exitCode = 2;
}

run();
