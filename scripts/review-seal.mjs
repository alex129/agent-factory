import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
	BindingShapeError,
	PROJECT_BINDING_FILE,
	bindingLines,
	blockSequenceAfter,
	indentationOf,
	isSkippedLine,
	parseFlowSequence,
	topLevelSectionLines,
	withoutTrailingComment,
} from './binding-text-reader.mjs';

const HARNESS_EXCLUDED_PATTERNS = ['openspec/learnings/**', 'openspec/changes/**', 'openspec/specs/**', 'graphify-out/**'];

const WORKING_TREE = 'the working tree';
const SECTION_KEY = 'review_seal';
const KEY_LINE = /^(\s+)excluded_paths:(.*)$/;
const FLOW_SEQUENCE = /^\[(.*)\]$/;

const NO_FINGERPRINT = 'none';
const FINGERPRINT_PREFIX = 'sha256:';
const TRAILER_KEY = 'Review-Seal';
const NOTHING_TO_SEAL = 'nothing to seal';
const SEALED = 'sealed';
const NO_TRAILER = `no ${TRAILER_KEY} trailer`;
const SEAL_MISMATCH = 'seal mismatch';

const FINGERPRINT_COMMAND = 'fingerprint';
const VERIFY_COMMAND = 'verify';
const EXCLUDED_COMMAND = 'excluded';
const STAGED_MODE = 'staged';
const HEAD_MODE = 'head';
const HEAD_REVISION = 'HEAD';
const MERGE_HEAD_REVISION = 'MERGE_HEAD';
const RECURSIVE_SUFFIX = '**';
const RAW_DIFF_OPTIONS = ['diff', '--raw', '--no-renames', '--no-abbrev', '-z'];
const RAW_META_PREFIX = ':';
const RAW_META_STATUS_INDEX = 4;
const RAW_META_NEW_BLOB_INDEX = 3;
const NUL = '\0';
const COMMIT_SEPARATOR = '\x1e';
const FIELD_SEPARATOR = '\x1f';
const GIT_MAX_BUFFER = 64 * 1024 * 1024;
const EXIT_PASS = 0;
const EXIT_FAIL = 1;
const EXIT_USAGE = 2;

const USAGE = [
	'Usage:',
	'  review-seal.mjs fingerprint --base <ref> (--staged | --head <rev>) [--repo <dir>]',
	'  review-seal.mjs verify --base <ref> (--staged | --head <rev>) [--repo <dir>]',
	'  review-seal.mjs excluded',
].join('\n');

class UsageError extends Error {}

function excludedPathsInSection(section) {
	const firstChild = section.find((line) => !isSkippedLine(line.text));
	if (firstChild === undefined) return [];
	const childIndentation = indentationOf(firstChild.text);
	const keyIndex = section.findIndex((line) => {
		const key = line.text.match(KEY_LINE);
		return key !== null && key[1].length === childIndentation;
	});
	if (keyIndex === -1) return [];
	const key = section[keyIndex];
	const value = withoutTrailingComment(key.text.match(KEY_LINE)[2]);
	if (value === '') return blockSequenceAfter(section, keyIndex, childIndentation);
	const flow = value.match(FLOW_SEQUENCE);
	if (flow === null) throw new BindingShapeError(`line ${key.number}`);
	return parseFlowSequence(flow[1], key.number);
}

function excludedPathsInBinding(text, source) {
	const lines = bindingLines(text);
	try {
		return excludedPathsInSection(topLevelSectionLines(lines, SECTION_KEY) ?? []);
	} catch (error) {
		if (!(error instanceof BindingShapeError)) throw error;
		throw new Error(`${PROJECT_BINDING_FILE} at ${source}: review_seal.excluded_paths is not a list of paths (${error.message})`);
	}
}

function hasBindingAt(repo, revision) {
	try {
		runGit(repo, ['cat-file', '-e', `${revision}:${PROJECT_BINDING_FILE}`]);
		return true;
	} catch {
		return false;
	}
}

export function projectExcludedPatternsAt(repo, revision) {
	if (!hasBindingAt(repo, revision)) return [];
	return excludedPathsInBinding(runGit(repo, ['show', `${revision}:${PROJECT_BINDING_FILE}`]), revision);
}

