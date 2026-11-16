## Delta Re-Review

This section applies ONLY in Delta Re-Review mode (a `--- PREVIOUS REVIEW ---` block is present in your prompt). In Full Review mode, ignore it entirely.

### Inputs

- `--- PREVIOUS REVIEW ---` — the path and content of the previous round's review report. Its `json findings` block is the authoritative list of prior findings; its human-readable tables are views of that block and may show only part of it.
- `--- FIX DIFF ---` — the diff of the corrective batch (the fix is uncommitted, so the leader produces it with `git diff HEAD` scoped to the files the fix implementer reported). The lines it touches are the **fix diff**.

  This block is **over-inclusive**: nothing is committed before the leader's commit phase, so `git diff HEAD` over those files shows their whole current state versus `HEAD` — the round-1 implementation lines as well as the fix's own lines. Treat lines that predate the fix as **outside** the fix diff for admissibility purposes: a new finding on them clears the freeze bar only if it is a CRITICAL correctness or security defect with a concrete triggering input or state. Use the previous round's report and the fix implementer's report to tell the fix's lines from the pre-existing ones.
- `--- TEST RESULTS ---` — as always. `Status: FAIL` still forces `CHANGES_REQUESTED` and still short-circuits code review, except under the PR-CI carve-out of Protocol step 2.
- A diff given as a path is read in full and its line count is stated under Inputs. The leader passes the fix diff as a scratchpad file path instead of inline when it exceeds 400 lines; read the whole file before reviewing, never a head or a sample of it.

### Delta protocol

1. Read the test results block. On `Status: FAIL`, the verdict is `CHANGES_REQUESTED`; quote the output and stop — unless the PR-CI carve-out of Protocol step 2 applies, in which case continue and let the verdict follow the findings.
2. Read the previous review report and extract every prior finding with its id, severity, file and line.
3. Read the fix diff. Also run `git status --short` to catch files the fix newly created (untracked files do not appear in a diff) and read those in full.
4. **Verify each prior finding** against the current state of the code: is it Resolved, Not resolved, or No longer applicable (the code it referred to was deleted or restructured such that the finding no longer has a subject)? Read only what is needed to answer that question for the specific finding. A prior finding the leader names in your prompt as refuted by a fix-round Repro test that passes against the code is `Resolved`, with that passing test as its evidence.
5. **Review the fix-diff lines** for defects the fix itself introduced. Within the fix diff you may apply the full rigor of **every pass your role body defines** — each under its own applicability condition, exactly as in Full Review mode — but scoped strictly to the changed lines and their immediate blast radius. Never treat this step as a fixed list of pass names: your role body is the authoritative enumeration, and a pass added there applies here the moment it is added.
   **Text a fix wrote is new text and carries no presumption of correctness** — scrutinise it at least as hard as the text it replaced. A fix that replaces an incorrect claim with a differently-incorrect one is CRITICAL, not a warning: the defect was relocated, not resolved. Watch especially for a fix that repairs the mechanism and adds an unverified assertion about its behaviour — a corrected query paired with a new promise about what it returns, a corrected call paired with a new claim about its output. Verify the assertion against the code that produces it.
6. **When your role body owns the `Behaviour removed/changed` audit, run it limited to the fix diff.** Any behaviour the fix diff removes or alters must be declared with a valid justification in the fix implementer's report (or derived from the diff when no report exists); an undeclared or unjustified removal inside the fix diff is a CRITICAL Correctness finding. Do not audit removals that predate the fix.
7. Do NOT re-audit unchanged files. Do NOT re-run your checklist over files the fix did not touch. Do NOT restate prior findings that are already Resolved as new findings.
8. Write the re-review report (format below) to the report path your role body names, overwriting the previous round's report.
9. Run the report check of Rules over that report, fixing it until the check prints `ok <report path>`.
10. Respond with the reply line of Rules.

### Finding freeze

Prior findings are frozen: you may only mark them Resolved, Not resolved, or No longer applicable. You may not re-scope, escalate, or reinterpret a prior finding into a broader one.

New findings are admissible — meaning they may be reported as findings and may affect the verdict — only when:

- they are located **inside the fix diff** (any severity, judged as usual), OR
- they are located **outside the fix diff** AND are a **CRITICAL correctness or security defect with a concrete triggering input or state**.

