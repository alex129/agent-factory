import path from 'node:path';
import { assertTokensResolved, type ProjectBinding } from '../project-binding.ts';
import { renderBatchText } from './batch-skills.ts';
import { readDirFiles, textFile } from './files.ts';
import { renderProjectText, renderRoleBody } from './project-text.ts';
import { PROCESS_SKILLS } from './roles.ts';
import { findSkillDir, listGeneratedSkills } from './skill-dirs.ts';
import type { BatchContext, BuildFile, Provider, Tokens } from './types.ts';

type SkillTokens = { skill: Tokens; process: Tokens };

export type SkillRendering = {
	skillsRoots: string[];
	outputDir: string;
	tokens: SkillTokens;
	binding: ProjectBinding;
	batch: BatchContext;
};

export function skillTokens(provider: Provider, roleTokens: Tokens): SkillTokens {
	const skill = {
		'{{attribution}}': provider.attribution,
		'{{agent_name}}': provider.agent_name,
	};
	return { skill, process: { ...roleTokens, ...skill } };
}

function renderSkillText(entry: BuildFile, name: string, { tokens, binding, batch }: SkillRendering) {
	const text = entry.content.toString('utf8');
	if (!PROCESS_SKILLS.includes(name)) return renderRoleBody(text, tokens.skill);
	const rendered = renderBatchText(renderRoleBody(renderProjectText(text, binding, entry.path, batch.slotsDir), tokens.process), batch);
	assertTokensResolved(rendered, entry.path);
	return rendered;
}

function buildSkillFiles(name: string, rendering: SkillRendering) {
	const sourceDir = `.agents/skills/${name}`;
	const skillsRoot = findSkillDir(rendering.skillsRoots, name) as string;
	return readDirFiles(path.join(skillsRoot, name), sourceDir).map((entry) =>
		textFile(`${rendering.outputDir}/${name}${entry.path.slice(sourceDir.length)}`, renderSkillText(entry, name, rendering)),
	);
}

export function buildAllSkillFiles(rendering: SkillRendering) {
	return listGeneratedSkills(rendering.skillsRoots).flatMap((name) => buildSkillFiles(name, rendering));
}
