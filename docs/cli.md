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

## `init`

Installs the core into a project.

1. Runs `update`.
2. When `harness/project.yaml` does not exist, or exists and fails validation: for an invalid binding, prints the validation error (every problem, one per line). In an interactive terminal it first completes that binding from its answers: it asks only the questions whose keys the binding lacks (with the binding's values as initial values, and a custom tracker of the binding offered as a choice), writes those answers and the detected values the binding lacks, and keeps the binding when it then validates, setting nothing aside; with no TTY no answers are applied over an existing binding. A binding still invalid moves untouched with `harness/` to `.agent-factory/previous/harness/`, replacing an older copy, printing `harness -> .agent-factory/previous/harness`. Then copies `CLAUDE.md`, `AGENTS.md`, `apps/*/AGENTS.md`, `.claude/` and `.codex/` to `.agent-factory/previous/`, printing `<path> -> .agent-factory/previous/<path>` for each, and writes the neutral template (`templates/project/harness`: `project.yaml` with one root environment `app` of path `./`, and `instructions.md`) into `harness/`, then adds the default keys (`reports`) to its `project.yaml`. Then it detects what it can from the project root (package manager, forge and base branch, formatter and lint, migrations) and writes the detected values over the template; an undetected value keeps the template value. It detects no environments or test runner: a fresh template has one root environment, and environment discovery is the job of `/setup`. Environments already in a binding are never touched. In an interactive terminal it shows the detected values and asks the basics, each with a default: product name and description, report language (`en`, `English`), tracker (`none`, which is the file tracker on `tasks/<ID>.md` and has no default of its own, `linear`, `github` or `jira`, writing the five operations; a preset asks its team and issue prefix, `none` only the prefix, initially `TASK-`), and the base branch (only when unresolved or with several candidates). The answers are written to `harness/project.yaml` and the result is validated before `build`. Without a TTY, or with `CI` or `NO_COLOR` set, it asks nothing and writes the detected values with the template defaults.
3. Always: moves each project skill in `.agents/skills/` and each project hook in `harness/hooks/` whose name a core skill or hook already owns to `.agent-factory/previous/<same path>` (the same collision check `build` runs) and prints `<path> -> .agent-factory/previous/<path>`; a moved hook is also removed from the `hooks` declarations of `harness/project.yaml` (printing `harness/project.yaml: removed hook <name>`); other project skills and hooks stay.
4. Runs `build`.
5. Only when it wrote the template: prints `agent-factory init -> open Claude and run /setup`.

In a project whose binding is valid, `init` is the core replacement of `update` plus `build`, asks nothing and leaves `harness/` untouched. A binding that is valid in shape but lacks a key a core token reads is kept: the build fails naming the key.

## `update`

Replaces the installed core:

- `.agent-factory/core/`: `roles/`, `providers/`, `hooks/`, `skills/`, `scripts/`, `templates/`, `roles.yaml`, `defaults.yaml` and `README.md` of the source, without test files (`*.test.mjs`);
- `.agent-factory/bin/`: the bundled entry points `build.mjs`, `check.mjs`, `ctx.mjs`, `run-metrics.mjs`, `watch-run.mjs`, `review-consolidate.mjs`, `otel-receiver.mjs`, `diff-size.mjs` (`yaml` included), copied from the prebuilt `dist/` of the release (esbuild bundles them from a `--from` source checkout);
- `.agent-factory/core.sha256`: the manifest `check` verifies the core against;
- `.agent-factory/version`: the installed tag, or `local` with `--from`.

It prints `agent-factory update -> .agent-factory/core at <version>`, then, when `harness/project.yaml` exists, migrates it with the source `defaults.yaml` (adds the missing default keys, removes or renames the keys of `RETIRED_KEYS`, never deletes an unknown key; see [configuration](configuration.md)) and prints `harness/project.yaml: <change>` per change, then sets aside the project skills and hooks named like a core one, as `init` does (step 3), then runs `build` and `check`. It touches no other file of `.agents/skills/` or `harness/`.

## `build`

Regenerates every output from `.agent-factory/core/`, `harness/` and `.agents/skills/` (see [Concepts › Generated outputs](concepts.md#generated-outputs)), overwriting the generated files and deleting generated files that no longer have a source. It prints `agent-factory build -> <n> files written` (`harness:build -> …` from `node .agent-factory/bin/build.mjs`).

It fails, naming the file and the key or token, on an invalid binding, an unknown `{{project:…}}` key, an unknown project block or slot, any `{{…}}` left after rendering, an unknown skill, a batch skill outside its role's skills, or a skill or hook name that exists in both the core and the project.

## `check`

Verifies, in order, and stops at the first group that fails:

1. the installed core matches `.agent-factory/core.sha256`;
2. a fresh build in memory matches every committed generated file byte for byte (drift);
3. no skill description is truncated by YAML (a plain scalar containing ` #`);
4. no generic text (core roles, process skills, providers) names a project term of the binding (product, tracker, issue prefix, an environment or docs path; paths that are core folders or files, such as `bin/`, `docs/`, `roles/`, `skills/`, `hooks/`, `scripts/`, `providers/`, `templates/`, `roles.yaml`, `README.md` and `package.json`, are not terms), and no core role names a toolchain term (package manager, unit test runner).

On success it prints three `harness:check ok -> …` lines.

## Terminal output

In an interactive terminal, `init` and `update` print step by step: a badge `agent-factory` with the version (only when a tag or `--from` is given) and the working directory, and one spinner per phase (download the core, prepare the scripts, write the manifest and version, migrate the configuration, and for `init` set aside the previous files, write the template and set aside the files named like the core, then generate; `update` also generates and checks). Each phase has a short colored tag on the left (`core`, `scripts`, `migrate`, `write`, `build`) and ends in `✔` with its duration (`[120ms]`) or, on failure, its spinner clears with no text. The migration is one line (`migrate  22 changes · 8 renamed · 12 removed · 2 added`) with the changes dimmed below; the files set aside are one line (`6 files set aside in .agent-factory/previous/`) with the list dimmed below; the detected values of an `init` that writes the template are one line (`detect  pnpm · GitHub · main`), followed by the prompts of the basics (only in this mode). The warning marker `▲` appears only for a real problem, such as a binding that fails validation, with its fix. A closing box lists the files written, the total time and the next step (`Next: open Claude and run /setup`, shown after an `init` that wrote the template and after `update`). The banner is the first thing the process that starts prints, before it resolves the tag, and it shows the working directory and the version only when a tag or `--from` is given (otherwise the version is not shown, since it is unknown before the tag lookup); the process relaunched through `npx` for another tag prints no banner and keeps the terminal.

Plain mode applies when standard output is not a TTY, or when `CI` or `NO_COLOR` is set. It prints exactly the lines described above (`agent-factory update -> …`, `harness/project.yaml: <change>`, `<path> -> .agent-factory/previous/<path>`, `agent-factory build -> …`, `harness:check ok -> …`, `agent-factory init -> open Claude and run /setup`), with no banner, spinner, summary or prompt.

Errors print once, as `agent-factory: <message>` on stderr with exit code `1`, with no stack trace, in both modes. In an interactive terminal the first line carries a red `✖` and the fix is dimmed on the next line.

## Exit codes

| Code | When |
|---|---|
| `0` | The command succeeded |
| `1` | Any failure: unknown or missing command (the message repeats the usage line), invalid binding, build error, or a failed check. The error is printed to stderr as `agent-factory: <message>` |

`node .agent-factory/bin/check.mjs` exits `1` on a failed check; `node .agent-factory/bin/build.mjs` exits non-zero on an uncaught build error.
