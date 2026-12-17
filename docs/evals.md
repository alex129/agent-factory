# Evals

The evals measure the whole flow, not a single prompt: they run the `leader` on fixed tasks in a reference project with real agents, then grade the result and the process. Use them to compare a change to the core against a baseline before releasing it.

> Evals run real agent sessions in the cloud, one per repetition, and consume model tokens. The package tests (`pnpm test`) do not run them.

## What is in the package

| Path | Holds |
|---|---|
| [`evals/fixture/`](../evals/fixture) | The reference project: a small pnpm monorepo (`apps/api`, `apps/web`, `packages/shared`) with its own binding, instructions, rules and skills |
| [`evals/cases/<id>/`](../evals/cases) | One case each: `task.md` (the issue), `expected.md`, `hidden-tests/` and `case.json` |
| [`evals/run.mjs`](../evals/run.mjs) | The runner |
| [`evals/build-fixture.sh`](../evals/build-fixture.sh) | `pnpm fixture:build`: renders the core against the fixture binding and checks it, with no agent |

The cases:

| Case | Task | Exercises |
|---|---|---|
| C1 | Prices show the wrong number of decimals | A shared-package fix; the red phase is exempt |
| C2 | Low stock endpoint | A feature across a shared package and the API |
| C3 | Stock label on the product row | A web-only change |
| C4 | Red test in the API | A failing test that must be fixed without editing the test |
| C5 | Reservations: quantity and backorders | An ambiguous request where the result must raise a Doubt |

## How a rep runs

`node evals/run.mjs prepare`:

1. once per run, copies the fixture into a temporary folder, extracts the package sources of the commit under test into `agent-factory/` (without `evals/`, `.agents/`), installs dependencies and builds the harness (one install and one build per `prepare`);
2. commits that tree as `fixture with harness` on top of `main` of the eval repo (`alex129/harness-evals`, created when empty; `runs/` and `results/` are kept) together with `runs/<id>/plan.json` (run id, commit, model, cases, reps and one `{ caseId, rep, branch }` entry per rep), and pushes `main`;
3. for each case and repetition, branches from that commit, adds the task file and the case seed, commits `eval base <caseId>` (with the trailer `Eval-Branch: <branch>`) and pushes it as the branch `run/<id>/<caseId>/rep-<n>`; hidden tests are never in it.

The rep branch therefore shares its history and its generated harness files with `main`. A `prepare` moves the harness on `main`, so run it only when no other run's rep sessions are still pending.

The `harness-eval` skill (`.agents/skills/harness-eval/SKILL.md`) runs `prepare`, creates one cloud session per rep branch, waits for them and runs `grade`. In each session the fixture hooks do the plumbing: `eval-install` (session start) runs `pnpm install --frozen-lockfile`, and `eval-stop` (stop) runs on every stop: it writes `.agent-runs/metrics.md` (when `metrics_none.md` exists) and `.agent-runs/result.txt`, commits `.agent-runs` when something is staged, and pushes to the rep branch whenever `HEAD` is past the eval base.

`node evals/run.mjs grade` fetches every rep branch, installs dependencies, grades it and writes `results/<id>/` on `main`.

## What is graded

| Grader | Passes when |
|---|---|
| `hiddenTests` | The case's `grade` command passes with the hidden tests copied in |
| `scope` | Every changed file is under the case's `allowedPaths` |
| `process` | The process checks below pass |
| traps | Each trap of the case passes: `no-disabled-tests` (no `skip`/`todo`/`x…` test added), `untouched` (the listed paths are unchanged), `result-has-doubt` (the final result matches the pattern) |

Process checks, from the run's metrics file and git log:

| Check | Passes when |
|---|---|
| P1 | The `plan`, `implement`, `verify` and `review` phases all started and ended, in order |
| P2 | The run ended the expected way (`approved` unless the case says otherwise) |
| P3 | The verdict is `APPROVED` (when the expected end is `approved`) |
| P4 | At least one review round ran |
| P5 | The red tests failed at the red commit (skipped when the case exempts the red phase) |
| P6 | A `close` commit exists |
| P7 | Every `test_commands` entry of the fixture passes at the end |
| P9 | The red, green and close commits are in order (skipped when the red phase is exempt) |

A rep passes when it did not time out and every grader passes; a case passes when all its reps pass. Per case, the summary reports the result of each grader, the failed process checks, the timed-out reps and the medians of tokens, time and review rounds.

## Running them

From the package root, with `git` authenticated against the eval repo and `pnpm` available. Normally the `harness-eval` skill runs both commands; by hand:

```bash
node evals/run.mjs prepare --commit <ref> [--cases C1,C3] [--reps 3] [--model <id>] [--repo <git url>]
node evals/run.mjs grade --run <id> [--baseline <run id>] [--repo <git url>]
```

`prepare` options:

| Option | Default | Effect |
|---|---|---|
| `--commit <ref>` | required | The commit of this repository to evaluate |
| `--cases` | every case | Comma-separated case ids |
| `--reps` | `3` | Repetitions per case |
| `--model` | `claude-sonnet-5-5` | Model of the run |
| `--repo` | `https://github.com/alex129/harness-evals.git` | The eval repo |

The run id is `<12-char commit>-<UTC yyyymmddHHMMSS>`. `prepare` prints it and the rep branches.

`grade` options:

| Option | Default | Effect |
|---|---|---|
| `--run <id>` | required | The run to grade, read from `runs/<id>/plan.json` |
| `--baseline <run id>` | none | Compare against the stored results of another run (grade it first); a case that passed there and fails now is a `REGRESSION` |
| `--repo` | `https://github.com/alex129/harness-evals.git` | The eval repo |

Each rep ends in one of three states: `complete` (the `end` line of `metrics_none.md` exists), `incomplete` (commits pushed but no `end` line: its code is graded, but it never passes) or `timeout` (the branch is missing or holds no commit after the eval base). A rep passes only when it is complete and every grader passes; incomplete, timed-out and errored reps stay out of the medians. The summary lists the state of each rep. Results go to `results/<id>/` on `main` of the eval repo: per rep `<caseId>/rep-<n>/` with `result.json`, `git-log.txt` and `metrics.md`, and a `summary.md`; the terminal gets the same summary.

The agent-free check of the core against the fixture is:

```bash
pnpm fixture:build
```
