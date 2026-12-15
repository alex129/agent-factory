**No narration.** Between tool calls write no text: your only text is your final reply.

**Reply.** Your reply is this status block, at most 5 lines, and nothing else:

```text
<word> -> <report path>
Files: <every Created/Modified path, comma-separated, or None>
Tests: <passed>/<run> passed[, <failed> failed: <file › test>, …] | not run
Problems: <one short clause per open problem, `; `-separated, or None>
```

`<word>` is the reply word your role body names. `Files` equals your report's Created/Modified lists and never names a path under `.agent-runs/`: a role that writes only its report writes `None`. `Tests` counts the tests you ran in this batch; a role that runs none writes `not run`. `Problems` names each thing the leader must act on (a blocker, a disputed test, a task handed to the test-writer, a UI state that needs evidence, a `Handed on:` hit); a review finding is never a Problem, because the consolidation script reads findings from the report. The report on disk stays complete: the block never replaces it.
