# Review panel

One round of the review panel. The caller gives the change name `<c>` (`none` for a standalone issue, `pr-<number>` for a PR review), the round `N`, and `<base>`, the SHA the diff starts from (the leader's block start `<start>`; a PR review's base SHA). Never merge, dedupe, verify or compute a verdict by hand: the script and the agents below do it.

## Matrix

A diff touches an environment when it changes a path of that environment's Paths column (the harness row's paths are the harness sources). Launch, all in one message:
- one `reviewer` per touched environment, never one over several;
- one `reviewer-security` when the diff touches an environment whose Security lens is on, with the digest path of every touched environment and the whole diff;
- for a diff that touches no environment (documentation or configuration only), one `reviewer` with the digest path of the environment the caller detected;
- `ceil(A / 6)` `design-reviewer`s per touched UI environment (web or mobile), one per group of 6 artboards, in the same message as the reviewer, in round 1 (a re-review launches them as › Re-review says), only when the issue has `## Visual Reference` (a design pack exists); A is the number of artboards of the design index `index.md`. Without a Visual Reference it is never launched.

## Prompt

Every reviewer prompt carries:
- the change name `<c>`, the round `N` and its report path: `.agent-runs/review_<c>_r<N>_reviewer_<env>.md`, or `.agent-runs/review_<c>_r<N>_security.md`;
- its digest path(s), one `Digest: <path>` line each, with its `## Skills` and doc-section pointers (`plan.md` › 6: for each environment it reviews, the skills its `skills:` list registers whose topic the diff touches);
- the consumers to check when the diff changes a behaviour or a signature: its digest's `## Location knowledge (step 7.8)`, or its `## Location knowledge` in a PR review;
- the verification results:

  ```
  --- TEST RESULTS ---
  Status: PASS
  Verify reports: <the latest verify report of each environment, by path>
  --- END TEST RESULTS ---
  ```

- the diff commands with `<base>` written out as its SHA: `git diff <base> --stat`, `git diff <base> -- <its paths>` (the whole diff for security) and `git status --short` for untracked files. A reviewer knows `<base>` only as the SHA you write;
- every implementer and test-writer report of its scope, by path (none in a PR review);
- the domain design paths of its environment (Environment Config), or `none`;
- the change spec, in a `--- CHANGE SPEC ---` block: the issue text and its acceptance criteria. With neither, the one line the caller names (`No change spec: <reason>.`);
- the caller's claims, which the leader fills from the stdout each line names (never tool output such as test status, impacted areas or rollback):

  ```
  --- LEADER CLAIMS ---
  Plan: <the plan as recorded>
  Decisions: <the stdout of `run-metrics.mjs entries <metrics> decisions`>
  Doubts: <the stdout of `run-metrics.mjs entries <metrics> doubts`>
  Follow-ups: <the stdout of `run-metrics.mjs entries <metrics> follow-ups`>
  --- END LEADER CLAIMS ---
  ```

- **A `design-reviewer` prompt** carries instead of the diff commands only `git status --short`, and: the change name `<c>`, the round `N`, the line `Group <k> of <n>` (`n` = `ceil(A / 6)`), its report path `.agent-runs/review_<c>_r<N>_design_<env>-g<k>.md` (its consolidation and metrics token is `design_<env>-g<k>`), its environment's digest path (its `## Design reference` carries the design pack's `index.md`), the close's local captures (the close test-writer's report paths and the ui-evidence directory), the verification results block, the change spec block and the leader claims block as for the reviewers. Never list artboards or captures per group: each design-reviewer derives its artboards from its group number, and a leader-built capture list is rejected.
- **Known gaps**, when any: each fixable gap next to the diff's files that a report names (Issues, `Handed on:`) or you noticed, `<file:line> — <one line>`. Leave out only a gap that already is a success criterion with a red test (`.claude/agent-modes/leader/implement.md` › b); every other gap, one matching a conventions invariant included, stays a Known gap.

## Re-review

