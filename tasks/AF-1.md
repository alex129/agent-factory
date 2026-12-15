---
id: AF-1
state: In Review
labels: [core, Improvement]
---

# init and update install the given release tag, or the latest one

## What

`npx github:alex129/agent-factory init [<tag>]` and `update [<tag>]` install exactly the release tag given, or the latest release when no tag is given, and `update` ends by running `build` and `check`.

## Why

Today the tag is typed twice (`npx --yes github:alex129/agent-factory#<tag> update <tag>`): the first picks the code, the second is written to `.agent-factory/version` (`bin/agent-factory.mjs` > `update`: `version ?? packageVersion()`). `build` and `check` are then run by hand. The docs pin a fixed version and go stale with every release.

## Done when

- Without `--from`, `init` and `update` resolve the tag (given, or the latest `vX.Y.Z` release) and install exactly that tag; `.agent-factory/version` holds the tag.
- The `update` command ends by running `build` and `check`.
- Without read access, the no-tag form fails with `agent-factory: cannot read release tags from <url>` and exit code 1, without prompting for credentials.
- README, `docs/cli.md` and `docs/getting-started.md` show no fixed version.
- The package tests and `node bin/agent-factory.mjs check` pass.

## Agent notes

Environment: core · Size: S · Exploration: fluxput-app `.agent-runs/explorations/agent-factory-self-update.md` (plan review APPROVED).

### Design

| # | Decision | Rationale | Alternatives rejected |
| -- | -- | -- | -- |
| 1 | Not product (the core) | — | — |
| 2 | Without `--from`, `init` and `update` resolve the tag (given, or the latest) and relaunch with `npx --yes <repository.url>#<tag> <command> <tag>` and the variable `AGENT_FACTORY_TAG=<tag>`; the process whose `AGENT_FACTORY_TAG` equals the tag runs locally. With `--from`, unchanged | Run without a tag, npx executes `main`, which can carry unreleased `docs:`/`chore:`/`ci:` commits: relaunching always installs exactly the tag. The variable stops the loop | Comparing the package.json version with the tag (would install `main` labelled as the latest release); a hidden argument |
| 3 | Latest release = first `refs/tags/vX.Y.Z` line (no suffix) of `git ls-remote --tags --refs --sort=-v:refname <url> 'v*'`, run with `GIT_TERMINAL_PROMPT=0` in its environment; `<url>` = `repository.url` of package.json without the `git+` prefix | Standard tool: git sorts by version (proven: `v10.0.0, v2.1.0-beta.1, v2.0.10, v2.0.9, v2.0.0, v1.9.0` locally; `v2.0.1, v2.0.0, v1.0.0` on this repo, git 2.43). `GIT_TERMINAL_PROMPT=0` makes it fail instead of prompting | `semver` package; GitHub API (private repo, token) |
| 4 | The `update` CLI command runs `build()` and `check()` after `update()`; the exported `update()` function is unchanged | It is what the docs always tell to do next; `init` already builds and does not change; `update()` is used by the tests and by `init` (which writes the template after it) | Changing `update()` |
| 5 | Clear error when `ls-remote` fails or finds no tag: `agent-factory: cannot read release tags from <url>`, exit code 1 | No access to the private repo is the typical case | — |
| 6 | On Windows, `spawnSync` with `shell: true` (npx is `npx.cmd`) | The package is meant to be published | POSIX only |
| 7 | Docs show the no-tag form, with the optional tag explained | The version stops going stale | — |
| 8 | `feat:` commit → semantic-release publishes v2.1.0 | Compatible new feature | — |

Facts: `repository` is `{"type":"git","url":"git+https://github.com/alex129/agent-factory.git"}`; `npx --yes "git+https://github.com/alex129/agent-factory.git#v2.0.1" nonexistent` prints the CLI's «unknown command nonexistent» (npx resolves that form with a tag); `bin/agent-factory.mjs` is unchanged since v2.0.0.

#### Edge cases

| Case | Resolution |
| -- | -- |
| No access to the private repo | `ls-remote` fails → «cannot read release tags from <url>», exit 1, nothing touched |
| SSH-only user (npm falls back to ssh for GitHub; `ls-remote` over https does not) | The no-tag form fails with that error; passing the tag (`update <tag>`) needs no `ls-remote`. `docs/cli.md` says so |
| Callers of `update --from` that now also build and check: `evals/run.mjs:487-488`, `scripts/hooks.test.mjs:178-183`, `evals/build-fixture.sh:8-10` | Their own later build becomes redundant and stays; Verify checks `scripts/hooks.test.mjs` and the evals tests stay green (the sandbox binding must pass `check`) |
| Tag that does not exist | `npx` fails to resolve it; the parent returns its exit code |
| The relaunched child relaunches again | No: `AGENT_FACTORY_TAG` equals the tag → runs locally |
| Old form `npx …#vX update vX` | Still works: relaunches once with the same tag (npx has it cached) |
| The new version breaks the project's binding | `check` fails at the end of `update`; the user fixes `harness/project.yaml` |
| `--from` (development and self-consumption) | No relaunch, as today; `update --from .` also builds and checks |

