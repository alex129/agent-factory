import fs from 'node:fs';
import path from 'node:path';
import type { ProjectBinding, ProjectEnvironment } from '../project-binding.ts';

const SECURITY_SKILL = 'security-review';
const SECURITY_SKILL_FILE = `.agents/skills/${SECURITY_SKILL}/SKILL.md`;
const SECURITY_ROLE = 'reviewer-security';

type Registration = { inRoleSkills: boolean; hasSkillFile: boolean };

type Finding = { problem?: string; notice?: string };

export function isMissingSkillLeftToCheck(name: string, binding: ProjectBinding) {
	return name === SECURITY_SKILL && binding.environments.some((environment) => environment.security_review);
}

function missingPlaceOf({ inRoleSkills, inEnvironmentSkills }: { inRoleSkills: boolean; inEnvironmentSkills: boolean }) {
	if (!inRoleSkills) return `role_skills.${SECURITY_ROLE}`;
	if (!inEnvironmentSkills) return "the environment's `skills`";
	return undefined;
}

function findingOf(environment: ProjectEnvironment, { inRoleSkills, hasSkillFile }: Registration): Finding {
	const inEnvironmentSkills = environment.skills.some(({ names }) => names.includes(SECURITY_SKILL));
	const review = `${environment.id}: security_review is true but`;
	if (!inRoleSkills && !inEnvironmentSkills) return { problem: `${review} no ${SECURITY_SKILL} skill is registered` };
	if (!hasSkillFile) return { problem: `${review} ${SECURITY_SKILL_FILE} does not exist` };
	const missingPlace = missingPlaceOf({ inRoleSkills, inEnvironmentSkills });
	if (missingPlace === undefined) return {};
	return { notice: `harness:check notice -> ${environment.id}: ${SECURITY_SKILL} is not listed in ${missingPlace}; list it there too` };
}

export function findSecuritySkillFindings(projectRoot: string, binding: ProjectBinding) {
	const registration = {
		inRoleSkills: binding.role_skills?.[SECURITY_ROLE]?.includes(SECURITY_SKILL) === true,
		hasSkillFile: fs.existsSync(path.join(projectRoot, SECURITY_SKILL_FILE)),
	};
	const findings = binding.environments
		.filter((environment) => environment.security_review)
		.map((environment) => findingOf(environment, registration));
	return {
		problems: findings.flatMap(({ problem }) => problem ?? []),
		notices: findings.flatMap(({ notice }) => notice ?? []),
	};
}