Every round after the first. Launch one `reviewer` per environment the fix diff touches or that holds an open finding (a `reviewer_<env>` token in a finding's `sources`, or the environment whose paths hold its file), plus `reviewer-security` when the fix diff touches a Security-on environment or a finding's `sources` hold `security`, plus the group `design-reviewer`s (as in › Matrix) of a UI environment that holds a design pack, only for each group k that qualifies: the last round result lists an open finding whose `sources` include `design_<env>-g<k>`, or its latest report is printed by one Bash call over all the groups of the round, `for f in <the latest report of each group>; do sha256sum -c --quiet "$f" 2>/dev/null || echo "$f"; done` (a printed path means a changed or missing capture, or a report with no checksum line: that group qualifies). When no group qualifies, no design-reviewer is launched. Each prompt carries the Prompt contents, refreshed, plus:

```
--- PREVIOUS REVIEW ---
Round: <N-1>
Path: .agent-runs/review_<c>_r<N-1>.md
--- END PREVIOUS REVIEW ---
```

```
--- FIX DIFF ---
Command: git diff <snapshot> -- <its paths>
Newly created files: <list, or "none">
--- END FIX DIFF ---
```

`<snapshot>` is the commit the caller recorded right before the fix batches started. Add the round's fix reports by path and `Refuted by repro: <id> — <file › test>` for each finding a passing Repro test refuted.

**No previous round result.** When `review_<c>_r<N-1>.md` no longer exists, the prompts carry neither block above: their diff commands take `<snapshot>` as `<base>`, so each reviewer runs its three checklists on the fix diff only, and the open findings the caller took from the pull request body go under **Known gaps** as `<file:line> — <id> <claim>`. A reviewer re-raises one still open as a new finding, and `check --change` numbers it after the highest id of any earlier round result still present (from F1 when none).

## Consolidate

Once every reviewer replied: `node .agent-factory/bin/review-consolidate.mjs check --change <c> --round <N>`. It validates each report, merges duplicates, assigns ids and writes `review_<c>_r<N>.md`. A non-zero exit naming a report is that reviewer's failure (› Relaunch). It prints the result path, one line per listed finding `F<n> <category> <file>:<line> — <claim> — repro: <repro|none>`, and last `Needs verification: <ids>` or `Needs verification: none`. A reviewer's or verifier's status block is never a reason to open its report: `check` and `finalize` read them.

## Verify

A finding whose every source is a `design_<env>-g<k>` report never goes to the verifier (consolidation lists none of them): its proof is the capture and the artboard. `none` → no verifier. Otherwise launch ONE `finding-verifier` with:
- every listed id with its category, file, line, claim and repro from `check`'s stdout, never a Read of `review_<c>_r<N>.md`, its `evidence` or `sources`, nor any reviewer report;
- the digest paths of the environments that hold those files, with the `## Skills` and doc-section pointers that bear on them;
- the round's diff command (on a re-review, the fix diff);
- the change spec block when a listed finding is `Correctness`; never the test results;
- its report path `.agent-runs/review_<c>_r<N>_verify.md`.

## Finalize

`node .agent-factory/bin/review-consolidate.mjs finalize --change <c> --round <N>`. It moves REFUTED findings to `### Rejected` with their reasons, downgrades UNPROVEN ones to WARNING, lists the prior findings no reviewer re-emitted under `### Resolved`, and writes `### Verdict: APPROVED|CHANGES_REQUESTED` (`APPROVED` iff no CRITICAL is left) to `review_<c>_r<N>.md` and its copy `review_<c>.md`, the current verdict. Never edit either. With a design pack, round 1 launches the group `design-reviewer`s of each UI environment and a re-review those that qualify (› Re-review): a missing report of a launched group is covered by › Relaunch (a second failure ends the round unapproved and the result names the failed agent), and a missing capture is the design-reviewer's CRITICAL `Design` finding, so the verdict is already `CHANGES_REQUESTED`. Fidelity to the artboards is never reassigned to `reviewer` (no reviewer prompt says «you also check fidelity»), and a design review without captures is never accepted as good. It prints the path, one line per kept finding `F<n> <severity> <category> <file>:<line> — <claim>`, `Verdict: <verdict>`, `Reopened twice: <ids>|none` (the kept findings of round N whose `prior` is set and whose same id in round N-1's result also has a `prior`, and those whose `reopens` names a finding that carries `reopens` or `prior` in an earlier round result) and `Metrics: refuted=<r> <token>=critical:<c>,warning:<w> …`. It also appends the round's end, findings and lens lines and the `verdict <VERDICT>` line (the latest wins) to `.agent-runs/metrics_<c>.md` when that file exists.

## Relaunch

One rule for every sub-agent of the panel and of the caller's fix rounds. An agent with no report, a report still `Status: in progress`, a reply outside its grammar, or a `check` error naming its report is an agent failure, relaunched once, with the error quoted verbatim or the missing input supplied. A second failure ends the round unapproved: no further step of the round runs, and the caller's result names the failed agent and surfaces every report written. Relaunches add no round. A `blocked` reply that names a missing input is relaunched once with the input supplied, like an agent failure. A `blocked` reply that names a code defect is not an agent failure: it launches an implementer batch in the same round, is not counted as the relaunch, and the stall rule of `review.md` › 9 bounds it.

## Rejected findings

A refuted finding stays visible. Every round result's `### Rejected` entries, each with its reason, go into the caller's final output: the leader's final result, which the pull request body carries, or a PR review's summary.
