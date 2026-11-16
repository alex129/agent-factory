# Fluxput acceptance comparison

The third proof that the package core is generic (design D11 (c) of the OpenSpec change `agent-factory-core-package`): building Fluxput's project layer with this package reproduces Fluxput's committed outputs except for the reviewed difference in `golden.diff`.

## What is recorded

| Item | Value |
|---|---|
| Fluxput repository | `fluxput/fluxput-app` |
| Fluxput commit | `3d8a666906069275a3017be6da82f60ea03aa116` (2026-11-15), the bootstrap commit that starts the Fluxput harness freeze |
| Package commit | built from the working tree of FLUX-2742 on top of `81c74986c1b33dd5d23d8f25f66af96876648ef0` |
| Harness fixes cherry-picked from Fluxput during the freeze | None known at 3d8a666 (freeze start) |

- `project-layer/` holds the drafted project layer at its project-relative paths: the binding `harness/project.yaml` migrated to schema 1.0 with Fluxput's values at that commit, `harness/overrides/` (role skill lists, provider descriptions, slots), `harness/rules/backend.md` and `harness/rules/web.md` (their `{{project:…}}` references moved to the schema 1.0 keys) and `harness/term-check.yaml` (Fluxput's curated terms).
- `project-layer/removed-paths.txt` lists the paths of the Fluxput checkout the layer removes: Fluxput's copies of the process skills under `.agents/skills/` and their eval cases under `harness/skill-evals/`, which are core skills and core eval cases now (a project skill or eval case named like a core one fails the build). It is not copied into the checkout.
- `golden.diff` is a git unified diff, paths relative to the project root: `a/` the outputs committed at the Fluxput commit, `b/` the outputs the package builds.

## What is compared

Every output the build writes and every committed file under the build's managed directories (`.claude/agents`, `.claude/agent-modes`, `.claude/skills`, `.claude/rules`, `.codex/agents`, `.codex/agent-modes`, `.codex/hooks`, `.codex/skills`), in path order, except the runtime folder `.agent-factory/`. That folder is the package's vendored runtime (bundled scripts, core hooks, the MIT notice and the `version` file holding the release tag); Fluxput commits none at the recorded commit, so every one of its files would be a whole-file addition of package code, and its `version` file changes with every release. `compare.mjs` prints how many runtime files it leaves out on every run. The outputs hold no date and no package commit.

The comparison matches hunks by output path and hunk body (the `@@` line numbers are not part of the match), counting repeats, in both directions: a hunk of the build the golden diff does not hold fails as an unreviewed difference, and a golden hunk the build no longer produces fails as stale. Each failure names the output file and prints the hunk.

## Commands

Compare (CI runs this on every pull request; a fine-grained read-only token limited to `fluxput/fluxput-app` in `FLUXPUT_APP_READ_TOKEN`):

```
FLUXPUT_APP_READ_TOKEN=<token> node acceptance/fluxput/compare.mjs
```

It fetches the recorded commit (shallow) into a temporary directory, removes the paths of `project-layer/removed-paths.txt`, lays `project-layer/` over it, builds with the package into another temporary directory (the same build as `agent-factory build --out <tmp>`), diffs the outputs against the committed ones and compares that diff with `golden.diff`. It exits zero when they match.

- `--repository <url>` fetches from another clone of `fluxput-app` that holds the recorded commit (a local path works), instead of GitHub.
- `--checkout <dir>` compares a project directory as it is, with its layer already in place: no fetch, no removal, no layer.
- `--golden <file>` compares with another golden diff.
- `--record` writes the diff to the golden file instead of comparing. Re-record after a core change that changes Fluxput's outputs, then have the new diff reviewed before merging.

The run that recorded this golden diff:

```
node acceptance/fluxput/compare.mjs --repository /workspace/fluxput-app --record
node acceptance/fluxput/compare.mjs --repository /workspace/fluxput-app
```

## Claim under review

The golden diff holds only:

- moved runtime paths: `harness/hooks/` → `.agent-factory/hooks/`, `scripts/harness/` → `.agent-factory/scripts/` (with `scripts/harness/context/ctx.mjs` → `.agent-factory/scripts/ctx.mjs`), `harness/roles.yaml` → `harness/overrides/roles.yaml`, the harness test files `scripts/harness/*.test.mjs` → `scripts/*.test.mjs`, and the managed blocks of `.gitignore` and `.gitattributes`, whose legacy marker `managed by scripts/harness/build.mjs` the build recognises and replaces with the block marked `managed by agent-factory build` (plus the `.agent-factory/**` entry);
- generalized wording: the core text in English where Fluxput's was in Spanish (the instructions and `create-branch`), environment-specific prose replaced by the blocks rendered from the binding (the leader's verification table, the create-issue scope labels, the create-pr scope table), and Fluxput specifics that the project layer now supplies at another place of the same output (the test-impact pitfalls).

The user reviews the diff against this claim before the first release. One kind of hunk is flagged for that review as a possible core defect rather than a move or a generalization: the English translation of Spanish core text. Also generalized since the first recording: the consumer `harness` row (project-layer paths, docs folder `harness/`, and the gate that runs the pinned CLI from `.agent-factory/version`), the scoped checks named through the binding instead of `pnpm --filter … vitest|ts-check`, the role skills registered in `harness/overrides/roles.yaml`, and the run-metrics labels, which Fluxput's binding now carries under `reports.texts.metrics`.
