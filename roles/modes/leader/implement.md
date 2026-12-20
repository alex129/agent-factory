# Leader phase: implement (step 7)

The plan, the exemptions and the digests come from `{{modes-dir}}/leader/plan.md`.

## 7. Run the test-first cycle per entry

The `block-test-writes` hook blocks the implementer's writes to the test paths it recognises, the `block-convention-writes` hook blocks the implementer's and the test-writer's writes to the conventions, the generated copies and the run record (a conventions path is writable only when the run record's `conventions` line lists it), and each `reviewer`'s tests checklist reviews every changed test of its environment, the red files included.

**Agent reuse.** Every launch waits in the same turn (your role body › Rules: {{foreground-launch}}). A phase reuses the entry's agent: the green batches reuse the contract implementer, the close phase the red test-writer, a fix batch the agent of its kind and environment that ran before (`{{modes-dir}}/leader/review.md` › Fix round, `{{modes-dir}}/leader/verify.md` › On FAIL). To reuse it, {{reuse-agent}}. A new entry, another environment, a parallel batch, a resumed session or a failed continuation (no answer, or a reply outside the grammar) launches a new agent with its template and the digest path. The one continuation on every provider is the reply to a `risk: high` intent (› b), sent to the **same** agent with {{continue-agent}}.

**Context cap.** It applies only where Agent reuse continues an agent: before continuing an implementer or test-writer (here, in a fix round and in a fix-tests batch), run `node .agent-factory/bin/run-metrics.mjs context {{project:telemetry.events_log}} <agent id>` in the same Bash call as that transition's metrics lines (step 1 › One command per transition), and continue it only when `overThreshold` is `false`. When it is `true`, launch a fresh agent of the same role and environment with its template, the digest path and a handover (the report paths of the batches done, the files they changed, the Decisions that bear on the next batch), never the old transcript. When it is `null` (Codex, no receiver, an agent not in the log), continue it at most twice, then replace it. Each replacement by this cap is registered as a `decision`. The intent reply is never capped: it goes to the same agent. Reviewers, verifiers and the revert-planner are never continued.

### a. Epic child status

Before the first batch of an Epic child, when the Child Issues table shows it in a pre-progress state, set it to "{{project:tracker.states.in_progress}}" with `{{project:tracker.set_state}}`.

### b. Contract and green batches

Contract Template, then Implementer Template per Agent reuse; an entry with no contract batch launches its green batches with the Implementer Template. Wait for the status block and act on it; open the report only as your role body › Rules says.

{{project-if:graph}} - **`intent -> <path>`** (`risk: high` only): read the intent file it names, check the planned edits and removals against `## Intent`, the specs and the graph, then continue the **same** agent with {{continue-agent}}, sending `OK` or a concrete correction (the one continuation Agent reuse keeps on every provider). A task defect raised there is decided as below.
{{project-unless:graph}} - **`intent -> <path>`** (`risk: high` only): read the intent file it names, check the planned edits and removals against `## Intent` and the specs, then continue the **same** agent with {{continue-agent}}, sending `OK` or a concrete correction (the one continuation Agent reuse keeps on every provider). A task defect raised there is decided as below.
- **`blocked -> <path>`**: decide with admissible evidence, or, for a technical choice, apply the fixable rule of `{{modes-dir}}/leader/review.md` › 9 (the best option meeting it is taken and registered as a `decision`), else take the narrowest safe option and register a `doubt`, then relaunch the batch with your decision; never forward the question to the user. A design approach that cannot be built follows step 3.6 (narrowest safe option, `what-change` when it changes the "what"). A `risk: normal` batch blocked because it must change a shared or public contract left it unchanged: relaunch it as `risk: high`. A `blocked` that names the missing run record is answered as the leader's step 1 says (Fresh run's `init`, then the same batch relaunched).
- **`Disputed test: <file › test> — <evidence>`** in a blocked green report: decide with evidence and register a `decision`. The entry has at most one red-fix batch: on its first upheld dispute, launch the red-fix test-writer (Red Template, your Decision, the `red-fix` report), then relaunch the green batch. A rejected dispute relaunches the green batch with your decision. A later upheld dispute gets no red-fix: the close test-writer corrects that test under your Decision, and the green batch is relaunched told that this one test stays failing until close; that red test is a close task, so close runs.
- **`Design deviation: <screen · state> — <line>`** in an implementer or test-writer `Problems` line: register each as a `doubt` flagged `what-change` (`leader.md` step 1 › Entries), never a `decision`; a shared component the artboard changes is planned in its own batch (step 3.6 design reference) and is no deviation.
- **`Criterion C<n> uncovered (<outcome>) — <why>`** (the `(<outcome>)` is present when one outcome of the criterion is uncovered; the form without it is read the same) in a test-writer `Problems` line (red or close): read from the status block, without opening the report; an uncovered criterion not left to close is a gap for the close test-writer or an implementer batch.
- **`Handed on:` hits** an implementer report lists (`### Stated elsewhere`) that its batch could not write go to the panel under **Known gaps** (`{{modes-dir}}/leader/panel.md` › Prompt), never into a ledger of yours, except one the next bullet covers.
- **A gap that matches a conventions invariant.** A gap an implementer or test-writer report names (Issues, `Handed on:`) that matches an invariant the environment's conventions doc states is never only a Known gap: add it to the entry's success criteria citing that rule, and give it to the close test-writer as a red task (for a re-execution rule: run it twice, the side effect happens once); a test still failing goes to an implementer green batch (› b3). One a close report names relaunches the close test-writer with it, before the panel.