function projectExcludedPatternsInWorkingTree(repo) {
	const file = join(repo, PROJECT_BINDING_FILE);
	if (!existsSync(file)) return [];
	return excludedPathsInBinding(readFileSync(file, 'utf8'), WORKING_TREE);
}

function patternMatcher(pattern) {
	if (pattern.endsWith(RECURSIVE_SUFFIX)) {
		const prefix = pattern.slice(0, -RECURSIVE_SUFFIX.length);
		return (repoPath) => repoPath.startsWith(prefix);
	}
	return (repoPath) => repoPath === pattern;
}

function exclusionAt(repo, mergeBase) {
	const matchers = [...HARNESS_EXCLUDED_PATTERNS, ...projectExcludedPatternsAt(repo, mergeBase)].map(patternMatcher);
	return (repoPath) => matchers.some((matches) => matches(repoPath));
}

function runGit(repo, args) {
	return execFileSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: GIT_MAX_BUFFER, stdio: ['ignore', 'pipe', 'pipe'] });
}

function hasMergeInProgress(repo) {
	try {
		runGit(repo, ['rev-parse', '-q', '--verify', MERGE_HEAD_REVISION]);
		return true;
	} catch {
		return false;
	}
}

function mergeBaseOf(repo, target) {
	if (target.mode === HEAD_MODE) return runGit(repo, ['merge-base', target.base, target.head]).trim();
	const tips = hasMergeInProgress(repo) ? [HEAD_REVISION, MERGE_HEAD_REVISION] : [HEAD_REVISION];
	return runGit(repo, ['merge-base', target.base, ...tips]).trim();
}

function diffArgumentsFrom(from, target) {
	if (target.mode === HEAD_MODE) return [...RAW_DIFF_OPTIONS, from, target.head];
	return [...RAW_DIFF_OPTIONS, '--cached', from];
}

function parseRawDiff(output) {
	const fields = output.split(NUL).filter((field) => field.length > 0);
	const entries = [];
	for (let index = 0; index + 1 < fields.length; index += 2) {
		const meta = fields[index];
		if (!meta.startsWith(RAW_META_PREFIX)) throw new Error(`unexpected git diff --raw field: ${meta}`);
		const parts = meta.slice(RAW_META_PREFIX.length).split(' ');
		entries.push({ path: fields[index + 1], status: parts[RAW_META_STATUS_INDEX], newBlob: parts[RAW_META_NEW_BLOB_INDEX] });
	}
	return entries;
}

function sealedEntriesFrom(repo, from, target) {
	const isExcluded = exclusionAt(repo, from);
	return parseRawDiff(runGit(repo, diffArgumentsFrom(from, target))).filter((entry) => !isExcluded(entry.path));
}

function entryLine(entry) {
	return `${entry.path} ${entry.status} ${entry.newBlob}`;
}

function fingerprintOf(entries) {
	if (entries.length === 0) return NO_FINGERPRINT;
	const lines = entries.map(entryLine).sort();
	return FINGERPRINT_PREFIX + createHash('sha256').update(lines.join('\n')).digest('hex');
}

function sortedPaths(entries) {
	return entries.map((entry) => entry.path).sort();
}

function headRevisionOf(target) {
	return target.mode === HEAD_MODE ? target.head : HEAD_REVISION;
}

function lastSealOf(repo, mergeBase, target) {
	const format = `--format=%H${FIELD_SEPARATOR}%(trailers:key=${TRAILER_KEY},valueonly)${COMMIT_SEPARATOR}`;
	const records = runGit(repo, ['log', format, `${mergeBase}..${headRevisionOf(target)}`]).split(COMMIT_SEPARATOR);
	for (const record of records) {
		const [commit, trailers] = record.split(FIELD_SEPARATOR);
		if (trailers === undefined) continue;
		const values = trailers
			.split('\n')
			.map((value) => value.trim())
			.filter((value) => value.length > 0);
		const value = values.at(-1);
		if (value !== undefined) return { commit: commit.trim(), value };
	}
	return null;
}

function fingerprint(target) {
	const mergeBase = mergeBaseOf(target.repo, target);
	return fingerprintOf(sealedEntriesFrom(target.repo, mergeBase, target));
}

