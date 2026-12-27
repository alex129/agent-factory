# CLI

```text
usage: agent-factory <init|update|build|check> [--from <dir>] [<tag>]
```

Run it with `npx` from GitHub:

```bash
npx github:alex129/agent-factory <command>
```

Add `<tag>` to pin a version; without it the latest release is installed.

Inside a project that already has the core, `build` and `check` also run from the bundled copies, without `npx`:

```bash
node .agent-factory/bin/build.mjs
node .agent-factory/bin/check.mjs
```

The project root is `git rev-parse --show-toplevel` of the working directory, or the working directory itself outside a git repository.

## Options

| Option | Commands | Effect |
|---|---|---|
| `--from <dir>` | `init`, `update` | Copy the core from a local folder (a checkout of this repository) instead of a release, bundling the scripts with esbuild; the recorded version is `local`, and nothing is relaunched |
| `<tag>` | `init`, `update` | The release to install, and the version written to `.agent-factory/version`. Without it, the latest `vX.Y.Z` release is installed |

Without `--from`, `init` and `update` resolve the tag (the one given, or the latest release read with `git ls-remote --tags` without prompting for credentials) and relaunch themselves as `npx --yes <repository url>#<tag> <command> <tag>` with `AGENT_FACTORY_TAG=<tag>`, so exactly that tag is installed. The process whose `AGENT_FACTORY_TAG` equals the tag runs locally and does not relaunch again. Without read access to the tags, the no-tag form fails with `agent-factory: cannot read release tags from <url>` and exit code `1`. The no-tag form needs https read access to the repository; with SSH only, pass the tag (`update <tag>`), which needs no tag lookup. `<url>` is the repository url without the `git+` prefix. `npx github:alex129/agent-factory#<tag> update` without the positional tag no longer pins: it installs the latest release. Pin by passing the tag: `npx github:alex129/agent-factory update <tag>`.

The CLI is not committed to the repository: it ships in the asset `agent-factory.tgz` of each release. The package `bin` is `bin/launcher.mjs`, which runs `dist/agent-factory.mjs` when the package holds it, and otherwise, as when `npx` fetched the package from GitHub, runs `npx --yes https://github.com/alex129/agent-factory/releases/download/v<version>/agent-factory.tgz` for its own version, with `npm_config_allow_remote=all`, passing the arguments, standard streams and exit code through. A tag with a committed `dist/` runs its CLI directly.

## `init`

Installs the core into a project.

