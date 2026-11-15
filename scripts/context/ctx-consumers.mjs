import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isNonEmptyString } from '../../../harness/hooks/lib/approval-log.mjs';
import { escapeRegExp } from '../build.mjs';
import { COMMAND_MAX_BUFFER } from '../diff-size.mjs';
import { environmentsOf } from './ctx-conventions.mjs';
import { gitGrep } from './ctx-git.mjs';
import { fileStem, isFile, nulFields, orNone, uniqueSorted, withoutExtension } from './ctx-text.mjs';

const GRAPH_BINARY_VARIABLE = 'FLUXPUT_GRAPHIFY_BIN';
const DEFAULT_GRAPH_BINARY = 'graphify';
const GRAPH_TIMEOUT_MS = 120_000;
const GRAPH_FALLBACK_LINE = 'graph unavailable — git grep fallback';
const GRAPH_TRUNCATED_LINE = 'graph truncated — completed by git grep';
const GRAPH_NODE_HEADER = /^Node:/m;
const GRAPH_TRUNCATION = /^\s*\.\.\. and \d+ more\s*$/m;
const GRAPH_INCOMING_EDGE = /^\s*<--\s.*\[[^\]]+\]\s+\[[A-Z]+\]\s+(\S+):L\d+\s*$/;
const IMPORT_SPECIFIER = /(?:from|import|require)\s*\(?\s*['"]([^'"]+)['"]/g;
const CODE_EXTENSION = /\.[cm]?[jt]sx?$/;
const RELATIVE_SPECIFIER = '.';
const BARE_ALIAS = '@';
const SOURCE_ALIAS = '@/';
const SOURCE_FOLDER = 'src';
const TSCONFIG_FILE = 'tsconfig.json';
const REPOSITORY_FOLDER = '.';
const WILDCARD = '*';
const LINE_COMMENT = '//';
const BLOCK_COMMENT_START = '/*';
const BLOCK_COMMENT_END = '*/';
const TRAILING_COMMA = /^\s*[}\]]/;

function graphNodeId(file) {
	return withoutExtension(file)
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '_')
		.replace(/^_+|_+$/g, '');
}

function graphBinary() {
	const configured = process.env[GRAPH_BINARY_VARIABLE];
	return isNonEmptyString(configured) ? configured : DEFAULT_GRAPH_BINARY;
}

function graphAnswer(root, file) {
	const result = spawnSync(graphBinary(), ['explain', graphNodeId(file)], {
		cwd: root,
		encoding: 'utf8',
		timeout: GRAPH_TIMEOUT_MS,
		maxBuffer: COMMAND_MAX_BUFFER,
	});
	if (result.error !== undefined || result.status !== 0 || !GRAPH_NODE_HEADER.test(result.stdout)) return null;
	const consumers = result.stdout
		.split('\n')
		.map((line) => GRAPH_INCOMING_EDGE.exec(line)?.[1])
		.filter((consumer) => consumer !== undefined && consumer !== file);
	return { consumers: uniqueSorted(consumers), truncated: GRAPH_TRUNCATION.test(result.stdout) };
}

function isSpecifierOf(resolved, file) {
	if (resolved === file) return true;
	return CODE_EXTENSION.test(file) && resolved.replace(CODE_EXTENSION, '') === withoutExtension(file);
}

function sourceFolderOf(workspaces, importer) {
	const workspace = workspaces.filter((prefix) => importer.startsWith(prefix)).sort((left, right) => right.length - left.length)[0];
	return workspace === undefined ? null : path.posix.join(workspace, SOURCE_FOLDER);
}

function commentEnd(text, index) {
	if (text.startsWith(LINE_COMMENT, index)) {
		const lineEnd = text.indexOf('\n', index);
		return lineEnd === -1 ? text.length : lineEnd;
	}
	if (text.startsWith(BLOCK_COMMENT_START, index)) {
		const blockEnd = text.indexOf(BLOCK_COMMENT_END, index + BLOCK_COMMENT_START.length);
		return blockEnd === -1 ? text.length : blockEnd + BLOCK_COMMENT_END.length;
	}
	return index;
}

function strictJsonText(text) {
	let strict = '';
	let inString = false;
	let index = 0;
	while (index < text.length) {
		const character = text[index];
		const afterComment = inString ? index : commentEnd(text, index);
		if (afterComment !== index) {
			index = afterComment;
		} else if (inString && character === '\\') {
			strict += text.slice(index, index + 2);
			index += 2;
		} else {
			if (character === '"') inString = !inString;
			if (inString || character !== ',' || !TRAILING_COMMA.test(text.slice(index + 1))) strict += character;
			index += 1;
		}
	}
	return strict;
}

