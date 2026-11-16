---
name: openspec-propose
description: Propose a new change with all artifacts generated in one step. Use when the user wants to quickly describe what they want to build and get a complete proposal with design, specs, and tasks ready for implementation.
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: "1.0"
  generatedBy: "1.2.0"
---

Propose a new change - create the change and generate all artifacts in one step.

I'll create a change whose artifacts an `implementer` artifact batch writes:
- proposal.md (what & why)
- design.md (how)
- tasks.md (implementation steps)

When done, the artifacts go through the light proposal audit (skill `openspec-audit-proposal`, `propose` context). Only an APPROVED verdict, or your explicit override of a non-APPROVED one, launches the `openspec-to-linear` skill to create the Zztracker issues (one standalone issue, or an epic with independent subtasks).

For tier-1 and tier-2 work (step 1.5) the flow ends once `openspec-to-linear` has created the Zztracker issues: implementation is a separate flow, run later, and this skill never starts or suggests it. Tier-3 work, and tier-1 work in the small-product lane, create no change and end at step 1.5.

This flow consumes the exploration produced by `/openspec-explore` (`exploration.md`) as the primary source for every artifact.

---

**Input**: The user's request should include a change name (kebab-case) OR a description of what they want to build.

**Steps**

1. **If no clear input provided, ask what they want to build**

   Use the **AskUserQuestion tool** (open-ended, no preset options) to ask:
   > "What change do you want to work on? Describe what you want to build or fix."

   From their description, derive a kebab-case name (e.g., "add user authentication" → `add-user-auth`).

   The name never ends in the name of a code root (`apps/, packages/`, without its slash) (e.g. `fix-shared-packages` → `fix-shared-package-imports`): the leader's Bash write of `openspec/changes/<name>/review.md` would contain one of those path segments and be blocked (see Change-Name Fallback in skill `openspec-audit-proposal`). Pick a different name when the derived one would.

   **IMPORTANT**: Do NOT proceed without understanding what the user wants to build.

1.5. **Classify the work**

   Put the work in exactly one tier before anything else is created:

   | Tier | What it is | Examples | What this skill does |
   |---|---|---|---|
   | 1. Product work, small-product lane | Changes user-visible behaviour, or behaviour a requirement under `openspec/specs/` specifies, and meets every small-product condition: one environment (counted as in `openspec-explore` Step 0), inside an existing capability with a spec under `openspec/specs/`, no migration, no new endpoint, and acceptance criteria that can be written in Gherkin | a web-only notice inside an existing capability, a changed error message in one app | No OpenSpec change. Tell the user to create a Zztracker issue with skill `create-issue`, carrying Gherkin acceptance criteria, and implement it with `/task <ZZ-XXX>`, then stop: no later step runs |
   | 1. Product work, full-product lane | Changes user-visible or spec-specified behaviour, and misses at least one small-product condition | a new feature, a new screen, a new endpoint, a change across two environments | The full flow below, unchanged: exploration, proposal, design, spec deltas, tasks, the proposal audit and the Zztracker issues |
   | 2. Large technical work | Changes no user-visible or spec-specified behaviour, and is too large for a single issue | a library or framework migration, a domain move, a large harness change | The flow below with `skip_specs`: step 5's artifact-batch prompt says `skip_specs`, so the change's `.openspec.yaml` sets `skip_specs: true` and it has proposal.md, design.md and tasks.md and no file under `specs/`. The proposal audit and the Zztracker issues still run |
   | 3. Small technical work | Changes no user-visible or spec-specified behaviour, and fits in one issue | a dependency bump, a contained refactor | No OpenSpec change. Tell the user to create a Zztracker issue (skill `create-issue`) and implement it with `/task <ZZ-XXX>`, then stop: no later step runs |

   When it is unclear whether the work changes user-visible or spec-specified behaviour, it is tier 1. When it is unclear whether tier-1 work meets every small-product condition, it takes the full-product lane. State the tier, the lane for tier 1, and the reason to the user before step 2.

