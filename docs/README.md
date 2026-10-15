# Agent Harness

Maintenance reference for the AI agent configuration: what to edit, what never to touch, and how to change any given piece of it. For first-time setup, see [Development → Agent harness](../onboarding/DEVELOPMENT.md#agent-harness) instead; this page assumes that setup is done and covers ongoing maintenance.

## Mental model

The harness is provider-agnostic. There is a single neutral source — `harness/` (instructions, role bodies, role/provider config, path-scoped rules, hook scripts) plus `.agents/skills/` (skills, the neutral unit shared across providers) — that the generator `scripts/harness/build.mjs` compiles into committed, per-provider outputs (`CLAUDE.md`, `AGENTS.md`, `.claude/*`, `.codex/*`, `apps/{web,mobile,backend}/AGENTS.md`). You always edit the source and regenerate; you never hand-edit a generated file, because the next regeneration silently overwrites it.

## Source vs generated

| Edit here (source) | Never hand-edit (generated) |
|---|---|
| `harness/instructions.md` | `CLAUDE.md` |
| `harness/roles/{leader,implementer,test-writer,reviewer,explore,curator}.md` | `AGENTS.md` |
| `harness/roles.yaml` | `.codex/config.toml`, `.codex/agents/*.toml`, `.codex/agents/leader.md` |
| `harness/providers/{claude,codex}.yaml` | `.claude/agents/*.md`, `.claude/settings.json`, `.claude/skills/*` |
| `harness/rules/*.md` | `.claude/rules/*`, `apps/web/AGENTS.md`, `apps/mobile/AGENTS.md`, `apps/backend/AGENTS.md` |
| `harness/hooks/*.sh` (incl. `codex-dispatch.sh`, `block-verification.sh`, `block-unscoped-verification.sh`, `block-non-docs-writes.sh`) | `.codex/hooks.json`, `.codex/hooks/dispatch.sh`, `.codex/skills/*` |
| `harness/hooks/lib/*.sh` (shared matching logic sourced by the verification hooks, e.g. `verification-patterns.sh`) | |
| `.agents/skills/*` | |
| `scripts/harness/hooks.test.mjs` (hook tests) | |

Hand-maintained, not generated: `.claude/routines/*.md` (e.g. `epic-task-implementer.md`) and `openspec/config.yaml`. They mirror the leader protocol by hand, so a change to the leader's flow must be copied into them in the same PR. Also hand-maintained: `.claude/environments/*.sh`, the cloud environment setup scripts, each pasted verbatim into the claude.ai environment of the same name (there is no API sync); routines point at them with `environment:` / `setup_script_file:`.

Hook roles: `block-verification.sh` blocks every verification command for reviewer, explore and curator; `block-unscoped-verification.sh` is the implementer's hook and allows only `pnpm --filter <pkg> exec vitest run [--project=<unit*>] <path>…` (explicit path; the selector is `--project=<name>` or `--project <name>` with a `unit*` name — web `unit`, backend `unit-fast`/`unit-isolated` — never `storybook`) and `pnpm --filter <pkg> ts-check`; `block-unscoped-test-runs.sh` is the test-writer's (the role that writes every test — unit, integration, e2e — after the implementer) and adds scoped runs of explicit `*.integration.test.ts` files (`playwright test [--retries=0] e2e/…`, `vitest run --config vitest.config.integration.mts [--retry=0] tests/integration/…`), never a suite, directory or shard; `block-non-docs-writes.sh` confines the curator's shell writes to `apps/*/docs/`, `packages/*/docs/`, `.agents/skills/<name>/`, `openspec/progress/` and the single file `harness/roles.yaml`.

**Where learnings go.** The curator routes each learning by kind (`harness/roles/curator.md`, "Where a learning goes"). An invariant of an environment — true of every file of that kind, in no particular situation — goes to that environment's `conventions.md`, which has a 250-line budget: an edit folds or moves a rule out rather than growing past it, and a file already over it never grows. A situational procedure ("when you do X, do Y", a testing recipe, a framework pitfall) goes to the project skill that owns the topic under `.agents/skills/`, which loads only when its trigger matches; a new topic becomes a new skill only with two independent evidences. `patterns.md` is an index of pointers to the skills and `packages/shared/docs/domain-models.md` a pointer: neither is edited nor cited. A new skill must be registered or it never loads: the curator adds it to the `skills:` list of the roles that need it in `harness/roles.yaml`, and requests the leader's Environment Config Skills entry in its report; the leader routes that edit of `harness/roles/leader.md` to one implementer batch, runs `pnpm harness:build`, and commits the sources with their regenerated `.claude/skills/` and `.codex/skills/` copies in the curation `docs(<scope>)` commit.

**Skills registry and on-demand loading.** The `skills:` list of each role in `harness/roles.yaml` is the registry of the project skills that role may load (implementer: the production-code skills plus `openspec-apply-change`; test-writer: the testing skills plus `web-forms` and `shared-domain-model` as context; reviewer and curator: every project skill). The build never emits `skills:` into an agent's frontmatter — a frontmatter `skills:` entry preloads the whole skill at launch, so listing the registry there would load more than the old docs did. Instead it renders each role's list into a `## Project skills (load on demand)` section at the end of the generated agent body, one line per skill with its full `description` (whitespace collapsed to a single line) and its generated `SKILL.md` path, and fails when a registered skill has no `.agents/skills/<name>/SKILL.md`. What a sub-agent actually reads is chosen per batch by the leader: the context digest's required `## Skills` section names the skills the agent needs (from the Skills column of the leader's Environment Config table) — 2–5 for an implementer or test-writer batch (the skills of its own files), the uncapped union over the block's batches in that environment for the reviewer and the curator, and every skill whose topic the diff touches in the PR-review digest built by `code-review-fluxput` — and the sub-agent reads exactly those. Never add a frontmatter preload.

