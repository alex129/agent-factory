import { existsSync } from 'node:fs';
import { join, posix } from 'node:path';
import { matchesCommandTemplate, matchTemplate, singleSimpleCommand } from './command-template.ts';
import type { Binding, Unit } from './scoped-runs.ts';

type Environment = Binding['environments'][number] & { unit: Unit };

type Candidate = { environment: Environment; files: string[] };

export type UnitRun = { argv: string[]; files: string[]; environments: Environment[] };

export const matchesAny = (path: string, globs: string[]) => globs.some((glob) => posix.matchesGlob(path, glob));

export const hasUnit = (environment: Binding['environments'][number]): environment is Environment => environment.unit !== undefined;

export function pathUnderDir(root: string, dir: string, file: string): string | undefined {
	if (existsSync(join(root, dir, file))) return file;
	const prefix = `${posix.join(dir, '/')}`;
	return file.startsWith(prefix) && existsSync(join(root, file)) ? file.slice(prefix.length) : undefined;
}

export function isUnitTestUnderDir(root: string, { dir = '', files }: Unit, file: string): boolean {
	const kept = pathUnderDir(root, dir, file);
	return kept !== undefined && matchesAny(posix.join(dir, kept), files);
}

function candidatesOf(binding: Partial<Binding>, argv: string[]): Candidate[] {
	return (binding.environments ?? []).filter(hasUnit).flatMap((environment) => {
		const files = matchTemplate(environment.unit.run_file, argv)?.files ?? [];
		return files.length === 0 ? [] : [{ environment, files }];
	});
}

function chosenAmong(root: string, command: string, candidates: Candidate[]): Candidate[] {
	const owners = candidates.filter(({ environment }) => matchesCommandTemplate(command, environment.checks ?? []));
	if (owners.length === 1) return owners;
	const declaring = owners.length === 0 ? candidates : owners;
	const holding = declaring.filter(
		({ environment, files }) => environment.unit.dir !== undefined && files.some((file) => isUnitTestUnderDir(root, environment.unit, file)),
	);
	if (holding.length > 0) return holding;
	return declaring.some(({ environment }) => environment.unit.dir === undefined) ? [] : declaring;
}

export function unitRunWithDir(root: string, binding: Partial<Binding>, command: string): (UnitRun & { ambiguous: boolean }) | undefined {
	const argv = singleSimpleCommand(command);
	if (argv === undefined) return undefined;
	const chosen = chosenAmong(root, command, candidatesOf(binding, argv));
	const environments = chosen.map(({ environment }) => environment);
	if (environments.length === 0 || environments.some(({ unit }) => unit.dir === undefined)) return undefined;
	const holds = ({ environment, files }: Candidate) => files.some((file) => isUnitTestUnderDir(root, environment.unit, file));
	return { argv, files: chosen[0].files, environments, ambiguous: chosen.filter(holds).length > 1 };
}

export const dirsOf = ({ environments }: UnitRun) => environments.map(({ unit }) => unit.dir).join(', ');
