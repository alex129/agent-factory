import type { ProjectBinding } from '../project-binding.ts';
import { developerAllowedRuns, developerHarnessRunsNote } from './codex-developer-runs.ts';
import { connectorsNote, namedConnectors, sourceRootsList } from './codex-facts.ts';
import { CODEX_MODES_DIR } from './layout.ts';

export function orchestratorAppendix(binding: ProjectBinding) {
	return `## Platform notes (Codex)

- You run on the main thread as the orchestrator. Delegate with the \`spawn_agent\` tool, ALWAYS passing \`agent_type\` ∈ {\`"developer"\`, \`"reviewer"\`, \`"reviewer-security"\`, \`"design-reviewer"\`, \`"finding-verifier"\`, \`"proposal-reviewer"\`, \`"revert-planner"\`, \`"deliverer"\`, \`"verify-runner"\`, \`"explore"\`} — never role-less. Use \`"reviewer"\` (one per touched environment) and \`"reviewer-security"\` for the review panel, \`"finding-verifier"\` for its one verifier per round, and \`"proposal-reviewer"\` for the proposal audit. Use \`"developer"\` once per entry and environment for its \`cycle\` launch (the contract, the red unit tests, every green batch in order, then the close work), and use it for fix-round batches. Use \`"verify-runner"\` for the verification, one per touched environment. The orchestrator body's loop names each launch. Use \`"explore"\` for the read-only broad-exploration step before planning (the equivalent of a built-in explorer): it reads across the repo and returns findings with \`file:line\`, never writing source or running verification. Use \`"revert-planner"\` when the block adds or modifies migration folders and a pull request will be opened, and \`"deliverer"\` for the delivery: when it replies \`blocked\`, run its handback and spawn a new deliverer. A sub-agent spawned without a role runs unrestricted, and the PreToolUse dispatcher treats a missing role as the orchestrator (the most write-restricted policy). Wait with \`wait_agent\` and read the status block each sub-agent replies with, opening its report only when your role body › Rules says, never any other inline chat text.
- When a high-risk developer replies \`intent -> <path>\`, it has stopped and is waiting: after judging the intent report, continue that **same** agent with \`followup_task\`, sending \`OK\` or your correction, then \`wait_agent\` again for its \`done\`/\`blocked\` reply. Never spawn a new developer to continue a pending intent.
- There is no \`AskUserQuestion\` tool: ask the user directly in chat and wait for the answer — the chat substitute for every skill that asks the user. From the issue to the final result of \`$task\`, the only question asked in chat is the relay of the destructive-command guard's deny in an attended session, as \`steps/plan.md\` of the orchestrator words it.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read the \`SKILL.md\` file directly when the protocol calls for one. The pipeline is invoked as \`$task\`.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Editing goes through \`apply_patch\`, and the source-write and verification hooks apply exactly as on Claude.
- ${connectorsNote(binding)}`;
}

export function developerAppendix(binding: ProjectBinding) {
	return `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "developer"\`, once per queue entry and environment, and continued with \`followup_task\` for the next launch. Write files with \`apply_patch\`. A PreToolUse hook allows only these scoped runs, each one simple command with no chaining: ${developerAllowedRuns(binding)}. Whole suites, directories, shards and package test/e2e scripts are blocked. Scoped checks are feedback for you; the orchestrator runs the full verification gate.${developerHarnessRunsNote(binding)}
- In a \`cycle\` launch (the launch file's first line is \`cycle\`), follow the cycle mode file \`${CODEX_MODES_DIR}/developer/cycle.md\`: the contract (stubs throwing \`new Error('not implemented: <Symbol>')\`), the red unit tests committed with the \`red\` op, every green batch in order with the red files never edited (a PreToolUse hook blocks the files listed in the red lock file), then the close work when a close task is left.
- On a high-risk batch you reply \`intent -> <path>\` and stop; the orchestrator continues you with \`followup_task\` carrying \`OK\` or a correction, and you then proceed and reply \`done\` or \`blocked\`.
- In an artifact batch (the orchestrator's prompt says \`artifact batch\`), follow the artifact mode file \`${CODEX_MODES_DIR}/developer/artifact.md\`: write with \`apply_patch\` only the exploration note \`.agent-runs/explorations/<slug>.md\` and your report under \`.agent-runs/\`, never code, tests or any other path.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. \`apply_patch\` is the edit tool.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read the \`SKILL.md\` file directly. MCP tool ids match the skills when you name your own connectors ${namedConnectors(binding)}.`;
}

export function delivererAppendix(binding: ProjectBinding) {
	return `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "deliverer"\` to deliver a finished block. Write with \`apply_patch\` only under \`.agent-runs/\`: PreToolUse hooks block \`apply_patch\` writes outside it, shell writes to source (${sourceRootsList(binding)}) and every verification command; \`git add\`, \`git commit\` and \`git push\` pass.
- Run the watcher in the foreground in chunks, as your role body states: no shell command outlives your turn.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read the \`SKILL.md\` file directly. MCP tool ids match the skills when you name your own connectors ${namedConnectors(binding)}.`;
}

export function exploreAppendix() {
	return `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "explore"\` for a read-only broad-exploration step. Read with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines; never write source and never run verification (tests, typecheck, linters, builds) — PreToolUse hooks block \`apply_patch\` writes outside \`.agent-runs/\`, shell writes to source and every verification command. Return your findings as conclusions with \`file:line\`, and state the breadth you searched.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.`;
}

export function verifyRunnerAppendix(binding: ProjectBinding) {
	return `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "verify-runner"\` to run the verification of one block. Write with \`apply_patch\` only your report under \`.agent-runs/\`: PreToolUse hooks block \`apply_patch\` writes outside it and shell writes to source (${sourceRootsList(binding)}); verification commands pass.
- Run every command in the foreground: no shell command outlives your turn.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.`;
}
