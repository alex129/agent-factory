---
name: openspec-audit-proposal
description: "Use when an OpenSpec change must pass the mandatory proposal audit — after `openspec-propose` writes its artifacts, before `openspec-to-linear` creates Linear issues, before a proposer routine opens its PR, or when `/task` or `epic-task-implementer` plans from a change whose `review.md` is missing or stale. Owns the loop: freshness hash, digest, `openspec validate --strict`, reviewer PROPOSAL mode, finding classification per context (`propose`, `planning-gate`, `unattended`), implementer artifact-fix batches with a snapshot fix diff, delta re-review capped at 3 rounds per run, and the verdict persisted in `openspec/changes/<change>/review.md`. Not the human Open-Items walkthrough of a proposal PR (skill `openspec-review-proposal`)."
---

# OpenSpec Audit Proposal

The leader session runs this loop over one change, `openspec/changes/<change>/`: the `reviewer` audits the artifacts in PROPOSAL mode, an `implementer` artifact batch fixes what evidence settles, the reviewer re-reviews the fix in delta mode, and the leader persists the verdict in `openspec/changes/<change>/review.md` together with a hash of the artifacts it covers. Every caller names one context; the context decides what happens to product decisions and to findings left at the cap. The reviewer never edits an artifact, and the leader never writes artifact content: an implementer `artifact batch` does. The leader's only writes under `openspec/changes/`, each a Bash command, are `review.md` (step 7), the ` [FLUX-<n>]` header tags and blocker blockquotes `openspec-to-linear` adds to `tasks.md` (its Steps 5.6.3 and 6), and the `openspec new change` scaffold and the `mv` of `exploration.md` into the change (`openspec-propose` step 3).

This skill is distinct from `openspec-review-proposal`, the human walkthrough of a proposer PR's Open Items, invoked only by a user as a slash command. This one is the agent audit every proposal goes through.

## Contexts

| Context | Callers | Product-decision finding | Findings left at the cap |
|---|---|---|---|
| `propose` | interactive `openspec-propose`; `openspec-to-linear` run by a user; the leader at the `/task` plan gate, on the user's request | Ask the user before fixing it; the answer joins the fix list | Stop, show the findings; the user decides whether to edit or override |
| `planning-gate` | `/task` through the leader (the "Never skipped" bullet of step 3.6); `epic-task-implementer` | Never asked and never fixed: it goes to the step-5 plan Doubts (leader) or to the routine's doubt triage | Not fixed; same destination as a product decision |
| `unattended` | `qa-bug-proposer`, `backlog-dev-proposer` | Never asked: the artifact batch records it as an Open Item with the conservative option applied, and the finding counts as resolved for the verdict | The non-APPROVED verdict is recorded in `review.md` |

An artifact batch that needs a user input replies `blocked`. Only in the `propose` context does the leader ask the user and relaunch the batch with the answer; in the other two the blocked item becomes a product decision of that context.

A user override in the `propose` context is the caller's decision (`openspec-propose` step 7, the `openspec-to-linear` precondition); `review.md` keeps the reviewer's verdict.

## Freshness Hash

One command, used by every gate and by the persistence step. It hashes `proposal.md`, `design.md`, every spec delta and a normalized `tasks.md`:

```bash
C=openspec/changes/<change>
{ for f in "$C/proposal.md" "$C/design.md" $(find "$C/specs" -name spec.md | LC_ALL=C sort); do printf '== %s\n' "$f"; cat "$f"; done
  printf '== %s\n' "$C/tasks.md"
  sed -E -e 's/ \[FLUX-[0-9]+\][[:space:]]*$//' -e 's/^([[:space:]]*- )\[[ xX]\]/\1[ ]/' -e '/^[[:space:]]*$/d' "$C/tasks.md" \
    | awk '/^## /{body=1} body || !/^[[:space:]]*>/'; } | git hash-object --stdin
```

The normalization removes what `openspec-to-linear` and the implementers legitimately add after APPROVED: the ` [FLUX-<n>]` suffix of every `## N.` header, the checkbox state of every task, every blank line, and every `>` line of the leading block above the first `## ` header (the blocker blockquotes, wrapped continuation lines included). Those edits never make `review.md` stale; any other edit of a hashed artifact does.

