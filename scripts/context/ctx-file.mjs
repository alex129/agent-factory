import { readFileSync } from 'node:fs';
import path from 'node:path';
import { escapeRegExp } from '../build.mjs';
import { consumerLines, importingFiles } from './ctx-consumers.mjs';
import { conventionsSections, environmentOf } from './ctx-conventions.mjs';
import { trackedAndUntrackedFiles } from './ctx-git.mjs';
import { CONSUMERS_OPTION, CONVENTIONS_OPTION, FILE_OPTION, LINES_OPTION, TESTS_OPTION, UsageError } from './ctx-options.mjs';
import { fileStem, isFile, section, textLines, uniqueSorted } from './ctx-text.mjs';

const LINE_RANGE = /^(\d+)-(\d+)$/;
const TEST_FILE_NAME = /\.(test|spec)\.[cm]?[jt]sx?$/;

function repositoryFile(root, file) {
	const absolute = path.resolve(process.cwd(), file);
	const relative = path.relative(root, absolute);
	if (relative.startsWith('..') || path.isAbsolute(relative)) throw new UsageError(`${file} is outside the repository`);
	if (!isFile(absolute)) throw new UsageError(`${file} is not a file`);
	return relative.split(path.sep).join('/');
}

function lineRangeOf(value) {
	if (value === undefined) return null;
	const match = LINE_RANGE.exec(value);
	if (match === null) throw new UsageError(`${LINES_OPTION} takes a-b, got ${value}`);
	const start = Number(match[1]);
	const end = Number(match[2]);
	if (start < 1 || end < start) throw new UsageError(`${LINES_OPTION} needs 1 <= a <= b, got ${value}`);
	return { start, end };
}

function fileSection(root, file, range) {
	const numbered = textLines(readFileSync(path.join(root, file), 'utf8')).map((text, index) => ({ number: index + 1, text }));
	const shown = range === null ? numbered : numbered.filter(({ number }) => number >= range.start && number <= range.end);
	return section(
		`## file ${file}`,
		shown.map(({ number, text }) => (text === '' ? `${number}:` : `${number}: ${text}`)),
	);
}

function testFilesOf(root, file) {
	const folder = path.posix.dirname(file);
	const testName = new RegExp(`^${escapeRegExp(fileStem(file))}(\\.[\\w-]+)*\\.(test|spec)\\.[cm]?[jt]sx?$`);
	const sameFolderTests = trackedAndUntrackedFiles(root).filter(
		(candidate) => candidate !== file && path.posix.dirname(candidate) === folder && testName.test(path.posix.basename(candidate)),
	);
	const importingTests = importingFiles(root, file).filter((candidate) => TEST_FILE_NAME.test(candidate));
	return uniqueSorted([...sameFolderTests, ...importingTests]);
}

export function fileContext(root, values) {
	const file = repositoryFile(root, values.get(FILE_OPTION));
	const range = lineRangeOf(values.get(LINES_OPTION));
	const environment = values.has(CONVENTIONS_OPTION) ? environmentOf(root, values.get(CONVENTIONS_OPTION)) : null;
	const sections = [fileSection(root, file, range)];
	if (values.has(TESTS_OPTION)) sections.push(section('## tests', testFilesOf(root, file)));
	if (values.has(CONSUMERS_OPTION)) sections.push(section('## consumers', consumerLines(root, file)));
	if (environment !== null) sections.push(...conventionsSections(root, environment, file));
	return sections;
}
