import type { ProjectBinding } from '../project-binding.ts';
import type { ClaudeProvider } from './types.ts';

export function readSettingsEnv(claude: ClaudeProvider) {
	const env = claude.env ?? {};
	const isMapping = typeof env === 'object' && env !== null && !Array.isArray(env);
	if (!isMapping || Object.values(env).some((value) => typeof value !== 'string')) {
		throw new Error('.agent-factory/core/providers/claude.yaml `env` must be a mapping of variable names to string values');
	}
	return env;
}

export function readSettingsPermissionsAllow(claude: ClaudeProvider) {
	const allow = claude.permissions_allow ?? [];
	if (!Array.isArray(allow) || allow.some((rule) => typeof rule !== 'string' || rule.trim() === '')) {
		throw new Error('.agent-factory/core/providers/claude.yaml `permissions_allow` must be a list of permission rules');
	}
	return allow;
}

function readSettingsPermissionsDeny(claude: ClaudeProvider) {
	const deny = claude.permissions_deny ?? [];
	if (!Array.isArray(deny) || deny.some((rule) => typeof rule !== 'string' || rule.trim() === '')) {
		throw new Error('.agent-factory/core/providers/claude.yaml `permissions_deny` must be a list of permission rules');
	}
	return deny;
}

export function settingsPermissionsDeny(claude: ClaudeProvider, binding: ProjectBinding) {
	const forgeRule = binding.ci.forge.toLowerCase() === 'github' ? [`mcp__${binding.ci.forge_connector}__merge_pull_request`] : [];
	return [...readSettingsPermissionsDeny(claude), ...(binding.permissions?.deny ?? []), ...forgeRule];
}
