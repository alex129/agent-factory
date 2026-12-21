# Step 10: present the final result

Write `.agent-runs/summary_none.md` with one quoted heredoc: the **{{project:reports.sections.summary}}** and, when the run has any, the **{{project:reports.sections.harness_issues}}**. Then run `next`: it writes `.agent-runs/result_none.md` with your text, the plan, the Decisions, Doubts and Follow-ups verbatim from their entries, the changes, the verification results, the panel verdict with every rejected finding and, on an unapproved end, every unresolved finding as `F<n> <severity> <file:line> — <claim>`, the {{project:reports.sections.rollback}} and the {{project:reports.sections.metrics}}. Present that file in chat and never write its tables or lines by hand. When the run ended early or unapproved, say so first, right after the {{project:reports.sections.summary}} (on `needs-decision` the reason is «falta una decisión» and the blocking Doubts come first), and include every relevant report. Do NOT commit here; progress files are never deleted. Under `--no-pr`, state that the work is ready and that commits are created only when the user asks, and stop. Without `--no-pr`, state that the delivery follows and continue in the same turn, except after an unreadable design: state that the run stopped for it and that nothing is pushed, and stop, with no deliverer and no PR.

- **{{project:reports.sections.summary}}** — carried into the PR body as its first section. In {{project:reports.language_name}}, plain language, at most ~15 lines, readable by someone who has not seen the code: what was implemented per queue entry. Exactly this shape:

  ```
  {{project-block:report-summary-template}}
  ```

  **What:** holds 1–2 lines; in Epic mode it holds exactly one line per child instead, and the ~15-line cap grows by the lines beyond 2. Build it only from `## Intent`, the developer reports, the review verdict and the files changed; claim nothing beyond them. No test status, decisions or follow-ups inside it. On an early or unapproved end it still comes first, and **What:** states that the run ended unapproved.
- **Doubts** are printed in the shape of their entry files:

  ```
  {{project-block:report-doubt-template}}
  ```

  Every Doubt starts with a one-line Title, the key `deliver-pr` › Comments and › Resume match its comment by. A deviation from the design that is neither a planned shared-component change (`steps/design.md`) nor listed in the issue's `Desviaciones decididas:` is always a Doubt flagged `what-change`, never a Decision.
- **{{project:reports.sections.follow_ups}}** are in the shape of their entry files:

  ```
  {{project-block:report-follow-up-template}}
  ```

  At least one option, the first option marked recommended, with the word of the project's template, ordered best to worst; the evidence (report path + finding) in parentheses after the title, and no longer origin paragraph. A Follow-up is a task the user has to open or a decision the user has to take. What is registered as a Follow-up: what the classification of findings ruled out of hand by a hard signal (`steps/decide-findings.md`), an open choice, product or technical, with work remaining and, under `--no-pr` only, the «pasa solo» files foreign to the block.
- **{{project:reports.sections.harness_issues}}** — present only when the run created or reused a harness issue or the `Flaky: <file>` issue of a foreign «pasa solo» file, under `## {{project:reports.sections.harness_issues}}`: one line per issue with its identifier, title, created or reused, and link (the issue's own URL, never a pull request attachment for a `Flaky:` issue; no link under `--no-pr`); it is never also a Follow-up. Omit it — not `None` — when the run has none.
