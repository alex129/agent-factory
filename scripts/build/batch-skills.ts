import path from 'node:path';
import { isPlainObject } from '../plain-object.ts';
import { PROJECT_SLOTS_DIR } from './layout.ts';
import { findSkillDir, skillRoots } from './skill-dirs.ts';
import type { BatchContext, CoreRoles, RoleConfig } from './types.ts';

const NO_BATCH_SKILLS = 'None';
const BATCH_SKILLS_TOKEN = /\{\{batch-skills:([^.{}]*)\.([^{}]*)\}\}/g;

const ROLES_FILE = '.agent-factory/core/roles.yaml';

type BatchOwner = { role: string; batch: string; registered: string[]; skillsSourceDirs: string[] };

function isSkillList(skills: unknown): skills is string[] {
	return Array.isArray(skills) && skills.every((name) => typeof name === 'string' && name.trim() !== '');
}

function assertUsableSkill(name: string, { role, batch, registered, skillsSourceDirs }: BatchOwner) {
	const owner = `${ROLES_FILE} role "${role}" batch_skills "${batch}" names skill "${name}"`;
	if (!registered.includes(name)) throw new Error(`${owner}, which is not in the role's \`skills:\``);
	if (findSkillDir(skillsSourceDirs, name) === undefined) throw new Error(`${owner} but .agents/skills/${name}/SKILL.md does not exist`);
}

function readRoleBatchSkills(role: string, roleConfig: RoleConfig, skillsSourceDirs: string[]) {
	const declared = roleConfig.batch_skills ?? {};
	if (!isPlainObject(declared)) throw new Error(`${ROLES_FILE} role "${role}" \`batch_skills\` must map each batch to a list of skill names`);
	const registered = roleConfig.skills ?? [];
	const batches: Record<string, string[]> = {};
	for (const [batch, skills] of Object.entries(declared)) {
		if (!isSkillList(skills)) throw new Error(`${ROLES_FILE} role "${role}" batch_skills "${batch}" must be a list of skill names`);
		for (const name of skills) assertUsableSkill(name, { role, batch, registered, skillsSourceDirs });
		batches[batch] = [...skills];
	}
	return batches;
}

export function readBatchSkills(neutral: CoreRoles, skillsSourceDirs: string[]) {
	return Object.fromEntries(
		Object.entries(neutral.roles).map(([role, roleConfig]) => [role, readRoleBatchSkills(role, roleConfig, skillsSourceDirs)]),
	);
}

function lineIndentBefore(text: string, offset: number) {
	const linePrefix = text.slice(text.lastIndexOf('\n', offset - 1) + 1, offset);
	return /^[ \t]*$/.test(linePrefix) ? linePrefix : '';
}

export function renderBatchSkillsTokens(text: string, batchSkills: BatchContext['skills'], skillsDir: string, referencedBatches: Set<string>) {
	return text.replace(BATCH_SKILLS_TOKEN, (token, role, batch, offset) => {
		if (!Object.hasOwn(batchSkills, role)) throw new Error(`${token} names role "${role}", which ${ROLES_FILE} does not declare`);
		if (!Object.hasOwn(batchSkills[role], batch)) {
			throw new Error(`${token} names batch "${batch}", which role "${role}" does not declare in its batch_skills`);
		}
		referencedBatches.add(`${role}.${batch}`);
		const names = batchSkills[role][batch];
		if (names.length === 0) return NO_BATCH_SKILLS;
		return names.map((name) => `\`${skillsDir}/${name}/SKILL.md\``).join(`\n${lineIndentBefore(text, offset)}`);
	});
}

function assertRoleBatchesReferenced(role: string, batches: string[], referencedBatches: Set<string>) {
	const unused = batches.find((batch) => !referencedBatches.has(`${role}.${batch}`));
	if (unused === undefined) return;
	throw new Error(`${ROLES_FILE} role "${role}" declares batch_skills "${unused}" but no source references {{batch-skills:${role}.${unused}}}`);
}

export function assertBatchesReferenced(batchSkills: BatchContext['skills'], referencedBatches: Set<string>) {
	for (const [role, batches] of Object.entries(batchSkills)) assertRoleBatchesReferenced(role, Object.keys(batches), referencedBatches);
}

export function batchSkillsContext(neutral: CoreRoles, repoRoot: string, skillsDir: string): BatchContext {
	return {
		skills: readBatchSkills(neutral, skillRoots(repoRoot)),
		skillsDir,
		referenced: new Set<string>(),
		slotsDir: path.join(repoRoot, PROJECT_SLOTS_DIR),
	};
}

export function renderBatchText(text: string, batch: BatchContext) {
	return renderBatchSkillsTokens(text, batch.skills, batch.skillsDir, batch.referenced);
}
