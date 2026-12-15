# Evals

The evals measure the whole flow, not a single prompt: they run the `leader` on fixed tasks in a reference project with real agents, then grade the result and the process. Use them to compare a change to the core against a baseline before releasing it.

> Evals run real agent sessions with the `claude` CLI and consume model tokens. The package tests (`pnpm test`) do not run them.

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

For each case and repetition, `run.mjs`:

1. copies the fixture into a temporary folder, extracts the package sources of the commit under test into `agent-factory/` (without `evals/`), installs dependencies and builds the harness;
2. commits it and pushes it to a local bare `origin`, so the run can branch and commit;
3. runs `claude -p` with the leader on the case's task (`/task EVAL-<n> --no-pr`), with the OpenTelemetry receiver on port `4319` collecting token usage;
4. grades the result.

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

From the package root, with the `claude` CLI installed and authenticated and `pnpm` available:

```bash
node evals/run.mjs --commit <sha> [--baseline <sha>] [--cases C1,C3] [--reps 3] [--model <id>] [--timeout 60] [--resume]
```

| Option | Default | Effect |
|---|---|---|
| `--commit <sha>` | required | The commit of this repository to evaluate |
| `--baseline <sha>` | none | Compare against the stored results of another commit (run it first); a case that passed there and fails now is a `REGRESSION` |
| `--cases` | every case | Comma-separated case ids |
| `--reps` | `3` | Repetitions per case |
| `--model` | `claude-sonnet-5-5` | Model of the run |
| `--timeout` | `60` | Minutes per rep |
| `--resume` | off | Reuse the reps already stored for the commit |

Results go to `evals/results/<commit>/` (git-ignored): one `result.json` per rep and a `summary.md`; the terminal gets the same summary.

The agent-free check of the core against the fixture is:

```bash
pnpm fixture:build
```