<!-- BEGIN SYNC: locate-exploration -->
2. **Locate the exploration (input from /openspec-explore)**

   Look for, in order:
   - `openspec/changes/<name>/exploration.md` (change already existed)
   - `openspec/explorations/<name>.md`
   - If no exact match, list `openspec/explorations/` and match by frontmatter `change:` field.

   **If found**: read it fully, including its frontmatter `size:` and `environments:`. It is the primary source of truth for all artifacts. Its `Resolved Questions` section means those questions are ANSWERED — never re-ask the user any of them.

   **If NOT found**: do not silently continue. Warn and ask via **AskUserQuestion**:
   > "No exploration found for this change. Without it, artifacts are based only on the description and gaps tend to surface mid-implementation. Run `/openspec-explore <name>` first (recommended), or continue without exploration?"

   Options: "Run explore first" / "Continue without exploration". If the user picks explore, stop here.

3. **Create the change directory**
   ```bash
   openspec new change "<name>"
   ```
   This creates a scaffolded change at `openspec/changes/<name>/` with `.openspec.yaml`.

   If the exploration lives at `openspec/explorations/<name>.md`, move it into the change now:
   ```bash
   mv "openspec/explorations/<name>.md" "openspec/changes/<name>/exploration.md"
   ```
   It will be archived with the change and becomes prior art for future explorations.
<!-- END SYNC: locate-exploration -->

4. **Get the artifact build order**
   ```bash
   openspec status --change "<name>" --json
   ```
   Parse the JSON to get:
   - `applyRequires`: array of artifact IDs needed before implementation (e.g., `["tasks"]`)
   - `artifacts`: list of all artifacts with their status and dependencies

