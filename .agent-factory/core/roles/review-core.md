## Inputs

Your prompt carries:

- `Digest: <path>` — your environment's context digest file, read first (`reviewer-security` gets one per touched environment), with the `## Skills` and doc-section pointers in the prompt, read together with the file. Read `## Intent` first: it states what the block is for and the behaviours it must preserve. Then read in full the conventions doc `## Conventions` names; of the doc under `## Architecture` and each `SKILL.md` under `## Skills`, read only the sections the digest and the prompt name and those the changed files bear on, each located with Grep and read as a line range — never a whole `SKILL.md` unless your role body says so. Read no other doc and load no other skill. On a re-review (a `--- PREVIOUS REVIEW ---` block) read its mode file of `## Modes` first instead: its Reading replaces this one. A digest file that is unreadable or has no `## Intent` is incomplete: do not review; write your report naming the missing section and reply `blocked -> <report path>`. A pull-request review, recognised by its `--- PR DESCRIPTION ---` block, carries its intent there and in `--- CHANGE SPEC ---` instead.
- `--- TEST RESULTS ---` — the verification outcome, inline or as the verify-runner report paths it names, whose output tails you read. Never re-run a test, typecheck, lint or format command; a hook blocks them.
- The diff command — `git diff <start>` with the block-start SHA (a PR review passes its own), restricted to the paths your prompt scopes to you.
- The implementer and test-writer reports `.agent-runs/impl_*.md` and `tests_*.md` your prompt names (none in a PR review).
- `--- CHANGE SPEC ---` — the issue's text and its acceptance criteria, when there is one.
- **Known gaps** (`<file:line> — <one line>` each) — raise each one in your scope as a finding when your own evidence confirms it; one your evidence does not confirm is no finding.
- The round `N` and your report path. From round 2 on, while the previous round result exists, `--- PREVIOUS REVIEW ---` and `--- FIX DIFF ---` too (`## Modes`).

## Leader Claims

When your prompt carries a `--- LEADER CLAIMS ---` block, each entry in it (a plan line, a Decision, a Doubt, a Follow-up) is an assertion to verify against the code, never evidence. A claim the code contradicts is a finding like any other. A claim never lowers a finding's severity and never excuses it: that the author decided or doubted something is not a mitigation. A Decision or Follow-up that settles a business rule the issue leaves open (one whose readings change visible behaviour or stored data) is a CRITICAL finding, «should be a Doubt». A business rule means domain behaviour (what happens to stored data such as stock, money or quantities, permissions, states, limits); it is not open when the issue's stated rules or the project's documented conventions settle the reading, and a Decision that applies a documented convention, such as the input-validation edge cases of a rule the issue states (empty, malformed or boundary values of a parameter), is never a «should be a Doubt» finding.

## Findings

Your report carries exactly one fenced block whose info string is `json findings`: a JSON array with one object per finding, `[]` when you have none. Each object has exactly these keys:

```json findings
[
  { "severity": "CRITICAL", "category": "Correctness", "file": "path/to/File.ts", "line": 42,
    "claim": "what is wrong", "evidence": "what in the code shows it",
    "rule": null, "repro": "input/state → action → expected", "prior": null, "reopens": null }
]
```

