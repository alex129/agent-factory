import path from 'node:path';
import { loadProjectBinding } from '../project-binding.ts';
import type { CoreLayout } from './core-layout.ts';
import { findGenericTextProblems } from './generic-text.ts';
import { linterExclusionNotice } from './linter-exclusion.ts';
import { findSecuritySkillFindings } from './security-skill.ts';
import { findSkillDescriptionProblems } from './skill-descriptions.ts';

const SKILLS_DIR = '.agents/skills';

const SECURITY_SKILL_FIX =
	"Fix it by hand: create `.agents/skills/security-review/SKILL.md` from `.agent-factory/core/templates/security-review/SKILL.md` (or rename your security skill to `security-review` when it has another name), list it in `role_skills.reviewer-security` and in the environment's `skills`, or set `security_review: false`; then run the build.";

export type Output = { log: (line: string) => void; error: (line: string) => void };

export function reportProblems(problems: string[], heading: string, { error }: Output) {
	if (problems.length === 0) return false;
	error(heading);
	for (const problem of problems) error(`  - ${problem}`);
	return true;
}

export function reportSecuritySkillProblems(problems: string[], output: Output) {
	if (!reportProblems(problems, 'harness:check found environments whose security review lacks its skill:', output)) return false;
	output.error(SECURITY_SKILL_FIX);
	return true;
}

export function checkSecuritySkill(repoRoot: string, output: Output) {
	const { problems, notices } = findSecuritySkillFindings(repoRoot, loadProjectBinding(repoRoot));

	if (reportSecuritySkillProblems(problems, output)) return false;

	for (const notice of [linterExclusionNotice(repoRoot), ...notices].filter((line) => line !== undefined)) output.log(notice);
	return true;
}

export function checkSkillDescriptions(repoRoot: string, layout: CoreLayout, output: Output) {
	const problems = [layout.skills, SKILLS_DIR].flatMap((dir) => findSkillDescriptionProblems(path.join(repoRoot, dir)));
	if (reportProblems(problems, `harness:check found skill descriptions YAML truncates under ${SKILLS_DIR}/:`, output)) return false;
	output.log(`harness:check ok -> no skill description under ${SKILLS_DIR}/ is truncated by " #"`);
	return true;
}

export function checkGenericText(repoRoot: string, layout: CoreLayout, output: Output) {
	const problems = findGenericTextProblems(repoRoot, loadProjectBinding(repoRoot));
	const heading = `harness:check found project terms in generic text under ${layout.roles}/, the process skills and ${layout.providers}/, or toolchain terms under ${layout.roles}/, or the test kind term in any of them:`;

	if (reportProblems(problems, heading, output)) {
		output.error(
			"Name each project or toolchain value with a `{{project:<key>}}` token resolved from harness/project.yaml, and replace the test kind term with the project's test kinds (the `test-kinds` table).",
		);
		return false;
	}

	output.log(
		`harness:check ok -> no generic text under ${layout.roles}/, the process skills or ${layout.providers}/ names a project term, and none under ${layout.roles}/ names a toolchain term, and none of them names a test kind term`,
	);
	return true;
}
