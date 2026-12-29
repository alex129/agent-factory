# Run again on an installed harness

This file replaces steps a to e of `SKILL.md`, and what is already set stays as it is, but for the test commands the probe shows failing.

## What is missing

Run `node .agent-factory/bin/check.mjs`; each error or notice is a line of what is missing.

- One `/setup` can write (a missing `security-review` skill or a registration of it, a binding key with no value, a value `check` names as wrong, the linter exclusion) carries what it will write.
- Drift between `harness/` and the generated files is a line `/setup` fixes by running the build, with no developer.
- Any other (for instance another registered skill with no file, or a core out of step) carries the fix `check` gives and is left to the user. Never draft a skill that has no source.

Then prove the test commands as «Prove the test commands» of step f says, before the message: install the missing dependencies and run the probe yourself, writing no versioned file. Each failure is a missing line you write yourself, with the `dir`, command or added check it will write; one that no command can solve is left to the user with its cause.

## What is optional

Read the binding and the project as step a does, never `CLAUDE.md`, `AGENTS.md` or `.agent-factory/previous/`. Add one line per question of step b1 whose result the project lacks, per environment where the question is per environment, except questions 1, 2 and 4, which would replace what is already set. A declined option is not stored: it is listed again on the next run. Question 9 (LSP) is one optional line for the project, listed only when step b1 would ask it. Question 10 is the exception: an environment it applies to is undecided, its line says that a «yes» which does not pick it records the no (`ui.captures: false`), and a recorded no is never listed again. A captures method that step a finds for an environment and the binding lacks gets an optional line of its own, and once accepted its kind is written as step c writes a found one; an environment with `ui.captures: false` gets no such line. A test kind with `captures: true`, no `ready` and a runner that drives a browser gets an optional line of its own, and once picked it gets what step c (**A browser runner**) writes.

## One message

Show both lists as one numbered plain-text message, what is missing first and the optional lines apart. Nothing is written before «yes».

- With nothing in either list, say so and end, writing nothing.
- «yes» (or «sí») writes the missing lines, and the no of each UI evidence line left unpicked.
- «yes, 3, 5» also adds those optional ones. Ask the question of step b1 only for the ones picked, one per message as step b1 says.
- Any other reply prints the message again.
- When the only missing lines are errors left to the user and no optional line is picked, show them and end without writing. The same holds when «yes» picks nothing `/setup` can write and there is no no of question 10 to record.

## Answers mode

`summary: yes` accepts the missing lines. An optional line is added only when its question has an answer that is not a no; with no line it is not added and is no `missing answer`. The `ready` line of a kind has no question, so answers mode does not add it. The no of question 10 is recorded only with a `10` or `10.<env id>` line that says no: with no line, nothing is written for it. Line 7 applies only when question 6 chose a linter in this run: a linter the project already had does not run step g, so it is no `missing answer: 7`.

## Write

One developer launch, with the run record of step c, following steps c to e only for the accepted lines. Each edit is made in the file on disk, never a redraft of it: added lines, and new entries in an existing list or map whatever its form (an empty `[]` or `{}` becomes a block, an inline list gains an item, existing entries stay). The only values replaced are the `false` or `none` of an option the user picked, a value of a picked option that still equals the template binding (for instance `toolchain.unit_test_runner: my-test-runner`), a value `check` names as wrong and a `dir`, `run_file` or unit check the probe shows failing. For a picked `ready` line, the developer also edits in place the config the kind's `run_file` uses to add the browser fallback, or creates it, and writes the spec. A new file (a skill) is drafted and copied as step c says. A refused write leaves the full intended file as a draft, as step c says.

Never write `harness/instructions.md`, `harness/rules/`, `harness/slots/`, an existing skill or a convention template.

## Finish

Go on with step f, whose probe runs again and is corrected until it passes, and where a developer fixes only errors caused by the accepted lines: an error left to the user is not sent to a developer, does not repeat the loop, and goes to the final message with the fix `check` gives. An error or notice `/setup` can write that first appears in step f is shown as a new numbered message (accepted by `summary: yes` in answers mode). Run step g only when this run installed a linter. Run step h without the cleanup record and without the `deterministify` advice, naming the optional things not added.
