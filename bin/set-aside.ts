import { cpSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { sourceCollisions } from '../scripts/build.mjs';
import { dropDeclaredHooks, PREVIOUS_DIR, setAsidePath } from '../scripts/project-binding.mjs';
import type { Reporter } from './reporter.ts';
import { plural } from './summary.ts';

const BINDING_FILE = path.join('harness', 'project.yaml');
const PREVIOUS_FILES = ['CLAUDE.md', 'AGENTS.md', '.claude', '.codex'];

export function keepPreviousFiles(projectRoot: string) {
	const appsDir = path.join(projectRoot, 'apps');
	const appRules = existsSync(appsDir) ? readdirSync(appsDir).map((app) => path.join('apps', app, 'AGENTS.md')) : [];
	const moved: string[] = [];
	for (const relative of [...PREVIOUS_FILES, ...appRules]) {
		const origin = path.join(projectRoot, relative);
		if (!existsSync(origin)) continue;
		cpSync(origin, path.join(projectRoot, PREVIOUS_DIR, relative), {
			recursive: true,
		});
		moved.push(`${relative} -> ${PREVIOUS_DIR}/${relative}`);
	}
	return moved;
}

export function moveHarnessToPrevious(projectRoot: string) {
	return [setAsidePath(projectRoot, 'harness')];
}

export function setAsideCoreCollisions(projectRoot: string) {
	const collisions = sourceCollisions(projectRoot);
	const moves = collisions.map(({ path: relative }) => setAsidePath(projectRoot, relative));
	const hookNames = collisions.filter(({ kind }) => kind === 'hook').map(({ name }) => name);
	const removed = dropDeclaredHooks(projectRoot, hookNames).map((name) => `${BINDING_FILE}: removed hook ${name}`);
	return { moves, removed };
}

export function reportMoves(reporter: Reporter, lines: string[], setAside: string[]) {
	if (reporter.interactive) setAside.push(...lines);
	else for (const line of lines) reporter.warn(line);
}

export function reportSetAside(reporter: Reporter, setAside: string[]) {
	if (setAside.length > 0) reporter.summary(`${plural(setAside.length, 'file')} set aside in ${PREVIOUS_DIR}/`, setAside);
}

export function reportRemovedHooks(reporter: Reporter, lines: string[]) {
	for (const line of lines) {
		if (reporter.interactive) reporter.log(line);
		else reporter.warn(line);
	}
}