function tsconfigAliases(root, folder) {
	const tsconfig = path.join(root, folder, TSCONFIG_FILE);
	if (!isFile(tsconfig)) return null;
	try {
		const options = JSON.parse(strictJsonText(readFileSync(tsconfig, 'utf8'))).compilerOptions;
		const aliases = options?.paths;
		if (aliases === null || typeof aliases !== 'object') return null;
		return { base: path.posix.join(folder, typeof options.baseUrl === 'string' ? options.baseUrl : '.'), aliases };
	} catch {
		return null;
	}
}

function nearestTsconfigAliases(root, cache, importer) {
	const visited = [];
	let folder = path.posix.dirname(importer);
	let found = null;
	while (found === null) {
		if (cache.has(folder)) {
			found = cache.get(folder);
			break;
		}
		visited.push(folder);
		found = tsconfigAliases(root, folder);
		if (folder === REPOSITORY_FOLDER) break;
		folder = path.posix.dirname(folder);
	}
	for (const each of visited) cache.set(each, found);
	return found;
}

function aliasTargets(tsconfig, specifier) {
	for (const [pattern, targets] of Object.entries(tsconfig.aliases)) {
		const [prefix, suffix] = pattern.split(WILDCARD);
		const wildcard = suffix !== undefined;
		const matches = wildcard
			? specifier.startsWith(prefix) && specifier.endsWith(suffix) && specifier.length >= prefix.length + suffix.length
			: specifier === pattern;
		if (matches && Array.isArray(targets)) {
			const captured = wildcard ? specifier.slice(prefix.length, specifier.length - suffix.length) : '';
			return targets
				.filter((target) => typeof target === 'string')
				.map((target) => path.posix.join(tsconfig.base, target.replace(WILDCARD, captured)));
		}
	}
	return null;
}

function packageSpecifierResolvesTo(specifier, file) {
	const segments = specifier.split('/');
	const scoped = segments[0].startsWith(BARE_ALIAS);
	const name = segments[scoped ? 1 : 0];
	const inside = segments.slice(scoped ? 2 : 1).join('/');
	if (name === undefined || inside === '') return false;
	const folders = file.split('/');
	const packageFolder = folders.indexOf(name);
	if (packageFolder === -1) return false;
	return folders.slice(packageFolder + 1).some((_, start) => isSpecifierOf(inside, folders.slice(packageFolder + 1 + start).join('/')));
}

function resolvesTo(resolution, importer, specifier, file) {
	if (specifier.startsWith(RELATIVE_SPECIFIER)) return isSpecifierOf(path.posix.join(path.posix.dirname(importer), specifier), file);
	const tsconfig = nearestTsconfigAliases(resolution.root, resolution.tsconfigs, importer);
	const targets = tsconfig === null ? null : aliasTargets(tsconfig, specifier);
	if (targets !== null) return targets.some((target) => isSpecifierOf(target, file));
	if (specifier.startsWith(SOURCE_ALIAS)) {
		const sourceFolder = sourceFolderOf(resolution.workspaces, importer);
		return sourceFolder !== null && isSpecifierOf(path.posix.join(sourceFolder, specifier.slice(SOURCE_ALIAS.length)), file);
	}
	return packageSpecifierResolvesTo(specifier, file);
}

function importsFile(resolution, importer, file) {
	const absolute = path.join(resolution.root, importer);
	if (!isFile(absolute)) return false;
	const specifiers = [...readFileSync(absolute, 'utf8').matchAll(IMPORT_SPECIFIER)].map((match) => match[1]);
	return specifiers.some((specifier) => resolvesTo(resolution, importer, specifier, file));
}

export function importingFiles(root, file) {
	const stem = escapeRegExp(fileStem(file));
	const importPattern = `(from|import|require)[[:space:]]*\\(?[[:space:]]*['"]([^'"]*/)?${stem}(\\.[a-z]+)?['"]`;
	const candidates = nulFields(gitGrep(root, ['-l', '-z', '-E', '--untracked', '-e', importPattern]));
	const resolution = { root, workspaces: environmentsOf(root).flatMap(({ paths }) => paths), tsconfigs: new Map() };
	return uniqueSorted(candidates.filter((candidate) => candidate !== file && importsFile(resolution, candidate, file)));
}

export function consumerLines(root, file) {
	const answer = graphAnswer(root, file);
	if (answer === null) return [GRAPH_FALLBACK_LINE, ...orNone(importingFiles(root, file))];
	if (!answer.truncated) return answer.consumers;
	return [GRAPH_TRUNCATED_LINE, ...uniqueSorted([...answer.consumers, ...importingFiles(root, file)])];
}
