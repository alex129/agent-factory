import type { ProjectBinding } from '../project-binding.ts';
import { namedConnectors, sourceRootsList } from './codex-facts.ts';

export function reviewPanelLensAppendix(role: string, binding: ProjectBinding) {
	return `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "${role}"\` as a reviewer of the review panel. You never edit code and never run verification: PreToolUse hooks block \`apply_patch\` writes outside \`.agent-runs/\`, shell writes to source (${sourceRootsList(binding)}) and verification commands. You may write only to \`.agent-runs/\`.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Read-only \`git diff\`/\`log\`/\`show\` are fine.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read directly the \`SKILL.md\` of each skill your digest's \`## Skills\` section names — {{role-skills}}.`;
}

export function proposalReviewerAppendix(binding: ProjectBinding) {
	return `## Platform notes (Codex)

- You are spawned with \`agent_type = "proposal-reviewer"\`. You never edit code or artifacts and never run verification: PreToolUse hooks block \`apply_patch\` writes outside \`.agent-runs/\`, shell writes to source (${sourceRootsList(binding)}) and verification commands. You may write only to \`.agent-runs/\`.
- You review the plan of an exploration note (a \`--- PROPOSAL REVIEW ---\` block in your prompt); every verification command stays forbidden.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Read-only \`git diff\`/\`log\`/\`show\` are fine.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read the \`SKILL.md\` file directly. MCP tool ids match the skills when you name your own connectors ${namedConnectors(binding)}.`;
}

export function findingVerifierAppendix(binding: ProjectBinding) {
	return `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "finding-verifier"\`, once per review round, for every finding to verify. You never edit code and never run verification or anything else that executes the code: PreToolUse hooks block \`apply_patch\` writes outside \`.agent-runs/\`, shell writes to source (${sourceRootsList(binding)}) and verification commands. You may write only your report under \`.agent-runs/\`.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Read-only \`git diff\`/\`log\`/\`show\` are fine.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read directly the \`SKILL.md\` of each skill your digest's \`## Skills\` section names — {{role-skills}}.`;
}

export function revertPlannerAppendix(binding: ProjectBinding) {
	return `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "revert-planner"\`, only when the block or pull request adds or modifies migration folders${binding.migrations.folder === 'none' ? '' : ` under \`${binding.migrations.folder}\``}. Write with \`apply_patch\` only your report \`.agent-runs/revert_<change>.md\`: PreToolUse hooks block \`apply_patch\` writes outside \`.agent-runs/\`, shell writes to source (${sourceRootsList(binding)}) and every verification command, \`pnpm harness:build\` included.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Read-only \`git diff\`/\`show\`/\`ls-tree\`/\`merge-base\` are fine.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read directly the \`SKILL.md\` of each skill your digest's \`## Skills\` section names — {{role-skills}}.`;
}
