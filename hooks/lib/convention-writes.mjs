import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import { projectRoot } from './project-root.mjs';
import { bindingUnavailableMessage, loadAgentFactoryBinding } from './scoped-runs.mjs';
import { baseName, expand, positionals } from './shell-unwrap.mjs';
import { isNonEmptyString, readings, realPath, UNRESOLVED_TARGET, writeTargets } from './write-targets.mjs';

const METRICS_FILE = '.agent-runs/metrics_none.md';
const RUN_STATE_SCRIPT = 'run-state.mjs';
const CONVENTIONS_LINE = /^conventions (.*)$/m;
const ISSUE_LINE = /^issue (.*)$/m;
const SETUP_ISSUE = 'setup';
const RUN_RECORD_WRITE = 'only the leader writes the run record, through run-state.mjs; report what you need recorded under Issues instead.';
const GENERATED_WRITE =
	'generated copies and the project binding are never written by an implementation, only by the setup run when its record lists them; report it under Issues instead.';
const CONVENTION_WRITE =
	'an implementation never changes the project conventions without the issue granting it with `Convention changes:`; report it under Issues instead.';

const stripSlash = (path) => path.replace(/\/+$/, '');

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

function rejection({ path, directories, wholeDirectory }, cwd, context) {
	const reached = readings(path, directories, cwd);
	if (reached === undefined) return UNRESOLVED_TARGET;
	return reached
		.flatMap((reading) => {
			const fromRoot = relativePath(context.root, reading);
			if (fromRoot === undefined) return [];
			const own = reasonFor(fromRoot, context);
			return [own ?? (wholeDirectory ? reasonWithin(fromRoot, context) : undefined)];
		})
		.find((reason) => reason !== undefined);
}

function runsRunState(command) {
	return expand(command).some((argv) => {
		const [first, ...rest] = argv;
		const entry = baseName(first ?? '') === 'node' ? positionals(rest, new Set())[0] : first;
		return baseName(entry ?? '') === RUN_STATE_SCRIPT;
	});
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
	if (isNonEmptyString(toolInput.command) && runsRunState(toolInput.command)) {
		process.stderr.write(`Blocked: ${RUN_RECORD_WRITE}\nTarget rejected: run-state.mjs\n`);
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
