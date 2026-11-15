---
name: test-impact
description: "Use when deciding which integration/e2e test files a change can break, to pass them as `impacted` to the {{project:ci.names.preflight}} workflow (`workflow_dispatch` input of `{{project:ci.workflows.preflight}}`) and to fill the PR section \"{{project:reports.sections.impacted_areas}}\". Maps the changed code to the integration folders and e2e areas it can reach, lists the chained e2e pairs, the cross-cutting (WIDE) paths and the per-suite cap. Used by the leader after implementing and before opening the PR: in the `deliver-pr` delivery of interactive `/task` and of the epic-task-implementer routine, and in the nightly repair."
---

# Test Impact

A PR to `{{project:ci.base_branch}}` runs the lean CI level: static checks, unit tests and the burn-in of the test files it changed. The full integration and e2e suites run only in the nightly. To catch the regressions a change causes in tests it did NOT change, the leader picks the **impacted** test files and dispatches the {{project:ci.names.preflight}} with them: changed files run 3 times, impacted files run once, both with retries off.

This skill is a guide, not a rule. The mapping below gives the usual reach of each area; your reading of the diff and the code graph decide. What you leave out is covered by the nightly.

## Procedure

1. List the diff: `git diff --name-only origin/<base>...HEAD`.
2. Map every changed path to its area of the mapping below (entity or feature folder of its environment).
3. Look the area up in the mapping below to get the candidate folders and areas.
4. Confirm reach with the code graph when a mapping row is not enough — a shared helper, a domain event subscriber, a model another entity embeds:
   - `graphify explain <node-id or bare symbol>` — who depends on the changed symbol;
   - `graphify path "A" "B"` — whether two entities connect.
   Never `graphify query "<natural language>"`.
5. Pick concrete files: open the candidate folders and keep the specs that exercise the changed behaviour (a list, create, close or report flow the diff touches). Prefer few precise files over a whole area.
6. Add the chained pair of any file you picked, drop the files that are already in the diff (they run ×3 anyway), and respect the cap.
7. Build the `impacted` JSON and record the areas and files for the PR.

{{slot:test-impact-mapping}}

## `impacted` format

One JSON object with one array per environment of {{project:ci.names.preflight}}, each holding **full repo-relative paths** of existing integration or e2e test files; empty suites stay as `[]`.

- A path that does not exist fails the {{project:ci.names.preflight}} run, naming the path: check every path before dispatching.
- Only integration or e2e test files are valid: never a dependency-project file, a helper, a fixture or a seed. The plan rejects them; the full CI level runs those projects.
- A file already in the diff can be omitted; the plan drops it from `impacted` because it runs ×3 as changed.
- The JSON is passed as a string in `inputs.impacted` of the `{{project:ci.workflows.preflight}}` dispatch.

## PR section "{{project:reports.sections.impacted_areas}}"

Record in the PR body: the areas you chose and why (entity or feature → area, or WIDE), the files per suite, and the result from the {{project:ci.names.preflight}} summary (`impacted 1/1 on M files`, with the run link), or `not executed — <reason>`.
