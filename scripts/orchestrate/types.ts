import type { EnvironmentTest } from '../project-binding.ts';

export type Environment = {
	id: string;
	paths: string[];
	ui?: unknown;
	security_review?: boolean;
	domain_design_paths?: string[];
	checks?: string[];
};

export type Binding = {
	ci: { base_branch?: string; review_excluded_paths?: string[]; ui_evidence?: { branch?: string } };
	environments: (Environment & { tests: EnvironmentTest[] })[];
	harness?: unknown;
	tests: {
		verification: { harness: string; harness_test: string; dist_build?: string };
		ui_evidence_dir?: string;
	};
	telemetry: { events_log: string };
	migrations?: { folder?: string; lock_file?: string };
	graph?: unknown;
	lsp?: unknown;
	reports?: { sections?: { rollback?: string } };
};

export type Batch = { tasks: string[]; risk: string };

export type EnvPlan = {
	env: string;
	exempt?: boolean;
	red?: string[];
	green?: Batch[];
	close?: string[];
	ui?: boolean;
	skills?: string[];
	docSections?: string[];
	protectedTests?: string[];
};

export type Entry = { id: string; type: string; scope: string; summary: string; title?: string; envs: EnvPlan[] };

export type Plan = { issue?: string; environments?: string[]; entries: Entry[] };

export type CommandContext = { cwd: string; now: () => Date; entryUrl: string };

export type Run = CommandContext & {
	modes: string;
	noPr: boolean;
	change: string;
	binding: Binding;
	plan: Plan | null;
	files: string[];
	reports: string[];
	pushes: string[];
	afterPanel: string[];
	afterApproval: boolean;
	verifyRuns: number;
	takenVerifications: Set<number>;
	round: number;
	head?: string;
	follow?: string;
	recordFile?: string;
	finalRun?: string;
};

export type Step = {
	id: string;
	title: string;
	fragments?: string[];
	notes?: string[];
	launches?: PreparedLaunch[];
	commands?: string[];
	last?: boolean;
};

export type Launch = { role: string; name: string; report: string; stale?: string[]; text: () => string };

export type PreparedLaunch = { role: string; file: string; name: string };

export type SlotText = { report: string; previous: string[]; answers: string[]; owed: string[] };

export type Slot = {
	name: string;
	stem: string;
	env: string;
	intents: string[];
	text: (input: SlotText) => string;
	entry?: Entry;
	plan?: EnvPlan;
	owned?: string[];
};

export type SlotResult = { slot: Slot; name: string; reports: string[]; fresh?: boolean; launch?: Launch };

export type Accepted = SlotResult & { others: SlotResult[] };

export type State = {
	round: number;
	base: string;
	delivery: number;
	review: boolean;
	fixedAfterDelivery?: boolean;
	end: string | null;
	stop: string | null;
};
