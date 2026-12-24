import type { ProjectBinding } from '../project-binding.ts';
import { readSettingsEnv, readSettingsPermissionsAllow, settingsPermissionsDeny } from './claude-settings-values.ts';
import {
	hookCommand,
	readGlobalHandbackHooks,
	readGlobalHooks,
	readGlobalPostHooks,
	readGlobalSessionHooks,
	readGlobalStartHooks,
	readProjectStopHooks,
} from './hooks.ts';
import type { ClaudeProvider, NeutralRoles } from './types.ts';

const SETTINGS_PLANS_DIRECTORY = '.claude/plans';
const SETTINGS_MAIN_AGENT = 'orchestrator';

const SETTINGS_HANDBACK_MATCHER = 'SubagentHandback';
const SETTINGS_SESSION_EVENTS = ['UserPromptSubmit', 'Stop', 'SubagentStart', 'SubagentStop'];
const SETTINGS_START_EVENT = 'SessionStart';
const SETTINGS_STOP_EVENT = 'Stop';

function commandHooks(hookNames: string[], claude: ClaudeProvider) {
	return hookNames.map((hook) => ({
		type: 'command',
		command: hookCommand(hook, claude),
	}));
}

function settingsHookEntry(hookNames: string[], claude: ClaudeProvider) {
	return { matcher: claude.hook_matchers[0], hooks: commandHooks(hookNames, claude) };
}

function sessionHookEvents(sessionHooks: string[], claude: ClaudeProvider) {
	if (sessionHooks.length === 0) return {};
	return Object.fromEntries(SETTINGS_SESSION_EVENTS.map((event) => [event, [{ hooks: commandHooks(sessionHooks, claude) }]]));
}

function handbackHookEntries(handbackHooks: string[], claude: ClaudeProvider) {
	if (handbackHooks.length === 0) return [];
	return [{ matcher: SETTINGS_HANDBACK_MATCHER, hooks: commandHooks(handbackHooks, claude) }];
}

function startHookEvent(startHooks: string[], claude: ClaudeProvider) {
	if (startHooks.length === 0) return {};
	return { [SETTINGS_START_EVENT]: [{ hooks: commandHooks(startHooks, claude) }] };
}

function postToolHookEvent(postToolHooks: string[], claude: ClaudeProvider) {
	if (postToolHooks.length === 0) return {};
	return { PostToolUse: [settingsHookEntry(postToolHooks, claude)] };
}

type HookEvents = Record<string, unknown[] | undefined>;

function withStopHooks(events: HookEvents, stopHooks: string[], claude: ClaudeProvider) {
	if (stopHooks.length === 0) return events;
	return { ...events, [SETTINGS_STOP_EVENT]: [...(events[SETTINGS_STOP_EVENT] ?? []), { hooks: commandHooks(stopHooks, claude) }] };
}

function readSettingsHooks(neutral: NeutralRoles, repoRoot: string) {
	return {
		globalHooks: readGlobalHooks(neutral, repoRoot),
		postHooks: readGlobalPostHooks(neutral, repoRoot),
		sessionHooks: readGlobalSessionHooks(neutral, repoRoot),
		handbackHooks: readGlobalHandbackHooks(neutral, repoRoot),
		startHooks: readGlobalStartHooks(neutral, repoRoot),
		stopHooks: readProjectStopHooks(neutral, repoRoot),
	};
}

function hookEvents(neutral: NeutralRoles, repoRoot: string, claude: ClaudeProvider) {
	const { globalHooks, postHooks, sessionHooks, handbackHooks, startHooks, stopHooks } = readSettingsHooks(neutral, repoRoot);
	const preToolHooks = [...globalHooks, ...(neutral.roles[SETTINGS_MAIN_AGENT].session_hooks ?? [])];
	return () => {
		const events = {
			PreToolUse: [settingsHookEntry(preToolHooks, claude), ...handbackHookEntries(handbackHooks, claude)],
			...postToolHookEvent([...postHooks, ...sessionHooks], claude),
			...sessionHookEvents(sessionHooks, claude),
			...startHookEvent(startHooks, claude),
		};
		return withStopHooks(events, stopHooks, claude);
	};
}

export type SettingsSource = { neutral: NeutralRoles; repoRoot: string; claude: ClaudeProvider; binding: ProjectBinding };

export function buildSettings({ neutral, repoRoot, claude, binding }: SettingsSource) {
	const events = hookEvents(neutral, repoRoot, claude);
	const env = readSettingsEnv(claude);
	const allow = readSettingsPermissionsAllow(claude);
	const deny = settingsPermissionsDeny(claude, binding);
	const settings = {
		plansDirectory: SETTINGS_PLANS_DIRECTORY,
		agent: SETTINGS_MAIN_AGENT,
		...(Object.keys(env).length > 0 ? { env } : {}),
		...(allow.length > 0 || deny.length > 0 ? { permissions: { ...(allow.length > 0 ? { allow } : {}), ...(deny.length > 0 ? { deny } : {}) } } : {}),
		hooks: events(),
	};
	return `${JSON.stringify(settings, null, '\t')}\n`;
}
