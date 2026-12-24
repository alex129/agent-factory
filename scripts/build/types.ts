export type BuildFile = { path: string; content: Buffer; mode?: number };

export type Manifest = { files: BuildFile[]; deletions: string[]; managedDirs: string[] };

export type Tokens = Record<string, string>;

export type RoleConfig = {
	tier: string;
	effort: string;
	hooks?: string[];
	skills?: string[];
	batch_skills?: Record<string, string[]>;
	session_hooks?: string[];
};

export type CoreRoles = {
	roles: Record<string, RoleConfig>;
	global_hooks?: string[];
	global_post_hooks?: string[];
	global_session_hooks?: string[];
	global_start_hooks?: string[];
	global_stop_hooks?: string[];
	global_handback_hooks?: string[];
};

export type NeutralRoles = CoreRoles & {
	project_stop_hooks?: string[];
	project_global_hooks: string[];
	project_role_hooks: Record<string, string[]>;
	core_role_hooks: Record<string, string[]>;
	project_hooks: Set<string>;
};

export type ClaudeRole = {
	description: string;
	color: string;
	permission_mode?: string;
	max_turns: number;
	tools?: string;
	disallowed_tools?: string;
};

export type Provider = {
	tiers: Record<string, string>;
	effort: Record<string, string>;
	attribution: string;
	agent_name: string;
};

export type ClaudeProvider = Provider & {
	roles: Record<string, ClaudeRole>;
	hook_matchers: string[];
	hook_path: string;
	builtin_roles?: string[];
	env?: Record<string, string>;
	permissions_allow?: string[];
	permissions_deny?: string[];
	project_hooks: Set<string>;
};

export type BatchContext = {
	skills: Record<string, Record<string, string[]>>;
	skillsDir: string;
	referenced: Set<string>;
	slotsDir: string;
};