function entriesAtSeal(repo, sealCommit, target) {
	const sealTarget = { mode: HEAD_MODE, base: target.base, head: sealCommit };
	return sealedEntriesFrom(repo, mergeBaseOf(repo, sealTarget), sealTarget);
}

function entriesMissingFrom(entries, others) {
	const otherLines = new Set(others.map(entryLine));
	return entries.filter((entry) => !otherLines.has(entryLine(entry)));
}

function mismatchedPaths(repo, sealCommit, target, currentEntries) {
	const sealEntries = entriesAtSeal(repo, sealCommit, target);
	const difference = [...entriesMissingFrom(sealEntries, currentEntries), ...entriesMissingFrom(currentEntries, sealEntries)];
	const listed = difference.length > 0 ? difference : currentEntries;
	return [...new Set(sortedPaths(listed))];
}

function verify(target) {
	const mergeBase = mergeBaseOf(target.repo, target);
	const entries = sealedEntriesFrom(target.repo, mergeBase, target);
	if (entries.length === 0) return { passed: true, lines: [NOTHING_TO_SEAL] };
	const seal = lastSealOf(target.repo, mergeBase, target);
	if (seal === null) return { passed: false, lines: [NO_TRAILER, ...sortedPaths(entries)] };
	if (seal.value === fingerprintOf(entries)) return { passed: true, lines: [`${SEALED} ${seal.commit}`] };
	return { passed: false, lines: [SEAL_MISMATCH, ...mismatchedPaths(target.repo, seal.commit, target, entries)] };
}

function readOptionValue(args, index, option) {
	const value = args[index + 1];
	if (value === undefined || value.startsWith('--')) throw new UsageError(`${option} needs a value`);
	return value;
}

function parseArguments(args) {
	const [command, ...rest] = args;
	if (![FINGERPRINT_COMMAND, VERIFY_COMMAND, EXCLUDED_COMMAND].includes(command)) throw new UsageError(`unknown command: ${command ?? '(none)'}`);
	const options = { command, repo: process.cwd(), base: null, mode: null, head: null };
	for (let index = 0; index < rest.length; index += 1) {
		const argument = rest[index];
		if (argument === '--repo') {
			options.repo = resolve(readOptionValue(rest, index, argument));
			index += 1;
		} else if (argument === '--base') {
			options.base = readOptionValue(rest, index, argument);
			index += 1;
		} else if (argument === '--head') {
			if (options.mode !== null) throw new UsageError('use exactly one of --staged and --head');
			options.mode = HEAD_MODE;
			options.head = readOptionValue(rest, index, argument);
			index += 1;
		} else if (argument === '--staged') {
			if (options.mode !== null) throw new UsageError('use exactly one of --staged and --head');
			options.mode = STAGED_MODE;
		} else {
			throw new UsageError(`unknown argument: ${argument}`);
		}
	}
	if (command === EXCLUDED_COMMAND) return options;
	if (options.base === null) throw new UsageError(`${command} needs --base <ref>`);
	if (options.mode === null) throw new UsageError(`${command} needs --staged or --head <rev>`);
	return options;
}

function run(args) {
	const options = parseArguments(args);
	if (options.command === EXCLUDED_COMMAND) {
		const patterns = [...HARNESS_EXCLUDED_PATTERNS, ...projectExcludedPatternsInWorkingTree(options.repo)];
		process.stdout.write(`${patterns.join('\n')}\n`);
		return EXIT_PASS;
	}
	if (options.command === FINGERPRINT_COMMAND) {
		process.stdout.write(`${fingerprint(options)}\n`);
		return EXIT_PASS;
	}
	const result = verify(options);
	process.stdout.write(`${result.lines.join('\n')}\n`);
	return result.passed ? EXIT_PASS : EXIT_FAIL;
}

function isMain() {
	return process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
}

if (isMain()) {
	try {
		process.exitCode = run(process.argv.slice(2));
	} catch (error) {
		if (error instanceof UsageError) {
			process.stderr.write(`review-seal: ${error.message}\n${USAGE}\n`);
		} else {
			const detail = error?.stderr ? String(error.stderr).trim() : String(error?.message ?? error);
			process.stderr.write(`review-seal: ${detail}\n`);
		}
		process.exitCode = EXIT_USAGE;
	}
}
