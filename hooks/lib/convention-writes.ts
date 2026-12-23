import { realpathSync, statSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { type ConventionContext, isPattern, RUN_RECORD_WRITE, reasonFor, reasonForPattern, reasonWithin } from './convention-reasons.ts';
import { isNonEmptyString, projectRoot } from './project-root.ts';
import { runRecord, stripSlash } from './run-record.ts';
import { type Binding, bindingUnavailableMessage, loadAgentFactoryBinding } from './scoped-runs.ts';
import { expand } from './shell-unwrap.ts';
import { baseName, positionals } from './shell-words.ts';
import type { WriteTarget } from './transfer-targets.ts';
import { readings, realPath, type ToolInput, UNRESOLVED_TARGET, writeTargets } from './write-targets.ts';

const DEVELOPER_OPS: Record<string, string> = { 'run-state.mjs': 'reply', 'orchestrate.mjs': 'red' };

type Scope = { cwd: string; context: ConventionContext };

function relativePath(root: string, reading: string) {
	const fromRoot = relative(root, realPath(reading));
	return fromRoot.startsWith('..') || isAbsolute(fromRoot) ? undefined : fromRoot.split(sep).join('/');
}

function isDirectory(path: string) {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
}

function isSourceDirectory(source: string, directories: string[], cwd: string) {
	const reached = readings(source, directories, cwd);
	return reached === undefined || reached.some(isDirectory);
}

function reasonForSource(target: WriteTarget, { source, destination }: { source: string; destination: string }, { cwd, context }: Scope) {
	const written = relativePath(context.root, destination);
	if (written === undefined) return undefined;
	const wholeDirectory = target.recursive || isSourceDirectory(source, target.directories ?? [], cwd);
	if (isPattern(written, false)) return reasonForPattern(written, { wholeDirectory }, context);
	return reasonFor(written, context) ?? (wholeDirectory ? reasonWithin(written, context) : undefined);
}

function firstSourceReason(target: WriteTarget, destinationOf: (source: string) => string, scope: Scope) {
	return (target.sources ?? [])
		.map((source) => reasonForSource(target, { source, destination: destinationOf(source) }, scope))
		.find((reason) => reason !== undefined);
}

function reasonForTransfer(target: WriteTarget, { reading, fromRoot }: { reading: string; fromRoot: string }, scope: Scope) {
	const { cwd, context } = scope;
	const within = (contained: boolean | undefined) => reasonFor(fromRoot, context) ?? (contained ? reasonWithin(fromRoot, context) : undefined);
	if (target.parents) return firstSourceReason(target, (source) => join(reading, source), scope);
	if (target.noTargetDirectory) {
		const sources = target.sources ?? [];
		return within(target.recursive || sources.some((source) => isSourceDirectory(source, target.directories ?? [], cwd)));
	}
	if (!target.directory && !isDirectory(reading)) return within(target.recursive);
	return firstSourceReason(target, (source) => resolve(reading, basename(source)), scope);
}

function reasonForTarget(target: WriteTarget, reading: string, scope: Scope) {
	const { context } = scope;
	const fromRoot = relativePath(context.root, reading);
	if (fromRoot === undefined) return undefined;
	const hasPattern = isPattern(fromRoot, target.pathspec);
	if (target.sources === undefined) {
		if (hasPattern) return reasonForPattern(fromRoot, target, context);
		return reasonFor(fromRoot, context) ?? (target.wholeDirectory ? reasonWithin(fromRoot, context) : undefined);
	}
	if (hasPattern) return reasonForPattern(fromRoot, { wholeDirectory: true }, context);
	return reasonForTransfer(target, { reading, fromRoot }, scope);
}

function rejection(target: WriteTarget, scope: Scope) {
	const reached = readings(target.path, target.directories ?? [], scope.cwd);
	if (reached === undefined) return UNRESOLVED_TARGET;
	return reached.map((reading) => reasonForTarget(target, reading, scope)).find((reason) => reason !== undefined);
}

function runRecordScript(command: string) {
	return expand(command)
		.map((argv) => {
			const [first, ...rest] = argv;
			const [entry, operation] = baseName(first ?? '') === 'node' ? positionals(rest, new Set()) : [first, ...positionals(rest, new Set())];
			const script = baseName(entry ?? '');
			return Object.hasOwn(DEVELOPER_OPS, script) && operation !== DEVELOPER_OPS[script] ? script : undefined;
		})
		.find((script) => script !== undefined);
}

const normalise = (entries: unknown) => (Array.isArray(entries) ? entries.map(stripSlash) : []);

function contextOf(root: string, binding: Binding): ConventionContext {
	const record = runRecord(root);
	return {
		root,
		issue: record.issue,
		sources: normalise(binding.conventions?.sources),
		generated: normalise(binding.conventions?.generated),
		allowed: record.allowed,
	};
}

export function decideConventionWrites(payload: { cwd?: unknown; tool_input?: ToolInput } | null, env: NodeJS.ProcessEnv): string | undefined {
	const root = realpathSync(projectRoot(payload, env));
	let binding: Binding;
	try {
		binding = loadAgentFactoryBinding(root);
	} catch {
		return `Blocked: ${bindingUnavailableMessage}`;
	}
	const toolInput = payload?.tool_input ?? {};
	const script = isNonEmptyString(toolInput.command) ? runRecordScript(toolInput.command) : undefined;
	if (script !== undefined) return `Blocked: ${RUN_RECORD_WRITE}\nTarget rejected: ${script}`;
	const scope = { context: contextOf(root, binding), cwd: isNonEmptyString(payload?.cwd) ? payload.cwd : root };
	const rejected = writeTargets(toolInput)
		.map((target) => ({ path: target.path, reason: rejection(target, scope) }))
		.find((verdict) => verdict.reason !== undefined);
	return rejected === undefined ? undefined : `Blocked: ${rejected.reason}\nTarget rejected: ${rejected.path}`;
}
