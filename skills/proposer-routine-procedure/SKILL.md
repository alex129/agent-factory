---
name: proposer-routine-procedure
description: "Use when running the backlog-dev-proposer or qa-bug-proposer routine: the procedure both proposer routines share, read by path — execution discipline, the environment setup, the unattended Research Phase, the plan review and the creation of the {{project:tracker.name}} issue (or epic), the {{project:tracker.backlog.name}} write-back idempotency and the shared prohibitions. Never loaded on its own."
disable-model-invocation: true
---

# Proposer Routine Procedure

The procedure `backlog-dev-proposer` and `qa-bug-proposer` share. Each routine reads it in full before its first phase and runs a section where a phase says so; "Phase N" is the routine's phase. The routine keeps its input, run mode, claim and recovery, slug and its own {{project:tracker.backlog.name}} and {{project:tracker.name}} bullets. The plan and its open questions live in the {{project:tracker.name}} issue: no branch, commit, push or pull request.

## Parameters

| Parameter | `backlog-dev-proposer` | `qa-bug-proposer` |
|---|---|---|
| `<label>` | `backlog-proposal` | `qa-proposal` |
| `<ID>` | the row's `userDefined:ID`, e.g. `ABC-20` | the ticket's `BUG-n` |
| `<source>` | the claimed {{project:tracker.backlog.name}} Backlog Dev row | the claimed {{project:tracker.backlog.name}} QA ticket |
| `<source reference block>` | `## Backlog Dev\n{{project:tracker.backlog.name}} <ID> — <url>` | `## QA\n{{project:tracker.backlog.name}} BUG-n — <url>` |

## Execution discipline

Applies to every phase.

- **Sub-agent supervision (hard rule).** Every wait has an absolute deadline and stall detection: no transcript write for over 5 minutes means dead — kill it and relaunch it with a narrower scope. Invalid output or a missing report also means dead: resume it once, then relaunch from scratch, narrower. Never end a turn waiting on a signal without a timed fallback wake-up.
- **Parallelism.** Research sub-agents whose files do not overlap launch in one message (`explore` › Step 1).
- **Evidence.** Follow `.agent-factory/core/roles/leader.md` › Evidence Standard and the project instructions › Grafo de código. Graph unavailable and not installable: say so in the issue's Agent notes and the report, and label the `Explore` fallback as exploration. Nobody can be asked: an unverifiable claim becomes an **Open Item** (› Unattended Research), never a guess.

## Environment

Phase 4.

1. `{{project:ci.install}}` at the repository root (dependencies never survive the fresh clone).
2. `graphify` missing: install it (`{{project:graph.install}}`, fallback `{{project:graph.install_fallback}}`); impossible → › Execution discipline › Evidence for the whole run.
3. `git fetch origin {{project:ci.base_branch}}` and base all reads on `origin/{{project:ci.base_branch}}`.

## Unattended Research

Phase 5 step 3. Run `explore` › Research Phase Steps 0–3 as written, with the routine's Change idea and history keywords, and nobody to ask:

- **Step 0** records `size:` in the exploration frontmatter and every graph command run, reduced to the paths, edges and absences that matter.
- **Step 2** resolves each question by evidence (recording file, spec or prior art) or makes it an **Open Item** with these fields:
  - **Title**: one line.
  - **Context**: 1–3 sentences on where it came up and why it is ambiguous.
  - **Possible solutions**: at least two concrete options with trade-offs.
  - **What I did**: the option applied in the plan (the most conservative one), or "left as Open Item, no plan change".
  - **Recommendation**: the option you would pick, and why.
  The routine's ungroundable gap, if it remains, is an Open Item and the issue's description says the plan is incomplete.
- **Step 3** writes `.agent-runs/explorations/<slug>.md` with `status: ready`, its `## Plan` (the groups, and per group its Gherkin and tasks), the Open Items under `## Open Risks`, and its size's Research Checklist ticked with evidence, all before the plan review. The note is never committed.

## {{project:tracker.name}} issue

Phase 6. Replaces any proposal, branch or pull request: the plan, its review and its open questions end up in the issue.

