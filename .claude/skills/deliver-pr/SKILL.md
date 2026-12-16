---
name: deliver-pr
description: "Use when a leader run delivers a block once its review loop has ended: the commits the leader left, the Linear update, the base sync, the push, a pull request (ready for review, or a draft for an unapproved block), the CI loop, the UI evidence, the pull request comments and the watch of the pull request. Run by the `deliverer` sub-agent, which the leader launches at delivery with context `interactive`, or `unattended` when a routine started the run, and which reads it by path. Never loaded on its own."
disable-model-invocation: true
---

# Deliver PR

The delivery of one block, from its commit list to a watched pull request. The `deliverer` reads this file, then the leader's result file, and runs the sections in order from the first stage Resume finds not done. Everywhere below:

- The leader is cited as `leader.md` (its role body) or `deliver.md`, `review.md`, `verify.md` (its modules under `.claude/agent-modes/leader/`), by section.
- **The summary** is the deliverer report's `### Delivery summary`, whose contents `.agent-factory/core/roles/deliverer.md` › Report Format defines. Every outcome to report goes into it.
- Every fix of code or tests and every conflicted merge is a Handback (`.agent-factory/core/roles/deliverer.md` › Handback).
- On every relaunch the body follows the result file: its Summary and Rollback replace, add or remove the body's, in the same push.

## Inputs

From the result file and the leader's prompt:

