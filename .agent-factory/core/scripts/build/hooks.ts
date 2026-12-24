import fs from 'node:fs';
import path from 'node:path';
import {
	CORE_HOOK_EXTENSION,
	coreDirOf,
	INSTALLED_HOOKS_DIR,
	PROJECT_HOOK_EXTENSION,
	PROJECT_HOOK_PATH,
	PROJECT_HOOKS_DIR,
	PROJECT_HOOKS_ORIGIN,
	SOURCE_HOOK_EXTENSION,
} from './layout.ts';
import type { ClaudeProvider, NeutralRoles } from './types.ts';

export function coreHooksOf(repoRoot: string) {
	const installed = path.join(repoRoot, INSTALLED_HOOKS_DIR);
	return fs.existsSync(installed)
		? { dir: installed, extension: CORE_HOOK_EXTENSION }
		: { dir: path.join(coreDirOf(repoRoot), 'hooks'), extension: SOURCE_HOOK_EXTENSION };
}

export function hookNamesIn(dir: string, extension = PROJECT_HOOK_EXTENSION) {
	if (!fs.existsSync(dir)) return [];
	return fs
		.readdirSync(dir)
		.filter((file) => file.endsWith(extension))
		.map((file) => file.slice(0, -extension.length));
}

export function hookNameOf(hook: string) {
	return hook.trim().split(/\s+/)[0];
}

export function hookFileOf(repoRoot: string, projectHooks: Set<string>, name: string) {
	const { dir, extension } = projectHooks.has(name)
		? { dir: path.join(repoRoot, PROJECT_HOOKS_DIR), extension: PROJECT_HOOK_EXTENSION }
		: coreHooksOf(repoRoot);
	const file = path.join(dir, `${name}${extension}`);
	return fs.existsSync(file) ? file : undefined;
}

export function hookOrigin(projectHooks: Set<string>, name: string) {
	return projectHooks.has(name) ? PROJECT_HOOKS_ORIGIN : '.agent-factory/core/roles.yaml';
}

export function hookFileLabel(projectHooks: Set<string>, name: string) {
	return projectHooks.has(name) ? `harness/hooks/${name}${PROJECT_HOOK_EXTENSION}` : `${INSTALLED_HOOKS_DIR}/${name}${CORE_HOOK_EXTENSION}`;
}

export function hookCommand(name: string, claude: ClaudeProvider) {
	return claude.project_hooks?.has(name)
		? `${PROJECT_HOOK_PATH}/${name}${PROJECT_HOOK_EXTENSION}`
		: `node "${claude.hook_path}/${name}${CORE_HOOK_EXTENSION}"`;
}

type HookListKey =
	| 'global_hooks'
	| 'global_post_hooks'
	| 'global_session_hooks'
	| 'global_start_hooks'
	| 'project_stop_hooks'
	| 'global_handback_hooks';

function readHookList(neutral: NeutralRoles, repoRoot: string, key: HookListKey, label: string) {
	const hooks = neutral[key] ?? [];
	if (!Array.isArray(hooks) || hooks.some((name) => typeof name !== 'string' || name.trim() === '')) {
		throw new Error(`.agent-factory/core/roles.yaml \`${key}\` must be a list of hook names`);
	}
	for (const name of hooks) {
		if (hookFileOf(repoRoot, neutral.project_hooks, name) === undefined) {
			throw new Error(
				`${hookOrigin(neutral.project_hooks, name)} lists ${label} "${name}" but ${hookFileLabel(neutral.project_hooks, name)} does not exist`,
			);
		}
	}
	return hooks;
}

export const readGlobalHooks = (neutral: NeutralRoles, repoRoot: string) => readHookList(neutral, repoRoot, 'global_hooks', 'global hook');

export const readGlobalPostHooks = (neutral: NeutralRoles, repoRoot: string) =>
	readHookList(neutral, repoRoot, 'global_post_hooks', 'global post hook');

export const readGlobalSessionHooks = (neutral: NeutralRoles, repoRoot: string) =>
	readHookList(neutral, repoRoot, 'global_session_hooks', 'global session hook');

export const readGlobalStartHooks = (neutral: NeutralRoles, repoRoot: string) =>
	readHookList(neutral, repoRoot, 'global_start_hooks', 'global start hook');

export const readProjectStopHooks = (neutral: NeutralRoles, repoRoot: string) => readHookList(neutral, repoRoot, 'project_stop_hooks', 'stop hook');

export const readGlobalHandbackHooks = (neutral: NeutralRoles, repoRoot: string) =>
	readHookList(neutral, repoRoot, 'global_handback_hooks', 'global handback hook');
