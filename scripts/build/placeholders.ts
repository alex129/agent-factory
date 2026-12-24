import fs from 'node:fs';
import path from 'node:path';
import { findMissingProjectKeys, type ProjectBinding, retiredKeyHint } from '../project-binding.ts';
import { PROJECT_BLOCK_RENDERERS } from './block-renderers.ts';
import { markdownFilesIn } from './files.ts';
import { coreDirOf, PROJECT_SLOTS_DIR } from './layout.ts';
import { coreTextDirectories } from './roles.ts';

function placeholderSources(repoRoot: string) {
	const coreDir = coreDirOf(repoRoot);
	const directories = [
		...coreTextDirectories(path.join(coreDir, 'roles'), path.join(coreDir, 'skills')),
		path.join(repoRoot, 'harness', 'rules'),
		path.join(repoRoot, PROJECT_SLOTS_DIR),
	];
	const instructions = path.join(repoRoot, 'harness', 'instructions.md');
	const files = [
		...directories.flatMap((dir) => markdownFilesIn(dir).map((entry) => path.join(dir, entry.path))),
		...(fs.existsSync(instructions) ? [instructions] : []),
	];
	return files.map((file) => ({ file: path.relative(repoRoot, file).split(path.sep).join('/'), text: fs.readFileSync(file, 'utf8') }));
}

export function checkBindingPlaceholders(repoRoot: string, binding: ProjectBinding) {
	return placeholderSources(repoRoot)
		.flatMap(({ file, text }) => findMissingProjectKeys(text, binding, file, PROJECT_BLOCK_RENDERERS))
		.map(({ file, key }) =>
			retiredKeyHint(key) === undefined
				? `${file}: cannot resolve {{project:${key}}}: add \`${key}\` to harness/project.yaml, or guard the line with {{project-if:${key}}}`
				: `${file}: cannot resolve {{project:${key}}}: \`${key}\` is ${retiredKeyHint(key)}`,
		);
}
