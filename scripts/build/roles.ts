import path from 'node:path';

export const REVIEW_PANEL_ROLES = ['reviewer', 'reviewer-security', 'design-reviewer', 'finding-verifier'];

export const AGENT_ROLES = ['orchestrator', 'developer', ...REVIEW_PANEL_ROLES, 'proposal-reviewer', 'revert-planner', 'deliverer', 'verify-runner'];

export const PROCESS_SKILLS = ['task', 'deliver-pr', 'code-review-pr', 'plan-audit', 'explore', 'create-issue', 'setup', 'explore-implement'];

export function coreTextDirectories(rolesDir: string, skillsDir: string, join: (...parts: string[]) => string = path.join) {
	return [rolesDir, ...PROCESS_SKILLS.map((name) => join(skillsDir, name))];
}
