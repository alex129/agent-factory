## Proposal Review Report: agent-factory-core-package

### Inputs
- Artifacts: `openspec/changes/agent-factory-core-package/{.openspec.yaml, exploration.md, proposal.md, design.md, tasks.md, specs/harness-distribution/spec.md, specs/harness-project-binding/spec.md, specs/provider-agnostic-harness/spec.md}`; overlap files read: `openspec/changes/fluxput-consumes-agent-factory/{design.md, tasks.md, specs/harness-project-binding/spec.md, specs/provider-agnostic-harness/spec.md}`, `openspec/changes/harness-lean-leader-context/{design.md, tasks.md, specs/provider-agnostic-harness/spec.md}`, `openspec/changes/harness-specs-to-agent-factory/{proposal.md, design.md, tasks.md, specs/*}`; main specs `openspec/specs/harness-project-binding/spec.md`, `openspec/specs/provider-agnostic-harness/spec.md`, plus `openspec/specs/change-flow/spec.md` and `openspec/specs/proposal-review/spec.md` for the skill rename
- Environments: harness (work runs in the new repository `fluxput/agent-factory`)
- Main specs touched: `openspec/specs/harness-project-binding/spec.md`, `openspec/specs/provider-agnostic-harness/spec.md`, new capability `harness-distribution`
- Context: propose
- Size: L
- `openspec validate agent-factory-core-package --strict`: PASS (from the block)
- `pnpm openspec:check agent-factory-core-package`: PASS (from the block, no findings, exit 0)

### Proposal Checklist
#### (a) Spec deltas — FAIL
- The three MODIFIED blocks of `harness-project-binding` and the three of `provider-agnostic-harness` each carry the full requirement block. I compared them with `openspec/specs/*/spec.md`: the original paragraph and every original scenario are kept verbatim, and the new text is added as a separate paragraph or new scenarios.
- Every scenario of the ADDED `harness-distribution` requirements has a testable WHEN/THEN.
- FAIL because of the `openspec-to-linear` → `openspec-to-tracker` rename (design D6). `openspec/specs/change-flow/spec.md` (lines 24 and 221-245, about 17 references) and `openspec/specs/proposal-review/spec.md:13` name the skill `openspec-to-linear`. No delta of this change or of any slice covers the rename (see the Coherence finding).
- WARNING: the burn-in clause added to "Harness scripts read the binding" does not say it applies only to the package, so after this change archives Fluxput's spec states something Fluxput's in-repo `burn-in.mjs` does not do.

#### (b) Traceability — FAIL
- I mapped every scenario to a task. Covered: the Package layout/CLI scenarios by 1.2 and 1.10; collisions and domain skills by 1.2 and 1.10; overrides by 1.3, 1.5 and 1.10; vendored runtime by 1.7 and 1.10; root resolution by 1.6 and 1.10; schema version by 1.4 and 1.10; harnessVersion by 1.7 and 1.10; releases by 1.8; MIT notice by 1.1, 1.7 and 1.10; second fixture and stack term by 1.11; the binding-project scenarios by 1.4, 1.5, 1.6 and 1.11; the provider-agnostic scenarios by 1.2, 1.7 and 1.8.
- Not covered: the scenario "Unreviewed output difference" (`specs/harness-distribution/spec.md:117-119`). Task 1.9 records `golden.diff` once, but no task builds a comparison that fails and names the output and the difference.
- I checked every design decision D1 to D13 against the tasks. All are reflected, with one exception: D10 says the first release notes carry the Codex re-trust note, and task 1.8 does not include it (WARNING). No task is an orphan.

#### (c) Pipeline shape — PASS
`openspec validate --strict` is valid. `pnpm openspec:check` printed no finding. The section is a single `## 1. Harness: ...` section, production tasks 1.1-1.9 come before the `(test-writer)` tasks 1.10-1.11, and there is no "Verify with" line. The pipeline-execution problem of running this change in another repository is not a script finding, so it is reported under (d).

