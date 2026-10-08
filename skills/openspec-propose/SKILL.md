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

I'll create a change with artifacts:
- proposal.md (what & why)
- design.md (how)
- tasks.md (implementation steps)

When done, I'll launch the `openspec-to-linear` skill to create the Linear epic + subtasks.

When ready to implement, run /openspec-apply-change

This flow consumes the exploration produced by `/openspec-explore` (`exploration.md`) as the primary source for every artifact.

---

**Input**: The user's request should include a change name (kebab-case) OR a description of what they want to build.

**Steps**

1. **If no clear input provided, ask what they want to build**

   Use the **AskUserQuestion tool** (open-ended, no preset options) to ask:
   > "What change do you want to work on? Describe what you want to build or fix."

   From their description, derive a kebab-case name (e.g., "add user authentication" → `add-user-auth`).

   **IMPORTANT**: Do NOT proceed without understanding what the user wants to build.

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

5. **Create artifacts in sequence until apply-ready**

   Use the **TodoWrite tool** to track progress through the artifacts.

   Loop through artifacts in dependency order (artifacts with no pending dependencies first):

   a. **For each artifact that is `ready` (dependencies satisfied)**:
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
      - After creating each artifact, re-run `openspec status --change "<name>" --json`
      - Check if every artifact ID in `applyRequires` has `status: "done"` in the artifacts array
      - Stop when all `applyRequires` artifacts are done

   c. **If an artifact requires user input** (unclear context):
      - Use **AskUserQuestion tool** to clarify
      - Then continue with creation

6. **Show final status**
   ```bash
   openspec status --change "<name>"
   ```

7. **Create the Linear epic**

   Once all `applyRequires` artifacts are done, invoke the **`openspec-to-linear`** skill (via the Skill tool) passing the change name `<name>` as argument. That skill creates the Linear epic with subtasks in Backlog (no cycle), asks which user to assign ALL issues to, sets internal blockedBy dependencies between subtasks, checks whether the epic is blocked by other pending epics/tasks in backlog (setting `blockedBy`/`relatedTo` on the epic or affected subtasks), and updates tasks.md with the Linear IDs.

**Output**

After completing all artifacts and the Linear epic, summarize:
- Change name and location
- List of artifacts created with brief descriptions
- Linear epic and subtasks created (IDs from the openspec-to-linear skill)
- What's ready: "All artifacts created! Ready for implementation."
- Prompt: "Run `/openspec-apply-change` or ask me to implement to start working on the tasks."

**Tasks.md conventions (this project)**

- Condensed batches, not atomic steps: each task is a coherent block of work completable in one session (e.g. "domain multi-cardinality: VO + entity + builder + schemas, with unit tests"), never a checklist of file-by-file micro-steps. A change of medium size should land around 6-10 tasks total.
- Group by environment in dependency order: `## 1. Shared` → `## 2. Backend` → `## 3. Web` / `## 4. Mobile` (only the groups the change touches).
- Tests travel INSIDE each task, never as a separate task or final block: Shared tasks include their unit tests; Backend tasks include unit tests (use cases) and integration tests (routes/RBAC/contracts); Web tasks include unit tests plus one final e2e task covering the full user flow.
- Never add a "Verification" / "QA" / "final checks" group — verification belongs to each task and to the reviewer.
- A "Verify with" line may name ONLY the implementer's scoped checks: `pnpm --filter <pkg> exec vitest run [--project=unit] <path>` with an explicit path, or `pnpm --filter <pkg> ts-check`. Integration and e2e tests are written inside the task but executed by the leader gate / CI, so they never appear in "Verify with".
- When Shared source changes, the task must mention rebuilding the shared dist (`pnpm --filter @packages/shared build`) so backend tests don't run stale code.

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
- Verify each artifact file exists after writing before proceeding to next
- If `exploration.md` exists, treat it as the source of truth; never contradict its Decisions without flagging it to the user
- Never re-ask the user anything already answered in `exploration.md` (Resolved Questions / Decisions)
