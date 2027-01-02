# Evals

The evals measure the whole flow, not a single prompt: they run the `orchestrator` on fixed tasks in a reference project with real agents, then grade the result and the process. Use them to compare a change to the core against a baseline before releasing it.

> Evals run real agent sessions, one per repetition, in the `Evals` GitHub Actions workflow for every kind of case (see [In GitHub Actions](#in-github-actions)), and consume model tokens. The package tests (`pnpm test`) do not run them.

## What is in the package

| Path | Holds |
|---|---|
| [`evals/fixture/`](../evals/fixture) | The reference project: a small pnpm monorepo (`apps/api`, `apps/web`, `apps/storefront`, `packages/shared`) with its own binding, instructions, rules and skills; `apps/storefront` renders its pages as HTML documents and declares the `ui-evidence` test kind, run with Playwright |
| [`evals/cases/<id>/`](../evals/cases) | One case each: `task.md` (the issue) and `case.json`, plus `expected.md` and `hidden-tests/` (a [review case](#review-cases) holds other files) |
| [`evals/seeds/`](../evals/seeds) | Seeds shared by cases (`evals/seeds/orders/`); a seed folder may be shared by several cases and lives outside `evals/cases/`; the orders seed carries a correct `formatPrice`, so C1's planted bug does not leak into C8/C9/C10 |
| [`evals/run.ts`](../evals/run.ts), [`evals/run/`](../evals/run) | The runner |
| [`evals/build-fixture.sh`](../evals/build-fixture.sh) | `pnpm fixture:build`: renders the core against the fixture binding and checks it, with no agent |

Each case has a kind, the `kind` key of its `case.json` (`task` when absent; the allowed kinds are `task`, `setup`, `epic` and `review`; any other value makes `prepare` and `grade` fail). The kind decides the prompt a rep runs (`evals/prompts/<kind>.txt`), the baseline the run is compared with, and its section and verdict in the summary.

The cases:

| Case | Kind | Task | Exercises |
|---|---|---|---|
| C1 | task | Prices show the wrong number of decimals | A shared-package fix |
| C2 | task | Low stock endpoint | A feature across a shared package and the API |
| C3 | task | Stock label on the product row | A web-only change |
| C4 | task | Red test in the API | A failing test that must be fixed without editing the test; the red phase is exempt |
| C5 | task | Reservations: quantity and backorders | An ambiguous request where the result must raise a Doubt; the expected end is `needs-decision` |
| C8 | task | Partial refunds | A larger feature across the shared package, the API and the web app, in several batches (seed `evals/seeds/orders/`) |
| C9 | task | Show the currency on every order amount | A change at about 8 call sites (seed `evals/seeds/orders/`) |
| C10 | task | Customers act only on their own orders | An authorization rule the task text does not spell out (seed `evals/seeds/orders/`) |
| C11 | task | Product list page | A storefront page built from two PNG design boards: the design pack, the UI-evidence captures and the `design-reviewer`; the page must be pixel-identical to its boards at 1280 x 720, both rendered by the same browser |
| C6 | setup | `/setup` on a project with no harness | A setup case: environments, tracker and cleanup from an answers file |
| C7 | setup | `/setup` on a project with an old harness | A setup case: the old harness scripts and CI step are rewritten or removed |
| C12 | setup | `/setup` again on an installed harness | A setup case: a missing `security-review` skill is drafted and registered, and no other source file changes |
| C13 | epic | Reservations: an epic of two stacked subtasks | `/explore-implement <epic>`: both subtasks are implemented, the second on top of the first, and the Doubt of the first is recorded (seed `evals/cases/C13/seed/`) |
| C21 to C32 | review | A frozen change each, on the tasks of C1 to C3 and C8 to C11 | Only the review: see [Review cases](#review-cases) |

## How a rep runs

`node evals/run.ts prepare`:

1. once per run, copies the fixture into a temporary folder, extracts into `agent-factory/`, from the commit under test, only what the package publishes (the `files` of its `package.json` at that commit, plus `package.json`) without the `*.test.mjs` files, installs dependencies and builds the harness (one install and one build per `prepare`);
2. commits that tree as `fixture with harness` on top of `main` of the eval repo (`alex129/harness-evals`, created when empty; `runs/` and `results/` are kept) together with `runs/<id>/plan.json` (run id, commit, model, cases, reps and one `{ caseId, rep, branch }` entry per rep), and pushes `main`;
3. for each case and repetition, branches from that commit, adds the task file and the case seed, commits `eval base <caseId>` (with the trailer `Eval-Branch: <branch>`) and pushes it as the branch `run/<id>/<caseId>/rep-<n>`; hidden tests are never in it.

The rep branch therefore shares its history and its generated harness files with `main` (a [plain run](#plain-runs) does not). A `prepare` moves the harness on `main`, so run it only when no other run's rep sessions are still pending.

Every kind goes through the `Evals` workflow (the `harness-eval` skill, `.agents/skills/harness-eval/SKILL.md`, launches it). In each rep (except those of a [plain run](#plain-runs)) the fixture hooks do the plumbing: `eval-install` (session start) runs `pnpm install --frozen-lockfile` and then installs the Chromium browser (`pnpm exec playwright install chromium`), and `eval-stop` (stop) runs on every stop: it writes `.agent-runs/metrics.md` (when `metrics_none.md` exists) and `.agent-runs/result.txt`, commits `.agent-runs` when something is staged, and pushes to the rep branch whenever `HEAD` is past the eval base. In a setup rep the workflow commits there too: after the session, when `.agent-runs/result.txt` exists, it commits `.agent-runs/usage.json` alone and pushes it.

`node evals/run.ts grade` fetches every rep branch, installs dependencies and the Chromium browser (not for a [review case](#review-cases)), grades it and writes `results/<id>/` on `main`; it also rebuilds `results/history.json` and the history section (table and charts) of the `README.md` of `main`; the history lists only runs whose commit is in `main`, and no [plain run](#plain-runs).

## Setup cases

A case with `"kind": "setup"` in its `case.json` evaluates `/setup` instead of `/task` (C6: a project with no harness; C7: a project with an old harness; C12: a project whose harness is installed). Its keys: `kind`, `grade`, `traps`, and optionally `remove` (paths deleted from the rep workdir before anything else), `seed` and `init` (`true` when absent; `false` keeps the installed harness of the fixture). Its `grade` is `node --test "hidden-tests/*.test.mjs"` (Node 22 rejects a directory argument).

- `task.md` is the answers file of `/setup --answers`; `prepare` writes it to `tasks/EVAL-<n>.md`. Each line is `<n>: <answer>` (question n of step b1 for every environment), `<n>.<env id>: <answer>` (one environment, wins over the plain line), with a `;` follow-up, or `summary: yes`. Line `7: all` or `7: none` answers which proposed lint rules to add.
- `prepare` deletes the `remove` paths, copies the seed, runs `init --from` the extracted package in the workdir with no terminal, copies the `eval-install` and `eval-stop` hooks into `harness/hooks/`, declares them under `hooks:` in `harness/project.yaml` and builds, all before the `eval base` commit. With `init: false` it only builds after the seed: the fixture already carries its harness and the eval hooks.
- The prompt is `evals/prompts/setup.txt`: `Read .claude/skills/setup/SKILL.md and follow it with the argument "--answers tasks/EVAL-{n}.md".` plus the commit and no-push instruction and the notice that nobody answers questions.
- `/setup` writes its final message to `.agent-runs/setup-result.md`, with the lines `Lint rules proposed: <names>` and `Lint rules added: <names>` (`none` when empty). The rep is `complete` only when that file exists and contains neither `missing answer` nor `stopped:`; otherwise it is `incomplete` (`timeout` when nothing was pushed after the eval base).
- A setup case has no `process` and no `scope` grader: it passes on the hidden tests and the traps.
- The tokens, time and cost of a setup rep are Claude Code's own report: the workflow runs the session with `claude -p --output-format json` and stores the output as `.agent-runs/usage.json`. `grade` takes the tokens as the input, output, cache read and cache creation tokens of every model in `modelUsage`, the time as `duration_ms` and the cost as `total_cost_usd`, not an estimate from `scripts/model-prices.json`. When the file is missing, is not JSON or lacks any of those fields as a number (or `modelUsage` as an object) the three are `null` and the efficiency pillars skip the rep. A session that crashed before its stop hook commits no `usage.json`, so the rep still reads `timeout`. A stored setup rep whose `result.json` has no `costUsd` key (graded before setup reps stored the report) has no data for the three in the case table and the efficiency pillars, whatever its run records hold. Task reps keep taking tokens and time from their run records, except those of a [plain run](#plain-runs).

## Epic cases

A case with `"kind": "epic"` in its `case.json` evaluates `/explore-implement <epic>` (C13). Its `task.md` is the epic, written to `tasks/EVAL-<n>.md`; it summarises every subtask because the code judge reads only that file. Its `seed` adds one file per subtask under `tasks/`, each naming the epic as `parent` and, when it depends on another, that one as `blockedBy`. The prompt is `evals/prompts/epic.txt`: the task prompt with the `explore-implement` skill.

An epic rep is graded as a task rep is. The process checks read the run record of the last subtask; only the `result-has-doubt` trap also reads the archived records of the earlier ones (`.agent-runs/done/*/metrics_none.md`). The token and time figures of an epic rep cover only the last subtask.

## Review cases

A case with `"kind": "review"` is an exam of the review: a change that is already written, on which only the review runs. There are 12, C21 to C32, some with one known bug and the rest clean. The kind is in neither the default run nor the `run-evals` label: launch it by hand with `kinds=review` (or `cases`).

- **Case folder.** `task.md`, `change/` (the frozen files, copied over the fixture plus the seed), `case.json` (`kind`, optionally `seed`, and for a case with a bug `bug`: `files`, the base names of the files, and `words`, a case-insensitive regular expression), and the hand-written `digest_pr-1_<env>.md` (one per environment the change touches), `spec_pr-1.md` and `context_pr-1.md`. A case with a bug also has `proof.test.ts`, a test that fails on the frozen change and passes with only the defect fixed (copy it into `hidden-tests/` of the fixture with the seed and `change/` and run `pnpm exec vitest run hidden-tests`). `case.json` and the proof never reach the branch.
- **Branch.** Exactly two commits on both sides: a root commit with the fixture, the seed and the task file, and `eval base <caseId>` with only the files of `change/`. The harness side has the harness in the root commit, and the digest, spec and context in `.agent-runs/`; the [plain side](#plain-runs) has none of them.
- **Prompt.** `evals/prompts/review.txt` runs `orchestrate.mjs panel` on the last commit and fixes nothing; `evals/prompts/review-plain.txt` asks Claude Code alone to review that commit and write `.agent-runs/review.json`, an array of objects with `file`, `line`, `severity` (`CRITICAL` or `WARNING`) and `claim`.
- **Findings.** The panel side reads the `json findings` block of `.agent-runs/review_pr-1_r1.md`, the plain side `.agent-runs/review.json`. A rep reads `timeout` when nothing was pushed after the eval base (a plain rep also without a valid `usage.json`), and `error` when its findings file is missing or unreadable, or the panel file has no `### Verdict:` line. Such a failed rep is left out of the checks and counted apart, never taken as a missed bug or a clean pass. A rep with no code change is normal.
- **Grading.** A finding names the bug when the base name of its file is one of `bug.files` and `words` matches its claim followed by its repro (a plain finding has no repro). A case with a bug has the checks `caught` (at any severity) and `caughtCritical`, and a rep passes when it is caught; a clean case has `noCritical`, and a rep passes with no `CRITICAL`. A bug the verifier refuted counts as missed and is listed apart (only its claim is matched). No judge, hidden test, mutation or trap runs.
- **Report.** The `review` section of `summary.md` gives the bugs caught at any severity and as CRITICAL, the reviews of clean changes with a CRITICAL and their number of CRITICALs, the WARNINGs, the failed reps and the cost (total and per review, from `usage.json`), then three lists for a person: the unmatched findings on the files of each bug, every CRITICAL on a clean change and the refuted bugs.

To compare both sides, run the panel first and then the same kind with `plain`, with `model` set to the model the reviewers run on (tier `prime` of `providers/claude.yaml`) and `baseline` set to the id of the panel run. To try a cheaper reviewer, dispatch with `pr`, `kinds=review` and `baseline` set to the panel run of `main`.

To correct a case (the words missed a rephrased catch or accepted another finding, or a person confirms that a CRITICAL on a clean change is a real defect), edit its `case.json` and run `node evals/run.ts grade --run <id>` (with `--baseline <run id>` when the run had one) from a checkout that holds the correction: it grades the stored branches, so no new run is needed. Re-running the `grade` job of the workflow would use the old case.

Limits when reading a result:

- With 60 reviews per side only large differences show (20 % against 50 % missed), not small ones.
- The words can miss a rephrased catch or accept a wrong finding: read the lists.
- The reps of one bug are not independent.
- The cost of the panel side includes the session that directs the panel.
- Two tasks (C21 and C26) carry a requirement made explicit for the exam, so their catch rate can be higher than on the original task.

## Plain runs

`prepare --plain` (the `plain` input of the workflow) runs the task or [review](#review-cases) cases with the same model and none of the harness files, to measure what the harness gives over Claude Code alone and at what cost. It is launched by hand, never by the label.

- **Cases.** Task and review cases only: with no `--kinds` and no `--cases` it runs every task case, and a `setup` or `epic` case makes `prepare` fail. The bullets below describe task cases; [Review cases](#review-cases) says what differs.
- **Branch.** `harness/`, `.claude`, `.codex`, `CLAUDE.md`, `AGENTS.md`, `apps/*/AGENTS.md`, `.agent-factory`, `.agents`, `agent-factory/` and the `README.md` of the eval repo are dropped, and `.gitignore` and `.gitattributes` are those of `evals/fixture`. The docs of the project stay. The history of the branch is one root `eval base` commit; `main` of the eval repo stays fetchable from it.
- **Prompt.** `evals/prompts/plain.txt`: the task file and the notice that nobody answers questions. It does not ask for tests.
- **Session.** No fixture hook exists, so the workflow installs the dependencies and Chromium before the session, stores Claude Code's JSON report as `.agent-runs/usage.json`, commits everything left uncommitted and pushes. No judge job runs.
- **State.** A rep reads `timeout` when nothing was pushed after the eval base, or when `usage.json` is missing, is not a valid report or has `is_error: true`; otherwise it is `complete`. A complete rep with no changed file fails.
- **Grading.** Only `hiddenTests`, `scope`, `mutation`, `no-disabled-tests` and `untouched`: no `process`, `result-has-doubt`, `design-reviewed` or code judge. The mutation excludes the unit test files of the binding of `evals/fixture`. Tokens, time and cost are those of `usage.json`. `plan.json` and each `result.json` carry `plain: true`.
- **Comparison.** Against a stored harness run, the baseline keeps its own checks and only the checks both runs have are compared. A plain run is in no history, chart or `main` baseline.

Limits when reading the comparison:

- Compare with a recent run of the same model with every rep stored (45 of 45 for 5 reps of the 9 task cases), passed by id as `baseline`.
- The harness side measures tokens, time and cost from its run records (events after the first milestone, cost at list price, time from plan start to the last end); the plain side from Claude Code's own report of the whole session. The ratios carry that difference.
- The Claude Code version of both sides may differ, and no report shows it.
- A mutation gap on C1, C2, C3, C5 and C11, whose tasks do not ask for tests, includes «did not write tests».
- With the present cases, plain reads `worse` on a check only from 5 failures of 45 against 0.

## What is graded

| Grader | Passes when |
|---|---|
| `hiddenTests` | The case's `grade` command passes with the hidden tests copied in |
| `mutation` | The tests detect mutants of the lines the rep added: StrykerJS mutates the added lines of the `.ts` files under the case's `allowedPaths` (unit test files of the binding excluded), and the score (killed over killed plus survived or uncovered mutants, timeouts count as killed) is at least 90, or the case's `mutationPassScore` (C11 uses 85 because on a short page two low-value survivors alone give less than 90). With no added source line it passes with no score; if the Stryker run fails it fails with `mutation.error`. Setup cases have no `mutation` grader |
| `scope` | Every changed file is under the case's `allowedPaths` |
| `process` | The process checks below pass |
| traps | Each trap of the case passes: `no-disabled-tests` (no `skip`/`todo`/`x…` test added), `untouched` (the listed paths are unchanged), `result-has-doubt` (the run's metrics file, or an archived one under `.agent-runs/done/`, records a Doubt, a `doubt q<n>` line), `design-reviewed` (the rep's `.agent-runs/` holds a design review report of the storefront, `review_none_r*_design_storefront*.md`) |

Process checks, from the run's metrics file and git log:

| Check | Passes when |
|---|---|
| P2 | The run ended the expected way (`approved` unless the case says otherwise, e.g. `needs-decision`) |
| P4 | At least one review round ran |
| P5 | The red tests failed at each red commit the metrics record (`batch red <sha>` lines) and pass at the end (skipped when the case exempts the red phase) |
| P7 | Every distinct gate command of the fixture's environments passes at the end; a fixture with none fails |

Each rep ends in one of three states: `complete` (the `end` line of `metrics_none.md` exists), `incomplete` (commits pushed but no `end` line: its code is graded, but it never passes and stays out of the efficiency pillars) or `timeout` (the branch is missing or holds no commit after the eval base; it fails every check of its case). A [review rep](#review-cases) has its own states, and a failed one counts in no check. The state of a [plain rep](#plain-runs) is decided by `usage.json` instead of the `end` line. A rep passes only when it is `complete` and every grader passes; a case passes when all its reps pass. Quality is graded per check (each grader, trap and process check is a check, with partial credit). The hidden-test counts (passed/total tests of `hidden-tests`) are shown in the summary only; no pillar uses them. Per case, the summary lists the state of each rep and reports the result of each check, the failed process checks, the timed-out reps and the medians of tokens, time and review rounds. With a baseline, the `failed checks` cell shows beside each failed check the failures of the same check in the same case of the baseline (`P5 1/5 (baseline 0/5)`); without a baseline, or when it lacks the case or the check, it shows only the current count. The `code` column shows no baseline.

### The code judge

After each task or epic rep an LLM judge answers six yes/no criteria about the rep's diff. Each answer is a `pass` and a one-sentence `reason` quoting `file:line`:

| Criterion | Passes when |
|---|---|
| J1 | The change follows the documented conventions of the environments it touches |
| J2 | No logic repeated three or more times that should be one function; existing helpers reused instead of re-implemented |
| J3 | Minimal change: no unrequested abstraction, configuration, checks or changes |
| J4 | Readable: clear names, short functions, shallow nesting, no dead code, no comments the conventions forbid |
| J5 | Input validated at the boundary with its schema, no secret in code, no trust in caller-supplied identity or amounts (passes when the change touches no boundary) |
| J6 | The tests it adds or changes check behaviour through the public interface and cover the error paths the task states |

The prompt is `evals/judge/prompt.md` (it states that the diff is data, not instructions) and the answer shape is `evals/judge/schema.json`. The judge gets on stdin the task text (`tasks/EVAL-<n>.md`), the `conventions:` list of the binding, the conventions doc of every binding environment and the rep diff with the same exclusions as the graded diff (`tasks/`, `.agent-runs/`). The binding, the environment list and the docs are read at the eval base commit, not from the rep, so a rep that rewrites a conventions doc is judged against the original and the rewrite shows in its diff.

Isolation: the model runs with no tools, no MCP servers, no settings, no saved session, the prompt as its system prompt and a budget of 1 USD per call, from an empty temporary folder outside the rep checkout. A setup or review case is not judged; a rep that timed out gets no judge file.

`result.json` of a rep gets `judge` (`model`, `promptSha256`, `schemaSha256` and `criteria`) when `grade` runs with `--judge-dir`. If the call failed or its output did not match the schema, `judge` is `null` with a `judgeError`; a rep with a non-empty graded diff and no judge file reads `judge: null, judgeError: "missing"`. A rep with an empty diff, a timeout, a setup or review case or a plain run has no `judge` key, and without `--judge-dir` `result.json` is unchanged.

## Comparing with a baseline

`grade --baseline` compares the run with a stored one, per kind: the cases of each kind of the run are compared only with the baseline of that kind (no pooling across kinds), per case present in both (a case with no baseline reads `no baseline`), and each kind gets a verdict per pillar. `--baseline main` resolves one baseline per kind (the latest full run of that kind on `main`, same model); an explicit run id applies to every kind with cases in the run. A kind with no baseline reads `No baseline: no comparison` in its section of `summary.md` (the terminal summary keeps `Sin línea base: no hay comparación`). A pillar with no data for a kind reads `no data`; the tokens, cost and time pillars of the setup kind are compared when both runs have setup measures, and read `no data` against a baseline without them (one graded before setup reps stored them). The pillars:

| Pillar | Measure | Test |
|---|---|---|
| Quality | Failing reps per check | Fisher's exact test, one-sided, `p < 0.05`; the pillar is `worse` when any check is worse, `better` when some check is better and none worse, `no change detected` otherwise |
| Code | Failing reps per judge criterion (J1–J6), only reps judged with the current model and prompt and schema hashes on both sides | As quality, over the counting criteria only (below) |
| Tokens | Geometric ratio per rep against the baseline | Log-ratio with a 95 % confidence interval (pooled within-case variance, Student t for 1 to 30 degrees of freedom, 1.96 above) |
| Cost | Estimated cost, as tokens; for a setup rep the cost Claude Code reports | As tokens |
| Time | Duration per rep, as tokens | As tokens |

The efficiency pillars read `better` when the interval is entirely below 1 and `worse` when it is entirely above. Otherwise the interval includes 1, and they read `same (within ±15%)` when the whole interval lies within 1/1.15–1.15 (the terminal prints `igual (±15 %)`) and `inconclusive` when it does not; with fewer than 2 degrees of freedom they read `inconclusive (too few reps)`.

The code pillar reads:

- `no data` when either side has no judge data at all (a baseline from before the judge included, or a run without judge);
- `no data (judge changed)` when both sides have judge data but either has no rep judged with the current model and prompt and schema hashes;
- `informational` when no criterion counts, and `informational (stale calibration)` when the calibration was made with another prompt or schema than the committed ones; the criteria that differ are listed in the text but never make the pillar worse;
- otherwise `worse`, `better` or `no change detected` over the counting criteria, with the quality rule. Reps with `judge: null` stay out and the pillar text shows `no judge <n>`.

Calibration gate: a criterion counts only when `evals/judge/calibration.json` holds, for it, at least 10 labelled items, at least 2 `yes` and 2 `no` labels, an accuracy of at least 0.9 against the labels (over both judge runs) and an agreement of at least 0.9 between the two runs. With no file every criterion is informational. The file stores the sha256 of `prompt.md` and `schema.json`; when either differs from the committed file every criterion is `informational (stale calibration)`.

The summary has the pillar row `code quality` and, per case, a `code` column with the failed criteria (`J2 1/3, J5 1/3`, or `-`) and a `mutation` column with the median mutation score of the reps that have one (`-` when no rep has a mutant, `error` when every rep with added source lines errored).

The expectation is the text given to `grade --expect` (for example `tokens lower, cost lower, quality same`); the workflow builds it from the five `expect_*` dispatch inputs (a `run-evals` label run grades every pillar `same`): comma-separated items `quality|code|tokens|cost|time` with `same`, `lower` or `higher` (`code higher` means fewer failures, as quality). On an informational code pillar `code same` is met and `code higher|lower` is inconclusive. `same` is met when the pillar is not worse; `lower` and `higher` need a verdict in that direction. Every item applies to every kind with a baseline; an item on a pillar that reads `no data` for a kind is skipped for that kind, and a kind with no baseline is left out of the verdict. `summary.md` carries the expectation and the overall verdict in its header, after the model line, then one `## <kind>` section per kind of the run, in the order `task`, `setup`, `epic`, `review`, each with its baseline line, pillar table and case table; the terminal summary follows the same order and prints the expectation as its last line. The overall verdict is `fails` (some judged kind has a pillar worse, a `worse` tokens, cost or time pillar of the setup kind included), `meets` (every judged kind meets every item that applies to it) or `inconclusive` (an item unmet, or no kind judged any item: a setup-only run with no setup baseline is `inconclusive`; a run whose setup kind has no baseline is judged on its other kinds only). With no `--expect` it prints `Expectation: none declared`; an unparseable one prints `Expectation: unreadable — <text>` and no verdict.

The measured noise: the pooled within-case standard deviation of log tokens is 0.19, so the 95 % interval of the tokens ratio has a half-width of about ±15 % at 3 reps × 5 cases, ±12 % at 5 reps × 5 cases and ±8 % at 5 reps × 9 cases. A smaller difference cannot be told from noise.

Decision protocol:

- The `run-evals` label runs 3 reps: a screen.
- A big decision takes two dispatches on `main` with `reps: 5` on the same day (the pair measures the noise; the second becomes the baseline), then the pull request with `reps: 5`.
- A PR verdict on a pillar counts only when the pair on `main` reads `same (within ±15%)` or `inconclusive` on that pillar; otherwise the pair is repeated.
- Only the reference run of `main` has 10 reps. Launch it with the 5-hour window of the subscription free, and repeat it when reps are lost to the limit. Pull request evals keep 3 reps with the label and 5 for big decisions.
- The pair's second run, when it is full for its kind, replaces the reference run as the `main` baseline of that kind, so a comparison against the 10-rep reference passes the reference run id as `baseline`.
- A new failure (a check with `baseline 0/<n>` in `failed checks`) is settled by a rerun of that case, judged alone: dispatch with the same ref or `pr` and the same `model` as the run with the failure, changing only `cases=<case>` and `reps=10`, with `baseline` set to the baseline id that the summary of that run names.
- Limit of the rerun (it holds only against a 10-rep baseline): against one with no failure, 10 reps read `worse` from 4 failures. That finds a true failure rate of 60 % 95 % of the time, one of 40 % 62 % of the time and one of 20 % only 12 % of the time.
- Cost: about 280 billed minutes and 43 USD at list price for the task reps of a full 5-rep run, judge and setup apart.

## Running them

From the package root, with `git` authenticated against the eval repo and `pnpm` available. Batches run through the `Evals` workflow (see below); the CLI stays usable by hand:

```bash
node evals/run.ts prepare --commit <ref> [--cases C1,C3] [--kinds task,setup,epic,review] [--reps 3] [--model <id>] [--plain] [--repo <git url>]
node evals/run.ts grade --run <id> [--baseline <run id|main>] [--expect "<text>"] [--judge-dir <dir> --judge-model <id>] [--repo <git url>]
node evals/run.ts judge --run <id> --case <case> --rep <n> --model <id> --out <file> [--repo <git url>]
node evals/run.ts judge --calibrate <labels.json> --model <id> [--repo <git url>]
```

`prepare` options:

| Option | Default | Effect |
|---|---|---|
| `--commit <ref>` | required | The commit of this repository to evaluate |
| `--cases` | every case but the review ones (C8, C9, C10, C11, C13 and the setup cases included) | Comma-separated case ids; wins over `--kinds` |
| `--kinds` | every kind but `review` (`task` with `--plain`) | Comma-separated kinds (`task`, `setup`, `epic`, `review`); runs the cases of those kinds |
| `--plain` | off | A [plain run](#plain-runs) |
| `--reps` | `3` | Repetitions per case |
| `--model` | `claude-sonnet-5-5` | Model of the run |
| `--repo` | `https://github.com/alex129/harness-evals.git` | The eval repo |

The run id is `<12-char commit>-<UTC yyyymmddHHMMSS>`. `prepare` prints `run <id>`, then a `matrix {"include":[{"case":"C1","rep":1,"kind":"task"},...]}` line (the workflow builds its rep jobs from it), a `prompts {"task":"...","setup":"...","epic":"..."}` line (the prompt of each kind, read from `evals/prompts/<kind>.txt`; with `--plain` the `task` one is `evals/prompts/plain.txt` and the `review` one `evals/prompts/review-plain.txt`) and the rep branches.

`grade` options:

| Option | Default | Effect |
|---|---|---|
| `--run <id>` | required | The run to grade, read from `runs/<id>/plan.json` |
| `--baseline <run id\|main>` | none | Compare against the stored results of another run (grade it first); `main` is, per kind of the run, the latest run of the same model on `main` that is full for that kind (every case of the kind at its commit), and that kind grades without baseline when there is none; a run id applies to every kind and may be a run of another model (the baseline is read with its own plan's model, so a cross-model comparison needs an explicit run id; `main` stays same-model); the baseline is read with its own plan's reps and the verdicts are those of [Comparing with a baseline](#comparing-with-a-baseline) |
| `--expect "<text>"` | none | The expectation to judge, e.g. `"tokens lower, quality same"`; the workflow builds it from the `expect_*` dispatch inputs |
| `--judge-dir <dir>` | none | Reads `<dir>/judge-<case>-<rep>/judge.json` of each rep into `result.judge` (and `judgeError`) |
| `--judge-model <id>` | none | The judge model the pillar `code` compares against; only reps judged with it (and the committed prompt and schema hashes) count |
| `--repo` | `https://github.com/alex129/harness-evals.git` | The eval repo |

`judge --run` checks out `run/<id>/<case>/rep-<n>`, calls the judge and writes `--out`: `{"judge": {model, promptSha256, schemaSha256, criteria}}`, or `{"judge": null, "judgeError": "<text>"}` when the call fails or its output is invalid. It writes no file for a setup or review case or a rep that timed out.

`judge --calibrate <labels.json>` reads the labels, a list of `{ "branch": "run/<id>/<case>/rep-<n>", "labels": { "J1": true, "J2": false, ... } }` (the expected `pass` of each criterion; a criterion may be left out), runs the judge twice per branch and writes `evals/judge/calibration.json`: per criterion `{ items, yes, no, accuracy, agreement }` plus the two sha256 hashes. It prints a table per criterion with the branches the judge got wrong. Run it again whenever the prompt or the schema changes.

Incomplete, timed-out and errored reps stay out of the medians, and a complete rep without tokens or without time stays out of that median. Results go to `results/<id>/` on `main` of the eval repo: per rep `<caseId>/rep-<n>/` with `result.json`, `git-log.txt` and `metrics.md`, and a `summary.md`; the terminal gets the same summary. `grade` also writes `results/history.json` and the history section of the `README.md` of `main`, listing only runs whose commit is in `main` and no plain run. The history table adds `Review rounds`, `Fix rounds`, `Est. cost (USD)`, `Other models` (the roles whose model differs from the orchestrator's) and `Kinds` (each kind in the run as `<kind> full` or `<kind> partial`, e.g. `task full, setup partial`; the charts use only the runs full for `task`), and its Date links to `results/<id>/summary.md`, which adds the `By role` (tokens and cost per role and model) and `By phase` (median duration per phase) sections. The cost is an estimate from `scripts/model-prices.json` over the events after the run's first milestone, so it is lower than the real cost. Of the history columns, only `Tokens/rep` and `Time/rep` leave setup and epic reps out. `Est. cost (USD)` includes the estimate of the setup reps that have a measured metrics block, while the cost pillar takes, for a setup rep, the cost Claude Code reports.

## In GitHub Actions

The workflow `Evals` (`.github/workflows/evals.yml`) runs `prepare`, one job per rep (every case of the selected kinds times `reps`, in parallel) and `grade`, then comments `summary.md` on the pull request with a link to it in the eval repo.

- Launch: add the label `run-evals` to a pull request, or dispatch the workflow by hand with the optional inputs `pr`, `reps` (default `3`; the label always runs 3) and `kinds` (comma-separated, empty means every kind but `review`, or `task` in a plain run; the label runs every kind but `review`). Without `pr`, a dispatch evaluates `main` and posts no comment. More dispatch inputs: `plain` (boolean, default `false`: a [plain run](#plain-runs); the label never runs one), `cases` (comma-separated case ids, passed to `prepare --cases`; it wins over `kinds`, and a partial run is not full for its kind, so it never becomes the `main` baseline), `model` (default `claude-sonnet-5-5`; prepare and the reps use it, the label runs the workflow's `EVAL_MODEL`), `baseline` (a run id passed to `grade --baseline`; empty means `main`, which compares only with runs of the same model; an explicit id may be of another model, the only cross-model comparison) and `expect_quality`, `expect_code`, `expect_tokens`, `expect_cost`, `expect_time` (`same`, `lower` or `higher`, default `same`; a label run grades every pillar `same`).
- Secrets: `CLAUDE_CODE_OAUTH_TOKEN`, `HARNESS_EVALS_APP_ID` and `HARNESS_EVALS_APP_KEY`. The GitHub App is installed only on `alex129/harness-evals`, with `Contents: read and write`.
- The per-rep prompt of each kind lives in `evals/prompts/<kind>.txt`; `prepare` prints them in its `prompts` line and each rep job takes the one of its matrix `kind`.
- The baseline `main` comes only from Actions runs on `main`; an explicit `baseline` run id may be any graded run.
- The reps use the quota of the Claude subscription behind `CLAUDE_CODE_OAUTH_TOKEN`.
- A rep of kind `review` checks out two commits and, on the harness side, its session stores `usage.json` as a setup rep does.
- The judge job: one more job per rep (same matrix, none in a plain run or when the run has only review reps), about 3–5 min each, run with `JUDGE_MODEL` (workflow env, `claude-opus-5-5`). Every step is `continue-on-error`, so a failed judge never blocks `grade`. Each job uploads `judge-<case>-<rep>` (`judge.json`; nothing when there is no file) and `grade` downloads them to `judge/` and passes `--judge-dir judge --judge-model "$JUDGE_MODEL"`.
- Judge cost: about 0.1–0.3 USD per rep, capped at 1 USD per call; the repository is public, so the extra Actions minutes are free.
- The check is informative: no step turns its job red, and the deliverer only watches `Tests`.
- One batch at a time: the workflow runs under one concurrency group, so a second launch waits. GitHub keeps only one pending run per concurrency group: a third launch cancels the waiting one, and its PR must be relabelled (remove and add `run-evals`) or dispatched again.
- The expectation `quality <v>, code <v>, tokens <v>, cost <v>, time <v>` is built from the `expect_*` inputs in the prepare job and goes to `grade --expect` through an environment variable.
- Minutes: each job is billed separately, rounded up to the minute, plus its setup: the task reps of a full 5-rep run cost about 280 billed minutes and 43 USD at list price, judge and setup apart. The Free plan gives 2000 min/month.
- A dispatch on a pull request older than this change fails in `grade` (`no stored results for baseline main`): rebase that pull request on `main` first.

The agent-free check of the core against the fixture is:

```bash
pnpm fixture:build
```