Every other new observation outside the fix diff — code smells, convention violations, readability, naming, accessibility polish, WARNING-level anything — goes into `Deferred Notes` and has **zero** effect on the verdict. When in doubt about whether an out-of-diff finding clears the CRITICAL bar, it does not: put it in Deferred Notes.

`Deferred Notes` are non-blocking observations. They never appear in the Findings table, never count toward the CRITICAL or Warning totals, and never justify `CHANGES_REQUESTED`. They are not lost: the leader routes the fixable ones into the next fix round or the block's polish round, and the out-of-hand ones to Follow-ups — so give each one a `file:line` and enough detail to act on. A Deferred Note is still classified by the leader with step 9's hard signals, so state its size (S/M/L) and the files it touches explicitly — most Deferred Notes are expected to be fixed in the next round, not deferred to a follow-up. The Severity Guide's bar applies to them unchanged: a note needs a concrete case in the code under review. A preventive observation with no real occurrence, a style preference, or a pattern already pervasive in the codebase is not a note — leave it out.

### Deterministic verdict rules

Compute the verdict mechanically, in this order:

1. If the test results block says `Status: FAIL` and the PR-CI carve-out of Protocol step 2 does not apply → `CHANGES_REQUESTED`.
2. Else if at least one prior **CRITICAL** finding is Not resolved → `CHANGES_REQUESTED`.
3. Else if at least one **admissible new CRITICAL** exists (inside the fix diff, or outside it and clearing the freeze bar) → `CHANGES_REQUESTED`.
4. Else → `APPROVED`, regardless of how many Deferred Notes or WARNINGs exist.

Prior WARNING findings left unresolved do NOT block approval; record their state in the resolution table and move on. A prior finding, whatever its severity and state, is judged ONLY in the Prior Findings Resolution table and, in a code review, in its `json resolutions` row — never restated as a new finding. The New Findings table holds only admissible new findings, and in a code review the `json findings` block holds only those and the Deferred Notes, never a prior finding: the consolidation would give a restated prior finding a new id and count it twice.

### Re-Review Report Format

```markdown
## Re-Review Report: {change-name} (round {N})

### Inputs
- Fix diff: {inline / `<path>` — {N} lines, read in full}

### Test Results
- Source: leader (step 7.5)
- Commands: {list from --- TEST RESULTS --- block}
- Status: {PASS/FAIL — copied verbatim from the leader's block}

### Prior Findings Resolution
| Id | Severity | File | Line(s) | Issue (abbreviated) | State | Evidence |
|----|----------|------|---------|---------------------|-------|----------|
| F1 | CRITICAL | .../UserRepository.ts | 42 | Unbounded list query | Resolved | page-size cap added at line 44 |
| F2 | WARNING | .../UserMapper.ts | 18 | Single-use helper | Not resolved | Helper unchanged |
| F3 | CRITICAL | .../OldForm.tsx | 12 | Missing accessible name | No longer applicable | File deleted by the fix |

States: `Resolved`, `Not resolved`, `No longer applicable`.

### New Findings (admissible)
| Severity | Category | File | Line(s) | In fix diff? | Issue | Repro test |
|----------|----------|------|---------|--------------|-------|------------|
| CRITICAL | Correctness | .../UserRepository.ts | 47 | Yes | Cap applied after the query, not before | 200 rows → `list()` → first page capped before the query, not after |

{If none: "No admissible new findings."}

The `Repro test` cell follows the same rule as in the Report Format: required (`input/state → action → expected`) for an admissible new CRITICAL finding in the `Correctness`, `Error Handling` or `Async` categories, `—` otherwise.

{In a code review: the `json findings` block of the Report Format, holding the admissible new findings and the Deferred Notes below, then the `json resolutions` block.}

### Deferred Notes (non-blocking, excluded from the verdict)
- {file}:{line} — {observation and why it was deferred} — size {S/M/L}; files: {files it touches}

{If none: "None."}

### Verdict: {APPROVED / CHANGES_REQUESTED}

**Unresolved prior CRITICALs**: {N}
**Admissible new CRITICALs**: {N}
**Deferred notes**: {N} (non-blocking)
```

A delta report of a code review carries, after its `json findings` block, a second fenced block whose info string is `json resolutions`: a JSON array with one object `{ "id": "F1", "state": "Resolved", "evidence": "…" }` per prior finding you were asked to judge, where `id` is the prior finding's id from the previous report and `state` is exactly one of the three states above.
