import { posix } from 'node:path';
import { HARNESS_ENVIRONMENT_ID, HARNESS_ENVIRONMENT_PATHS } from '../project-binding.ts';
import { RUNS } from '../run-state/record.ts';
import type { Binding, Environment, Run } from './types.ts';

export const unique = <Item>(items: Item[]) => [...new Set(items)];

export function environmentsOf(binding: Binding): Environment[] {
	const harness = binding.harness === undefined ? [] : [{ id: HARNESS_ENVIRONMENT_ID, paths: HARNESS_ENVIRONMENT_PATHS }];
	return [...binding.environments, ...harness];
}

export const environment = (run: Run, id: string) => environmentsOf(run.binding).find((entry) => entry.id === id) as Environment;

const isRoot = (path: string) => ['.', './'].includes(posix.normalize(path));

export const isUnder = (path: string, file: string) => file === path || file.startsWith(path.endsWith('/') ? path : `${path}/`);

const isInRepository = (file: string) => !file.startsWith('/') && !file.startsWith('../');

export const inPaths = (entry: Environment, file: string) => entry.paths.some((path) => (isRoot(path) ? isInRepository(file) : isUnder(path, file)));

const claims = (entry: Environment, file: string) => entry.paths.some((path) => !isRoot(path) && isUnder(path, file));

export function owns(run: Run, ids: string[], file: string): boolean {
	const claimed = environmentsOf(run.binding).some((entry) => claims(entry, file));
	return ids.map((id) => environment(run, id)).some((owner) => claims(owner, file) || (!claimed && inPaths(owner, file)));
}

const overlap = (left: string, right: string) => {
	if (isRoot(left) || isRoot(right)) return isRoot(left) && isRoot(right);
	return isUnder(left, right) || isUnder(right, left);
};

export const pathsOverlap = (first: Environment, second: Environment) =>
	first.paths.some((left) => second.paths.some((right) => overlap(left, right)));

export const claimingEnvironment = (binding: Binding, file: string) => environmentsOf(binding).find((entry) => claims(entry, file))?.id;

export function environmentOfFile(run: Pick<Run, 'binding'>, file: string): string | undefined {
	return claimingEnvironment(run.binding, file) ?? environmentsOf(run.binding).find((entry) => inPaths(entry, file))?.id;
}

export function outsideRuns(files: string[]): string[] {
	return unique(files.filter((file) => file !== '' && !file.startsWith(`${RUNS}/`)));
}
