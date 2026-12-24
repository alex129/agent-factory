import type { ProjectBinding } from '../project-binding.ts';
import { isMissingSkillLeftToCheck } from '../check/security-skill.ts';
import { findSkillDir, skillRoots } from './skill-dirs.ts';
import type { CoreRoles, RoleConfig } from './types.ts';

const ROLES_ORIGIN = '.agent-factory/core/roles.yaml';
const PROJECT_SKILLS_ORIGIN = 'harness/project.yaml › role_skills';
const PROJECT_BATCH_SKILLS_ORIGIN = 'harness/project.yaml › role_batch_skills';

function unionOf(...lists: string[][]) {
	return [...new Set(lists.flat())];
}

type DeclaredBatches = [string, Record<string, string[]>];

function assertRoleHasSkills(names: string[], skills: string[], origin: string) {
	const unknown = [...names].find((name) => !skills.includes(name));
	if (unknown !== undefined) throw new Error(`${origin} names skill "${unknown}", which is not in the role's skills`);
}

export function mergeRoleSkills(rolesYamlRole: Partial<RoleConfig>, binding: Partial<ProjectBinding>, role: string) {
	const skills = unionOf(rolesYamlRole.skills ?? [], binding.role_skills?.[role] ?? []);
	const batchSkills: Record<string, string[]> = {};
	const sources: DeclaredBatches[] = [
		[ROLES_ORIGIN, rolesYamlRole.batch_skills ?? {}],
		[PROJECT_BATCH_SKILLS_ORIGIN, binding.role_batch_skills?.[role] ?? {}],
	];
	for (const [origin, declared] of sources) {
		for (const [batch, names] of Object.entries(declared)) {
			assertRoleHasSkills(names, skills, `${origin} role "${role}" batch "${batch}"`);
			batchSkills[batch] = unionOf(batchSkills[batch] ?? [], names);
		}
	}
	return { skills, batchSkills };
}

function findSkillsLeftToCheck(binding: ProjectBinding, repoRoot: string) {
	const leftToCheck = new Set<string>();
	for (const [role, names] of Object.entries(binding.role_skills ?? {})) {
		for (const name of names) {
			if (findSkillDir(skillRoots(repoRoot), name) !== undefined) continue;
			if (!isMissingSkillLeftToCheck(name, binding)) {
				throw new Error(`${PROJECT_SKILLS_ORIGIN} role "${role}" registers skill "${name}" but .agents/skills/${name}/SKILL.md does not exist`);
			}
			leftToCheck.add(name);
		}
	}
	return leftToCheck;
}

function assertDeclaredRoles(neutral: CoreRoles, binding: ProjectBinding) {
	for (const [origin, declared] of [
		[PROJECT_SKILLS_ORIGIN, binding.role_skills],
		[PROJECT_BATCH_SKILLS_ORIGIN, binding.role_batch_skills],
	] as const) {
		for (const role of Object.keys(declared ?? {})) {
			if (neutral.roles[role] === undefined) throw new Error(`${origin} names role "${role}", which .agent-factory/core/roles.yaml does not declare`);
		}
	}
}

export function withProjectRoleSkills(neutral: CoreRoles, binding: ProjectBinding, repoRoot: string): CoreRoles {
	assertDeclaredRoles(neutral, binding);
	const leftToCheck = findSkillsLeftToCheck(binding, repoRoot);
	const present = (names: string[]) => names.filter((name) => !leftToCheck.has(name));
	const roles = Object.fromEntries(
		Object.entries(neutral.roles).map(([role, config]) => {
			const { skills, batchSkills } = mergeRoleSkills(config, binding, role);
			const presentBatchSkills = Object.fromEntries(Object.entries(batchSkills).map(([batch, names]) => [batch, present(names)]));
			return [role, { ...config, skills: present(skills), batch_skills: presentBatchSkills }];
		}),
	);
	return { ...neutral, roles };
}
