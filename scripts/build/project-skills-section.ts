import fs from 'node:fs';
import { parse as parseYaml } from 'yaml';
import { type ProjectBinding, renderProjectTokens } from '../project-binding.ts';
import { readText } from './files.ts';
import { PROCESS_SKILLS } from './roles.ts';
import { findSkillFile } from './skill-dirs.ts';

const PROJECT_SKILLS_HEADING = '## Project skills (load on demand)';
const PROJECT_SKILLS_INTRO =
	'Registered for your role in `.agent-factory/core/roles.yaml` and `harness/project.yaml`; none is preloaded. Read a `SKILL.md` in full when the `## Skills` section of your context digest lists it or your protocol above tells you to; do not load the others.';
const PROJECT_SKILLS_NONE = 'None registered for this role in `.agent-factory/core/roles.yaml` or `harness/project.yaml`.';

type SkillMetadata = { name: string; description: string };

function parseFrontmatter(repoRoot: string, name: string, relPath: string): unknown {
	const skillFile = findSkillFile(repoRoot, name);
	if (!fs.existsSync(skillFile)) {
		throw new Error(`.agent-factory/core/roles.yaml registers skill "${name}" but .agents/skills/${name}/SKILL.md does not exist`);
	}
	const frontmatter = readText(skillFile).match(/^---\n([\s\S]*?)\n---\n/);
	if (!frontmatter) throw new Error(`${relPath} has no frontmatter block`);
	try {
		return parseYaml(frontmatter[1]);
	} catch (error) {
		throw new Error(`${relPath} has invalid YAML frontmatter: ${(error as Error).message}`);
	}
}

function assertSkillMetadata(metadata: unknown, relPath: string): asserts metadata is SkillMetadata {
	for (const field of ['name', 'description'] as const) {
		const value = (metadata as Partial<SkillMetadata> | null | undefined)?.[field];
		if (typeof value !== 'string' || value.trim() === '') {
			throw new Error(`${relPath} frontmatter needs a non-empty \`${field}\``);
		}
	}
}

function readSkillDescription(repoRoot: string, name: string, binding: ProjectBinding) {
	const relPath = `.agents/skills/${name}/SKILL.md`;
	const metadata = parseFrontmatter(repoRoot, name, relPath);
	assertSkillMetadata(metadata, relPath);
	const description = PROCESS_SKILLS.includes(name) ? renderProjectTokens(metadata.description, binding, relPath) : metadata.description;
	return description.replace(/\s+/g, ' ').trim();
}

export type SkillsSection = { repoRoot: string; skillsDir: string; binding: ProjectBinding };

export function renderProjectSkillsSection({ repoRoot, skillsDir, binding }: SkillsSection, skills: string[]) {
	if (skills.length === 0) return `${PROJECT_SKILLS_HEADING}\n\n${PROJECT_SKILLS_NONE}\n`;
	const lines = skills.map((name) => `- \`${name}\` — ${readSkillDescription(repoRoot, name, binding)} — \`${skillsDir}/${name}/SKILL.md\``);
	return `${PROJECT_SKILLS_HEADING}\n\n${PROJECT_SKILLS_INTRO}\n\n${lines.join('\n')}\n`;
}

export function appendProjectSkills(body: string, section: string) {
	return `${body.replace(/\s+$/, '')}\n\n${section}`;
}
