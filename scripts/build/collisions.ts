import path from 'node:path';
import { coreHooksOf, hookNamesIn } from './hooks.ts';
import { coreDirOf, PROJECT_HOOK_EXTENSION, PROJECT_HOOKS_DIR, PROJECT_SKILLS_DIR } from './layout.ts';
import { skillNamesIn } from './skill-dirs.ts';

function collisionError(kind: string, names: string[]) {
	return new Error(`${kind} name collision: ${names.join(', ')} exists in both the core and the project\nFix: rename the project ${kind}`);
}

export function assertNoSourceCollision(kind: string, coreNames: string[], projectNames: string[]) {
	const shared = coreNames.filter((name) => projectNames.includes(name));
	if (shared.length > 0) throw collisionError(kind, shared);
}

export function sourceCollisions(repoRoot: string) {
	const coreDir = coreDirOf(repoRoot);
	const coreHooks = coreHooksOf(repoRoot);
	const kinds = [
		{ kind: 'skill', coreNames: skillNamesIn(path.join(coreDir, 'skills')), projectDir: PROJECT_SKILLS_DIR, namesIn: skillNamesIn, suffix: '' },
		{
			kind: 'hook',
			coreNames: hookNamesIn(coreHooks.dir, coreHooks.extension),
			projectDir: PROJECT_HOOKS_DIR,
			namesIn: hookNamesIn,
			suffix: PROJECT_HOOK_EXTENSION,
		},
	];
	return kinds.flatMap(({ kind, coreNames, projectDir, namesIn, suffix }) =>
		namesIn(path.join(repoRoot, projectDir))
			.filter((name) => coreNames.includes(name))
			.map((name) => ({ kind, name, path: path.join(projectDir, `${name}${suffix}`) })),
	);
}

export function assertSourceRootsDisjoint(repoRoot: string) {
	const collisions = sourceCollisions(repoRoot);
	if (collisions.length === 0) return;
	const { kind } = collisions[0];
	throw collisionError(
		kind,
		collisions.filter((collision) => collision.kind === kind).map((collision) => collision.name),
	);
}
