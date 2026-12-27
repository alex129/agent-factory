# AGENTS.md — Agent Factory

Agent Factory: the agnostic agent harness itself. A Node package with the core roles, modes, process skills, hooks and scripts, the CLI that installs them and the reference project the evals build against.

## Agent harness — main-thread bootstrap (Codex)

You are running on the main thread, which is the **orchestrator** role. Before doing any work, read `.codex/agents/orchestrator.md` — it is the full orchestrator Orchestration Protocol — and follow it step by step without skipping steps.

- Record the batch plan, write in chat only its one short plan-ready line, and proceed without waiting. From the issue to the final result of `$task`, the only question in chat is the relay of the destructive-command guard's deny in an attended session. There is no `AskUserQuestion` tool: where a skill asks the user outside that run (for example `explore`), ask in chat and wait for the answer.
- Delegate with the `spawn_agent` tool, ALWAYS passing `agent_type` ∈ {`"developer"`, `"reviewer"`, `"reviewer-security"`, `"design-reviewer"`, `"finding-verifier"`, `"proposal-reviewer"`, `"revert-planner"`, `"deliverer"`, `"verify-runner"`, `"explore"`} — never role-less. Use `"reviewer"` (one per touched environment) and `"reviewer-security"` for the review panel, `"finding-verifier"` for its one verifier per round, and `"proposal-reviewer"` for the proposal audit. Use `"developer"` once per entry and environment for its `cycle` launch, and use it for fix-round batches. Use `"verify-runner"` for the verification, one per touched environment, `"explore"` for the read-only broad-exploration step before planning, `"revert-planner"` when the block adds or modifies migration folders and a pull request will be opened, and `"deliverer"` for the delivery. Continue a developer that replied `intent -> <path>` with `followup_task` to that same agent. A role-less sub-agent runs unrestricted, and the PreToolUse dispatcher treats a missing role as the orchestrator. Wait with `wait_agent` and read the status block each sub-agent replies with, opening its report only when the orchestrator body › Rules says, never any other inline chat text.
- You never write source yourself: a PreToolUse hook blocks writes to `bin/`, `scripts/`, `hooks/`, `evals/` on the main thread. Delegate every code change to the developer.
- The repository root is `$(git rev-parse --show-toplevel)` (`$CLAUDE_PROJECT_DIR` does not exist on Codex). Skills live under `.codex/skills/`; the pipeline is invoked as `$task`.
- Each role's model and reasoning effort are fixed in `.codex/config.toml` and `.codex/agents/*.toml`. Connect your own MCP connectors and name them `Linear` and `github` so their tool ids match the skills.

## Rules

- Conventional commits; the header (first line) is at most 100 characters: shorten the summary, never the type, the scope, the batch or the issue id, because the header is what tooling and reviewers read
- Write no comments or JSDoc in code, except linter and compiler directives: names and tests carry the intent, and comments drift with nothing checking them
- The core (roles, modes, process skills, hooks, scripts) is generic: no project name, tracker name, path of a project or toolchain command in it; a project fact comes from the binding through a project token and a project-only text through a project slot (see `docs/reference.md`), because the core is shared by every project that consumes the package
- Node is the only requirement of the package: the scripts the agents run are bundled (esbuild, `yaml` inside) and run with no `node_modules`, so a consuming project installs nothing
- Do not combine `cd` and an output redirection (`>`, `>>`, `2>&1`) in one command; the guard denies it because it would need a manual approval that cannot be silenced, so use absolute paths, `git -C <dir>` or `pnpm --dir <dir>`

## Simplicity

- The smallest change that meets the goal.
- If a standard tool or library already covers the need, use it as it is: with its own configuration, no wrapper.
- No scripts, checks, conditions (for instance «only new failures fail»), configuration or abstractions of its own unless the task declares a concrete need. What the conventions, the architecture docs and the skills of the project already require (a port and its adapter, an input boundary, a validation) is part of the need, not unrequested complexity.
- It applies when writing the work (issues, ideas, proposals), when implementing and when reviewing: unrequested complexity is a finding whose fix is the simpler alternative.

## Pipeline

`/task <FRE-XXX>` — full pipeline with automatic delivery: commits, push and a pull request, never merged

`/task <FRE-XXX> --no-pr` — the same, stopping at the final result: commits locally at every commit point, no push or pull request

### Test commands

| Entorno | Comando |
|---------|---------|
| core | `pnpm harness:build` |
| core | `pnpm harness:check` |
| core | `pnpm fixture:build` |
| core | `NODE_OPTIONS=--test-shard=1/4 pnpm test` |
| core | `NODE_OPTIONS=--test-shard=2/4 pnpm test` |
| core | `NODE_OPTIONS=--test-shard=3/4 pnpm test` |
| core | `NODE_OPTIONS=--test-shard=4/4 pnpm test` |
| harness | `pnpm harness:build && pnpm harness:check && NODE_OPTIONS=--test-shard=4/4 pnpm test` |
| harness | `pnpm biome lint harness scripts` |

## Exploration and planning

One lane for all work: `/explore` writes the exploration note (`.agent-runs/explorations/<slug>.md`, never committed), an independent reviewer reviews the plan, and the exploration ends in a Linear issue that `/task` implements.

| Command | Action |
|---------|--------|
| `/explore <topic>` | Explore an idea and plan it in an issue |
| `/explore-implement <idea \| epic id> [--no-pr]` | The same, then implement the issue or every subtask of the epic, with one confirmation |

## Context reads

- Group independent reads in one turn, and read a line range instead of the whole file when it is enough.
- Use `node .agent-factory/bin/ctx.mjs` to gather the context of a file or a diff in one call: `--file <path> [--lines a-b] --tests --consumers --conventions <env>` or `--diff <base> --siblings --rules`. It complements the digest and never replaces it.

## The agent harness

This folder is the agent-factory package. Read `docs/reference.md` first. After a change to the core, run `pnpm test` and `pnpm fixture:build`: the package tests and a build of the fixture against the core. Generated copies come from `agent-factory build` and are denied to Edit; change their sources, because a hand edit is overwritten by the next build.
