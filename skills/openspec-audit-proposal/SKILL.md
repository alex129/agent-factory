---
name: openspec-audit-proposal
description: "Use when an OpenSpec change must pass the light proposal audit of the spec flow — after `openspec-propose` writes its artifacts, before `openspec-to-linear` creates {{project:tracker.name}} issues (or when it finds `review.md` missing or stale and the user asks for the audit), and before a proposer routine opens its PR. Owns the audit: size lookup from the exploration, `openspec validate --strict` and `pnpm openspec:check` always, one reviewer pass in PROPOSAL mode for size M or L (or any size in `unattended`, or for a `skip_specs: true` change whatever its size and context) with an overlap digest naming the other active changes that overlap the audited one, at most one implementer artifact fix batch followed by validate and the check script again, the contexts `propose` and `unattended`, the freshness hash, and the verdict persisted in `openspec/changes/<change>/review.md`. No implementation flow runs it. Not the human Open-Items walkthrough of a proposal PR (skill `openspec-review-proposal`)."
---

# OpenSpec Audit Proposal

The leader session runs this light audit over one change, `openspec/changes/<change>/`, at the end of the spec flow: deterministic checks always, one reviewer pass when the change's size calls for it, at most one artifact fix batch, and the verdict persisted in `openspec/changes/<change>/review.md` together with a hash of the artifacts it covers. The reviewer never edits an artifact, and the leader never writes artifact content: an implementer `artifact batch` does. In this audit the leader writes only `review.md`, with Bash (step 6); its full set of bounded writes under `openspec/changes/` is `harness/roles/leader.md` › What you NEVER do.

The audit belongs to the spec flow only. Implementation (`/task`, `epic-task-implementer`) never runs it and never reads `review.md`: leader step 3.6 re-verifies the design's facts against HEAD on its own.

This skill is distinct from `openspec-review-proposal`, the human walkthrough of a proposer PR's Open Items, invoked only by a user as a slash command.

## Contexts

Every caller names one of two contexts:

| Context | Callers | Product-decision finding | CRITICAL left after the fix batch |
|---|---|---|---|
| `propose` | interactive `openspec-propose`; `openspec-to-linear` run by a user | Ask the user before the fix batch; the answer joins the fix list | Stop and show the findings; the user decides whether to edit the artifacts (and run a new audit) or to override |
| `unattended` | `qa-bug-proposer`, `backlog-dev-proposer` | Never asked: the fix batch records it as an Open Item with the conservative option applied (`harness/roles/reviewer.md` › Proposal Review › Verdict counts it as resolved) | The non-APPROVED verdict is recorded in `review.md` |

An artifact batch that needs a user input replies `blocked`. Only in the `propose` context does the leader ask the user and relaunch the batch with the answer; in `unattended` the blocked item becomes an Open Item with its conservative option applied.

A user override in the `propose` context is the caller's decision (`openspec-propose` step 7, the `openspec-to-linear` precondition); `review.md` keeps the audit's verdict.

## Freshness Hash

One command, used by the Freshness Check and by the persistence step. It hashes `proposal.md`, `design.md`, every spec delta and a normalized `tasks.md`:

```bash
C=openspec/changes/<change>
{ for f in "$C/proposal.md" "$C/design.md" $(find "$C/specs" -name spec.md | LC_ALL=C sort); do printf '== %s\n' "$f"; cat "$f"; done
  printf '== %s\n' "$C/tasks.md"
  sed -E -e 's/ \[{{project:tracker.issue_prefix}}[0-9]+\][[:space:]]*$//' -e 's/^([[:space:]]*- )\[[ xX]\]/\1[ ]/' -e '/^[[:space:]]*$/d' "$C/tasks.md" \
    | awk '/^## /{body=1} body || !/^[[:space:]]*>/'; } | git hash-object --stdin
```

