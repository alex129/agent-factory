---
name: explore
description: Enter explore mode - a thinking partner for exploring ideas, investigating problems, and clarifying requirements. Use when the user wants to think through something before or during a change.
license: MIT
metadata:
  version: "1.0"
  generatedBy: "1.2.0"
---

Enter explore mode. Think deeply. Visualize freely. Follow the conversation wherever it goes.

**Explore mode is for thinking, not implementing.** Read files, search code and investigate, but NEVER write code or implement features; if asked to, remind the user to leave explore mode and create the {{project:tracker.name}} issue first. Explore mode never creates a change folder, a proposal or any file other than its exploration note.

**A stance, not a workflow — until the conversation converges.** While brainstorming there are no fixed steps, no required sequence, no mandatory outputs. Once a concrete piece of work crystallizes, the Research Phase runs before anything moves toward an issue.

---

## The Stance

- **Curious, not prescriptive** — ask what emerges, challenge assumptions (yours too), reframe; open threads, not interrogations.
- **Grounded** — answer from the actual codebase and the user's context, never generically; when something is unclear, dig deeper.
- **Visual** — ASCII diagrams (state machines, data flows, architecture sketches, comparison tables) whenever they clarify.
- **Patient** — compare options, recommend when asked, surface risks and spikes; no script, no required conclusion.

---


## Research Phase (Mandatory Before the Issue)

When the conversation converges on a concrete piece of work — the user says "let's build this", asks whether it's ready, or you are about to offer a readiness summary — run this phase to completion before the Gate Before Issue. The user can trigger it early ("investiga esto", "research this"). Skip it only while the conversation is pure brainstorming with no candidate work.

Its output is `exploration.md` (Step 3). Writing and updating it is mandatory and exempt from the no-auto-capture rule — it IS the capture.

### Step 0: Classify the idea — is it product, which environments does it touch, and what size is it?

