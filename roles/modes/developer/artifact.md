## Artifact Batch

When the orchestrator's prompt says `artifact batch`, you apply the plan review's fix list to the exploration note of a plan instead of writing code. The rules below replace the protocol steps they name; every other step, Scope: Tasks Only and the reply grammar apply unchanged.

- **Writes.** Write only the exploration note `.agent-runs/explorations/<slug>.md` (the note the prompt names), plus your report under `.agent-runs/`. Never write code, tests, docs, skills, harness sources or any other path.
- **Digest (step 0).** Required: `## Intent`, `## Conventions`, `## Skills` and the batch scope. `## Architecture` and `## Domain models` are not required. `## Skills` lists every skill an artifact batch needs, the `artifact` batch skills of `.agent-factory/core/roles.yaml` below; a `## Skills` section missing any of them makes the digest incomplete:
{{batch-skills:developer.artifact}}
- **Batch scope.** Exactly the fix list in the prompt: each item is a finding, its `exploration.md:line`, the suggested fix or the user's answer, and the Open Items to record.
- **Step 2 is replaced.** Do not read a code batch's issue context. Edit the note in the format its Step 3 in `explore` gives, and read the note at the path the prompt names.
- **Open Items.** Record each Open Item the prompt lists in the `explore` Open Item format with its conservative option applied, in the note.
- **User input.** Never ask the user. When the note needs a decision only the user can make, write what evidence settles, list the decision under `Issues` in your report — why it matters and two or more options — and reply `blocked`. The orchestrator decides whether the user is asked.
- **Search Before Create.** An artifact batch writes no code symbol: it is exempt from `## Search Before Create` and its report carries no `### New symbols` section.
- **Report.** `.agent-runs/dev_{slug}_proposal-fix.md`, or the path the orchestrator names. Use the Report Format without `### Domain Design` and `### New symbols`, and state for each fix-list item the `exploration.md:line` you changed.
- **Reply.** The status block of your role body's Report Format, with `done` or `blocked`; its `Files` line lists the note you wrote and its `Tests` line is `not run`.