The normalization removes what `openspec-to-linear` and the implementers legitimately add after APPROVED: the ` [{{project:tracker.issue_prefix}}<n>]` suffix of every `## N.` header, the checkbox state of every task, every blank line, and every `>` line of the leading block above the first `## ` header (the blocker blockquotes, wrapped continuation lines included). Those edits never make `review.md` stale; any other edit of a hashed artifact does.

## Freshness Check

Used only by `openspec-to-linear`'s precondition, by a proposer routine before it creates {{project:tracker.name}} issues, and by `code-review-pr` on a proposal-only PR:

1. `openspec/changes/<change>/review.md` missing → **missing**.
2. Otherwise compute the Freshness Hash and compare it with the `- Artifact hash:` line of the `## Audit record` section of `review.md`. Different → **stale**. Equal → **fresh**, with the verdict on its `- Verdict:` line.

Only the last `## Audit record` of `review.md` counts: when the file holds more than one, ignore every earlier record. A record written before this audit was lightened may carry `- Run` or `- Rounds:` lines; ignore them, only `- Verdict:` and `- Artifact hash:` are read.

Only a fresh APPROVED `review.md`, or the user's explicit override in the `propose` context, lets {{project:tracker.name}} issues be created. A missing or stale one is cleared by running this audit again.

## Files

| File | Written by |
|---|---|
| `openspec/progress/proposal-review_{change}.md` | reviewer, in step 3 (default report path) |
| `openspec/progress/impl_{change}_proposal-fix.md` | implementer artifact batch, in step 4 |
| `openspec/changes/<change>/review.md` | leader with Bash, in step 6 (see Change-Name Fallback for the single exception) |

Both progress files belong to one audit and are removed in step 7, once `review.md` holds their content.

## Procedure

### 1. Size

Read the `size:` field of the frontmatter of `openspec/changes/<change>/exploration.md`: `S`, `M` or `L`. When the change has no `exploration.md` or the field is missing, the size is `M`. The size decides step 3 in the `propose` context for a change whose `.openspec.yaml` does not set `skip_specs: true`. Step 3 always runs, whatever the size, in the `unattended` context and for a `skip_specs: true` change in either context: only the reviewer checks that a spec-less change declares no user-visible behaviour change and that no artifact describes one.

### 2. Step A: deterministic checks (always)

Run both, and keep their full output:

```bash
openspec validate <change> --strict
pnpm openspec:check <change>
```

`pnpm openspec:check` (`{{runtime-dir}}/scripts/openspec-check.mjs`) checks the tasks.md shape of `openspec/config.yaml` (section headers; for a group-shape change, no section named after an environment, at most 4 sections, the environment order of the production tasks inside each section and no file named by two sections unless it matches a registry glob of the binding; for a legacy change, the dependency order of its environment sections that the `tasks` rules of `openspec/config.yaml` state; production tasks before `(test-writer)` tasks in a section; no Verification / QA / final-checks group; "Verify with" names only the allowed commands), Open Item markers in spec delta requirement text and requirements without a scenario. It prints one `artifact:line message` per finding and exits non-zero on any. Every finding of either command is a CRITICAL `Pipeline` finding (an Open Item marker one is `Spec`); none is fixed before step 3.

### 3. Step B: one reviewer pass (size M or L, `unattended`, or `skip_specs`)

Skip this step for size `S` in the `propose` context, unless the change's `.openspec.yaml` sets `skip_specs: true`: a `skip_specs` change always gets the reviewer pass, whatever its size and context.

Build one context digest for the reviewer:

