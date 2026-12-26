import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { joinArgv, matchesCommandTemplate } from '../../hooks/lib/command-template.ts';
import type { Binding, Unit } from '../../hooks/lib/scoped-runs.ts';
import { dirsOf, hasUnit, matchesAny, pathUnderDir, type UnitRun, unitRunWithDir } from '../../hooks/lib/unit-dir.ts';
import { git } from './git.ts';
import { Refusal } from './refusal.ts';

export const NOT_RUN = 'not run — no unit test file';

export type UnitCommand = { command: string | undefined; notes: string[] };

function hasUnitTestOnDisk(root: string, { files }: Unit): boolean {
	const listed = git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).stdout.split('\0');
	return listed.some((file) => file !== '' && matchesAny(file, files) && existsSync(join(root, file)));
}

function wholeRun(root: string, binding: Partial<Binding>, command: string): UnitCommand | undefined {
	const environments = (binding.environments ?? []).filter(hasUnit);
	const isRun = ({ unit }: { unit: Unit }) => unit.run !== undefined && matchesCommandTemplate(command, [unit.run]);
	const suites = environments.filter(isRun);
	if (suites.length === 0) return undefined;
	const elsewhere = (binding.environments ?? []).some(
		(environment) => environment.checks?.includes(command) && !(hasUnit(environment) && isRun(environment)),
	);
	const skipped = !elsewhere && !suites.some(({ unit }) => hasUnitTestOnDisk(root, unit));
	return { command: skipped ? undefined : command, notes: [] };
}

function keptPath(root: string, run: UnitRun, file: string) {
	for (const { unit } of run.environments) {
		const path = pathUnderDir(root, unit.dir as string, file);
		if (path !== undefined) return { unit, path };
	}
	if (existsSync(join(root, file))) return undefined;
	throw new Refusal(
		`${file} does not exist, neither under ${dirsOf(run)} nor at the root of the repository: correct the path and run the command once more`,
	);
}

function fileRun(root: string, run: UnitRun): UnitCommand {
	const resolved = run.files.map((file) => ({ file, kept: keptPath(root, run, file) }));
	const dropped = resolved.filter(({ kept }) => kept === undefined).map(({ file }) => file);
	const notes = dropped.length === 0 ? [] : [`dropped, outside ${dirsOf(run)}: ${dropped.join(', ')}`];
	const kept = resolved.flatMap((item) => (item.kept === undefined ? [] : [item.kept]));
	const isTest = ({ unit, path }: { unit: Unit; path: string }) => matchesAny(join(unit.dir as string, path), unit.files);
	if (!kept.some(isTest)) return { command: undefined, notes };
	const start = run.argv.findLastIndex((_, index) => run.files.every((file, offset) => run.argv[index + offset] === file));
	const argv = [...run.argv.slice(0, start), ...kept.map(({ path }) => path), ...run.argv.slice(start + run.files.length)];
	return { command: joinArgv(argv), notes };
}

export function unitCommand(root: string, binding: Partial<Binding>, command: string): UnitCommand {
	const whole = wholeRun(root, binding, command);
	if (whole !== undefined) return whole;
	const run = unitRunWithDir(root, binding, command);
	if (run === undefined) return { command, notes: [] };
	if (run.ambiguous) {
		throw new Refusal(`"${command}" is ambiguous: unit test files under ${dirsOf(run)}; pass the files of one environment`);
	}
	return fileRun(root, run);
}
