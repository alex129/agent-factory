import type { ProjectBinding } from '../project-binding.ts';
import { findingVerifierAppendix, proposalReviewerAppendix, revertPlannerAppendix, reviewPanelLensAppendix } from './codex-appendix-reviewers.ts';
import { delivererAppendix, developerAppendix, exploreAppendix, orchestratorAppendix, verifyRunnerAppendix } from './codex-appendix-workers.ts';
import { namedConnectors, perDeveloperClause, sourceRootsList } from './codex-facts.ts';
import { productLine } from './project-text.ts';

export function renderCodexRoleAppendices(binding: ProjectBinding): Record<string, string> {
	return {
		orchestrator: orchestratorAppendix(binding),
		developer: developerAppendix(binding),
		reviewer: reviewPanelLensAppendix('reviewer', binding),
		'proposal-reviewer': proposalReviewerAppendix(binding),
		'reviewer-security': reviewPanelLensAppendix('reviewer-security', binding),
		'design-reviewer': reviewPanelLensAppendix('design-reviewer', binding),
		'finding-verifier': findingVerifierAppendix(binding),
		'revert-planner': revertPlannerAppendix(binding),
		deliverer: delivererAppendix(binding),
		explore: exploreAppendix(),
		'verify-runner': verifyRunnerAppendix(binding),
	};
}

export function renderCodexAgentsAppendix(binding: ProjectBinding) {
	return `# AGENTS.md — ${binding.product.agents_title}

${productLine(binding)}

## Agent harness — main-thread bootstrap (Codex)

You are running on the main thread, which is the **orchestrator** role. Before doing any work, read \`.codex/agents/orchestrator.md\` — it is the full orchestrator Orchestration Protocol — and follow it step by step without skipping steps.

- Record the batch plan, write in chat only its one short plan-ready line, and proceed without waiting. From the issue to the final result of \`$task\`, the only question in chat is the relay of the destructive-command guard's deny in an attended session. There is no \`AskUserQuestion\` tool: where a skill asks the user outside that run (for example \`explore\`), ask in chat and wait for the answer.
- Delegate with the \`spawn_agent\` tool, ALWAYS passing \`agent_type\` ∈ {\`"developer"\`, \`"reviewer"\`, \`"reviewer-security"\`, \`"design-reviewer"\`, \`"finding-verifier"\`, \`"proposal-reviewer"\`, \`"revert-planner"\`, \`"deliverer"\`, \`"verify-runner"\`, \`"explore"\`} — never role-less. Use \`"reviewer"\` (one per touched environment) and \`"reviewer-security"\` for the review panel, \`"finding-verifier"\` for its one verifier per round, and \`"proposal-reviewer"\` for the proposal audit. Use \`"developer"\` once per entry and environment for its \`cycle\` launch, and use it for fix-round batches. Use \`"verify-runner"\` for the verification, one per touched environment, \`"explore"\` for the read-only broad-exploration step before planning, \`"revert-planner"\` when the block adds or modifies migration folders and a pull request will be opened, and \`"deliverer"\` for the delivery. Continue a developer that replied \`intent -> <path>\` with \`followup_task\` to that same agent. A role-less sub-agent runs unrestricted, and the PreToolUse dispatcher treats a missing role as the orchestrator. Wait with \`wait_agent\` and read the status block each sub-agent replies with, opening its report only when the orchestrator body › Rules says, never any other inline chat text.
- You never write source yourself: a PreToolUse hook blocks writes to ${sourceRootsList(binding)} on the main thread. Delegate every code change to the developer.
- The repository root is \`$(git rev-parse --show-toplevel)\` (\`$CLAUDE_PROJECT_DIR\` does not exist on Codex). Skills live under \`.codex/skills/\`; the pipeline is invoked as \`$task\`.
- Each role's model and reasoning effort are fixed in \`.codex/config.toml\` and \`.codex/agents/*.toml\`. Connect your own MCP connectors and name them ${namedConnectors(binding)} so their tool ids match the skills${perDeveloperClause(binding)}.

`;
}
