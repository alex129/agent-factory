import { CODEX_MODES_DIR, CODEX_SKILLS_DIR } from './layout.ts';

const CODEX_EXPLORE_LAUNCH = '`spawn_agent` of the `explore` agent followed by `wait_agent` on it, on its `roles.yaml` tier with no model argument';

export const CODEX_ROLE_TOKENS = {
	'{{launch-model-rule}}': `NEVER pass a \`model\`, tier or effort override when launching a sub-agent: every role runs on its \`roles.yaml\` tier. The one exception is \`explore\`, launched with ${CODEX_EXPLORE_LAUNCH}.`,
	'{{explore}}': 'explore',
	'{{explore-launch}}': CODEX_EXPLORE_LAUNCH,
	'{{agents-dir}}': '.codex/agents',
	'{{skills-dir}}': CODEX_SKILLS_DIR,
	'{{modes-dir}}': CODEX_MODES_DIR,
	'{{continue-agent}}': '`followup_task` addressed to that same agent',
	'{{foreground-launch}}': '`spawn_agent` followed by `wait_agent` on it',
	'{{reuse-agent}}':
		"continue it with `followup_task` addressed to that same agent and `wait_agent` for its reply, sending the next template's prompt and only the digest sections that changed, never the whole digest",
	'{{token-log}}':
		'This run has no telemetry: start no receiver and pass `--no-tokens` to `init`, which then creates no `tokens.md` (its tokens are null with the reason `Codex`).',
	'{{explicit-model}}':
		"For every sub-agent, read `.claude/agents/<role>.md` from the working tree and pass its frontmatter `model` as the Agent tool's `model` (definitions registered at session start may be stale). State in the run output the model of each role.",
};