#### (d) Coherence and scope — FAIL
- The exploration, proposal, design and tasks agree on the goals, the non-goals (no Fluxput consumption, no specs move, no registry) and Decisions 2-5 of the exploration. No resolved question is reopened.
- **Overlap citations.** Design Risks (line 99) names `fluxput-consumes-agent-factory` and `harness-lean-leader-context` by change and requirement name only, without the affected file paths. `harness-specs-to-agent-factory` does not appear in Risks at all, only in Context line 7, also without a path.
- **Contradiction across changes: the rename.** Design D6 and the last Risks bullet rely on slice 2 to update Fluxput's references from `openspec-to-linear` to `openspec-to-tracker`. Slice 2 plans no such update: none of slice 2's or slice 3's artifacts contain `openspec-to-tracker`. Slice 2 task 1.2 deletes `.agents/skills/openspec-to-linear/` on the assumption that the package ships it under that name.
- **Contradiction inside the design: overlay fields.** D4 allows only three fields per role in the `roles.yaml` overlay and fails on any other. In the same decision, extra hooks are registered with a `hooks:` entry per role "in the overlay". Task 1.3 and the spec copy the three-field restriction.
- **Cross-repository execution (Pipeline).** D13 and the tasks.md header move every task into the `agent-factory` checkout but do not say how the pipeline runs there:
  - D1's path map copies harness *sources* only, so that checkout has no generated agents, skills or hooks.
  - The change artifacts and `openspec/progress/` live in `fluxput-app`.
  - Fluxput's write hooks deny any target outside the repository (`harness/hooks/lib/write-allowlist.sh:124-130`).
  - The `(test-writer)` tasks name `agent-factory/scripts/*.test.mjs`, which matches none of the binding's red or close globs (`harness/project.yaml:221`, `:560`), so the leader cannot classify them.
  - Task 1.1 needs a repository created by an organisation admin, plus a `git filter-repo` and a push to a new remote.
- **Freeze.** The harness freeze from bootstrap to slice 2 appears only in the design's Risks. It is not in the proposal or the tasks, and nothing marks the active harness changes (Linear FLUX-2731/2738/2739, per `harness-specs-to-agent-factory/design.md:8`) as waiting. Slice 2's golden-diff comparison would catch drift, so this is a WARNING.
- **Overlap rebase rules.** This change writes its MODIFIED blocks on the main specs and archives first. `fluxput-consumes-agent-factory` writes its two shared requirements on top of this change's version, with this change's paragraphs and scenarios verbatim and its archive order stated in `fluxput-consumes-agent-factory/design.md:14`. `harness-lean-leader-context`'s Hook parity block is compatible: it adds a deliverer bullet, while this change adds a vendored-location paragraph. The rebase rule is stated in this change's design line 99.
- **Note, not a finding against this change.** The digest's archive order (1 → 2 → 4 → 3) differs from `harness-specs-to-agent-factory/design.md:56,89-92` (core-package, consumes, specs, routines). Both agree that this change archives first.

#### (e) Slicing — PASS
- `.openspec.yaml` `created: 2026-11-14` is not before the cut-off and there is no `[FLUX-n]` tag, so the group shape applies.
- There is one section, and it delivers every scenario.
- There is no other section to depend on, and no registry file is involved.
- No independent outcome could be split off, because every task depends on the bootstrap of task 1.1 and most of them share `scripts/build.mjs`.
- Size: see the `Scope` WARNING.

