## Context

The harness is built only inside `fluxput-app`: `harness/` (roles, modes, roles registry, instructions, providers, hooks, term list, skill eval cases), `scripts/harness/` (build, check and the runtime scripts), the process skills under `.agents/skills/` and `docs/harness/README.md`. The inventory of the index exploration (`openspec/explorations/harness-agent-factory-extraction.md` › Affected Surfaces) classifies its 266 sources as about 100 CORE, 40 MIXED and 110 PROJECT. The MIXED files carry Fluxput specifics in core logic: `scripts/harness/build.mjs` (`EXTERNAL_SKILLS`, the Spanish "Rol obligatorio" appendix of `renderClaudeInstructionsAppendix`, the `apps/<app>/AGENTS.md` layout), `scripts/harness/project-binding.mjs` (`VERIFICATION_SCHEMA` keys `backend_unit`, `web_e2e`, `burn_in_backend`…), `scripts/harness/burn-in.mjs` (`ENVIRONMENTS = ['backend','web','mobile']`), the hooks `block-source-writes`, `block-leader-writes`, `block-unscoped-test-runs`, `lib/verification-patterns.sh`, `lib/write-allowlist.sh` and `lib/danger-guard.mjs` (code roots, `test:backend:integration:debug`, the graphify version, Prisma rules), `harness/providers/claude.yaml` (descriptions naming Linear and `FLUX-`), `harness/roles.yaml` (project `skills:` lists), `harness/instructions.md` (project rules next to pipeline sections) and the process skills `create-branch`, `create-pr`, `create-issue`, `enrich-issue`, `test-impact`. About 50 prompt call sites run `node scripts/harness/<x>.mjs`, scripts resolve the repository root as `scripts/harness/../..`, fence hooks compute it as `hooks/../..`, and two files import across trees (`scripts/harness/run-metrics*.mjs` → `../../harness/hooks/lib`, `harness/hooks/lib/receiver-health.mjs` → `../../../scripts/harness`).

Constraints that shape the design: cloud sessions start with no `node_modules` and hooks fire before any install (`.claude/environments/fluxput-complete.sh:52`); the `review-seal` CI job runs the checker from a base-branch sparse checkout with no install (`.github/workflows/tests.yml:323-345`); generated outputs are committed, never generated on install (prior art `2026-09-09-provider-agnostic-harness`); Codex trusts hooks by hash.

This change is slice 1 of 4 (index Decision 14). Fluxput keeps building from its in-repo copy until slice 2 (`fluxput-consumes-agent-factory`) installs the package; slice 3 (`harness-specs-to-agent-factory`) moves the harness specs, this change's `harness-distribution` included, and the active harness changes; slice 4 (`harness-routines-and-learnings-routing`) handles routines and learnings.

## Goals / Non-Goals

**Goals:**
- A private repository `fluxput/agent-factory` with Fluxput's history of the moved paths, the package `@fluxput/agent-factory` and the CLI `agent-factory build | check | test`.
- A core with no project specific, proven on two synthetic fixture projects and by the term check with the stack terms of those fixtures; the package holds no reference to a specific consuming project.
- Two source roots, an override model, a vendored dependency-free runtime, explicit project-root resolution, a versioned binding schema, `harnessVersion` from the package version, git-tag releases and the MIT notice.

**Non-Goals:**
- Fluxput installing or consuming the package, its binding migration, its `.agent-factory/` and CI rewiring (slice 2).
- Moving specs and active changes to the new repository (slice 3); routines and learnings routing (slice 4); onboarding Apogeo.
- Publishing to a package registry.
- Changing any pipeline behaviour: wording changes only remove specifics (D6).
- Comparing a consuming project's outputs in the package: the maintainers know what a change of the package does to a consumer, and a consumer pins a release in `.agent-factory/version` and upgrades when it chooses (D11).

## Decisions

### D1. Repository bootstrap from history
The repository starts from a fresh clone of `fluxput-app` at the commit this change starts from, filtered with `git filter-repo` to the moved paths and renamed to the package layout in the same pass, so blame and history survive (exploration Decision 2). Path map:

