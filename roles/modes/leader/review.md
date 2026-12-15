# Leader phase: review (steps 8, 9 and 9.6)

Each panel round follows `{{modes-dir}}/leader/panel.md` with `<c>` = `{change}` and `<base>` = `<start>` (`{{modes-dir}}/leader/implement.md` › c2 Block start). Read it in full when this phase starts.

**Resume.** A resumed review phase re-runs step 7.8 once (a read) before it launches any reviewer: the blast radius lives only in the session. N is the highest round with a `review_{change}_r{N}*` file; resume at the first case that holds:
- None → step 8.
- `review_{change}_r{N}.md` holds `### Verdict:` → step 9 on it, with no finalize stdout: its reopened-twice ids are the ids of the non-REFUTED findings of `review_{change}_r{N}.md` whose `prior` is set and whose same id in `review_{change}_r{N-1}.md` also has a `prior`, and those whose `reopens` names a finding that carries `reopens` or `prior` in an earlier round result (none in round 1). Its fix batches (`{impl|tests}_{change}_fix{N}[b][_{env}].md`) all `Status: done` → the re-review of round N+1 (an approved warnings-only round: step 7.5, then step 10, per › One loop; a round whose every open CRITICAL is a Doubt, with no `fix{N}b` report: the stop, `end needs-decision` and step 10, per › Needs decision, with no re-review); missing or still in progress → relaunch them with the fix list classified from it.
- `review_{change}_r{N}.md` without a verdict → re-run `check --change`, launch the verifier when its report is missing, then `finalize`.
- Only reviewer reports → re-run step 7.5 for the verify reports, relaunch this round's missing reviewers, then `check --change`.

A resumed re-review takes as `<snapshot>` the parent of the first commit of the fix round it reviews (its message names that `fix{N}` batch), or HEAD when the fix is still uncommitted.

## 8. Review panel

After step 7.5's PASS and step 7.8, round 1 reviews the ENTIRE block per `panel.md`. No reviewer runs tests. Each reviewer prompt adds: whether its environment is a UI environment (web, mobile) and whether the block changes what a user sees there, with the new or changed UI states and `{{project:tests.ui_evidence_dir}}{{project:tracker.issue_prefix}}XXXX/`; on harness, the block's harness prose entries (step 4) or none. A reviewer's reply is never the block's verdict: `review_{change}.md` is.

**Round lines.** Every panel round appends to step 1's metrics file, numbered `<R>` from 1 in run order over the whole run (a resumed round keeps its `<R>`): `round <R> <kind> start <ISO-8601 UTC>` when its reviewers are launched. `<R>` equals the panel round `N`. `<kind>` is `first` (step 8) or `fix` (every later round, after approval included). `finalize` writes the round's `end`, `findings` and `lens` lines itself; the leader never copies or writes them by hand. Per `leader.md` step 1 › One command per transition, each is ONE Bash append: a round's start line with the `reviewRounds` counter (round 1's also with `verify end` and `review start`); after `finalize`, the counters the round changes and, when the round ends the review with no step 9.6 between, `verdict <verdict>` and `review end`.

## 9. Handle the panel verdict

Classify every finding (UNPROVEN included) by one rule, with no user prompt, from the lines `finalize` printed (id, severity, category, `file:line`, claim); open `review_{change}.md` only when a field you need is missing (evidence). `### Rejected` and `### Resolved` ids are never classified.

