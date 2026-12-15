# Agent Factory

The core of an agent harness for [Claude Code](https://code.claude.com) and Codex. It gives a repository a team of specialised agents (a leader that plans and orchestrates, implementers, a test-writer, reviewers, a deliverer) and one flow from an idea to a reviewed pull request:

```
/explore <idea>  →  tracker issue (plan, acceptance criteria)  →  /task <issue>  →  reviewed pull request
```

The core (roles, modes, process skills, hooks and scripts) is generic. A project supplies its own facts (the binding, the instructions, the rules, the skills, the project hooks, the slots), and the factory compiles both into committed, per-provider outputs (`CLAUDE.md`, `AGENTS.md`, `.claude/*`, `.codex/*`, `apps/<env>/AGENTS.md`). You always edit a source and regenerate; you never hand-edit a generated file, because the next regeneration overwrites it.

## How it works

- **`/explore <topic>`** is a thinking partner: it researches the product, writes an exploration note with a plan, has an independent `proposal-reviewer` audit the plan (`plan-audit`), and ends in a tracker issue with acceptance criteria and the plan in its agent notes (or an epic of independent sub-issues).
- **`/task <issue>`** runs the `leader`, which never writes code itself. It detects the environments the issue touches, splits the work into batches and drives a test-first cycle per batch: a contract batch, failing unit tests from the `test-writer`, green batches from the `implementer`, then integration, e2e and UI-evidence tests. A `verify-runner` runs the verification, a review panel (`reviewer` per environment, `reviewer-security`, `design-reviewer` against the design, a `finding-verifier` that tries to refute every finding) reviews the block, and fix rounds repeat until the panel approves or stalls.
- **Delivery.** The `deliverer` commits, pushes, opens the pull request (ready for review when approved, a draft otherwise), follows CI and answers its failures. With `--no-pr` the run stops at the final result.

| Role | Does |
|---|---|
| `leader` | Plans, delegates every file change, runs verification and the review panel, delivers |
| `implementer` | One batch of production code: the contract, then the green batches |
| `test-writer` | The failing unit tests before the code, the integration, e2e and evidence tests after it |
| `verify-runner` | Runs the verification commands and reports PASS/FAIL |
| `reviewer`, `reviewer-security`, `design-reviewer` | The review panel: correctness, conventions and tests; security; fidelity to the design |
| `finding-verifier` | Tries to refute each finding of a review round |
| `proposal-reviewer` | Reviews the plan of an exploration before its issue exists |
| `revert-planner` | Rates how reversible the database migrations of a block are |
| `deliverer` | Commits, pull request, CI loop and tracker update |

Each role has a model tier and an effort in `roles.yaml`; `providers/{claude,codex}.yaml` maps them to concrete models per provider.

## Requirements

- Node `>=22`. The CLI and the scripts the agents run are bundled and need no `node_modules` in the project.
- git: the project root is the repository root.
- Read access to this repository, for `init` and `update` (they run through `npx github:alex129/agent-factory#<tag>`).
- Claude Code and/or Codex to run the agents. The flow reads an issue tracker and a code forge through the tools the binding names (for instance an MCP connector and the `gh` CLI).

## Install

```bash
npx github:alex129/agent-factory#v2.0.0 init
```

`init` copies the core into the project, builds, and ends with «abre Claude y ejecuta /setup». Open Claude Code in the project and run `/setup`: the `setup` skill (`.agent-factory/core/skills/setup/SKILL.md`) interviews the project and writes its binding, instructions, rules and skills, offers the convention templates (see Templates) and rebuilds. In a project that already has `harness/project.yaml`, `init` is `update` plus a build.

Before it writes a binding, `init` copies the project's previous agent files (`CLAUDE.md`, `AGENTS.md`, `apps/*/AGENTS.md`, `.claude/**`, `.codex/**`) to `.agent-factory/previous/` (git-ignored) so `/setup` can read what the project had; it then copies the template binding (a minimal project with no role skills, no batch skills and no path rules).

## Usage

| Command | What it does |
|---|---|
| `agent-factory init [--from <dir>]` | `update`, then, only without `harness/project.yaml`, the previous files copy and the template binding; build; prints the `/setup` line |
| `agent-factory update [--from <dir>] [<tag>]` | Rewrites `.agent-factory/core/`, `.agent-factory/bin/`, `core.sha256` and `version` from the package (`npx …#<tag>`) or from a local folder (`--from`, version `local`) |
| `agent-factory build` | Regenerates every output (the same as `node .agent-factory/bin/build.mjs`) |
| `agent-factory check` | Fails on drift of the generated outputs, on a core that does not match `core.sha256`, on a truncated skill description and on project or toolchain terms in the generic text (the same as `node .agent-factory/bin/check.mjs`) |

The project root is `git rev-parse --show-toplevel` of the working directory (the working directory itself outside a git repository). The scripts the agents and the hooks run are bundled entry points of `.agent-factory/bin/`: `build.mjs`, `check.mjs`, `ctx.mjs` (the context command), `run-metrics.mjs`, `review-consolidate.mjs`, `watch-run.mjs`, `otel-receiver.mjs` and `diff-size.mjs`.

## Layout in a project

| Path | What it holds | Edit it? |
|---|---|---|
| `.agent-factory/core/` | The core: `roles/`, `roles/modes/`, `providers/`, `hooks/`, `skills/` (process skills), `scripts/`, `roles.yaml`, this README | Never: `update` rewrites it, and `check` fails when it no longer matches `.agent-factory/core.sha256` |
| `.agent-factory/bin/` | The bundled scripts (esbuild, with `yaml` inside), `model-prices.json` | Never |
| `.agent-factory/binding.json` | The binding as the hooks read it | Never (generated by the build) |
| `.agent-factory/version` | The installed tag, or `local` | Never |
| `.agent-factory/previous/` | The files `init` found before it generated its own | Read-only history, git-ignored |
| `harness/` | The project source: `project.yaml`, `instructions.md`, `rules/`, `slots/`, `hooks/` | Yes |
| `.agents/skills/` | The project skills | Yes |

A skill or a hook with the same name in both roots is a build error.

## Source vs generated

| Edit here (source) | Never hand-edit (generated) |
|---|---|
| `harness/instructions.md` | `CLAUDE.md`, `AGENTS.md` |
| `harness/rules/*.md` | `.claude/rules/*`, `apps/<env>/AGENTS.md` |
| `harness/project.yaml` | `.agent-factory/binding.json` |
| `harness/slots/<name>.md` | the roles, modes and process skills that carry `{{project-slot:<name>}}` |
| `harness/hooks/*.sh` (declared in the binding `hooks:`) | `.claude/settings.json` hook entries, `.codex/hooks/dispatch.sh` |
| `.agents/skills/*` | `.claude/skills/*`, `.codex/skills/*` |
| the core: `roles/<role>.md` and the fragments pulled in by `{{include:<name>}}` lines, `roles/modes/<role>/<mode>.md`, `roles.yaml`, `providers/{claude,codex}.yaml`, `hooks/`, `skills/` | `.claude/agents/*`, `.claude/agent-modes/*`, `.codex/agents/*`, `.codex/agent-modes/*`, `.codex/config.toml`, `.codex/hooks.json` |

The core is edited in the agent-factory repository, then copied into each project with `update`. Hand-maintained files that are not generated stay with the project (routines, learnings).

## What a project provides

| Piece | Where | What it holds |
|---|---|---|
| Binding | `harness/project.yaml` | Every project fact the generic flow reads (see Project binding) |
| Instructions | `harness/instructions.md` | The repo-wide rules, rendered into `CLAUDE.md` and `AGENTS.md`; it carries the `## Simplicity` rule that implementer, reviewer, proposal-reviewer, `explore` and `create-issue` cite |
| Rules | `harness/rules/<env>.md` | Short pointers to the sections of an environment's conventions doc, rendered into `.claude/rules/<env>.md` and `apps/<env>/AGENTS.md`; an environment's `rules_app` (a rank, or `false`) enables it |
| Skills | `.agents/skills/<name>/SKILL.md` | The how: recipes per environment. Registered per environment in `environments[].skills`, per role in `role_skills` and, for a batch type, in `role_batch_skills` (an empty list is valid and renders `None`) |
| Hooks | `harness/hooks/<name>.sh` | Project hooks, wired by the binding `hooks:` section |
| Slots | `harness/slots/<name>.md` | Project text inserted where the core carries `{{project-slot:<name>}}` |
| Test kinds | `tests.kinds` of the binding | The project's integration, e2e and UI-evidence runs |

**Hooks.** The core wires its own hooks by name from `.agent-factory/core/roles.yaml` (`global_hooks`, `global_post_hooks`, `global_session_hooks`, `global_start_hooks`, `global_handback_hooks` and each role's `hooks`, optionally with arguments: `block-unscoped-runs implementer`). A project declares its own in the binding: `hooks.session_start` (SessionStart), `hooks.stop` (Stop, after any core Stop entry), `hooks.global` (every agent's PreToolUse, and the Codex dispatcher) and `hooks.roles.<role>` (that role's hooks); each name is `harness/hooks/<name>.sh`, and a name that exists in both roots fails the build. Claude runs core hooks from `$CLAUDE_PROJECT_DIR/.agent-factory/core/hooks` and project hooks from `$CLAUDE_PROJECT_DIR/harness/hooks`; the Codex dispatcher (`.codex/hooks/dispatch.sh`, generated from the core's `codex-dispatch.sh`) does the same through `run_hook` and `run_project_hook`.

**Slots.** A line holding only `{{project-slot:<name>}}` is replaced by the content of `harness/slots/<name>.md`; a token inside a line is replaced inline; with no file (or no `harness/slots/`), the token and its line disappear. Slot names are lowercase letters, digits and hyphens. The core uses slots for guidance only some projects have (for instance the rules for imported third-party skill guides), so the generic text never names them.

**Test kinds.** `tests.kinds` is the list of the project's own test kinds, each `{id, environment, files, skill, run, dir?, before?, checks?, captures, in_session}`: `run` always runs from the repository root with `<file>…` the kind's files and `dir` the directory those paths are written relative to; `before` commands run once before the first `run` that names them (deduplicated by text); `checks` are static commands that run when the block created or modified files of the kind (with `<files>`); `captures` marks a kind that produces UI captures; `in_session` marks one the test-writer runs once when it writes it, the others running only in the final run. `kinds: []` declares none.

## Project binding

`harness/project.yaml` holds the project facts; the roles, modes, process skills and the hooks read it, and `.agent-factory/core/scripts/` validates it (the build fails, naming the key, on a missing required key, a value of the wrong type or a value containing `'''`).

Top-level keys: `product`, `toolchain` (`package_manager`, `unit_test_runner`: the toolchain words `check` keeps out of the core roles), `environments`, `test_commands`, `tests`, `migrations`, `ci`, `graph`, `conventions`, `code_roots`, `hooks`, `role_skills`, `role_batch_skills`, `tracker`, `reports`, `telemetry` and `design` (unvalidated).

- **`environments[]`**: `id`, `label`, `tasks_rank`, `explore_signal`, `paths`, `docs` (`path`, `read_in_full`, `conventions`), `skills` (a list of `{topic, names}`), `test_command`, `checks`, `batch` (`green_batches`, `strategy`, `parallel`), `rules_app`, `security_review`, `domain_design_paths`, `domain_design_skills`, `ui` (`{source}`), `tests` (`unit_projects`). `id`, `label`, `tasks_rank` and `paths` must be literal. The built-in `harness` environment is added by the build when `tests.verification.harness` exists; its docs are `.agent-factory/core/README.md` (this page) and its paths the harness sources.
- **`tests`**: `unit` (`files`, `run_file`), `support`, `ui_evidence_dir`, `services_check`, `kinds`, and `verification` (`package_typecheck`, `dist_packages`, `dist_build` and the optional `harness_build`, `harness_check`, `harness_test`, `harness`). A key left out means «not configured»: the step that uses it does not run. An unknown key in `tests` or in an `environments[]` item fails the build; the rest of the binding is not that strict.
- **`tracker`**: `name`, `team`, `issue_prefix`, `branch_prefix`, `connector`, the operations the flow calls (`read`, `children`, `find`, `set_state`, `create`), `labels` (`harness`, `feature`, `improvement`, `bug`, `refactor`, `chore`), `states` (`in_progress`, `in_review`, `done`, `canceled`, `backlog`, `todo`, `triage`) and `backlog` (`name`, `pr_property`, `person_property`).
- **`ci`**: `forge`, `forge_cli`, `forge_url`, `service`, `contributing_doc`, `install`, `workflows`, `workflow_files`, `jobs`, `names`, `labels`, `watch_runner`, `base_branch`, `main_branch`, `pre_commit`, `format_files`, `lint_files`, `review_excluded_paths` and the templates and texts the delivery posts.
- **`reports`**: the language, section titles, fixed sentences and the templates (`summary`, `follow_up`, `rollback`) of the final result and the pull request.
- **`telemetry`**: `receiver_id` and `events_log`; they must be literal, because the dependency-free reader of the OTel receiver reads them.

A string value may name another binding value with `{{project:<dotted.key>}}` (resolved recursively before validation; an unknown key or a cycle fails naming it). A source names a value with the same token (a scalar; a list of scalars joins with `, `; a segment after a list of entries with an `id` selects the entry), a whole generated block with a line holding only `{{project-block:<name>}}` (`environment-config`, `batch-strategies`, `test-commands`, `report-summary-template`, `report-follow-up-template`, `explore-environments`, `environment-paths`, `ci-local-hook-coverage`, `environment-checks`, `test-kinds`), and a line starting with `{{project-if:<dotted.key>}} `, which keeps the rest of the line only when the key exists and is not empty. The build resolves a source in this order: includes, slots, project blocks, project tokens, provider tokens, batch-skills tokens (`{{batch-skills:<role>.<batch>}}`), then the leftover check, which fails naming the file and the token for any `{{…}}` left in a role, a mode or a process skill.

The hooks read the generated `.agent-factory/binding.json` (`code_roots`, the unit and kind test files and runs, `tests.support`, `tests.ui_evidence_dir`, `tests.verification.package_typecheck`, `ci.lint_files`, `ci.format_files`, each environment's `id`, `paths` and `unit_projects`, and the binding `hooks:`) and deny, naming the build, when it is missing or unreadable.

## Role skills and batch skills

A role's `skills:` list in `.agent-factory/core/roles.yaml` holds the process skills; the project's `role_skills` and `role_batch_skills` hold the rest, merged after it with no duplicates. The build never preloads a skill: it renders each role's registry into a `## Project skills (load on demand)` section of the agent body, one line per skill with its description and path, and the leader's digest names the skills each batch reads. An unknown skill, or a batch skill outside the role's skills, fails the build naming `harness/project.yaml › role_skills` or `› role_batch_skills`. The process skills (`task`, `deliver-pr`, `code-review-pr`, `proposer-routine-procedure`, `plan-audit`, `explore`, `create-issue`, `setup`) live in the core and take project facts from the binding; `setup` carries `disable-model-invocation: true` and is registered to no role.

## Configuration

Everything configurable is in the binding, the instructions, the rules, the skills, the hooks and the slots. The core reads, besides the binding: `.agent-factory/core/roles.yaml` (each role's `tier`, `effort`, skills, hooks) and `.agent-factory/core/providers/{claude,codex}.yaml` (tiers mapped to concrete models, effort mapped to concrete values, hook paths, settings). A role's model or effort is changed there, in the core, never hard-coded elsewhere; roles sharing a tier move together.

## Update

```bash
npx github:alex129/agent-factory#vX.Y.Z update
node .agent-factory/bin/build.mjs
```

`update` copies the core of the package `npx` ran (the tag after `#`; its version is recorded in `.agent-factory/version`) and replaces `.agent-factory/core/`, `.agent-factory/bin/`, `core.sha256` and `version`; it never touches `harness/`, `.agents/skills/` or the generated outputs, and the build never deletes `.agent-factory/`. After it, rebuild and review the generated diff. `check` fails when the core copy was edited by hand.

## Templates

`update` copies `templates/` into `.agent-factory/core/templates/`; `/setup` offers them per environment (step d) and copies only what the user accepts.

| Template | Ships |
|---|---|
| `base` | `instructions.md`: a `## Simplicity` section, no code comments, conventional commits; appended to `harness/instructions.md`, for any language |
| `ts-backend` | `docs/architecture.md`, `docs/conventions.md`, a `biome.json` and 14 GritQL rules in `biome/` |
| `ts-web` | `docs/architecture.md`, `docs/conventions.md`, a `biome.json` and 13 GritQL rules |
| `ts-mobile` | `docs/architecture.md`, `docs/conventions.md`, a `biome.json` and 11 GritQL rules |
| `ts-shared` | `docs/conventions.md`, a `biome.json` and 4 GritQL rules |

Each TS template also has `rule-tests/` (a failing and a passing sample per rule), which the package tests run and `/setup` never copies. The docs mark each convention a rule enforces with `Enforced by: Biome · <rule>`; the `.grit` messages carry the `@@DOCS@@` marker, which `/setup` replaces with the environment's docs path.

`/setup` picks the stack from the dependencies (`fastify` or `@prisma/client` → `ts-backend`, `next` → `ts-web`, `@capacitor/core` → `ts-mobile`, a package with only `zod` → `ts-shared`; otherwise only `base`). It copies the docs and sets `docs.read_in_full` and `docs.conventions`. Where Biome 2.x is a devDependency it merges the `biome.json` into the one governing the environment and copies the rules; otherwise it copies only the docs without their `Enforced by` lines. A half-built environment that already has conventions docs gets nothing. Where the environment receives the `ts-backend` docs, accepting it also adds `query-criteria@0.1.1` and `named-di@0.1.1` to the environment's `dependencies` with the detected package manager (nothing when already present).

`/setup` installs the skills `deterministify` and `create-rule` from [CodelyTV/agent-harness](https://github.com/CodelyTV/agent-harness) (MIT) with the `skills` CLI (`npx -y skills@latest add codelytv/agent-harness -s deterministify -s create-rule -p -y -a codex --copy`), recorded in `skills-lock.json`; they update with `npx -y skills@latest update -p -y`. It ends by listing `/deterministify docs <paths>` for new environments and `/deterministify <paths>` for half-built ones, and never runs it.

## Build, check & drift

- `build` regenerates every provider output from the sources and overwrites the generated files in place; `.husky/pre-commit` (or the project's equivalent) runs it and stages the regenerated paths.
- `check` regenerates into a scratch tree and byte-diffs it against the committed outputs, then verifies the core against `core.sha256`, the skill descriptions (a plain scalar containing ` #` is truncated by YAML: quote it) and the generic text: every `*.md` of the core roles and of the process skills fails with `<path>:<line>: names project term "<term>"` when it names the product, the tracker, the issue prefix, an environment path or docs path of the binding, and every core role fails with `names toolchain term "<term>"` when it names the package manager or the unit test runner. Name such a value with a `{{project:<key>}}` token instead. CI runs it as a drift check.
- A hand-edit to any generated file is invisible until someone regenerates, and is then overwritten.

## Context command

`node .agent-factory/bin/ctx.mjs --file <path> [--lines a-b] [--tests] [--consumers] [--conventions <env>]` prints the file (or its lines), its test files, its consumers from the code graph (completed by `git grep`) and the conventions sections of the environment that match its path; `--diff <base> [--siblings] [--rules]` prints the changed files since the merge-base, the files sharing a class string the diff adds and the conventions lines the added lines mention. It adds to the context digest and never replaces it. One command with options, never one script per case.

## Design sources

When an issue carries `## Visual Reference`, whatever its source, the leader builds a local **design pack** at plan time: `.agent-runs/design_{change}/`, never committed. It holds one PNG per screen and state and an `index.md` listing, per line, screen · state → PNG, width, source file if any, and the approximate parts, followed by the decided deviations of the issue's `Desviaciones decididas:` line. Roles consume the pack (the digest points to it), never the source. Without `## Visual Reference` there is no pack and nothing changes.

Exploration splits screen groups above ~15 boards by zone and puts shared-component look changes and new shared components, in an epic with several screens, in a base issue that blocks the screen issues; a single-screen plan changes or creates the shared component in its own batch of the same issue, before the screens. `plan-audit` rejects a plan that does neither.

One adapter per source (`Fuente` of `## Visual Reference`):

- **artifact**: the leader downloads, with the Artifact tool's `paths` read (never Bash, curl or WebFetch), each Visual Reference artboard's `project/<path>.dc.html` and its `project/<path>.png` (same path, `.png` instead of `.dc.html`, published by the design session at approval) into `.agent-runs/design_{change}/`, and writes `index.md` (the `.dc.html` of each PNG). Nothing is rendered and no canvas runtime is stored. A missing PNG is the stop «diseño no legible: falta `project/X.png` en el artifact; publícalo desde la sesión de diseño», before implementing, never an attempt to paint it.
- **images**: attached tracker images, downloaded as they are, with no source.
- **figma**: export the frames with the Figma connector.
- **url**: Playwright screenshot.

Every adapter gives the rest of the flow one image per artboard and, if it exists, its source, so a future source only adds its adapter line.

A source with no adapter, or a missing tool (Codex has no artifact reader, Figma without the connector), is an unreadable design: the run stops before implementing (final result, no PR).

Fidelity is that the screen is the same as its artboard (layout, components, data order, copy, colours, typography, sizes, spacing and alignment) at every width of the index; only real data, the parts marked approximate and the deviations the index lists as decided are tolerated. The `design-reviewer` verifies it, and a `Design` finding is never pinned with tests (its proof and its guard are the capture). A deviation from the design that is not decided in the issue's `Desviaciones decididas:` is a Doubt `what-change`, never a Decision; a shared component the plan already changes for the artboard is no deviation. Design images are never uploaded, not even to the UI-evidence branch.

## Evals

Evals measure the core against real agent runs. The package carries a reference project (`evals/fixture/`, a small pnpm monorepo with its own binding, instructions, rules and skills) and fixed cases (`evals/cases/<id>/` with `task.md`, `expected.md`, `hidden-tests/` and `case.json`). `node evals/run.mjs --commit <sha> [--baseline <sha>] [--cases C1,C3] [--reps 3] [--model <id>] [--timeout 60] [--resume]` copies the fixture into a temporary folder, extracts the commit's core over it, builds, runs the leader on the case with `claude -p`, grades the result (hidden tests, scope, traps, and a deterministic process grader) and writes `evals/results/<commit>/summary.md` (git-ignored). The fixture build alone (`pnpm fixture:build` in the package) renders every role, mode and process skill of the core against the fixture binding and fails on an unresolved token.

## Third-party code in the guard

`hooks/lib/danger-guard.mjs` and `hooks/lib/shell-unwrap.mjs` are ported from `targets/danger-guard.mjs` and `targets/shell-unwrap.mjs` of `rsc-harness` (MIT, © 2026 Eric Risco; `https://github.com/alex129/harnest` at commit `cb9e051d2fd4bafb3919dd0b9fb4a3ae5f0b5955`), with deliberate deviations (segment-scoped SQL rules, git global options skipped, token-based unwrapping). The copyright and permission notice lives in `hooks/lib/LICENSE.rsc-harness`, not in a file header, because the ported files carry no comments; keep that file next to them.

## Development

This repository is the package itself, and it consumes itself: its own binding lives in `harness/`, and `.agent-factory/`, `CLAUDE.md`, `AGENTS.md`, `.claude/` and `.codex/` are its generated, committed outputs, so agents working on the package follow the same flow.

```bash
pnpm install
pnpm test                                   # package tests (node:test)
pnpm fixture:build                          # build and check the evals fixture against the core
node bin/agent-factory.mjs update --from .  # refresh the self-consumed core copy
node .agent-factory/bin/build.mjs           # regenerate the outputs
node .agent-factory/bin/check.mjs           # drift, core hash and generic-text checks
```

A change to the core (`roles/`, `providers/`, `hooks/`, `skills/`, `scripts/`, `templates/`, `roles.yaml`, this README) is followed by the `update --from .`, build and check above, and the regenerated files go in the same commit. CI (`.github/workflows/tests.yml`) runs the check, the package tests and the fixture build on every pull request.

Releases are automatic: on every push to `main`, semantic-release reads the conventional commits since the last tag, tags `v<version>`, writes the version to `package.json` and publishes a GitHub release (nothing goes to npm). Projects pin a tag with `npx github:alex129/agent-factory#<tag>`.

## License

[MIT](LICENSE) © 2026 Alejandro Pérez. `hooks/lib/` carries ported third-party code under its own MIT notice (see Third-party code in the guard).
