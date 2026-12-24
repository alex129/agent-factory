# Agent Factory

**A team of coding agents for your repository: one flow from an idea to a reviewed pull request, for Claude Code and Codex.**

[![Release](https://img.shields.io/github/v/release/alex129/agent-factory)](https://github.com/alex129/agent-factory/releases)
[![Tests](https://github.com/alex129/agent-factory/actions/workflows/tests.yml/badge.svg)](https://github.com/alex129/agent-factory/actions/workflows/tests.yml)

Agent Factory is the core of an agent harness. It installs a set of specialised agents into a repository (an orchestrator that plans and orchestrates, a developer per environment, a review panel, a deliverer), wires the hooks that keep each of them in its lane, and compiles everything from one source into the files Claude Code and Codex read.

## Why

A single coding agent writes the code, judges its own tests and reviews its own work. Agent Factory splits those jobs between agents that cannot overstep:

- the agent that plans never edits code;
- tests are written first and must fail for the right reason before any implementation, and the implementation cannot edit, delete or move the red tests (a red-lock file the hooks enforce);
- review is done by separate reviewers, and a verifier tries to refute their findings before they count;
- the rules are enforced by hooks, not only asked for in a prompt.

The harness is generic. Everything specific to a project (paths, commands, tracker, CI, conventions, skills) lives in that project's binding, so the same core serves any repository and is updated like a dependency.

## Features

- **Plan before code.** `/explore` turns an idea into a plan, has an independent reviewer audit it and files a tracker issue with acceptance criteria.
- **Test-first delivery.** `/task` runs a contract → red → green → close cycle per batch, then verification, a review panel and fix rounds, and opens the pull request.
- **From idea to pull requests.** `/explore-implement` explores, asks once, files the issue or an epic with ordered subtasks and implements each one, with its own pull request.
- **A review panel.** Correctness, conventions and tests per environment, a security reviewer, a design reviewer against the issue's design, and a finding verifier.
- **Guard rails as hooks.** Read-only roles cannot write source, the developer cannot touch the red tests of its entry while the red-lock file lists them, cannot change the project conventions (the linter config included) unless the issue's `Convention changes:` line grants it, nor the run record (beyond the reply line `run-state.mjs reply` appends), and may run only scoped checks, and destructive shell commands are denied or need confirmation.
- **Two providers, one source.** The same roles, modes and skills are generated for Claude Code (`CLAUDE.md`, `.claude/`) and Codex (`AGENTS.md`, `.codex/`).
- **Project binding.** One YAML file holds every project fact, validated at build time; a drift check keeps the generated files honest in CI.
- **Convention templates.** Optional TypeScript conventions docs with Biome GritQL rules for backend, web, mobile and shared packages.
- **Evals.** A reference project and fixed cases measure the whole flow against real agent runs.

## How it works

```mermaid
flowchart LR
    A["/explore"] --> B["Reviewed plan"]
    B --> C["Tracker issue"]
    C --> D["/task"]
    subgraph task ["/task run"]
        D --> E["Contract"]
        E --> F["Red tests"]
        F --> G["Green"]
        G --> H["Close"]
        H --> I["Verification"]
        I --> J["Review panel"]
        J -->|changes requested| K["Fix round"]
        K --> J
    end
    J -->|approved| L["Pull request"]
```

1. **`/explore <idea>`** researches the product, writes an exploration note with a plan, has the `proposal-reviewer` audit it, and ends in a tracker issue (or an epic of independent sub-issues) with the plan in its agent notes.
2. **`/task <issue>`** starts the `orchestrator`, which walks the run with the step engine (`orchestrate.mjs next`): it prints each step, the launches and the commands. It detects the environments the issue touches, splits the work into batches and, per queue entry and environment, launches one `developer` in one `cycle`. The developer writes the contract (signatures, stubs) and the failing unit tests, commits them with `orchestrate.mjs red`, which locks the red files in `.agent-runs/red-lock_<env>.md`, then makes them pass batch by batch without touching them and closes with the close tests (those of the test kinds the project declares, and UI evidence); the engine deletes the lock file and commits the rest as `green`.
3. A `verify-runner` runs the verification; the review panel reviews the whole block; fix rounds repeat until the panel approves, stalls or needs a decision.
4. The `deliverer` commits, pushes, opens the pull request (ready for review when approved, a draft otherwise), follows CI and updates the tracker. `/task <issue> --no-pr` stops at the final result instead: it commits locally at every commit point, no push or pull request.

**`/explore-implement <idea | epic id> [--no-pr]`** runs that whole flow with one confirmation: it explores, offers to split a large plan into an epic of at most 4 ordered subtasks, creates the issues after your yes and implements them one by one, each with its own pull request, stacking a subtask on the one it depends on. A subtask left in doubt is delivered as a draft and the run goes on; one that ends early leaves out only those that depend on it. With an epic id it goes on from the next pending subtask.

See [Concepts](docs/concepts.md) for the details.

## Quick start

**Requirements:** Node `>=22`, git, Claude Code or Codex, and read access to this repository. The core hooks are Node scripts and block only when `node` is on `PATH`: without it the command exits 127, which the provider treats as a non-blocking error. Project hooks (`harness/hooks/<name>.sh`) run with bash. The CLI and the scripts the agents run are bundled: the project needs no `node_modules` for them. The CLI (`dist/agent-factory.mjs`) and the scripts (`dist/bin/`) ship prebuilt in the release asset `agent-factory.tgz`, built at release time; `npx github:alex129/agent-factory` runs a small launcher that downloads that asset, so `npx` installs no bundler.

```bash
# in the root of your git repository
npx github:alex129/agent-factory init
```

Add `<tag>` (from [Releases](https://github.com/alex129/agent-factory/releases)) to pin a version; without it the latest release is installed. `init` copies the core into `.agent-factory/`, writes a neutral template binding in `harness/`, fills it with what it detects in the project (package manager, CI forge, base branch, formatter, migrations) and, in a terminal, shows the detection and asks the basics (product name and description, report language, issue tracker, base branch when unresolved) before writing them; it detects no environments or test runner: a fresh template has one root environment (`app`, path `./`) that `/setup` replaces or splits; with no TTY, or with `CI` or `NO_COLOR` set, it asks nothing and writes the detected values with the template defaults. It then builds the outputs and ends by telling you to open Claude and run `/setup` (in a terminal `Next: open Claude and run /setup`; with no TTY, or with `CI` or `NO_COLOR` set, the plain line `agent-factory init -> open Claude and run /setup`). An existing harness, valid or not, is always set aside unchanged in `.agent-factory/previous/harness/` (with the copies of core skills in `.agents/skills/` under `.agent-factory/previous/`) and replaced by the template; `init` never migrates it, and `update` is the upgrade command.

Then open Claude Code in the repository and run:

```text
/setup
```

`/setup` reads the project, asks one guided question at a time for what it cannot read (tracker, test runners, linter, conventions), confirms a numbered summary of the defaults, writes the binding, the instructions and the rules, offers the convention templates, rebuilds and, with a linter, proposes a few base lint rules for you to pick. Commit the result. Run `/setup` again on an installed harness and it shows what `check` reports as missing and, apart, the optional things the project lacks, and adds only what you accept, leaving what is already set.

Your first run:

```text
/explore add a CSV export to the orders list
/task <ISSUE-ID>
```

The full walkthrough is in [Getting started](docs/getting-started.md).

## Roles

Each role has a model tier and an effort in [`roles.yaml`](roles.yaml); [`providers/`](providers) maps them to concrete models per provider.

| Role | Tier | Does | Cannot |
|---|---|---|---|
| `orchestrator` | orchestrator | Plans, delegates every change, runs the verification and the review panel, delivers | Edit or write files (no Edit/Write tools); write to the code roots from the shell |
| `developer` | builder | Develops one queue entry in one environment: one `cycle` (the contract and the failing unit tests, then the green batches and the close tests), and the fix rounds | Edit, delete or move a file a red-lock file lists; run unscoped test, type-check or lint commands |
| `verify-runner` | light | Runs the verification commands and reports PASS/FAIL | Write outside `.agent-runs/` |
| `reviewer` | prime | Reviews one environment's diff: correctness, conventions, tests | Write outside `.agent-runs/`; run verification commands |
| `reviewer-security` | prime | Reviews the diff for tenant isolation, authorization, injection, secrets | Write outside `.agent-runs/`; run verification commands |
| `design-reviewer` | support | Compares UI captures with the issue's design artboards | Write outside `.agent-runs/`; run verification commands |
| `finding-verifier` | support | Tries to refute each review finding | Write outside `.agent-runs/`; run verification commands |
| `proposal-reviewer` | prime | Reviews the plan of an exploration before its issue exists | Write outside `.agent-runs/`; run verification commands |
| `revert-planner` | light | Rates how reversible the block's database migrations are | Write outside `.agent-runs/`; run verification commands |
| `deliverer` | light | Commits, opens the pull request, follows CI, updates the tracker | Write outside `.agent-runs/`; run verification commands |

Every role also passes through the destructive-command guard. [Hooks](docs/hooks.md) lists what each hook blocks and why.

## Supported providers

| Provider | Generated files | Models (from `providers/*.yaml`) |
|---|---|---|
| Claude Code | `CLAUDE.md`, `.claude/agents/`, `.claude/agent-modes/`, `.claude/skills/`, `.claude/rules/`, `.claude/settings.json` | `prime`, `orchestrator`: Opus; `builder`, `support`: Sonnet; `light`: Haiku |
| Codex | `AGENTS.md`, `apps/<env>/AGENTS.md`, `.codex/agents/`, `.codex/agent-modes/`, `.codex/skills/`, `.codex/config.toml`, `.codex/hooks.json`, `.codex/hooks/` | the GPT models named in `providers/codex.yaml` |

## Versioning and updates

Releases follow [semantic versioning](https://semver.org) and are cut automatically from [conventional commits](https://www.conventionalcommits.org) on `main`. A project installs the latest release, or a pinned one:

```bash
npx github:alex129/agent-factory update
```

Add `<tag>` to pin a version; without it the latest release is installed. `update` replaces only `.agent-factory/core/`, `.agent-factory/bin/`, `core.sha256` and `version`, then runs `build` and `check`; you review the regenerated diff and commit it. The release policy: a change that requires projects to change their binding, their layout or how they call the CLI is released as a **major** version and says so in a `BREAKING CHANGE` footer; features are minor, fixes are patches. The [changelog](https://github.com/alex129/agent-factory/releases) is on the releases page.

## Documentation

| Guide | Contents |
|---|---|
| [Getting started](docs/getting-started.md) | Installing into a real project, step by step |
| [Concepts](docs/concepts.md) | Roles, modes, process skills, hooks, the binding and the generated outputs |
| [Configuration](docs/configuration.md) | `harness/project.yaml`, key by key |
| [CLI](docs/cli.md) | `init`, `update`, `build`, `check`: options and exit codes |
| [Templates](docs/templates.md) | The convention templates and the third-party skills `/setup` installs |
| [Hooks](docs/hooks.md) | What each hook blocks and why |
| [Evals](docs/evals.md) | What the evals measure and how to run them |
| [Troubleshooting](docs/troubleshooting.md) | Common errors and FAQ |

The [Reference](#reference) below is the technical summary the agents themselves read: this README is copied to `.agent-factory/core/README.md` in every project.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for the local setup, the tests and the commit conventions, and the [Code of Conduct](CODE_OF_CONDUCT.md).

## Security

Please report vulnerabilities privately, as described in [SECURITY.md](SECURITY.md).

## License

© 2026 Alejandro Pérez. All rights reserved; see [LICENSE](LICENSE). `hooks/lib/` carries ported third-party code under its own MIT notice (see [Third-party code in the guard](#third-party-code-in-the-guard)).

# Reference

## Usage

| Command | What it does |
|---|---|
| `agent-factory init [--from <dir>] [<tag>]` | asks the basics first in a terminal (nothing is asked with no TTY or with `CI` or `NO_COLOR` set), moves an existing `harness/`, valid or not, untouched to `.agent-factory/previous/harness/` (no migration is applied to it), runs `update`, copies the previous files and writes the neutral template binding filled with the detected values and the answers. The tracker has no default: `none` is the file tracker on `tasks/<ID>.md`, and `linear`, `github` and `jira` write the five operations. A key that becomes required needs a `defaults.yaml` value or a `RETIRED_KEYS` rename, so `update` migrates it; core-skill copies in `.agents/skills/` move to `.agent-factory/previous/.agents/skills/`; each path set aside prints a `<path> -> .agent-factory/previous/<path>` line; build; prints the `/setup` line. Installs `<tag>`, or the latest release |
| `agent-factory update [--from <dir>] [<tag>]` | Rewrites `.agent-factory/core/`, `.agent-factory/bin/`, `core.sha256` and `version` from the release `<tag>` (the latest one without it) or from a local folder (`--from`, version `local`), then migrates `harness/project.yaml` when it exists (see Update) and runs `build` and `check` |
| `agent-factory build` | Regenerates every output (the same as `node .agent-factory/bin/build.mjs`) |
| `agent-factory check` | Fails on drift of the generated outputs, on a core or bundled scripts (`.agent-factory/core/`, `.agent-factory/bin/`) that do not match `core.sha256`, on a truncated skill description, on project, toolchain or test kind terms in the generic text and on a security review without its `security-review` skill; prints a notice, without failing, when that skill is listed in only one of its two places or when the root Biome config does not exclude `.agent-factory` (the same as `node .agent-factory/bin/check.mjs`) |

The project root is `git rev-parse --show-toplevel` of the working directory (the working directory itself outside a git repository). The scripts the agents and the hooks run are bundled entry points of `.agent-factory/bin/`: `build.mjs`, `check.mjs`, `ctx.mjs` (the context command), `run-metrics.mjs`, `review-consolidate.mjs`, `watch-run.mjs`, `otel-receiver.mjs`, `diff-size.mjs`, `run-state.mjs` (the run state file's writer) and `orchestrate.mjs` (the orchestrator's step engine: `next`, `red`, `panel`, `unstack`).

The run record `.agent-runs/metrics_none.md` belongs to one run. A `run-state.mjs init` without `--resume` over an earlier record first moves every entry of `.agent-runs/` except `explorations/` and `done/` to `.agent-runs/done/<issue of that record>/` (`none` for a record with no `issue` line), replacing an older archive of that issue; an issue id that is not one folder name (empty, `.`, `..`, or holding `/` or `\`), in that record or in `issue=`, is refused with nothing moved. With no earlier record it moves nothing and removes leftover `entry_*.md` files; `--resume` does neither. `run-state.mjs restore <issue>` archives the current record, when there is one, and brings that issue's files back, removing its archive folder; it refuses when the issue has no archive or the current record already is that issue.

`init` also takes `base=<branch>` and `epic=<id>` (neither empty nor with whitespace) and writes them as `base` and `epic` lines; the `base=<branch>` op appends another `base` line, and the last one wins. With a `base` line the engine uses that branch where it would use `ci.base_branch` (`main` when unset): the verify-runner's `Base branch:` and the result file's Base name it, and the block start (so the changed files and the panel base), the revert-planner's `Base:` and the merge before delivery (only with a remote) read `origin/<branch>` when it exists and the local branch otherwise. With an `epic` line the `done` step prints `Next: /explore-implement <epic>`, with ` --no-pr` on a `--no-pr` run.

`orchestrate.mjs unstack --blocker <head sha> --merged <merge commit sha> --modes <dir>` syncs a branch stacked on a pull request that has merged. It refuses without a run record of the current branch. With a remote it then fetches the project base (`ci.base_branch`, else `main`) and the blocker head. It refuses a `--blocker` that is no known commit and a `--merged` that is not in the project base (`origin/<base>` when it exists, else the local branch). When the blocker head is not an ancestor of `--merged` (a squash), it merges the blocker head, then `<merged>^`, then `<merged>` with `-s ours`; in every case it then merges the project base, skipping what HEAD already holds, each merge with its own merge commit (`--no-ff`, so a branch with no commit of its own is not fast-forwarded), and only then appends `base <project base>` to the record. A merge that fails halts as `base-merge` with the conflicted paths, and its `Then:` line is the same command, to run again once the resolution is committed. It never rebases or pushes.

## Layout in a project

| Path | What it holds | Edit it? |
|---|---|---|
| `.agent-factory/core/` | The core: `roles/`, `roles/modes/`, `providers/`, `skills/` (process skills), `scripts/`, `roles.yaml`, `defaults.yaml`, this README | Never: `update` rewrites it, and `check` fails when it no longer matches `.agent-factory/core.sha256` |
| `.agent-factory/bin/` | The bundled scripts (copied from the prebuilt `dist/bin/` of the release asset; bundled with esbuild, `yaml` inside, from a `--from` source checkout), `model-prices.json`, and `hooks/` (the core hook bundles and `LICENSE.rsc-harness`) | Never: `update` rewrites it, and `check` fails when it no longer matches `.agent-factory/core.sha256` |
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
| `harness/hooks/*.sh` (declared in the binding `hooks:`) | `.claude/settings.json` hook entries, `.codex/hooks/dispatch.json` |
| `.agents/skills/*` | `.claude/skills/*`, `.codex/skills/*` |
| the core: `roles/<role>.md` and the fragments pulled in by `{{include:<name>}}` lines, `roles/modes/<role>/<mode>.md`, `roles.yaml`, `providers/{claude,codex}.yaml`, `skills/` | `.claude/agents/*`, `.claude/agent-modes/*`, `.codex/agents/*`, `.codex/agent-modes/*`, `.codex/config.toml`, `.codex/hooks.json` |

The core is edited in the agent-factory repository, then copied into each project with `update`. Hand-maintained files that are not generated stay with the project (routines, learnings).

## What a project provides

| Piece | Where | What it holds |
|---|---|---|
| Binding | `harness/project.yaml` | Every project fact the generic flow reads (see Project binding) |
| Instructions | `harness/instructions.md` | The repo-wide rules, rendered into `CLAUDE.md` and `AGENTS.md`; it carries the `## Simplicity` rule that developer, reviewer, proposal-reviewer, `explore` and `create-issue` cite |
| Rules | `harness/rules/<env>.md` | Short pointers to the sections of an environment's conventions doc, rendered into `.claude/rules/<env>.md` and `apps/<env>/AGENTS.md`; an environment's `rules_app` (a rank, or `false`) enables it |
| Skills | `.agents/skills/<name>/SKILL.md` | The how: recipes per environment. Registered per environment in `environments[].skills`, per role in `role_skills` and, for a batch type, in `role_batch_skills` (an empty list is valid and renders `None`) |
| Hooks | `harness/hooks/<name>.sh` | Project hooks, wired by the binding `hooks:` section |
| Slots | `harness/slots/<name>.md` | Project text inserted where the core carries `{{project-slot:<name>}}` |
| Tests | `environments[].tests` of the binding | Each environment's unit tests and the project's other test kinds, UI evidence included |

**Hooks.** The core wires its own hooks by name from `.agent-factory/core/roles.yaml` (`global_hooks`, `global_post_hooks`, `global_session_hooks`, `global_stop_hooks`, `global_start_hooks`, `global_handback_hooks` and each role's `hooks`, optionally with arguments: `block-unscoped-runs developer`). A project declares its own in the binding: `hooks.session_start` (SessionStart), `hooks.stop` (Stop, after any core Stop entry), `hooks.global` (every agent's PreToolUse, and the Codex dispatcher) and `hooks.roles.<role>` (that role's hooks); each name is `harness/hooks/<name>.sh`, and a name that exists in both roots fails the build. Claude runs each core hook as `node "$CLAUDE_PROJECT_DIR/.agent-factory/bin/hooks/<name>.mjs"` and each project hook from `$CLAUDE_PROJECT_DIR/harness/hooks`; on Codex the dispatcher `codex-dispatch.mjs` reads the hooks of each role from `.codex/hooks/dispatch.json`, which the build writes, and runs core and project hooks in the same order.

**Slots.** A line holding only `{{project-slot:<name>}}` is replaced by the content of `harness/slots/<name>.md`; a token inside a line is replaced inline; with no file (or no `harness/slots/`), the token and its line disappear. Slot names are lowercase letters, digits and hyphens. The core uses slots for guidance only some projects have (for instance the rules for imported third-party skill guides), so the generic text never names them.

**Test kinds.** Each environment declares its tests once in `environments[].tests`. The reserved id `unit` is the tests written first: `{id: unit, files, run?, run_file, unit_projects?}`. The gate of an environment is its `checks` and then the `run` of its unit tests. Any other entry is one of the project's test kinds, `{id, files, skill, run_file, dir?, before?, checks?, captures, in_session}`: `run_file` always runs from the repository root with `<file>…` the kind's files and `dir` the directory those paths are written relative to; `before` commands run once before the first `run_file` that names them (deduplicated by text); `checks` are static commands that run when the block created or modified files of the kind (with `<files>`); `captures` marks a kind that produces UI captures; `in_session` marks one the developer runs once when it writes it, the others running only in the final run. A project with no kind asks for no final run, and its result file records `Final run: skipped — no test kind declared`.

## Project binding

`harness/project.yaml` holds the project facts; the roles, modes, process skills and the hooks read it, and `.agent-factory/core/scripts/` validates it (the build fails on a missing required key; `init`, `build` and `check` stop earlier with «cannot resolve {{project:<key>}}: add `<key>` to harness/project.yaml, or guard the line with {{project-if:<key>}}» for a key a core text or project source uses unguarded; an unknown key, a value of the wrong type or a value containing `'''`). The checks run in order: the literal-only check and the reference resolution each stop at their first problem; the schema validation then lists every missing key, unknown key and wrong type at once, one line per key in schema order; the `'''` check, first hit only, runs once those are fixed.

Top-level keys: `product`, `toolchain` (`package_manager`, `unit_test_runner`: the toolchain words `check` keeps out of the core roles), `environments`, `tests`, `migrations`, `ci`, `graph` (optional: its absence means the project has no code graph and the generated texts never name one; keys `setup`, the command that leaves the graph ready to query, `install`, `install_fallback` (optional) and `covers`; any other key fails validation), `conventions`, `code_roots`, `hooks`, `role_skills`, `role_batch_skills`, `tracker`, `reports`, `telemetry` and `design` (unvalidated).

- **`environments[]`**: `id`, `label`, `tasks_rank`, `explore_signal`, `paths`, `docs` (`path`, `read_in_full`, `conventions`), `skills` (a list of `{topic, names}`), `checks`, `batch` (`green_batches`, `strategy`, `parallel`), `rules_app`, `security_review`, `domain_design_paths`, `domain_design_skills`, `ui` (`{source}`), `tests` (a list, see Test kinds; `[]` declares none). `id`, `label`, `tasks_rank` and `paths` must be literal. `security_review: true` needs the project skill `security-review` (`.agents/skills/security-review/SKILL.md`), listed in `role_skills.reviewer-security` and in the environment's `skills`: `check` fails when neither list names it or its file is missing, and prints a notice when only one does. The built-in `harness` environment is added by the build when `tests.verification.harness` exists; its docs are `.agent-factory/core/README.md` (this page) and its paths the harness sources.
- **`tests`**: `support`, `ui_evidence_dir`, `services_check`, and `verification` (`package_typecheck`, `dist_packages`, `dist_build` and the optional `harness_build`, `harness_check`, `harness_test`, `harness`). A key left out means «not configured»: the step that uses it does not run. An unknown key in `tests`, in an `environments[]` item or in one of its `tests` fails the build; the rest of the binding is not that strict.
- **`tracker`**: `name`, `team`, `issue_prefix`, `branch_prefix`, `connector`, `project` (optional), the operations the flow calls (`read`, `children`, `find`, `set_state`, `create`, all required), `labels` (`harness`, `feature`, `improvement`, `bug`, `refactor`, `chore`), `states` (`in_progress`, `in_review`, `done`, `canceled`, `backlog`, `todo`, `triage`).
- **`ci`**: `forge`, `forge_cli`, `forge_url`, `service`, `contributing_doc`, `install`, `workflows`, `workflow_files`, `jobs`, `names`, `labels`, `base_branch`, `main_branch`, `pre_commit`, `format_files`, `lint_files`, `lint_config` (the root-relative paths of the linter config files, or `none`; an implementation changes them only when the issue grants it, like a conventions doc), `review_excluded_paths` and the templates and texts the delivery posts.
- **`reports`**: the language, section titles, fixed sentences and the templates (`summary`, `follow_up`, `doubt`, `rollback`) of the final result and the pull request. The core adds the ✅/❌ icon before `texts.review_approved` and `texts.review_unapproved`; these texts must not start with one. The neutral template does not carry it: `defaults.yaml` at the package root holds the default `reports` section, and `init` and `update` add every key of it the binding lacks (see Update).
- **`telemetry`**: `receiver_id` and `events_log`; they must be literal, because the dependency-free reader of the OTel receiver reads them.

A string value may name another binding value with `{{project:<dotted.key>}}` (resolved recursively before validation; an unknown key or a cycle fails naming it). A source names a value with the same token (a scalar; a list of scalars joins with `, `; a segment after a list of entries with an `id` selects the entry), a whole generated block with a line holding only `{{project-block:<name>}}` (`environment-config`, `batch-strategies`, `test-commands`, `report-summary-template`, `report-follow-up-template`, `report-doubt-template`, `explore-environments`, `environment-paths`, `ci-local-hook-coverage`, `environment-checks`, `test-kinds`), and a line starting with `{{project-if:<dotted.key>}} `, which keeps the rest of the line only when the key exists and is not empty, and a line starting with `{{project-unless:<dotted.key>}} `, which keeps the rest of the line only when the key is missing or empty (an unknown key fails naming the directive; the key `test_kinds` is filled when an environment declares a test kind). The exact, case-sensitive string `none` counts as empty for both directives, and a `{{project:<dotted.key>}}` token that resolves to `none` fails the build naming the file and the key: guard the line with `{{project-if:<dotted.key>}}`. The build resolves a source in this order: includes, slots, project blocks, project tokens, provider tokens, batch-skills tokens (`{{batch-skills:<role>.<batch>}}`), then the leftover check, which fails naming the file and the token for any `{{…}}` left in a role, a mode or a process skill.

The hooks read the generated `.agent-factory/binding.json` (`conventions` (`sources` and `generated`), `code_roots`, each environment's unit files and file run, the kind test files and runs, `tests.support`, `tests.ui_evidence_dir`, `tests.verification.package_typecheck`, `ci.lint_files`, `ci.format_files`, each environment's `id`, `paths`, gate and `unit`, and the binding `hooks:`) and deny, naming the build, when it is missing or unreadable.

## Role skills and batch skills

A role's `skills:` list in `.agent-factory/core/roles.yaml` holds the process skills; the project's `role_skills` and `role_batch_skills` hold the rest, merged after it with no duplicates. The build never preloads a skill: it renders each role's registry into a `## Project skills (load on demand)` section of the agent body, one line per skill with its description and path, and the orchestrator's digest names the skills each batch reads. An unknown skill, or a batch skill outside the role's skills, fails the build naming `harness/project.yaml › role_skills` or `› role_batch_skills`. The one exception is a `security-review` listed in `role_skills` whose file is missing while an environment has `security_review: true`: the build leaves it out, of the role and of its batches, and `check` reports it. The process skills (`task`, `deliver-pr`, `code-review-pr`, `plan-audit`, `explore`, `create-issue`, `setup`, `explore-implement`) live in the core and take project facts from the binding; `setup` carries `disable-model-invocation: true` and is registered to no role.

## Configuration

Everything configurable is in the binding, the instructions, the rules, the skills, the hooks and the slots. The core reads, besides the binding: `.agent-factory/core/roles.yaml` (each role's `tier`, `effort`, skills, hooks) and `.agent-factory/core/providers/{claude,codex}.yaml` (tiers mapped to concrete models, effort mapped to concrete values, hook paths, settings). A role's model or effort is changed there, in the core, never hard-coded elsewhere; roles sharing a tier move together.

## Update

```bash
npx github:alex129/agent-factory update
```

Add `<tag>` to pin a version; without it the latest release is installed. `update` copies the core of that release (its tag is recorded in `.agent-factory/version`) and replaces `.agent-factory/core/`, `.agent-factory/bin/`, `core.sha256` and `version`, then runs `build` and `check`; it touches `harness/project.yaml` only through the migration below, never `.agents/skills/`, and the build never deletes `.agent-factory/`. Review the generated diff. `check` fails when a file of the core copy or of the bundled scripts was edited, added or removed by hand. When an environment has `security_review: true` and the `security-review` skill is missing, `update` replaces the core and ends with the `check` error that says how to fix it.

`update` also migrates `harness/project.yaml` with the `defaults.yaml` of the installed release, so a new release never breaks an existing binding: it adds every key of `defaults.yaml` the binding lacks (deep through mappings; a value the project already has always wins; lists and scalars are never merged), removes the keys the release retired (`RETIRED_KEYS` in `scripts/project-binding/retired-keys.ts`) and renames the retired keys that have a replacement; when the new key is already set it wins and the old key is removed, printing its value. It also replaces a default text or template of an earlier release (`RETIRED_DEFAULTS`, the previous values) that the project never changed with the current `defaults.yaml` value (`updated <key> (previous default)`), and marks with `— to decide` what needs your decision: the removed keys that have no replacement to convert to (`tests.red`, `tests.close`, the removed `tests.verification.*` runs, `ui.evidence`) and, when `reports.language` is not `en`, each added or updated `reports` text to translate. When `tests.verification.harness` is set and the `harness` section is missing, it also adds the generic `harness.docs` (`added harness.docs`). When `ci.lint_config` is missing, it adds the linter and formatter config files found at the project root, or `none` when there are none (`added ci.lint_config`). A `{{project:<key>}}` reference to a retired key, anywhere in the binding, is inlined with the key's resolved value when the key is removed and repointed to the new key when it is renamed. It never deletes a key it does not know, keeps the comments and formatting of the rest of the file, writes only when something changed and prints `harness/project.yaml: <change>` per change (`added <key>`, `removed <key>`, `renamed <old> -> <new>`, `removed <old> (<new> already set; its value was <json>)`, `updated <key> (previous default)`, `rewrote <location>: <reference> -> <replacement>` per rewritten reference).

`update` also converts the earlier test keys (`test_command`, `test_commands`, `tests.unit`, `tests.kinds`, `unit_projects`) to `environments[].tests`, keeping every gate's commands and rewriting the references in the binding, the instructions, the rules and the slots (see `docs/configuration.md` of the package › Defaults and retired keys).

The migration also moves the `implementer` and `test-writer` keys of `role_skills`, `role_batch_skills` and `hooks.roles` to `developer`, merging their lists without duplicates (`role_batch_skills` per batch type) and printing `moved <section>.<old> -> <section>.developer` per move; a section whose lists are not well shaped is left as it is. It likewise moves the old main-role key (`leader`) of those three sections to `orchestrator` (`moved <section>.leader -> <section>.orchestrator`); when `orchestrator` is already set it wins and the old key is removed, printing its value (`removed <section>.leader (orchestrator already set; its value was <json>)`).

`update` also renames the slot files `harness/slots/leader.md` and `harness/slots/leader-plan.md` to `orchestrator.md` and `orchestrator-plan.md`, printing `<old> -> <new>` per file; when the new file already exists it is left untouched and the old one is set aside under `.agent-factory/previous/` (`<old> -> .agent-factory/previous/<old>`).

In `graph`, the migration renames `unpack` to `setup` and removes `branch` and `local` (retired keys), then removes every `graph` key valued `none` (`removed graph.<key> (none)`), inlining the references to it with its value, and the whole `graph` section when neither `setup` nor `install` remains (`removed graph (no setup or install)`). Validation stops, with the named fix (for example «renamed to `graph.setup`»), when a project source (`harness/instructions.md`, `harness/rules/*.md`, `harness/slots/*.md`) still cites a renamed or removed key: project sources are never rewritten. Project facts (tracker, environments, tests, ci) never have a default.

## Templates

`update` copies `templates/` into `.agent-factory/core/templates/`; `/setup` offers the convention templates per environment (step d) and copies only what the user accepts. Two are not offered there: `security-review`, which `/setup` fills on question 8, and `templates/project/harness`, the neutral binding `init` writes, never offered by `/setup`.

| Template | Ships |
|---|---|
| `base` | `instructions.md`: a `## Simplicity` section, no code comments, conventional commits; appended to `harness/instructions.md`, for any language |
| `ts-backend` | `docs/architecture.md`, `docs/conventions.md`, a `biome.json` and 14 GritQL rules in `biome/` |
| `ts-web` | `docs/architecture.md`, `docs/conventions.md`, a `biome.json` and 13 GritQL rules |
| `ts-mobile` | `docs/architecture.md`, `docs/conventions.md`, a `biome.json` and 11 GritQL rules |
| `ts-shared` | `docs/conventions.md`, a `biome.json` and 4 GritQL rules |
| `security-review` | `SKILL.md`: the skeleton of the project's security checklist, one section per category of `reviewer-security`; `/setup` fills it from the code on question 8 and does not offer it in step d |
| `project` | `harness/project.yaml` and `harness/instructions.md`: the neutral binding `init` writes, never offered by `/setup` |

Each TS template also has `rule-tests/` (a failing and a passing sample per rule), which the package tests run and `/setup` never copies. The docs mark each convention a rule enforces with `Enforced by: Biome · <rule>`; the `.grit` messages carry the `@@DOCS@@` marker, which `/setup` replaces with the environment's docs path.

`/setup` picks the stack from the dependencies (`fastify` or `@prisma/client` → `ts-backend`, `next` → `ts-web`, `@capacitor/core` → `ts-mobile`, a package with only `zod` → `ts-shared`; otherwise only `base`). It copies the docs and sets `docs.read_in_full` and `docs.conventions`. Where Biome 2.x is a devDependency it merges the `biome.json` into the one governing the environment and copies the rules; otherwise it copies only the docs without their `Enforced by` lines. A half-built environment that already has conventions docs gets nothing. Where the environment receives the `ts-backend` docs, accepting it also adds `query-criteria@0.1.1` and `named-di@0.1.1` to the environment's `dependencies` with the detected package manager (nothing when already present).

`/setup` installs the skills `deterministify` and `create-rule` from [CodelyTV/agent-harness](https://github.com/CodelyTV/agent-harness) (MIT) with the `skills` CLI (`npx -y skills@latest add codelytv/agent-harness -s deterministify -s create-rule -p -y -a codex --copy`), recorded in `skills-lock.json`; they update with `npx -y skills@latest update -p -y`. It may also install a linter, with your consent, when the project has none. After the build, when the linter has a command that takes files, it proposes base lint rules (the linter's recommended set when off, and at most 5 built-in rules) and adds the ones you pick; a rule the code already breaks goes in as a warning (left out or turned off when warnings fail the lint command or CI). It ends by recommending `/deterministify docs <paths>` for new environments and `/deterministify <paths>` for half-built ones, and never runs it.

## Build, check & drift

- `build` regenerates every provider output from the sources and overwrites the generated files in place; `.husky/pre-commit` (or the project's equivalent) runs it and stages the regenerated paths.
- `check` first verifies the core and the bundled scripts against `core.sha256` and stops there on a mismatch. It then verifies that `harness/project.yaml` has every project key the core text uses, regenerates the outputs in memory and byte-diffs them against the committed ones, and verifies the skill descriptions (a plain scalar containing ` #` is truncated by YAML: quote it) and the generic text: every `*.md` of the core roles and of the process skills, and every provider `*.yaml`, fails with `<path>:<line>: names project term "<term>"` when it names the product, the tracker, the issue prefix, an environment path or docs path of the binding (paths that are core folders or files, such as `roles/`, `skills/`, `hooks/`, `scripts/`, `providers/`, `templates/`, `bin/`, `docs/`, `roles.yaml`, `README.md`, `package.json`, `biome.json` and `tsconfig.json`, are not terms), and every core role fails with `names toolchain term "<term>"` when it names the package manager or the unit test runner. Name such a value with a `{{project:<key>}}` token instead. Every one of those files also fails with `names test kind term "integration/e2e"` when it names those test kinds as if every project had them: name the project's test kinds (the `test-kinds` table) instead. Last, every environment with `security_review: true` needs the `security-review` skill: it fails when neither `role_skills.reviewer-security` nor the environment's `skills` lists it, or when `.agents/skills/security-review/SKILL.md` is missing, and prints a `harness:check notice -> …` line when only one of the two lists it. `build` does not fail on a missing registration. When the drift diff fails, `check` also prints these security review errors. CI runs it as a drift check.
- A hand-edit to any generated file is invisible until someone regenerates, and is then overwritten.

## Context command

`node .agent-factory/bin/ctx.mjs --file <path> [--lines a-b] [--tests] [--consumers] [--conventions <env>]` prints the file (or its lines), its test files, its consumers from the code graph (completed by `git grep`) and the conventions sections of the environment that match its path; `--diff <base> [--siblings] [--rules]` prints the changed files since the merge-base, the files sharing a class string the diff adds and the conventions lines the added lines mention. It adds to the context digest and never replaces it. One command with options, never one script per case.

## Design sources

When an issue carries `## Visual Reference`, whatever its source, the orchestrator builds a local **design pack** at plan time: `.agent-runs/design_{change}/`, never committed. It holds one PNG per screen and state and an `index.md` listing, per line, screen · state → PNG, width, source file if any, and the approximate parts, followed by the decided deviations of the issue's `Desviaciones decididas:` line. Roles consume the pack (the digest points to it), never the source. Without `## Visual Reference` there is no pack and nothing changes.

Exploration splits screen groups above ~15 boards by zone and puts shared-component look changes and new shared components, in an epic with several screens, in a base issue that blocks the screen issues; a single-screen plan changes or creates the shared component in its own batch of the same issue, before the screens. `plan-audit` rejects a plan that does neither.

One adapter per source (`Fuente` of `## Visual Reference`):

- **artifact**: the orchestrator downloads, with the Artifact tool's `paths` read (never Bash, curl or WebFetch), each Visual Reference artboard's `project/<path>.dc.html` and its `project/<path>.png` (same path, `.png` instead of `.dc.html`, published by the design session at approval) into `.agent-runs/design_{change}/`, and writes `index.md` (the `.dc.html` of each PNG). Nothing is rendered and no canvas runtime is stored. A missing PNG is the stop «diseño no legible: falta `project/X.png` en el artifact; publícalo desde la sesión de diseño», before implementing, never an attempt to paint it.
- **images**: attached tracker images, downloaded as they are, with no source.
- **figma**: export the frames with the Figma connector.
- **url**: Playwright screenshot.

Every adapter gives the rest of the flow one image per artboard and, if it exists, its source, so a future source only adds its adapter line.

A source with no adapter, or a missing tool (Codex has no artifact reader, Figma without the connector), is an unreadable design: the run stops before implementing (final result, no PR).

Fidelity is that the screen is the same as its artboard (layout, components, data order, copy, colours, typography, sizes, spacing and alignment) at every width of the index; only real data, the parts marked approximate and the deviations the index lists as decided are tolerated. The `design-reviewer` verifies it, and a `Design` finding is never pinned with tests (its proof and its guard are the capture). A deviation from the design that is not decided in the issue's `Desviaciones decididas:` is a Doubt `what-change`, never a Decision; a shared component the plan already changes for the artboard is no deviation. Design images are never uploaded, not even to the UI-evidence branch.

## Evals

Evals measure the core against real agent runs. The package carries a reference project (`evals/fixture/`, a small pnpm monorepo with its own binding, instructions, rules and skills) and fixed cases (`evals/cases/<id>/` with `task.md`, `expected.md`, `hidden-tests/` and `case.json`). Every case runs through the workflow `Evals` in GitHub Actions, on the `run-evals` label or a manual dispatch (inputs `pr`, `reps`, `kinds`, `cases`, `model`, `baseline`, `expect_*`), and is graded against `--baseline main` (the latest run of the same model on `main`) unless the `baseline` input gives a run id, which may be of another model. Each case has a kind (`task` by default, `setup` or `epic`) that decides its prompt (`evals/prompts/<kind>.txt`), its baseline (the latest full run of that kind on `main`) and its section and verdict in the summary. `node evals/run.ts prepare --commit <ref> [--cases C1,C3] [--kinds task,setup,epic] [--reps 3] [--model <id>] [--repo <git url>]` copies the fixture into a temporary folder once per run, extracts the commit's core over it, installs and builds, and commits that tree as `fixture with harness` on `main` of the eval repo (`alex129/harness-evals`) together with `runs/<id>/plan.json`. Each rep branch `run/<id>/<caseId>/rep-<n>` descends from that commit with an `eval base <caseId>` commit (task file and case seed) carrying the `Eval-Branch` trailer. A `prepare` runs only when no other run's rep jobs are still pending, because it moves the harness on `main`. The fixture hooks `eval-install` (session start) and `eval-stop` (stop) install dependencies in the rep and commit and push the run records (`.agent-runs/metrics.md`, `result.txt`) to the branch named by the trailer. `node evals/run.ts grade --run <id> [--baseline <run id>] [--repo <git url>]` fetches every rep branch, grades it (hidden tests, scope, traps, a mutation grader (StrykerJS over the lines a task rep added), and a deterministic process grader) and writes `results/<id>/summary.md` on `main` of the eval repo. The `harness-eval` skill (`.agents/skills/harness-eval/SKILL.md`) launches the workflow. A case with `"kind": "setup"` in its `case.json` (C6 no harness, C7 old harness, C12 installed harness) evaluates `/setup --answers`: its `task.md` is the answers file (written to `tasks/EVAL-<n>.md`), `prepare` deletes the case's `remove` paths, copies the seed, runs `init` and installs the eval hooks before the `eval base` commit (a case with `init: false`, as C12, keeps the fixture's installed harness and only builds: no `init` and no eval hook install), its prompt (`evals/prompts/setup.txt`) is `Read .claude/skills/setup/SKILL.md and follow it with the argument "--answers tasks/EVAL-n.md"` with the commit, no-push and unattended notices, `/setup` writes its final message to `.agent-runs/setup-result.md` (a rep is `complete` only without `missing answer` or `stopped:` in it), it is graded by `node --test "hidden-tests/*.test.mjs"` and the traps, with no process or scope grader. A case with `"kind": "epic"` (C13, two stacked subtasks) evaluates `/explore-implement <epic>` and is graded as a task case; its token and time figures cover only the last subtask. The fixture build alone (`pnpm fixture:build` in the package) renders every role, mode and process skill of the core against the fixture binding and fails on an unresolved token.

## Third-party code in the guard

`hooks/lib/danger-guard.ts`, `danger-rules.ts`, `danger-context.ts`, `git-rules.ts`, `command-rules.ts`, `delete-rules.ts`, `shell-unwrap.ts`, `shell-words.ts` and `shell-tables.ts` are ported from `targets/danger-guard.mjs` and `targets/shell-unwrap.mjs` of `rsc-harness` (MIT, © 2026 Eric Risco; `https://github.com/alex129/harnest` at commit `cb9e051d2fd4bafb3919dd0b9fb4a3ae5f0b5955`), with deliberate deviations (segment-scoped SQL rules, git global options skipped, token-based unwrapping). The copyright and permission notice lives in `hooks/lib/LICENSE.rsc-harness`, not in a file header, because the ported files carry no comments; keep that file next to them. The build ships it next to the hook bundles as `.agent-factory/bin/hooks/LICENSE.rsc-harness`.