5. **Create artifacts in sequence until apply-ready, through the implementer artifact batch**

   This session never writes an artifact itself. Launch one `implementer` whose prompt says `artifact batch`, with:
   - a context digest whose `## Intent` comes from the exploration's Problem & Goal and the user's ask, never from a proposal, per the `leader-evidence-grounding` capability (without an `exploration.md`: the user's ask, with that gap stated in the section); `## Conventions` naming `openspec/config.yaml` only, never environment docs; `## Skills` listing `openspec-propose` and `openspec-explore`;
   - an inline `--- EXPLORATION ---` block carrying the exploration's size and environments (frontmatter), Problem & Goal, Decisions, Resolved Questions, Capabilities & Specs Affected, Edge Cases, Out of Scope, Affected Surfaces and Open Risks, copied from `exploration.md` (omitted when there is no exploration);
   - the change name and the report path `openspec/progress/impl_{change}_propose.md`;
   - for tier-2 work (step 1.5), the word `skip_specs`: the batch then writes `skip_specs: true` into `.openspec.yaml` and no spec delta (`harness/roles/modes/implementer/artifact.md`). Tier-1 work gets no such word.

   The batch reads nothing beyond `openspec instructions`, `openspec/config.yaml` and the inline block — no environment docs or skills; it reads `exploration.md` itself only when the prompt carries no inline block. It writes only under `openspec/changes/<name>/`, runs `openspec validate <name> --strict` and replies `done -> <path>` or `blocked -> <path>`. Use the **TodoWrite tool** to track progress through the artifacts.

   a. **What the artifact batch does, in dependency order, for each artifact that is `ready` (dependencies satisfied)**:
      - Get instructions:
        ```bash
        openspec instructions <artifact-id> --change "<name>" --json
        ```
      - The instructions JSON includes:
        - `context`: Project background (constraints for you - do NOT include in output)
        - `rules`: Artifact-specific rules (constraints for you - do NOT include in output)
        - `template`: The structure to use for your output file
        - `instruction`: Schema-specific guidance for this artifact type
        - `outputPath`: Where to write the artifact
        - `dependencies`: Completed artifacts to read for context
      - Read any completed dependency files for context
<!-- BEGIN SYNC: exploration-mapping -->
      - Use the inline exploration FIRST (fallback when the prompt carries none: read `exploration.md`, if present) and map it into the artifact:

        | exploration section | Feeds artifact |
        |---|---|
        | Problem & Goal, Out of Scope | proposal.md |
        | Decisions, Affected Surfaces | design.md |
        | Capabilities & Specs Affected, Edge Cases | specs/<capability>/spec.md deltas |
        | Affected Surfaces, environments, size | tasks.md (independent outcome groups, one `## N.` section each, and their batches) |
        | Resolved Questions, Open Risks | do not re-ask; carry accepted risks into proposal.md |
<!-- END SYNC: exploration-mapping -->
      - Create the artifact file using `template` as the structure
      - Apply `context` and `rules` as constraints - but do NOT copy them into the file
      - Show brief progress: "Created <artifact-id>"

   b. **Continue until all `applyRequires` artifacts are complete**
      - On `done`, read the report, then re-run `openspec status --change "<name>" --json`
      - Check if every artifact ID in `applyRequires` has `status: "done"` in the artifacts array
      - Relaunch the artifact batch for any `applyRequires` artifact still missing; stop when all are done

   c. **If the artifact batch replies `blocked`** (an artifact needs user input):
      - Read its report and use the **AskUserQuestion tool** to ask the user the question it names
      - Relaunch the artifact batch with the answer, then continue with creation

6. **Audit the proposal**

   Show the status, then run the light proposal audit:
   ```bash
   openspec status --change "<name>"
   ```
   Follow skill `openspec-audit-proposal` in the `propose` context: `openspec validate <name> --strict` and `pnpm openspec:check <name>` always, one reviewer pass when the exploration's size is M or L (M when the size is missing) and always, whatever the size, for a `skip_specs: true` change, at most one artifact fix batch. It writes `openspec/changes/<name>/review.md`. If a CRITICAL finding remains after the fix batch, show the findings and let the user decide whether to edit the artifacts (and run a new audit) or to override (the override is step 7's).

7. **Create the Zztracker issues**

   Only when `review.md` is fresh and APPROVED, or when the user explicitly overrides a non-APPROVED verdict (pass that override on to `openspec-to-linear`, so its precondition does not refuse), invoke the **`openspec-to-linear`** skill (via the Skill tool) passing the change name `<name>` as argument. That skill creates, in Backlog (no cycle), one standalone issue for a one-section change or an epic with one independent subtask per section (no `blockedBy` between them; a legacy change keeps the environment-order `blockedBy` between its subtasks), asks which user to assign ALL issues to, checks whether the work is blocked by other pending epics/tasks in backlog (setting `blockedBy`/`relatedTo` on the epic or affected subtasks), and updates tasks.md with the Zztracker IDs.

   The flow ends here.

**Output**

After completing all artifacts, the audit and the Zztracker issues, summarize:
- Change name and location
- List of artifacts created with brief descriptions
- Proposal audit: verdict, size, the path `openspec/changes/<name>/review.md`, and the unresolved findings or the user's override
- `review.md` and the artifacts are left uncommitted, for the user to commit on an explicit order
- Zztracker issues created — the standalone issue, or the epic and its subtasks (IDs from the openspec-to-linear skill), only when step 7 ran
- End of the spec flow: "Specs, scenarios, tasks and Zztracker issues are ready. Implementation is a separate flow." Never suggest a command that starts implementation and never offer to implement.

**Tasks.md conventions (this project)**

