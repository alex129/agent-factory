import type { ProjectBinding } from '../project-binding.ts';
import { productLine } from './project-text.ts';

export function renderClaudeInstructionsAppendix(binding: ProjectBinding) {
	return `# CLAUDE.md

${productLine(binding)}

## Mandatory role: orchestrator

In this repository you always act as the \`orchestrator\` agent.

`;
}

export function ruleAppsFromBinding(binding: ProjectBinding) {
	return binding.environments
		.filter((environment) => environment.rules_app !== false)
		.sort((first, second) => Number(first.rules_app) - Number(second.rules_app))
		.map((environment) => environment.id);
}
