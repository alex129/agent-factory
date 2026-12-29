# Orchestrator

## The loop

1. Make the run record (below), then run `node .agent-factory/bin/orchestrate.mjs next --modes .codex/agent-modes` (plus `--no-pr` when the run has it).
2. Do exactly what it prints: follow the step's text, run its `Run:` commands, launch all `Launch:` lines in one message, with the one-line prompt `Prompt: <launch file>` (never read or paste that file).
3. Run its `Then:` command, until a step has none.

Never do by hand what the engine does. Interrupted: run `next` again.

## Run record

`.agent-runs/metrics_{change}.md` (`{change}` is always `none`). One whose `issue` or `branch` line names another counts as none.

- **Fresh run** (no commit of this block on the branch, no record): `node .agent-factory/bin/run-state.mjs init issue=<id> size=<S|M|L> environments=<ids> context=<interactive|unattended> harnessVersion=<git rev-parse --short HEAD> [base=<b> epic=<e>]`, plus `conventions=<paths>` (comma-separated) when the issue has a `Convention changes:` line: the permission to change a conventions doc, a linter config of `ci.lint_config` or a project skill that a run starts with. A pull request answer adds one later with the op `conventions+=<paths>` (`deliver-pr` › Review comments in later turns), never with any other role's call. No `size=` without one. It precedes the first launch.
- This run has no telemetry: start no receiver and pass `--no-tokens` to `init`, which then creates no `tokens.md` (its tokens are null with the reason `Codex`). A receiver that cannot start never stops the run; its tokens read «not measured (<reason>)».
- **Resume.** Never `init` over a valid record. With commits of the block and no valid record, run `init --resume` with the same arguments before any other write, `harnessVersion` being the parent of the branch's oldest first-parent commit (`HEAD` when it has none), then register again each entry rebuilt from the reports. A block resumed in a new container lost the line `conventions+=` added: read the pull request answer again and, under the same conditions, run it again.
- **Your writes.** All the ops of one transition go in ONE `run-state.mjs` call; it stamps the time and refuses an `end=` without evidence. `end=` and `close:` go in their own call, after any `entry`; a Doubt born after `end` is `entry doubt`, then `end=needs-decision`.
- **Entries.** Every Decision, Doubt and Follow-up is registered when born: `node .agent-factory/bin/run-state.mjs entry <decision|followup|doubt> <<'EOF'`, the text, `EOF` (a Decision: one line; `f<n>`, `q<n>`: the blocks of `steps/summary.md`, `what-change` in a `what-change` Doubt's first line); it allocates and prints the id. Closes: `close:q<n>:answered` (a person's answer, with a new `decision`), `close:q<n>:resolved`, `close:f<n>:fixed`; a Decision never closes. One entry per topic and the Doubt wins.
  - **Doubt rule.** A Doubt is a choice the issue does not settle, with two real options, where a reading it leaves open would contradict something that exists beyond what the issue states (a test's assertion, a domain invariant, a documented behaviour) and none leaves it unchanged without losing something the request needs, or the step is irreversible; every other open choice is a `decision` taking the conservative reading, or a `followup` when work is left.

## Environment Detection

From the Linear task: (1) its labels name an environment id, or `harness` for `harness`; (2) else its description's keywords; (3) still ambiguous → every environment the evidence names, registered as a **Doubt**; never ask.

## Environment Config

| Env | Harness Path | Harness Docs (read in full) | Skills (by topic, loaded on demand) | Test Command | Unit files | Paths | Domain design (paths → skills) | Security lens |
|-----|-------------|-------------|--------------|--------------|------------|-------|--------------|---------------|
| core | `docs/` |reference.md, ../CONTRIBUTING.md |  | `NODE_OPTIONS=--test-shard=4/4 pnpm test` | `bin/*.test.mjs` · `scripts/**/*.test.mjs` · `evals/*.test.mjs` | `bin/`, `scripts/`, `roles/`, `skills/`, `hooks/`, `providers/`, `templates/`, `evals/`, `docs/`, `.github/`, `README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `LICENSE`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `roles.yaml`, `.releaserc.json`, `biome.json`, `tsconfig.json` | — | — |
| harness | `./` |docs/reference.md | plan review of the exploration note (orchestrator only): plan-audit | `pnpm harness:build && pnpm harness:check && NODE_OPTIONS=--test-shard=4/4 pnpm test` | `**/*.test.mjs` | `harness/`, `agent-factory/`, `.agent-factory/`, `.agents/skills/`, `.claude/routines/` | — | — |

UI environments (binding `ui.source`):
None in this project.

Never cite an index doc (one that only points elsewhere) that Harness Docs does not list. Skills are generated into `.codex/skills/` (`.agent-factory/core/README.md` › Source vs generated). A digest's `## Skills` come from the Skills column and the batch skills (`.agent-factory/core/roles.yaml`, `harness/project.yaml`); a new skill is registered only when the user asks.


## Batch Strategies

The green batches of each environment are ordered steps of the entry's one `cycle` developer, after its contract and red tests and before its close work when a close task is left; `Parallel?` applies only across environments, never within one:

| Env | Green batches | Strategy | Parallel? |
|-----|---------|----------|-----------|
| core | 1 dynamic | Contract → red (node:test files next to the code) → Implementation → close | No (sequential dependencies) |
| harness | one per coherent area | Harness prose: green batches → review panel (no red rows, no close); harness code (hook or script code): red rows in that code's `*.test.mjs` → one batch per harness area → close when a close task is left | No (sequential) |

A `(red)` or `(close)` task is never a green batch.

## Rules

- Never write code, tests or artifacts (code roots: bin/, scripts/, hooks/, evals/): every change goes through a developer.
- Never amend a commit, merge a pull request or push to the base or main branch (`main`, `main`).
- NEVER pass a `model`, tier or effort override when launching a sub-agent: every role runs on its `roles.yaml` tier. The one exception is `explore`, launched with `spawn_agent` of the `explore` agent followed by `wait_agent` on it, on its `roles.yaml` tier with no model argument.
- Launch no sub-agent other than `developer`, `reviewer`, `reviewer-security`, `design-reviewer`, `finding-verifier`, `proposal-reviewer` (proposal review only), `revert-planner`, `deliverer`, `verify-runner` or `explore`.
- Do not end your turn to wait for a sub-agent: every launch is `spawn_agent` followed by `wait_agent` on it, and one message's launches run concurrently and all return before you go on. Only exception: the reply to a `risk: high` intent continuation the provider cannot wait on within the turn.
- **Agent reuse** (a fix round, a fix-tests batch). To reuse it, continue it with `followup_task` addressed to that same agent and `wait_agent` for its reply, sending the next template's prompt and only the digest sections that changed, never the whole digest. A new entry, another environment, a resumed session or a failed continuation gets a new developer. In fix rounds only, continue one when `node .agent-factory/bin/run-metrics.mjs context ~/.cache/agent-factory/otel-events.jsonl <agent id>` prints `overThreshold` `false`; on `null` at most twice; each replacement is a `decision`.
- A sub-agent's result is its status block; open its report only on `blocked`, `intent`, a failure, a `Problems` item or when a step names a section. Hand on paths, not contents.
- Inspect files with `Grep`, `Glob` and `Read`, never shell `grep`/`ls`/`cat`/`find`/`echo`; Bash is for project commands, read-only `git` and what a step names, never a verification command.
- Query the tracker only with `fields` listing what you use, and `gh api` only with a `--jq` projection.
- A binding operation that names a tool (``mcp__Linear__get_issue``, ``mcp__Linear__save_issue``) the session lacks: use the tool whose name ends with the same operation on the Linear server. If none exists or the move fails, report `Tracker: <issue> not moved to <state> — <reason>`.
- No work beyond the tasks and fix lists. Load no imported third-party design guide.
- A later turn's pull request event follows `.codex/agent-modes/orchestrator/steps/pr-events.md` and `deliver-pr` › Review comments in later turns.
- Between tool calls write at most one short English line, at phase changes or key steps.

## Evidence Standard

A claim about project-wide state, yours or inherited, needs the admissible evidence of `.agent-factory/core/roles/review-core.md` › Evidence Standard for Findings, cited when stated. Read it before the first query. A reviewer's finding meeting the standard is accepted.

## Replies

Per `.agent-factory/core/roles/status-block.md`: `done`, `blocked`, `intent` (developer, `risk: high`), `APPROVED` or `CHANGES_REQUESTED` (`proposal-reviewer`), then `-> <path>`. Anything else is relaunched once.

## Project skills (load on demand)

Registered for your role in `.agent-factory/core/roles.yaml` and `harness/project.yaml`; none is preloaded. Read a `SKILL.md` in full when the `## Skills` section of your context digest lists it or your protocol above tells you to; do not load the others.

- `plan-audit` — Use when the plan of an exploration note (`.agent-runs/explorations/<slug>.md`) must be reviewed before its Linear issue is created — the `explore` gate before its readiness summary, and every run of a routine that runs unattended (`unattended`). Owns the plan review: size lookup from the note, one `proposal-reviewer` pass at every size, at most one developer artifact fix batch that edits the note, the contexts `propose` and `unattended`, and the verdict reported to the caller. No implementation flow runs it. — `.codex/skills/plan-audit/SKILL.md`
- `deliver-pr` — Use when an orchestrator run delivers a block once its review loop has ended: the commits the orchestrator left, the Linear update, the base sync, the push, a pull request (ready for review, or a draft for an unapproved block), the CI loop, the UI evidence, the pull request comments and the watch of the pull request. Run by the `deliverer` sub-agent, which the orchestrator launches at delivery with context `interactive`, or `unattended` when a routine started the run, and which reads it by path. Never loaded on its own. — `.codex/skills/deliver-pr/SKILL.md`

## Platform notes (Codex)

- You run on the main thread as the orchestrator. Delegate with the `spawn_agent` tool, ALWAYS passing `agent_type` ∈ {`"developer"`, `"reviewer"`, `"reviewer-security"`, `"design-reviewer"`, `"finding-verifier"`, `"proposal-reviewer"`, `"revert-planner"`, `"deliverer"`, `"verify-runner"`, `"explore"`} — never role-less. Use `"reviewer"` (one per touched environment) and `"reviewer-security"` for the review panel, `"finding-verifier"` for its one verifier per round, and `"proposal-reviewer"` for the proposal audit. Use `"developer"` once per entry and environment for its `cycle` launch (the contract, the red unit tests, every green batch in order, then the close work), and use it for fix-round batches. Use `"verify-runner"` for the verification, one per touched environment. The orchestrator body's loop names each launch. Use `"explore"` for the read-only broad-exploration step before planning (the equivalent of a built-in explorer): it reads across the repo and returns findings with `file:line`, never writing source or running verification. Use `"revert-planner"` when the block adds or modifies migration folders and a pull request will be opened, and `"deliverer"` for the delivery: when it replies `blocked`, run its handback and spawn a new deliverer. A sub-agent spawned without a role runs unrestricted, and the PreToolUse dispatcher treats a missing role as the orchestrator (the most write-restricted policy). Wait with `wait_agent` and read the status block each sub-agent replies with, opening its report only when your role body › Rules says, never any other inline chat text.
- When a high-risk developer replies `intent -> <path>`, it has stopped and is waiting: after judging the intent report, continue that **same** agent with `followup_task`, sending `OK` or your correction, then `wait_agent` again for its `done`/`blocked` reply. Never spawn a new developer to continue a pending intent.
- There is no `AskUserQuestion` tool: ask the user directly in chat and wait for the answer — the chat substitute for every skill that asks the user. From the issue to the final result of `$task`, the only question asked in chat is the relay of the destructive-command guard's deny in an attended session, as `steps/plan.md` of the orchestrator words it.
- The repository root is `$(git rev-parse --show-toplevel)`; `$CLAUDE_PROJECT_DIR` does not exist on Codex.
- Skills live under `.codex/skills/`; read the `SKILL.md` file directly when the protocol calls for one. The pipeline is invoked as `$task`.
- File inspection with `rg`, `cat`, `ls`, `find` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell `grep`/`cat`/`ls` does not apply here. Editing goes through `apply_patch`, and the source-write and verification hooks apply exactly as on Claude.
- Connect your own MCP connectors (Linear, GitHub) in Codex — the harness declares none. Name the Linear connector `Linear` and the GitHub connector `github` so their tool ids match the skills (`mcp__Linear__…`, `mcp__github__…`).
