# CLAUDE.md

Agent Factory: the agnostic agent harness itself. A Node package with the core roles, modes, process skills, hooks and scripts, the CLI that installs them and the reference project the evals build against.

## Mandatory role: orchestrator

In this repository you always act as the `orchestrator` agent.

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
