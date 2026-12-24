import fs from 'node:fs';
import path from 'node:path';
import { coreTextDirectories, markdownFilesIn } from '../build/index.ts';
import { escapeRegExp } from '../escape-regexp.ts';
import type { ProjectBinding } from '../project-binding.ts';
import { type CoreLayout, coreLayout, PATH_SEPARATOR } from './core-layout.ts';
import { projectTermsOf, toolchainTermsOf } from './generic-terms.ts';

const YAML_EXTENSION = '.yaml';
const ASSUMED_TEST_KINDS = 'integration/e2e';

function markdownFilesUnder(repoRoot: string, relativeDir: string) {
	return markdownFilesIn(path.join(repoRoot, relativeDir)).map((entry) => path.posix.join(relativeDir, entry.path));
}

function providerFiles(repoRoot: string, providersDir: string) {
	const dir = path.join(repoRoot, providersDir);
	if (!fs.existsSync(dir)) return [];
	return fs
		.readdirSync(dir)
		.filter((entry) => entry.endsWith(YAML_EXTENSION))
		.sort()
		.map((entry) => path.posix.join(providersDir, entry));
}

function genericTextFiles(repoRoot: string, layout: CoreLayout) {
	const markdownFiles = coreTextDirectories(layout.roles, layout.skills, path.posix.join).flatMap((dir) => markdownFilesUnder(repoRoot, dir));
	return [...markdownFiles, ...providerFiles(repoRoot, layout.providers)];
}

function pathTermMatcher(term: string) {
	const pathPattern = new RegExp(`${escapeRegExp(term.slice(0, -PATH_SEPARATOR.length))}(?![\\w-])`);
	return (line: string) => pathPattern.test(line);
}

function termMatcher(term: string, productName: string) {
	if (term.endsWith(PATH_SEPARATOR)) return pathTermMatcher(term);
	if (term !== productName) return (line: string) => line.includes(term);
	const lowerCaseTerm = term.toLowerCase();
	return (line: string) => line.toLowerCase().includes(lowerCaseTerm);
}

function wholeWordMatcher(term: string) {
	const wordPattern = new RegExp(`(?<!\\w)${escapeRegExp(term)}(?!\\w)`);
	return (line: string) => wordPattern.test(line);
}

type TermMatcher = { kind: string; term: string; matches: (line: string) => boolean };

function termProblems(repoRoot: string, file: string, matchers: TermMatcher[]) {
	return fs
		.readFileSync(path.join(repoRoot, file), 'utf8')
		.split(/\r?\n/)
		.flatMap((line, index) =>
			matchers.filter(({ matches }) => matches(line)).map(({ kind, term }) => `${file}:${index + 1}: names ${kind} term "${term}"`),
		);
}

export function findGenericTextProblems(repoRoot: string, binding: ProjectBinding) {
	const layout = coreLayout(repoRoot);
	const projectMatchers = projectTermsOf(binding).map((term) => ({ kind: 'project', term, matches: termMatcher(term, binding.product.name) }));
	const toolchainMatchers = toolchainTermsOf(binding).map((term) => ({ kind: 'toolchain', term, matches: wholeWordMatcher(term) }));
	const testKindMatchers = [{ kind: 'test kind', term: ASSUMED_TEST_KINDS, matches: wholeWordMatcher(ASSUMED_TEST_KINDS) }];
	const sharedMatchers = [...projectMatchers, ...testKindMatchers];
	return genericTextFiles(repoRoot, layout).flatMap((file) => {
		const matchers = file.startsWith(`${layout.roles}${PATH_SEPARATOR}`) ? [...sharedMatchers, ...toolchainMatchers] : sharedMatchers;
		return termProblems(repoRoot, file, matchers);
	});
}
