#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildManifest, RUNTIME_DIR, writeManifest } from '../../scripts/build.mjs';

const ACCEPTANCE_DIR = dirname(fileURLToPath(import.meta.url));
const PROJECT_LAYER_DIR = join(ACCEPTANCE_DIR, 'project-layer');
const REMOVED_PATHS_FILE = 'removed-paths.txt';
const DEFAULT_GOLDEN = join(ACCEPTANCE_DIR, 'golden.diff');
const FLUXPUT_COMMIT = '3d8a666906069275a3017be6da82f60ea03aa116';
const FLUXPUT_REPOSITORY = 'github.com/fluxput/fluxput-app';
const TOKEN_VARIABLE = 'FLUXPUT_APP_READ_TOKEN';
const USAGE = 'usage: node acceptance/fluxput/compare.mjs [--checkout <dir>] [--golden <file>] [--repository <url>] [--record]';
const VALUE_OPTIONS = ['--checkout', '--golden', '--repository'];
const FLAG_OPTIONS = ['--record'];
const GIT_IDENTITY = ['-c', 'user.name=agent-factory acceptance', '-c', 'user.email=acceptance@agent-factory.invalid'];
const GIT_SAFE = ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false'];

const temporaryDirs = [];

function parseArguments(argv) {
	const options = { record: false };
	for (let index = 0; index < argv.length; index += 1) {
		const name = argv[index];
		if (FLAG_OPTIONS.includes(name)) {
			options.record = true;
			continue;
		}
		const value = argv[index + 1];
		if (!VALUE_OPTIONS.includes(name)) throw new Error(`unknown option "${name}"`);
		if (value === undefined || value.startsWith('--')) throw new Error(`${name} needs a value`);
		options[name.slice(2)] = value;
		index += 1;
	}
	return options;
}

function temporaryDir(prefix) {
	const dir = mkdtempSync(join(tmpdir(), prefix));
	temporaryDirs.push(dir);
	return dir;
}

function redacted(text) {
	const token = process.env[TOKEN_VARIABLE];
	return token === undefined || token === '' ? text : text.split(token).join('***');
}

function git(cwd, args) {
	const result = spawnSync('git', [...GIT_SAFE, ...args], { cwd, encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024 });
	if (result.status !== 0) throw new Error(redacted(`git ${args.join(' ')} failed: ${result.stderr || result.error?.message || ''}`.trim()));
	return result.stdout;
}

function repositoryUrl(repository) {
	if (repository !== undefined) return repository;
	const token = process.env[TOKEN_VARIABLE];
	return token === undefined || token === '' ? `https://${FLUXPUT_REPOSITORY}` : `https://x-access-token:${token}@${FLUXPUT_REPOSITORY}`;
}

function checkOutFluxput(repository) {
	const checkout = temporaryDir('fluxput-checkout-');
	git(checkout, ['init', '-q']);
	git(checkout, ['fetch', '-q', '--depth', '1', repositoryUrl(repository), FLUXPUT_COMMIT]);
	git(checkout, ['checkout', '-q', FLUXPUT_COMMIT]);
	return checkout;
}

function insideRoot(root, relPath) {
	const target = resolve(root, relPath);
	if (relPath === '' || !target.startsWith(`${resolve(root)}${sep}`)) throw new Error(`${REMOVED_PATHS_FILE}: "${relPath}" is not a path inside the project`);
	return target;
}

function removedPaths() {
	return readFileSync(join(PROJECT_LAYER_DIR, REMOVED_PATHS_FILE), 'utf8')
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => line !== '');
}

function layProjectLayer(checkout) {
	for (const relPath of removedPaths()) {
		const target = insideRoot(checkout, relPath);
		if (!existsSync(target)) throw new Error(`${REMOVED_PATHS_FILE}: "${relPath}" does not exist in the checkout`);
		rmSync(target, { recursive: true, force: true });
	}
	cpSync(PROJECT_LAYER_DIR, checkout, {
		recursive: true,
		filter: (source) => relative(PROJECT_LAYER_DIR, source) !== REMOVED_PATHS_FILE,
	});
}

function filesUnder(root, relDir) {
	const absDir = join(root, relDir);
	if (!existsSync(absDir)) return [];
	return readdirSync(absDir, { recursive: true, withFileTypes: true })
		.filter((entry) => !entry.isDirectory())
		.map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join('/'));
}

function isRuntimePath(relPath) {
	return relPath === RUNTIME_DIR || relPath.startsWith(`${RUNTIME_DIR}/`);
}

function copyInto(fromRoot, toRoot, relPath) {
	const source = join(fromRoot, relPath);
	if (!existsSync(source)) return;
	const target = join(toRoot, relPath);
	mkdirSync(dirname(target), { recursive: true });
	cpSync(source, target, { verbatimSymlinks: true });
}