## How to change X

**A role's model or effort** — edit the role's `tier` and `effort` in `harness/roles.yaml`, then check that tier and effort are mapped for every provider in `harness/providers/<provider>.yaml` (tier → concrete model, effort → concrete value). Roles sharing a tier move together — changing a tier's mapping affects every role on that tier. A brand-new tier must be mapped in *every* provider yaml or that provider has no model for it. Don't hardcode concrete model slugs anywhere else; for the real Codex slugs, read `harness/providers/codex.yaml` directly — they change independently of this doc.

**A role's prompt or behaviour** — edit the neutral body in `harness/roles/<role>.md`. If the change is provider-specific (a note that only applies to Claude or only to Codex), add it to that role's appendix in `harness/providers/<provider>.yaml` instead of forking the neutral body.

**The project instructions (CLAUDE.md / AGENTS.md)** — edit `harness/instructions.md`. Both generated files come from this one source plus a per-provider appendix, so a change here shows up in both after rebuilding.

**A path-scoped rule** — edit or add a file under `harness/rules/`. A new rule file `harness/rules/<app>.md` must also have its app added to `RULE_APPS` in `scripts/harness/build.mjs`; that constant drives `.claude/rules/<app>.md`, `apps/<app>/AGENTS.md` and its `.gitattributes` entry.

**A skill** — edit the source under `.agents/skills/<name>/`. It is regenerated into `.claude/skills/` and `.codex/skills/`. A new project skill also goes into the `skills:` lists of `harness/roles.yaml` and the Skills column of the leader's Environment Config table (see "Skills registry and on-demand loading").

**A hook** — edit the script under `harness/hooks/`. Codex hook wiring (`hooks.json`) is a fixed template that does not vary with roles.

After any of the above:

```bash
pnpm harness:build
```

## Build, check & drift

- `pnpm harness:build` regenerates every per-provider output from the neutral source and overwrites the generated files in place.
- `pnpm harness:check` regenerates into a scratch tree and byte-diffs it against the committed outputs. CI runs this as the `harness-check` job and fails on any drift.
- `pnpm harness:test` (`node --test scripts/harness/hooks.test.mjs`) spawns every hook with table-driven payloads and asserts its allow/deny decision. Run it after any edit under `harness/hooks/`; CI runs it in the `harness-check` job.
- `.husky/pre-commit` runs `harness:build` and stages the regenerated paths automatically — it never blocks a commit, it just keeps generated output in sync.
- A hand-edit to any generated file is invisible until someone regenerates, at which point it is silently overwritten. If you need a change to persist, it belongs in the source.

## Gotchas

- **Fresh checkout**: run `pnpm install` before the first `pnpm harness:build` — the generator depends on the `yaml` package, and `harness:build` fails with a missing-module error without it.
- **Restart after switching context**: after checking out a branch that adds/removes the harness, or after any change to hooks/config, restart the Claude Code session (hooks are snapshotted at session start) and restart the Codex desktop app (it loads project config only at startup). Skipping this shows up as non-blocking `PreToolUse ... No such file or directory` hook errors in Claude, or stale behaviour in Codex. This applies after merging `harness-agent-autonomy-and-learning` too (new hooks and the `curator` role); Codex re-trust is not needed for it because `.codex/hooks.json` did not change.
- **`pr-review` runs from `origin/main`**: a reviewer contract change (e.g. the `Repro test` cell or the removals audit) applies to PR reviews only once it is merged to main.
- **Codex model slugs live only in `harness/providers/codex.yaml`** — there is no bare `gpt-5.6`; always use the concrete slug from that file.
- **Codex trusts hooks by hash** — if `.codex/hooks.json` ever changes (a legitimate regeneration or otherwise), re-trust it in the Codex desktop app or hooks silently stop firing.

## Why it is built this way

The full rationale (provider-agnostic design, the two-axis tier/effort model, drift enforcement, Codex hook-trust and startup-config constraints) is written up in the archived design doc: `openspec/changes/archive/2026-09-09-provider-agnostic-harness/design.md` (decisions D1–D16). D16 (Claude implementer at `effort: low`, Codex implementer `medium`) is superseded by `openspec/changes/harness-agent-autonomy-and-learning/design.md` Decision 3: the implementer now uses effort `balanced` (Claude `medium`, Codex `high`); `rigorous` maps to `high` on both. Tiers: `prime`/`orchestrator`/`builder` run the Opus-class model, `support` (curator) the Sonnet-class one — the curator writes docs from reports it is handed and does not need the top tier. That change also adds the scoped implementer checks, the autonomous review loop and the `curator` role. This page is the steady-state "how to change it" reference; that doc is the "why".
