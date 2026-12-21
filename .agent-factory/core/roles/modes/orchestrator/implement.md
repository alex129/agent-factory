# Orchestrator phase: implement (step 7)

The plan, the exemptions and the digests come from `{{modes-dir}}/orchestrator/plan.md`.

## 7. Run the test-first cycle per entry

The `block-test-writes` hook blocks the developer's writes, deletes and moves of every file a lock file `.agent-runs/red-lock_*.md` lists and its writes to those lock files, and does nothing when no lock file exists (› b3); the `block-convention-writes` hook blocks the developer's writes to the conventions, the generated copies and the run record (a conventions path is writable only when the run record's `conventions` line lists it); and each `reviewer`'s tests checklist reviews every changed test of its environment, the red files included.

**Agent reuse.** Every launch waits in the same turn (your role body › Rules: {{foreground-launch}}). A developer is reused across the phases of its entry and environment: launch 2 (`green-close`) continues the developer of launch 1 (`contract-red`), and a fix batch the developer that ran before in its environment (`{{modes-dir}}/orchestrator/review.md` › Fix round, `{{modes-dir}}/orchestrator/verify.md` › On FAIL). To reuse it, {{reuse-agent}}. A new entry, another environment, a resumed session or a failed continuation (no answer, or a reply outside the grammar) launches a new developer with its template and the digest path. Developers run in parallel only across environments: never two developers in one environment. The one continuation on every provider besides launch 2 is the reply to a `risk: high` intent (› b), sent to the **same** developer with {{continue-agent}}.

**Context cap.** It applies only where Agent reuse continues a developer: before continuing it (launch 2, a fix round and a fix-tests batch), run `node .agent-factory/bin/run-metrics.mjs context {{project:telemetry.events_log}} <agent id>` in the same Bash call as that transition's metrics lines (step 1 › One command per transition), and continue it only when `overThreshold` is `false`. When it is `true`, launch a fresh developer of the same environment with its template, the digest path and a handover (the report paths of the launches done, the files they changed, the Decisions that bear on the next launch), never the old transcript; when the fresh developer takes over `green-close`, the lock file is already written. When it is `null` (Codex, no receiver, an agent not in the log), continue it at most twice, then replace it. Each replacement by this cap is registered as a `decision`. The intent reply is never capped: it goes to the same developer. Reviewers, verifiers and the revert-planner are never continued.

### a. Epic child status

Before the first launch of an Epic child, when the Child Issues table shows it in a pre-progress state, set it to "{{project:tracker.states.in_progress}}" with `{{project:tracker.set_state}}`.

### b. Launches and replies

Per entry and environment: `contract-red` (Contract-Red Template, › b2), then `green-close` (Green-Close Template, › b3) on the same developer. An exempt entry (plan.md › TDD exemptions) has no red tests and no lock: it runs the `green-close` launch only, with no red files, and its commit is named `contract`. Wait for the status block and act on it; open the report only as your role body › Rules says.

{{project-if:graph}} - **`intent -> <path>`** (`risk: high` only): read the intent file it names, check the planned edits and removals against `## Intent`, the specs and the graph, then continue the **same** agent with {{continue-agent}}, sending `OK` or a concrete correction (the one continuation Agent reuse keeps on every provider); the developer goes on from the step that stopped. A task defect raised there is decided as below.
{{project-unless:graph}} - **`intent -> <path>`** (`risk: high` only): read the intent file it names, check the planned edits and removals against `## Intent` and the specs, then continue the **same** agent with {{continue-agent}}, sending `OK` or a concrete correction (the one continuation Agent reuse keeps on every provider); the developer goes on from the step that stopped. A task defect raised there is decided as below.
- **`blocked -> <path>`**: decide with admissible evidence, or, for a technical choice, apply the fixable rule of `{{modes-dir}}/orchestrator/review.md` › 9 (the best option meeting it is taken and registered as a `decision`), else take the narrowest safe option and register it as a `doubt` when the creation rule of `orchestrator.md` step 1 › Entries holds, otherwise as a `decision`, then relaunch the launch with your decision; never forward the question to the user. A design approach that cannot be built follows step 3.6 (narrowest safe option, `what-change` when it changes the "what"). A `risk: normal` batch blocked because it must change a shared or public contract left it unchanged: relaunch it as `risk: high`. A `blocked` that names the missing run record is answered as the orchestrator's step 1 says (Fresh run's `init`, then the same launch relaunched).
- **`Disputed test: <file › test> — <evidence>`** in a blocked `green-close` report: decide with evidence and register a `decision`. An upheld dispute: rewrite the lock file without that file (› b3) and continue the developer with your Decision, which corrects that test and relaunches the step; a rejected dispute continues the developer with your decision and the lock unchanged.
- **`Design deviation: <screen · state> — <line>`** in a developer `Problems` line: register each as a `doubt` flagged `what-change` (`orchestrator.md` step 1 › Entries), never a `decision`; a shared component the artboard changes is planned in its own batch (step 3.6 design reference) and is no deviation.
- **`Criterion C<n> uncovered (<outcome>) — <why>`** (the `(<outcome>)` is present when one outcome of the criterion is uncovered; the form without it is read the same) in a developer `Problems` line: read from the status block, without opening the report; an uncovered criterion not left to the close work is a task of the `green-close` launch (or of a continuation of it when that launch is done).
- **`Handed on:` hits** a developer report lists (`### Stated elsewhere`) that its launch could not write go to the panel under **Known gaps** (`{{modes-dir}}/orchestrator/panel.md` › Prompt), never into a ledger of yours, except one the next bullet covers.
- **A gap that matches a conventions invariant.** A gap a developer report names (Issues, `Handed on:`) that matches an invariant the environment's conventions doc states is never only a Known gap: add it to the entry's success criteria citing that rule and give it to the developer as a red task (for a re-execution rule: run it twice, the side effect happens once) of its next launch (the close work of `green-close`); a test still failing becomes a task of a continuation of `green-close`. One a `green-close` report names is a continuation of it before the panel.

