---
name: harness-eval
description: Run a harness eval matrix in the cloud, one session per repetition, and grade it. Use only when the user explicitly orders an eval run.
---

# Harness eval

Run only on the user's explicit order. Arguments: the commit to evaluate, the case ids, the repetitions, the model, and optionally `--parallel` (default 5), `--timeout` in minutes (default 60) and a baseline run id.

## Steps

1. Set up, before anything else: attach the eval repo with push access (`add_repo`, owner `alex129`, repo `harness-evals`, access `push`) and run `pnpm install --frozen-lockfile` in the agent-factory checkout. If either fails, stop, report the reason and launch nothing.
2. Run it only when no other run's rep sessions are still pending: `prepare` moves the harness on `main` of the eval repo. Run `node evals/run.mjs prepare --commit <ref> --cases <ids> --reps N --model <id>`. It prints the run id and one branch `run/<id>/<caseId>/rep-<n>` per repetition, and writes `runs/<id>/plan.json` on `main` of the eval repo.
3. State how many sessions you will create, then launch them.
4. For each branch call `create_session` with:
   - `source_url`: `https://github.com/alex129/harness-evals`
   - `source_revision` and `outcome_branch`: the branch
   - `model`: the explicit model id
   - `prompt`, verbatim, with `n` the case number (case `C3` gives `EVAL-3`); read `kind` from `evals/cases/<id>/case.json` in the agent-factory checkout: when it is `setup`, use
     `Read .claude/skills/setup/SKILL.md and follow it with the argument "--answers tasks/EVAL-n.md". This is a harness eval run: when it ends, commit every change in one commit and never push. This run is unattended: nobody answers questions.`
     otherwise:
     `Run the task skill with the argument "EVAL-n --no-pr". This is a harness eval run: commit at every commit point and never push. This run is unattended: nobody answers questions.`
   - no `environment_id`: the session inherits yours. Its fixture hooks install dependencies and push the branch; never push for it.
5. Launch in batches of `--parallel` sessions; start the next batch when the current one is done.
6. Wait with `get_session` and its `status_bucket` until each session is done: any `status_bucket` but `working` (`blocked`, `review_ready`, `completed`, `failed`) counts as done.
7. Call `archive_session` on every session still unfinished after `--timeout` minutes: it is a timeout only when it pushed nothing after the eval base, otherwise it is incomplete. Archive every session before grading.
8. Run `node evals/run.mjs grade --run <id> [--baseline <run id>]`.
9. Report `results/<id>/summary.md` (on `main` of the eval repo) and the terminal summary.

## Failure

If `create_session` fails (for instance the eval repo lacks the Claude GitHub App or cannot be attached), say so with the reason and launch nothing more.
