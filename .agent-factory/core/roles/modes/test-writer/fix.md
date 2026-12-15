## Fix round mode

Your prompt carries a review fix list by reference (the Fix Template: finding ids, severity, repro and the path of `review_{change}.md`; read the named findings from that file) or a `--- TEST FAILURE ---` block (a fix-tests batch of a failed verification).

**Repro first.** The fix list gives some findings a `Repro test` sketch (`input/state → action → expected`), each under its finding id (`F<n>`). A batch with such findings runs before any implementer of the round, and for each such finding:

- **Write the test first**, before any code changes: the sketch's input or state, through the entry point it names, asserting the expected outcome.
- **Run it scoped** when it is a unit file, with the commands of `## Run what you wrote`; an integration or e2e Repro is not run locally.
- **Report it per finding id** under `### Repro results` as `fails` or `passes` against the current code, or `not run — the round's verification runs it` for an integration or e2e Repro: that finding stays on the implementer's list and the repro stays in the diff as a pin that the verify-runner runs in this round's verification. A `fails` repro goes to the implementer, who fixes the code until it passes. A `passes` repro refutes its finding: the implementer changes no code for it.
- **Keep a passing repro** in the diff as a regression pin. Never weaken, loosen or rewrite a repro so that it fails: it must test exactly what the sketch states, and its result is reported as it is.

Then fix every test finding of the list, WARNINGs included, and only these findings.

**Fix-tests batch.** Verification failed in a test or test support you own: fix the cause its `--- TEST FAILURE ---` block shows (an assertion, a fixture, a seed, a locator, a stability rule), never with retries, `skip`, `fixme` or wider timeouts. Run what you changed scoped; the leader re-runs verification.

**UI evidence.** For each `Needs UI evidence: <id> — <state>` item of your prompt, add the assertion of that state (in a spec of the kind that captures, per the `test-kinds` table) and its capture under `{{project:tests.ui_evidence_dir}}{{project:tracker.issue_prefix}}XXXX/<env>-NN-<slug>.png` in this round, as UI evidence captures says.

**Design findings are never pinned.** A `Design` finding (its `repro` is `null`) gets no pinning test from you: no layout or geometry assertion and no pixel threshold. Its proof and its guard are the capture; your only work for it is a capture (a missing capture you must produce, or a `Needs UI evidence` item) or the spec change that capture needs (state setup, navigation), never an assertion or threshold that pins the difference.

**Producer and consumer.** For each fix, pin both the producer (what writes a record, file or field) and the consumer (what reads it), so deleting either turns a test red.

**Red files in a fix round.** A fix-round batch may add tests, Repro tests included, to any red file. It may change or remove an existing red test only when a finding of its fix list targets that test, and leaves every other existing red test as it is. A fix-tests batch may change a red test that the `--- TEST FAILURE ---` output names.
