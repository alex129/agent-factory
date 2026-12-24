# Pull request events in later turns

A pull request event in a later turn (comment, review, merge) is handled by `deliver-pr` › Review comments in later turns, which you read on that event; a merged pull request moves the issue to {{project:tracker.states.done}} (its step 5) before unsubscribing. A change after the block ended `approved` is an ordinary fix round of the loop (`steps/deliver.md` › Changes after approval): after a delivery that ended `done`, write its fix list in `.agent-runs/answer_<deliverer>.md` (`answer_deliver.md`, then `answer_deliver-r2.md`, …) and run `next`.

An event of an earlier issue of the session waits until the current run prints its `done` step, and is handled then, before following its `Next:` line. To handle it, first check out that issue's branch and run `node .agent-factory/bin/run-state.mjs restore <issue>` when the current record is not that issue's; after it, an `explore-implement` loop goes on from the epic.
