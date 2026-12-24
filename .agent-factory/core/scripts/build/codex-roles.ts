import { REVIEW_PANEL_ROLES } from './roles.ts';

export const CODEX_AGENT_ROLES = ['developer', ...REVIEW_PANEL_ROLES, 'proposal-reviewer', 'revert-planner', 'deliverer', 'explore', 'verify-runner'];
export const CODEX_MAIN_AGENT = 'orchestrator';
export const CODEX_SANDBOX_MODE = 'workspace-write';
export const CODEX_READ_ONLY_SANDBOX_MODE = 'read-only';
export const CODEX_READ_ONLY_ROLES = ['explore'];
export const CODEX_NETWORK_ROLES = ['deliverer'];
export const CODEX_AGENTS_MAX_DEPTH = 1;

export const CODEX_ROLE_DESCRIPTIONS: Record<string, string> = {
	orchestrator:
		'Orchestrator. Reads the task, detects the environment, plans batches, delegates to developer and reviewer, and never writes code directly.',
	developer:
		"Develops one queue entry in one environment from the orchestrator's context digest in one cycle launch (the contract, then the red unit tests it commits, then every green batch in order without editing the red files, then the close work); also does review fix rounds, and reports to .agent-runs/.",
	reviewer:
		"Reviews one environment's diff of a block or pull request with three checklists: correctness and requirements; conventions, accessibility, domain and reuse; tests and stability; never edits code, never runs verification.",
	'proposal-reviewer':
		'Reviews the plan of one exploration note before any issue or code depends on it; never edits the note or code, never runs verification.',
	'reviewer-security':
		"Security reviewer of the review panel: reviews every block that touches backend, with every touched environment's digest, for tenant isolation, authorization, input bounds, raw queries, secrets, webhooks and outbound calls, and personal data; never edits code, never runs verification.",
	'design-reviewer':
		'Design reviewer of the review panel: compares each close capture with its design artboard at every width of the design index and records the differences a user notices as CRITICAL Design findings, minor ones as WARNING, and every missing capture as CRITICAL; never edits code, never runs verification.',
	'finding-verifier':
		'Read-only verifier of one review round: takes every finding the consolidation lists for verification, assumes each is false, traces the code and records CONFIRMED, REFUTED or UNPROVEN with a file:line reason; never edits code, never runs anything.',
	'revert-planner':
		'Assesses how reversible the database migrations a block or pull request adds or modifies are (🟢/🟡/🔴) and writes the Rollback section, in the report language of the project, the orchestrator copies into its final result and the PR body. Launched by the orchestrator only when migration folders are added or modified. Writes only .agent-runs/revert_<change>.md; NEVER edits code or migrations, NEVER asks questions, NEVER runs verification, NEVER blocks.',
	deliverer:
		"Delivers a block the orchestrator has finished: runs deliver-pr from the commits to a watched pull request from the orchestrator's result file, and hands back every failure that needs a code change. Writes only .agent-runs/; never edits code, tests or artifacts, never runs verification.",
	explore:
		'Read-only broad exploration. Answers a focused question at a stated breadth with file:line citations; never writes source, never runs verification.',
	'verify-runner':
		'Runs the verification commands of the environments the orchestrator names for one block and writes per command its PASS/FAIL and output tail to .agent-runs/; replies with the report path and a short PASS/FAIL block with the first failures. Never edits code, tests or artifacts, never fixes a failure, never asks.',
};
