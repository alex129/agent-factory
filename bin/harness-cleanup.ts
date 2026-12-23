import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gitGrep } from '../scripts/context/ctx-git.mjs';
import {
	editHarnessScripts,
	globPattern,
	normalize,
	ownedScriptNotes,
	pathTokens,
	recordText,
	removedScriptNotes,
	type Scripts,
	withoutSteps,
} from './harness-scripts.ts';

const RECORD_FILE = '.agent-factory/previous/harness-cleanup.md';

interface Notes {
	done: string[];
	toDecide: string[];
}

function isGitRepository(projectRoot: string) {
	return spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: projectRoot, encoding: 'utf8' }).status === 0;
}

function expandPath(projectRoot: string, token: string) {
	const relative = normalize(token);
	if (!relative.includes('*')) return existsSync(path.join(projectRoot, relative)) ? [relative] : [];
	const directory = path.posix.dirname(relative);
	const pattern = globPattern(path.posix.basename(relative));
	const absolute = path.join(projectRoot, directory);
	if (!existsSync(absolute)) return [];
	return readdirSync(absolute, { withFileTypes: true })
		.filter((entry) => entry.isFile() && pattern.test(entry.name))
		.map((entry) => path.posix.join(directory, entry.name));
}

function readManifest(projectRoot: string) {
	const file = path.join(projectRoot, 'package.json');
	if (!existsSync(file)) return undefined;
	const text = readFileSync(file, 'utf8');
	const indent = text.match(/^\{\r?\n([ \t]+)"/)?.[1] ?? '\t';
	const manifest: { scripts?: Scripts } = JSON.parse(text);
	return { file, manifest, indent, trailingNewline: text.endsWith('\n') };
}

function editManifest(projectRoot: string, done: string[]) {
	const loaded = readManifest(projectRoot);
	const scripts = loaded?.manifest.scripts;
	if (loaded === undefined || scripts === undefined) return { removed: [], files: [], remaining: {} };
	const edit = editHarnessScripts(scripts);
	const files = edit.replaced.flatMap((command) => pathTokens(command).flatMap((token) => expandPath(projectRoot, token)));
	done.push(...edit.done);
	if (edit.changed) {
		writeFileSync(loaded.file, JSON.stringify(loaded.manifest, null, loaded.indent) + (loaded.trailingNewline ? '\n' : ''));
	}
	return { removed: edit.removed, files, remaining: scripts };
}

function editWorkflows(projectRoot: string, removed: string[], done: string[]) {
	const directory = path.join(projectRoot, '.github', 'workflows');
	if (removed.length === 0 || !existsSync(directory)) return;
	for (const name of readdirSync(directory).filter((file) => /\.ya?ml$/.test(file))) {
		const file = path.join(directory, name);
		const { text, commands } = withoutSteps(readFileSync(file, 'utf8'), removed);
		for (const command of commands) done.push(`.github/workflows/${name}: removed step ${command}`);
		if (commands.length > 0) writeFileSync(file, text);
	}
}

function referencesTo(projectRoot: string, pattern: string, flags: string[]): string[] {
	return gitGrep(projectRoot, [...flags, '--untracked', '--exclude-standard', '-F', pattern, '--', ':!.agent-factory'])
		.split('\n')
		.filter(Boolean);
}

function keptReason(projectRoot: string, file: string, candidates: string[]) {
	try {
		const referrers = referencesTo(projectRoot, file, ['-l']).filter((other) => !candidates.includes(other));
		if (referrers.length === 0) return undefined;
		return `still referenced by ${referrers.join(', ')}, update the references and delete it`;
	} catch (error) {
		return `reference check failed (${(error as Error).message}), delete it when nothing references it`;
	}
}

function removeEmptyDirectories(projectRoot: string, file: string) {
	let directory = path.dirname(file);
	while (directory !== '.' && existsSync(path.join(projectRoot, directory)) && readdirSync(path.join(projectRoot, directory)).length === 0) {
		rmdirSync(path.join(projectRoot, directory));
		directory = path.dirname(directory);
	}
}

function deleteFiles(projectRoot: string, candidates: string[], { done, toDecide }: Notes) {
	const inRepository = isGitRepository(projectRoot);
	const unique = [...new Set(candidates)];
	const deleted: string[] = [];
	for (const file of unique) {
		const reason = inRepository
			? keptReason(projectRoot, file, unique)
			: 'not deleted outside a git repository, delete it when nothing references it';
		if (reason !== undefined) {
			toDecide.push(`${file} — to decide: ${reason}`);
			continue;
		}
		rmSync(path.join(projectRoot, file), { force: true });
		deleted.push(file);
		done.push(`deleted ${file}`);
	}
	for (const file of deleted) removeEmptyDirectories(projectRoot, file);
}

function listReferences(projectRoot: string, removed: string[], toDecide: string[]) {
	for (const name of removed) {
		try {
			toDecide.push(...removedScriptNotes(name, referencesTo(projectRoot, name, ['-n'])));
		} catch (error) {
			toDecide.push(`${name} — to decide: reference check failed (${(error as Error).message}), search the project for the removed script`);
		}
	}
}

function writeRecord(projectRoot: string, { done, toDecide }: Notes) {
	const file = path.join(projectRoot, RECORD_FILE);
	if (done.length === 0 && toDecide.length === 0 && existsSync(file)) return;
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, recordText(done, toDecide));
}

export function cleanupOldHarness({ projectRoot }: { projectRoot: string }) {
	const notes: Notes = { done: [], toDecide: [] };
	const edit = editManifest(projectRoot, notes.done);
	editWorkflows(projectRoot, edit.removed, notes.done);
	const directories = [...new Set(edit.files.map((file) => path.posix.dirname(file)).filter((directory) => directory !== '.'))];
	deleteFiles(projectRoot, edit.files, notes);
	notes.toDecide.push(...ownedScriptNotes(edit.remaining, directories));
	if (isGitRepository(projectRoot)) listReferences(projectRoot, edit.removed, notes.toDecide);
	writeRecord(projectRoot, notes);
	return notes;
}
