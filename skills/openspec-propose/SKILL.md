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

When done, the artifacts go through the mandatory proposal audit (skill `openspec-audit-proposal`, `propose` context). Only an APPROVED verdict, or your explicit override of a non-APPROVED one, launches the `openspec-to-linear` skill to create the Linear epic + subtasks.

When ready to implement, run `/task <FLUX-XXX>` on the created issues.

This flow consumes the exploration produced by `/openspec-explore` (`exploration.md`) as the primary source for every artifact.

---

**Input**: The user's request should include a change name (kebab-case) OR a description of what they want to build.

**Steps**

1. **If no clear input provided, ask what they want to build**

   Use the **AskUserQuestion tool** (open-ended, no preset options) to ask:
   > "What change do you want to work on? Describe what you want to build or fix."

   From their description, derive a kebab-case name (e.g., "add user authentication" → `add-user-auth`).

   The name never ends in `apps`, `packages`, `src` or `tests` (e.g. `fix-shared-packages` → `fix-shared-package-imports`): the leader's Bash write of `openspec/changes/<name>/review.md` would contain one of those path segments and be blocked (see Change-Name Fallback in skill `openspec-audit-proposal`). Pick a different name when the derived one would.

   **IMPORTANT**: Do NOT proceed without understanding what the user wants to build.

1.5. **Classify the work**

   Put the work in exactly one tier before anything else is created:

   | Tier | What it is | Examples | What this skill does |
   |---|---|---|---|
   | 1. Product work | Changes user-visible behaviour, or behaviour a requirement under `openspec/specs/` specifies | a new feature, a new screen, a changed error message or validation rule | The full flow below, unchanged: exploration, proposal, design, spec deltas, tasks, the proposal audit and the Linear epic |
   | 2. Large technical work | Changes no user-visible or spec-specified behaviour, and is too large for a single issue | a library or framework migration, a domain move, a large harness change | The flow below with `skip_specs`: step 5's artifact-batch prompt says `skip_specs`, so the change's `.openspec.yaml` sets `skip_specs: true` and it has proposal.md, design.md and tasks.md and no file under `specs/`. The proposal audit and the Linear epic still run |
   | 3. Small technical work | Changes no user-visible or spec-specified behaviour, and fits in one issue | a dependency bump, a contained refactor | No OpenSpec change. Tell the user to create a Linear issue (skill `create-issue`) and implement it with `/task <FLUX-XXX>`, then stop: no later step runs |

   When it is unclear whether the work changes user-visible or spec-specified behaviour, it is tier 1. State the tier and its reason to the user before step 2.