1. **Plan review (unattended).** Invoke the skill `plan-audit` via the Skill tool on `<slug>` in the `unattended` context and follow it exactly; its `## Intent` comes from the exploration's Problem & Goal and the `<source>`, and its fix batch's Open Items join the plan's. A non-APPROVED verdict does not stop the issue: record it in the Agent notes (step 3). Never stage `.agent-runs/`.
2. **Idempotency.** Look up with `mcp__{{project:tracker.connector}}__list_issues` (query `<ID>`, label `<label>`) an issue whose description holds this `<source>`'s `{{project:tracker.backlog.name}} <ID> — <url>` line. Found: an interrupted run made it; create nothing and go to Phase 7 with it. A Phase 2 retry runs this lookup before the plan review.
3. **Shape.** Per `explore` › Issue Readiness, built from the note's `## Plan`: one group → one issue; several groups → an epic with independent subtasks, at most 4 (more than 4: keep 4 and make the rest an Open Item, What I did "left out of this issue, for a later one"). In English, through `mcp__{{project:tracker.connector}}__save_issue`: `## What`, `## Why`, a Gherkin `## Acceptance Criteria` (`create-issue` › Step 2; none for non-product, whose Agent notes carry the plan of `create-issue`'s technical shape), the `<source reference block>`, `## Open Items` (per Open Item one unticked line `- [ ] n. <title>` followed by its other four fields (› Unattended Research) in {{project:reports.language_name}}; none when there are none), a visible line linking this session's URL that says, in {{project:reports.language_name}}, that the open questions are answered in that session, and a `+++ Agent notes` … `+++` block with the Affected Surfaces, their graph commands and the plan review (verdict, size, whether the reviewer pass ran, unresolved findings, in {{project:reports.language_name}}). The routine's fixed statement that no code was implemented and no tests were run, when it asks for one, is also in {{project:reports.language_name}}. {{project:tracker.states.backlog}}, no cycle, unassigned, the routine's type label (`create-issue` › Step 3) and `<label>` (created if missing), the project of step 5. A routine makes no design; for a task that changes what a user sees (`explore` › Step 2b), add one more Open Item, in {{project:reports.language_name}}, saying a design can be made in this session on request. For an epic with subtasks, `## Open Items` and the session line go on the epic only, never on the subtasks. The title is the routine's.
4. **Answers.** The routine ends after the write-back and the REPORT and never reads {{project:tracker.name}} comments. The person answers in this session, which continues attended: it rewrites the affected part of the description of the issue (or, with an epic, of whichever issue holds it) (the plan, the Gherkin, the Agent notes), ticks each answered item in `## Open Items` (on the epic) and writes the decision next to it in one line, and never implements code or tests. When the session is no longer available, the issue is explored again in a new session (`/explore`).
5. **Project**, without asking: with `mcp__{{project:tracker.connector}}__list_projects`, the team's only active project. Still ambiguous: no project, incident recorded.
{{project-if:tracker.project}} With the project `{{project:tracker.project}}` set in the binding, use it instead of the lookup above.
6. Not created after one retry: release no claim (the routine's claim properties stay), comment on the {{project:tracker.backlog.name}} page ({{project:reports.language_name}}) with the failure and this session's URL, finish.

## {{project:tracker.backlog.name}} write-back

Phase 7 steps 2–3, after the routine's step 1.

2. Idempotent: Phase 3 never selects a `<source>` with `{{project:tracker.backlog.person_property}}` set, and Phase 2 never retries one with `{{project:tracker.backlog.pr_property}}` set, so no second issue opens.
3. Comment the issue ID + URL on the `<source>`'s {{project:tracker.backlog.name}} page ({{project:reports.language_name}}). Touch no other {{project:tracker.backlog.name}} property than the routine's step 1 names.

## Shared prohibitions

- Never create the issue before the plan review's verdict (› {{project:tracker.name}} issue step 1) exists.
- Never open a pull request, push a branch or commit: the routine leaves nothing in the repository.
- Never move an issue out of {{project:tracker.states.backlog}}, never assign a cycle.
- Never send a Slack message — this routine has no Slack connector.
- Never present something you did not actually execute as done, in the issue or in the report.