**The default is fixable.** A finding with admissible evidence (`.agent-factory/core/roles/review-core.md` › Evidence Standard for Findings; a stated-breadth search counts) is fixable when it is **in scope** (lines the block changed, behaviour its tasks or specs require) or **reachable** (the Boy Scout rule: in or next to the block's files, and no hard signal holds). A round's **fix list** is every fixable finding, WARNINGs included.

**Hard signals**, the only ones that keep a finding off the fix list: the first four make it a {{project:reports.sections.follow_ups}} entry, the last a **Doubt**:
- it changes persisted data (schema, migration) or a public API contract the tasks did not ask for;
- it is size L, sized by effort, never file count: a behaviour-preserving pattern applied mechanically across many files (rename, import path, call-site migration, codemod) is M; L changes features or domains the block does not touch beyond such a pattern;
- it needs its own issue (a new capability or requirement, never an adjustment of text, copy or behaviour in the block's screens);
- its fix would leave a risk a person has to accept;
- its fix would contradict an explicit acceptance criterion of the issue: a **Doubt**, not a Follow-up. Code contradicting a criterion or plan decision the issue does not ask to change is fixable in code.

Nothing else keeps a finding out: a bug in a contract the block touches or calls, behaviour or copy in its screens, a "pre-existing" gap are fixable. A cheaply reversible choice nobody took is yours, a Decision. Contested evidence is settled by a stated-breadth search.

**Guardrails are fixable.** A guardrail against the defect's return (lint or GritQL rule, CI check, harness rule or hook, codemod) of size S or M, whose fix only adds it and fixes its violations (others' only by a mechanical pattern), is fixable; one that changes other features beyond that is L.

**Harness issues.** In a block whose environments do not include `harness`, a finding whose fix or guardrail targets a harness source, of any size, never enters a fix list or this run's pull request: it is a **harness issue**. Reuse the {{project:tracker.name}} issue of team {{project:tracker.team}} titled exactly `[{{project:tracker.labels.harness}}] <proposed check>` ({{project:tracker.find}}), else create it (`{{project:tracker.create}}`) with that title, label `{{project:tracker.labels.harness}}`, the finding, its evidence and size.
{{project-if:tracker.project}} Create it in project `{{project:tracker.project}}`.
Keep identifier, title, URL and created/reused for step 10 (`deliver-pr` › Pull request links it); a resumed run rebuilds the list from the review reports by the same title search. With no tracker connector it is a Follow-up marked as a harness issue, titled `[{{project:tracker.labels.harness}}] …`, for a person to open as the issue. Tooling outside the harness sources keeps the rules above; a harness block fixes its own harness sources.

**One loop.** A block runs fix rounds (`fixRounds`) until the panel approves, wherever they come from: this step, or a change after approval (`{{modes-dir}}/leader/deliver.md` › 12).
- **Design pack.** With a design pack, round 1 launches every group `design-reviewer` and a re-review only the groups that qualify (`{{modes-dir}}/leader/panel.md` › Re-review): a missing report of a launched group is covered by `{{modes-dir}}/leader/panel.md` › Relaunch (a second failure ends the round unapproved and the result names the failed agent), and a missing capture is its CRITICAL `Design` finding, so the verdict is already `CHANGES_REQUESTED`. Fidelity is never reassigned to `reviewer`, and a design review without captures is never accepted as good.
- `APPROVED` with an empty fix list → step 10.
- `APPROVED` with a non-empty fix list (WARNINGs only: `APPROVED` leaves no CRITICAL) → one fix round (below) whose step 4 re-review does not run, then step 10: its step 3 commit is the last commit the approved panel covered (the review line's `<sha>`; under `--no-pr` the `reviewed` line), and the round counts toward `fixRounds`.
- `CHANGES_REQUESTED` with a non-empty fix list → a fix round (below), then its re-review classified here again.
- `CHANGES_REQUESTED` with an empty fix list (all out of hand) → step 10 with the Follow-ups, not `APPROVED`.
- **Stall.** Each `CHANGES_REQUESTED` re-review compares its `critical=` (its `round <R> findings` line) with the previous round's; two consecutive ones that do not lower it end the loop (an `APPROVED` re-review ends the loop per the bullets above and resets the count) (9→9→9 stops, 1→1→1 stops, 5→6→4 continues: a lowering re-review resets the count). On stop, no further round and no question: each fixable finding left open is a Decision `Not fixed (stalled): file:line — one line` (a stall never creates a {{project:reports.sections.follow_ups}} entry), `end stalled` is written, and step 10 takes the last verdict with the unapproved-end notice (reason «no converge»). A person's request to keep fixing («sigue») continues the same loop and resets the count to zero.
- **Reopened twice.** Each id on finalize's `Reopened twice:` line is not patched again in the next fix round. If the issue does not fix the approach for that part, pick another approach under the fixable rule, record it as a Decision, and carry it in that fix list item. If the issue fixes the approach, do not change it: the finding becomes a single `what-change` Doubt and the Needs decision rule below applies unchanged.
- **Needs decision.** After any `CHANGES_REQUESTED` round (round 1 included), when every open CRITICAL is a Doubt (step 9's last hard signal, or a `what-change` design deviation), the loop stops in that round, with no question. When the fix list holds fixable findings, one fix round (› Fix round, steps 1–3) runs first and its step 4 re-review does not run; it counts toward `fixRounds` and leaves the stall count untouched. `end needs-decision` is written, and step 10 takes the last verdict with the unapproved-end notice (reason «falta una decisión») and the blocking Doubts first; the delivery is the unapproved block's draft PR. A person's answer to the Doubts in the session (e.g. «1a, 2b») continues the same loop, as «sigue» does: each answer becomes a Decision, the findings tied to it are reclassified, the stall count resets to zero, and the `<snapshot>` of its re-review is `git rev-list -1 --first-parent --before=<the last round's end time in the metrics file> HEAD`, so it covers the fix made before the stop; the fix round that follows the answer fixes the same round N and names its batch `fix{N}b` (reports `impl_none_fix{N}b…`, `tests_none_fix{N}b…`; its final-run `K` continues after the first fix round's; its step 3 fix-tests batch is named `fix{N}b-tests`, the first round's staying `fix{N}-tests`), and its re-review N+1 gets the fix and fix-tests reports of both rounds; Doubts left unanswered stay Doubts, and when every CRITICAL still depends on them the loop stops again. Doubt CRITICALs mixed with fixable CRITICALs: the loop continues and the stall rule is unchanged.

Every way to step 10 passes step 9.6 when it applies and appends `verdict <verdict>`, `end approved` (`APPROVED`), `end stalled` (stall), `end needs-decision` (needs decision) or `end early` (`CHANGES_REQUESTED` with an empty fix list, a failed relaunch), and `review end` in one Bash append (step 1); an unapproved end surfaces every review report, and step 10 lists every unresolved finding.

### Fix round

1. **Snapshot.** Right before launching the fix batches, run `git stash create`; its SHA, or `HEAD` when it prints nothing, is `<snapshot>`.
2. **Fix batches** (Fix Template; N = the round fixed), each keeping its `F<n>`: findings on test files or test support go to a `test-writer`, the rest to an `implementer`.
   - **Agent reuse** under `{{modes-dir}}/leader/implement.md` › Agent reuse and › Context cap: the entry's agent in round 1 when the block has one entry in that environment, later the agent of that kind and environment that ran the previous fix batch. A new agent only when none ran, the continuation fails, the session was resumed, or several of that kind run in parallel for one environment.
   - **Design findings.** A `Design` finding goes to the implementer (production code), never by its file's path, which is a capture under the test-writer's `{{project:tests.ui_evidence_dir}}`; its fix prompt carries the capture path (its `file`) and the artboard path (from its claim and rule) as images to look at. The prompt says `UI batch` and names the paths of the latest design report of each group (`Glob` `.agent-runs/review_{change}_r*_design_{env}[-g{k}].md`, the highest round); the implementer runs the evidence spec of those screens and compares per the UI mode (`{{modes-dir}}/implementer/ui.md`) before `done`: each finding's capture with its artboard, plus every capture whose sha256 changed against those reports; the test-writer gets a `Design` finding only for a missing capture (it must produce it: a capture, no assertion) or a spec that has to change for it. Never hand a `Design` finding to the test-writer to pin it with a test, and a Decision that settles one (a width, a truncation, a size) goes into the implementer's fix list item, never into a test as a threshold. Evidence runs of one app never run concurrently: when a round has both in one environment, the test-writer runs first, then the implementer.
   - **Risk.** Step 4's signals.
   - **Repro first.** When a code finding carries a `repro`, the test-writer runs first and reports each repro `fails` or `passes` (read them in its report). `fails` → the implementer fixes it. `passes` → refuted: the test stays as a pin and the finding leaves the implementer's list; no implementer batch when all are refuted. `not run — the round's verification runs it` (an integration or e2e repro) → the finding stays on the implementer's list and the repro stays as a pin that step 3 of this round runs. Otherwise both run in parallel in one message.
   - **UI evidence.** Each `Needs UI evidence: <id> — <state>` an implementer fix block's `Problems` line names goes to the round's test-writer of that environment before step 3.
   - **Handed on.** A fix report's `Handed on:` hits go to the re-review as Known gaps.
   - **Failure.** A fix agent that left no report, left it in progress or replied outside its grammar failed: `panel.md` › Relaunch. A `blocked` that names a missing input is relaunched once with the input supplied (`panel.md` › Relaunch); one that names a code defect launches an implementer batch in the same round and is no relaunch (a `risk: normal` implementer `blocked` on a shared or public contract change is relaunched as `risk: high`).
3. **Verify and commit.** Re-run step 7.5 scoped to the fix's environments. When it passes and the block created or changed files of a kind of the `test-kinds` table whose `In session` is no, or the `test-impact` skill maps the fix's `Files` to files of such a kind that is not a UI kind (a kind whose `UI` column in the `test-kinds` table of `{{modes-dir}}/leader/deliver.md` › 13a is yes), in the environments whose paths the fix's `Files` touch (a fix touching the shared environment's paths: every consumer environment), launch ONE `verify-runner` in final-run mode (`.agent-factory/core/roles/verify-runner.md` › Final run) with exactly those files per kind plus the files of the non-UI kinds the `test-impact` skill maps to the fix's `Files` (its per-suite cap; no impacted areas of the UI kinds, which stay in 13a), report `.agent-runs/verify_{change}_r{N}_final{K}.md` (`K` = 1, then 2 for the re-run). A failure launches one fix-tests batch in the same round (owner per `{{modes-dir}}/leader/verify.md` › On FAIL, Fix-Tests Template, `{batch}` = `fix{N}-tests`, or `fix{N}b-tests` in the fix round `fix{N}b` after a needs-decision answer), committed at its own commit point, then re-runs only the failed files (`K`+1); still red, it goes to step 4 as a Known gap and 13a runs it again. This run counts neither toward `verificationFailures` nor a step 7.5 run's retry, and a `not run` (environment) does not block the round. Then commit the round at a commit point (`{{modes-dir}}/leader/implement.md` › c2).
4. **Re-review**, round N+1, per `panel.md` › Re-review with this `<snapshot>`, reusing step 7.8's blast radius.

## 9.6. Revert-planner (only when the block adds or modifies migration folders)

The `revert-planner` grades the block's migrations 🟢 / 🟡 / 🔴 (defined only in the `{{project:migrations.skill}}` skill's rollback classes) and writes the {{project:reports.language_name}} `{{project:reports.sections.rollback}}` section of the final result and the pull request body.

- **Detection.** Base `origin/<base branch>` (a stacked pull request: the blocker's branch), merge-base `git merge-base <base> HEAD`. Folders: `git diff --name-only --no-renames --diff-filter=AMD <merge-base>...HEAD -- {{project:migrations.folder}}` plus every path of `git status --short --no-renames -- {{project:migrations.folder}}`, reduced to `{{project:migrations.folder}}<folder>/` (`{{project:migrations.lock_file}}` is none). A folder present at the merge-base (`git ls-tree <merge-base> {{project:migrations.folder}}`) is **modified after merge**, edited, deleted or renamed away alike: always 🔴. Any other folder still in the tree is **added**; one only deleted again is dropped. Both lists empty → no planner, no section.
- **When.** After the review loop, on `APPROVED` and on every early or unapproved end when a pull request will be opened. A later round touching a migration folder recomputes the lists: non-empty → relaunch, its section replaces the old one; empty → delete `revert_{change}.md` and the section; a round touching none relaunches nothing.
- **Informative only.** One `revert-planner` (Revert-Planner Template): it never blocks the run or the merge, a 🔴 starts no fix round, and it never changes the verdict or becomes a question.
- **Failure.** No report after its one relaunch (`panel.md` › Relaunch) → the Decision `{{project:reports.sections.rollback}}: {{project:reports.not_assessed}}`, then step 10; the verdict stays as it is.

## Templates

Each template lists only what varies; the receiving role's body and mode hold the rest.

### Fix Template

`subagent_type: 'implementer'` or `'test-writer'`
- The test-writer only: `Mode: fix round`
- The `Digest: <path>` line of the digest file re-scoped to the fix list (`plan.md` › Fix batch digest), with the fix's `## Skills` and doc-section pointers; a continued agent, only its changed sections, inline
- Task id and title, and the change or standalone line, as in the Implementer Template
- The implementer's, for a UI environment whose digest has `## Design reference`: the words `UI batch` and the paths of the latest design report of each group (`Glob` `.agent-runs/review_{change}_r*_design_{env}[-g{k}].md`, the highest round)
- The fix list by reference: each item's id, severity and `repro`, and the path of `review_{change}.md`, never the findings' text; the implementer's without the repro-refuted ids
- The test-writer only: the round's `Needs UI evidence: <id> — <state>` items
- `risk: normal` or `risk: high`, and on `risk: high` its intent path (Replies › Report names, `{batch}` = `fix{N}`, or `fix{N}b` after a needs-decision answer)
- Its report path (Replies › Report names, `{batch}` = `fix{N}`, or `fix{N}b` after a needs-decision answer)

### Revert-Planner Template

`subagent_type: 'revert-planner'`
- The `Digest: <path>` line of a digest file of the environment holding `{{project:migrations.folder}}`, `## Intent` included, and, in the prompt, its `## Skills` listing every assess batch skill of `.agent-factory/core/roles.yaml`:
  {{batch-skills:revert-planner.assess}}
- The base ref and its merge-base SHA
- The added folders and the folders modified after merge, each list or `{{project:reports.none}}`
- Its report path `.agent-runs/revert_{change}.md`
