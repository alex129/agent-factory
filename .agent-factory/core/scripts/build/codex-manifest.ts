import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { loadProjectBinding, type ProjectBinding } from '../project-binding.ts';
import { readText as readTextOrEmpty } from '../run-state/files.ts';
import { ruleAppsFromBinding } from './appendix.ts';
import { assertBatchesReferenced, batchSkillsContext } from './batch-skills.ts';
import { buildCodexAgentToml, buildCodexConfig, type CodexBuild, orchestratorInstructions } from './codex-agents.ts';
import { renderCodexAgentsAppendix, renderCodexRoleAppendices } from './codex-appendices.ts';
import { CODEX_HOOKS_JSON, renderCodexDispatch } from './codex-hooks.ts';
import { CODEX_AGENT_ROLES } from './codex-roles.ts';
import { CODEX_ROLE_TOKENS } from './codex-tokens.ts';
import { readText, textFile } from './files.ts';
import { applyGitignore } from './git-files.ts';
import { readGlobalHooks } from './hooks.ts';
import { CODEX_MODES_DIR, CODEX_SKILLS_DIR, coreDirOf } from './layout.ts';
import { loadNeutralRoles } from './neutral-roles.ts';
import { renderInstructions, renderRule } from './project-text.ts';
import { buildModeFiles } from './render-role.ts';
import { skillRoots } from './skill-dirs.ts';
import { buildAllSkillFiles, skillTokens } from './skill-files.ts';
import type { BuildFile, Manifest, NeutralRoles, Provider } from './types.ts';

function stripFrontmatter(text: string) {
	if (!text.startsWith('---\n')) return text;
	const end = text.indexOf('\n---\n', 4);
	if (end === -1) return text;
	return text.slice(end + 5).replace(/^\n+/, '');
}

type CodexContext = CodexBuild & { neutral: NeutralRoles };

function codexContext(repoRoot: string, binding: ProjectBinding): CodexContext {
	const coreDir = coreDirOf(repoRoot);
	const neutral = loadNeutralRoles(repoRoot, binding);
	const codex: Provider = parseYaml(readText(path.join(coreDir, 'providers', 'codex.yaml')));
	const appendices = renderCodexRoleAppendices(binding);
	const batch = batchSkillsContext(neutral, repoRoot, CODEX_SKILLS_DIR);
	return { repoRoot, neutral, codex, appendices, rendering: { coreDir, binding, tokens: CODEX_ROLE_TOKENS, batch } };
}

function agentFiles(build: CodexContext) {
	const config = textFile('.codex/config.toml', buildCodexConfig(build.neutral, build.codex));
	const agents = CODEX_AGENT_ROLES.map((role) => textFile(`.codex/agents/${role}.toml`, buildCodexAgentToml(role, build)));
	return [config, ...agents, textFile('.codex/agents/orchestrator.md', orchestratorInstructions(build))];
}

function hookFiles({ repoRoot, neutral }: CodexContext) {
	return [
		textFile('.codex/hooks.json', CODEX_HOOKS_JSON),
		textFile('.codex/hooks/dispatch.json', renderCodexDispatch(readGlobalHooks(neutral, repoRoot), neutral)),
	];
}

function skillFiles({ repoRoot, codex, rendering }: CodexContext) {
	const { binding, tokens, batch } = rendering;
	const skills = buildAllSkillFiles({
		skillsRoots: skillRoots(repoRoot),
		outputDir: CODEX_SKILLS_DIR,
		tokens: skillTokens(codex, tokens),
		binding,
		batch,
	});
	assertBatchesReferenced(batch.skills, batch.referenced);
	return skills;
}

function projectFiles({ repoRoot, rendering: { binding } }: CodexContext): BuildFile[] {
	const harnessDir = path.join(repoRoot, 'harness');
	const instructions = textFile('AGENTS.md', renderCodexAgentsAppendix(binding) + renderInstructions(harnessDir, binding));
	const rules = ruleAppsFromBinding(binding).map((app) => textFile(`apps/${app}/AGENTS.md`, stripFrontmatter(renderRule(harnessDir, app, binding))));
	const gitignore = textFile('.gitignore', applyGitignore(readTextOrEmpty(path.join(repoRoot, '.gitignore'))));
	return [instructions, ...rules, gitignore];
}

export function buildCodexManifest(repoRoot: string, binding: ProjectBinding = loadProjectBinding(repoRoot)): Manifest {
	const build = codexContext(repoRoot, binding);
	const files = [
		...agentFiles(build),
		...buildModeFiles(build.rendering, CODEX_MODES_DIR),
		...hookFiles(build),
		...skillFiles(build),
		...projectFiles(build),
	];
	return {
		files,
		deletions: [],
		managedDirs: ['.codex/agents', CODEX_MODES_DIR, '.codex/hooks', '.codex/skills'],
	};
}
