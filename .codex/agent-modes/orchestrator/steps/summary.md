# Step 10: present the final result

Write `.agent-runs/summary_none.md` with one quoted heredoc: the **Summary** and, when the run has any, the **Harness issues**. Then run `next`: it writes `.agent-runs/result_none.md` with your text, the plan, the Decisions, Doubts and Follow-ups verbatim from their entries, the changes, the verification results, the panel verdict with every rejected finding and, on an unapproved end, every unresolved finding as `F<n> <severity> <file:line> — <claim>`, the Rollback and the Metrics. Present that file in chat and never write its tables or lines by hand. When the run ended early or unapproved, say so first, right after the Summary (on `needs-decision` the reason is «falta una decisión» and the blocking Doubts come first), and include every relevant report. Do NOT commit here; progress files are never deleted. Under `--no-pr`, state that the work is ready and that commits are created only when the user asks, and stop. Without `--no-pr`, state that the delivery follows and continue in the same turn, except after an unreadable design: state that the run stopped for it and that nothing is pushed, and stop, with no deliverer and no PR.

- **Summary** — carried into the PR body as its first section. In English, plain language, at most ~15 lines, readable by someone who has not seen the code: what was implemented per queue entry. Exactly this shape:

  ```
  ## Summary
  **What:** <1–2 lines: what now exists or changes>
  **Why:** <1 line: the originating problem or request, with its id>
  **For what:** <1 line: the benefit for the user or the team>

  **What was touched:** <areas, one line>
  **Where to look first:** <1–2 key files and why>
  ```

  **What:** holds 1–2 lines; in Epic mode it holds exactly one line per child instead, and the ~15-line cap grows by the lines beyond 2. Build it only from `## Intent`, the developer reports, the review verdict and the files changed; claim nothing beyond them. No test status, decisions or follow-ups inside it. On an early or unapproved end it still comes first, and **What:** states that the run ended unapproved.
- **Doubts** are printed in the shape of their entry files:

  ```
  ### ❓ Doubt: <title>
  **Question:** <one line>
  - **a)** <option> ← taken
  - **b)** <option>

  **Context:** <1–2 lines>
  **Recommendation:** a) — <why>
  _Answer «a» or «b» in this thread._
  ```

  Every Doubt starts with a one-line Title, the key `deliver-pr` › Comments and › Resume match its comment by. A deviation from the design that is neither a planned shared-component change (`steps/design.md`) nor listed in the issue's `Desviaciones decididas:` is always a Doubt flagged `what-change`, never a Decision.
- **Follow-ups** are in the shape of their entry files:

  ```
  ### 🔧 N. <short title> (<report and finding, or file:line and evidence>)
  - **What:** <1–2 lines> — today X; it should Y
  - **Why not here:** <the hard signal that applies>
  - **Options:**
    - **a) <option> — Recommended** · Size <S/M/L>
    - b) <option> · Size <…>

  _Answer «implement follow-up N» to do it in this PR, «create the issue» to open it, or «do nothing» to drop it; without an answer nothing is created._
  ```

  At least one option, the first option marked recommended, with the word of the project's template, ordered best to worst; the evidence (report path + finding) in parentheses after the title, and no longer origin paragraph. A Follow-up is a task the user has to open or a decision the user has to take. What is registered as a Follow-up: what the classification of findings ruled out of hand by a hard signal (`steps/decide-findings.md`), an open choice, product or technical, with work remaining and, under `--no-pr` only, the «pasa solo» files foreign to the block.
- **Harness issues** — present only when the run created or reused a harness issue or the `Flaky: <file>` issue of a foreign «pasa solo» file, under `## Harness issues`: one line per issue with its identifier, title, created or reused, and link (the issue's own URL, never a pull request attachment for a `Flaky:` issue; no link under `--no-pr`); it is never also a Follow-up. Omit it — not `None` — when the run has none.
