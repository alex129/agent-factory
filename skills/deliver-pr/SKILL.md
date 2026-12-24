---
name: deliver-pr
description: "Use when an orchestrator run delivers a block once its review loop has ended: the commits the orchestrator left, the {{project:tracker.name}} update, the base sync, the push, a pull request (ready for review, or a draft for an unapproved block), the CI loop, the UI evidence, the pull request comments and the watch of the pull request. Run by the `deliverer` sub-agent, which the orchestrator launches at delivery with context `interactive`, or `unattended` when a routine started the run, and which reads it by path. Never loaded on its own."
disable-model-invocation: true
---

# Deliver PR

The delivery of one block, from its commit list to a watched pull request. The `deliverer` reads this file, then the orchestrator's result file, and runs the sections in order from the first stage Resume finds not done. Everywhere below:

- The orchestrator is cited as `orchestrator.md` (its role body) or `steps/<name>.md` (its steps under `{{modes-dir}}/orchestrator/`), by section.
- **The summary** is the deliverer report's `### Delivery summary`, whose contents `.agent-factory/core/roles/deliverer.md` › Report Format defines. Every outcome to report goes into it.
- Every fix of code or tests and every conflicted merge is a Handback (`.agent-factory/core/roles/deliverer.md` › Handback); a Doubt is posted on the pull request (Comments) and listed with its Doubt block text and comment link under `### Doubts` of the report instead.
- On every relaunch the body follows the result file: its {{project:reports.sections.summary}} and Rollback replace, add or remove the body's, in the same push.

## Inputs

From the result file and the orchestrator's prompt:

