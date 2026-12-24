import { hookCommand, hookFileLabel, hookFileOf, hookOrigin } from './hooks.ts';
import type { ClaudeProvider, RoleConfig } from './types.ts';

function roleHookCommand(hook: string, claude: ClaudeProvider, repoRoot: string) {
	const [name, ...args] = hook.trim().split(/\s+/);
	if (hookFileOf(repoRoot, claude.project_hooks, name) === undefined) {
		throw new Error(
			`${hookOrigin(claude.project_hooks, name)} lists role hook "${name}" but ${hookFileLabel(claude.project_hooks, name)} does not exist`,
		);
	}
	return [hookCommand(name, claude), ...args].join(' ');
}

function roleFields(role: string, neutral: RoleConfig, claude: ClaudeProvider) {
	const roleConfig = claude.roles[role];
	const effortValue = claude.effort[neutral.effort];
	return [
		`name: ${role}`,
		`description: ${roleConfig.description}`,
		`model: ${claude.tiers[neutral.tier]}`,
		`color: ${roleConfig.color}`,
		...(roleConfig.permission_mode ? [`permissionMode: ${roleConfig.permission_mode}`] : []),
		`maxTurns: ${roleConfig.max_turns}`,
		...(effortValue !== undefined ? [`effort: ${effortValue}`] : []),
		...(roleConfig.tools ? [`tools: ${roleConfig.tools}`] : []),
		...(roleConfig.disallowed_tools ? [`disallowedTools: ${roleConfig.disallowed_tools}`] : []),
	];
}

export function buildAgentFrontmatter(role: string, neutral: RoleConfig, claude: ClaudeProvider, repoRoot: string) {
	const lines = [
		...roleFields(role, neutral, claude),
		'hooks:',
		'  PreToolUse:',
		`    - matcher: "${claude.hook_matchers.join('|')}"`,
		'      hooks:',
		...(neutral.hooks ?? []).flatMap((hook) => [
			'        - type: command',
			`          command: ${JSON.stringify(roleHookCommand(hook, claude, repoRoot))}`,
		]),
	];
	return `---\n${lines.join('\n')}\n---\n`;
}