- `## Intent` — per the `leader-evidence-grounding` capability for proposal audits and artifact batches: from the exploration's Problem & Goal (`openspec/changes/<change>/exploration.md`) and the source request (the user's ask, the backlog row, the {{project:tracker.name}} issue or, in a proposal-only PR review, the PR description), never from the proposal under review. When the change has no `exploration.md`, derive it from the source request and the proposal's Why and state in the section that no exploration exists. No line left empty: write `None` when a source has nothing for it.
- `## Conventions` — `openspec/config.yaml` only. The reviewer does not check environment conventions: the implementation flow applies them.
- `## Skills` — `openspec-propose` only.
- `## Location knowledge` — the graph queries and reads already done for this change, reduced to paths and edges, or `N/A`.
- `## Overlapping changes` — every other active change under `openspec/changes/` (`archive/` excluded) that shares with this change a `### Requirement:` header of a delta of the same capability (`grep -n '^### Requirement:' openspec/changes/*/specs/<capability>/spec.md`, for each capability this change has a delta of), a delta of the same capability spec, or a source file both changes' `tasks.md` or `design.md` name as an edit target (a grep of this change's edited paths across the other changes' `tasks.md` and `design.md`). Each entry names the change, the shared requirement or file and the artifact lines. They give the affected file (that change's spec delta, `tasks.md` or `design.md` path) the audited change's `design.md` must cite (`harness/roles/reviewer.md` › Proposal checklist, check (d)). With no overlap the section says `None`. A MODIFIED block of a requirement another active change modifies is written on top of the version of the change that archives first, and the artifacts state that order.

Launch the `reviewer` with the digest and this block, whose presence selects PROPOSAL mode:

```
--- PROPOSAL REVIEW ---
Change: <change>
Context: <propose | unattended>
Size: <S | M | L>
Artifacts: <every file under openspec/changes/<change>/ except review.md>
Environments affected: <from tasks.md>
Main specs touched: <openspec/specs/<capability>/spec.md, one per modified capability; "none — skip_specs" when .openspec.yaml sets skip_specs: true; or "none">
Validate (openspec validate <change> --strict):
  <full output>
Check script (pnpm openspec:check <change>):
  <full output>
Report: openspec/progress/proposal-review_{change}.md
--- END PROPOSAL REVIEW ---
```

Expected reply: `APPROVED -> <report path>` or `CHANGES_REQUESTED -> <report path>`, decided by `harness/roles/reviewer.md` › Proposal Review › Verdict. The reviewer runs once per audit: there is no second pass and no re-review of a fix.

### 4. Step C: one fix batch

Sort every finding of step 2 and step 3, WARNINGs included:

- **Fixable by evidence** — HEAD, the specs or the exploration settle the correct text. It goes to the fix list.
- **Product decision** — the correct text is a choice no evidence settles. It is handled per the Contexts table: in `propose` ask the user now and add the answer to the fix list; in `unattended` add it to the fix list as an Open Item to record with its conservative option applied.

Two rules bound the fix list:

- **Frozen breakdown.** Once the `## N.` headers of `tasks.md` carry `[{{project:tracker.issue_prefix}}<n>]` tags, a fix never adds, removes, renumbers or retags a `## N.` section. A finding that needs that is a product decision.
- **Open Item markers** go only in `exploration.md`, `proposal.md`, `design.md` or `tasks.md`, never in a spec delta's requirement text: there the conservative option is written as plain requirement text and the Open Item is tracked in the PR.

When the fix list is empty, skip to step 5.

