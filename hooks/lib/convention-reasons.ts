import { posix } from 'node:path';
import { METRICS_FILE } from './run-record.ts';

export const RUN_RECORD_WRITE =
	'only the orchestrator, the `red` op of orchestrate.mjs and the `reply` op of run-state.mjs write the run record; report what you need recorded under Issues instead.';
const GENERATED_WRITE =
	'generated copies and the project binding are never written by an implementation, only by the setup run when its record lists them; report it under Issues instead.';
const CONVENTION_WRITE =
	'an implementation never changes the project conventions without a grant, from the `Convention changes:` line of the issue or from a pull request answer that asks for the change there; report it under Issues instead.';
const SETUP_ISSUE = 'setup';
const GLOB_CHARACTER = /[*?[{]/;
const PATHSPEC_MAGIC = /[*?[{]|(?<=^|\/):/;

export type ConventionContext = { root: string; issue?: string; sources: string[]; generated: string[]; allowed: string[] };

export const isPattern = (path: string, pathspec: boolean | undefined) => (pathspec ? PATHSPEC_MAGIC : GLOB_CHARACTER).test(path);

function covers(entries: string[], path: string) {
	return entries.some((entry) => path === entry || path.startsWith(`${entry}/`));
}

export function reasonFor(path: string, { sources, generated, allowed, issue }: ConventionContext): string | undefined {
	if (path === METRICS_FILE) return RUN_RECORD_WRITE;
	if (covers(generated, path) && !(issue === SETUP_ISSUE && covers(allowed, path))) return GENERATED_WRITE;
	return covers(sources, path) && !covers(allowed, path) ? CONVENTION_WRITE : undefined;
}

const protectedEntries = (context: ConventionContext) => [METRICS_FILE, ...context.sources, ...context.generated];

export function reasonWithin(directory: string, context: ConventionContext) {
	const inside = (entry: string) => directory === '' || entry.startsWith(`${directory}/`);
	return protectedEntries(context)
		.filter(inside)
		.map((entry) => reasonFor(entry, context))
		.find((reason) => reason !== undefined);
}

function ancestors(entry: string) {
	const parts = entry.split('/').slice(0, -1);
	return parts.map((_, position) => parts.slice(0, position + 1).join('/'));
}

export function reasonForPattern(
	pattern: string,
	{ pathspec, wholeDirectory }: { pathspec?: boolean; wholeDirectory?: boolean },
	context: ConventionContext,
) {
	const index = pattern.search(pathspec ? PATHSPEC_MAGIC : GLOB_CHARACTER);
	const prefix = pattern.slice(0, index);
	const inside = (entry: string) => pattern.startsWith(`${entry}/`);
	const pathspecMatches = (entry: string) => entry.startsWith(prefix) || inside(entry);
	const shellMatches = (entry: string) => {
		const candidates = wholeDirectory ? [entry, ...ancestors(entry)] : [entry];
		return inside(entry) || candidates.some((candidate) => posix.matchesGlob(candidate, pattern));
	};
	return protectedEntries(context)
		.filter(pathspec ? pathspecMatches : shellMatches)
		.map((entry) => reasonFor(entry, context))
		.find((reason) => reason !== undefined);
}
