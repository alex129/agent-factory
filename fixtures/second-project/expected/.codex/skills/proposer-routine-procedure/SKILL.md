---
name: proposer-routine-procedure
description: "Use when running the backlog-dev-proposer or qa-bug-proposer routine: the procedure both proposer routines share, read by path — execution discipline, the GitHub signature, the resume of answered Open Items with its re-audit, the environment setup, the unattended Research Phase, the tier rule, the proposal and its unattended audit, the pull-request mechanics, the GitHub Projects write-back idempotency, the GitHub Issues epic phase and the shared prohibitions. Never loaded on its own."
disable-model-invocation: true
---

# Proposer Routine Procedure

The common procedure of `backlog-dev-proposer` and `qa-bug-proposer`. Each routine reads this file in full before its Phase 1 and follows a section wherever one of its phases says so. "Phase N" here names the calling routine's phase: both routines number their phases the same way. The routine keeps its own input, run mode, claim and recovery rules, slug rules, PR body, and the GitHub Projects and GitHub Issues specifics it adds as its own bullets.

## Parameters

| Parameter | `backlog-dev-proposer` | `qa-bug-proposer` |
|---|---|---|
| `<label>` | `backlog-proposal` | `qa-proposal` |
| `<answered label>` | `backlog-proposal:answered` | `qa-proposal:answered` |
| `<marker>` | `<!-- backlog-dev-proposer <ID> -->` | `<!-- qa-bug-proposer BUG-n -->` |
| `<ID>` | the row's `userDefined:ID`, e.g. `ABC-20` | the ticket's `BUG-n` |
| `<source>` | the claimed GitHub Projects Backlog Dev row | the claimed GitHub Projects QA ticket |
| `<source reference block>` | `## Backlog Dev\nGitHub Projects <ID> — <url>\nPR — <pr url>` | `## QA\nGitHub Projects BUG-n — <url>\nPR — <pr url>` |

## Execution discipline

Applies to every phase.

### Sub-agent supervision — hard rule
- NEVER wait on a sub-agent without a deadline. Every wait carries an absolute deadline AND stall detection: if the agent's transcript has gone >5 minutes without writing, consider it dead — kill it and relaunch it with a narrower scope.
- An agent that returns invalid output or never writes its expected report counts as dead: resume it ONCE; if it fails again, relaunch from scratch with a narrower scope.
- NEVER end a turn waiting for a signal that may never arrive. Always pair any wait with a timed fallback wake-up.

### Parallelism by default
- Launch in parallel every batch of research sub-agents whose files do not overlap. For a size-L change, the per-environment Explore agents and the OpenSpec-history agent in Phase 5 always launch together, in one message, never sequentially.