### Findings
| Severity | Category | Artifact | Line(s) | Issue | Suggested fix |
|----------|----------|----------|---------|-------|---------------|
| CRITICAL | Pipeline | design.md | 93-94 | D13 moves every task into the `agent-factory` checkout but does not say how the pipeline runs there, so the change stops when `/task` runs. **(1) No harness in the checkout:** D1 copies only harness sources, so no generated agents, skills or hooks exist there. **(2) Artifacts in the other repository:** this change's artifacts and `openspec/progress/` are in `fluxput-app`. **(3) Writes denied from Fluxput:** a session started in `fluxput-app` cannot write `../agent-factory`, because `write-allowlist.sh:124-130` denies targets that resolve outside the repository. **(4) Unclassifiable test tasks:** tasks 1.10 and 1.11 name `agent-factory/scripts/*.test.mjs`, which matches none of the red or close globs the leader classifies with (`harness/project.yaml:221,560`). **(5) Gate and PR in Fluxput:** the leader gate runs Fluxput's binding commands, and the PR delivery targets the current repository. **(6) Admin step in task 1.1:** it needs an organisation admin and a filter-repo plus push to a new remote. | State the operating mode in D13, the tasks.md header and the proposal. Conservative option: this change is implemented outside `/task`, in manual sessions in the `agent-factory` checkout. Task 1.1 is done by the user. The gate is the package's `pnpm test` and CI, and the PRs are opened in `agent-factory`. Say this so that `openspec-to-linear` writes it into the issue. Alternative: define a cross-repo `/task` mode, which needs a Fluxput harness change and conflicts with the freeze. |
| CRITICAL | Coherence | design.md | 73, 104 | D6 renames `openspec-to-linear` to `openspec-to-tracker` and leaves Fluxput's references to slice 2. Slice 2 does not plan this: `openspec-to-tracker` appears nowhere in `fluxput-consumes-agent-factory` or `harness-specs-to-agent-factory`. Slice 2 task 1.2 (`fluxput-consumes-agent-factory/tasks.md:4`) deletes `.agents/skills/openspec-to-linear/` on the assumption that the package ships it under that name. The main specs `change-flow` (lines 24, 221-245) and `proposal-review` (line 13) require `openspec-to-linear` by name, and no delta covers the rename. | Conservative option: keep the name `openspec-to-linear` and add it to the core term allowlist (`term-check.yaml`), so the term check with Fluxput's terms accepts it. Drop the rename from D6, task 1.5 and the Risks. Otherwise add the rename, its reference updates and MODIFIED deltas of `change-flow` and `proposal-review` to slice 2, and cite them here. |
| CRITICAL | Coherence | design.md | 49, 52 | D4 limits the `roles.yaml` overlay to `skills`, `model_tier` and `effort_tier` and fails on any other field. The same decision registers extra hooks with "a `hooks:` entry per role in the overlay". Task 1.3 (tasks.md:9) and `specs/harness-distribution/spec.md:30` copy the three-field restriction. As written, either a project's extra hooks cannot be registered, which slice 2 needs for its "extra project hooks", or the build accepts a field the spec says it must refuse. | Add `hooks` to the overlay's allowed fields in D4, in task 1.3, in the spec's field list ("sets a role's `skills:` list, model tier, effort tier and extra hooks"), and as a test row in 1.10. Otherwise register extra hooks in a separate `harness/overrides/hooks.yaml` and state that file in all four places. |
| CRITICAL | Traceability | specs/harness-distribution/spec.md | 117-119 | The scenario "Unreviewed output difference" requires an acceptance comparison that fails and names the output and the difference. No task builds that comparison: task 1.9 records `golden.diff` once, and CI (task 1.8) runs only the fixture builds and the term check. | Add to task 1.9 a comparison script, for example `agent-factory/acceptance/fluxput/compare.mjs`, that rebuilds and fails on any hunk missing from `golden.diff`, naming the output and the hunk, and add a test row for it. Otherwise move this scenario to slice 2, which already has "Migrated binding reproduces today's outputs", and replace it here with a scenario about the recorded, reviewed diff. |
| CRITICAL | Coherence | design.md | 99 | The overlap Risk names the overlapping changes and requirements but cites none of their affected files. `harness-specs-to-agent-factory` (it removes `harness-project-binding`, `provider-agnostic-harness` and this change's `harness-distribution`, and re-syncs per its D5) is absent from Risks. | In the Risks, or in an overlap paragraph, cite `openspec/changes/fluxput-consumes-agent-factory/specs/{harness-project-binding,provider-agnostic-harness}/spec.md` and its `design.md:14` archive-order statement, `openspec/changes/harness-lean-leader-context/specs/provider-agnostic-harness/spec.md` (Hook parity), and `openspec/changes/harness-specs-to-agent-factory/design.md` D5 (re-sync and removal of `harness-distribution` after this change archives). |
| WARNING | Spec | specs/harness-project-binding/spec.md | 29, 33, 39-41 | The burn-in clause, the extended "New environment reaches the scripts" scenario and "Burn-in for an environment the binding does not hold" are not limited to the package. Once this change archives, Fluxput's spec describes behaviour that Fluxput's in-repo `scripts/harness/burn-in.mjs` (fixed `ENVIRONMENTS`) does not have until slice 2. | Limit them to the package, as the other added paragraphs are ("the burn-in script the `agent-factory` package ships reads ..."), and say "the package's burn-in script" in both scenarios. |
| WARNING | Coherence | design.md | 98 | The harness freeze appears only in the design's Risks: not in the proposal Impact, not in task 1.1, and the active Fluxput harness changes with Linear issues (FLUX-2731/2738/2739) are not marked as waiting. The cherry-picks it says are "listed in the golden diff's README" are not in task 1.9's README contents. | Add the freeze to proposal Impact. Have task 1.1 record the bootstrap commit as the freeze start and task 1.9's README list any cherry-picks. Have `openspec-to-linear` set `blockedBy` on FLUX-2731/2738/2739, or state that they are implemented only after slice 3 moves them. |
| WARNING | Coherence | tasks.md | 3 | "No task changes a file of `fluxput-app`" contradicts task 1.9 (tasks.md:21), which migrates `harness/project.yaml` and drafts `harness/overrides/` on a scratch branch of a Fluxput checkout. | Change it to "No task changes a file of `fluxput-app` that is merged; task 1.9 works on a scratch branch that is never merged." |
| WARNING | Scope | tasks.md | 1 | One section of 11 heavy tasks (size L), each spanning dozens of files: task 1.5 alone generalizes every role, mode and process skill. The config rule says an inseparable group too large for one section reduces its scope. D12 argues the work is inseparable but does not judge its size. | State in D12 why the scope cannot shrink, or defer a separable part to a later change. For example, `release.yml` and `.releaserc.json` could follow once a manually cut `v1.0.0` exists, since slice 2 only needs a tag. |
| WARNING | Traceability | design.md | 85 | D10 says "The first release notes carry the Codex re-trust note", but task 1.8 does not cover it, and semantic-release notes come only from commits. | Add to task 1.8 how the note reaches the first release, for example a `BREAKING CHANGE`/commit body on the hook-path commit or a manual edit of the `v1.0.0` notes. |
| WARNING | Traceability | tasks.md | 23 | The scenario "Hook outside a git work tree" (`specs/harness-distribution/spec.md:70-72`) is about a hook, but the root-resolution rows in task 1.10 test only scripts (`runtime.test.mjs`), not `hooks/lib/project-root.sh`. | Add a `hooks.test.mjs` row: a hook run outside a work tree with `CLAUDE_PROJECT_DIR` set resolves to it, and with neither source it fails naming both. |

### Open Items counted as resolved
None.

### Verdict: CHANGES_REQUESTED

**Unresolved CRITICAL issues**: 5
**Warnings**: 6

---

## Audit record

- Verdict: APPROVED
- Context: propose
- Size: L (from exploration.md)
- Reviewer pass: run
- Findings fixed: every finding of the reviewer pass (5 CRITICAL, 6 WARNING), with user decision b (self-hosting bootstrap by a linked Claude session) and index Decisions 15–19 (fix batch report openspec/progress/impl_agent-factory-core-package_proposal-fix.md; final openspec validate --strict and pnpm openspec:check pass)
- Unresolved findings: none
- Artifact hash: 2ba1798fd494410ac59b60acdfbd6dce7d783bbf
- HEAD: 2705ec64b0b9a370a485cdcd885cf9ae253810bf
