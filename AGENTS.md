# AGENTS.md — agent-factory

agent-factory: paquete del harness de agentes: core (roles, modos, hooks, skills de proceso), CLI y runtime que generan el harness de un proyecto.

## Agent harness — main-thread bootstrap (Codex)

You are running on the main thread, which is the **leader** role. Before doing any work, read `.codex/agents/leader.md` — it is the full leader Orchestration Protocol — and follow it step by step without skipping steps.

- Present and record the batch plan (leader step 5) and proceed without waiting. From the issue to the final result of `$task`, the only question in chat is the relay of the destructive-command guard's deny in an attended session (leader step 5). There is no `AskUserQuestion` tool: where a skill asks the user outside that run (for example `openspec-propose`), ask in chat and wait for the answer.
- Delegate with the `spawn_agent` tool, ALWAYS passing `agent_type` ∈ {`"implementer"`, `"test-writer"`, `"reviewer"`, `"reviewer-correctness"`, `"reviewer-conventions"`, `"reviewer-security"`, `"reviewer-tests"`, `"finding-verifier"`, `"curator"`, `"revert-planner"`, `"explore"`} — never role-less. Use the four `"reviewer-…"` lens types for the review panel (step 8) and `"finding-verifier"` for its verifiers; `"reviewer"` only for PROPOSAL-mode review. Use `"test-writer"` for an entry's red unit tests after its contract batch and before its green batches, for its close batch (integration, e2e, UI evidence) after them (step 7), and for restore and fix-round batches. Use `"explore"` for the read-only broad-exploration step before planning, `"curator"` once per `APPROVED` block, and `"revert-planner"` when the block adds or modifies migration folders and a pull request will be opened. Continue an implementer that replied `intent -> <path>` with `followup_task` to that same agent. A role-less sub-agent runs unrestricted, and the PreToolUse dispatcher treats a missing role as the leader. Wait with `wait_agent` and read the report file each sub-agent names, never its inline chat text.
- You never write source yourself: a PreToolUse hook blocks writes to `bin/`, `hooks/`, `scripts/`, `runtime/` on the main thread. Delegate every code change to the implementer.
- The repository root is `$(git rev-parse --show-toplevel)` (`$CLAUDE_PROJECT_DIR` does not exist on Codex). Skills live under `.codex/skills/`; the pipeline is invoked as `$task`.
- Each role's model and reasoning effort are fixed in `.codex/config.toml` and `.codex/agents/*.toml`. Connect your own MCP connectors and name them `linear-server` and `github` so their tool ids match the skills; Notion is configured per developer.

## Reglas inquebrantables

- Conventional commits (semantic-release automático)
- NUNCA non-null assertions (`!`) — manejar null/undefined explícitamente
- NUNCA barrel files (`index.ts`), sin excepción — tampoco en `packages/shared` ni `packages/ui`: se importan por el subpath del fichero que declara el símbolo (`@packages/shared/domain/<ruta>`, `@packages/ui/components/<fichero>`)
- NUNCA comentarios ni JSDoc — el código debe ser autoexplicativo; refactorizar (renombrar/extraer) en vez de comentar. Única excepción: directivas de linter/compilador (`biome-ignore`, `@ts-expect-error`)
- NUNCA commits sin orden explícita del usuario — `/task <FLUX-XXX>` sin `--no-pr` es esa orden (entrega automática: commits, push y PR)
- SIEMPRE `Nullable<T>` en vez de `T | null`
- SIEMPRE pnpm desde la raíz del monorepo (nunca npm excepto en apps/mobile)
- NUNCA `cd` y una redirección de salida (`>`, `>>`, `2>&1`, `2>/dev/null`) en el mismo comando — dispara una aprobación manual imposible de silenciar y `danger-guard` lo deniega; usa rutas absolutas, `git -C <dir>`, `pnpm --dir <dir>`/`--filter` o `npm --prefix <dir>`. `cd <dir> && <comando>` (sin redirección) sí vale

## Simplicity

- The smallest change that meets the goal.
- When a standard tool or library already covers the need, use it as it is: with its own configuration, without a wrapper.
- No scripts, checks, conditions (e.g. "only new failures fail"), configuration or abstractions of your own, unless the task declares a concrete need. What the conventions, the architecture docs and the project skills already require (a port and its adapter, an input boundary, a validation) is part of the need, not unrequested complexity.
- It applies when writing the work (issues, ideas, proposals), when implementing and when reviewing: unrequested complexity is a finding whose fix is the simpler alternative.

## Pipeline

`/task <FLUX-XXX>` — Full pipeline (detects the environment automatically) with automatic delivery: commits, push, Preflight and a pull request ready for review, never merged

`/task <FLUX-XXX> --no-pr` — The same, but it stops at the final result: commits only on explicit order, no push, pull request, archive or move to In Review

`/task <epic>` — On an epic of independent subtasks (no `blockedBy` between siblings) it lists its subtasks with their state and stops, so each one runs with its own `/task` and its own pull request; with `--all` it implements the whole epic in one block and one pull request. An epic with blocks between siblings is still implemented whole

### Test commands

| Entorno | Comando |
|---------|---------|
| Harness | `pnpm test` |

## OpenSpec

| Command | Action |
|---------|--------|
| `/openspec-explore <topic>` | Explore an idea |
| `/openspec-propose <name>` | Create a change with its artifacts |
| `/openspec-archive-change [name]` | Archive a completed change |

## Documentation per environment

For conventions, patterns and specific rules, the sub-agents read on demand:
- `docs/` — Harness

## Context reads

- Group independent reads in one turn, and read a range of lines instead of the whole file when that is enough.
- Use `node .agent-factory/scripts/ctx.mjs` to gather the context of a file or of a diff in one call:
  - a file: `node .agent-factory/scripts/ctx.mjs --file <path> [--lines a-b] --tests --consumers --conventions <environment>`
  - a diff: `node .agent-factory/scripts/ctx.mjs --diff <base> --siblings --rules`
- `ctx.mjs` complements the digest, it does not replace it: the doc sections and skills the digest names are still read.

## Agent harness

This agent configuration is generated by `agent-factory build` from the package core and the project layer under `harness/` (+ the project skills). NEVER edit by hand `.claude/`, `.codex/`, `.agent-factory/`, `CLAUDE.md`, `AGENTS.md` or an environment's `AGENTS.md` — they are generated artifacts and any manual edit is lost at the next regeneration.

To change the harness (models, roles, skills, hooks, rules, instructions): first read the agent-factory documentation (`docs/README.md` of the package), edit the matching source of the project layer under `harness/` (or the project skills), and then run `pnpm harness:build`.

## Code graph

The committed artifact is `none (the package has no code graph)` together with `none (the package has no code graph)`. Before the first query, run `none (the package has no code graph)` to restore the local graph `none (the package has no code graph)` deterministically; it is idempotent. Query it with `graphify explain` / `graphify path`.

- The artifact is committed, but the CLI does NOT come with the repository. If `graphify` is not on the PATH: `none (the package has no code graph)` (or `none (the package has no code graph)`). It takes seconds.
- Install it when you need it, not when the session starts.
- If the install fails (no network, no permissions), say so explicitly and fall back to `Explore` — never invent what the graph would have answered.