- **Context**: `interactive` (the leader's Delivery, `deliver.md` › Delivery) or `unattended` (the `task-runner` routine).
- **Change**: always `none`.
- **Base**: `main`, or the blocker's open-PR head branch for a stacked issue; re-checked in Pull request.
- **Push target**: the task branch. A harness-wired `claude/<slug>` branch (a remote session's, recorded only while fresh, or the `task-runner` routine's; `.claude/skills/task/SKILL.md` › Step 3.5) is the target and the task branch itself (`.claude/skills/task/SKILL.md` › Step 4), never renamed.
- **Block verdict**: `APPROVED`, or an unapproved end with its reason (the stops `leader.md` › Orchestration Protocol › Present and record the plan lists). An unapproved end is delivered too, with its state first in the body (Pull request).

**Protected branches.** When HEAD (`git rev-parse --abbrev-ref HEAD`) is `main` or `main`, or the push target is one of them or still `supplied by the caller`, the delivery stops before Push: nothing pushed, no pull request, a Doubt naming the branch in the summary.

## Resume

A resumed run starts at the first stage whose done-test fails and never repeats a done stage.

| Stage | Done when |
|-------|-----------|
| Commits | every entry of the commit list is done (`.agent-factory/core/roles/deliverer.md` › Commit list), and `git status --short` lists nothing outside the review-excluded paths (package.json) |
| Linear | every sub-issue is Done and the issue In Review; for a subtask delivery, the state point 0 gives (a stated deferral is done) |
| Base sync | with no pull request open, the ancestor check of Base sync holds; with one open, its `mergeable_state` is not `dirty`. A clean merge is concluded at once, so none is left in progress |
| Push | `git ls-remote origin <push target>` equals `git rev-parse HEAD` |
| Pull request | an open pull request's head is the push target, and it is a draft exactly when the block verdict is unapproved or the result file's in-session integration/e2e run is `not run` (not `running`, which stays ready until CI loop › Record resolves it, and not one a person's request later ran green: Pull request › Draft state) |
| Harness issue links | each harness issue of the run other than a `Flaky:` one carries a link attachment to the pull request, or the run has none |
| CI loop, UI evidence | never done: both re-read the head SHA's runs and comments, spending no round on a state already green |
| Comments | the Follow-ups comment, one comment per Doubt (matched by its Title), on an unapproved block verdict whose result file lists an unresolved finding, the unapproved-end comment (matched by its heading with the round the result file states) and one `Blocked by a known failure of the base branch` comment per known failure (matched by its test name) exist; post only the missing ones. Known failures count from the CI loop and from a result file whose final run is `blocked by known main failure` (its comment is posted at Pull request) |
| Watch | never done: the subscription is idempotent |

The leader commits and pushes each accepted batch (`.claude/agent-modes/leader/implement.md` › c2 Commit point), so Commits and Push are often done at the first check. The stages stay idempotent, and Push still pushes whatever is unpushed (a base-sync merge, a leftover commit).

**The in-session run.** The leader runs the new or changed integration and e2e files and the impacted areas once in the session, in the same message that launches you, and records in the result file what is run (files per suite, with the areas chosen and why) and either `Final run: running — <report path>` (the verify-runner's report, still being written) or the outcome, already known on a relaunch or a skipped run. A `running` run is resolved at the end of the CI loop (CI loop › Record), never before. A known outcome is (`green`, `red after 3 rounds — <files>`, `blocked by known main failure — <test> (repair PR #n)`, `skipped — no integration/e2e files changed or impacted`) or `not run — <reason>`. You never run, dispatch or re-run them: the pull request opens as a draft with the recorded reason when it reads `not run` (a `running` one does not make it a draft), and only a person's explicit request runs them again (Pull request › Draft state).

**Rebuilding the body.** The body and comments come from the result file and the progress reports. When the reports are gone (a block committed under `--no-pr`, then delivered by a plain `/task`), rebuild the Summary, Plan, Decisions and Doubts from `git log origin/<base>..HEAD`, `git diff origin/<base>...HEAD` and the session state, a section they cannot give reading `not available — progress reports deleted under --no-pr`. The verdict and the review line's starting `<sha>` come from the `review_{change}.md` and the `reviewed` line `deliver.md` › Commit phase (e) keeps; without them, the block is unapproved with that reason, and the review line `❌ Not approved — <reason>` with reason `not available — the reviewed commit was not recorded`.

## Commits

Make the commits still pending in the result file's commit list (`.agent-factory/core/roles/deliverer.md` › Commit list), which the leader built per `deliver.md` › Commit phase, without waiting for an order. Normally none is pending: the leader committed and pushed each batch (`.claude/agent-modes/leader/implement.md` › c2 Commit point). On an unapproved end, commit what exists and continue with every later stage.

## Linear

As soon as the commits exist, without waiting for any confirmation:

0. **Subtask delivery.** The delivered issue has a parent epic and the run is not an Epic run (`/task <epic> --all`, or an epic with a sibling blocker, which delivers the epic itself). It first moves its own issue to "In Review", then reads the epic's other subtasks (`mcp__Linear__list_issues` with the epic's ID as `parentId`): when every one of them is In Review, Done or Canceled (or the epic has no other subtask), it is the last pending group and runs point 1, moving the epic to "In Review"; otherwise the epic keeps its state, and the body and the summary state `Epic move deferred: waits for <subtask id> (<state>), …`, with one `<subtask id> (<state>)` per other subtask that is neither In Review, Done nor Canceled.
1. In Linear: mark every sub-issue Done (verify none is left) and move the issue to "In Review". In a subtask delivery its siblings keep their states.

A run that leaves a sub-issue not Done is INCOMPLETE.

## Base sync

The one base sync, run here before Push and wherever a later stage says "Base sync". Once a pull request is open on the push target, it runs only when that pull request conflicts with its base (`mergeable_state: dirty`, read as the CI loop's `not-found` row reads it); the base having moved is not a reason. The one exception is CI loop › Known failure, whose merged repair PR carries a fix the pull request needs. `<base>` is the pull request's current base (Pull request). Run `git fetch --no-tags origin <base>`; when `git merge-base --is-ancestor origin/<base> HEAD` fails, run `deliver.md` › Base merge, without its conclusion. When the merge brought in `none`, run `none`. Then:

- a conflicted merge: Handback (`base-merge`, the conflicted paths);
- a clean merge: conclude it with `git commit --no-edit`, with no local tier and no handback, whatever paths it touches; the pull request's CI covers it.

While the result file's `Final run:` is `running` (its report not final), no stage of yours writes to the working tree: Base sync's merge and regenerate, and the Visual baselines `git pull`, wait for the report first (CI loop › Final run `running`); a `dirty` pull request and a pushed baseline are handled after the report is final. Adding the label and watching the remote head SHA may go ahead.

A head that conflicts with its base never starts `Tests` (`mergeable_state: dirty`), and a stale none client fails typecheck.

## Push

- Push HEAD to the push target: `git push -u origin <task branch>`, the harness-wired branch included, never a second or renamed branch. Do NOT open the pull request yet. `/task` without `--no-pr` is the user's explicit order to push the task branch it created, also stacked on a blocker's branch, even when the session was opened on another branch or the environment's own rule says to push to no other branch without permission: never ask for it again.
- Never `--force`, never to `main` or `main` (Inputs › Protected branches).

## Pull request

Open the pull request once the push is done: never against main, never merged by you. An `APPROVED` block whose in-session run executed or is `running` is opened READY FOR REVIEW, never as a draft; an unapproved block's, or one whose in-session run is `not run`, is always a draft (`draft=true`), the reason stated in the body and the summary.

- **Draft state.** An existing pull request is a draft exactly when the verdict is unapproved or the in-session run is `not run` (a `running` run is neither: it stays as it is until CI loop › Record resolves it, and a run that resolves `not run` converts it to a draft there): such a one that is ready → convert it to a draft (`gh pr ready --undo <pr-number>`, or in a remote session `gh api -X POST repos/{owner}/{repo}/pulls/<pr-number>/ccr/convert_to_draft`); `APPROVED` and draft, its in-session run executed or a person's requested rerun green → mark it ready (`gh pr ready <pr-number>`, or in a remote session `gh api -X POST repos/{owner}/{repo}/pulls/<pr-number>/ccr/ready_for_review`), then run the CI loop and UI evidence as for any ready pull request. When no mechanism works, leave the pull request as it is and say so in the summary; never fail the delivery for it. While the pull request is a draft, skip the CI loop and UI evidence (no test job runs on a draft and `Tests` is skipped) and state `CI: skipped — draft pull request` and `UI evidence: skipped — draft pull request` in "Test status" and the summary; a draft whose run was `not run` states the reason and that the files run again only on a person's explicit request, made to the leader in a later turn.

Use the repository's template with FRE-XXX in the title and description. Create and update it with `create_pull_request` / `update_pull_request`, or `gh api -X POST repos/{owner}/{repo}/pulls -f body='<body>' …` / `-X PATCH …/pulls/<pr-number>` with an inline body, never a body file.

- **Base.** `main`, or for a stacked issue the blocker's head branch while its pull request is still open (re-checked now; merged or deleted → `main`). State the base and why (`stacked on <blocker FRE-XXX> PR #<n>`, or `main because that PR already merged`).
- **Base sync again** right before `create_pull_request`, against that base; when it merged anything, push first: the pull request's `Tests` covers that commit.

The body, in this order:

1. `**Claude session:** <session URL>` (https://claude.ai/code/session_...), only when the session has one; it stays first on every update.
2. The review line: `**Review:** ✅ Approved by the panel at <sha> (rounds: <n>). Commits after <sha> were not reviewed by the panel.` for an `APPROVED` block (`<sha>` the short SHA of the last commit the panel covered, `<n>` its panel rounds), or `**Review:** ❌ Not approved — <reason>` for an unapproved block. `<sha>` moves forward over each next commit that touches only review-excluded paths or is a clean merge of the base, and to every commit-list entry marked ` (review line)`; it is updated in the same push.
3. The result file's final result, in the order and shape of `leader.md` › Orchestration Protocol › Present final result (its changed files from `git diff --stat origin/<base>...HEAD`, its `## Metrics` section re-printed right before the body is written as that section states, with `--base origin/<base>`; the harness issues under the heading `## Harness issues`, never a Follow-up). Doubts and Follow-ups are comments, not body sections. "Test status" and "Impacted areas tested" report what the in-session run ran (areas chosen and why, files per suite) and its result, as the result file records them.

**Metrics.** The body's `## Metrics` section is the stdout of `node .agent-factory/bin/run-metrics.mjs section ~/.cache/agent-factory/otel-events.jsonl .agent-runs/metrics_{change}.md --base origin/<base>` (plus `--codex` on a Codex run), pasted unchanged, heading included. Read the command's whole stdout: never pipe it through `head`, `tail` or any filter, never truncate, summarise or reorder it, and never write or recompute a figure, a cost or a table by hand. Run it right before the body is written, and again once `deliver end` is written (`.agent-factory/core/roles/deliverer.md` › Protocol), replacing the section with the new stdout: from the line that is exactly `## Metrics` through the first following line that starts with `<!-- run-metrics`, its last line, never at an inline mention of the heading; the rest of the body stays byte-identical.

Once the pull request exists, for each test the result file's final run lists as `blocked by known main failure`, post once the known-failure comment (Comments) with the repair PR the result file names (or `(no open repair PR)`), skipping a test whose comment exists (matched by its test name); it never fixes the test or spends a round.

Right after creating it, attach the pull request to each harness issue other than a `Flaky:` one (`mcp__Linear__create_attachment`, its URL, title `PR #<n>`) unless attached; a later harness issue is linked as soon as it exists.

## CI loop

Skipped while the pull request is a draft (Pull request › Draft state). Leave the pull request green before the summary is written. On a base of `main`, `Tests` runs the **lean** level (static checks, unit, the `none` chunks of the changed test files), elsewhere the **full** level; the gate summary states it (`Level: lean`, `Level: full` or `Level: unknown`). The one required check is `Tests` (job `tests`), whose summary holds a `Job | Result | Reason` table under `### CI gate:`; `none` is outside it.

- **Watch** the head SHA through the watcher, over REST only, with a 45-minute deadline per round: `node .agent-factory/bin/watch-run.mjs tests --repo <owner>/<repo> --sha <head sha>`. Act on its `outcome`:

| `outcome` | Action |
|-----------|--------|
| `completed` | read the gate summary with `mcp__github__get_job_logs` (`job_id` the gate's `id`, `return_content: true`, `tail_lines: 200`) |
| `deadline` | the round hit its deadline: report the CI row as not green, with the run url |
| `not-found` | check the pull request is not a draft, its head is your last push and it is mergeable: `gh api repos/{owner}/{repo}/pulls/<pr-number> --jq '{draft, head: .head.sha, mergeable_state}'`; a `dirty` state needs Base sync |
| `error` | the forge API failed after its retries: report the CI row as not executed, with the reason |

- A gate with conclusion `cancelled` or `skipped` is no result (a `skipped` one is the draft run of the same SHA, whose gate never ran): watch again for the run `ready_for_review` starts. Every push cancels the previous commit's run: watch the new head SHA; a `cancelled by a newer push` pass is never evidence, a `cancelled at the PR head` row is red.
- **Known failure of main**, checked before any round is spent here. Take the newest completed nightly: `gh api "repos/{owner}/{repo}/actions/workflows/none/runs?event=workflow_dispatch&branch=main&status=completed&per_page=1" --jq '.workflow_runs[] | {id,head_sha,html_url}'`, list its jobs (`gh api "repos/{owner}/{repo}/actions/runs/<run-id>/jobs?per_page=100" --jq '.jobs[] | {name,id}'`) and read the log of `none`: the JSON line between `none` and `none` (`{sha, suites, failureCount, failures:[{env,file,test,line,error}]}`). A red test is known when an entry has its `file` and, when the log names it, its `test`.
  - Known: never fix or touch it, spend no round. Find the open repair PR (`gh api "repos/{owner}/{repo}/issues?labels=none&state=open&per_page=10" --jq '.[] | select(.pull_request) | {number,html_url}'`) and comment once per test `Blocked by a known failure of the base branch: <test> (Repair PR #<n>)`, or `(no open repair PR)`. With none, stop and report `CI: blocked by known main failure — <test> (no repair PR)`; with one, poll it every 4 minutes within the round's 45 minutes: merged → Base sync (even when the pull request is not `dirty`), push, watch; deadline → `CI: blocked by known main failure — <test> (repair PR #<n>)`, never green.
  - Not known, or no nightly, job or parsable block (say which): the bullets below apply, as for the round's other red tests.
- **Evidence.** Gate rows other than `success`/`skipped` name the failing jobs; read each failed job's log (jobs listed as above, `<run-id>` the watched run). The none artifacts cannot be downloaded: diagnose from the log and, for an e2e shard, that commit's captures (UI evidence), never by reproducing in the sandbox.
- **Yours or not.** A failure whose test file is in the diff (a `none` job always is), or whose tested code the diff touches, is yours: Handback (`ci`), then push and watch. An infrastructure failure or an untouched test file is rerun ONCE, after the watched run is `completed` (poll its status every 30 s within the round deadline: `gh api repos/{owner}/{repo}/actions/runs/<run-id> --jq .status`) (`gh api -X POST repos/{owner}/{repo}/actions/runs/<run-id>/rerun-failed-jobs`); a pass is `pre-existing flaky test — <file> (<first run url>)`. Failing again, it is yours if the diff plausibly affects it; otherwise report it the same way with both links and open the Flaky issue for the file (the second failure is the confirmation: one may be infrastructure). Never tag, quarantine or patch the test.
- **Flaky issue.** The one rule for the issue of a flaky test file, also applied by the leader's verification (`verify.md` › 7.5). Title exactly `Flaky: <file>`. List the open issues of that title in the environment's team first: reuse the one found, never modifying it. Otherwise create it in that team with state Todo, in the team's active cycle (found with the tracker's cycle tools; a team with no active cycle gets the issue without a cycle, and the Decision (leader) or the summary (deliverer) says so), priority High (2), unassigned, its body the file, the failing tests and the output. It is listed under «Harness issues» (identifier, created or reused, its own issue link) and is never attached to a pull request. Its fix comes from `main` with its own pull request, never stacked on this task's branch, and no other session is launched.
  Create it in project `Agent Factory`.
- **Visual baselines.** A visual diff that is the expected outcome of the change: add the label (`gh api -X POST repos/{owner}/{repo}/issues/<pr-number>/labels -f 'labels[]=none'`), wait for `none` to push, pull (Base sync's wait while the final run is `running` applies) and watch again. An unexpected one is a defect: Handback.
- **Cap.** At most 3 fix-and-push rounds, UI-evidence fixes included. Before writing a `ci` or `ui-evidence` Handback, count the `ci handback <ISO-8601 UTC>` lines of `.agent-runs/metrics_{change}.md`: with 3, hand nothing back — list the failing checks with the diagnosis under "Test status" and report `failed` in the summary; otherwise append one such line and hand back.
- **Record** `CI: green (run <url>)` or `CI: red — <jobs> (run <url>)` in "Test status" and the summary, and rewrite the body's "Test status" (see Test status refresh) at the end of every round. Local rows (typecheck, lint, unit) stay apart from CI-tier rows (integration, e2e, visual), valued only from their CI job; a run that never started is "not executed". Integration and e2e files are valued from the result file's in-session run: `run in session — <result>` with the commands in one Decision when it ran them; otherwise `not run — <reason>`, a Doubt added to Plan and posted.
- **Final run `running`.** When the result file records `Final run: running — <report path>`, resolve it at the end of the CI loop, before "Test status" is written (also when the pull request is a draft, where the CI loop is skipped): read the report's first line and poll it every 30 s within the round deadline while the report is missing or its first line is `Status: in progress`. Then: `Status: done` with every suite green → `run in session — green`; a FAIL → Handback (`final-run`, the failed files and the report path); `Status: blocked` (the runner lacked an input) → Handback (`final-run`, the runner's Problem and the report path) for the leader to supply the input; `not run — <reason>` → Draft state (convert the pull request to a draft, state the reason, a Doubt as above). At the deadline with the report still unfinished, record `not run — final run did not finish` the same way.

## UI evidence

Only when the issue touches UI and the pull request is not a draft, after the CI loop ends. CI publishes the evidence; you verify and record it. Before reading the sticky comment, wait until the `none` job of the watched run has completed or was skipped (poll the run's jobs every 30 s within the round deadline); only then read the comment.

- On the lean level the `none` chunks run the new or changed e2e specs and upload `none`, which `none` publishes. Only when both web and mobile burn-in jobs were skipped is the state `not captured — lean CI level ran no web/mobile e2e spec`.
- Read the last run's sticky comment, whose `Commit` line must be your last push: `gh api repos/{owner}/{repo}/issues/<pr-number>/comments --jq '.[] | select(.body | startswith("none")) | {url: .html_url, body: .body}'`. With `gh` unusable, the `pr-<pr-number>/<head-sha>/` folder on `none` proves publication: `published (N web / M mobile) — PR #<pr-number> comment (url unavailable: gh not usable)`. With neither, `not captured — <reason>` from the publish job's log.
- LOOK at every PNG, fetched through git only: `git fetch --depth 1 origin none && git archive --format=tar origin/none pr-<pr-number>/<head-sha> | tar -x -C <scratch-dir>`. Check each against the issue (element present, placed, asked copy, nothing overlapping or cut off); a defect is a Handback (`ui-evidence`) within the CI cap. Never describe an unviewed capture, post captures or retry a `not captured` by hand.
- Record in "Test status" and the summary: `UI evidence: published (N web / M mobile) — <PR comment url>`, `n/a — no UI change`, or `not captured — <reason>`. With a design pack (`.agent-runs/design_<change>/`), list each capture with the name of its artboard; design images are never posted. Then rewrite the body's "Test status" (see Test status refresh).

**Test status refresh.** The body's "Test status" always shows the in-session run, CI and UI-evidence results: rewrite it, in the same body update, each time one of them changes (at the end of every CI-loop round and after UI evidence), never leaving a result of an earlier round.

## Comments

Four kinds of comment, the first three from the result file and the known-failure comment (`Blocked by a known failure of the base branch: <test> (...)`) from the result file's final run (Pull request) or the CI loop:

- One comment per Doubt, as `leader.md` › Orchestration Protocol › Present final result defines it, in exactly this shape:
  ```
  ### ❓ Doubt: <title>
  **Question:** <one line>
  - **a)** <option> ← taken
  - **b)** <option>

  **Context:** <1–2 lines>
  **Recommendation:** a) — <why>
  _Answer «a» or «b» in this thread._
  ```
  Doubts also stay in Plan. A Decision is never a comment, except the unapproved-end comment's listing of the unresolved findings.
- The Follow-ups, if any, in ONE comment written in English, starting with `## Follow-ups pending your review`, each entry in exactly this shape:
  ```
  ### 🔧 N. <short title> (<report and finding, or file:line and evidence>)
  - **What:** <1–2 lines> — today X; it should Y
  - **Why not here:** <the hard signal that applies>
  - **Options:**
    - **a) <option> — Recommended** · Size <S/M/L>
    - b) <option> · Size <…>

  _Answer «implement follow-up N» to do it in this PR, «create the issue» to open it, or «do nothing» to drop it; without an answer nothing is created._
  ```
  At least one option, the first option marked recommended, with the word of the project's template, ordered best to worst, the evidence in parentheses after the title. A Follow-up arising later goes in a new comment with the same heading, numbered after the last posted entry; a posted Follow-ups comment is never edited.
- On an unapproved block verdict whose result file lists at least one unresolved finding (so a panel round exists), ONE comment written in English, starting with `## Unapproved review — round <n>` (`<n>` the last panel round, as the result file states it), then the verdict with its reason («no converge» when the metrics file has `end stalled`, «falta una decisión» when it has `end needs-decision`), each unresolved finding as one line `F<n> <severity> <file:line> — <claim>`, and the sentence `To ask for another round of fixes for these findings, write on this PR that the pending findings of the block are to be fixed.`. It lists the result file's unresolved findings whatever their classification; a stalled finding stays a `Not fixed (stalled)` Decision, and a Follow-up or Doubt keeps its own comment too. An unapproved end with no unresolved finding posts none (its reason is in the review line). Never posted on an `APPROVED` delivery; a posted one is never edited. A later fix round that ends unapproved again is a new comment for its round, with the findings open then.

Every comment the delivery posts (Doubt, Follow-ups, unapproved end, known failure, retarget note, later replies) ends with `<!-- claude-delivery -->` on its own line before the attribution footer, so the leader never reads it as a human answer.

## Watch

Subscribe to the pull request's activity when the provider offers it (`subscribe_pr_activity` with owner, repo and number in a Claude Code remote session); Review comments in later turns handles the events, the merged one before the leader unsubscribes (step 5). Without one (a local CLI session, Codex), the summary states that no subscription exists and that review comments are handled when the user asks in a later turn.

## Review comments in later turns

The events and the user's request reach the leader's session. **The leader**:

1. Reads everything a human left: issue comments, review summaries, inline comments, answers to Doubts, verdicts on Follow-ups.
2. **A reviewer's comment has the user's authority**: applied as asked, with no counter-question, even when it overturns a Decision, a Doubt or the panel. A Follow-up told to go in this pull request is in scope; one answered «crea la issue» gets its Linear issue created by the leader itself, with a reply carrying the link; one answered «no hacer nada» is closed with a reply. A request meeting the hard signals of `review.md` › Handle the panel verdict, or contradicting another reviewer, gets the case in its thread (files, behaviour, risk, options, recommendation) and waits for ONE confirmation from that reviewer or the user, listed meanwhile under "Pending confirmation" with its link. The requests run as one fix round of the block's review loop (`deliver.md` › Changes after approval), with tests and, for a visible change, e2e captures; no internal finding undoes a human's request.
   The issue of a Follow-up answered «crea la issue» is created in project `Agent Factory`.
3. A person's comment that asks to remember or document something becomes a `[harness]` Linear issue, through the Harness issues rule of `review.md` › Handle the panel verdict.
4. For a stacked pull request whose blocker merged since the last turn: re-point the base to `main` (confirm the forge's automatic retarget) and note the retarget in a comment.
5. For a merged pull request (one closed without merge moves nothing), right before `unsubscribe_pr_activity`, and skipped when the project has no issue tracker («none»): for the issue, or each issue of a multi-entry block, read its state with `mcp__Linear__get_issue`; when it is not already "Done", move it there with `mcp__Linear__save_issue` and note it in ONE chat line. One already in that state changes nothing.
6. Rewrites the result file and relaunches the deliverer.

**The relaunched deliverer** makes the pending commits of the list, runs Base sync, pushes, runs the CI loop and UI evidence until green again (only when the pull request is not a draft; one that stays a draft after an unapproved round skips them), updates the body from the result file, and replies to every human comment with what changed and the commit (a Follow-up done names its number). It reports the CI result in the summary.

## Remote-session limits

With `CLAUDE_CODE_REMOTE=true`, GraphQL-backed `gh` subcommands (`pr checks`, `pr edit`, `pr ready`, `run watch`) and log or artifact downloads (`run view --log*`, `run download`) do not work. Use only `gh api` REST and the GitHub MCP tools (`mcp__github__get_job_logs`, `mcp__github__pull_request_read`).
