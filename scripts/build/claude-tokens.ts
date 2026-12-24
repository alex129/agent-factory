import { CLAUDE_MODES_DIR, CLAUDE_SKILLS_DIR } from './layout.ts';
import { AGENT_ROLES } from './roles.ts';
import type { ClaudeProvider, CoreRoles, Tokens } from './types.ts';

const CLAUDE_MODEL_ALIAS = /^claude-([a-z]+)-/;

const CLAUDE_EXPLORE = 'Explore';

const LAUNCHED_ROLES = [...AGENT_ROLES.filter((role) => role !== 'orchestrator'), 'explore'];

function claudeModelAlias(neutral: CoreRoles, claude: ClaudeProvider, role: string) {
	const slug = claude.tiers[neutral.roles[role].tier];
	const alias = slug?.match(CLAUDE_MODEL_ALIAS)?.[1];
	if (alias === undefined)
		throw new Error(`.agent-factory/core/providers/claude.yaml maps the ${role} tier to "${slug}", which names no Agent model alias`);
	return alias;
}

export function claudeLaunchModels(neutral: CoreRoles, claude: ClaudeProvider) {
	return Object.fromEntries(LAUNCHED_ROLES.map((role) => [role, claudeModelAlias(neutral, claude, role)]));
}

const claudeExploreLaunch = (exploreModel: string) =>
	`an \`Agent\` call to the built-in \`${CLAUDE_EXPLORE}\` with \`model: "${exploreModel}"\` and \`run_in_background: false\`; that model is the explore role's \`roles.yaml\` tier (the built-in agent has no agent file and so no tier of its own: without that model it runs on the session model)`;

function claudeLaunchModelRule(launchModels: Tokens) {
	const lines = LAUNCHED_ROLES.map((role) => `  - \`${role === 'explore' ? CLAUDE_EXPLORE : role}\`: \`model: "${launchModels[role]}"\``);
	const rule = `ALWAYS pass the \`Agent\` tool's \`model\` on every sub-agent launch, set to the launched role's alias below (its \`roles.yaml\` tier mapped through \`.agent-factory/core/providers/claude.yaml\` › \`tiers\`), and NEVER pass an effort override. \`${CLAUDE_EXPLORE}\` is launched with ${claudeExploreLaunch(launchModels.explore)}.`;
	return [rule, ...lines].join('\n');
}

export const claudeRoleTokens = (launchModels: Tokens) => ({
	'{{launch-model-rule}}': claudeLaunchModelRule(launchModels),
	'{{explore}}': CLAUDE_EXPLORE,
	'{{explore-launch}}': claudeExploreLaunch(launchModels.explore),
	'{{agents-dir}}': '.claude/agents',
	'{{skills-dir}}': CLAUDE_SKILLS_DIR,
	'{{modes-dir}}': CLAUDE_MODES_DIR,
	'{{continue-agent}}': "`SendMessage` addressed to that agent's id (the id returned when you launched it)",
	'{{foreground-launch}}': "an `Agent` call with its role's `model` (your role body › Rules) and `run_in_background: false`",
	'{{reuse-agent}}':
		'launch a fresh agent of the same role and environment in the foreground with its template, the `Digest: <path>` line and a handover (the report paths of the batches done, the files they changed, the Decisions that bear on its work), never a continuation: a `SendMessage` returns at once and its reply arrives only after you end your turn',
	'{{token-log}}':
		"Run `node .agent-factory/bin/hooks/start-otel-receiver.mjs </dev/null` as a foreground command, never with the shell tool's background option; it starts nothing when this project's receiver answers. Never pass `--no-tokens` to `init`.",
	'{{explicit-model}}':
		"For every sub-agent, pass its role's alias as the orchestrator's Rules list it (`.claude/agents/orchestrator.md` › Rules) as the Agent tool's `model`, never the frontmatter `model` of its agent file (a full model ID, which the Agent tool does not take). State in the run output the model of each role.",
});
