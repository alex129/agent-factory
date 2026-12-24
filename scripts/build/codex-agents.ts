import {
	CODEX_AGENT_ROLES,
	CODEX_AGENTS_MAX_DEPTH,
	CODEX_MAIN_AGENT,
	CODEX_NETWORK_ROLES,
	CODEX_READ_ONLY_ROLES,
	CODEX_READ_ONLY_SANDBOX_MODE,
	CODEX_ROLE_DESCRIPTIONS,
	CODEX_SANDBOX_MODE,
} from './codex-roles.ts';
import { appendProjectSkills, renderProjectSkillsSection } from './project-skills-section.ts';
import { renderRoleBody } from './project-text.ts';
import { type RoleRendering, renderRole } from './render-role.ts';
import { CODEX_SKILLS_DIR } from './layout.ts';
import type { CoreRoles, Provider } from './types.ts';

function composeRoleInstructions(body: string, appendix: string) {
	return `${body.replace(/^\n+/, '').replace(/\s+$/, '')}\n\n${appendix}\n`;
}

function tomlString(value: string) {
	return `"${value.split('\\').join('\\\\').split('"').join('\\"')}"`;
}

function tomlMultiline(value: string) {
	return `'''\n${value}'''`;
}

export function buildCodexConfig(neutral: CoreRoles, codex: Provider) {
	const lines: string[] = [];
	lines.push(`model = ${tomlString(codex.tiers[neutral.roles[CODEX_MAIN_AGENT].tier])}`);
	lines.push(`model_reasoning_effort = ${tomlString(codex.effort[neutral.roles[CODEX_MAIN_AGENT].effort])}`);
	lines.push('');
	lines.push('[agents]');
	lines.push(`max_depth = ${CODEX_AGENTS_MAX_DEPTH}`);
	for (const role of CODEX_AGENT_ROLES) {
		lines.push('');
		lines.push(`[agents.${role}]`);
		lines.push(`description = ${tomlString(CODEX_ROLE_DESCRIPTIONS[role])}`);
		lines.push(`model = ${tomlString(codex.tiers[neutral.roles[role].tier])}`);
		lines.push(`model_reasoning_effort = ${tomlString(codex.effort[neutral.roles[role].effort])}`);
		lines.push(`config_file = "./agents/${role}.toml"`);
	}
	return `${lines.join('\n')}\n`;
}

function listSkillsAsAlternatives(skills: string[]) {
	const quoted = skills.map((skill) => `\`${skill}\``);
	if (quoted.length <= 1) return quoted.join('');
	return `${quoted.slice(0, -1).join(', ')} or ${quoted[quoted.length - 1]}`;
}

function renderCodexAppendix(role: string, neutral: CoreRoles, appendices: Record<string, string>) {
	const skills = neutral.roles[role].skills ?? [];
	return renderRoleBody(appendices[role], { '{{role-skills}}': listSkillsAsAlternatives(skills) });
}

export type CodexBuild = {
	repoRoot: string;
	neutral: CoreRoles;
	codex: Provider;
	appendices: Record<string, string>;
	rendering: RoleRendering;
};

export function buildCodexRoleBody(role: string, { repoRoot, neutral, rendering }: CodexBuild) {
	const body = renderRole(rendering, role);
	const section = { repoRoot, skillsDir: CODEX_SKILLS_DIR, binding: rendering.binding };
	return appendProjectSkills(body, renderProjectSkillsSection(section, neutral.roles[role].skills ?? []));
}

export function orchestratorInstructions(build: CodexBuild) {
	return composeRoleInstructions(buildCodexRoleBody(CODEX_MAIN_AGENT, build), build.appendices.orchestrator);
}

export function buildCodexAgentToml(role: string, build: CodexBuild) {
	const { neutral, codex, appendices } = build;
	const sandboxMode = CODEX_READ_ONLY_ROLES.includes(role) ? CODEX_READ_ONLY_SANDBOX_MODE : CODEX_SANDBOX_MODE;
	const lines = [
		`description = ${tomlString(CODEX_ROLE_DESCRIPTIONS[role])}`,
		`model = ${tomlString(codex.tiers[neutral.roles[role].tier])}`,
		`model_reasoning_effort = ${tomlString(codex.effort[neutral.roles[role].effort])}`,
		`sandbox_mode = ${tomlString(sandboxMode)}`,
	];
	if (role !== CODEX_MAIN_AGENT) {
		const body = buildCodexRoleBody(role, build);
		const instructions = composeRoleInstructions(body, renderCodexAppendix(role, neutral, appendices));
		lines.push(`developer_instructions = ${tomlMultiline(instructions)}`);
	}
	if (CODEX_NETWORK_ROLES.includes(role)) {
		lines.push('', '[sandbox_workspace_write]', 'network_access = true');
	}
	return `${lines.join('\n')}\n`;
}
