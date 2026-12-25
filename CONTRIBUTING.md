# Contributing

Thanks for helping improve Agent Factory. This guide covers the local setup, the tests, the commit conventions and how releases work.

## Local setup

Requirements: Node `>=22.18` (it runs the TypeScript sources directly; the package's `engines` stays `>=22`, because projects run only bundles), pnpm (the version pinned in `package.json` › `packageManager`, for instance through Corepack), git and bash.

```bash
git clone https://github.com/alex129/agent-factory.git
cd agent-factory
pnpm install --frozen-lockfile
```

## Repository layout

| Path | Holds |
|---|---|
| `roles/`, `roles/modes/` | The core roles and their modes |
| `providers/` | Tier, effort, tool and hook mappings for Claude Code and Codex |
| `hooks/` | The core hooks and their libraries |
| `skills/` | The process skills |
| `scripts/` | Build, check, metrics, review consolidation, context command and their tests |
| `templates/` | The convention templates `/setup` offers; `templates/security-review`, the skill skeleton `/setup` fills on question 8; and `templates/project/harness`, the neutral binding `init` writes (never offered by `/setup`) |
| `bin/` | The `agent-factory` CLI |
| `evals/` | The reference project, the cases and the eval runner |
| `docs/` | The user guides, and `reference.md`, the technical reference installed in every project |
| `harness/` | This repository's own binding: the package consumes itself |
| `.agent-factory/`, `.claude/`, `.codex/`, `CLAUDE.md`, `AGENTS.md` | Generated from the two rows above; never edit them by hand |

## Making a change

1. Branch from `main`.
2. Change the sources. The core stays generic: no project name, tracker, path or toolchain command in `roles/`, the process skills or `providers/`; a project fact is a `{{project:<key>}}` token (`check` enforces it).
3. Refresh the self-consumed copy and the generated outputs, and commit them with the change:

   ```bash
   node bin/agent-factory.ts update --from .
   node .agent-factory/bin/build.mjs
   node .agent-factory/bin/check.mjs
   ```

   `pnpm test` fails when this step is skipped.

4. Run the tests:

   ```bash
   pnpm test             # package tests (node:test), including the template rule samples
   pnpm fixture:build    # builds and checks the evals fixture against the core
   ```

5. For a change to the flow itself (roles, modes, process skills), consider running the [evals](docs/evals.md) against the previous commit as a baseline. They run real agent sessions and cost tokens, so CI does not run them.
6. Open a pull request against `main`. CI (`.github/workflows/tests.yml`) runs the harness check, the package tests and the fixture build.

A new binding key that has a default goes in `defaults.yaml` (not in the template binding), so `update` adds it to the projects that lack it. A key a release stops using goes in `RETIRED_KEYS` in `scripts/project-binding/retired-keys.ts` (`{ key, hint }` to remove it, `{ key, renamedTo }` to rename it), so `update` removes or renames it and the validator hints at it. A change that renames or removes a binding key, or changes a `defaults.yaml` value, adds its `RETIRED_KEYS` or `RETIRED_DEFAULTS` entry, or `evals/upgrade.test.mjs` fails. A new key with no default is a project fact: it goes in the template binding and the change is breaking. A key that becomes required needs a `defaults.yaml` value or a `RETIRED_KEYS` rename, so `update` migrates it (`init` always sets an existing harness aside and writes the template), and it is enforced for the first release and the 10 latest by the `update` cases of `evals/upgrade.test.mjs`. The tracker never has a default: `none` is the file tracker on `tasks/<ID>.md`.

`docs/reference.md` is copied into every project as `.agent-factory/core/README.md`, and core text cites some of its sections by title (`README.md` › Source vs generated, Design sources, What a project provides, Project binding). Keep those titles when you edit it, and search for `README` in `roles/`, `skills/`, `scripts/` and `hooks/` before renaming any section.

## Code structure

- One module per responsibility.
- Keep the logic that decides separate from the code that reads or writes files, runs git or starts processes.
- A name says what a function returns or does.
- Split a function or file that hits a size or complexity rule; never suppress the rule. No source folder has suppressions, and `scripts/no-suppressions.test.mjs` fails on a suppression in `bin/`, `evals/`, `hooks/` or `scripts/`.
- The sources of the CLI, the evals runner, the hooks (`hooks/`), the run engine (`orchestrate`, `run-state`, `review-consolidate`, `watch-run`), the binding, build, check, context and metrics scripts, the token receiver (`otel-receiver`), `diff-size` and the bundling scripts are TypeScript (`.ts`); tests stay `*.test.mjs` and import them with the `.ts` extension.
- The launcher, `bin/launcher.mjs` (the package `bin`), is the one plain JavaScript file of the CLI, because Node strips no types under `node_modules`.
- Node runs the sources by stripping their types, so use no TypeScript-only syntax that needs a transform (`enum`, `namespace`, parameter properties); `erasableSyntaxOnly` in `tsconfig.json` rejects it. `any` and `@ts-ignore` are errors.
- Only an entry file runs code on import, behind `import.meta.url === pathToFileURL(process.argv[1]).href` (the CLI resolves the symlink of `process.argv[1]` first, and the hooks and `scripts/context/ctx.ts` use `isEntry` of `hooks/lib/hook-entry.ts`, which does the same), and no module imports an entry file: every module inlined in a bundle shares its `import.meta.url`.
- A module of `bin/` that derives a path from `import.meta.url` stays directly in `bin/`, one level below the package root like the bundle `dist/agent-factory.mjs`.

`pnpm test` starts with `biome ci .`, which enforces the size and complexity rules set in `biome.json`, then type-checks with `tsc -p .`, then runs the tests.

## Commit messages

Commits follow [Conventional Commits](https://www.conventionalcommits.org): `<type>(<optional scope>): <summary>`, for example `fix(hooks): allow biome format in write mode`. The type decides the release:

| Commit | Release |
|---|---|
| `fix: …` | patch |
| `feat: …` | minor |
| `feat!: …`, `fix!: …` or a `BREAKING CHANGE:` footer | major |
| `docs:`, `test:`, `chore:`, `refactor:`, `ci:` … | none |

A change is breaking when existing projects must change their binding, their layout or how they call the CLI after updating.

## How releases work

Every push to `main` runs `.github/workflows/release.yml`, which runs [semantic-release](https://semantic-release.gitbook.io) with `GITHUB_TOKEN` only (no other secret). It reads the commits since the last tag, and when one of them triggers a release it:

1. computes the next version and tags `v<version>`;
2. writes the version to `package.json`, packs the built package with `npm pack` into `dist/` and pushes `chore(release): <version> [skip ci]`, a commit that holds only `package.json`;
3. publishes a GitHub release with the generated notes and the asset `agent-factory.tgz`, and comments on the released issues and pull requests.

`dist/` is not in git: the workflow builds it (`pnpm build:scripts`) before the release, and the launcher of the package downloads the asset of its own version. Nothing is published to npm (`npmPublish: false`, `"private": true`). Projects install the latest tag, or the one they pin, with `npx github:alex129/agent-factory update [<tag>]`.

When the asset upload fails, the tag is pushed and the release is left as a draft, or not created. Fix it by hand:

```bash
git checkout v<version>
pnpm install --frozen-lockfile
pnpm build:scripts
npm pack
mv agent-factory-<version>.tgz agent-factory.tgz
gh release upload v<version> agent-factory.tgz
gh release edit v<version> --draft=false
```

When the tag has no release, replace the upload with `gh release create v<version> agent-factory.tgz --verify-tag --generate-notes`. The last command publishes a draft release.

Merge pull requests with a merge commit, or keep the conventional title (and any `BREAKING CHANGE` footer) in the squash message, so the release sees the right commit type.

## Code of conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md). By participating you agree to uphold it.
