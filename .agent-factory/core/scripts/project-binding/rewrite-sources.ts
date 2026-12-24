import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_TOKEN } from './constants.ts';
import type { Replacement } from './rewrite-references.ts';

const INSTRUCTIONS = 'harness/instructions.md';
const SOURCE_DIRS = ['harness/rules', 'harness/slots'];

function filesUnder(projectRoot: string, dir: string) {
	const root = path.join(projectRoot, dir);
	if (!fs.existsSync(root)) return [];
	return fs
		.readdirSync(root, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => path.relative(projectRoot, path.join(entry.parentPath, entry.name)))
		.sort();
}

function projectSources(projectRoot: string) {
	const instructions = fs.existsSync(path.join(projectRoot, INSTRUCTIONS)) ? [INSTRUCTIONS] : [];
	return [...instructions, ...SOURCE_DIRS.flatMap((dir) => filesUnder(projectRoot, dir))];
}

export function rewriteProjectSources(projectRoot: string, replacementFor: Replacement, changes: string[]) {
	for (const source of projectSources(projectRoot)) {
		const file = path.join(projectRoot, source);
		const original = fs.readFileSync(file, 'utf8');
		const text = original.replace(PROJECT_TOKEN, (token, dottedKey: string) => {
			const replacement = replacementFor(dottedKey, source);
			if (replacement === undefined) return token;
			changes.push(`rewrote ${source}: ${token} -> ${replacement}`);
			return String(replacement);
		});
		if (text !== original) fs.writeFileSync(file, text);
	}
}
