---
name: plan-audit
description: "Use when the plan of an exploration note (`.agent-runs/explorations/<slug>.md`) must be reviewed before its {{project:tracker.name}} issue is created — the `explore` gate before its readiness summary, and every run of a routine that runs unattended (`unattended`). Owns the plan review: size lookup from the note, one `proposal-reviewer` pass at every size, at most one developer artifact fix batch that edits the note, the contexts `propose` and `unattended`, and the verdict reported to the caller. No implementation flow runs it."
---

# Plan Audit

The orchestrator session runs this plan review over one exploration note, `.agent-runs/explorations/<slug>.md` (a working note, never committed), before its {{project:tracker.name}} issue is created: one reviewer pass, at most one artifact fix batch, and the verdict reported to the caller (step 5). The exploring session wrote the note; during this review the reviewer never edits it and the session applies no finding itself: the one fix batch (a developer `artifact batch`) does. The reviewer has no {{project:tracker.name}} tools, so it reviews the note before the issue exists.

The review belongs to the planning flow only. Implementation (`/task`, `task-runner`) never runs it: `{{modes-dir}}/orchestrator/steps/plan.md` re-verifies the plan's facts against HEAD on its own.

## Contexts

Every caller names one of two contexts:

| Context | Callers | Product-decision finding | CRITICAL left after the fix batch |
|---|---|---|---|
| `propose` | `explore` › Gate Before Issue › 2, before the readiness summary | Ask the user before the fix batch; the answer joins the fix list | Stop and show the findings; the user decides whether to edit the note (and run a new review) or to override |
| `unattended` | A routine that runs unattended, with nobody present | Never asked: the fix batch records it as an Open Item with the conservative option applied (`.agent-factory/core/roles/proposal-reviewer.md` › Verdict counts it as resolved) | The non-APPROVED verdict goes to the caller, which records it on the issue |

An artifact batch that needs a user input replies `blocked`. Only in the `propose` context does the orchestrator ask the user and relaunch the batch with the answer; in `unattended` the blocked item becomes an Open Item with its conservative option applied.

A user override in the `propose` context is the caller's decision; the reported verdict stays the review's.

In the `propose` context only an APPROVED verdict of a review of the note's current plan, or the user's explicit override, lets the {{project:tracker.name}} issue be created. In `unattended` the issue is created with whatever verdict the review gave, and its unresolved findings are recorded on it.

## Files

| File | Written by |
|---|---|
| `.agent-runs/proposal-review_{slug}.md` | `proposal-reviewer`, in step 2 (default report path) |
| `.agent-runs/dev_{slug}_proposal-fix.md` | developer artifact batch, in step 3 |

Both progress files belong to one review and are removed in step 6, once the verdict is reported.

## Procedure

### 1. Size

Read the `size:` field of the frontmatter of `.agent-runs/explorations/<slug>.md`: `S`, `M` or `L`. When the field is missing, the size is `M`. The size goes into the reviewer's block; step 2 runs at every size, in both contexts.

### 2. One reviewer pass

Build one context digest for the reviewer:

- `## Intent` — from the note's Problem & Goal and the source request (the user's ask or the {{project:tracker.name}} issue), never from the plan under review. No line left empty: write `None` when a source has nothing for it.
- `## Conventions` — `None`. The reviewer does not check environment conventions: the implementation flow applies them.
- `## Skills` — exactly these, the proposal batch skills of `.agent-factory/core/roles.yaml`:
  {{batch-skills:proposal-reviewer.proposal}}
{{project-if:graph}} - `## Location knowledge` — the graph queries and reads already done for this plan, reduced to paths and edges, or `N/A`.
{{project-unless:graph}} - `## Location knowledge` — the searches and reads already done for this plan, reduced to paths and edges, or `N/A`.

Launch the `proposal-reviewer` with the digest and this block:

```
--- PROPOSAL REVIEW ---
Note: .agent-runs/explorations/<slug>.md
Context: <propose | unattended>
Size: <S | M | L>
Environments affected: <from the note's frontmatter>
Boards: <the local directory the caller passes, holding the PNG of each board, when the note has a design; otherwise none>
Report: .agent-runs/proposal-review_{slug}.md
--- END PROPOSAL REVIEW ---
```

The review rejects a plan with a design that breaks the design group rules (a screen group clearly above ~15 boards; in an epic with several screen groups, shared-component changes or creations outside a base group, or a base group whose own `- Design:` line of `## Plan` names no board) or a UI group whose `Motion:` line leaves unmarked a visible interaction of its artboards or an element that depends on data or user activity: `.agent-factory/core/roles/proposal-reviewer.md` › Plan checklist c. It also rejects a plan whose research misses a surface the change would break or a file that states a deleted or renamed name (› Plan checklist e) and a design with a `Pantallas:` line that no capture can reproduce or that no test task captures, or with a mismatch the note does not decide between a text of the plan and its board or between a board and the rules of today's code (› Plan checklist f).

Expected reply: a status block whose first line is `APPROVED -> <report path>` or `CHANGES_REQUESTED -> <report path>`, decided by `.agent-factory/core/roles/proposal-reviewer.md` › Verdict. The reviewer runs once per review: there is no second pass and no re-review of a fix.

### 3. One fix batch

Sort every finding of step 2, WARNINGs included:

- **Fixable by evidence** — HEAD or the note settle the correct text. It goes to the fix list.
- **Product decision** — the correct text is a choice no evidence settles. It is handled per the Contexts table: in `propose` ask the user now and add the answer to the fix list; in `unattended` add it to the fix list as an Open Item to record with its conservative option applied.

When the fix list is empty, skip to step 4.

Otherwise launch one `developer` whose prompt says `artifact batch`, with a digest: the same `## Intent`; `## Conventions` `None`; `## Skills` listing every one of these, the artifact batch skills of `.agent-factory/core/roles.yaml`:
{{batch-skills:developer.artifact}}

The prompt also carries the note path, the fix list (each item: finding, `exploration.md:line`, suggested fix or the user's answer, and in `unattended` the Open Items to record with their conservative option) and the report path `.agent-runs/dev_{slug}_proposal-fix.md`. The batch writes only the note, and replies with a status block whose first line is `done -> <path>` or `blocked -> <path>`.

This is the last action on the note: never a second fix batch, never a second reviewer pass, in the same review.

### 4. Verdict

**APPROVED** when the reviewer's verdict was APPROVED, or every CRITICAL finding of the reviewer was fixed or decided (an `unattended` product decision recorded as an Open Item with its conservative option applied counts as decided; a `propose` product decision counts as decided once the user's answer is applied by the fix batch). Without a re-review, the evidence that a finding was fixed is the fix batch's report listing it as applied.

**CHANGES_REQUESTED** otherwise: a CRITICAL the fix batch reported as not applied (or `blocked` on), or a `propose` product decision the user left open. WARNINGs never block.

### 5. Report the verdict

Hand back to the caller the verdict, the size, whether the reviewer pass ran, the findings fixed and the unresolved findings with their destination per context (user override, user edit and new review, Open Item). No file records it: in `propose` the caller acts on it in the session; in `unattended` the caller records it on the issue it creates.

### 6. Clean up

Once the verdict is reported, remove the review's progress files:

```bash
rm -f .agent-runs/proposal-review_{slug}.md .agent-runs/dev_{slug}_proposal-fix.md
```

## Guardrails

- Never fix a finding in the reviewer's place and never let the reviewer edit the note.
- Never ask the user in `unattended`.
- Never run a second reviewer pass or a second fix batch in one review.
- Never write any file other than the note and the progress reports.
- Never run this review from an implementation flow.
