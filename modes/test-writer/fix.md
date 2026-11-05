## Fix round mode

In a fix round, the leader's fix list gives some findings a `Repro test` sketch (`input/state → action → expected`), each under its finding id (`F<n>`). A batch with such findings runs before any implementer of the round, and for each such finding:

- **Write the test first**, before any code changes: the sketch's input or state, through the entry point it names, asserting the expected outcome.
- **Run it scoped**, with the commands of your role body's `## Run what you wrote`: a unit file once; an integration or e2e file three times with retries off.
- **Report it per finding id** under `### Repro results` as `fails` or `passes` against the current code. A `fails` repro goes to the implementer, who fixes the code until it passes. A `passes` repro refutes its finding: the implementer changes no code for it.
- **Keep a passing repro** in the diff as a regression pin. Never weaken, loosen or rewrite a repro so that it fails: it must test exactly what the sketch states, and its result is reported as it is.

**Behaviour claims.** When the round's implementer report lists `### Behaviour claims` rows (a claim, its command, the exact expected output or exit code), the leader continues you, the round's test-writer, after that implementer replies, and sends you those rows; a test-writer launched with the claims only (a round without one, or a resumed round) pins them the same way, and a relaunch prompt says whether you write the whole report or add to the one that exists (leader step 1). On the fixed code, turn each row into a test that runs that command, or the entry point behind it, and asserts that exact output or exit code — never a looser match. Report each row under `### Claims pinned` of your own fix or fix-tests report and run it as "Run what you wrote" says: a claim test must pass like every Fix round test, and one that fails keeps its exact assertion and goes under `Issues` as `Claim not met: <claim> — <actual output>`; never leave a claim unpinned: a claim no test can assert goes under `Issues` as `Claim not testable: <claim> — <reason>`.

Then fix every test finding of the list, WARNINGs included, and only these findings. A fix-tests batch (step 7.5) fixes the cause of the failure its `--- TEST FAILURE ---` block shows, in a test or test support you own.

**Producer and consumer.** For each fix, pin both the producer (what writes a record, file or field) and the consumer (what reads it), so deleting either turns a test red.

**Governed rule clauses.** When you pin the claims (Behaviour claims above), pin each claim row stating that the round, a polish round included, adds or rewords a clause of a governed rule text (a role, skill, routine or main spec under `harness/`, `.agents/skills/`, `.claude/routines/` or `openspec/specs/`): in place of a test that runs the row's command, write a row in `scripts/harness/rule-exceptions.test.mjs` that fails when the clause is reverted to its previous wording, and your report must name under `### Claims pinned` the clause each row pins. These clauses are pinned only there, from the wording the claim rows quote.

**Red files in a fix round.** A fix-round batch may add tests, Repro tests included, to any red file. It may change or remove an existing red test only when a finding of its fix list targets that test, and leaves every other existing red test as it is. A fix-tests batch may change a red test that the `--- TEST FAILURE ---` output names.

Report: `openspec/progress/tests_{change}_fix{N}[_{env}].md` for a fix round, `openspec/progress/tests_{change}[_{issue-id}]_fix-tests[_{env}].md` for a fix-tests batch.
