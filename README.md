# @fluxput/agent-factory

The agent harness as a package: the provider-neutral core (roles, modes, the roles registry, instructions, providers, hooks, process skills and their routing eval cases), the CLI `agent-factory build | check | test` that generates a project's Claude Code and Codex configuration from that core and the project's binding, and the runtime it vendors into the project.

## Bootstrap record

This repository was created from the history of `fluxput/fluxput-app` with `git filter-repo`, keeping and renaming the harness paths, so `git log` and `git blame` on a moved file show its Fluxput commits.

| | |
|---|---|
| Source repository | `fluxput/fluxput-app` |
| Start commit | `3d8a666906069275a3017be6da82f60ea03aa116` (2026-11-15) |
| Change | `openspec/changes/agent-factory-core-package/` (Linear FLUX-2741, section 1) |

The start commit is also the start of the **Fluxput harness freeze**: Fluxput's harness sources (`harness/`, `scripts/harness/`, the process skills under `.agents/skills/`, `docs/harness/README.md`) do not change from that commit until Fluxput consumes this package (slice 2, `fluxput-consumes-agent-factory`). An unavoidable fix lands in Fluxput, is cherry-picked here the same week and is listed in `acceptance/fluxput/README.md`.

Path map of the move:

| Fluxput path | Package path |
|---|---|
| `harness/roles/*.md` | `roles/*.md` |
| `harness/roles/modes/**` | `modes/**` |
| `harness/roles.yaml`, `harness/instructions.md`, `harness/term-check.yaml` | `roles.yaml`, `instructions.md`, `term-check.yaml` |
| `harness/providers/**` | `providers/**` |
| `harness/hooks/**` | `hooks/**` |
| `harness/skill-evals/<process skill>.yaml` | `skill-evals/<process skill>.yaml` |
| `scripts/harness/**` | `scripts/**` |
| `.agents/skills/<process skill>/**` | `skills/<process skill>/**` |
| `docs/harness/README.md` | `docs/README.md` |

Project-only files (Fluxput's binding, rules, domain and third-party skills and their eval cases, routines) were not moved.

## Running the CLI in a project

A project never declares the package in its root manifest. It pins the release tag in `.agent-factory/version` and runs the CLI from that tag, only where it regenerates or checks its harness:

```bash
pnpm dlx github:fluxput/agent-factory#vX.Y.Z build
```

```bash
pnpm dlx github:fluxput/agent-factory#vX.Y.Z check
```

```bash
pnpm dlx github:fluxput/agent-factory#vX.Y.Z test
```

- `build [--project <dir>] [--out <dir>]` writes the provider outputs (`.claude/`, `.codex/`, `CLAUDE.md`, `AGENTS.md`, `openspec/config.yaml`) and the vendored runtime under `.agent-factory/` (hooks and runtime scripts) into the project, or into `--out`.
- `check [--project <dir>]` fails, naming each file, when a committed output differs from a fresh build, then runs the term check over the core with the project's terms.
- `test [--project <dir>]` runs the routing evals of the skills.

`--project` defaults to the current directory. A command that fails exits non-zero and names the failure.

## The project layer

A project holds everything specific to it; the package holds none of it:

- `harness/project.yaml` — the binding: product, environments, test commands, CI, tracker, reports, telemetry and OpenSpec rules. Core text reaches its values through `{{project:<key>}}` tokens and `{{project-block:<name>}}` blocks.
- `harness/rules/<app>.md` — per-environment rules.
- `.agents/skills/` — the project's own skills, generated next to the core process skills.
- `harness/overrides/` — the override model below.

### Override model

A project changes the core only through `harness/overrides/`, never by patching core files:

- `roles.yaml` — per core role, only `skills`, `model_tier`, `effort_tier` and `hooks`.
- `providers/<provider>.yaml` — role descriptions for that provider.
- `slots/<slot>.md` — the text of a named extension slot that a core source declares with a `{{slot:<name>}}` line.
- `hooks/<name>.sh` — extra hooks the overlay registers for a role.
- `layer.yaml` — the project skill root.

The override model, two source roots with collision checks, schema 1.0 of the binding and the bundled runtime arrive with section 2 of the change (Linear FLUX-2742).

## Codex re-trust

Codex trusts hooks by hash. When a project switches to the hooks this package vendors under `.agent-factory/hooks/`, each developer re-trusts them once in Codex. The `v1.0.0` release notes carry this note.

## This repository hosts itself

The package is a project of its own harness: `harness/project.yaml` declares one environment, the harness itself, with `pnpm test` as its gate and `scripts/*.test.mjs` as its red test glob. Its generated outputs are committed; after a core change run:

```bash
pnpm harness:build
```

```bash
pnpm harness:check
```

```bash
pnpm test
```

Harness changes run with `/task` in this repository.