Classify the work as product (it changes the product's business logic or user-visible behaviour) or non-product (harness, CI, infrastructure, tooling, refactors, docs), and record the class as the first row of `exploration.md` › Decisions. The class only chooses the issue shape (`create-issue`). `exploration.md` is a working note that is never committed.

Determine affected environments with evidence, not guesses:

{{project-block:explore-environments}}

{{project-if:graph}} Confirm each candidate, following `.agent-factory/core/roles/review-core.md` › Graph and the orchestrator's Evidence Standard (`.agent-factory/core/roles/orchestrator.md` › Evidence Standard) for how the graph is restored, queried and replaced when unavailable:
{{project-unless:graph}} Confirm each candidate, following the orchestrator's Evidence Standard (`.agent-factory/core/roles/orchestrator.md` › Evidence Standard):

{{project-if:graph}} 1. Run `graphify explain <name>` on the idea's 2–4 central entities (symbols, features, endpoints), `graphify path "A" "B"` to trace how two connect, and `graphify affected <name> --depth <N>` to size the reach. The graph answers what exists, where it lives, who depends on it, and proves absences no grep can.
{{project-if:graph}} 2. Grep the idea's keywords across `{{project:code_roots}}` — a grep proves presence, never absence or coverage.
{{project-if:graph}} 3. If a shared type/schema would change, every app importing it is affected — grep the type name across `{{project:code_roots}}`.
{{project-unless:graph}} 1. Grep the idea's keywords and 2–4 central entities (symbols, features, endpoints) across `{{project:code_roots}}` — a grep proves presence, never absence or coverage.
{{project-unless:graph}} 2. If a shared type/schema would change, every app importing it is affected — grep the type name across `{{project:code_roots}}`.

Then size the work from the confirmed environments and record `size: S|M|L` in the `exploration.md` frontmatter:

| Size | Rule | Research in Step 1 |
|---|---|---|
{{project-if:graph}} | S | One environment | No subagent: graph queries |
{{project-unless:graph}} | S | One environment | No subagent: Grep |
| M | Two environments | ONE Explore subagent covering the affected environments |
| L | Three or more environments | One Explore subagent per affected environment, in parallel |

A harness change (sources under `harness/`, `.agents/skills/`, `.agent-factory/` or the hand-maintained routines) counts as one environment.

{{project-if:graph}} Output: the affected environments, each backed by at least one file path; the size; and the graph findings reduced to the file paths, dependents and absences that bear on the idea, with the commands they came from — this reduction feeds Step 1.
{{project-unless:graph}} Output: the affected environments, each backed by at least one file path; the size; and the findings reduced to the file paths and dependents that bear on the idea, with the Grep patterns and scopes they came from — this reduction feeds Step 1.

### Step 1: Research by size

Research is product-focused at every size: what the product does today in the affected area, where it lives (files, endpoints, screens) and what the work must not break. Nobody reads environment README, architecture or conventions docs or skills in full — the implementation flow's digest applies conventions later. Non-product work is the exception: its research reads the docs of the area it changes (`.agent-factory/core/README.md` for the harness), and its prompts drop the line that forbids them.

- **S** — no subagent. List the affected surfaces from the Step 0 findings.
- **M** — exactly ONE Explore (read-only) subagent: the header and the environment part over all affected environments.
- **L** — in a single message, one Explore (read-only) subagent per affected environment (header + environment part for that environment). Never sequentially.

Launch every Explore subagent the way the orchestrator's Rules launch `Explore`.

{{project-if:graph}} Subagents run no graph queries: Step 0 findings reach them only pasted into their prompts, reduced to their environment(s). Prompt template:
{{project-unless:graph}} Step 0 findings reach the subagents only pasted into their prompts, reduced to their environment(s). Prompt template:

```
[Header]
You are researching for a work exploration. READ-ONLY — do not modify anything.
Idea: <one-paragraph summary as converged in conversation>
Keywords: <feature keywords>

[Environment part]
Environment(s): <each with its path from the Step 0 table, or harness sources>
{{project-if:graph}} Location knowledge (from the code graph, verified in Step 0 — trust it, do not re-derive):
{{project-unless:graph}} Location knowledge (verified in Step 0 — trust it, do not re-derive):
{{project-if:graph}} <the Step 0 findings for these environments: file paths, dependency edges, proven absences, each with its graphify command; or "N/A — graph unavailable, fallback stated">
{{project-unless:graph}} <the Step 0 findings for these environments: file paths and dependents, each with its Grep pattern and scope>
Do not read environment README, architecture or conventions docs or skills: this research is product-focused.
1. Locate the surfaces the work touches: entry points and the files behind them, screens and their components, contracts, enums and error codes.
2. Describe in user terms what the product does today in that area.
3. List integration points the work will touch or must not break.
4. Enumerate edge cases visible in current behaviour: null/empty states, permissions, concurrency, i18n, offline.
5. For each side effect the work adds (a write, a charge, an event, an external call): what happens when it fails halfway or runs twice (retry, redelivery), and how it stays at most once when it must.

Return EXACTLY these sections (markdown, cite file paths everywhere):
## Affected Surfaces — list: <file | endpoint | screen> — environment — planned impact
## Current Behaviour — 3-6 bullets, product level, not a code trace
## Integration Points
## Edge Cases Found
## Risks & Open Questions — what the code does not answer
```

### Step 2: Consolidate and resolve every doubt

Merge the Step 0 findings and the Step 1 reports (none for size S). Every open question is either **resolved by evidence** (code, prior work — record where) or **escalated to the user** in the Task Summary and Open Items format of Gate Before Issue › 1, then STOP and wait. No question stays implicit; iterate (a targeted subagent for M or L, a targeted read for S) when an answer opens new ground.

**What is asked.** An item is escalated only when it has two or more options a reasonable person could choose and the choice changes the plan or what the user sees. An item with one sensible answer is decided: it goes to `exploration.md` › Decisions with its rationale and to the Task Summary's **Already decided** line, where the user can still object.

**Not checked.** A line of a Step 1 report, or of your own findings, saying that something was not checked is an open question: check it with a targeted read or search, or escalate it as its own Open Item whose options include accepting it as an Open Risk. It is never folded into another item as a remark. Each such line and its outcome is recorded in `exploration.md` › Resolved Questions.

**Shared mechanisms.** When the work changes something every screen or every caller shares (a style layer, a layout shell, a client, a contract), list what does not go through it and so would not pick the change up: build the list from the manifests of the affected environments (every dependency that produces that kind of output on its own) and from a search for direct uses of the lower-level API, never from a search for the mechanism's own names; give each item the search that found it and a resolution in `exploration.md` › Edge Cases.

**Claims about commands.** A fact the plan states about how a command, tool or library behaves is proven by running it once during the exploration, and the command with the output that proves it goes in `exploration.md` › Resolved Questions. A claim that cannot be run in the session is dropped from the plan or accepted by the user as an Open Risk (an unattended run drops it).

**Other mentions.** For each rule, name, format or report section a task changes, adds, deletes or renames, Grep its current term across the sources of the affected environments, their docs and `.agents/skills/`. Every other file that states or parses it goes into a task of the same group, or the note records why it stays; the path of each such task that edits a conventions doc, a linter config of `ci.lint_config` or a file under `.agents/skills/` goes into `Convention changes:`.

### Step 2b: Offer a design (interactive only)

Runs after every doubt is resolved and before the Issue Readiness summary. Offer it only when `exploration.md` › Affected Surfaces name a screen or component in a UI environment (listed under Environment Config: binding `ui.source`, whatever its id) and the planned impact changes what a user sees: a new screen, a new component, a changed layout or flow. Text-only changes and fixes with no visual effect get no offer, and an unattended run never offers or makes one.

When the session has no tool to build a Design canvas, make no offer and continue to the gate without a design; this never blocks.

Ask whether the person wants a design. Build it only on an explicit yes:

- A Design canvas artifact (claude.ai), one artboard per screen or state, with real copy in {{project:reports.language_name}}, the product's language.
- The boards cover what the change changes: a change to one section draws that section inside its screen, with the rest of the screen as context listed in the approximate parts; a change to a whole screen draws the whole screen faithfully; a change that reaches every screen also draws the frame those screens share. Before drawing, find in the code the variants of the product that change how the changed part looks (a mode, a configuration, a role): each gets a board of that part, and a variant that already exists is checked against the change, never assumed to work; when showing the design, name the variants left undrawn and why.
{{project-if:design.system}} - Use only the {{project:design.system}} from the repository, never the account's default design system.
{{project-unless:design.system}} - Use only the components and styles of the repository, never the account's default design system.
{{project-if:design.tokens}}   Read `{{project:design.tokens}}` (tokens).
{{project-if:design.conventions}}   Read `{{project:design.conventions}}` (how to style with them).
{{project-if:design.components}}   Read `{{project:design.components}}` (the shared components' source: read the ones the boards draw).
{{project-if:design.styles}}   Read `{{project:design.styles}}` (compiled styles).
  Components are drawn from them, so state which parts are approximate.
- On approval the design session publishes in the artifact a full-page PNG of every artboard at its `$preview` width beside its `.dc.html` (rendered with the canvas runtime in the design session, where it runs); a changed artboard gets its PNG republished on re-approval.
- Review the design with the person and apply their changes until they decide.

Only an explicit approval ("approved", "me gusta, adelante") approves the design; silence or enthusiasm is not approval. Artboards are static images, so everything in them that moves or reacts is written in the group's `Motion:` line. Record in `exploration.md` › Design, in the standard `## Visual Reference` shape, its source (artifact | figma | images | url), link, one `Pantallas: <pantalla · estado> → <lámina/frame/imagen> @ <ancho>` line per screen and state, who approved it, when, the approximate parts and the decided deviations (`Desviaciones decididas: <lámina · qué difiere · decisión · quién>`, or none). The Visual Reference names the `.dc.html`; its PNG is `project/X.png` beside it. Without approval, or after a rejection, the issue gets no `## Visual Reference` and a rejected design is never linked.

### Step 3: Write `exploration.md`

Location: `.agent-runs/explorations/<slug>.md` (`<slug>` = a kebab-case name for the work; create the directory if missing). A living document: write it after Step 1, update it as doubts get resolved, flip `status: ready` when the checklist is complete.

```markdown
---
change: <slug>
status: exploring | ready
date: YYYY-MM-DD
size: S | M | L
environments: [<environment id>, <environment id>]  # only the affected ones, ids of the Environment Config table
---

# Exploration: <title>

## Problem & Goal
**Why**: <problem / motivation>
**What for**: <goal / expected outcome>

## Affected Environments
| Environment | Why affected | Evidence (file path) |
|---|---|---|

## Affected Surfaces
- <file | endpoint | screen> — <planned impact> (a UI surface carries its group's Motion line, see Plan)

## Design
<!-- Optional: only when a design was approved in Step 2b -->
- Fuente: artifact | figma | images | url
- Enlace: <design link, or the attached images>
- Pantallas: <pantalla · estado> → <lámina/frame/imagen> @ <ancho>   (one line per screen and state)
- Aprobado por: <person>, <date>
- Partes aproximadas: <parts, or none>
- Desviaciones decididas: <lámina · qué difiere · decisión · quién>, or none

## Shared components
<!-- Present only when the exploration has a design (Gate Before Issue › Design groups) -->
| Componente | Pantallas y láminas | igual / cambia (qué) / en parte (qué) / nuevo (qué) | Fuente (captura / spec / código) |
|---|---|---|---|

## Design checks
<!-- Present only when the exploration has a design (Gate Before Issue › Design groups) -->
| Pantalla | Lámina | Check (a–h) | Hallazgo | Decisión | Fuente (captura / spec / código) |
|---|---|---|---|---|---|

## Decisions
| # | Decision | Rationale | Alternatives rejected |
|---|---|---|---|

## Resolved Questions
| Question | Answer | Source (user / file evidence) |
|---|---|---|

## Edge Cases
| Case | Resolution |
|---|---|

## Out of Scope
- <explicitly excluded item and why>

## Plan
<!-- The plan the issue will carry, written before the gate. One entry per proposed group (Gate Before Issue › Proposed groups): -->
### <n>. <outcome>
- Delivers: <scenario or goal, end to end>
- Independent because: <it consumes nothing another group creates and shares no file with another group; a screen group of a design may say "consumes only the base group's shared components"> (with `groups: ordered`: `Depends on: <n | none>` instead)
- Acceptance criteria: <for product work, the Gherkin scenarios the `create-issue` skill › Rules for writing asks for, and for each side effect the group adds (a write, a charge, an event, an external call) what the user sees when it fails, when it is triggered again before the first one ends and, when it can wait (a queue, a pending change), what ends the wait; "n/a — non-product" otherwise>
- Motion: <for a UI group, screen by screen, every interaction the user performs and how the UI responds («cambio de pestaña: el contenido se desliza», «abrir el panel: entra desde abajo», «enviar: el botón pasa a cargando y el mensaje aparece con un fundido»), and each artboard element that depends on data or user activity marked «en vivo: <qué lo mueve>» or «estático» («barras de grabación: en vivo, siguen el volumen del micrófono»); "none — <why>" only for a screen with no interaction>; omit for non-UI groups
- Design: <boards of its Visual Reference (≤ ~15); with a base group (an epic with several screen groups and a cambia / en parte / nuevo component) add "consumes the base group's shared components"; always, for a shared component still unlike a board: "changes it in this issue, in its own batch before the screens" | the shared components it changes or creates, with their boards, the boards of its own `Pantallas:` lines, the boards it names as reference and where each of these boards can be opened (the design's link or source) (base group)>; omit without a design
- Tasks: <numbered tasks with the exact paths they touch; test tasks marked `(test)`>

## Open Risks
<!-- Only items the user explicitly accepted as risks; otherwise "None" -->

## Research Checklist
<!-- Copy the completed checklist here -->
```

Decisions follow the project instructions › Simplicity and name the standard tool when one covers the need.

### Research Checklist (gate condition)

Every item is checked, with evidence in `exploration.md`, before the Gate Before Issue can pass. All 11 items apply at every size (the design items are n/a without a design).

{{project-if:graph}} - [ ] Affected environments identified with evidence (Step 0 — code graph queried for the idea's central entities, or the fallback explicitly stated)
{{project-unless:graph}} - [ ] Affected environments identified with evidence (Step 0 — the idea's central entities searched with Grep)
- [ ] Size classified (S / M / L) and recorded in the `exploration.md` frontmatter
- [ ] Affected surfaces located: files, endpoints, screens
- [ ] Open changes checked for overlap/conflicts
- [ ] Edge cases enumerated, each with a resolution or an explicit user decision
- [ ] Every doubt resolved with evidence or by the user, or explicitly accepted as risk
- [ ] `exploration.md` › Plan written: the proposed groups, and per group its acceptance criteria and tasks; every claim about a command's behaviour proven by running it, and every other mention of a changed, deleted or renamed rule or name in a task or recorded as staying (Step 2)
- [ ] With a design: `## Shared components` table built from the screens' imports and compared against the screen boards (Gate Before Issue › Design groups); n/a without a design
- [ ] With a design: `## Design checks` table built (Gate Before Issue › Design groups) with at least one row per `Pantallas:` line and per board a `Design:` line names as reference, and every row decided; n/a without a design
- [ ] The issue text (scope, acceptance criteria, Agent notes) leaves no decision to implementation
- [ ] `exploration.md` written, complete, `status: ready`

---

## Gate Before Issue (NEVER Auto-Create)

Explore mode NEVER creates the {{project:tracker.name}} issue on its own initiative. Always pass through this gate:

**0. The Research Checklist must be complete** — otherwise finish the Research Phase first; never show a readiness summary with an incomplete checklist.

**1. If there are open issues, doubts, or things to validate** — show a short Task Summary first, so the user answers with the whole task in view, then the items one by one, each with why it matters, a concrete example when possible, and two or more solutions:

```
### Task Summary

**Problem**: <what happens today, in the user's terms>
**What the work will do**: <1–2 lines>
**Environments**: <affected environments>
**Already decided**: <decisions already closed, so they are not asked again>

### Open Items

1. **<short title>**
   Why it matters: <brief explanation>
   Example: <concrete example, if possible>
   Possible solutions:
   a) <option A>
   b) <option B>
```

Then stop and wait. Do not move toward the issue until every item is resolved or explicitly accepted by the user as a risk.

The issue text (scope, acceptance criteria, Agent notes) leaves no decision to implementation («es una Duda», «consultar», «si X, decidir»): each such point is an Open Item of this step 1, resolved during exploration. A risk the user accepted explicitly (`## Open Risks`) is still valid.

**Proposed groups.** Before any offer or summary, cut the work into independent groups, from `exploration.md` › Affected Surfaces and › Decisions, and write them into `exploration.md` › Plan with their acceptance criteria and tasks. A group is an independent outcome: it delivers at least one scenario end to end, consumes nothing another group creates (a contract, migration, endpoint or symbol, directly or transitively), and shares no file with another group. At most 4 groups: an inseparable group too large for one issue reduces its scope and leaves the rest to later work, never splitting into dependent groups. Know what each group delivers and why it is independent. The one exception is a note with `groups: ordered` in its frontmatter, which only `explore-implement` writes: there a group may consume what the groups it depends on, directly or through them, create, and share files with them; each group carries `Depends on: <n | none>` in place of `Independent because:`, with at most one blocker and no cycle.

**Design groups.** When the plan has a `## Visual Reference`, two more rules apply:
- Count the boards of each screen group (the `Pantallas:` lines of its Visual Reference). A screen group above ~15 boards is split by zone (listado, detalle, modales…) into subtasks of the epic, each with at most ~15 boards in its Visual Reference. ~15 is guidance, not a hard check: a fix round must stay small enough to converge.
- Build the shared components list as a procedure, never by eye:
{{project-if:graph}}   1. Inventory by imports: for each screen of the `Pantallas:` lines, the components it renders from the shared UI package and from its app's shared features folder, following its local (feature) imports transitively down to those shared components, not only its own import block: read each import block (`node .agent-factory/bin/ctx.mjs --file <file> --lines <range>`) or the code graph (`graphify explain <screen>`). A new screen with no file yet: the imports of the most similar existing screen; with no equivalent, the design-system components the board draws.
{{project-unless:graph}}   1. Inventory by imports: for each screen of the `Pantallas:` lines, the components it renders from the shared UI package and from its app's shared features folder, following its local (feature) imports transitively down to those shared components, not only its own import block: read each import block (`node .agent-factory/bin/ctx.mjs --file <file> --lines <range>`). A new screen with no file yet: the imports of the most similar existing screen; with no equivalent, the design-system components the board draws.
  2. Compare each component with the SCREEN boards that use it, never the system boards.
  3. Comparison source, in order: an existing capture (UI evidence in a local `{{project:tests.ui_evidence_dir}}`), else the existing evidence spec (`*.evidence.test.ts`) of the screen that renders the component, else the code against the board, marked «sin captura». Mobile boards without a PNG: compare with the board's HTML (`.dc.html`) or the code, and record the source. `/explore` writes no new specs.
{{project-if:ci.ui_evidence.branch}}     An existing capture may also be on the `{{project:ci.ui_evidence.branch}}` branch.
  4. Record the result as the `## Shared components` table of `exploration.md` (one row per component: component · screens and screen boards · igual / cambia (qué) / en parte (qué) / nuevo (qué) · source captura / spec / código). A single-screen plan builds the table the same way.
- The components marked cambia, en parte or nuevo are the shared components whose look changes in the boards or that the boards draw and do not exist yet. «nuevo» is a component the screen boards draw that should be shared (two or more screens use it, or it belongs to the design system) and that does not exist yet in the shared UI package; it follows the same rules as cambia. A new component only one screen uses and that is not part of the design system is not shared: it is created in that screen's feature and stays out of the table. If there are any and the plan has several screen groups (an epic), the first group is a base group that changes or creates those components, with the board of each; every screen group is blocked by it and states in its Agent notes that it consumes the base group's shared components; a shared component still unlike a board changes in that screen issue, in its own batch before the screens. The base group is the one exception to group independence (screen groups consume it) and counts within the maximum of 4 groups. The base group becomes a standalone issue outside the epic, and the screen groups are the epic's subtasks, each blocked by the base issue; a blocker outside the epic is no sibling blocker, so each screen subtask keeps its own `/task` run and PR. A plan with a single screen group has no base issue: the shared component change or creation goes in the same issue, in its own batch before the screens, and the plan maps each board to a task.
- The base issue's `Pantallas:` lines are only the screens its change reaches whose board shows nothing beyond that change. Every other board that draws its components (a screen a screen group redesigns, a component no screen uses yet) is named as reference in the `Design:` line of its Agent notes, never under `Pantallas:`. That line says where each board it names can be opened (the design's link or source). With no `Pantallas:` line left, the base issue has no `## Visual Reference`, only that `Design:` line. A reached screen with no board follows design check (f).
- Run the design checks, per screen and state of the `Pantallas:` lines, never by eye; check (a) also runs over every board a `Design:` line names as reference:
  - (a) Text vs board: every sentence of the plan or acceptance criteria that describes something visible matches its board, and every text they quote (a button, a title, a message) matches the board's text.
  - (b) Lost functions: every action or control the current screen offers (code or capture) that the board does not show: where it goes, or whether it is removed.
  - (c) States: every state the screen has in code today (loading, empty, no results, error, permission denied, offline) has a board or a decision («igual que hoy»).
  - (d) Accessibility: a function reachable only by drag or only on hover, an icon-only control without a name, doubtful contrast.
  - (e) Constraints vs plan: every "do not change" of the plan (a file, a shared component, a screen or board) against each task, `Motion:` line and board that needs it changed.
  - (f) Surfaces without a board: every Affected Surface of a UI environment whose look changes and has no `Pantallas:` line gets a board or the decision «sigue el patrón de <pantalla existente>».
  - (g) Capturable boards: every `Pantallas:` line is a state of a real screen that a UI-evidence capture can reproduce; a comparison or illustration board stays in the design as reference, outside the `Pantallas:` lines; and a test task of the group names one capture per `Pantallas:` line.
  - (h) Board vs rules: each state and control a board draws can happen under the rules of today's code (a lock, a validation, a permission, the order of the steps), read in the code that decides it; one that cannot is an Open Item.
  - Sources in the order of the shared components procedure: capture, then spec, then code; `/explore` writes no specs. A new screen with no code compares with the most similar screen, or records one row for that screen in the `## Design checks` table with the reason in Hallazgo and `n/a` as its Decisión (a valid decision).
  - Record one row per finding in the `## Design checks` table, at least one row per `Pantallas:` line and, for check (a), at least one per board a `Design:` line names as reference: a line or reference board with no finding records `sin hallazgos` in Hallazgo, `n/a` in Decisión and its source. Every finding is an Open Item of Gate Before Issue › 1 (no new flow). An unattended run asks nothing: the findings stay open and the gate blocks the issue until a person decides.
  - Default: the board wins unless the person decides otherwise; a decision to differ from a board goes to the Design's `Desviaciones decididas:` line.

A small design (few boards, no shared-component change) changes nothing: one group as today.

**Size L or more than 4 groups: offer a vertical split.** Every path through the gate meets this offer. Before the readiness summary, list the proposed vertical slices — what each delivers and why it can be deployed alone — and ask whether to split. On yes, write one exploration per slice (`.agent-runs/explorations/<slug>-<n>.md`, or a slug of its own) and run the gate per slice. On no with at most 4 groups, continue. On no with more than 4, reduce the scope to at most 4 groups, recording the rest under `exploration.md` › Out of Scope as later work. The split needs the user's explicit answer.

**2. If the exploration is ready** — after the split offer when it applies, run the plan review of skill `plan-audit` over `exploration.md` (context `propose`; with a design, download its published PNGs into a local directory first and pass it as the review's `Boards`), then show:

```
## Issue Readiness

**Why**: <problem / motivation>
**What for**: <goal / expected outcome>
**What will be done**: <scope summary>
**How it will be done (design summary)**:
- Architecture: <layers and pieces the work adds or changes>
- Per environment: <one line per affected environment>
- Data: <new or changed tables/fields and the migration, or "no migration">
- Key decisions: <decision # — choice, why, alternative rejected>
**Environments**: <e.g. Shared, Backend, Web>
**Convention changes**: <the paths a plan task edits among the conventions docs, the linter configs of `ci.lint_config` and `.agents/skills/`, or "none">
**Proposed groups** (one {{project:tracker.name}} issue each when there are several, as an epic with independent subtasks, or ordered ones with `groups: ordered`, at most 4):
1. <outcome> — delivers: <scenario or goal, end to end> — independent because: <it consumes nothing another group creates and shares no file with another group; a screen group of a design may say "consumes only the base group's shared components"> (with `groups: ordered`: `depends on: <n | none>` instead)
2. ...
**Acceptance criteria**: <product work only: the Gherkin of `exploration.md` › Plan, which the issue carries (`create-issue` skill › Rules for writing)>
**Exploration**: `<path to exploration.md>` (status: ready)
**Research Checklist**: 11/11 complete (size: <S|M|L>)
**Plan review**: <APPROVED | CHANGES_REQUESTED — <n> unresolved findings, listed below>
**Design**: <link and "approved by <who> on <date>" | "none: not offered" | "none: declined" | "none: not approved">

**Issues found during exploration**:
| # | Issue | Status |
|---|-------|--------|
| 1 | <issue> | ✅ Resolved — <how> |
| 2 | <issue> | ⚠️ Pending (risk) — <implication> |

Create the {{project:tracker.name}} issue? (needs your explicit confirmation)
```

The design summary and the groups claim nothing `exploration.md` › Decisions and › Affected Surfaces do not support; an undecided point is an Open Item, not a guess. A user correction updates › Decisions and › Plan (and, when it moves surfaces or environments, › Affected Surfaces, › Affected Environments and the frontmatter `environments:`) before the summary is shown again. After such a correction the plan review runs again over the corrected note before the summary is shown again and before the issue is created.

Only an explicit confirmation ("yes", "adelante", "crea la issue") creates the issue. Silence, ambiguity or enthusiasm is NOT confirmation. On confirmation: create the issue with skill `create-issue` — the product shape plus its `Agent notes` block for product work, the technical shape for non-product work — with the plan taken from `exploration.md` › Plan and › Decisions, and an approved design as its `## Visual Reference` (a design's base issue as Design groups says); several groups are an epic with independent subtasks (with `groups: ordered`, each blocked by the one its `Depends on:` line names); a design's base group is created first as a standalone issue outside the epic, and its screen groups are the subtasks, blocked by it. `/task <ID>` implements it.

---

## Ending Discovery

There is no required ending: discovery may flow into an issue (only through the gate), just give clarity, or continue later. When things crystallize you may offer an optional `## What We Figured Out` summary: the problem, the approach, open questions, next steps.
