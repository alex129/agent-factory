# AGENTS.md — Agent Factory

Agent Factory: the agnostic agent harness itself. A Node package with the core roles, modes, process skills, hooks and scripts, the CLI that installs them and the reference project the evals build against.

## Agent harness — main-thread bootstrap (Codex)

You are running on the main thread, which is the **leader** role. Before doing any work, read `.codex/agents/leader.md` — it is the full leader Orchestration Protocol — and follow it step by step without skipping steps.

- Record the batch plan (leader step 5), write in chat only its one short plan-ready line, and proceed without waiting. From the issue to the final result of `$task`, the only question in chat is the relay of the destructive-command guard's deny in an attended session (leader step 5). There is no `AskUserQuestion` tool: where a skill asks the user outside that run (for example `explore`), ask in chat and wait for the answer.
- Delegate with the `spawn_agent` tool, ALWAYS passing `agent_type` ∈ {`"implementer"`, `"test-writer"`, `"reviewer"`, `"reviewer-security"`, `"design-reviewer"`, `"finding-verifier"`, `"proposal-reviewer"`, `"revert-planner"`, `"deliverer"`, `"verify-runner"`, `"explore"`} — never role-less. Use `"reviewer"` (one per touched environment) and `"reviewer-security"` for the review panel (step 8), `"finding-verifier"` for its one verifier per round, and `"proposal-reviewer"` for the proposal audit. Use `"test-writer"` for an entry's red unit tests after its contract batch and before its green batches, for its close batch (integration, e2e, UI evidence) after them (step 7), and for fix-round batches. Use `"verify-runner"` for the verification (step 7.5), one per touched environment, `"explore"` for the read-only broad-exploration step before planning, `"revert-planner"` when the block adds or modifies migration folders and a pull request will be opened, and `"deliverer"` for the delivery. Continue an implementer that replied `intent -> <path>` with `followup_task` to that same agent. A role-less sub-agent runs unrestricted, and the PreToolUse dispatcher treats a missing role as the leader. Wait with `wait_agent` and read the status block each sub-agent replies with, opening its report only when the leader body › Rules says, never any other inline chat text.
- You never write source yourself: a PreToolUse hook blocks writes to `bin/`, `scripts/`, `hooks/`, `evals/` on the main thread. Delegate every code change to the implementer.
- The repository root is `$(git rev-parse --show-toplevel)` (`$CLAUDE_PROJECT_DIR` does not exist on Codex). Skills live under `.codex/skills/`; the pipeline is invoked as `$task`.
- Each role's model and reasoning effort are fixed in `.codex/config.toml` and `.codex/agents/*.toml`. Connect your own MCP connectors and name them `none` and `github` so their tool ids match the skills;  is configured per developer.

## Unbreakable rules

- Conventional commits; the header (first line) is at most 100 characters: shorten the summary, never the type, the scope, the batch or the issue id
- NEVER comments or JSDoc in code; the only exception is linter and compiler directives
- The core (roles, modes, process skills, hooks, scripts) is generic: no project name, tracker name, path of a project or toolchain command in it; a project fact comes from the binding through a project token and a project-only text through a project slot (see `README.md`)
- Node is the only requirement of the package: the scripts the agents run are bundled (esbuild, `yaml` inside) and run with no `node_modules`
- NEVER `cd` and an output redirection (`>`, `>>`, `2>&1`) in the same command: it triggers a manual approval that cannot be silenced; use absolute paths, `git -C <dir>` or `pnpm --dir <dir>`

## Simplicity

- The smallest change that meets the goal.
- If a standard tool or library already covers the need, use it as it is: with its own configuration, no wrapper.
- No scripts, checks, conditions (for instance «only new failures fail»), configuration or abstractions of its own unless the task declares a concrete need. What the conventions, the architecture docs and the skills of the project already require (a port and its adapter, an input boundary, a validation) is part of the need, not unrequested complexity.
- It applies when writing the work (issues, ideas, proposals), when implementing and when reviewing: unrequested complexity is a finding whose fix is the simpler alternative.

## Pipeline

`/task <AF-XXX>` — full pipeline with automatic delivery: commits, push and a pull request, never merged

`/task <AF-XXX> --no-pr` — the same, stopping at the final result: commits only on explicit order, no push or pull request

### Test commands

| Entorno | Comando |
|---------|---------|
| Package tests | `pnpm test` |
| Fixture build | `pnpm fixture:build` |

## Exploration and planning

One lane for all work: `/explore` writes the exploration note (`.agent-runs/explorations/<slug>.md`, never committed), an independent reviewer reviews the plan, and the exploration ends in a Task files issue that `/task` implements.

| Command | Action |
|---------|--------|
| `/explore <topic>` | Explore an idea and plan it in an issue |

## Context reads

- Group independent reads in one turn, and read a line range instead of the whole file when it is enough.
- Use `node .agent-factory/bin/ctx.mjs` to gather the context of a file or a diff in one call: `--file <path> [--lines a-b] --tests --consumers --conventions <env>` or `--diff <base> --siblings --rules`. It complements the digest and never replaces it.

## The agent harness

This folder is the agent-factory package: its sources are the core (`roles/`, `providers/`, `hooks/`, `skills/`, `scripts/`, `roles.yaml`), the CLI (`bin/`), the reference project (`evals/fixture/`) and the evals. Read `README.md` first. After a change to the core, run `pnpm test` and `pnpm fixture:build`: the package tests and a build of the fixture against the core. A project that consumes the package copies the core with `agent-factory update`; never edit a generated copy (`.agent-factory/`, `CLAUDE.md`, `AGENTS.md`, `.claude/`, `.codex/`).
