import type { ProjectBinding } from '../project-binding.ts';
import { hookNameOf } from './hooks.ts';
import { PROJECT_HOOKS_ORIGIN } from './layout.ts';
import type { CoreRoles, NeutralRoles } from './types.ts';

function mergeHookList(core: string[] | undefined, project: string[] | undefined) {
	return core === undefined || Array.isArray(core) ? [...(core ?? []), ...(project ?? [])] : core;
}

export function withProjectHooks(neutral: CoreRoles, binding: ProjectBinding): NeutralRoles {
	const declared: NonNullable<ProjectBinding['hooks']> = binding.hooks ?? {};
	const roleHooks: Record<string, string[]> = declared.roles ?? {};
	for (const role of Object.keys(roleHooks)) {
		if (neutral.roles[role] === undefined) throw new Error(`${PROJECT_HOOKS_ORIGIN} › roles names role "${role}", which roles.yaml does not declare`);
	}
	const projectHooks = new Set(
		[...(declared.global ?? []), ...(declared.session_start ?? []), ...(declared.stop ?? []), ...Object.values(roleHooks).flat()].map(hookNameOf),
	);
	const roles = Object.fromEntries(
		Object.entries(neutral.roles).map(([role, config]) => [role, { ...config, hooks: [...(config.hooks ?? []), ...(roleHooks[role] ?? [])] }]),
	);
	return {
		...neutral,
		roles,
		global_hooks: mergeHookList(neutral.global_hooks, declared.global),
		global_start_hooks: mergeHookList(neutral.global_start_hooks, declared.session_start),
		project_stop_hooks: mergeHookList(neutral.global_stop_hooks, declared.stop),
		project_global_hooks: declared.global ?? [],
		project_role_hooks: roleHooks,
		core_role_hooks: Object.fromEntries(Object.entries(neutral.roles).map(([role, config]) => [role, config.hooks ?? []])),
		project_hooks: projectHooks,
	};
}
