---
name: harness-eval
description: Run the harness eval cases. Every kind of case (`task`, `setup`) runs in the `Evals` GitHub Actions workflow. Use only when the user explicitly orders an eval run.
---

# Harness eval

Run only on the user's explicit order. There is one path: the `Evals` workflow (`.github/workflows/evals.yml`). Never launch cloud sessions and do not run prepare or grade by hand.

Cases have a kind, read from `kind` in `evals/cases/<id>/case.json` (`task` when absent): `task` cases (C1-C5, C8-C10) run `/task`; `setup` cases (C6, C7) run `/setup`. Each kind runs its own prompt (`evals/prompts/<kind>.txt`), is compared with its own baseline and has its own section and verdict in the summary.

Add the `run-evals` label to the pull request (3 reps, every kind), or run the workflow by hand (`workflow_dispatch`) with the optional inputs `pr`, `reps` and `kinds` (comma-separated, for instance `setup`; empty means every kind). Without `pr`, it measures `main` and posts no comment. Read the result in the PR comment and in `results/<id>/summary.md` on `main` of the eval repo `alex129/harness-evals`.