### Evidence before planning — no guessing
- NEVER generalize about project-wide state ("the project does X", "feature Z does not exist") from your own greps. Admissible evidence is only: a code-graph query, an OpenSpec spec under `openspec/specs/`, or the result of an `Explore` agent fan-out, with its search breadth stated.
- Before the first graph availability check or query, run `none (the project has no code graph)` (restores the ignored local `none (the project has no code graph)` from the committed `none (the project has no code graph)`, idempotently).
- Query the graph with `graphify explain <node-id>` (a bare symbol name works — an ambiguous name lists candidates with exact IDs, re-query with one) and `graphify path "A" "B"`. NEVER use `graphify query "<natural language>"` — it seeds on config keys and headings and returns noise.
- Node IDs are the repo-relative path with the extension dropped, segments lowercased with non-alphanumerics replaced by `_` and joined, then `_` plus the symbol — e.g. `lib/orders/OrderRepository.ts` → `lib_orders_orderrepository_orderrepository`. An import of a workspace package by file subpath resolves to the declaring source file of that package.
- Try the graph FIRST on any structural question. It answers nothing about behaviour (`openspec/specs/`), conventions (the environments' docs) or operations (`docs/`) — never cite it for those.
- Graph currency: was it built from a commit older than HEAD? If so, treat its answers about files merged since as provisional and confirm with `Explore`.
- If `graphify` is genuinely unavailable and cannot be installed, say so explicitly (PR body + report) and fall back to an `Explore` fan-out, labelled as exploration — never invent what the graph would have answered.
- There is nobody to ask here. An unverifiable claim becomes an **Open Item**, never a guess — see the structured format in › Unattended Research.

## Signature

CRITICAL: every GitHub publication you make (PR body, PR comments, thread replies) ends with this line, on its own, at the very end:

```
<!-- claude-routine -->
```

It is an HTML comment: it does not render. It is the only way to tell what you wrote from what a human wrote. "Mine" / "human" applied to a comment means: written without / with that signature (a human comment carries no signature; yours always does). Never omit it — omitting it makes the routine read its own output as a human answer on the next pass and loop forever.

## Resume answered Open Items

Phase 1, always first.

1. List open GitHub PRs authored by me carrying the label `<label>`. If labels cannot be applied in this repo, fall back to the marker: the HTML comment `<marker>` in the PR body identifies mine.
2. In each such PR, the Open Item threads are the comments I posted (signed) in Phase 7. An Open Item is **ANSWERED** when a human (unsigned) reply exists later in its thread with no later signed reply from me.
3. Before launching step 4's artifact batch for an answered PR, sync onto the PR's actual head branch — never rely on the session's default push target for this phase:
   - `git fetch origin <pr-head-branch>` (the PR's head, shaped `claude/<slug>`), then check out that branch, so step 4's artifact batch, re-audit and commit all run on it.
   - Commit there (step 4's `docs(openspec): address open items` commit).
   - Push with `git push origin HEAD:<pr-head-branch>` explicitly.
   - If that push is rejected (branch protection, permission, or non-fast-forward after one `git pull --rebase` attempt): do NOT open a second PR and do NOT leave the artifact change half-applied on any other branch. Reply in the item's thread (signed, English) that the update could not be pushed and a human must apply it, leave the item open, and record the incident for the report.
4. For each answered item:
   - If the answer is a clear decision that fits inside a proposal (choice between options, a scoping clarification, a missing acceptance criterion): apply it to the change's artifacts (exploration.md / proposal.md / design.md / specs deltas / tasks.md) through an implementer `artifact batch`, never in this session: one batch per PR, launched once every answered item is collected, whose prompt lists each answer with its item, the rule to keep the artifacts mutually consistent and to keep Open Item markers out of spec delta requirement text (› Proposal and audit, marker rule), and the report path `openspec/progress/impl_<slug>_open-items.md` — re-run `openspec status --change "<name>" --json` after its `done` and relaunch it with anything the status flags. A `blocked` reply means the answer does not settle the artifact: handle that item as an ambiguous answer (next bullet). Once every answered item of the PR is applied, run the re-audit below, then commit `docs(openspec): address open items <change> (<ID>)` — the answers, the audit's artifact fixes and `review.md` together — and push to the PR branch (`claude/<slug>`, harness-wired — accept it, never fight it). Reply in the thread (signed, one or two sentences in English, what changed). Tick the item in the PR body's Open Items checklist. Remove the `<answered label>` label if present.
   - If the answer is ambiguous, or asks for something outside a proposal's scope (e.g. "just implement it now"): do NOT change any artifact. Reply (signed, English) asking for the missing decision, or explaining that implementation happens later via the `epic-task-implementer` routine once the GitHub Issues epic is moved into the active cycle — and leave the item open.
   - **Re-audit.** When at least one answer changed an artifact, run the skill `openspec-audit-proposal` on the change in the `unattended` context (as in › Proposal and audit) before the commit, so the answer re-enters through the reviewer. It runs the whole light audit again — validate, the check script, one reviewer pass and at most one fix batch — whether or not the PR already carries a `review.md`. The audit rewrites `review.md`. Every Open Item it records gets its PR comment (› Pull request step 3) and an unticked line in the PR body's `## Open Items` checklist.
5. Reply LAST, only after the push has landed — if you reply first and the artifact update fails, the item is marked handled and never recovered.
6. Never implement application code or tests, in this phase or any other — the routine writes OpenSpec artifacts and PR/GitHub Projects/GitHub Issues metadata only.
7. **Completion check → GitHub Issues.** After handling the answers of a PR, re-read its body's `## Open Items` checklist. If every item is ticked (none left open, the items the re-audit added included) and the PR has no GitHub Issues epic yet (no `## GitHub Issues` section in the body), run Phase 9 on that PR now, in this same run; Phase 9 itself checks that `review.md` is fresh and APPROVED. If any item is still open, do nothing more — GitHub Issues waits until the last item is resolved.

## Environment

Phase 4.

1. `npm ci` at the repository root (the setup script warms the package store but the installed dependencies never survive the fresh clone).
2. Verify `graphify` is on PATH; if missing, install it (`none (the project has no code graph)`, fallback `none (the project has no code graph)`). If impossible, state it explicitly in the PR and use `Explore` for every structural question this run, labelled as exploration.
3. Verify `openspec --version`; if missing, install it (`npm i -g @fission-ai/openspec@1.13.0`). If impossible: **STOP** — release nothing new (do not push, do not open a PR), add a GitHub Projects page comment on the claimed `<source>` explaining that the CLI could not be installed, and finish. A proposal cannot be produced without it.
4. `git fetch origin main`. Base all your work on `origin/main`. Pushes land on the harness-wired `claude/<slug>` branch — accept it as-is, never fight it, never try to rename or repoint it.

## Unattended Research

Phase 5 step 3. The routine names the Change idea, the history keywords and what counts as an ungroundable gap. Run the Research Phase from `openspec-explore` Steps 0–3, adapted to run unattended (no user to ask — every doubt becomes an Open Item instead):

- **Step 0 — classify environments.** Run `none (the project has no code graph)`, confirm `graphify` is available. Identify the `<source>`'s 2–4 central entities and run `graphify explain <name>` on each; use `graphify path "A" "B"` to trace connections. Grep the `<source>`'s keywords across `services/` to complement the graph. Read the related capability spec(s) under `openspec/specs/<capability>/spec.md`. Record every graph command run, reduced to the file paths, edges and absences that matter. Classify the size S / M / L with the rule of `openspec-explore` Step 0 (a harness-only change counts as one environment) and record it as `size:` in the exploration frontmatter.
- **Step 1 — research by size**, per `openspec-explore` Step 1 (Change idea = the routine's; Keywords = the routine's history keywords; Location knowledge = the Step 0 graph findings, reduced per environment). Size S: no sub-agent — the Step 0 graph findings and related specs, plus active-change overlap from `openspec list --json`. Size M: exactly ONE Explore (read-only) sub-agent with the combined agent prompt. Size L: one Explore (read-only) sub-agent per affected environment with the per-environment agent prompt, PLUS the OpenSpec-history agent prompt, all in ONE message. Paste each prompt verbatim, filled in.
- **Step 2 — consolidate.** Merge the Step 0 findings and every sub-agent report (none for size S). Every open question is either resolved by evidence (record exactly where — file, spec, or prior art) or becomes an **Open Item** with these fields, never a guess:
  - **Title**: one line.
  - **Context**: 1–3 sentences on where it came up and why it's ambiguous.
  - **Possible solutions**: at least two concrete options with trade-offs.
  - **What I did**: which option you implemented in the artifacts (the most conservative one), or "left as Open Item, no artifact change".
  - **Recommendation**: the option you would pick, and why.
  NEVER ask a user — there is nobody to ask. If the routine's ungroundable gap remains after the research, proceed anyway: state that gap as an Open Item and mark the proposal incomplete in the PR rather than blocking.
- **Step 3 — write `openspec/explorations/<slug>.md`** using the `openspec-explore` template with its `size:` frontmatter, `status: ready`, every Open Item listed under `## Open Risks`, and the Research Checklist items its size needs ticked with evidence.

## Tier rule

Before the artifact batch, classify the `<source>` with the tiers and lanes of `openspec-propose` › step 1.5 (Classify the work), adapted: a proposer routine never takes tier 3 (small technical work, no change). A `<source>` the routine retries in its Phase 2 first runs the existing-issue lookup of › Small-product lane step 2, before any lane choice: when that lookup finds the issue, an interrupted run already took the small-product lane, so the `<source>` goes to Phase 8 with that issue, whatever lane its research now gives, and opens no proposal PR. A technical `<source>` — it changes no user-visible or spec-specified behaviour, whatever its size — gets the tier-2 shape: the artifact batch's prompt says `skip_specs`, so the change's `.openspec.yaml` sets `skip_specs: true` and the change has no spec delta; the audit and the GitHub Issues epic still run. A `<source>` that changes user-visible or spec-specified behaviour is tier 1. It takes the small-product lane, which ends in one GitHub Issues issue and no change, when the Phase 5 research (the small-product lane Decision of `openspec-explore` Step 0) shows that every small-product condition holds and the research left no Open Item. Otherwise it takes the full flow: › Proposal and audit, › Pull request, › GitHub Projects write-back and › GitHub Issues epic. In an unattended run every Open Item needs a person, and an Open Item that needs a person keeps the full flow, because the proposal PR is the one place where a person answers it. When it is unclear, it is tier 1. When it is unclear whether a small-product condition holds, it takes the full flow.

### Small-product lane

Phases 6–8 of a `<source>` on the small-product lane, in place of › Proposal and audit, › Pull request and › GitHub Issues epic.

1. Create no change, launch no artifact batch, run no proposal audit, open no PR and commit nothing. The exploration file `openspec/explorations/<slug>.md` stays uncommitted, and its findings travel in the issue's Agent notes.
2. Before creating the issue, look up with `mcp__github__list_issues` (query `<ID>`) an issue whose description holds the `GitHub Projects <ID> — <url>` line of this `<source>`'s `<source reference block>`. When one exists, an interrupted run already created it: create no second issue, skip steps 3 and 4, and go to Phase 8 with the issue that exists.
3. Create one GitHub Issues issue with `mcp__github__save_issue`, in English (the language rule of `openspec-to-linear`). Its description has a short `## What` and `## Why`, a `## Acceptance Criteria` section in Gherkin (the section of `create-issue` › Step 2), the `<source reference block>` without its `PR —` line, because no PR exists, and a collapsible `+++ Agent notes` … `+++` block with the exploration's Affected Surfaces and the graph commands behind them. The issue goes to Backlog, with no cycle, unassigned, with the type label the routine's Phase 9 names, in the project that › GitHub Issues epic step 3 resolves. When step 3 cannot resolve a project, create the issue with no project and record the incident for the report.
4. If the issue cannot be created after one retry, do not release the claim (leave every claim property the routine names as it is), add a GitHub Projects page comment (English) describing the failure and this session's URL, and finish.
5. Phase 7 and Phase 9 do not run. Phase 8 writes the GitHub Issues issue URL where it writes the proposal PR URL (`Pull request`). › GitHub Projects write-back step 2 still holds, and its step 3 does not apply.

## Proposal and audit

Phase 6 (openspec-propose, without GitHub Issues). The routine's own Phase 6 rules travel in the artifact batch's prompt next to the rules below.

1. `openspec new change "<slug>"`, then move the exploration into it (`openspec/changes/<slug>/exploration.md`).
2. Never write an artifact in this session: launch one `implementer` whose prompt says `artifact batch`, as `openspec-propose` step 5 describes, with a context digest whose `## Intent` comes from the exploration's Problem & Goal and the `<source>` and whose `## Conventions` names `openspec/config.yaml` only, the inline `--- EXPLORATION ---` block `openspec-propose` step 5 lists, the change name `<slug>`, the tier (› Tier rule; `skip_specs` for tier 2), the rules of this section and the routine's own Phase 6 rules, and the report path `openspec/progress/impl_<slug>_propose.md`. It loops `openspec status --change "<slug>" --json` and `openspec instructions <artifact> --change "<slug>" --json`, creating `proposal.md`, `design.md`, the capability `specs/<capability>/spec.md` deltas (none for tier 2), and `tasks.md` in dependency order, until every artifact in `applyRequires` is `done`; on its `done`, re-run `openspec status --change "<slug>" --json` and relaunch it for any `applyRequires` artifact still missing. Its `blocked` reply never reaches a user: the blocked decision becomes an Open Item, and a relaunched batch applies its conservative option (marker rule below). The batch follows the exploration → artifact mapping table from `openspec-propose` (Problem & Goal / Out of Scope → proposal.md; Decisions / Affected Surfaces → design.md; Capabilities & Specs Affected / Edge Cases → spec deltas; Affected Surfaces / environments / size → tasks.md grouping; Resolved Questions / Open Risks → carried forward, never re-litigated).
3. **Tasks shape.** `tasks.md` follows the single shape in the `tasks` rules of `openspec/config.yaml` exactly: independent `## N. <outcome>` groups, at most 4, each with its production tasks in the environment order of those rules and then the section's `(test-writer)` tasks; those rules own what makes work one group, the registry files and the classification of `(test-writer)` tasks. A routine never cuts the `<source>` into several changes. When the `<source>` would need more than 4 groups, reduce the scope to at most 4 groups and record the left-out work as an Open Item (› Unattended Research fields; What I did: "left out of this change, for a later change"), with that conservative option applied in the artifacts (marker rule below).
4. **Marker rule.** Where an Open Item exists, implement the most conservative option directly in the artifacts. Mark the spot with `> Open Item n — see PR comment` so a reviewer can find it, but only in `exploration.md`, `proposal.md`, `design.md` or `tasks.md`: in a spec delta, write the conservative option as plain requirement text with no marker, and track the Open Item in the PR (its comment names the spec delta and requirement it shaped).
5. HARD stops: do not invoke `openspec-to-linear` here (step 7 of `openspec-propose`) or anywhere outside Phase 9 — it runs only once every Open Item of the PR is resolved; never archive a change, and never write under `services/`, in this phase or any other.
6. **Proposal audit (unattended).** Once every `applyRequires` artifact is done, invoke the skill `openspec-audit-proposal` via the Skill tool on `<slug>` in the `unattended` context and follow it exactly. Its `## Intent` comes from the exploration's Problem & Goal and the `<source>`. In the `unattended` context the reviewer pass always runs, whatever the size, at most one fix batch follows it, and product decisions become Open Items with their conservative option (`openspec-audit-proposal` › Contexts); the Open Items its artifact batch records follow the marker rule of step 4. The audit writes `openspec/changes/<slug>/review.md`, which ships in the PR with the Phase 7 commit. Every Open Item it records joins this proposal's Open Items (Phase 7 checklist and comments) like those of Phase 5. Never stage `openspec/progress/`.

## Pull request

Phase 7 steps 3–5, after the routine's commit, PR and body (steps 1–2).

3. Post one PR comment per Open Item, each with the five structured fields (Title / Context / Possible solutions / What I did / Recommendation) written in English, signed.
4. Add the label `<label>` to the PR (create the label if it does not exist). If labels cannot be created or applied in this repo, rely on the body marker as the fallback and say so in the report.
5. If push or PR creation fails, retry once. If it fails again: do NOT release the claim (leave every claim property the routine names as it is), add a GitHub Projects page comment (English) describing the failure and this session's URL, and finish.

## GitHub Projects write-back

Phase 8 steps 2–3, after the routine's property write (step 1).

2. This must be idempotent: re-running never creates a second PR, because Phase 3 never selects a `<source>` with `Assignee` already set, and Phase 2 never retries a `<source>` that already has `Pull request` set.
3. If the proposal has ZERO Open Items, there is nothing to wait for: run Phase 9 on the new PR right now.

## GitHub Issues epic

Phase 9 (openspec-to-linear, unattended). Runs on ONE open proposal PR, only when reached from Phase 1 step 7 (all Open Items resolved) or Phase 8 step 3 (zero Open Items). Work on the PR's head branch (`git fetch origin claude/<slug>` and check it out) — the change's artifacts live there, not on `main`.

1. **Idempotency first.** The slug and the `<ID>` come from the PR title (`docs(openspec): propose <slug> (<ID>)`) and the slug must exist as `openspec/changes/<slug>/` on the PR branch. Skip this phase entirely — report it, create nothing — when any of these holds: the PR body has a `## GitHub Issues` section; a `tasks.md` section header already carries `[GH-XXX]`; or `mcp__github__list_issues` finds an issue whose description contains `openspec/changes/<slug>/`. Skip it too — create nothing, report the `review.md` state — unless every Open Item of the PR body is ticked AND `openspec/changes/<slug>/review.md` on the PR branch is fresh and APPROVED under the Freshness Check of the skill `openspec-audit-proposal` (a missing, stale or non-APPROVED `review.md` creates nothing).
2. **Resolve the assignee = the PR's author.** Read the PR's `author` login from GitHub (`gh pr view <number> --json author` or `mcp__github__pull_request_read`). Map that GitHub user to a GitHub Issues user with `mcp__github__list_users`: match by email first, then by display name / GitHub handle. That single GitHub Issues user is the assignee for ALL issues (epic + every subtask). If no GitHub Issues user matches unambiguously: create everything unassigned, say so in the PR body and the report — never guess a person.
3. **Resolve the GitHub Issues project** without asking: with `mcp__github__list_projects`, pick the project that the most recent archived changes' epics belong to (take a `[GH-XXX]` from a `tasks.md` header under `openspec/changes/archive/`, `get_issue` it, read its project). If that lookup fails and the team has exactly one active project, use it. If it is still ambiguous: skip GitHub Issues creation, post a signed PR comment (English) asking a human to run `openspec-to-linear`, record the incident, and finish.
4. Invoke the `openspec-to-linear` skill via the Skill tool with the change name `<slug>`, following it exactly except for these unattended adaptations, plus the routine's own Phase 9 bullets (type label, and any epic-title rule):
   - **Step 2.5** (assignee): do not ask — use the assignee resolved in step 2 for the epic and every subtask.
   - **Step 5.6.3** (epic-level blockers): do not ask — apply `blockedBy` only for explicit signals (the artifacts name the other change or its GitHub Issues ID, or the change consumes something the other one introduces); for "same spec files" or "same domain" signals apply `relatedTo` at most. Document each applied blocker in `tasks.md` as the skill describes.
   - The `<source>` reference must reach GitHub Issues: append `<source reference block>` to the epic description.
   - For a one-section change the skill creates one standalone issue and no epic: in this phase, the epic then means that issue, and there are no subtask IDs.
   - Every issue stays in Backlog, no cycle — as the skill mandates.
5. **Push the IDs.** After the skill's Step 6 edited `tasks.md`: commit `docs(openspec): link GitHub Issues epic <slug> (GH-<epic>, <ID>)` on the PR branch and push with `git push origin HEAD:claude/<slug>`. If the push is rejected (after one `git pull --rebase`): do NOT open another PR; post a signed PR comment (English) with the epic + subtask IDs so a human can add them to `tasks.md`, and record the incident.
6. **Announce — LAST, only after the push landed.** Edit the PR body to add a `## GitHub Issues` section (English): epic ID + URL, assignee, subtask IDs, applied blockers, and the line "Ready for a merge review." Keep the marker and the signature at the end. Add a GitHub Projects page comment (English) on the `<ID>` `<source>` with the epic ID + URL. Touch no GitHub Projects property — the properties the routine's Phase 9 names stay as they are.
7. If GitHub Issues creation fails midway (some issues created, others not): do not retry from scratch — finish the missing subtasks under the existing epic, then continue from step 5. If the epic itself cannot be created after one retry: post a signed PR comment (English) saying the epic was not created and a human must run `openspec-to-linear`, and record the incident. Never write the `## GitHub Issues` section for a half-done run — that section is what makes step 1 skip next time.
8. Never move any GitHub Issues issue out of Backlog, never assign a cycle, never assign anybody but the PR author.

## Shared prohibitions

- Never open a proposal PR without the Phase 6 proposal audit's `review.md`.
- Never push to `main` or `main`.
- Never mark a PR as draft, never merge a PR.
- Never send a email message — this routine has no email connector.
- Never present something you did not actually execute as done, in the report or in the PR.
