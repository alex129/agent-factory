import { posix } from 'node:path';
import { HARNESS_ENVIRONMENT_ID, unitTestOf } from '../project-binding.ts';
import { hasAcceptedCycle } from '../run-state/record.ts';
import { Refusal } from '../run-state/refusal.ts';
import { commitPaths, subject, withMutex } from './commits.ts';
import { environment, inPaths, unique } from './environments.ts';
import { has, metrics, write } from './io.ts';
import { lockFile } from './paths.ts';
import { readPlan } from './plan.ts';
import { ops } from './run-record.ts';
import type { Entry, Plan, Run } from './types.ts';

const HARNESS_TESTS = '**/*.test.mjs';

export type RedArguments = { env: string; contract: string[]; tests: string[] };

export function redArguments(args: string[]): RedArguments {
	const [env, ...rest] = args;
	const paths: Record<string, string[]> = { '--contract': [], '--red': [] };
	let current: string[] | undefined;
	for (const arg of rest) {
		if (Object.hasOwn(paths, arg)) current = paths[arg];
		else if (current === undefined) throw new Refusal(`unknown argument "${arg}"`);
		else current.push(posix.normalize(arg));
	}
	if (!env || paths['--red'].length === 0) throw new Refusal('red needs <env> --contract <file>… --red <file>…');
	return { env, contract: paths['--contract'], tests: paths['--red'] };
}

function openEntry(run: Run, plan: Plan, env: string): Entry {
	const entry = plan.entries.find((item) => {
		if (!item.envs.some((part) => part.env === env)) return false;
		const suffix = `${plan.entries.length > 1 ? `_${item.id}` : ''}${item.envs.length > 1 ? `_${env}` : ''}`;
		return !hasAcceptedCycle(metrics(run), suffix);
	});
	if (entry === undefined) throw new Refusal(`no entry of the plan is open in environment ${env}`);
	if (entry.envs.find((part) => part.env === env)?.exempt) throw new Refusal(`entry ${entry.id} is exempt in ${env}: it has no red commit`);
	return entry;
}

function unitGlobs(run: Run, env: string) {
	if (env === HARNESS_ENVIRONMENT_ID) return [HARNESS_TESTS];
	const declared = run.binding.environments.find(({ id }) => id === env);
	return (declared && unitTestOf(declared)?.files) ?? [];
}

function checkPaths(run: Run, env: string, paths: string[], tests: string[]) {
	const owner = environment(run, env);
	const outside = paths.filter((path) => path.startsWith('..') || !inPaths(owner, path));
	if (outside.length > 0) throw new Refusal(`outside the paths of ${env}: ${outside.join(', ')}`);
	const globs = unitGlobs(run, env);
	const wrong = tests.filter((path) => !globs.some((glob) => posix.matchesGlob(path, glob)));
	if (wrong.length > 0) throw new Refusal(`${wrong.join(', ')}: no unit test file of the binding (${globs.join(', ')})`);
}

export function commitRed(run: Run, { env, contract, tests }: RedArguments): string {
	const entry = openEntry(run, readPlan(run), env);
	const paths = unique([...contract, ...tests]);
	checkPaths(run, env, paths, tests);
	const lock = lockFile(env);
	return withMutex(run, () => {
		if (has(run, lock)) throw new Refusal(`${lock} already exists: the red commit of this entry is made`);
		const result = commitPaths(run, paths, subject(entry, 'red'), env);
		if (result.error) throw new Refusal(`the red commit was rejected; fix it and call red again:\n${result.error}`);
		if (!result.sha) throw new Refusal('nothing to commit: none of the listed paths changed');
		ops(run, 'batch:red');
		write(run, lock, tests.map((path) => `${path}\n`).join(''));
		return `batch red ${result.sha}\nlocked ${tests.join(', ')} in ${lock}`;
	});
}
