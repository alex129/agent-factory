# Agent Harness

Maintenance reference for the AI agent configuration: what to edit, what never to touch, and how to change any given piece of it. For first-time setup, see [Development → Agent harness](../onboarding/DEVELOPMENT.md#agent-harness) instead; this page assumes that setup is done and covers ongoing maintenance.

## Mental model

The harness is provider-agnostic. There is a single neutral source — `harness/` (instructions, role bodies, role/provider config, path-scoped rules, hook scripts) plus `.agents/skills/` (skills, the neutral unit shared across providers) — that the generator `scripts/harness/build.mjs` compiles into committed, per-provider outputs (`CLAUDE.md`, `AGENTS.md`, `.claude/*`, `.codex/*`, `apps/{web,mobile,backend}/AGENTS.md`). You always edit the source and regenerate; you never hand-edit a generated file, because the next regeneration silently overwrites it.

## Source vs generated

| Edit here (source) | Never hand-edit (generated) |
|---|---|
| `harness/instructions.md` | `CLAUDE.md` |
| `harness/roles/{leader,implementer,reviewer,explore}.md` | `AGENTS.md` |
| `harness/roles.yaml` | `.codex/config.toml`, `.codex/agents/*.toml`, `.codex/agents/leader.md` |
| `harness/providers/{claude,codex}.yaml` | `.claude/agents/*.md`, `.claude/settings.json`, `.claude/skills/*` |
| `harness/rules/*.md` | `.claude/rules/*`, `apps/web/AGENTS.md`, `apps/mobile/AGENTS.md`, `apps/backend/AGENTS.md` |
| `harness/hooks/*.sh` (incl. `codex-dispatch.sh`) | `.codex/hooks.json`, `.codex/hooks/dispatch.sh`, `.codex/skills/*` |
| `.agents/skills/*` | |

## How to change X

**A role's model or effort** — edit the role's `tier` and `effort` in `harness/roles.yaml`, then check that tier and effort are mapped for every provider in `harness/providers/<provider>.yaml` (tier → concrete model, effort → concrete value). Roles sharing a tier move together — changing a tier's mapping affects every role on that tier. A brand-new tier must be mapped in *every* provider yaml or that provider has no model for it. Don't hardcode concrete model slugs anywhere else; for the real Codex slugs, read `harness/providers/codex.yaml` directly — they change independently of this doc.

**A role's prompt or behaviour** — edit the neutral body in `harness/roles/<role>.md`. If the change is provider-specific (a note that only applies to Claude or only to Codex), add it to that role's appendix in `harness/providers/<provider>.yaml` instead of forking the neutral body.

**The project instructions (CLAUDE.md / AGENTS.md)** — edit `harness/instructions.md`. Both generated files come from this one source plus a per-provider appendix, so a change here shows up in both after rebuilding.

**A path-scoped rule** — edit or add a file under `harness/rules/`. A new rule file `harness/rules/<app>.md` must also have its app added to `RULE_APPS` in `scripts/harness/build.mjs`; that constant drives `.claude/rules/<app>.md`, `apps/<app>/AGENTS.md` and its `.gitattributes` entry.

**A skill** — edit the source under `.agents/skills/<name>/`. It is regenerated into `.claude/skills/` and `.codex/skills/`.

**A hook** — edit the script under `harness/hooks/`. Codex hook wiring (`hooks.json`) is a fixed template that does not vary with roles.

After any of the above:

```bash
pnpm harness:build
```

## Build, check & drift

- `pnpm harness:build` regenerates every per-provider output from the neutral source and overwrites the generated files in place.
- `pnpm harness:check` regenerates into a scratch tree and byte-diffs it against the committed outputs. CI runs this as the `harness-check` job and fails on any drift.
- `.husky/pre-commit` runs `harness:build` and stages the regenerated paths automatically — it never blocks a commit, it just keeps generated output in sync.
- A hand-edit to any generated file is invisible until someone regenerates, at which point it is silently overwritten. If you need a change to persist, it belongs in the source.

## Gotchas

- **Fresh checkout**: run `pnpm install` before the first `pnpm harness:build` — the generator depends on the `yaml` package, and `harness:build` fails with a missing-module error without it.
- **Restart after switching context**: after checking out a branch that adds/removes the harness, or after any change to hooks/config, restart the Claude Code session (hooks are snapshotted at session start) and restart the Codex desktop app (it loads project config only at startup). Skipping this shows up as non-blocking `PreToolUse ... No such file or directory` hook errors in Claude, or stale behaviour in Codex.
- **Codex model slugs live only in `harness/providers/codex.yaml`** — there is no bare `gpt-5.6`; always use the concrete slug from that file.
- **Codex trusts hooks by hash** — if `.codex/hooks.json` ever changes (a legitimate regeneration or otherwise), re-trust it in the Codex desktop app or hooks silently stop firing.

## Why it is built this way

The full rationale (provider-agnostic design, the two-axis tier/effort model, drift enforcement, Codex hook-trust and startup-config constraints) is written up in the archived design doc: `openspec/changes/archive/2026-09-09-provider-agnostic-harness/design.md` (decisions D1–D16). This page is the steady-state "how to change it" reference; that doc is the "why".
