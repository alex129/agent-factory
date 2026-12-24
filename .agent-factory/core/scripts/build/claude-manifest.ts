import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { loadProjectBinding, type ProjectBinding } from '../project-binding.ts';
import { renderClaudeInstructionsAppendix, ruleAppsFromBinding } from './appendix.ts';
import { assertBatchesReferenced, batchSkillsContext } from './batch-skills.ts';
import { buildAgentFrontmatter } from './claude-agents.ts';
import { buildSettings } from './claude-settings.ts';
import { claudeLaunchModels, claudeRoleTokens } from './claude-tokens.ts';
import { readText, textFile } from './files.ts';
import { applyGitattributes } from './git-files.ts';
import { CLAUDE_MODES_DIR, CLAUDE_SKILLS_DIR, coreDirOf } from './layout.ts';
import { readText as readTextOrEmpty } from '../run-state/files.ts';
import { loadNeutralRoles } from './neutral-roles.ts';
import { appendProjectSkills, renderProjectSkillsSection } from './project-skills-section.ts';
import { renderInstructions, renderRule } from './project-text.ts';
import { buildModeFiles, type RoleRendering, renderRole } from './render-role.ts';
import { AGENT_ROLES } from './roles.ts';
import { buildAllSkillFiles, skillTokens } from './skill-files.ts';
import { skillRoots } from './skill-dirs.ts';
import type { BuildFile, ClaudeProvider, Manifest, NeutralRoles } from './types.ts';

type ClaudeBuild = { repoRoot: string; neutral: NeutralRoles; claude: ClaudeProvider; rendering: RoleRendering };

function claudeBuild(repoRoot: string, binding: ProjectBinding): ClaudeBuild {
	const coreDir = coreDirOf(repoRoot);
	const neutral = loadNeutralRoles(repoRoot, binding);
	const claude: ClaudeProvider = {
		...parseYaml(readText(path.join(coreDir, 'providers', 'claude.yaml'))),
		project_hooks: neutral.project_hooks,
	};
	const batch = batchSkillsContext(neutral, repoRoot, CLAUDE_SKILLS_DIR);
	const tokens = claudeRoleTokens(claudeLaunchModels(neutral, claude));
	return { repoRoot, neutral, claude, rendering: { coreDir, binding, tokens, batch } };
}

function agentFiles({ repoRoot, neutral, claude, rendering }: ClaudeBuild) {
	const builtinRoles = claude.builtin_roles ?? [];
	const section = { repoRoot, skillsDir: CLAUDE_SKILLS_DIR, binding: rendering.binding };
	return AGENT_ROLES.filter((role) => !builtinRoles.includes(role)).map((role) => {
		const frontmatter = buildAgentFrontmatter(role, neutral.roles[role], claude, repoRoot);
		const body = renderRole(rendering, role);
		const skillsSection = renderProjectSkillsSection(section, neutral.roles[role].skills ?? []);
		return textFile(`.claude/agents/${role}.md`, frontmatter + appendProjectSkills(body, skillsSection));
	});
}

function skillAndModeFiles({ repoRoot, claude, rendering }: ClaudeBuild): BuildFile[] {
	const { binding, tokens, batch } = rendering;
	const modes = buildModeFiles(rendering, CLAUDE_MODES_DIR);
	const skills = buildAllSkillFiles({
		skillsRoots: skillRoots(repoRoot),
		outputDir: CLAUDE_SKILLS_DIR,
		tokens: skillTokens(claude, tokens),
		binding,
		batch,
	});
	assertBatchesReferenced(batch.skills, batch.referenced);
	return [...modes, ...skills];
}

function projectFiles({ repoRoot, neutral, claude, rendering }: ClaudeBuild) {
	const { binding } = rendering;
	const harnessDir = path.join(repoRoot, 'harness');
	const ruleApps = ruleAppsFromBinding(binding);
	const rules = ruleApps.map((app) => textFile(`.claude/rules/${app}.md`, renderRule(harnessDir, app, binding)));
	const settings = textFile('.claude/settings.json', buildSettings({ neutral, repoRoot, claude, binding }));
	const instructions = textFile('CLAUDE.md', renderClaudeInstructionsAppendix(binding) + renderInstructions(harnessDir, binding));
	const attributes = applyGitattributes(readTextOrEmpty(path.join(repoRoot, '.gitattributes')), ruleApps);
	return [...rules, settings, instructions, textFile('.gitattributes', attributes)];
}

export function buildClaudeManifest(repoRoot: string, binding: ProjectBinding = loadProjectBinding(repoRoot)): Manifest {
	const build = claudeBuild(repoRoot, binding);
	return {
		files: [...agentFiles(build), ...skillAndModeFiles(build), ...projectFiles(build)],
		deletions: ['.claude/commands', '.claude/hooks'],
		managedDirs: ['.claude/agents', CLAUDE_MODES_DIR, '.claude/skills', '.claude/rules'],
	};
}
