import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isNonEmptyString } from '../../hooks/lib/project-root.ts';
import { escapeRegExp } from '../escape-regexp.ts';
import { COMMAND_MAX_BUFFER } from '../diff-size.ts';
import { environmentsOf } from './ctx-conventions.ts';
import { gitGrep } from './ctx-git.ts';
import { fileStem, isFile, nulFields, orNone, uniqueSorted, withoutExtension } from './ctx-text.ts';
import { nearestTsconfigPaths, type TsconfigPaths, tsconfigPathsTargets } from './ctx-tsconfig.ts';

const GRAPH_BINARY_VARIABLE = 'HARNESS_GRAPHIFY_BIN';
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

interface Resolution {
	root: string;
	workspaces: string[];
	tsconfigs: Map<string, TsconfigPaths | null>;
}

function graphNodeId(file: string) {
	return withoutExtension(file)
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '_')
		.replace(/^_+|_+$/g, '');
}

function graphBinary() {
	const configured = process.env[GRAPH_BINARY_VARIABLE];
	return isNonEmptyString(configured) ? configured : DEFAULT_GRAPH_BINARY;
}

function graphAnswer(root: string, file: string) {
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
		.filter((consumer): consumer is string => consumer !== undefined && consumer !== file);
	return { consumers: uniqueSorted(consumers), truncated: GRAPH_TRUNCATION.test(result.stdout) };
}

function isSpecifierOf(resolved: string, file: string) {
	if (resolved === file) return true;
	return CODE_EXTENSION.test(file) && resolved.replace(CODE_EXTENSION, '') === withoutExtension(file);
}

function sourceFolderOf(workspaces: string[], importer: string) {
	const workspace = workspaces.filter((prefix) => importer.startsWith(prefix)).sort((left, right) => right.length - left.length)[0];
	return workspace === undefined ? null : path.posix.join(workspace, SOURCE_FOLDER);
}

function packageSpecifierResolvesTo(specifier: string, file: string) {
	const segments = specifier.split('/');
	const scoped = (segments[0] as string).startsWith(BARE_ALIAS);
	const name = segments[scoped ? 1 : 0];
	const inside = segments.slice(scoped ? 2 : 1).join('/');
	if (name === undefined || inside === '') return false;
	const folders = file.split('/');
	const packageFolder = folders.indexOf(name);
	if (packageFolder === -1) return false;
	return folders.slice(packageFolder + 1).some((_, start) => isSpecifierOf(inside, folders.slice(packageFolder + 1 + start).join('/')));
}

function resolvesTo(resolution: Resolution, { importer, specifier, file }: { importer: string; specifier: string; file: string }) {
	if (specifier.startsWith(RELATIVE_SPECIFIER)) return isSpecifierOf(path.posix.join(path.posix.dirname(importer), specifier), file);
	const tsconfigPaths = nearestTsconfigPaths(resolution.root, resolution.tsconfigs, importer);
	const targets = tsconfigPaths === null ? null : tsconfigPathsTargets(tsconfigPaths, specifier);
	if (targets !== null) return targets.some((target) => isSpecifierOf(target, file));
	if (specifier.startsWith(SOURCE_ALIAS)) {
		const sourceFolder = sourceFolderOf(resolution.workspaces, importer);
		return sourceFolder !== null && isSpecifierOf(path.posix.join(sourceFolder, specifier.slice(SOURCE_ALIAS.length)), file);
	}
	return packageSpecifierResolvesTo(specifier, file);
}

function importsFile(resolution: Resolution, importer: string, file: string) {
	const absolute = path.join(resolution.root, importer);
	if (!isFile(absolute)) return false;
	const specifiers = [...readFileSync(absolute, 'utf8').matchAll(IMPORT_SPECIFIER)].map((match) => match[1] as string);
	return specifiers.some((specifier) => resolvesTo(resolution, { importer, specifier, file }));
}

export function importingFiles(root: string, file: string) {
	const stem = escapeRegExp(fileStem(file));
	const importPattern = `(from|import|require)[[:space:]]*\\(?[[:space:]]*['"]([^'"]*/)?${stem}(\\.[a-z]+)?['"]`;
	const candidates = nulFields(gitGrep(root, ['-l', '-z', '-E', '--untracked', '-e', importPattern]));
	const resolution = { root, workspaces: environmentsOf(root).flatMap(({ paths }) => paths), tsconfigs: new Map() };
	return uniqueSorted(candidates.filter((candidate) => candidate !== file && importsFile(resolution, candidate, file)));
}

export function consumerLines(root: string, file: string) {
	const answer = graphAnswer(root, file);
	if (answer === null) return [GRAPH_FALLBACK_LINE, ...orNone(importingFiles(root, file))];
	if (!answer.truncated) return answer.consumers;
	return [GRAPH_TRUNCATED_LINE, ...uniqueSorted([...answer.consumers, ...importingFiles(root, file)])];
}
