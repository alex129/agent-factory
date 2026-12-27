Report: <<report>>
Digest: <<digest>>
No reviewer runs tests. The consumers to check when the diff changes a behaviour or a signature are your digest's `## Location knowledge (step 7.8)`, or its `## Location knowledge` in a PR review.
The UI environments are those whose binding declares `ui.source`, whatever their id:
None in this project.
When your environment is one of them, judge whether the block changes what a user sees there; only when it also has a kind whose `Captures` is yes in the `test-kinds` table, judge the captures of the new or changed UI states under `ui-evidence/FRE-XXXX/`. On `harness`, the block's harness prose entries are those the plan names.
