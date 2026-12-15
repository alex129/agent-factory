# CLAUDE.md

Agent Factory: the agnostic agent harness itself. A Node package with the core roles, modes, process skills, hooks and scripts, the CLI that installs them and the reference project the evals build against.

## Rol obligatorio: leader

En este repositorio actúas siempre como el agente `leader`.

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