Between launches write only the one short batch-accepted line of your role body › Rules and continue without asking. The launches of the developers of different environments launch together in one message, and the next phase waits for all of them. Two environments whose files describe the same subsystem still run as two developers: give the shared facts to both in their digests (plan.md › Shared authoritative facts).

### b2. Launch 1: contract-red

Launch the developer of every environment the entry touches, all in one message, with the Contract-Red Template. The developer writes the contract (stubs, DI, routes, empty components), then the red unit tests. A missing contract symbol a red test needs is the developer's own: it adds the stub in the same launch. Accept the status block, record its `Files` line and commit it as `red` (› c2, `batch:red`). The red files of the entry are the test files its report lists under `### Red evidence`; keep them for the lock (› b3).

### b3. Launch 2: green-close

Continue the same developer (Agent reuse, Context cap) with the Green-Close Template. Every green batch of the entry in this environment is an ordered step of this one launch, at every size, in Batch Strategies order, each step its batch's tasks with its risk tag; a `risk: high` step keeps its intent stop (› b). After the last green step the developer does the close work when a close task is left: the tests of the kinds of the `test-kinds` table, `Handed on` and `Needs UI evidence` items, a red task `contract-red` left, a red task of a conventions gap, and the unit tests for behaviour no red test covers. A close task is left when a `tests.kinds` entry of the environment has tests that need the code done, when the plan gave a `(close)` task (step 4), or when an item of a status block of the entry asks for one (`Needs UI evidence`, a `Criterion C<n> uncovered` not given to a green step, a red task left by `contract-red`, a red task of a conventions gap). Otherwise the launch has no close work: register the `decision` «Close skipped in <env>: nothing to close» and the prompt names no close task. Never skip the close work because an entry "is small".

**The lock.** Right before the launch write `.agent-runs/red-lock_<env>.md` with one command, `cat > .agent-runs/red-lock_<env>.md <<'EOF'` … `EOF` (as the digest, plan.md › 6), listing the entry's red files from the `contract-red` status block and report, one project-relative path per line (`- ` and backticks allowed, `#` and blank lines ignored), one file per environment with that environment's red files. An exempt entry gets no lock file. Delete it with `rm -f .agent-runs/red-lock_<env>.md` after you accept the `done` launch, before its commit point; a `blocked` or `intent` launch keeps it. After an upheld dispute, rewrite the file without the disputed file and continue the developer.

