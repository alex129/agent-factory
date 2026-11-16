# agent-factory

The agent harness as a package. It holds the shared core (roles, modes, hooks, process skills) and a CLI that turns that core plus a project's settings into the project's Claude Code and Codex configuration.

## Use it in a project

Pin a release tag in `.agent-factory/version`, then run the CLI from that tag:

```bash
pnpm dlx github:fluxput/agent-factory#vX.Y.Z build
```

| Command | What it does |
|---|---|
| `build` | Writes `.claude/`, `.codex/`, `CLAUDE.md`, `AGENTS.md`, `openspec/config.yaml` and `.agent-factory/` |
| `check` | Fails if a committed output differs from a fresh build, or if the core names something project-specific |
| `test` | Runs the skill routing evals |

Options: `--project <dir>` (default: the project root, the git top level of the current directory, else `CLAUDE_PROJECT_DIR`) and, for `build`, `--out <dir>`.

Never add the package to the project's `package.json`: it only runs where the harness is rebuilt or checked.

## What the project provides

| Path | Content |
|---|---|
| `harness/project.yaml` | The binding: environments, test commands, CI, tracker, reports |
| `harness/rules/<app>.md` | Rules per environment |
| `.agents/skills/` | The project's own skills |
| `harness/overrides/` | Changes to the core, see below |

The core reads binding values through `{{project:<key>}}` tokens and `{{project-block:<name>}}` blocks.

### Overrides

A project never edits core files. It changes the core only through `harness/overrides/`:

| File | Changes |
|---|---|
| `roles.yaml` | Per core role, only `skills` (replaces the role's list), `model_tier` and `effort_tier` (a key of every core provider's `tiers` and `effort`), and `hooks` (extra hooks, each a file under `hooks/`, vendored executable and run after the role's core hooks) |
| `providers/<provider>.yaml` | `roles: { <role>: { description } }`: replaces that role's description for one provider (`claude` or `codex`) |
| `slots/<slot>.md` | Text for a `{{slot:<name>}}` line in a core role, mode, skill or the instructions; with no file the line is removed |
| `hooks/<name>.sh` | Extra hooks, vendored under `.agent-factory/hooks/` and registered for the roles that list them on every provider |
| `layer.yaml` | `skill_root: <dir>`: where the project skills live (default `.agents/skills`) |

`explore` is a built-in role on Claude, so its overrides reach Codex only.

The build fails, naming the file and the key, on an unknown role or field, a hook with no file, and a slot file that no core source declares.

## Codex re-trust

Codex trusts hooks by hash. When a project switches to the hooks under `.agent-factory/hooks/`, each developer re-trusts them once.

## Working on this repository

This repository runs on its own harness, generated from `harness/project.yaml`. After changing the core:

```bash
pnpm harness:build
```

```bash
pnpm harness:check
```

```bash
pnpm test
```

Harness changes go through `/task` here.

## Origin

The repository was split out of `fluxput/fluxput-app` with `git filter-repo`, so moved files keep their history.

- Source commit: `3d8a666906069275a3017be6da82f60ea03aa116` (2026-11-15).
- Change: `openspec/changes/agent-factory-core-package/` (FLUX-2741).
- From that commit, Fluxput's harness is frozen until Fluxput uses this package. Any urgent fix made in Fluxput meanwhile is copied here and listed in `acceptance/fluxput/README.md`.

| Fluxput path | Here |
|---|---|
| `harness/roles/`, `harness/roles/modes/` | `roles/`, `modes/` |
| `harness/roles.yaml`, `instructions.md`, `term-check.yaml` | same names at the root |
| `harness/providers/`, `harness/hooks/` | `providers/`, `hooks/` |
| `harness/skill-evals/<process skill>.yaml` | `skill-evals/` |
| `scripts/harness/` | `scripts/` |
| `.agents/skills/<process skill>/` | `skills/` |
| `docs/harness/README.md` | `docs/README.md` |

Fluxput's own files (binding, rules, domain skills, routines) stayed in Fluxput.
