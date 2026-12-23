import { posix } from 'node:path';
import { parseProjectBinding } from '../../scripts/project-binding.mjs';
import { WITHOUT_OUTSIDE_CHANGES } from './diff.ts';
import { git } from './git.ts';
import { taskIdOf } from './spec.ts';
import type { Binding } from './types.ts';

export function judgeInput(workdir: string, base: string, caseId: string) {
	const binding = parseProjectBinding(git(workdir, ['show', `${base}:harness/project.yaml`])) as Binding;
	const tree = new Set(git(workdir, ['ls-tree', '-r', '--name-only', base]).split('\n'));
	const docs = binding.environments
		.map(({ id, docs: envDocs }) => ({ id, file: posix.join(envDocs.path, envDocs.conventions) }))
		.filter(({ file }) => tree.has(file))
		.map(({ id, file }) => `### ${id} (${file})\n${git(workdir, ['show', `${base}:${file}`])}`);
	const task = git(workdir, ['show', `${base}:tasks/${taskIdOf(caseId)}.md`]);
	const diff = git(workdir, ['diff', '--no-renames', base, 'HEAD', ...WITHOUT_OUTSIDE_CHANGES]);
	return [
		'## Task',
		task,
		'## Project conventions',
		...(binding.conventions ?? []).map((line) => `- ${line}`),
		'## Environment conventions documents',
		...docs,
		'## Diff',
		diff,
	].join('\n');
}