Between batches write only the one short batch-accepted line of your role body › Rules and continue without asking. Batches the Batch Strategies mark parallel launch together in one message, and the next phase waits for all of them. **Never parallelize batches whose files describe the same subsystem**, even with disjoint paths: give them to one agent, in sequence.

**Size S.** In a size S block, all green batches of one environment go to one implementer launch (Agent reuse holds) as ordered steps, each step its batch's tasks in Batch Strategies order, with one report, `batch{N}` of its first step; a `risk: high` batch keeps its own launch so its intent stop holds.

### b2. Red phase

After the contract batch, launch one `test-writer` per environment the entry touches, all in one message, with the Red Template. A `blocked` naming a missing contract symbol goes to a small contract batch (Contract Template, the symbol named, report `contract-fix`), then the red test-writer is relaunched.

### b3. Close phase

The close test-writer (Close Template) writes the close tasks, every `Handed to test-writer:` item of the implementer reports and the unit tests for behaviour no red test covers. Never fold tests into an implementer batch, and never skip close because an entry "is small". Launch the close test-writer of an entry in an environment only when a close task is left there; otherwise register the `decision` «Close skipped in <env>: nothing to close» and continue as after a `done` close. A close task is left when there is a `tests.kinds` entry of that environment whose tests need the code done, a `(test-writer)` task the plan gave to close (step 4), or an item a status block of the entry addresses to the test-writer: `Handed to test-writer:`, `Needs UI evidence`, a `Criterion C<n> uncovered` not given to an implementer batch, a red test a Decision leaves for close to correct, a red task left by the red phase, or a red task of a conventions gap. A `blocked` naming a source change beyond a `data-testid` goes to a small implementer batch, then close is relaunched; a `Red test still failing: <file › test>` under its Issues goes to an implementer green batch.

### c. Track files per entry

Record the `Files` line of every status block (contract, green, red, red-fix, close), which equals its report's Created/Modified lists, under its queue entry: the commit point (› c2) stages each batch from it, and step 11 stages one commit per entry from them for whatever is still uncommitted.

### c2. Commit point

The one place the batch commit is defined; every other step points here.

- **When.** Right after you accept a `done` status block: contract, contract-fix, red, red-fix, each green batch, close; a fix-tests batch (`{{modes-dir}}/leader/verify.md` › On FAIL); a fix round once step 7.5 passes on it, before its re-review (`{{modes-dir}}/leader/review.md` › Fix round), after approval included (`{{modes-dir}}/leader/deliver.md` › 12). An `intent` reply and a `blocked` batch are no commit point.
- **Block start.** `<start>` is `git merge-base origin/<base> HEAD`, taken before the first batch and kept for the run (a resume takes it the same way). Every block-scoped diff is `git diff <start>` plus the untracked files of `git status --short`: committed and uncommitted work alike.
- **Staging.** `git add <path> …` with exactly the status block's `Files` paths, never `git add -A` or `git add .`, never `.agent-runs/*`. The pre-commit hook regenerates and stages the generated harness outputs and may reformat staged files: expected, no extra staging step.
- **Commit.** ONE conventional commit per accepted batch, `{type}({scope}): {summary} — {batch} ({{project:tracker.issue_prefix}}XXXX)`, with the entry's type and scope (as 11a) and the batch named (`contract`, `red`, `green 2`, `close`, `fix 1`, …); a size S green launch (› b) is one commit naming its steps (`green 1–3`). Pull requests merge with merge commits, so every batch commit reaches the base: a full message, never `wip` or `fixup!`. Never amend a commit to fold a later batch in. The subject is for people: nothing parses it; the batch's phase is recorded by the op of the Own call.
- **Own call.** The `git add`, `git commit`, `node .agent-factory/bin/run-state.mjs batch:<phase>` and, in a delivering run, the push run in one Bash call chained with `&&`, in that order, with no output redirection, separate from the transition's `run-state.mjs` call (`leader.md` step 1 › One command per transition; this op is the one exception, chained after the commit because it reads the new HEAD). `<phase>` per batch: `contract`, `contract-fix`, `red`, `red-fix` and `close` pass their own names; a green batch passes `green`; `fix{N}` and `fix{N}b` pass `fix`; `fix-tests{K}`, `fix{N}-tests` and `fix{N}b-tests` pass `fix-tests`. The op writes `batch <phase> <sha>` to the metrics file and refuses a commit already recorded. The call is separate because the transition's ops ride in their own one call, and this one chains only `batch:<phase>`; the leader's `block-source-writes` hook is why the commit call carries no output redirection.
- **Rejected commit.** A commit the pre-commit hook rejects is never retried with `--no-verify`: relaunch the batch's agent with the hook output as a fix (Agent reuse), then commit again at this point. A commit the commit-msg hook rejects (its message) is retried with a valid message before anything else; its files never go on staged or pending into another batch's commit. The tree is clean before the next launch.
- **Push (delivering run).** Push to the run's recorded `**Push target**:` line (the bootstrap summary), never an inferred branch and never a second remote branch: it is the task branch, a harness-wired `claude/*` push target included (`{{skills-dir}}/task/SKILL.md` › Step 4), so the push is `git push -u origin <task branch>` (`deliver-pr` › Push). Retry a network error up to 4 times with backoff (2s, 4s, 8s, 16s). Never `--force`, never `--no-verify`, never to `{{project:ci.main_branch}}`/`{{project:ci.base_branch}}`. A push the pre-push hook rejects is neither forced nor bypassed: register a `decision` and keep the commit local; the next commit point's push carries it.
- **Under `--no-pr`.** Commit at the commit points only when the run's prompt explicitly orders local commits, and never push; without that order the block stays uncommitted and step 11 applies to every entry. Either way the stop hook may still fire: accepted.

