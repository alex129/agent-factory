import fs from 'node:fs';
import path from 'node:path';
import { coreDirOf, PROJECT_SKILLS_DIR } from './layout.ts';

export function skillNamesIn(dir: string) {
	if (!fs.existsSync(dir)) return [];
	return fs.readdirSync(dir).filter((name) => fs.existsSync(path.join(dir, name, 'SKILL.md')));
}

export function skillRoots(repoRoot: string) {
	return [path.join(coreDirOf(repoRoot), 'skills'), path.join(repoRoot, PROJECT_SKILLS_DIR)];
}

export function findSkillDir(roots: string | string[], name: string) {
	return [roots].flat().find((root) => fs.existsSync(path.join(root, name, 'SKILL.md')));
}

export function findSkillFile(repoRoot: string, name: string) {
	const root = findSkillDir(skillRoots(repoRoot), name);
	return root === undefined ? path.join(repoRoot, PROJECT_SKILLS_DIR, name, 'SKILL.md') : path.join(root, name, 'SKILL.md');
}

export function listGeneratedSkills(skillsRoots: string[]) {
	return [...new Set(skillsRoots.flatMap(skillNamesIn))].sort();
}