<!-- BEGIN SYNC: locate-exploration -->
2. **Locate the exploration (input from /openspec-explore)**

   Look for, in order:
   - `openspec/changes/<name>/exploration.md` (change already existed)
   - `openspec/explorations/<name>.md`
   - If no exact match, list `openspec/explorations/` and match by frontmatter `change:` field.

   **If found**: read it fully. It is the primary source of truth for all artifacts. Its `Resolved Questions` section means those questions are ANSWERED — never re-ask the user any of them.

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
   - a context digest whose `## Intent` comes from the exploration's Problem & Goal and the user's ask, never from a proposal, per the `leader-evidence-grounding` capability (without an `exploration.md`: the user's ask, with that gap stated in the section); `## Conventions` naming the docs of every environment the change touches; `## Skills` listing `openspec-propose` and `openspec-explore`;
   - the change name and the report path `openspec/progress/impl_{change}_propose.md`;
   - for tier-2 work (step 1.5), the word `skip_specs`: the batch then writes `skip_specs: true` into `.openspec.yaml` and no spec delta (`harness/roles/implementer.md` › `## Artifact Batch`). Tier-1 work gets no such word.

   The batch writes only under `openspec/changes/<name>/`, runs `openspec validate <name> --strict` and replies `done -> <path>` or `blocked -> <path>`. Use the **TodoWrite tool** to track progress through the artifacts.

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
      - Read `exploration.md` FIRST (if present) and map it into the artifact:

        | exploration.md section | Feeds artifact |
        |---|---|
        | Problem & Goal, Out of Scope | proposal.md |
        | Decisions, Business Logic, Code Map, Conventions That Apply | design.md |
        | Capabilities & Specs Affected, Edge Cases | specs/<capability>/spec.md deltas |
        | Code Map, Affected Environments | tasks.md (environment grouping and batches) |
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

   Show the status, then run the mandatory proposal audit:
   ```bash
   openspec status --change "<name>"
   ```
   Follow skill `openspec-audit-proposal` in the `propose` context. It writes `openspec/changes/<name>/review.md`. If findings remain at the cap, show them and let the user decide whether to edit the artifacts or to override (the override is step 7's).

7. **Create the Linear epic**

   Only when `review.md` is fresh and APPROVED, or when the user explicitly overrides a non-APPROVED verdict at the cap (pass that override on to `openspec-to-linear`, so its precondition does not refuse), invoke the **`openspec-to-linear`** skill (via the Skill tool) passing the change name `<name>` as argument. That skill creates the Linear epic with subtasks in Backlog (no cycle), asks which user to assign ALL issues to, sets internal blockedBy dependencies between subtasks, checks whether the epic is blocked by other pending epics/tasks in backlog (setting `blockedBy`/`relatedTo` on the epic or affected subtasks), and updates tasks.md with the Linear IDs.

**Output**

After completing all artifacts, the audit and the Linear epic, summarize:
- Change name and location
- List of artifacts created with brief descriptions
- Proposal audit: verdict, rounds, the path `openspec/changes/<name>/review.md`, and the unresolved findings or the user's override
- Linear epic and subtasks created (IDs from the openspec-to-linear skill), only when step 7 ran
- What's ready: "All artifacts created! Ready for implementation."
- Prompt: "Run `/task <FLUX-XXX>` on the created issues to start working on the tasks."

**Tasks.md conventions (this project)**

- Condensed batches, not atomic steps: each task is a coherent block of work completable in one session (e.g. "domain multi-cardinality: VO + entity + builder + schemas"), never a checklist of file-by-file micro-steps. A change of medium size should land around 6-10 tasks total.
- Group by environment in dependency order: `## 1. Shared` → `## 2. Backend` → `## 3. Web` / `## 4. Mobile` (only the groups the change touches), or `## N. Harness: <area>` sections, one per coherent area, for a harness change.
- Within a section, production tasks first, then that environment's test task(s) marked `(test-writer)` (Shared: unit; Backend: unit for use cases and domain, integration for routes/RBAC/contracts; Web / Mobile: unit plus one e2e task covering the full user flow; Harness: `scripts/harness/*.test.mjs`). Tests and their support (Object Mothers, mocks, seeds, e2e fixtures) never go inside a production task; the leader routes the `(test-writer)` tasks to the test-writer and classifies each by the paths it names, with no extra marker or section: a task naming unit test files (backend `apps/backend/tests/{domain,application,infrastructure}/**`, web/mobile `*.test.ts(x)`, `packages/shared/tests/**`, `scripts/harness/*.test.mjs`) is red, written before the production batches; a task naming `*.integration.test.ts` files (backend `tests/integration/`, web/mobile `e2e/`) or `ui-evidence/` captures is close, written after them; a task naming both is split by the leader into its red and close parts.
- Never add a "Verification" / "QA" / "final checks" group — verification belongs to each task and to the reviewer.
- A "Verify with" line is optional. On a production task it names ONLY `pnpm --filter <pkg> ts-check` or `pnpm --filter <pkg> exec vitest run [--project=<unit project>] <path>` over a unit test file that already exists or that a red `(test-writer)` task of the same section creates (backend `unit-fast` or `unit-isolated`, web `unit`); in a `Harness: <area>` section, `pnpm harness:build` then `pnpm harness:check`. A harness `(test-writer)` task may name `pnpm harness:test`. Integration and e2e runs belong to the leader gate and CI, never to "Verify with".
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
- Never re-ask the user anything already answered in `exploration.md` (Resolved Questions / Decisions)
