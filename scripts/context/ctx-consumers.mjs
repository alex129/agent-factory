import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isNonEmptyString } from '../../../harness/hooks/lib/approval-log.mjs';
import { escapeRegExp } from '../build.mjs';
import { COMMAND_MAX_BUFFER } from '../diff-size.mjs';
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

function pathInsidePackage(specifier) {
	const segments = specifier.split('/');
	const scoped = segments[0].startsWith(BARE_ALIAS) && segments[0] !== BARE_ALIAS;
	return segments.slice(scoped ? 2 : 1).join('/');
}

function resolvesTo(importer, specifier, target) {
	const bare = specifier.replace(CODE_EXTENSION, '');
	if (bare.startsWith(RELATIVE_SPECIFIER)) return path.posix.join(path.posix.dirname(importer), bare) === target;
	const inside = pathInsidePackage(bare);
	return inside !== '' && (target === inside || target.endsWith(`/${inside}`));
}

function importsFile(root, importer, target) {
	const absolute = path.join(root, importer);
	if (!isFile(absolute)) return false;
	const specifiers = [...readFileSync(absolute, 'utf8').matchAll(IMPORT_SPECIFIER)].map((match) => match[1]);
	return specifiers.some((specifier) => resolvesTo(importer, specifier, target));
}

export function importingFiles(root, file) {
	const stem = escapeRegExp(fileStem(file));
	const importPattern = `(from|import|require)[[:space:]]*\\(?[[:space:]]*['"]([^'"]*/)?${stem}(\\.[a-z]+)?['"]`;
	const candidates = nulFields(gitGrep(root, ['-l', '-z', '-E', '--untracked', '-e', importPattern]));
	const target = withoutExtension(file);
	return uniqueSorted(candidates.filter((candidate) => candidate !== file && importsFile(root, candidate, target)));
}

export function consumerLines(root, file) {
	const answer = graphAnswer(root, file);
	if (answer === null) return [GRAPH_FALLBACK_LINE, ...orNone(importingFiles(root, file))];
	if (!answer.truncated) return answer.consumers;
	return [GRAPH_TRUNCATED_LINE, ...uniqueSorted([...answer.consumers, ...importingFiles(root, file)])];
}
