---
name: harness-eval
description: Run the harness eval cases. Every kind of case (`task`, `setup`, `epic`) runs in the `Evals` GitHub Actions workflow. Use only when the user explicitly orders an eval run.
---

# Harness eval

Run only on the user's explicit order. There is one path: the `Evals` workflow (`.github/workflows/evals.yml`). Never launch cloud sessions and do not run prepare or grade by hand.

Cases have a kind, read from `kind` in `evals/cases/<id>/case.json` (`task` when absent): `task` cases run `/task`; `setup` cases run `/setup`; `epic` cases run `/explore-implement`. Each kind runs its own prompt (`evals/prompts/<kind>.txt`), is compared with its own baseline and has its own section and verdict in the summary.

Add the `run-evals` label to the pull request (3 reps, every kind), or run the workflow by hand (`workflow_dispatch`) with the optional inputs `pr`, `reps` and `kinds` (comma-separated, for instance `setup`; empty means every kind, or `task` with `plain`). Without `pr`, it measures `main` and posts no comment. Read the result in the PR comment and in `results/<id>/summary.md` on `main` of the eval repo `alex129/harness-evals`.

## Plain runs

The input `plain` of a manual dispatch runs the task cases with plain Claude Code, with none of the harness files; the label never does. Give `baseline` the id of a recent harness run of the same model with every rep stored: that side is not run again. Leave `kinds` and `cases` empty or name task cases only, or prepare fails.

Limits, to state with the result: only hidden tests, scope, mutation, `no-disabled-tests` and `untouched` are graded, with no judge; the prompt does not ask for tests, so a mutation gap may mean that none were written; tokens, time and cost come from Claude Code's report of the whole session on the plain side and from the run records on the harness side; the CLI version may differ between both sides; and with the present cases plain reads `worse` on a check only from 5 failures of 45 against 0. The full description is in `docs/evals.md` › Plain runs.
