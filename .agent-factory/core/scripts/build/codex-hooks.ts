import { hookNameOf } from './hooks.ts';
import type { NeutralRoles } from './types.ts';

const CODEX_MAIN_ROLE = 'orchestrator';

export function renderCodexDispatch(globalHooks: string[], neutral: NeutralRoles) {
	const roles = Object.fromEntries(
		Object.entries(neutral.core_role_hooks).map(([role, hooks]) => [role, role === CODEX_MAIN_ROLE ? hooks.map(hookNameOf) : hooks]),
	);
	const dispatch = {
		global: globalHooks.filter((name) => !neutral.project_hooks.has(name)),
		project_global: neutral.project_global_hooks,
		roles,
		project_roles: neutral.project_role_hooks,
	};
	return `${JSON.stringify(dispatch, null, '\t')}\n`;
}

const CODEX_DISPATCH_COMMAND = 'node "$(git rev-parse --show-toplevel)/.agent-factory/bin/hooks/codex-dispatch.mjs"';
const CODEX_DISPATCH_TIMEOUT = 30;

const CODEX_REQUIRE_END_COMMAND = 'node "$(git rev-parse --show-toplevel)/.agent-factory/bin/hooks/require-end.mjs"';

export const CODEX_HOOKS_JSON = `{
	"hooks": {
		"PreToolUse": [
			{
				"matcher": "Bash",
				"hooks": [
					{
						"type": "command",
						"command": ${JSON.stringify(CODEX_DISPATCH_COMMAND)},
						"timeout": ${CODEX_DISPATCH_TIMEOUT},
						"statusMessage": "Evaluating Bash command against harness policy"
					}
				]
			},
			{
				"matcher": "apply_patch",
				"hooks": [
					{
						"type": "command",
						"command": ${JSON.stringify(CODEX_DISPATCH_COMMAND)},
						"timeout": ${CODEX_DISPATCH_TIMEOUT},
						"statusMessage": "Evaluating apply_patch target against harness policy"
					}
				]
			}
		],
		"Stop": [
			{
				"hooks": [
					{
						"type": "command",
						"command": ${JSON.stringify(CODEX_REQUIRE_END_COMMAND)}
					}
				]
			}
		]
	}
}
`;