| Fluxput path | Package path |
|---|---|
| `harness/roles/*.md` | `roles/*.md` |
| `harness/roles/modes/**` | `modes/**` |
| `harness/roles.yaml`, `harness/instructions.md`, `harness/term-check.yaml` | `roles.yaml`, `instructions.md`, `term-check.yaml` |
| `harness/providers/**` | `providers/**` |
| `harness/hooks/**` (with `lib/LICENSE.rsc-harness`) | `hooks/**` |
| `harness/skill-evals/**` (process-skill cases only) | `skill-evals/**` |
| `scripts/harness/**` | `scripts/**` |
| `.agents/skills/<process skill>/**` (the 11 of `PROCESS_SKILLS` and `create-branch`, `create-pr`, `create-issue`, `enrich-issue`, `test-impact`) | `skills/<name>/**` |
| `docs/harness/README.md` | `docs/README.md` |

Project-only files (`harness/project.yaml`, `harness/rules/*`, domain and third-party skills and their eval cases, routines) are not kept. The empty private repository is created by an organisation admin (the user); the bootstrap (D13) pushes the filtered history to it and records the commit of `fluxput-app` it started from as the start of the Fluxput harness freeze (Risks). Alternative rejected: a fresh import (loses history).

### D2. Package and CLI
`package.json` declares `@fluxput/agent-factory`, `private: true`, `bin: { "agent-factory": "bin/agent-factory.mjs" }`, the pinned Node engine Fluxput uses, and a `files` list holding only what a consumer needs (`bin/`, `roles/`, `modes/`, `providers/`, `hooks/`, `scripts/`, `runtime/`, `skills/`, `skill-evals/`, `roles.yaml`, `instructions.md`, `term-check.yaml`, `docs/`, `LICENSE.rsc-harness`). `bin/agent-factory.mjs` dispatches `build`, `check` and `test` to `scripts/build.mjs`, `scripts/check.mjs` and `scripts/skill-evals.mjs`, with `--project <dir>` (default: the resolved project root, D7) and, for `build`, `--out <dir>`. `check` regenerates into a temporary directory and compares it byte for byte with the project's committed outputs and `.agent-factory/`, then runs the term check over the core with the project's terms. `test` runs the routing evals over the merged skill set (edge case: a routing column mixes process and project skills). The package's own tests run with `pnpm test` (`node --test scripts/*.test.mjs`) in the package repository, never through `agent-factory test`.

A consumer never declares the package in its root manifest (index Decision 15): `build` writes the release tag it runs from (`v` plus the manifest version) into `<project>/.agent-factory/version`, which `check` compares like every other runtime file, and a consumer runs the CLI with `pnpm dlx github:fluxput/agent-factory#<tag> build|check|test` only where it regenerates or checks its harness. Which places those are, and the non-blocking pre-commit (index Decision 19), are slice 2's; this change only writes the version file and documents the call in `README.md`. Alternative rejected: a root dev dependency (every `pnpm install`, Docker build and workflow would fetch a private repository).

