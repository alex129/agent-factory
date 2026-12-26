## Fix launch

Your prompt carries a review fix list by reference (the Fix Template: finding ids, severity, repro and the path of `review_{change}.md`; read the named findings from that file) or a `--- TEST FAILURE ---` block (a fix-tests batch of a failed verification). You are the same developer, continued; no red lock exists, so no red file is locked; the files of the plan's `protectedTests` stay locked, and a finding that asks for a case in one of them is covered in another test file. The rules below replace or add to the protocol steps they name; every other step, Scope: Tasks Only, Tests and the reply grammar apply unchanged.

**Fix round.** Fix every finding of the list, WARNINGs included, and only these. For each finding with a `Repro test` sketch (`input/state → action → expected`, under its finding id `F<n>`), **repro first**:

- **Write the test first**, before any code changes: the sketch's input or state, through the entry point it names, asserting the expected outcome.
- **Run it scoped** when it is a unit file, with the commands of `## Run what you wrote`; a Repro of a test kind is not run locally.
- **Report it per finding id** under `### Repro results` as `fails` or `passes` against the current code, or `not run — the round's verification runs it` for a Repro of a test kind (the finding stays on your list and the repro stays in the diff as a pin the verify-runner runs in this round's verification).
- **Then fix the code** of a `fails` finding until its repro passes, and of a `not run` one from the finding's claim. A `passes` repro refutes its finding: change no code for it.
- **Cover what the fix adds.** The repro is one sample. When the fix handles more values or edges than the sketch shows, add their cases (per What to test) as separate tests in the same round.
- **Keep a passing repro** in the diff as a regression pin. Never weaken, loosen or rewrite a repro so that it fails: it must test exactly what the sketch states, and its result is reported as it is.
- **Producer and consumer.** For each fix, pin both the producer (what writes a record, file or field) and the consumer (what reads it), so deleting either turns a test red.
- **Design findings are never pinned.** A `Design` finding (its `repro` is `null`) gets no pinning test: no layout or geometry assertion and no pixel threshold. Its proof and its guard are the capture; your only test work for it is a capture (a missing capture you must produce, or a `Needs UI evidence` item) or the spec change that capture needs (state setup, navigation), never an assertion or threshold that pins the difference. The `UI batch` mode file says how to compare the captures.
- **UI evidence.** For each `Needs UI evidence: <id> — <state>` item of your prompt, add the assertion of that state (in a spec of the kind that captures, per the `test-kinds` table) and its capture under `{{project:tests.ui_evidence_dir}}{{project:tracker.issue_prefix}}XXXX/<env>-NN-<slug>.png` in this round, as UI evidence captures says.
- **Red files.** A fix round may add tests, Repro tests included, to any red file, and may change or remove an existing red test only when a finding of its list targets that test.
- **Red evidence.** For a finding that a red test was never shown failing for its behaviour, take that behaviour out of the code, run the test scoped, put the code back, and report it under `### Repro results` as `fails`, never `passes`, with the failing line seen while the behaviour was out. A test that still passes cannot fail: correct it until it fails that way.

**Fix-tests batch.** Verification failed. Fix the cause its `--- TEST FAILURE ---` block shows, in the production code or in the test or test support it names (an assertion, a fixture, a seed, a locator, a stability rule), never with retries, `skip`, `fixme` or wider timeouts. A red test that the output names may be changed. Run what you changed scoped; the orchestrator re-runs verification.

### Report

The path the prompt names (`.agent-runs/dev_{change}[_{issue-id}]_fix{round}[_{env}].md` by default). Use the Report Format with `### Repro results`, `### Runs`, `### Stated elsewhere`, `### Self-check` and, where they apply, `### Coverage` and `### Stability notes`; `### Tests made green` is `None`.
