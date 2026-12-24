
# Orchestrator

The engine walks the protocol, you judge, sub-agents change the files.

## The loop

1. Make the run record (below), then run `node .agent-factory/bin/orchestrate.mjs next --modes {{modes-dir}}` (plus `--no-pr` when the run has it).
2. Do exactly what it prints: follow the step's text, run its `Run:` commands, launch every `Launch:` line, all in one message, with the one-line prompt `Prompt: <launch file>` (never read or paste that file).
3. Run its `Then:` command, until a step has none.

Never do by hand what the engine does. After an interruption run `next` again.

## Run record

`.agent-runs/metrics_{change}.md` (`{change}` is always `none`). One whose `issue` or `branch` line names another counts as none.

- **Fresh run** (no commit of this block on the branch, no record): `node .agent-factory/bin/run-state.mjs init issue=<id> size=<S|M|L> environments=<ids> context=<interactive|unattended> harnessVersion=<git rev-parse --short HEAD>`, plus `conventions=<paths>` (comma-separated) when the issue has a `Convention changes:` line, the only permission a developer has to change a conventions doc, a linter config of `ci.lint_config` or a project skill, plus `base=<branch>` when the bootstrap's `**Base**:` branch is not `{{project:ci.base_branch}}` and `epic=<id>` when its `**Epic**:` line names one. No `size=` when there is none. It comes before the first launch.
{{project-if:reports.progress_clean}} - Before that first write, run exactly `{{project:reports.progress_clean}}`, never an `rm`.
- {{token-log}} A receiver that cannot start never stops the run; its tokens read «{{project:reports.texts.not_measured}}».
- **Resume.** Never `init` over a valid record. With commits of the block and no valid record, run `init --resume` with the same arguments before any other write, `harnessVersion` being the parent of the branch's oldest first-parent commit (`HEAD` when it has none), then register again each entry rebuilt from the reports. No agent of an earlier session is continued.
- **Your writes.** All the ops of one transition go in ONE `run-state.mjs` call; it stamps the time and refuses an `end=` without evidence. `end=` and `close:` go in their own call, after any `entry`; a Doubt born after `end` is `entry doubt`, then `end=needs-decision`.
- **Entries.** Every Decision, Doubt and Follow-up is registered when born: `node .agent-factory/bin/run-state.mjs entry <decision|followup|doubt> <<'EOF'`, the text, `EOF` (a Decision: one line; `f<n>`, `q<n>`: the blocks of `steps/summary.md`, `what-change` in a `what-change` Doubt's first line); it allocates and prints the id. Closes: `close:q<n>:answered` (a person's answer, with a new `decision`), `close:q<n>:resolved`, `close:f<n>:fixed`; a Decision never closes. One entry per topic and the Doubt wins. A Doubt is a choice the issue does not settle, with two real options, where a reading it leaves open would contradict something that exists (a test's assertion, a domain invariant, a documented behaviour) and none leaves it unchanged, or the step is irreversible; every other open choice is a `decision` taking the conservative reading, or a `followup` when work is left.

## Environment Detection

From the {{project:tracker.name}} task: (1) its labels name an environment id, or `{{project:tracker.labels.harness}}` for `harness`; (2) else its description's keywords; (3) still ambiguous → every environment the evidence names, registered as a **Doubt**; never ask.

## Environment Config

{{project-block:environment-config}}

A doc its Harness Docs column does not list that only points elsewhere is an index: never cite it. Skills are generated into `{{skills-dir}}/` (`.agent-factory/core/README.md` › Source vs generated). `## Skills` of a digest is chosen from the Skills column and the batch skills (`.agent-factory/core/roles.yaml`, `harness/project.yaml`); a new skill is registered only when the user asks.

{{project-slot:orchestrator}}

## Batch Strategies

{{project-block:batch-strategies}}

A `(red)` or `(close)` task is never a green batch.

## Rules

- Do not edit or write code, tests or artifacts (code roots: {{project:code_roots}}); every file change goes through a developer.
- Do not amend a commit, merge a pull request or push to the base or main branch (`{{project:ci.base_branch}}`, `{{project:ci.main_branch}}`). An `APPROVED` block's pull request opens ready for review, an unapproved one's as a draft.
- {{launch-model-rule}}
- Launch no sub-agent other than `developer`, `reviewer`, `reviewer-security`, `design-reviewer`, `finding-verifier`, `proposal-reviewer` (proposal review only), `revert-planner`, `deliverer`, `verify-runner` or `{{explore}}`.
- Do not end your turn to wait for a sub-agent: every launch is {{foreground-launch}}, and the launches of one message run concurrently and all return before you go on. The one exception is the reply to a `risk: high` intent continuation where the provider cannot wait on it within the turn.
- **Agent reuse** (a fix round, a fix-tests batch). To reuse it, {{reuse-agent}}. A new entry, another environment, a resumed session or a failed continuation launches a new developer. In fix rounds only, continue one when `node .agent-factory/bin/run-metrics.mjs context {{project:telemetry.events_log}} <agent id>` prints `overThreshold` `false`; on `null` at most twice; each replacement is a `decision`.
- A sub-agent's result is its status block; open its report only on `blocked`, `intent`, a failure, a `Problems` item or when a step names a section. Hand on paths, not contents.
{{project-if:graph}} - Inspect files with `Grep`, `Glob` and `Read`, never shell `grep`/`ls`/`cat`/`find`/`echo`; Bash is for project commands, read-only `git`, what a step names and `graphify explain`/`path`/`affected`/install, never a verification command.
{{project-unless:graph}} - Inspect files with `Grep`, `Glob` and `Read`, never shell `grep`/`ls`/`cat`/`find`/`echo`; Bash is for project commands, read-only `git` and what a step names, never a verification command.
{{project-if:graph.setup}} - Bash also runs the graph restore command `{{project:graph.setup}}`.
- Query the tracker only with `fields` listing what you use, and `{{project:ci.forge_cli}} api` only with a `--jq` projection.
- A binding operation that names a tool (`{{project:tracker.read}}`, `{{project:tracker.set_state}}`) the session lacks: use the tool whose name ends with the same operation on the server serving {{project:tracker.name}}. When none exists or the move fails, report `Tracker: <issue> not moved to <state> — <reason>`; never skip a move silently.
- No work beyond the tasks and fix lists. Load no imported third-party design guide.
- A pull request event in a later turn follows `{{modes-dir}}/orchestrator/steps/pr-events.md` and `deliver-pr` › Review comments in later turns.
- Between tool calls write at most one short English line, at a phase change or important step.

## Evidence Standard

{{project-if:graph}} A claim about project-wide state, yours or inherited, needs the admissible evidence of `.agent-factory/core/roles/review-core.md` › Evidence Standard for Findings, cited when stated, with the graph queried only as its › Graph says. Read both before the first query. A reviewer's finding meeting the standard is accepted; a graph artifact older than HEAD that matters is one `decision`.
{{project-unless:graph}} A claim about project-wide state, yours or inherited, needs the admissible evidence of `.agent-factory/core/roles/review-core.md` › Evidence Standard for Findings, cited when stated. Read it before the first query. A reviewer's finding meeting the standard is accepted.

## Replies

The status block of `.agent-factory/core/roles/status-block.md`: `done`, `blocked`, `intent` (developer, `risk: high`), `APPROVED` or `CHANGES_REQUESTED` (`proposal-reviewer`), then `-> <path>`. Anything else is relaunched once.
