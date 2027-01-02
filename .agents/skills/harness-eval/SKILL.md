---
name: harness-eval
description: Run the harness eval cases. Every kind of case (`task`, `setup`, `epic`, `review`) runs in the `Evals` GitHub Actions workflow. Use only when the user explicitly orders an eval run.
---

# Harness eval

Run only on the user's explicit order. There is one path: the `Evals` workflow (`.github/workflows/evals.yml`). Never launch cloud sessions and do not run prepare or grade by hand, except to grade a corrected [review case](#review-runs) again.

Cases have a kind, read from `kind` in `evals/cases/<id>/case.json` (`task` when absent): `task` cases run `/task`; `setup` cases run `/setup`; `epic` cases run `/explore-implement`; `review` cases run only the review panel on a change already written. Each kind runs its own prompt (`evals/prompts/<kind>.txt`), is compared with its own baseline and has its own section and verdict in the summary.

Add the `run-evals` label to the pull request (3 reps, every kind but `review`), or run the workflow by hand (`workflow_dispatch`) with the optional inputs `pr`, `reps` and `kinds` (comma-separated, for instance `setup`; empty means every kind but `review`, or `task` with `plain`). Without `pr`, it measures `main` and posts no comment. Read the result in the PR comment and in `results/<id>/summary.md` on `main` of the eval repo `alex129/harness-evals`.

## Plain runs

The input `plain` of a manual dispatch runs the task or review cases with plain Claude Code, with none of the harness files; the label never does. Give `baseline` the id of a recent harness run of the same model with every rep stored: that side is not run again. Leave `kinds` and `cases` empty or name task or review cases only, or prepare fails.

Limits of a plain run of task cases, to state with the result: only hidden tests, scope, mutation, `no-disabled-tests` and `untouched` are graded, with no judge; the prompt does not ask for tests, so a mutation gap may mean that none were written; tokens, time and cost come from Claude Code's report of the whole session on the plain side and from the run records on the harness side; the CLI version may differ between both sides; and with the present cases plain reads `worse` on a check only from 5 failures of 45 against 0. The full description is in `docs/evals.md` › Plain runs.

## Review runs

The kind `review` (C21 to C32) is an exam of the review panel with known bugs. Launch it by hand, never with the label:

- **Panel.** Dispatch with `kinds=review`.
- **Plain «review this».** Dispatch with `kinds=review`, `plain`, `model` set to the reviewers' model (tier `prime` of `providers/claude.yaml`) and `baseline` set to the id of the panel run.
- **A cheaper reviewer.** Dispatch with `pr`, `kinds=review` and `baseline` set to the panel run.

Read the `review` section of `summary.md`: bugs caught, CRITICALs on clean changes, cost, and the lists to check by hand. To correct a case (its words, or a clean change that turns out to be defective), edit its `case.json` and run `node evals/run.ts grade --run <id>` (with `--baseline <run id>` when it had one) from a checkout that holds the correction, on the user's order; no new reps are needed. Re-running the workflow job would grade with the old case.

Limits, to state with the result: only large differences show (20 % against 50 % missed); the words can miss a rephrased catch or accept a wrong finding; the reps of one bug are not independent; the panel cost includes the session that directs it; two cases (C21, C26) have a requirement made explicit. The full description is in `docs/evals.md` › Review cases.