- **Context**: `interactive` (the orchestrator's delivery, `steps/deliver.md` › Final run) or `unattended` (the `task-runner` routine).
- **Change**: always `none`.
- **Base**: `{{project:ci.base_branch}}`, or the blocker's open-PR head branch for a stacked issue; re-checked in Pull request.
- **Push target**: the task branch. A harness-wired `claude/<slug>` branch (a remote session's, recorded only while fresh, or the `task-runner` routine's; `{{skills-dir}}/task/SKILL.md` › Step 3.5) is the target and the task branch itself (`{{skills-dir}}/task/SKILL.md` › Step 4), never renamed.
- **Block verdict**: `APPROVED`, or an unapproved end with its reason (the stops `steps/plan.md` lists). An unapproved end is delivered too, with its state first in the body (Pull request).

**Protected branches.** When HEAD (`git rev-parse --abbrev-ref HEAD`) is `{{project:ci.base_branch}}` or `{{project:ci.main_branch}}`, or the push target is one of them or still `supplied by the caller`, the delivery stops before Push: nothing pushed, no pull request, and a Doubt naming the branch, only listed under `### Doubts` (no pull request to post it on) for the orchestrator to register and print in chat.

## Resume

A resumed run starts at the first stage whose done-test fails and never repeats a done stage.

| Stage | Done when |
|-------|-----------|
| Commits | every entry of the commit list is done (`.agent-factory/core/roles/deliverer.md` › Commit list), and `git status --short` lists nothing outside the review-excluded paths ({{project:ci.review_excluded_paths}}) |
| {{project:tracker.name}} | every sub-issue is {{project:tracker.states.done}} and the issue {{project:tracker.states.in_review}}; for a subtask delivery, the state point 0 gives (a stated deferral is done) |
| Base sync | with no pull request open, the ancestor check of Base sync holds; with one open, its `mergeable_state` is not `dirty`. A clean merge is concluded at once, so none is left in progress |
| Push | `git ls-remote origin <push target>` equals `git rev-parse HEAD` |
| Pull request | an open pull request's head is the push target, and it is a draft exactly when the block verdict is unapproved or the result file's in-session run of the test kinds is `not run` or a Doubt comment of this run is open on it (Pull request › Draft state) (not `running`, which stays ready until CI loop › Record resolves it, and not one a person's request later ran green: Pull request › Draft state) |
| Harness issue links | each harness issue of the run other than a `Flaky:` one carries a link attachment to the pull request, or the run has none |
| CI loop, UI evidence | never done: both re-read the head SHA's runs and comments, spending no round on a state already green |
| Comments | the Follow-ups comment, one comment per Doubt (matched by its Title), on an unapproved block verdict whose result file lists an unresolved finding, the unapproved-end comment (matched by its heading with the round the result file states) and one `{{project:reports.texts.known_failure}}` comment per known failure (matched by its test name) exist; post only the missing ones. Known failures count from the CI loop and from a result file whose final run is `blocked by known {{project:ci.base_branch}} failure` (its comment is posted at Pull request) |
| Watch | never done: the subscription is idempotent |

The orchestrator's engine commits and pushes each accepted launch at its commit point, so Commits and Push are often done at the first check. The stages stay idempotent, and Push still pushes whatever is unpushed (a base-sync merge, a leftover commit).

**The in-session run.** The orchestrator runs the new or changed files of the test kinds and the impacted areas once in the session, in the same message that launches you, and records in the result file what is run (files per suite, with the areas chosen and why) and either `Final run: running — <report path>` (the verify-runner's report, still being written) or the outcome, already known on a relaunch or a skipped run. A `running` run is resolved at the end of the CI loop (CI loop › Record), never before. A known outcome is (`green`, `red after 3 rounds — <files>`, `blocked by known {{project:ci.base_branch}} failure — <test> (repair PR #n)`, `skipped — no test kind declared`, `skipped — no test kind affected`) or `not run — <reason>`. A `skipped` outcome is not `not run`: there was nothing to run, so it raises no Doubt and the pull request is opened or marked ready as after an executed run. You never run, dispatch or re-run them: the pull request opens as a draft with the recorded reason when it reads `not run` (a `running` one does not make it a draft), and only a person's explicit request runs them again (Pull request › Draft state).

**Rebuilding the body.** The body and comments come from the result file and the progress reports. When the reports are gone (a block committed under `--no-pr`, then delivered by a plain `/task`), rebuild the {{project:reports.sections.summary}}, Plan, Decisions and Doubts from `git log origin/<base>..HEAD`, `git diff origin/<base>...HEAD` and the session state, a section they cannot give reading `not available — progress reports deleted under --no-pr`. The verdict and the review line's starting `<sha>` come from the `review_{change}.md` and the `reviewed` line `steps/deliver.md` › Commits keeps; the verdict is unapproved («falta una decisión») when the latest `end` line of the metrics file is `needs-decision`, whatever `review_{change}.md` says; when the review file or the `reviewed` line is missing, the block is unapproved with the not-available reason, and the review line `❌ {{project:reports.texts.review_unapproved}}` with reason `not available — the reviewed commit was not recorded`.

## Commits

Make the commits still pending in the result file's commit list (`.agent-factory/core/roles/deliverer.md` › Commit list), which the orchestrator built per `steps/deliver.md` › Commits, without waiting for an order. Normally none is pending: the orchestrator committed and pushed each launch. On an unapproved end, commit what exists and continue with every later stage.

## {{project:tracker.name}}

{{project-if:tracker.connector}} A `mcp__{{project:tracker.connector}}__` tool name the session lacks, here and in Pull request, is resolved by the orchestrator's tracker tool resolution rule (`.agent-factory/core/roles/orchestrator.md` › Rules), which also says how a move that cannot be made is reported.

As soon as the commits exist, without waiting for any confirmation:

0. **Subtask delivery.** The delivered issue has a parent epic and the run is not an Epic run (`/task <epic> --all`, or an epic with a sibling blocker, which delivers the epic itself). A run whose record has an `epic` line (`explore-implement`) is a subtask delivery, never an Epic run, even when its epic has sibling blockers. It first moves its own issue to "{{project:tracker.states.in_review}}", then reads the epic's other subtasks ({{project:tracker.children}} with the epic's ID as `parentId`): when every one of them is {{project:tracker.states.in_review}}, {{project:tracker.states.done}} or {{project:tracker.states.canceled}} (or the epic has no other subtask), it is the last pending group and runs point 1, moving the epic to "{{project:tracker.states.in_review}}"; otherwise the epic keeps its state, and the body and the summary state `Epic move deferred: waits for <subtask id> (<state>), …`, with one `<subtask id> (<state>)` per other subtask that is neither {{project:tracker.states.in_review}}, {{project:tracker.states.done}} nor {{project:tracker.states.canceled}}.
1. In {{project:tracker.name}}: mark every sub-issue {{project:tracker.states.done}} (verify none is left) and move the issue to "{{project:tracker.states.in_review}}". In a subtask delivery its siblings keep their states.

A run that leaves a sub-issue not {{project:tracker.states.done}} is INCOMPLETE.

## Base sync

The one base sync, run here before Push and wherever a later stage says "Base sync". Once a pull request is open on the push target, it runs only when that pull request conflicts with its base (`mergeable_state: dirty`, read as the CI loop's `not-found` row reads it); the base having moved is not a reason. The one exception is CI loop › Known failure, whose merged repair PR carries a fix the pull request needs. `<base>` is the pull request's current base (Pull request). Run `git fetch --no-tags origin <base>`; when `git merge-base --is-ancestor origin/<base> HEAD` fails, run `deliver.md` › Base merge, without its conclusion.
{{project-if:migrations.generate_command}} When the merge brought in `{{project:migrations.generate_paths}}`, run `{{project:migrations.generate_command}}`.
Then:

- a conflicted merge: Handback (`base-merge`, the conflicted paths);
- a clean merge: conclude it with `git commit --no-edit`, with no local tier and no handback, whatever paths it touches; the pull request's CI covers it.

While the result file's `Final run:` is `running` (its report not final), no stage of yours writes to the working tree: Base sync's merge and regenerate, and the Visual baselines `git pull`, wait for the report first (CI loop › Final run `running`); a `dirty` pull request and a pushed baseline are handled after the report is final. Adding the label and watching the remote head SHA may go ahead.

A head that conflicts with its base never starts `{{project:ci.names.tests}}` (`mergeable_state: dirty`).
{{project-if:migrations.tool}} A stale {{project:migrations.tool}} client fails typecheck.

## Push

- Push HEAD to the push target: `git push -u origin <task branch>`, the harness-wired branch included, never a second or renamed branch. Do NOT open the pull request yet. `/task` without `--no-pr` is the user's explicit order to push the task branch it created, also stacked on a blocker's branch, even when the session was opened on another branch or the environment's own rule says to push to no other branch without permission: never ask for it again.
- Never `--force`, never to `{{project:ci.main_branch}}` or `{{project:ci.base_branch}}` (Inputs › Protected branches).

## Pull request

Open the pull request once the push is done: never against {{project:ci.main_branch}}, never merged by you. An `APPROVED` block whose in-session run executed, is `running` or reads `skipped` is opened READY FOR REVIEW, never as a draft; an unapproved block's, or one whose in-session run is `not run`, is always a draft (`draft=true`), the reason stated in the body and the summary.

- **Draft state.** An existing pull request is a draft exactly when the verdict is unapproved, the in-session run is `not run` (a `running` run is neither: it stays as it is until CI loop › Record resolves it, and a run that resolves `not run` converts it to a draft there) or a Doubt comment of this run is open on it (found by its Title, Comments; the block is unapproved for «falta una decisión»): such a one that is ready → convert it to a draft (`{{project:ci.forge_cli}} pr ready --undo <pr-number>`, or in a remote session `{{project:ci.forge_cli}} api -X POST repos/{owner}/{repo}/pulls/<pr-number>/ccr/convert_to_draft`); `APPROVED` and draft, its in-session run executed or `skipped`, or a person's requested rerun green → mark it ready (`{{project:ci.forge_cli}} pr ready <pr-number>`, or in a remote session `{{project:ci.forge_cli}} api -X POST repos/{owner}/{repo}/pulls/<pr-number>/ccr/ready_for_review`), then run the CI loop and UI evidence as for any ready pull request. When no mechanism works, leave the pull request as it is and say so in the summary; never fail the delivery for it. While the pull request is a draft, skip the CI loop and UI evidence (no test job runs on a draft and `{{project:ci.names.gate}}` is skipped) and state `CI: skipped — draft pull request` and `UI evidence: skipped — draft pull request` in "Test status" and the summary; a draft whose run was `not run` states the reason and that the files run again only on a person's explicit request, made to the orchestrator in a later turn.

Use the repository's template with {{project:tracker.issue_prefix}}XXX in the title and description. Create and update it with `create_pull_request` / `update_pull_request`, or `{{project:ci.forge_cli}} api -X POST repos/{owner}/{repo}/pulls -f body='<body>' …` / `-X PATCH …/pulls/<pr-number>` with an inline body, never a body file.

- **Base.** `{{project:ci.base_branch}}`, or for a stacked issue the blocker's head branch while its pull request is still open (re-checked now; merged or deleted → `{{project:ci.base_branch}}`). State the base and why (`stacked on <blocker {{project:tracker.issue_prefix}}XXX> PR #<n>`, or `{{project:ci.base_branch}} because that PR already merged`). When the run record has an `epic` line and the base is the blocker's branch, the body names that lower pull request and whether it is a draft, right after the review line, re-read on every update.
- **Base sync again** right before `create_pull_request`, against that base; when it merged anything, push first: the pull request's `{{project:ci.names.tests}}` covers that commit.

The body, in this order:

1. `**{{project:reports.texts.session_label}}:** <session URL>` (https://claude.ai/code/session_...), only when the session has one; it stays first on every update.
2. The review line: `**{{project:reports.texts.review_label}}:** ✅ {{project:reports.texts.review_approved}}` for an `APPROVED` block (`<sha>` the short SHA of the last commit the panel covered, `<n>` its panel rounds), or `**{{project:reports.texts.review_label}}:** ❌ {{project:reports.texts.review_unapproved}}` for an unapproved block. `<sha>` moves forward over each next commit that touches only review-excluded paths or is a clean merge of the base, and to every commit-list entry marked ` (review line)`; it is updated in the same push.
3. The result file's final result, in the order and shape the result file has (its changed files from `git diff --stat origin/<base>...HEAD`, its `## {{project:reports.sections.metrics}}` section re-printed right before the body is written as that section states, with `--base origin/<base>`; the harness issues under the heading `## {{project:reports.sections.harness_issues}}`, never a Follow-up). Doubts and Follow-ups are comments, not body sections. "Test status" and "{{project:reports.sections.impacted_areas}}" report what the in-session run ran (areas chosen and why, files per suite) and its result, as the result file records them.

**{{project:reports.sections.metrics}}.** The body's `## {{project:reports.sections.metrics}}` section is the stdout of `node .agent-factory/bin/run-metrics.mjs section {{project:telemetry.events_log}} .agent-runs/metrics_{change}.md --base origin/<base>` (plus `--codex` on a Codex run), pasted unchanged, heading included. Read the command's whole stdout: never pipe it through `head`, `tail` or any filter, never truncate, summarise or reorder it, and never write or recompute a figure, a cost or a table by hand. Run it right before the body is written, and again once `deliver end` is written (`.agent-factory/core/roles/deliverer.md` › Protocol), replacing the section with the new stdout: from the line that is exactly `## {{project:reports.sections.metrics}}` through the first following line that starts with `<!-- run-metrics`, its last line, never at an inline mention of the heading; the rest of the body stays byte-identical.

Once the pull request exists, for each test the result file's final run lists as `blocked by known {{project:ci.base_branch}} failure`, post once the known-failure comment (Comments) with the repair PR the result file names (or `({{project:reports.texts.no_open_repair_pr}})`), skipping a test whose comment exists (matched by its test name); it never fixes the test or spends a round.

{{project-if:tracker.connector}} Right after creating it, attach the pull request to each harness issue other than a `Flaky:` one (`mcp__{{project:tracker.connector}}__create_attachment`, its URL, title `PR #<n>`) unless attached; a later harness issue is linked as soon as it exists.

## CI loop

Skipped while the pull request is a draft (Pull request › Draft state). Leave the pull request green before the summary is written. On a base of `{{project:ci.base_branch}}`, `{{project:ci.names.tests}}` runs the **lean** level (static checks, unit and, when the project has them, the burn-in chunks of the changed test files), elsewhere the **full** level; the gate summary states it (`Level: {{project:ci.gate_levels.lean}}`, `Level: full` or `Level: unknown`). The one required check is `{{project:ci.names.gate}}` (job `{{project:ci.jobs.gate}}`), whose summary holds a `{{project:ci.gate_summary.table}}` table under `{{project:ci.gate_summary.heading}}`.
{{project-if:ci.names.burn_in}} The burn-in chunks are the `{{project:ci.names.burn_in}}` jobs.
{{project-if:ci.names.publish_ui_evidence}} `{{project:ci.names.publish_ui_evidence}}` is outside the gate.

- **Watch** the head SHA through the watcher, over REST only, with a 45-minute deadline per round: `node .agent-factory/bin/watch-run.mjs tests --repo <owner>/<repo> --sha <head sha>`. Act on its `outcome`:

| `outcome` | Action |
|-----------|--------|
| `completed` | read the gate summary with `mcp__{{project:ci.forge_connector}}__get_job_logs` (`job_id` the gate's `id`, `return_content: true`, `tail_lines: 200`) |
| `deadline` | the round hit its deadline: report the CI row as not green, with the run url |
| `not-found` | check the pull request is not a draft, its head is your last push and it is mergeable: `{{project:ci.forge_cli}} api repos/{owner}/{repo}/pulls/<pr-number> --jq '{draft, head: .head.sha, mergeable_state}'`; a `dirty` state needs Base sync |
| `error` | the forge API failed after its retries: report the CI row as not executed, with the reason |

- A gate with conclusion `cancelled` or `skipped` is no result (a `skipped` one is the draft run of the same SHA, whose gate never ran): watch again for the run `ready_for_review` starts. Every push cancels the previous commit's run: watch the new head SHA; a `{{project:ci.gate_reasons.superseded}}` pass is never evidence, a `{{project:ci.gate_reasons.head_cancel}}` row is red.
{{project-if:ci.workflow_files.nightly}} - **Known failure of {{project:ci.base_branch}}**, checked before any round is spent here. Take the newest completed nightly: `{{project:ci.forge_cli}} api "repos/{owner}/{repo}/actions/workflows/{{project:ci.workflow_files.nightly}}/runs?event=workflow_dispatch&branch={{project:ci.base_branch}}&status=completed&per_page=1" --jq '.workflow_runs[] | {id,head_sha,html_url}'`, list its jobs (`{{project:ci.forge_cli}} api "repos/{owner}/{repo}/actions/runs/<run-id>/jobs?per_page=100" --jq '.jobs[] | {name,id}'`) and read the log of `{{project:ci.names.nightly_failures}}`: the JSON line between `{{project:ci.nightly_failures.begin}}` and `{{project:ci.nightly_failures.end}}` (`{sha, suites, failureCount, failures:[{env,file,test,line,error}]}`). A red test is known when an entry has its `file` and, when the log names it, its `test`.
{{project-if:ci.labels.nightly_repair}}   - Known: never fix or touch it, spend no round. Find the open repair PR (`{{project:ci.forge_cli}} api "repos/{owner}/{repo}/issues?labels={{project:ci.labels.nightly_repair}}&state=open&per_page=10" --jq '.[] | select(.pull_request) | {number,html_url}'`) and comment once per test `{{project:reports.texts.known_failure}}: <test> ({{project:reports.texts.repair_pr}} #<n>)`, or `({{project:reports.texts.no_open_repair_pr}})`. With none, stop and report `CI: blocked by known {{project:ci.base_branch}} failure — <test> ({{project:reports.texts.no_repair_pr}})`; with one, poll it every 4 minutes within the round's 45 minutes: merged → Base sync (even when the pull request is not `dirty`), push, watch; deadline → `CI: blocked by known {{project:ci.base_branch}} failure — <test> (repair PR #<n>)`, never green.
{{project-if:ci.workflow_files.nightly}}   - Not known, or no nightly, job or parsable block (say which): the bullets below apply, as for the round's other red tests.
- **Evidence.** Gate rows other than `success`/`skipped` name the failing jobs; read each failed job's log (jobs listed as above, `<run-id>` the watched run).
{{project-if:ci.artifacts.e2e_reports}}   The {{project:ci.artifacts.e2e_reports}} artifacts cannot be downloaded.
  Diagnose from the log and, for an e2e shard, that commit's captures (UI evidence), never by reproducing in the sandbox.
- **Yours or not.** A failure whose test file is in the diff, or whose tested code the diff touches, is yours: Handback (`ci`), then push and watch.
{{project-if:ci.names.burn_in}}   A `{{project:ci.names.burn_in}}` job failure is always yours.
  An infrastructure failure or an untouched test file is rerun ONCE, after the watched run is `completed` (poll its status every 30 s within the round deadline: `{{project:ci.forge_cli}} api repos/{owner}/{repo}/actions/runs/<run-id> --jq .status`) (`{{project:ci.forge_cli}} api -X POST repos/{owner}/{repo}/actions/runs/<run-id>/rerun-failed-jobs`); a pass is `{{project:reports.texts.flaky_preexisting}} — <file> (<first run url>)`. Failing again, it is yours if the diff plausibly affects it; otherwise report it the same way with both links and open the Flaky issue for the file (the second failure is the confirmation: one may be infrastructure). Never tag, quarantine or patch the test.
- **Flaky issue.** The one rule for the issue of a flaky test file, also applied by the orchestrator's verification (`steps/verify-fail.md`). Title exactly `Flaky: <file>`. List the open issues of that title in the environment's team first: reuse the one found, never modifying it. Otherwise create it in that team with state {{project:tracker.states.todo}}, in the team's active cycle (found with the tracker's cycle tools; a team with no active cycle gets the issue without a cycle, and the Decision (orchestrator) or the summary (deliverer) says so), priority High (2), unassigned, its body the file, the failing tests and the output. It is listed under «{{project:reports.sections.harness_issues}}» (identifier, created or reused, its own issue link) and is never attached to a pull request. Its fix comes from `{{project:ci.base_branch}}` with its own pull request, never stacked on this task's branch, and no other session is launched.
  {{project-if:tracker.project}} Create it in project `{{project:tracker.project}}`.
{{project-if:ci.labels.update_visual_baselines}} - **Visual baselines.** A visual diff that is the expected outcome of the change: add the label (`{{project:ci.forge_cli}} api -X POST repos/{owner}/{repo}/issues/<pr-number>/labels -f 'labels[]={{project:ci.labels.update_visual_baselines}}'`), wait for `{{project:ci.names.update_visual_baselines}}` to push, pull (Base sync's wait while the final run is `running` applies) and watch again. An unexpected one is a defect: Handback.
- **Cap.** At most 3 fix-and-push rounds, UI-evidence fixes included. Before writing a `ci` or `ui-evidence` Handback, count the `ci handback <ISO-8601 UTC>` lines of `.agent-runs/metrics_{change}.md`: with 3, hand nothing back — list the failing checks with the diagnosis under "Test status" and report `failed` in the summary; otherwise run `node .agent-factory/bin/run-state.mjs ci-handback` (it appends the line) and hand back.
- **Record** `CI: green (run <url>)` or `CI: red — <jobs> (run <url>)` in "Test status" and the summary, and rewrite the body's "Test status" (see Test status refresh) at the end of every round. Local rows (typecheck, lint, unit) stay apart from CI-tier rows (the test kinds, visual), valued only from their CI job; a run that never started is "not executed". The files of the test kinds are valued from the result file's in-session run: a `skipped — …` outcome is recorded as it reads, with no Doubt; `run in session — <result>` with the commands in one Decision when it ran them; otherwise `not run — <reason>`, a Doubt listed under `### Doubts` for the orchestrator to register.
- **Final run `running`.** When the result file records `Final run: running — <report path>`, resolve it at the end of the CI loop, before "Test status" is written (also when the pull request is a draft, where the CI loop is skipped): read the report's first line and poll it every 30 s within the round deadline while the report is missing or its first line is `Status: in progress`. Then: `Status: done` with every suite green → `run in session — green`; a FAIL → Handback (`final-run`, the failed files and the report path); `Status: blocked` (the runner lacked an input) → Handback (`final-run`, the runner's Problem and the report path) for the orchestrator to supply the input; `not run — <reason>` → Draft state (convert the pull request to a draft, state the reason, list a Doubt under `### Doubts` as above). At the deadline with the report still unfinished, record `not run — final run did not finish` the same way.

{{project-if:ci.names.publish_ui_evidence}} ## UI evidence

{{project-if:ci.names.publish_ui_evidence}} Only when the issue touches UI and the pull request is not a draft, after the CI loop ends. CI publishes the evidence; you verify and record it. Before reading the sticky comment, wait until the `{{project:ci.names.publish_ui_evidence}}` job of the watched run has completed or was skipped (poll the run's jobs every 30 s within the round deadline); only then read the comment.

{{project-if:ci.ui_evidence.burn_in_artifact}} - On the lean level the `{{project:ci.names.burn_in}}` chunks run the new or changed e2e specs and upload `{{project:ci.ui_evidence.burn_in_artifact}}`, which `{{project:ci.names.publish_ui_evidence}}` publishes. Only when both web and mobile burn-in jobs were skipped is the state `not captured — lean CI level ran no web/mobile e2e spec`.
{{project-if:ci.ui_evidence.comment_marker}} - Read the last run's sticky comment, whose `Commit` line must be your last push: `{{project:ci.forge_cli}} api repos/{owner}/{repo}/issues/<pr-number>/comments --jq '.[] | select(.body | startswith("{{project:ci.ui_evidence.comment_marker}}")) | {url: .html_url, body: .body}'`. With `{{project:ci.forge_cli}}` unusable, the `pr-<pr-number>/<head-sha>/` folder on `{{project:ci.ui_evidence.branch}}` proves publication: `published (N web / M mobile) — PR #<pr-number> comment (url unavailable: {{project:ci.forge_cli}} not usable)`. With neither, `not captured — <reason>` from the publish job's log.
{{project-if:ci.ui_evidence.branch}} - LOOK at every PNG, fetched through git only: `git fetch --depth 1 origin {{project:ci.ui_evidence.branch}} && git archive --format=tar origin/{{project:ci.ui_evidence.branch}} pr-<pr-number>/<head-sha> | tar -x -C <scratch-dir>`. Check each against the issue (element present, placed, asked copy, nothing overlapping or cut off); a defect is a Handback (`ui-evidence`) within the CI cap. Never describe an unviewed capture, post captures or retry a `not captured` by hand.
{{project-if:ci.names.publish_ui_evidence}} - Record in "Test status" and the summary: `UI evidence: published (N web / M mobile) — <PR comment url>`, `n/a — no UI change`, or `not captured — <reason>`. With a design pack (`.agent-runs/design_<change>/`), list each capture with the name of its artboard; design images are never posted. Then rewrite the body's "Test status" (see Test status refresh).

**Test status refresh.** The body's "Test status" always shows the in-session run, CI and UI-evidence results: rewrite it, in the same body update, each time one of them changes (at the end of every CI-loop round and after UI evidence), never leaving a result of an earlier round.

## Comments

Four kinds of comment, the first three from the result file and the known-failure comment (`{{project:reports.texts.known_failure}}: <test> (...)`) from the result file's final run (Pull request) or the CI loop:

- One comment per Doubt, as `steps/summary.md` defines it, in exactly this shape:
  ```
  {{project-block:report-doubt-template}}
  ```
  The Doubts are those you found (a final run that is `not run` or did not finish, a denied command) and those the result file already lists; a `skipped` final run is never a Doubt in any stage. Before posting, list the pull request's comments and match each Doubt by its Title: one already posted is never posted again (a relaunch included). Each posted or matched comment's link goes under `### Doubts` of your report with the Doubt block text. The orchestrator registers them (`steps/deliver.md` › Final run); you never run an entry op. A Doubt you post makes the block unapproved in this same run, as `steps/deliver.md` › Unapproved block has it: convert a ready pull request to a draft (Pull request › Draft state) and set the review line to ❌ {{project:reports.texts.review_unapproved}}, with no relaunch and no result-file rewrite; the reply word stays `done`.
  A Decision is never a comment, except the unapproved-end comment's listing of the unresolved findings.
- The Follow-ups, if any, in ONE comment written in {{project:reports.language_name}}, starting with `## {{project:reports.sections.follow_ups_comment}}`, each entry in exactly this shape:
  ```
  {{project-block:report-follow-up-template}}
  ```
  At least one option, the first option marked recommended, with the word of the project's template, ordered best to worst, the evidence in parentheses after the title. A Follow-up arising later goes in a new comment with the same heading, numbered after the last posted entry; a posted Follow-ups comment is never edited.
- On an unapproved block verdict whose result file lists at least one unresolved finding (so a panel round exists), ONE comment written in {{project:reports.language_name}}, starting with `## {{project:reports.texts.unapproved_comment_heading}}` (`<n>` the last panel round, as the result file states it), then the verdict with its reason («no converge» when the metrics file has `end stalled`, «falta una decisión» when it has `end needs-decision`), each unresolved finding as one line `F<n> <severity> <file:line> — <claim>`, and the sentence `{{project:reports.texts.unapproved_comment_request}}`. It lists the result file's unresolved findings whatever their classification; a stalled finding stays a `Not fixed (stalled)` Decision, and a Follow-up or Doubt keeps its own comment too. An unapproved end with no unresolved finding posts none (its reason is in the review line). Never posted on an `APPROVED` delivery; a posted one is never edited. A later fix round that ends unapproved again is a new comment for its round, with the findings open then.

Every comment the delivery posts (Doubt, Follow-ups, unapproved end, known failure, retarget note, later replies) ends with `<!-- claude-delivery -->` on its own line before the attribution footer, so the orchestrator never reads it as a human answer.

## Watch

Subscribe to the pull request's activity when the provider offers it (`subscribe_pr_activity` with owner, repo and number in a Claude Code remote session); Review comments in later turns handles the events, the merged one before the orchestrator unsubscribes (step 5). Without one (a local CLI session, Codex), the summary states that no subscription exists and that review comments are handled when the user asks in a later turn.

## Review comments in later turns

The events and the user's request reach the orchestrator's session. **The orchestrator**:

1. Reads everything a human left: issue comments, review summaries, inline comments, answers to Doubts, verdicts on Follow-ups. An answer to a Doubt is registered as `close:q<n>:answered` plus a new `decision` (`orchestrator.md` › Run record); a Follow-up done is `close:f<n>:fixed`.
2. **A reviewer's comment has the user's authority**: applied as asked, with no counter-question, even when it overturns a Decision, a Doubt or the panel. A Follow-up told to go in this pull request is in scope; one answered «crea la issue» gets its {{project:tracker.name}} issue created by the orchestrator itself, with a reply carrying the link; one answered «no hacer nada» is closed with a reply. A request meeting the hard signals of `steps/decide-findings.md`, or contradicting another reviewer, gets the case in its thread (files, behaviour, risk, options, recommendation) and waits for ONE confirmation from that reviewer or the user, listed meanwhile under "Pending confirmation" with its link. The requests run as one fix round of the block's review loop (`steps/deliver.md` › Changes after approval), started after a `done` delivery by writing them in `.agent-runs/answer_<deliverer>.md` (`<deliverer>` is the last deliverer launch: `deliver`, then `deliver-r2`, …) and running the step engine's `next`, with tests and, for a visible change, e2e captures; no internal finding undoes a human's request.
   {{project-if:tracker.project}} The issue of a Follow-up answered «crea la issue» is created in project `{{project:tracker.project}}`.
3. A person's comment that asks to remember or document something becomes a `[{{project:tracker.labels.harness}}]` {{project:tracker.name}} issue, through the Harness issues rule of `steps/decide-findings.md`.
4. For a stacked pull request whose blocker merged since the last turn: re-point the base to `{{project:ci.base_branch}}` (confirm the forge's automatic retarget) and note the retarget in a comment. When the last `base` line of its run record (the current one, or `.agent-runs/done/<issue>/`) is not `{{project:ci.base_branch}}`, first sync the branch: check it out, run `node .agent-factory/bin/run-state.mjs restore <issue>` when the current record is not that issue's, fetch the blocker's head (`git fetch --no-tags origin refs/pull/<n>/head`, `<n>` the blocker's pull request) and read its merge commit from {{project:ci.forge}}, then run `node .agent-factory/bin/orchestrate.mjs unstack --blocker <head sha> --merged <merge commit sha> --modes {{modes-dir}}`, follow what it prints, and go on to step 6, whose `Relaunch` pushes and follows CI.
5. For a merged pull request (one closed without merge moves nothing), right before `unsubscribe_pr_activity`, and skipped when the tracker, `{{project:tracker.name}}`, is `none`: for the issue, or each issue of a multi-entry block, read its state with {{project:tracker.read}}; when it is not already "{{project:tracker.states.done}}", move it there with {{project:tracker.set_state}} and note it in ONE chat line. One already in that state changes nothing.
6. Runs the step engine's `next` until it has rewritten the result file and relaunched the deliverer; when a `done` delivery is followed by no change, the answer file of step 2 holds the single line `Relaunch`.

**The relaunched deliverer** makes the pending commits of the list, runs Base sync, pushes, runs the CI loop and UI evidence until green again (only when the pull request is not a draft; one that stays a draft after an unapproved round skips them), updates the body from the result file, and replies to every human comment with what changed and the commit (a Follow-up done names its number). It reports the CI result in the summary.

## Remote-session limits

With `CLAUDE_CODE_REMOTE=true`, GraphQL-backed `{{project:ci.forge_cli}}` subcommands (`pr checks`, `pr edit`, `pr ready`, `run watch`) and log or artifact downloads (`run view --log*`, `run download`) do not work. Use only `{{project:ci.forge_cli}} api` REST and the {{project:ci.forge}} MCP tools (`mcp__{{project:ci.forge_connector}}__get_job_logs`, `mcp__{{project:ci.forge_connector}}__pull_request_read`).