### d. Advance the queue

When the entry's close has replied `done`, or its skip `decision` is registered, in every environment (a harness prose entry: its last green batch has replied `done`), continue with the next entry at step 4, with no pause. When the queue is empty, run `implement:end` and `verify:start` in one `node .agent-factory/bin/run-state.mjs` call (`leader.md` step 1 › One command per transition).

## Templates

Each template lists only what varies; the role's own body and mode hold the rest.

### Contract Template

`subagent_type: 'implementer'`
- The words `contract batch`
- The environment's digest file: a `Digest: <path>` line (step 6), with this batch's `## Skills` and doc-section pointers
- {{project:tracker.name}} task id and title; "none — issue `<{{project:tracker.issue_prefix}}n>`; the tasks come from the issue description"
- The entry's production tasks of this environment (every layer, one batch); for a contract-fix, the missing symbol
- `risk: normal` or `risk: high` (a contract that adds or changes a migration or changes a shared or public contract, step 4), and on `risk: high` its intent path (Replies › Report names, `{batch}` = `contract`)
- Its report path (Replies › Report names, `{batch}` = `contract`, or `contract-fix` for the small batch)

### Implementer Template

`subagent_type: 'implementer'`
- The environment's `Digest: <path>` line (a continued agent: only its changed sections, inline), with this batch's `## Skills` and doc-section pointers
- Task id and title; the `none` line, as in the Contract Template
- The words `UI batch`, in a UI environment whose digest has `## Design reference`
- The batch's tasks, copied from the issue
- `risk: normal` or `risk: high`, and on `risk: high` its intent path (Replies › Report names, `{batch}` = `batch{N}`)
- The red files of the entry in this environment (the `Files` lines of its red and red-fix status blocks), or `None` for an entry with no red phase
- Its report path (Replies › Report names, `{batch}` = `batch{N}`)

### Test-Writer Red Template

`subagent_type: 'test-writer'`
- The line `Mode: red`
- The environment's `Digest: <path>` line, with this batch's `## Skills` and doc-section pointers
- Task id and title, the change name
- The issue's acceptance criteria and the entry's red tasks, or "no red task named"
- The contract report(s) and the contract diff: `git diff <start> -- <the environment's paths>` (› c2 Block start) plus the untracked files under them; for an empty contract or an exempt entry, say that the tests run against the current implementation
- Red-fix batch only: your Decision on the disputed test
- Its report path (Replies › Report names, `{batch}` = `red`, or `red-fix` for the red-fix batch)

### Test-Writer Close Template

`subagent_type: 'test-writer'` (the red test-writer reused per Agent reuse, or a new one with the digest path)
- The line `Mode: close`
- The `Digest: <path>` line, with this phase's `## Skills` and doc-section pointers
- Task id and title, the change name
- The entry's implementer reports in this environment and their diff: `git diff <start> -- <the environment's paths>` (› c2 Block start) plus the untracked files under them
- The red and red-fix reports and their red files, and any Decision naming a red test to correct
- The close tasks, any red task the red phase left, every `Handed to test-writer:` item and every red task of a conventions-invariant gap (› b), or "no close task named"
- When the issue touches UI: the UI states that need an evidence capture, under `{{project:tests.ui_evidence_dir}}{{project:tracker.issue_prefix}}XXXX/`
- Its report path (Replies › Report names, `{batch}` = `close`)