#### Out of scope

- Installing agent-factory as a devDependency (breaks consumer CI while the repo is private).
- Consumer-side scripts (e.g. a `harness:update` script in a project).
- Notifying about new versions.

### Tasks

1. `bin/agent-factory.mjs`: `main(argv, cwd, { env = process.env, run = spawnSync } = {})`. Exported `repositoryUrl()` (`repository.url` of the package's package.json) and `latestTag(url, run)` (Decision 3; on failure or no tag, throws `cannot read release tags from <url>`). In `init`/`update` without `--from`: `tag = <given tag> ?? latestTag(...)`; if `env.AGENT_FACTORY_TAG !== tag`, `run('npx', ['--yes', `${repositoryUrl()}#${tag}`, command, tag], { cwd, stdio: 'inherit', env: { ...env, AGENT_FACTORY_TAG: tag }, shell: process.platform === 'win32' })` and `process.exitCode` = its status (a `null` status or a `result.error` sets `process.exitCode = 1`); otherwise run locally with `version = tag`. The `update` command calls `update()`, `build()` and `check()`.
2. (test-writer) `bin/agent-factory.test.mjs`: (a) `latestTag` on a local git repo with tags `v1.9.0`, `v2.0.9`, `v2.0.10`, `v2.1.0-beta.1`, `other` (`file://` URL) returns `v2.0.10`; (b) on a repo with no `v*` tag and on a non-existent `file://` URL it throws «cannot read release tags from»; (c) `main(['update', 'v9.9.9'], root, { env: {}, run })` with a fake `run` calls `npx` with `['--yes', 'git+https://github.com/alex129/agent-factory.git#v9.9.9', 'update', 'v9.9.9']` and `AGENT_FACTORY_TAG=v9.9.9`, without touching the project; (d) on a fixture project with a binding (`scripts/fixture-project.mjs`), `main(['update', 'v9.9.9'], root, { env: { AGENT_FACTORY_TAG: 'v9.9.9' } })` does not relaunch and writes `.agent-factory/version` = `v9.9.9`; (e) `main(['init', 'v9.9.9'], …)` relaunches like (c) with `init`; (f) the CLI `update --from <package>` in a project with a binding exits 0 and leaves the `build` outputs (build and check ran); (g) with a fake `run` returning `{ status: null, error: new Error('spawn npx ENOENT') }`, `main(['update', 'v9.9.9'], root, { env: {}, run })` leaves `process.exitCode = 1`.
3. Docs: every install/update command with a fixed version (`README.md`, `docs/cli.md`, `docs/getting-started.md`) takes the no-tag form (`npx github:alex129/agent-factory init` / `update`; build through `node .agent-factory/bin/build.mjs`), with «add `<tag>` to pin a version; without it the latest release is installed». `docs/cli.md` documents the relaunch, `AGENT_FACTORY_TAG`, the no-access error, that the no-tag form needs https read access with the tag form as the fallback (e.g. SSH-only), and that `update` runs build and check. The README command table (today `init [--from <dir>]`, and `update` described as only rewriting the core) documents `init [--from <dir>] [<tag>]`, `update [--from <dir>] [<tag>]` and that `update` also builds and checks. The `scripts/check.mjs` hint («Run `node .agent-factory/bin/agent-factory.mjs update` to restore the core», a file that is not installed) becomes «Run `npx github:alex129/agent-factory update <the tag in .agent-factory/version>` to restore the core» (the installed tag, so it restores instead of upgrading). Grep `#v`, `update` and the command table and update every match, or record why it stays.
4. `node bin/agent-factory.mjs update --from .` (self-consumption; now also builds and checks) and commit the outputs.

### Verify

- `node --test bin/agent-factory.test.mjs`; the package suite through the `core` environment's commands; `node bin/agent-factory.mjs check`; `scripts/hooks.test.mjs` and the evals tests green.
- After the v2.1.0 release (outside the pipeline): `npx github:alex129/agent-factory update` in a project leaves `.agent-factory/version` = `v2.1.0`.