1. In an interactive terminal, asks the basics first (see below); a cancelled prompt leaves the project untouched.
2. When `harness/project.yaml` exists, valid or not, moves `harness/` untouched to `.agent-factory/previous/harness/`, replacing an older copy, printing `harness -> .agent-factory/previous/harness`; no migration is applied to it. Right after, it cleans up the old harness (see [Cleanup of the old harness](#cleanup-of-the-old-harness)). Then runs `update` (the only command that migrates a binding), copies `CLAUDE.md`, `AGENTS.md`, `apps/*/AGENTS.md`, `.claude/` and `.codex/` to `.agent-factory/previous/`, printing `<path> -> .agent-factory/previous/<path>` for each, and writes the neutral template (`templates/project/harness`: `project.yaml` with one root environment `app` of path `./`, and `instructions.md`) into `harness/`, then adds the default keys (`reports`) to its `project.yaml`. Then it detects what it can from the project root (package manager, forge and base branch, formatter and lint, migrations) and writes the detected values over the template; an undetected value keeps the template value. It detects no environments or test runner: a fresh template has one root environment, and environment discovery is the job of `/setup`. In an interactive terminal it shows the detected values and asks the basics, each with a default: product name and description, report language (`en`, `English`), tracker (`none`, which is the file tracker on `tasks/<ID>.md` and has no default of its own, `linear`, `github` or `jira`, writing the five operations; a preset asks its team and issue prefix, `none` only the prefix, initially `TASK-`), and the base branch (only when unresolved or with several candidates). The answers are written to `harness/project.yaml` and the result is validated before `build`. Without a TTY, or with `CI` or `NO_COLOR` set, it asks nothing and writes the detected values with the template defaults.
3. Always: moves each project skill in `.agents/skills/` and each project hook in `harness/hooks/` whose name a core skill or hook already owns to `.agent-factory/previous/<same path>` (the same collision check `build` runs) and prints `<path> -> .agent-factory/previous/<path>`; a moved hook is also removed from the `hooks` declarations of `harness/project.yaml` (printing `harness/project.yaml: removed hook <name>`); other project skills and hooks stay.
4. Runs `build`.
5. Always: prints `agent-factory init -> open Claude and run /setup`.

`init` never keeps an existing harness: it is always set aside and the template is written. `update` is the upgrade command.

### Cleanup of the old harness

Only when `init` sets an old harness aside (an existing `harness/project.yaml`), it edits the project's `package.json` and CI workflows and deletes the old scripts, deterministically and without asking:

- A `harness:*` script `node <path>[ args]` whose file is named like a bundled core script (`build`, `check`, `ctx`, `run-metrics`, `watch-run`, `review-consolidate`, `otel-receiver`, `diff-size`, `run-state`) and is not already under `.agent-factory/bin/` is rewritten to `node .agent-factory/bin/<name>.mjs[ args]` (`node tools/old-harness/build.mjs --quiet` becomes `node .agent-factory/bin/build.mjs --quiet`), keeping the indentation and the trailing newline. `harness:update` is set to `npx --yes github:alex129/agent-factory update` when `harness:build` or `harness:check` exists and `harness:update` does not.
- A `harness:*` script that runs tests (`--test`, or a path matching `*.test.*` or `*.spec.*`) and runs no bundled core script is removed (`node --test tools/old-harness/*.test.mjs`).
- In `.github/workflows/*.yml|*.yaml`, a step whose `run` is exactly one command `pnpm|npm|yarn|bun [run] harness:<removed>` is removed from the source text; the comment above it and every other byte stay. A step with other commands is left.
- The files the removed or rewritten scripts ran (globs expanded, such as `tools/old-harness/build.mjs`) are deleted when `git grep` finds no reference to them outside `.agent-factory/`, and the directories left empty are removed. Outside a git repository nothing is deleted.
- Everything else is left and listed as `<change or finding> — to decide: <replacement or instruction>`: a multi-command CI step, a still-referenced file, a project-owned `harness:*` script naming the directory of a removed file, and any other reference to a removed script found with `git grep` (`<file>:<line>`).

Each change prints a line (`package.json: rewrote harness:build`, `package.json: removed harness:test`, `.github/workflows/tests.yml: removed step pnpm harness:test`, `deleted tools/old-harness/build.mjs`) followed by the to-decide lines, and all of them are written to `.agent-factory/previous/harness-cleanup.md` under `## Done` and `## To decide` (`None` when empty). A second `init` changes nothing in `package.json` or the workflows. `/setup` reads that record.

## `update`

Replaces the installed core:

- `.agent-factory/core/`: `roles/`, `providers/`, `skills/`, `scripts/`, `templates/`, `roles.yaml`, `defaults.yaml` of the source, without test files (`*.test.mjs`), and the source's `docs/reference.md` as `README.md`;
- `.agent-factory/bin/`: the bundled entry points `build.mjs`, `check.mjs`, `ctx.mjs`, `refs.mjs`, `run-metrics.mjs`, `watch-run.mjs`, `review-consolidate.mjs`, `otel-receiver.mjs`, `diff-size.mjs`, `run-state.mjs`, `orchestrate.mjs`, `probe-tests.mjs`, `publish-evidence.mjs` (`yaml` included), the core hooks under `hooks/` with `LICENSE.rsc-harness`, copied from the prebuilt `dist/bin/` of the release asset (esbuild bundles them from a `--from` source checkout);
- `.agent-factory/core.sha256`: the manifest `check` verifies `.agent-factory/core/` and `.agent-factory/bin/` against, its paths relative to `.agent-factory/`;
- `.agent-factory/version`: the installed tag, or `local` with `--from`.

It prints `agent-factory update -> .agent-factory/core at <version>`, then, when `harness/project.yaml` exists, migrates it with the source `defaults.yaml` (adds the missing default keys and a missing `ci.lint_config`, removes or renames the keys of `RETIRED_KEYS`, updates the values of `RETIRED_DEFAULTS` the project never changed, marks with `— to decide` what needs your decision, never deletes an unknown key; see [configuration](configuration.md)) and prints `harness/project.yaml: <change>` per change, then sets aside the project skills and hooks named like a core one, as `init` does (step 3), then runs `build` and `check`. It touches no other file of `.agents/skills/` or `harness/`. When that check fails, run `/setup` in Claude Code: on an installed harness it proves the test commands, shows what is missing or failing, writes only what you accept and reports what it cannot fix (see [Getting started](getting-started.md#run-setup-again)).

## `build`

Regenerates every output from `.agent-factory/core/`, `harness/` and `.agents/skills/` (see [Concepts › Generated outputs](concepts.md#generated-outputs)), overwriting the generated files and deleting generated files that no longer have a source. It prints `agent-factory build -> <n> files written` (`harness:build -> …` from `node .agent-factory/bin/build.mjs`).

It fails, naming the file and the key or token, on an invalid binding, an unknown `{{project:…}}` key, an unknown project block or slot, any `{{…}}` left after rendering, an unknown skill, a batch skill outside its role's skills, or a skill or hook name that exists in both the core and the project. The one unknown skill that does not fail is a `security-review` listed in `role_skills` whose file is missing while an environment has `security_review: true`: the build leaves it out, of the role and of its batches, and `check` reports it.

## `check`

Verifies, in order, and stops at the first group that fails:

1. the installed core and bundled scripts (`.agent-factory/core/`, `.agent-factory/bin/`) match `.agent-factory/core.sha256`;
2. a fresh build in memory matches every committed generated file byte for byte (drift);
3. no skill description is truncated by YAML (a plain scalar containing ` #`);
4. no generic text (core roles, process skills, providers) names a project term of the binding (product, tracker, issue prefix, an environment or docs path; paths that are core folders or files, such as `bin/`, `docs/`, `roles/`, `skills/`, `hooks/`, `scripts/`, `providers/`, `templates/`, `roles.yaml`, `README.md`, `package.json`, `biome.json` and `tsconfig.json`, are not terms), no core role names a toolchain term (package manager, unit test runner), and no core role, process skill or provider names `integration/e2e` as if every project had those test kinds;
5. every environment with `security_review: true` has the project skill `security-review`: `role_skills.reviewer-security` or the environment's `skills` lists it and `.agents/skills/security-review/SKILL.md` exists. The error names each environment and says how to fix it by hand.

When group 2 fails, it also prints the errors of group 5.

On success it prints three `harness:check ok -> …` lines. When only one of the two lists names `security-review`, it prints a `harness:check notice -> …` line naming the other one and still passes. When the project has a root Biome config (`biome.json`, `biome.jsonc`, `.biome.json` or `.biome.jsonc`) that does not exclude `.agent-factory`, it then prints a `harness:check notice -> …` line with the entry to add; the check still passes and changes nothing.

## Terminal output

In an interactive terminal, `init` and `update` print step by step: a badge `agent-factory` with the version (only when a tag or `--from` is given) and the working directory, and one spinner per phase (`init` first asks the basics, then sets the previous harness aside, cleans up the old harness, downloads the core, prepares the scripts, writes the manifest and version, sets aside the previous files, writes the template, sets aside the files named like the core and generates; `update` downloads the core, prepares the scripts, writes the manifest and version, migrates the configuration, then generates and checks). Each phase has a short colored tag on the left (`core`, `scripts`, `migrate`, `write`, `build`) and ends in `✔` with its duration (`[120ms]`) or, on failure, its spinner clears with no text. The migration is one line (`migrate  24 changes · 8 renamed · 12 removed · 2 added · 2 updated`) with the changes dimmed below; the files set aside are one line (`6 files set aside in .agent-factory/previous/`) with the list dimmed below; the detected values of `init` are one line (`detect  pnpm · GitHub · main`), followed by the prompts of the basics. The warning marker `▲` appears only for a real problem, with its fix. A closing box lists the files written, the total time and the next step (after `init`, `Next: open Claude and run /setup`; after `update`, `Next: open Claude and run /setup, then commit harness/, .agent-factory/ and the generated files`, or `Next: decide the <n> changes marked «to decide» in harness/project.yaml, run /setup, then commit` when the migration printed `— to decide` lines). The banner is the first thing the process that starts prints, before it resolves the tag, and it shows the working directory and the version only when a tag or `--from` is given (otherwise the version is not shown, since it is unknown before the tag lookup); the process relaunched through `npx` for another tag prints no banner and keeps the terminal.

Plain mode applies when standard output is not a TTY, or when `CI` or `NO_COLOR` is set. It prints exactly the lines described above (`agent-factory update -> …`, `harness/project.yaml: <change>`, `<path> -> .agent-factory/previous/<path>`, the cleanup lines of `init` (`package.json: rewrote harness:build`, `deleted <path>`, `… — to decide: …`), `agent-factory build -> …`, `harness:check ok -> …`, `harness:check notice -> …`, `agent-factory init -> open Claude and run /setup`, `agent-factory update -> open Claude and run /setup`), with no banner, spinner, summary or prompt.

Errors print once, as `agent-factory: <message>` on stderr with exit code `1`, with no stack trace, in both modes. In an interactive terminal the first line carries a red `✖` and the fix is dimmed on the next line.

## Exit codes

| Code | When |
|---|---|
| `0` | The command succeeded |
| `1` | Any failure: unknown or missing command (the message repeats the usage line), invalid binding, build error, or a failed check. The error is printed to stderr as `agent-factory: <message>` |

`node .agent-factory/bin/check.mjs` exits `1` on a failed check; `node .agent-factory/bin/build.mjs` exits non-zero on an uncaught build error.