Accept the status block, record its `Files` line and commit it as `green`, close files included (› c2, `batch:green`; an exempt entry's launch is named `contract`, `batch:contract`).

### c. Track files per entry

Record the `Files` line of every status block (`contract-red`, `green-close`, fix), which equals its report's Created/Modified lists, under its queue entry: the commit point (› c2) stages each launch from it, and step 11 stages one commit per entry from them for whatever is still uncommitted.

### c2. Commit point

The one place the batch commit is defined; every other step points here.

- **When.** Right after you accept a `done` status block: `contract-red` (`red`), `green-close` (`green`); a fix-tests batch (`{{modes-dir}}/orchestrator/verify.md` › On FAIL); a fix round once step 7.5 passes on it, before its re-review (`{{modes-dir}}/orchestrator/review.md` › Fix round), after approval included (`{{modes-dir}}/orchestrator/deliver.md` › 12). An `intent` reply and a `blocked` launch are no commit point.
- **Block start.** `<start>` is `git merge-base origin/<base> HEAD`, taken before the first launch and kept for the run (a resume takes it the same way). Every block-scoped diff is `git diff <start>` plus the untracked files of `git status --short`: committed and uncommitted work alike.
- **Staging.** `git add <path> …` with exactly the status block's `Files` paths, never `git add -A` or `git add .`, never `.agent-runs/*`. The pre-commit hook regenerates and stages the generated harness outputs and may reformat staged files: expected, no extra staging step.
- **Commit.** ONE conventional commit per accepted launch, `{type}({scope}): {summary} — {batch} ({{project:tracker.issue_prefix}}XXXX)`, with the entry's type and scope (as 11a) and the batch named (`red`, `green`, `contract` for an exempt entry, `fix 1`, …). Pull requests merge with merge commits, so every launch commit reaches the base: a full message, never `wip` or `fixup!`. Never amend a commit to fold a later launch in. The subject is for people: nothing parses it; the launch's phase is recorded by the op of the Own call.
- **Own call.** The `git add`, `git commit`, `node .agent-factory/bin/run-state.mjs batch:<phase>` and, in a delivering run, the push run in one Bash call chained with `&&`, in that order, with no output redirection, separate from the transition's `run-state.mjs` call (`orchestrator.md` step 1 › One command per transition; this op is the one exception, chained after the commit because it reads the new HEAD). `<phase>` per launch: `red` for `contract-red`, `green` for `green-close`, `contract` for an exempt entry's launch; `fix{N}` and `fix{N}b` pass `fix`; `fix-tests{K}`, `fix{N}-tests` and `fix{N}b-tests` pass `fix-tests`. The op writes `batch <phase> <sha>` to the metrics file and refuses a commit already recorded. The call is separate because the transition's ops ride in their own one call, and this one chains only `batch:<phase>`; the orchestrator's `block-source-writes` hook is why the commit call carries no output redirection.
- **Rejected commit.** A commit the pre-commit hook rejects is never retried with `--no-verify`: continue the launch's developer with the hook output as a fix (Agent reuse), then commit again at this point. A commit the commit-msg hook rejects (its message) is retried with a valid message before anything else; its files never go on staged or pending into another launch's commit. The tree is clean before the next launch.
- **Push (delivering run).** Push to the run's recorded `**Push target**:` line (the bootstrap summary), never an inferred branch and never a second remote branch: it is the task branch, a harness-wired `claude/*` push target included (`{{skills-dir}}/task/SKILL.md` › Step 4), so the push is `git push -u origin <task branch>` (`deliver-pr` › Push). Retry a network error up to 4 times with backoff (2s, 4s, 8s, 16s). Never `--force`, never `--no-verify`, never to `{{project:ci.main_branch}}`/`{{project:ci.base_branch}}`. A push the pre-push hook rejects is neither forced nor bypassed: register a `decision` and keep the commit local; the next commit point's push carries it.
- **Under `--no-pr`.** Commit at the commit points only when the run's prompt explicitly orders local commits, and never push; without that order the block stays uncommitted and step 11 applies to every entry. Either way the stop hook may still fire: accepted.

### d. Advance the queue

When the entry's `green-close` has replied `done` in every environment (a harness prose entry: its green launch has replied `done`), the lock files deleted, continue with the next entry at step 4, with no pause. When the queue is empty, run `implement:end` and `verify:start` in one `node .agent-factory/bin/run-state.mjs` call (`orchestrator.md` step 1 › One command per transition).

## Templates

Each template lists only what varies; the role's own body and mode hold the rest.

### Contract-Red Template

`subagent_type: 'developer'`
- The words `contract-red`
- The environment's digest file: a `Digest: <path>` line (step 6), with this launch's `## Skills` and doc-section pointers
- {{project:tracker.name}} task id and title, the change name; "none — issue `<{{project:tracker.issue_prefix}}n>`; the tasks come from the issue description"
- The words `UI batch`, in a UI environment whose digest has `## Design reference`
- The entry's production tasks of this environment (every layer, one contract), the issue's acceptance criteria and the entry's red tasks, or "no red task named"
- `risk: normal` or `risk: high` (a contract that adds or changes a migration or changes a shared or public contract, step 4), and on `risk: high` its intent path (Replies › Report names, `{batch}` = `batch{N}`)
- For an empty contract, say that the red tests run against the current implementation
- Its report path (Replies › Report names, `{batch}` = `red`)

### Green-Close Template

`subagent_type: 'developer'` (the `contract-red` developer continued per Agent reuse, or a new one with the digest path and a handover)
- The words `green-close`
- The environment's `Digest: <path>` line (a continued agent: only its changed sections, inline), with this launch's `## Skills` and doc-section pointers
- Task id and title; the `none` line, as in the Contract-Red Template
- The words `UI batch`, in a UI environment whose digest has `## Design reference`
- The green batches of the entry in this environment in order, each with its tasks copied from the issue and its `risk: normal` or `risk: high` (on `risk: high` its intent path, Replies › Report names, `{batch}` = `batch{N}`)
- The red files of the entry in this environment (the lock file's list), or `None` for an exempt entry
- The close tasks, any red task `contract-red` left, every red task of a conventions-invariant gap (› b) and every `Needs UI evidence` item, or "no close task named" when a `tests.kinds` entry needs the code done; nothing when the launch has no close work
- When the issue touches UI: the UI states that need an evidence capture, under `{{project:tests.ui_evidence_dir}}{{project:tracker.issue_prefix}}XXXX/`
- Any Decision naming a red test to correct (an upheld dispute)
- Its report path (Replies › Report names, `{batch}` = `green`)
