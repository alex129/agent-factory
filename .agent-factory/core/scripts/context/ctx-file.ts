import { closeSync, openSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { escapeRegExp } from '../escape-regexp.ts';
import { consumerLines, importingFiles } from './ctx-consumers.ts';
import { conventionsSections, environmentOf } from './ctx-conventions.ts';
import { trackedAndUntrackedFiles } from './ctx-git.ts';
import { type Arguments, CONSUMERS_OPTION, CONVENTIONS_OPTION, FILE_OPTION, LINES_OPTION, TESTS_OPTION, UsageError } from './ctx-options.ts';
import { fileStem, isFile, type Section, section, textLines, uniqueSorted } from './ctx-text.ts';

const LINE_RANGE = /^(\d+)-(\d+)$/;
const TEST_FILE_NAME = /\.(test|spec)\.[cm]?[jt]sx?$/;

function repositoryFile(root: string, file: string, base: string) {
	const absolute = path.resolve(base, file);
	const relative = path.relative(root, absolute);
	if (relative.startsWith('..') || path.isAbsolute(relative)) throw new UsageError(`${file} is outside the repository`);
	if (!isFile(absolute)) throw new UsageError(`${file} is not a file`);
	return relative.split(path.sep).join('/');
}

interface LineRange {
	start: number;
	end: number;
}

function lineRangeOf(value: string | undefined): LineRange | null {
	if (value === undefined) return null;
	const match = LINE_RANGE.exec(value);
	if (match === null) throw new UsageError(`${LINES_OPTION} takes a-b, got ${value}`);
	const start = Number(match[1]);
	const end = Number(match[2]);
	if (start < 1 || end < start) throw new UsageError(`${LINES_OPTION} needs 1 <= a <= b, got ${value}`);
	return { start, end };
}

function fileSection(root: string, file: string, range: LineRange | null) {
	const numbered = textLines(readFileSync(path.join(root, file), 'utf8')).map((text, index) => ({ number: index + 1, text }));
	const shown = range === null ? numbered : numbered.filter(({ number }) => number >= range.start && number <= range.end);
	return section(
		`## file ${file}`,
		shown.map(({ number, text }) => (text === '' ? `${number}:` : `${number}: ${text}`)),
	);
}

function testFilesOf(root: string, file: string) {
	const folder = path.posix.dirname(file);
	const testName = new RegExp(`^${escapeRegExp(fileStem(file))}(\\.[\\w-]+)*\\.(test|spec)\\.[cm]?[jt]sx?$`);
	const sameFolderTests = trackedAndUntrackedFiles(root).filter(
		(candidate) => candidate !== file && path.posix.dirname(candidate) === folder && testName.test(path.posix.basename(candidate)),
	);
	const importingTests = importingFiles(root, file).filter((candidate) => TEST_FILE_NAME.test(candidate));
	return uniqueSorted([...sameFolderTests, ...importingTests]);
}

export function consumersSection(root: string, file: string): Section {
	const target = repositoryFile(root, file, root);
	closeSync(openSync(path.join(root, target), 'r'));
	return section('## consumers', consumerLines(root, target));
}

export function fileContext(root: string, values: Arguments) {
	const file = repositoryFile(root, values.get(FILE_OPTION) as string, process.cwd());
	const range = lineRangeOf(values.get(LINES_OPTION) as string | undefined);
	const environment = values.has(CONVENTIONS_OPTION) ? environmentOf(root, values.get(CONVENTIONS_OPTION) as string) : null;
	const sections = [fileSection(root, file, range)];
	if (values.has(TESTS_OPTION)) sections.push(section('## tests', testFilesOf(root, file)));
	if (values.has(CONSUMERS_OPTION)) sections.push(consumersSection(root, file));
	if (environment !== null) sections.push(...conventionsSections(root, environment, file));
	return sections;
}
