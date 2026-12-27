import path from 'node:path';
import { environmentsWithHarness } from '../build/harness-environment.ts';
import { untrackedFiles } from '../context/ctx-git.ts';
import { isFile, nulFields, uniqueSorted } from '../context/ctx-text.ts';
import { runGit } from '../diff-size.ts';
import type { ProjectBinding } from '../project-binding.ts';
import { RUNS } from '../run-state/record.ts';

export type ChangedFile = { file: string; lines: number[] | 'all' };

const HUNK = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/;
const GENERATED_VALUES = ['set', 'true'];
const FIELDS_PER_ATTRIBUTE = 3;

function changedLinesOf(diff: string): number[] {
	return diff.split('\n').flatMap((line) => {
		const match = HUNK.exec(line);
		if (match === null) return [];
		const start = Number(match[1]);
		const count = match[2] === undefined ? 1 : Number(match[2]);
		if (count === 0) return [start, start + 1];
		return Array.from({ length: count }, (_, index) => start + index);
	});
}

function generatedFiles(root: string, files: string[]) {
	const fields = runGit(root, ['check-attr', '-z', 'linguist-generated', '--', ...files]).split('\0');
	return new Set(fields.filter((_, index) => index % FIELDS_PER_ATTRIBUTE === 0 && GENERATED_VALUES.includes(fields[index + 2] as string)));
}

function askedFiles(root: string, binding: ProjectBinding, files: string[]) {
	const globs = environmentsWithHarness(binding).flatMap((environment) => environment.tests.flatMap((test) => test.files));
	const candidates = files.filter(
		(file) => !file.startsWith(`${RUNS}/`) && !globs.some((glob) => path.posix.matchesGlob(file, glob)) && isFile(path.join(root, file)),
	);
	if (candidates.length === 0) return [];
	const generated = generatedFiles(root, candidates);
	return candidates.filter((file) => !generated.has(file));
}

export function changedFiles(root: string, binding: ProjectBinding, base: string): ChangedFile[] {
	const tracked = nulFields(runGit(root, ['diff', '--name-only', '--no-renames', '-z', base, '--']));
	const untracked = new Set(untrackedFiles(root));
	return askedFiles(root, binding, uniqueSorted([...tracked, ...untracked])).map((file) => ({
		file,
		lines: untracked.has(file) ? 'all' : changedLinesOf(runGit(root, ['diff', '-U0', '--no-renames', '--no-ext-diff', base, '--', file])),
	}));
}