## Freshness Check (every gate)

1. `openspec/changes/<change>/review.md` missing → **missing**.
2. Otherwise compute the Freshness Hash and compare it with the `- Artifact hash:` line of the `## Audit record` section of `review.md`. Different → **stale**. Equal → **fresh**, with the verdict on its `- Verdict:` line.

Only the last `## Audit record` of `review.md` counts: when the file holds more than one, ignore every earlier record, here and wherever this skill reads its `- Run`, `- Verdict:` or `- Artifact hash:` line (Resume, step 1, step 6).

| State | What the gate does |
|---|---|
| fresh, APPROVED | No audit. Plan or proceed. |
| fresh, not APPROVED | No audit. In `planning-gate`, the unresolved findings of `review.md` go straight to the step-5 plan Doubts or to the routine's doubt triage. In `/task` the user clears them at the plan gate by asking the leader for an audit in the `propose` context, which starts from those findings (step 1); in `epic-task-implementer`, which has no plan gate, they stay in triage on every run until a user runs a `propose`-context audit outside the routine. |
| missing or stale | Audit, subject to the Lowest-Open-Section Rule. |

Only a missing or stale `review.md` triggers a `planning-gate` audit.

## Lowest-Open-Section Rule

Section-scoped `/task` runs (`Scope: section N`) of one change may run in parallel, and two runs must never both write and commit `review.md` or the artifacts. For a missing or stale `review.md`:

- Find the lowest-numbered `## N.` section of `tasks.md` that still has an unticked `- [ ]` task.
- The run whose scope includes that section audits. A `Scope: full` run always does, and so does every `epic-task-implementer` run, which implements a whole epic and never a child or a single section.
- Any other section-scoped `/task` run does not audit and lists `audit pending in section N's run` (N = that lowest open section) under the step-5 plan Doubts.

## Files

| File | Written by |
|---|---|
| `openspec/progress/proposal-review_{change}.md` | reviewer, every round (default report path) |
| `openspec/progress/proposal-review_{change}_round{N}.md` | leader, `cp` of round N's report before round N+1 |
| `openspec/progress/impl_{change}_proposal-fix{N}.md` | implementer artifact batch of round N |
| `openspec/progress/proposal-snapshot_{change}_run{R}_round{N}/` | leader, before the fix batch of round N of run R |
| `openspec/changes/<change>/review.md` | leader with Bash at the final verdict (see Change-Name Fallback for the single exception) |

Every file under `openspec/progress/` above belongs to one run and is removed in step 8, once that run's `review.md` holds its content.

## Resume

A session that finds these progress files for the change (leader step 1) judges them against `openspec/changes/<change>/review.md`:

- **Audit in progress** when any of these holds: `review.md` is missing; a `proposal-snapshot_{change}_run{R}_round{N}/` directory has an R above the run number on the `- Run` line of the `## Audit record` of `review.md`; or `proposal-review_{change}.md` is newer than `review.md` (`[ openspec/progress/proposal-review_{change}.md -nt openspec/changes/<change>/review.md ]`). Resume the loop from the last file present: a round's report with no fix report for that round goes to its classification step (step 4), and its fix batch reuses that round's snapshot when it exists (step 5); a fix report goes to its delta re-review (step 6). Take R from the snapshot directory names, or compute it as step 1 does when none exists.
- **Audit done** otherwise: the files are leftovers of a finished run whose step 8 cleanup did not run. Remove them as step 8 does, then judge `review.md` by the Freshness Check: a fresh one needs no audit, and a stale one starts a NEW run (step 1), never a resume of the finished one.

## Procedure

### 1. Start the run