### D3. Two source roots and collisions
`scripts/source-roots.mjs` resolves the package root (the directory holding the package's `package.json`, found from `import.meta.url`, which is valid inside the package) and the project root (D7), and lists core and project skills, hooks and eval cases. The project root contributes `harness/project.yaml`, `harness/overrides/**`, `harness/rules/*`, the project skills under the skill root (default `.agents/skills/`), the project eval cases (`harness/skill-evals/**`) and the project term list (`harness/term-check.yaml`). A project skill or hook whose name equals a core one fails the build before any write, naming both paths (exploration edge case). Alternative rejected: one merged tree where the project shadows the core (silent divergence).

### D4. Override model
`harness/overrides/` in the project holds:
- `roles.yaml`: an overlay per core role, limited to `skills`, `model_tier`, `effort_tier` and `hooks` (the project's extra hooks for that role, each naming a file under `hooks/`); an unknown role, any other field or a `hooks` entry with no file fails the build, naming the file and the key.
- `providers/<provider>.yaml`: role descriptions that replace the core description for that provider (Fluxput's descriptions naming its tracker live here).
- `slots/<slot>.md`: the text of a named extension slot. A core source declares a slot with a line holding only `{{slot:<name>}}`; the build replaces it with the slot file's text, or removes the line when the project gives none; a slot file with no declaring source fails the build. The core instructions declare a slot for the project's rules (Fluxput's "Reglas inquebrantables"); `create-branch`, `create-pr`, `create-issue`, `enrich-issue` and `test-impact` declare slots for their project parts (D6).
- `hooks/<name>.sh`: the extra hook files the overlay's `hooks` entries name, vendored next to the core hooks (D8) and registered for their roles on every provider.
- `layer.yaml`: the project skill root.

Alternative rejected: letting a project patch core files (breaks every upgrade).

### D5. Generic binding schema, version 1
`scripts/project-binding.mjs` validates `schema_version: "1.0"` first: a missing key or another major version fails before any other check, with a message naming the binding's version, the supported major and the migration (exploration Decision 4). Key changes from today's schema:

| Today | Schema 1.0 |
|---|---|
| `tests.verification.backend_unit`, `backend_integration`, `web_typecheck_lint`, `web_unit`, `web_e2e`, `web_e2e_full_suite_minutes`, `mobile`, `shared` | `environments[].verification.{unit, integration, typecheck_lint, e2e, e2e_full_suite_minutes}` |
| `tests.verification.burn_in_backend`, `burn_in_web`, `burn_in_mobile` | `environments[].verification.burn_in` |
| Spanish appendix hard-coded in `renderClaudeInstructionsAppendix` | `instructions.main_thread_appendix` |
| `EXTERNAL_SKILLS` in `build.mjs` | `skills.external` |
| `apps/<app>/AGENTS.md` in `build.mjs` | `environments[].agents_file` |
| code roots, graphify pin, integration test command, Prisma rules in hooks | `code.roots`, `graph.install`, `environments[].verification.integration`, `guard.rules` (stack-specific destructive-command patterns with their reason) |
| report language and texts in roles | `reports.language` and `reports.texts` next to today's section names |

The other keys keep their names. The two fixture projects (D11) use 1.0.

### D6. Core text generalization
Roles and modes address environments only through the binding's list and its generated blocks (no `backend`, `web`, `mobile` by name); tracker names become `{{project:tracker.*}}` tokens; the process skill `openspec-to-linear` keeps its name (index Decision 18): a skill name cannot be a token, so the core allowlist of `term-check.yaml` holds `openspec-to-linear` and the term check does not report it for a project whose terms hold the tracker name, while its body uses the tracker tokens like every other process skill. Keeping the name avoids MODIFIED deltas on `change-flow` and `proposal-review`, which name the skill, and any reference change in Fluxput. Alternative rejected: renaming it `openspec-to-tracker`. `roles.yaml` keeps the core roles, tiers and hooks and drops the project `skills:` lists (D4 overlay). `instructions.md` keeps the pipeline sections and declares the project-rules slot. `providers/claude.yaml` keeps generic descriptions. `term-check.yaml` keeps only the core allowlist; the curated terms move to the project. The five generic skills keep their process and declare slots for tracker field values, branch and title conventions and the code-to-test-area mapping. Process-skill eval cases replace literal `FLUX-…` prompts with tokens rendered from the fixture binding. Wording is changed only where a specific is removed.

### D7. Explicit project root
`scripts/project-root.mjs` (for scripts) and `hooks/lib/project-root.sh` (for shell hooks) resolve the root as `git rev-parse --show-toplevel` from the current directory, then `CLAUDE_PROJECT_DIR`, and fail naming both when neither gives one (index Decision 5). Every `scripts/harness/../..` and `hooks/../..` computation is replaced. The two cross-tree imports become imports inside the bundle (D8). Alternative rejected: keeping the depth by layout (the vendored depth differs from the package depth).

### D8. Vendored runtime
The runtime scripts — those roles, skills, hooks and CI call: `review-seal`, `openspec-check`, `run-metrics` (with its modules), `review-consolidate`, `burn-in`, `watch-run`, `red-evidence`, `diff-size`, `otel-receiver` — are bundled in the package repository by `scripts/bundle-runtime.mjs` (esbuild, a dev dependency) into single files under `runtime/scripts/`, with `yaml` and `binding-text-reader` inlined, and `runtime/` is committed; CI fails when a fresh bundle differs. `agent-factory build` copies `runtime/scripts/*.mjs`, `scripts/model-prices.json`, `hooks/**` (core and project extra hooks) and the MIT notice into `<project>/.agent-factory/`, and writes `.agent-factory/version` (D2). Building, checking and evals stay in the package and run from the CLI fetched with `pnpm dlx`, since only a harness edit needs them. `{{runtime-dir}}` resolves to `.agent-factory` in every role, mode and process skill, replacing every `node scripts/harness/<x>.mjs` call site; provider hook commands become `$CLAUDE_PROJECT_DIR/.agent-factory/hooks/<hook>.sh` (and the Codex dispatch equivalent). `run-metrics-block.mjs` records `harnessVersion` as `<package version>+<commit>`, where the commit is the last one touching the project's harness layer (index Decision 8). Alternatives rejected: running from `node_modules` (no install in cloud sessions and the seal job); bundling in the consumer at build time (needs the bundler installed there).

### D9. MIT notice
`hooks/lib/LICENSE.rsc-harness` moves with history and is also placed at the package root as `LICENSE.rsc-harness`; the build writes it to `.agent-factory/hooks/lib/` and `.agent-factory/scripts/`, next to the ported guard and consolidation code (index Decision 9).

### D10. Releases and CI
`.releaserc.json` runs semantic-release on the default branch with the commit analyzer, release notes, `@semantic-release/npm` with `npmPublish: false` (to set the manifest version), `@semantic-release/git` (commits `package.json`) and `@semantic-release/github` (tag `vX.Y.Z` and release notes); no registry (exploration Decision 5). `.github/workflows/ci.yml` runs on pull requests: frozen install, `pnpm test`, the runtime bundle drift check, the term check over the core with the stack terms of the two synthetic fixtures (D11 (b)), both fixture builds compared with their expected outputs, and `agent-factory check` over the package's own harness (D13). CI needs no token for another repository. `.github/workflows/release.yml` runs semantic-release on pushes to the default branch. The Codex re-trust note reaches the `v1.0.0` release notes through the commit that changes the hook commands to `.agent-factory/hooks/`: its body carries a `BREAKING CHANGE:` footer stating that Codex re-trusts the hooks once per developer when a project switches, which the release-notes generator copies into the notes; the release runbook in `docs/README.md` says to check the published `v1.0.0` notes and edit them on GitHub if the footer is missing. A consumer's pre-commit is not part of the package's CI and never blocks (index Decision 19); `agent-factory check` in the consumer's CI is the blocking gate (slice 2).

### D11. Acceptance
(a) `fixtures/sample-project/` is derived from the synthetic binding of today's `project-binding.test.mjs` (`CHANGED_PRODUCT`); `fixtures/second-project/` has environments `api` and `site`, English reports and GitHub Issues as tracker; each holds its expected outputs under `expected/`. (b) The term check runs over all core text with a stack-terms list built from the two synthetic fixtures (the terms derived from their bindings: code roots, packages, commands, tracker, issue prefix and tools). `fixtures/` is outside the package `files`, and it and the test files `scripts/*.test.mjs` are outside the core the term check reads. The package holds no reference to a specific consuming project: no comparison with a consumer's outputs, no golden diff, no token for a consumer's repository and no consumer's term list. The maintainers know what a change of the package does to a consuming project; a consumer pins a release in `.agent-factory/version` and upgrades when it chooses, and its own `agent-factory check` (slice 2) shows the difference at that point.

2026-11-16: the owner removed the Fluxput acceptance (golden diff, compare script, token) and the Fluxput stack-terms list; agent-factory holds no project-specific reference.

### D12. Two task sections, and why the scope does not shrink
`tasks.md` has two sections. Section 1, `Harness: bootstrap`, is the precondition of everything else and is not run by `/task` (D13): it creates the repository, the minimal CLI and the package's own harness, so that `/task` exists in `agent-factory` at all. Section 2, `Harness: generic agent-factory package`, is the rest, run with `/task` in `agent-factory`. Section 2 consumes section 1's repository and CLI, which the group rule forbids between `/task` sections; it is accepted here because section 1 cannot run through the pipeline it creates, and it is done and pushed before any issue of section 2 starts. Inside section 2, the CLI, the two roots, the overrides, the schema, the generalization and the runtime all change `scripts/build.mjs`, `scripts/project-binding.mjs` or the core sources the term check reads, so split sections would depend on each other.

Section 2 is large (size L), and no part can leave it without breaking slice 2 or the self-hosted pipeline:
- the generalization, the two roots, the overrides and schema 1.0 are what slice 2 consumes; a core that still names a project specific fails the fixture and term-check proofs, which are the only evidence the core is generic;
- the vendored runtime and the explicit root are what makes a consumer work with no install, and slice 2 switches Fluxput to exactly that runtime;
- releases cannot move out: slice 2 pins a `v1.0.0` tag in `.agent-factory/version`, and a hand-cut tag would leave the manifest version, the tag and the notes (with the Codex re-trust note) unsynchronized, the drift `semantic-release` exists to remove;
- CI cannot move out: once the package hosts itself, CI is the blocking gate of every `/task` pull request in `agent-factory` (bundle drift, fixtures, term check, `agent-factory check`); without it a section-2 merge could break the fixtures or the term check unnoticed.
What does stay out is everything Fluxput-side (slice 2), the specs and active changes (slice 3) and routines (slice 4).

### D13. Where the work runs: the package hosts itself
Index Decision 17. The work runs in two modes.

**Bootstrap (section 1), outside `/task`.** The user creates the empty private repository `fluxput/agent-factory`. A Claude session linked to both repositories, `fluxput-app` and `agent-factory`, through this change's Linear issue, does section 1: the history move of D1, a minimal CLI, the package's own binding and harness, the copy of this change's artifacts, and the push. The session runs with both checkouts as working directories, so Fluxput's write fence (`harness/hooks/lib/write-allowlist.sh`) does not apply to it as a pipeline role. The minimal CLI is the moved build adapted to the package layout of D1: `bin/agent-factory.mjs` dispatches `build`, `check` and `test` with `--project` and `--out`, and `build` generates the package's own `.claude/`, `.codex/`, `CLAUDE.md`, `AGENTS.md`, `openspec/config.yaml` and `.agent-factory/` from its own binding `harness/project.yaml`. That binding declares one environment, the harness itself, whose paths are the package's sources, whose verification command (the leader's gate) is `pnpm test`, whose red test glob is `scripts/*.test.mjs` and whose close globs name no file today, so the leader classifies every `(test-writer)` task of section 2. The session copies this change's folder into `agent-factory/openspec/changes/agent-factory-core-package/` so that `/task` in `agent-factory` resolves it with the Linear issue `openspec-to-linear` created for section 2. The bootstrap is accepted when `/task` can start in a fresh `agent-factory` checkout: the leader agent is generated, every hook command resolves to an existing file under `.agent-factory/hooks/`, and the gate `pnpm test` runs and passes. Moved tests that read a Fluxput-only file are pointed at the package's own binding or the synthetic binding they already build, never deleted or skipped.

**Section 2, with `/task` inside `agent-factory`.** Its tasks run with `/task` on `agent-factory`'s own Linear issues, with the panel, the seal and the pull requests there; the gate is the package binding's `pnpm test` and the CI of D10. Paths in `tasks.md` are relative to the `agent-factory` root, except paths starting with `fluxput-app/`. No task names a Fluxput `pnpm harness:*` command. Task checkboxes are ticked in the `agent-factory` copy; when section 2 is done, the Fluxput copy is synced from it and this change archives in Fluxput first (archive order of index Decision 16).

Alternative rejected: implementing section 2 in manual sessions outside `/task` (no panel, no seal, no evidence trail).

## Risks / Trade-offs

- [A harness commit lands in Fluxput after the bootstrap and before slice 2] → Harness sources in Fluxput are frozen from the bootstrap commit (recorded by task 1.1) until slice 2 merges; any unavoidable fix is cherry-picked into `agent-factory` in the same week and listed in the bootstrap record of `README.md` (task 1.1). The active harness changes FLUX-2731, FLUX-2738 and FLUX-2739 wait: `openspec-to-linear` sets their issues `blockedBy` this change's issues, and they run with `/task` in `agent-factory` once slice 3 moves their artifacts.
- [Overlapping MODIFIED blocks] → `openspec/changes/fluxput-consumes-agent-factory/specs/harness-project-binding/spec.md` and `openspec/changes/fluxput-consumes-agent-factory/specs/provider-agnostic-harness/spec.md` modify "Project binding is the single source of project specifics" and "Provider outputs are generated and committed" on top of this change's version, keeping its paragraphs and scenarios verbatim (archive order stated in `openspec/changes/fluxput-consumes-agent-factory/design.md:14`); `openspec/changes/harness-lean-leader-context/specs/provider-agnostic-harness/spec.md` modifies "Hook parity across providers" with a deliverer bullet, compatible with this change's vendored-location paragraph. This change archives first; each later change rebases its full requirement block on the archived text before it archives.
- [Specs leave Fluxput after this change adds them] → `openspec/changes/harness-specs-to-agent-factory/` (slice 3) removes `harness-project-binding`, `provider-agnostic-harness` and this change's `harness-distribution` from Fluxput and re-syncs its deltas on the archived text before it archives (its design D5). Archive order (index Decision 16): this change, `fluxput-consumes-agent-factory`, `harness-routines-and-learnings-routing`, then `harness-specs-to-agent-factory`, because OpenSpec cannot apply slice 4's deltas to a capability slice 3 already removed.
- [Fluxput's pipeline hooks know only Fluxput's paths] → Only the bootstrap spans both repositories, and it runs outside `/task` (D13); section 2 runs with `/task` in `agent-factory` under the package's own harness, gate `pnpm test` and CI, never Fluxput's `harness:*` commands.
- [The package becomes a dependency of a consumer] → Nothing in this change adds it to a root manifest; the tag lives in `.agent-factory/version` and the CLI runs through `pnpm dlx` (D2, index Decision 15).
- [A core edit changes a consumer's outputs unnoticed by the package] → Accepted (D11 (b)): the package compares no consumer's outputs; wording changes stay limited to removing specifics (D6), and a consumer sees the difference when it upgrades its pinned release and runs `agent-factory check`.
- [The committed runtime bundle drifts from its sources] → CI rebuilds the bundle and fails on any difference (D8).
- [Codex re-trusts hooks once per developer after the path change] → Stated in the `v1.0.0` release notes through the `BREAKING CHANGE:` footer of the hook-path commit, checked after the release (D10); it happens in slice 2, when Fluxput switches.

## Migration Plan

Nothing is deployed and nothing consumes the package in this change. Steps: the user creates the empty private repository; the linked bootstrap session does section 1 and pushes, and the Fluxput harness freeze starts at its recorded commit; section 2 lands through `/task` pull requests in `agent-factory`; the release workflow publishes `v1.0.0`; the Fluxput copy of this change is synced from the `agent-factory` copy and archived first. Rollback: delete the tag and the release; Fluxput is untouched.

## Amendment

2026-11-16, decided by the change owner on pull request fluxput/agent-factory#7.

- **Before:** the generic core was proven three ways: the two synthetic fixtures, the term check with `fixtures/stack-terms/fluxput.yaml`, and a reviewed golden diff of Fluxput's outputs that `acceptance/fluxput/compare.mjs` re-checked on every pull request, reading `fluxput/fluxput-app` with a read-only token.
- **Why it fails:** agent-factory is a project-agnostic factory, and the golden diff, the compare script, the token and the Fluxput term list are references to one consuming project inside it (former D10 CI list, D11 (b) and (c), tasks 2.7, 2.8, 2.9 and 2.10).
- **After:** the proof is the two synthetic fixtures and the term check with the stack terms derived from them (D11). The package holds no project-specific reference; a consumer pins a release in `.agent-factory/version` and upgrades when it chooses. Task 2.8 is removed; tasks 2.7, 2.9 and 2.10 drop their Fluxput parts.

## Open Questions

None: the index Decisions 1–19 and this change's exploration settle every choice.