function outputDiff(checkout) {
	const manifest = buildManifest(checkout);
	const built = temporaryDir('fluxput-build-');
	writeManifest(built, manifest);
	const outputs = [...new Set([...manifest.files.map((file) => file.path), ...manifest.managedDirs.flatMap((dir) => filesUnder(checkout, dir))])].sort();
	const runtimeOutputs = outputs.filter(isRuntimePath);
	const compared = outputs.filter((relPath) => !isRuntimePath(relPath));
	const staging = temporaryDir('fluxput-diff-');
	git(staging, ['init', '-q']);
	for (const relPath of compared) copyInto(checkout, staging, relPath);
	git(staging, ['add', '-A']);
	git(staging, [...GIT_IDENTITY, 'commit', '-q', '--allow-empty', '-m', 'committed outputs']);
	for (const relPath of compared) {
		rmSync(join(staging, relPath), { force: true });
		copyInto(built, staging, relPath);
	}
	git(staging, ['add', '-A']);
	return { diff: git(staging, ['diff', '--cached', '--no-color', '--no-ext-diff']), compared: compared.length, runtimeOutputs };
}

function filePath(section) {
	const header = section[0].match(/^diff --git a\/(.*) b\/(.*)$/);
	const target = section.find((line) => line.startsWith('+++ b/'));
	const source = section.find((line) => line.startsWith('--- a/'));
	if (target !== undefined) return target.slice('+++ b/'.length);
	if (source !== undefined) return source.slice('--- a/'.length);
	return header === null ? section[0] : header[2];
}

function fileSections(diff) {
	const sections = [];
	for (const line of diff.split('\n')) {
		if (line.startsWith('diff --git ')) sections.push([line]);
		else if (sections.length > 0) sections.at(-1).push(line);
	}
	return sections.map((section) => (section.at(-1) === '' ? section.slice(0, -1) : section));
}

function sectionHunks(section) {
	const path = filePath(section);
	const hunks = [];
	const header = [];
	for (const line of section.slice(1)) {
		if (line.startsWith('@@')) hunks.push({ path, title: line, body: [] });
		else if (hunks.length > 0) hunks.at(-1).body.push(line);
		else if (!line.startsWith('index ')) header.push(line);
	}
	const fileHeader = header.some((line) => !line.startsWith('--- ') && !line.startsWith('+++ ')) ? [{ path, title: 'file header', body: header }] : [];
	return [...fileHeader, ...hunks];
}

function diffHunks(diff) {
	return fileSections(diff).flatMap(sectionHunks);
}

function hunkKey(hunk) {
	return `${hunk.path}\n${hunk.body.join('\n')}`;
}

function unmatched(hunks, against) {
	const remaining = new Map();
	for (const hunk of against) remaining.set(hunkKey(hunk), (remaining.get(hunkKey(hunk)) ?? 0) + 1);
	return hunks.filter((hunk) => {
		const count = remaining.get(hunkKey(hunk)) ?? 0;
		if (count === 0) return true;
		remaining.set(hunkKey(hunk), count - 1);
		return false;
	});
}

function formatHunk(hunk) {
	return [`--- ${hunk.path}`, hunk.title, ...hunk.body].join('\n');
}

function compare(checkout, goldenFile) {
	const { diff, compared, runtimeOutputs } = outputDiff(checkout);
	console.log(`compared ${compared} generated outputs with the committed ones`);
	if (runtimeOutputs.length > 0) {
		console.log(`not compared: ${runtimeOutputs.length} files of the vendored runtime folder ${RUNTIME_DIR}/ (see acceptance/fluxput/README.md)`);
	}
	const built = diffHunks(diff);
	const golden = diffHunks(readFileSync(goldenFile, 'utf8'));
	const unreviewed = unmatched(built, golden);
	const stale = unmatched(golden, built);
	for (const hunk of unreviewed) console.error(`unreviewed difference in ${hunk.path} (the golden diff does not hold this hunk):\n${formatHunk(hunk)}\n`);
	for (const hunk of stale) console.error(`golden diff hunk no longer produced in ${hunk.path} (re-record and review the golden diff):\n${formatHunk(hunk)}\n`);
	if (unreviewed.length > 0 || stale.length > 0) {
		console.error(`acceptance comparison failed: ${unreviewed.length} unreviewed hunk(s), ${stale.length} stale golden hunk(s)`);
		return 1;
	}
	console.log(`acceptance comparison ok: the build differs from the committed outputs exactly by the ${built.length} hunk(s) of the golden diff`);
	return 0;
}

function record(checkout, goldenFile) {
	const { diff, compared, runtimeOutputs } = outputDiff(checkout);
	writeFileSync(goldenFile, diff);
	console.log(`recorded ${diffHunks(diff).length} hunk(s) over ${compared} generated outputs into ${goldenFile}; ${runtimeOutputs.length} runtime files not compared`);
	return 0;
}

function run(options) {
	const goldenFile = resolve(options.golden ?? DEFAULT_GOLDEN);
	const checkout = options.checkout === undefined ? checkOutFluxput(options.repository) : resolve(options.checkout);
	if (options.checkout === undefined) layProjectLayer(checkout);
	return options.record ? record(checkout, goldenFile) : compare(checkout, goldenFile);
}

let exitCode = 1;
try {
	exitCode = run(parseArguments(process.argv.slice(2)));
} catch (error) {
	console.error(`acceptance comparison failed: ${redacted(error.message)}`);
	console.error(USAGE);
} finally {
	for (const dir of temporaryDirs) rmSync(dir, { recursive: true, force: true });
}
process.exit(exitCode);
