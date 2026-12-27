import type { EnvironmentTest } from './test-declarations.ts';

export type ProjectEnvironment = {
	id: string;
	label: string;
	tasks_rank: number;
	explore_signal: string;
	paths: string[];
	docs: { path: string; read_in_full: string[]; conventions: string };
	skills: { topic: string; names: string[] }[];
	checks?: string[];
	batch: { green_batches: string; strategy: string; parallel: string };
	rules_app: number | false;
	security_review: boolean;
	domain_design_paths: string[];
	domain_design_skills: string[];
	ui?: { source: string; captures?: boolean };
	tests: EnvironmentTest[];
};

export type HookLists = { session_start?: string[]; stop?: string[]; global?: string[]; roles?: Record<string, string[]> };

export type ProjectBinding = {
	hooks?: HookLists;
	harness?: { docs: { path: string; read_in_full: string[] } };
	product: { name: string; description: string; agents_title: string; per_developer_connectors: string[] };
	toolchain: { package_manager: string; unit_test_runner: string };
	environments: ProjectEnvironment[];
	tests: {
		support: string[];
		ui_evidence_dir: string;
		services_check?: string;
		verification: {
			package_typecheck: string;
			dist_packages: string[];
			dist_build?: string;
			harness_build?: string;
			harness_check?: string;
			harness_test?: string;
			harness?: string;
		};
	};
	migrations: Record<string, string>;
	ci: {
		forge: string;
		forge_connector: string;
		forge_url?: string;
		ui_evidence?: { branch?: string; comment_marker?: string };
		lint_files: string;
		format_files: string;
		base_branch?: string;
		main_branch?: string;
		lint_config?: string | string[];
	};
	design?: { conventions?: string };
	permissions?: { deny?: string[] };
	graph?: { setup?: string; install?: string; install_fallback?: string; covers?: string };
	lsp?: { languages: string[] };
	conventions: string[];
	code_roots: string[];
	role_skills?: Record<string, string[]>;
	role_batch_skills?: Record<string, Record<string, string[]>>;
	tracker: { name: string; issue_prefix: string; connector: string };
	reports: { templates: { doubt: string } };
	telemetry: { receiver_id: string; events_log: string };
};
