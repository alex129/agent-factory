import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isFile } from './ctx-text.ts';

const TSCONFIG_FILE = 'tsconfig.json';
const REPOSITORY_FOLDER = '.';
const WILDCARD = '*';
const JSON_STRING_PREFIX = '"';
const JSON_STRING_OR_COMMENT = /"(?:[^"\\]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g;
const JSON_STRING_OR_TRAILING_COMMA = /"(?:[^"\\]|\\.)*"|,(?=\s*[}\]])/g;

const keepJsonStrings = (token: string) => (token.startsWith(JSON_STRING_PREFIX) ? token : '');

export interface TsconfigPaths {
	base: string;
	patterns: Record<string, unknown>;
}

type TsconfigCache = Map<string, TsconfigPaths | null>;

function jsonWithoutCommentsAndTrailingCommas(text: string) {
	return text.replace(JSON_STRING_OR_COMMENT, keepJsonStrings).replace(JSON_STRING_OR_TRAILING_COMMA, keepJsonStrings);
}

function readTsconfigPaths(root: string, folder: string): TsconfigPaths | null {
	const tsconfig = path.join(root, folder, TSCONFIG_FILE);
	if (!isFile(tsconfig)) return null;
	try {
		const options = JSON.parse(jsonWithoutCommentsAndTrailingCommas(readFileSync(tsconfig, 'utf8'))).compilerOptions;
		const patterns = options?.paths;
		if (patterns === null || typeof patterns !== 'object') return null;
		return { base: path.posix.join(folder, typeof options.baseUrl === 'string' ? options.baseUrl : REPOSITORY_FOLDER), patterns };
	} catch {
		return null;
	}
}

function cachedTsconfigPaths(root: string, cache: TsconfigCache, folder: string) {
	if (!cache.has(folder)) cache.set(folder, readTsconfigPaths(root, folder));
	return cache.get(folder);
}

function folderAndAncestors(folder: string): string[] {
	return folder === REPOSITORY_FOLDER ? [folder] : [folder, ...folderAndAncestors(path.posix.dirname(folder))];
}

export function nearestTsconfigPaths(root: string, cache: TsconfigCache, importer: string) {
	const folder = folderAndAncestors(path.posix.dirname(importer)).find((candidate) => cachedTsconfigPaths(root, cache, candidate) !== null);
	return folder === undefined ? null : (cache.get(folder) ?? null);
}

function wildcardCapture(pattern: string, specifier: string) {
	const [prefix = '', suffix] = pattern.split(WILDCARD);
	if (suffix === undefined) return specifier === pattern ? '' : null;
	const fits = specifier.startsWith(prefix) && specifier.endsWith(suffix) && specifier.length >= prefix.length + suffix.length;
	return fits ? specifier.slice(prefix.length, specifier.length - suffix.length) : null;
}

export function tsconfigPathsTargets(tsconfigPaths: TsconfigPaths, specifier: string) {
	const matching = Object.entries(tsconfigPaths.patterns).find(
		([pattern, targets]) => Array.isArray(targets) && wildcardCapture(pattern, specifier) !== null,
	);
	if (matching === undefined) return null;
	const [pattern, targets] = matching;
	const captured = wildcardCapture(pattern, specifier) as string;
	return (targets as unknown[])
		.filter((target): target is string => typeof target === 'string')
		.map((target) => path.posix.join(tsconfigPaths.base, target.replace(WILDCARD, captured)));
}