- Condensed batches, not atomic steps: each task is a coherent block of work completable in one session (e.g. "order totals: value object + entity + schemas"), never a checklist of file-by-file micro-steps. A change of medium size should land around 6-10 tasks total.
- Group by outcome, as the `tasks` rules of `openspec/config.yaml` state: each `## N. <outcome>` section is an independent group that delivers at least one spec scenario end to end and crosses the environments it needs, with no section depending on another (`## N. Harness: <area>` sections, under the same rule, for a harness change). The config rules own what makes two pieces of work one group, the registry files that do not, the limit of 4 sections and the legacy shape; never restate them here. The exploration's proposed groups are the starting point.
- Within a section, production tasks first in the environment order of the config rules, then the section's test task(s) marked `(test-writer)` (each environment's unit tests, plus integration tests for its endpoints and one e2e task covering the full user flow where its testing skills have them; a harness code section: red rows in the test files of that code (apps/*/src/**/*.test.ts, packages/*/src/**/*.test.ts)). A harness prose section has no `(test-writer)` task (leader step 5 defines harness prose and harness code). Tests and their support (Object Mothers, mocks, seeds, e2e fixtures) never go inside a production task; the leader routes the `(test-writer)` tasks to the test-writer and classifies each by the paths it names, with no extra marker or section: a task naming unit test files (`apps/*/src/**/*.test.ts, packages/*/src/**/*.test.ts`) is red, written before the production batches; a task naming integration or e2e files or UI evidence captures (`apps/backend/tests/integration/**, apps/*/e2e/**`) is close, written after them; a task naming both is split by the leader into its red and close parts.
- Never add a "Verification" / "QA" / "final checks" group — verification belongs to each task and to the reviewer.
- A "Verify with" line is optional. On a production task it names ONLY a scoped check of the task's own environment (the one holding the files the task names; the section's environment in a section whose header names one) (`environments[].scoped_checks` of the binding: shared `pnpm --filter @packages/shared exec vitest run <test-file-path>`; backend `pnpm --filter backend exec vitest run --project=unit-fast <test-file-path>`, `pnpm --filter backend ts-check`; web `pnpm --filter web exec vitest run --project=unit <test-file-path>`, `pnpm --filter web ts-check`; mobile `pnpm --filter mobile exec vitest run <test-file-path>`, `pnpm --filter mobile ts-check`), with a placeholder filled by a unit test file that already exists or that a red `(test-writer)` task of the same section creates; in a `Harness: <area>` section, `pnpm dlx github:fluxput/agent-factory#$(cat .agent-factory/version) build` then `pnpm dlx github:fluxput/agent-factory#$(cat .agent-factory/version) check`. A harness `(test-writer)` task may name `pnpm dlx github:fluxput/agent-factory#$(cat .agent-factory/version) test`. Integration and e2e runs belong to the leader gate and CI, never to "Verify with".
- Same shape as the `tasks` rules of `openspec/config.yaml`.

**Artifact Creation Guidelines**

- Follow the `instruction` field from `openspec instructions` for each artifact type
- The schema defines what each artifact should contain - follow it
- Read dependency artifacts for context before creating new ones
- Use `template` as the structure for your output file - fill in its sections
- **IMPORTANT**: `context` and `rules` are constraints for YOU, not content for the file
  - Do NOT copy `<context>`, `<rules>`, `<project_context>` blocks into the artifact
  - These guide what you write, but should never appear in the output

**Guardrails**
- Create ALL artifacts needed for implementation (as defined by schema's `apply.requires`)
- Always read dependency artifacts before creating a new one
- If context is critically unclear, ask the user - but prefer making reasonable decisions to keep momentum
- If a change with that name already exists, ask if user wants to continue it or create a new one
- Never write an artifact in this session: the implementer artifact batch writes every one (step 5); check that each exists with `openspec status` before proceeding
- If `exploration.md` exists, treat it as the source of truth; never contradict its Decisions without flagging it to the user
- Propose the minimum, per the `## Simplicity` rule of the project instructions; design.md and tasks.md name the standard tool when one covers the need
- Never re-ask the user anything already answered in `exploration.md` (Resolved Questions / Decisions)