- Compute R once, before round 1: 1 + the highest run number among the existing `openspec/progress/proposal-snapshot_{change}_run*` directories and the `- Run` line of the `## Audit record` of an existing `review.md`, 1 when there is neither. Reuse it for every round of this run.
- The round counter starts at 1 with each run.
- Compute the Freshness Hash. It identifies the artifacts this run starts from; it is never the hash written to `review.md`.
- **`propose` run on a fresh non-APPROVED `review.md`.** When the user asks for a `propose`-context audit of a change whose `review.md` is fresh but not APPROVED (the `/task` plan gate, a user-run `openspec-to-linear`, or a user clearing the `epic-task-implementer` triage), the run does not review the unchanged artifacts again. Its round 1 starts at step 4 with the findings of `review.md` as the round-1 report, copied without its audit record (everything from the `---` line that precedes `## Audit record` is dropped), so step 7 appends the only record of the rewritten `review.md`:

  ```bash
  awk '/^## Audit record$/{exit} {line[++n]=$0} END{while (n>0 && (line[n]=="" || line[n]=="---")) n--; for (i=1;i<=n;i++) print line[i]}' openspec/changes/<change>/review.md > openspec/progress/proposal-review_{change}.md
  ```

  Then classify those findings, so the user's answers to the product decisions enter the fix list.

### 2. Digest and validation

Build one context digest for the reviewer:

- `## Intent` — per the `leader-evidence-grounding` capability for proposal audits and artifact batches: from the exploration's Problem & Goal (`openspec/changes/<change>/exploration.md`) and the source request (the user's ask, the Notion row, the Linear issue or, in a proposal-only PR review, the PR description), never from the proposal under review. When the change has no `exploration.md`, derive it from the source request and the proposal's Why and state in the section that no exploration exists. No line left empty: write `None` when a source has nothing for it.
- `## Conventions` and `## Skills` — every environment `tasks.md` touches (the harness environment's doc is `docs/harness/README.md`), plus `openspec-propose` and `openspec-explore` under `## Skills`.
- `## Location knowledge` — the graph queries and reads already done for this change, reduced to paths and edges, or `N/A`.
- The main specs the deltas modify (`openspec/specs/<capability>/spec.md`).

Run `openspec validate <change> --strict` and keep its full output for the block. A failing validation is not fixed before the review: the reviewer reports it as a CRITICAL Pipeline finding and it enters the fix list like any other.

### 3. Launch the reviewer

Launch the `reviewer` with the digest and this block, whose presence selects PROPOSAL mode over the FULL and DELTA code-review modes:

```
--- PROPOSAL REVIEW ---
Change: <change>
Context: <propose | planning-gate | unattended>
Artifacts: <every file under openspec/changes/<change>/ except review.md>
Environments affected: <from tasks.md>
Main specs touched: <openspec/specs/<capability>/spec.md, one per modified capability, or "none">
Validate (openspec validate <change> --strict):
  <full output>
Report: openspec/progress/proposal-review_{change}.md
--- END PROPOSAL REVIEW ---
```

Expected reply: `APPROVED -> <report path>` or `CHANGES_REQUESTED -> <report path>`. APPROVED means no unresolved CRITICAL; an `unattended` Open Item carrying the conservative option counts as resolved.

APPROVED ends the run: go to step 7. Its WARNINGs stay listed in the report that becomes `review.md`.

### 4. Classify the findings

**Cap.** A run has at most 3 review rounds, and the counter restarts with each run. On CHANGES_REQUESTED in round 3 the run stops here: no fix batch and no extra round for leftovers. The remaining findings follow the Contexts table's cap column; go to step 7. In the `propose` context, a user who chooses to edit starts a new run after the edits.

On CHANGES_REQUESTED in round 1 or 2, sort every finding of the report, WARNINGs included:

- **Fixable by evidence** — HEAD, the specs or the exploration settle the correct text. It goes to the fix list.
- **Product decision** — the correct text is a choice no evidence settles. It is handled per the Contexts table.

Two rules override the first bucket:

- **Frozen breakdown.** Once the `## N.` headers of `tasks.md` carry `[FLUX-<n>]` tags, a fix never adds, removes, renumbers or retags a `## N.` section. A finding that needs that is a product decision.
- **`Scope: section N`.** A run scoped to section N fixes only inside section N. A finding on another section is a product decision.

**Open Item markers** (`unattended`) go only in `exploration.md`, `proposal.md`, `design.md` or `tasks.md`, never in a spec delta's requirement text: there the conservative option is written as plain requirement text and the Open Item is tracked in the PR.

When the fix list is empty (every CRITICAL is a product decision of `planning-gate`), skip to step 7.

### 5. Snapshot and fix batch

Before each fix batch the leader snapshots the change folder itself, in every case, only when that snapshot does not exist yet:

```bash
test -d openspec/progress/proposal-snapshot_{change}_run{R}_round{N} || cp -r openspec/changes/<change> openspec/progress/proposal-snapshot_{change}_run{R}_round{N}
```

An existing snapshot of the same run and round exists only on a resume (see Resume): it was taken before the interrupted fix batch, so reuse it and never retake it, or the edits that batch already applied drop out of the next FIX DIFF. A new run never collides with an older directory, because step 1 numbers R above every existing one.

Then launch an `implementer` whose prompt says `artifact batch`, with the same digest (`## Intent`, `## Conventions`, `## Skills` listing `openspec-propose` and `openspec-explore`), the change name, round N, the fix list (each item: finding, `artifact:line`, suggested fix or the user's answer, and in `unattended` the Open Items to record with their conservative option), the frozen-breakdown and `Scope: section N` limits, and the report path `openspec/progress/impl_{change}_proposal-fix{N}.md`. The batch writes only under `openspec/changes/<change>/`, runs `openspec validate <change> --strict` before replying, and replies `done -> <path>` or `blocked -> <path>`.

### 6. Delta re-review

1. `cp openspec/progress/proposal-review_{change}.md openspec/progress/proposal-review_{change}_round{N}.md`
2. Increment N.
3. Re-run `openspec validate <change> --strict` and launch the reviewer with the digest, the `--- PROPOSAL REVIEW ---` block (fresh validate output), and:

```
--- PREVIOUS REVIEW ---
Round: {N-1}
Path: openspec/progress/proposal-review_{change}_round{N-1}.md
Content:
  <full content of that report>
--- END PREVIOUS REVIEW ---

--- FIX DIFF ---
Command: git diff --no-index openspec/progress/proposal-snapshot_{change}_run{R}_round{N-1} openspec/changes/<change>
Diff:
  <full output>
--- END FIX DIFF ---
```

The snapshot diff holds exactly the lines the fix batch changed, also for an untracked new change. In this re-review a prior finding whose suggested fix was applied, a deliberate drop of its subject included, is `Resolved`; one whose subject was removed on purpose otherwise is `No longer applicable`. Then return to step 3's verdict handling and step 4.

**Cross-session delta.** When a gate finds `review.md` stale, round 1 of the new run is a delta re-review only when a verified `<base>` exists, in the same session as in a later one or a fresh routine container (step 8 removed the previous run's snapshots): `review.md` is the PREVIOUS REVIEW, and the FIX DIFF is `git diff <base> -- openspec/changes/<change>`. The cases below decide whether such a `<base>` exists; when none does, round 1 is a FULL audit (no previous review, no fix diff).

- **Committed `review.md`.** `<base>` is the commit that last committed it (`git log -1 --format=%H -- openspec/changes/<change>/review.md`). That commit may also carry artifact edits made after the audit (an audit, then a hand edit, then one commit of the whole change folder), and a diff from it would hide them. Verify it before use: compute the Freshness Hash over the artifacts as committed at `<base>`, with the same relative paths, and compare it with the `- Artifact hash:` line of `review.md`:

  ```bash
  W=<scratch dir outside the repo>
  git worktree add --detach "$W" <base>
  (cd "$W" && <the Freshness Hash command>)
  git worktree remove --force "$W"
  ```

  Equal → `<base>` holds the reviewed artifacts; use it. Different → round 1 is a FULL audit instead (no previous review, no fix diff).
- **Uncommitted `review.md`.** Round 1 is always a FULL audit (no previous review, no fix diff). The reviewed artifacts may include uncommitted edits that no commit holds, so no diff base is known to hold the reviewed artifacts: a diff from the recorded `- HEAD:` would miss a later edit that restores the HEAD content of a line the reviewed state had changed.
- **Untracked artifact.** When an artifact of the change is untracked (`git ls-files --others --exclude-standard openspec/changes/<change>` lists it), no diff from a commit can show it, and round 1 is a FULL audit, even when the committed base passed its check.

A proposer PR that carries no `review.md` gets a full audit too (no previous review, no fix diff).

### 7. Persist the verdict

After the final verdict (APPROVED, the cap, or no fix list left), the leader writes `review.md` with Bash, without an implementer batch:

1. Recompute the Freshness Hash over the artifacts as they stand now. Never reuse the step-1 value, which predates the fix batches.
2. `git rev-parse HEAD`.
3. `cp openspec/progress/proposal-review_{change}.md openspec/changes/<change>/review.md`
4. Append the record with `printf '…' >> openspec/changes/<change>/review.md`:

```markdown

---

## Audit record

- Verdict: APPROVED | CHANGES_REQUESTED
- Run {R} (context <context>): round 1 <verdict> (<c> CRITICAL, <w> WARNING) → round 2 …
- Rounds: <number of review rounds in this run>
- Unresolved findings: <none, or one entry per finding: severity, category, artifact:line, and where it went (Doubts, triage, Open Item, user override)>
- Artifact hash: <hash from 7.1>
- HEAD: <sha from 7.2>
```

Keep the appended text free of `apps/`, `packages/`, `src/` and `tests/`: refer to a finding by its artifact and line, not by the code path it cites, or `harness/hooks/block-leader-writes.sh` blocks the append.

The `- Artifact hash:` and `- Verdict:` lines are what every later Freshness Check reads; a re-audit replaces the whole file through step 7.3.

**Change-Name Fallback.** `harness/hooks/block-leader-writes.sh:10-11` blocks a leader `cp` or `>>` whose text contains `apps/`, `packages/`, `src/` or `tests/`, and `openspec/changes/<change>/` contains one of them when the change name ends in `apps`, `packages`, `src` or `tests`. `openspec-propose` and the proposer routines' slug rules forbid such names, so only a change created before this rule reaches the fallback. The snapshot in step 5 is never blocked (it starts with `test`, and its text holds `openspec/changes/<change>` followed by a space), so the leader runs it itself in every case. Only steps 7.3-7.4 move: the leader computes 7.1 and 7.2, then launches a final artifact batch after the final verdict that writes `openspec/changes/<change>/review.md` with the same content (the final report, verdict, rounds, the hash the leader recomputed and HEAD). This is the single exception to the leader writing `review.md` with Bash.

### 8. Clean up and hand back to the caller

Once `review.md` is written, remove this run's progress files, whose content `review.md` now holds:

```bash
rm -rf openspec/progress/proposal-review_{change}.md openspec/progress/proposal-review_{change}_round*.md openspec/progress/impl_{change}_proposal-fix*.md openspec/progress/proposal-snapshot_{change}_run{R}_round*
```

Without this cleanup a later session could not tell this finished run from an interrupted one (see Resume).

Report the verdict, the rounds, the path of `review.md` and the unresolved findings with their destination per context. The caller commits: in `/task`, step 11 adds `docs(openspec): audit <change> (FLUX-<n>)` before the entry commits, staging `review.md` and the audited artifacts no entry's file list carries (`tasks.md` follows the last-entry rule), and still removes any `proposal-snapshot_*_run*_round*` directory left with the progress files, as a safety net; `epic-task-implementer` does the same in its point 4; a proposer routine ships `review.md` in its PR.

## Guardrails

- Never fix a finding in the reviewer's place and never let the reviewer edit an artifact.
- Never ask the user in `planning-gate` or `unattended`.
- In `planning-gate` and `unattended`, never re-audit a fresh `review.md`, APPROVED or not, on your own initiative. Only a user's request for a `propose`-context audit re-audits a fresh non-APPROVED one, starting at step 4 (step 1).
- Never write a `review.md` hash computed before the last fix batch.
- Never reshape a tagged `## N.` section, and never fix outside section N under `Scope: section N`.
- Never put an Open Item marker in a spec delta's requirement text.
