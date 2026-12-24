import type { ProjectBinding } from '../project-binding.ts';

export function sourceRootsList(binding: ProjectBinding) {
	return binding.code_roots.map((root) => `\`${root}\``).join(', ');
}

export function namedConnectors(binding: ProjectBinding) {
	if (binding.tracker.connector === 'none') return `\`${binding.ci.forge_connector}\``;
	return `\`${binding.tracker.connector}\` and \`${binding.ci.forge_connector}\``;
}

function perDeveloperConnectors(binding: ProjectBinding) {
	return binding.product.per_developer_connectors.join(', ');
}

export function perDeveloperClause(binding: ProjectBinding) {
	return binding.product.per_developer_connectors.length === 0 ? '' : `; ${perDeveloperConnectors(binding)} is configured per developer`;
}

export function connectorsNote(binding: ProjectBinding) {
	const { tracker, ci } = binding;
	const hasTracker = tracker.connector !== 'none';
	const connectors = [...(hasTracker ? [tracker.name] : []), ci.forge, ...binding.product.per_developer_connectors].join(', ');
	const trackerNaming = hasTracker ? `the ${tracker.name} connector \`${tracker.connector}\` and ` : '';
	const trackerIds = hasTracker ? `\`mcp__${tracker.connector}__…\`, ` : '';
	return `Connect your own MCP connectors (${connectors}) in Codex — the harness declares none. Name ${trackerNaming}the ${ci.forge} connector \`${ci.forge_connector}\` so their tool ids match the skills (${trackerIds}\`mcp__${ci.forge_connector}__…\`)${perDeveloperClause(binding)}.`;
}