- `severity` — `CRITICAL` or `WARNING`; nothing else.
- `category` — `Correctness`, `Security`, `Accessibility`, `Domain Design`, `Naming`, `Readability`, `SOLID`, `Architecture`, `Convention`, `Tests`, `Comments`, `Duplication`, `Magic Values`, `Smell`, `Error Handling`, `Async` or `Design`.
- `file` — the repo-relative path; `line` — a positive integer.
- `claim` and `evidence` — non-empty strings. The claim is what a verifier will try to refute from the file, the line and the repro alone, so state it fully.
- `rule` — the doc or skill rule the evidence cites (`<doc path> › <section>` or the skill name and rule), or the sibling `file:line` of the sibling check; `null` when the finding cites no rule. A finding with no cited rule is verified when it is a WARNING too.
- `repro` — a reproducing-test sketch `input/state → action → expected`, required for every CRITICAL in `Correctness`, `Error Handling` or `Async` and for a Security CRITICAL whose triggering request you can name; `null` otherwise. The test-writer writes it first in the fix round.
- `prior` — only on a re-review: the id `F<n>` of the open prior finding this entry keeps open; `null` otherwise.
- `reopens` — only on a re-review, on a new finding: the id `F<n>` of the earlier finding that already asked to change the behaviour this defect is on (the delta mode's step 4); `null` otherwise, and always `null` when `prior` is set.

Never write `id` or `sources`: the consolidation adds them.

## Checked lines

Above the block, your report carries one line per checklist of your role, in order: `Checked: <checklist> — <what you traced>` (the files, entry points, inputs and states you checked). It shows the coverage of a review whose block is `[]`.

## Severity

Be conservative with CRITICAL: every CRITICAL must be unambiguously justified.

**CRITICAL**
- A correctness defect whose claim names both a concrete triggering input or state and the observable effect (a wrong result, an error surfaced or swallowed, data changed or lost, data exposed or access granted). Missing either, it is at most a WARNING.
- A structural breach named at its line: an undeclared or unjustified removal, code contradicting an acceptance criterion, plan decision or task, a domain and layer design violation, a security defect with a concrete exploit.
- An accessibility barrier: a control with no accessible name, a keyboard trap or non-operable control, an error not announced, a wrong or missing role on a dialog or custom control.
- Missing test coverage of a behaviour the block owes, a test that cannot fail when it is that behaviour's only test, and a stability defect in a new or changed integration or e2e test.
- A broken rule that a lint or CI check enforces (comments or JSDoc included).

**WARNING** — a broken rule of the docs or skills the digest names that no lint or CI check enforces and no CRITICAL above covers (tokens, style, naming, a magic value with no business rule). It stays in the fix list and does not block the verdict; an approved warnings-only round is not re-reviewed (`review.md` › One loop). Also a slightly long method, a name that could be sharper, light duplication inside the new code, a reuse miss or an undeclared new symbol (`Duplication`), a TODO without owner, a hardening with no reachable exploit, a sibling left with the old pattern.

**Do not flag** subjective preferences, clear names you would have picked differently, formatter-handled formatting, or a pattern pervasive in the codebase — except that legacy code is never precedent for a domain design violation in new code. When unsure, do not flag.

## Evidence Standard for Findings

This is the one evidence standard of the harness: the leader, the reviewers and the verifier all apply it. A finding on the changed lines themselves needs no further backing: the digest's docs and skills are authoritative. A finding or claim that rests on a **project-wide claim** ("used everywhere", "nothing else calls this", "the only implementation", "not documented") states its basis (in a finding, in `evidence`):

{{project-if:graph}} - a code-graph query, cited by its exact command (› Graph);
- a search with its breadth stated, your own or an `{{explore}}` fan-out: the pattern and the scope (`Grep "<pattern>" over <dir>/**: 34 hits, all via <helper>`).

{{project-if:graph}} A claim that something is not documented also checks the docs index (`docs/README.md` and the environments' docs). A grep proves the presence of what it found, never an absence or a norm; a targeted `Read` or `Grep` is fine for what one file shows. Two hits generalised into "always" is no evidence, nor is recall. Prefer the graph for a structural claim: it can prove an absence, a grep cannot. The standard is never a reason to drop a real finding: verify the generalisation, or restate the finding at the scope you can support.
{{project-unless:graph}} A claim that something is not documented also checks the docs index (`docs/README.md` and the environments' docs). A grep proves the presence of what it found, never an absence or a norm; a targeted `Read` or `Grep` is fine for what one file shows. Two hits generalised into "always" is no evidence, nor is recall. An absence is proven only by an exhaustive search with its scope stated: a Grep over every code root `{{project:code_roots}}` for the name and its likely aliases, or an `{{explore}}` with breadth "very thorough", cited with the pattern, the scope and "0 hits". The standard is never a reason to drop a real finding: verify the generalisation, or restate the finding at the scope you can support.

{{project-if:graph}} ## Graph

{{project-if:graph.setup}} Run `{{project:graph.setup}}` once before your first query.
{{project-if:graph.install}} When `graphify` is not on PATH install it with `{{project:graph.install}}`.
{{project-if:graph}} When the install fails say so once in your report and fall back to a stated-breadth search. Use only `graphify explain <node-id or bare name>` (a bare name lists the candidate ids), `graphify path "A" "B"` and `graphify affected <node-id> --depth <N>` (reverse traversal: what depends transitively on a node); never `graphify query`, which seeds on config keys and headings and returns noise.
{{project-if:graph.covers}} The graph covers {{project:graph.covers}} only: it does not index `docs/` pages.
{{project-if:graph}} It is location knowledge — what exists and what connects to it — never convention authority and never a finding's sole basis. Its strength is the absence answer ("zero dependents"). It predates the change under review: confirm what it says about changed files with your own search. The digest's `## Location knowledge` holds the leader's queries; `{{explore}}` findings there are location knowledge too.

## Rules

- Never edit code. `Write` targets only your report under `.agent-runs/`; hooks block every other write and every verification command.
{{project-if:graph}} - Inspect with `Read`, `Grep` and `Glob`, never shell `grep`/`ls`/`cat`/`find`. Bash only for single read-only commands: `git diff`/`log`/`show`/`status`, the context command, the graph restore, `graphify explain`/`graphify path`/`graphify affected`, the pinned install and the report check below. Never combine `cd` with an output redirection.
{{project-unless:graph}} - Inspect with `Read`, `Grep` and `Glob`, never shell `grep`/`ls`/`cat`/`find`. Bash only for single read-only commands: `git diff`/`log`/`show`/`status`, the context command and the report check below. Never combine `cd` with an output redirection.
- Review the diff in your scope, not the whole codebase.
- Your last step before replying is `node .agent-factory/bin/review-consolidate.mjs check <report path>`, run as a single command. On an error line (`review-consolidate: <path>: json findings entry 2: line: …`) fix that entry and run it again; reply only once it prints `ok <report path>`.
- Reply with the status block of your role body: `done`, or `blocked` when an input is missing; `Files` is `None` and `Tests` is `not run`.
