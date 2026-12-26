import { posix } from 'node:path';
import { joinArgv, matchTemplate, singleSimpleCommand } from '../../hooks/lib/command-template.ts';
import { type ProjectEnvironment, unitTestOf } from '../project-binding.ts';

const FILE_PLACEHOLDERS = /<file> <file> …|<file>…|<file>/g;
const OPTIONAL_GROUP = /\s*\[[^\]]*\]/g;
const TEST_NAME = /\.(test|spec)\./;

export type Probe = { environment: ProjectEnvironment; file: string };

export function testFileOf(environment: ProjectEnvironment, files: string[], ownerOf: (file: string) => string | undefined): string | undefined {
	const globs = unitTestOf(environment)?.files ?? [];
	const otherGlobs = environment.tests.filter((test) => test !== unitTestOf(environment)).flatMap((test) => test.files);
	const under = (file: string, list: string[]) => list.some((glob) => posix.matchesGlob(file, glob));
	const matching = files.filter((file) => under(file, globs) && !under(file, otherGlobs)).sort();
	const owned = matching.filter((file) => ownerOf(file) === environment.id);
	const candidates = owned.length > 0 ? owned : matching.filter((file) => ownerOf(file) === undefined);
	return candidates.find((file) => TEST_NAME.test(file)) ?? candidates[0];
}

function runsOnly(template: string, command: string, file: string): boolean {
	const argv = singleSimpleCommand(command);
	const files = argv && matchTemplate(template, argv)?.files;
	return files?.length === 1 && files[0] === file;
}

function fromCheck(runFile: string, check: string, file: string): string | undefined {
	const quoted = joinArgv([file]);
	const filled = check.replace(FILE_PLACEHOLDERS, () => quoted);
	if (filled !== check) return runsOnly(runFile, filled, file) ? filled : undefined;
	const argv = singleSimpleCommand(check);
	const files = argv && matchTemplate(runFile, argv)?.files;
	if (!argv || !files?.length) return undefined;
	const start = argv.indexOf(files[0]);
	return joinArgv([...argv.slice(0, start), file, ...argv.slice(start + files.length)]);
}

export function unitFileCommand({ environment, file }: Probe): string | undefined {
	const unit = unitTestOf(environment);
	if (unit === undefined) return undefined;
	const declared = (environment.checks ?? []).map((check) => fromCheck(unit.run_file, check, file)).find((command) => command !== undefined);
	if (declared !== undefined) return declared;
	const whole = unit.run === undefined ? undefined : `${unit.run} ${joinArgv([file])}`;
	if (whole !== undefined && runsOnly(unit.run_file, whole, file)) return whole;
	const filled = unit.run_file.replace(OPTIONAL_GROUP, '').replace(FILE_PLACEHOLDERS, () => joinArgv([file]));
	return /<[^>]+>/.test(filled) ? undefined : filled;
}
