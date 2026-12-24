import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import type { ProjectBinding } from '../project-binding.ts';
import { assertSourceRootsDisjoint } from './collisions.ts';
import { readText } from './files.ts';
import { coreDirOf } from './layout.ts';
import { withProjectHooks } from './project-hooks.ts';
import { withProjectRoleSkills } from './role-skills.ts';

export function loadNeutralRoles(repoRoot: string, binding: ProjectBinding) {
	assertSourceRootsDisjoint(repoRoot);
	const core = parseYaml(readText(path.join(coreDirOf(repoRoot), 'roles.yaml')));
	return withProjectHooks(withProjectRoleSkills(core, binding, repoRoot), binding);
}