Otherwise launch one `implementer` whose prompt says `artifact batch`, with a digest (the same `## Intent`; `## Conventions` naming `openspec/config.yaml`; `## Skills` listing `openspec-propose` and `openspec-explore`), the change name, the fix list (each item: finding, `artifact:line`, suggested fix or the user's answer, and in `unattended` the Open Items to record with their conservative option), the frozen-breakdown limit, and the report path `openspec/progress/impl_{change}_proposal-fix.md`. The batch writes only under `openspec/changes/<change>/`, runs `openspec validate <change> --strict` before replying, and replies `done -> <path>` or `blocked -> <path>`.

After it, run step 2's two commands again and keep their new output. This is the last action on the artifacts: never a second fix batch, never a second reviewer pass, in the same audit.

### 5. Verdict

**APPROVED** when the last run of `openspec validate <change> --strict` and `pnpm openspec:check <change>` passes and no CRITICAL finding remains unfixed or undecided. Without a re-review, the evidence that a finding was fixed is the fix batch's report listing it as applied together with that last passing run. An `unattended` product decision recorded as an Open Item with its conservative option applied counts as decided; a `propose` product decision counts as decided once the user's answer is applied by the fix batch.

**CHANGES_REQUESTED** otherwise: a failing validate or check script after step 4, a CRITICAL the fix batch reported as not applied (or `blocked` on), or a `propose` product decision the user left open. WARNINGs never block.

### 6. Persist the verdict

After the verdict, the leader writes `review.md` with Bash, without an implementer batch:

1. Recompute the Freshness Hash over the artifacts as they stand now. Never reuse a value computed before the fix batch.
2. `git rev-parse HEAD`.
3. Write the report: when step 3 ran, `cp openspec/progress/proposal-review_{change}.md openspec/changes/<change>/review.md`; when it did not, write a short `## Proposal Audit Report: <change>` with `printf '…' > openspec/changes/<change>/review.md` holding the final output of both step-2 commands.
4. Append the record with `printf '…' >> openspec/changes/<change>/review.md`:

```markdown

---

## Audit record

- Verdict: APPROVED | CHANGES_REQUESTED
- Context: <propose | unattended>
- Size: <S | M | L> (<from exploration.md, or "M by default">)
- Reviewer pass: <run | skipped (size S)>
- Findings fixed: <none, or one entry per finding: severity, category, artifact:line>
- Unresolved findings: <none, or one entry per finding: severity, category, artifact:line, and where it went (user override, user edit and new audit, Open Item)>
- Artifact hash: <hash from 6.1>
- HEAD: <sha from 6.2>
```

Keep the written text free of the code roots (`{{project:code.roots}}`): refer to a finding by its artifact and line, not by the code path it cites, or `{{runtime-dir}}/hooks/block-leader-writes.sh` blocks the write. The check script's messages never print a path for that reason.

The `- Artifact hash:` and `- Verdict:` lines are what every later Freshness Check reads; a new audit replaces the whole file through step 6.3.

**Change-Name Fallback.** `{{runtime-dir}}/hooks/block-leader-writes.sh:10-11` blocks a leader `cp`, `>` or `>>` whose text contains one of the code roots (`{{project:code.roots}}`), and `openspec/changes/<change>/` contains one of them when the change name ends in one of those root names. `openspec-propose` and the proposer routines' slug rules forbid such names, so only a change created before this rule reaches the fallback. Only steps 6.3-6.4 move: the leader computes 6.1 and 6.2, then launches a final artifact batch after the verdict that writes `openspec/changes/<change>/review.md` with the same content (the report, verdict, context, size, findings, the hash the leader recomputed and HEAD). The batch prompt says `artifact batch`, names `Change-Name Fallback` and carries the full `review.md` content to write. This is the single exception to the leader writing `review.md` with Bash.

### 7. Clean up and hand back to the caller

Once `review.md` is written, remove the audit's progress files, whose content `review.md` now holds:

```bash
rm -f openspec/progress/proposal-review_{change}.md openspec/progress/impl_{change}_proposal-fix.md
```

Report the verdict, the size, whether the reviewer pass ran, the path of `review.md` and the unresolved findings with their destination per context. Who commits `review.md`: the interactive flow (`openspec-propose`, a user-run `openspec-to-linear`) leaves it uncommitted next to the change, for the user to commit on an explicit order; a proposer routine commits it with the audited artifacts in its PR commit.

## Guardrails

- Never fix a finding in the reviewer's place and never let the reviewer edit an artifact.
- Never ask the user in `unattended`.
- Never run a second reviewer pass or a second fix batch in one audit, never take a snapshot of the change folder and never pass a fix diff.
- Never write a `review.md` hash computed before the fix batch.
- Never reshape a tagged `## N.` section.
- Never put an Open Item marker in a spec delta's requirement text.
- Never run this audit from an implementation flow.
