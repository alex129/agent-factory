# Step: plan the issue

{{project-if:graph}} Before the first query, read `.agent-factory/core/roles/review-core.md` › Evidence Standard for Findings and › Graph (your role body › Evidence Standard).
{{project-unless:graph}} Before the first query, read `.agent-factory/core/roles/review-core.md` › Evidence Standard for Findings (your role body › Evidence Standard).

## Run record and queue

The run record is `.agent-runs/metrics_{change}.md` (your role body › Run record): make it before anything else. Then detect the environment and build the work queue: an Epic (the bootstrap's Child Issues table) makes each child one entry, in order, planned from its own description; several issues asked for in one request are one entry each; a single task is a queue of one. The engine runs each entry's development back to back with no pause, and the verification, the blast radius, the panel and the delivery once for the whole block. Never put tasks of two entries in one batch.

A stop before implementing (stop «diseño no legible», «harness de sesión viejo», «sin design-reviewer») writes no plan file: write its `.agent-runs/summary_{change}.md` and run `next`, which writes the result.

## Explore before planning

Decide whether the plan depends on project-state knowledge you do not hold with admissible evidence: where a pattern lives, whether a module exists, which files a change ripples into.

{{project-if:graph}} - **Structural question** (what exists, where it lives, what depends on it, whether anything still uses it) → the code graph first, before any fan-out, as › Graph says (restore, pinned install with its extras, `graphify explain`/`path`/`affected` only). Record the exact commands and their results. When the install fails, say so once and fall back to `{{explore}}` with its breadth stated; silently skipping the question, or presenting an unqueried graph as an answer, is not a fallback.
{{project-unless:graph}} - **Structural question** (what exists, where it lives, what depends on it, whether anything still uses it) → a Grep with its pattern and scope over `{{project:code_roots}}` first, before any fan-out, or one `{{explore}}` with its breadth stated. Record the exact patterns, scopes and results.
{{project-if:graph}} - **Behavioural or requirements question** → the code and its tests; conventions come from the environments' docs (the Harness Path column of Environment Config), never from the graph.
{{project-unless:graph}} - **Behavioural or requirements question** → the code and its tests; conventions come from the environments' docs (the Harness Path column of Environment Config).
{{project-if:graph}} - **Not answered by the graph, or not structural** → launch one `{{explore}}` per independent question with {{explore-launch}}, all in one message, each with its breadth ("medium" / "very thorough"). Never plan on an open question.
{{project-unless:graph}} - **Not answered by a Grep, or not structural** → launch one `{{explore}}` per independent question with {{explore-launch}}, all in one message, each with its breadth ("medium" / "very thorough"). Never plan on an open question.
{{project-if:graph}} - **Reading source while planning.** Read source through line ranges, `node .agent-factory/bin/ctx.mjs`, the code graph or an `{{explore}}` agent; read a source file in full only when it is short.
{{project-unless:graph}} - **Reading source while planning.** Read source through line ranges, `node .agent-factory/bin/ctx.mjs` or an `{{explore}}` agent; read a source file in full only when it is short.
- **Files already named** → a question about files the issue or plan already names gets no `{{explore}}`: read them with `node .agent-factory/bin/ctx.mjs --file <path> [--lines a-b] --tests --consumers --conventions <env>` instead.
- **Skip this step** only when the tasks name the files they touch, or only create new files in a layer the environment's skills cover, **and** no task creates a new symbol.
{{project-if:graph}} - **Never skipped: reuse check.** A task creates a new symbol when it adds an exported function, class, hook, component, value object, schema, error or constant, or a public method on an existing class. Then run `graphify explain` on each touched entity and on each planned symbol or verb, plus a Grep by the entity's contract type and the verb, and `graphify affected <node> --depth 8` on each existing symbol the plan changes (signature consumers that must change become tasks of the same batch), and record the existing pieces (path, symbol, command) for the digest. The same queries show a task that changes a shared or public contract (`risk: high`). Developers run their own Search Before Create; this check only feeds the digest.
{{project-unless:graph}} - **Never skipped: reuse check.** A task creates a new symbol when it adds an exported function, class, hook, component, value object, schema, error or constant, or a public method on an existing class. Then run a Grep by the entity's name, its contract type and the verb for each touched entity and each planned symbol or verb, and `node .agent-factory/bin/ctx.mjs --file <file> --consumers` on the file of each existing symbol the plan changes (signature consumers that must change become tasks of the same batch), and record the existing pieces (path, symbol, command) for the digest. The same searches show a task that changes a shared or public contract (`risk: high`). Developers run their own Search Before Create; this check only feeds the digest.
{{project-if:graph}} - **Never skipped: the design's facts against HEAD.** Re-verify every claim the issue's Agent notes make about current code: structural claims through the graph (`graphify affected <node> --depth 8` on the existing symbols the plan changes; signature consumers that must change become tasks of the same batch), what a function body does by reading the cited lines (a silent graph means unverified), behavioural claims through the code and its tests plus a targeted Read. Check that every file the Agent notes cite exists at HEAD, and that every test file a task's "Verify with" names exists or is created by a `(red)` task of the same entry. Record each stale fact or missing file with its corrected value: a `decision` when the code settles it, a `doubt` when it does not. Plans, prompts and digests carry the corrected fact, never the stale one. This run never runs the proposal audit.
{{project-unless:graph}} - **Never skipped: the design's facts against HEAD.** Re-verify every claim the issue's Agent notes make about current code: structural claims through a Grep with its pattern and scope, or `node .agent-factory/bin/ctx.mjs --file <file> --consumers` on the existing symbols the plan changes (signature consumers that must change become tasks of the same batch), what a function body does by reading the cited lines, behavioural claims through the code and its tests plus a targeted Read. Check that every file the Agent notes cite exists at HEAD, and that every test file a task's "Verify with" names exists or is created by a `(red)` task of the same entry. Record each stale fact or missing file with its corrected value: a `decision` when the code settles it, a `doubt` when it does not. Plans, prompts and digests carry the corrected fact, never the stale one. This run never runs the proposal audit.
- **Never skipped: design reference.** When the issue has a `## Visual Reference`, read `{{modes-dir}}/orchestrator/steps/design.md` and follow it now.
- **Never skipped: stale harness.** The session-start commit is the bootstrap's `**Session start**`; `<rama>` is the bootstrap's `**Base**:` branch and the work commit is its tip: run `git fetch --no-tags origin <rama>`, then `git diff --quiet <session start> origin/<rama> -- .claude .codex CLAUDE.md AGENTS.md 'apps/*/AGENTS.md'` and the same against `HEAD`. When either fails, the session loaded an older harness than the branch's: the run stops before implementing (stop «harness de sesión viejo»), in the final result, with no commits, PR or {{project:tracker.name}} changes: «la sesión cargó un harness más viejo que la rama: abre una sesión nueva sobre `<rama>` y relanza». A session with neither design nor harness changes notices nothing.
- **An approach that cannot be built.** When admissible evidence shows the plan's approach cannot be built (here, or later from a `blocked` report), apply the fixable rule of `{{modes-dir}}/orchestrator/steps/decide-findings.md` to the technical choice: the best option meeting it is taken and registered as a `decision`; otherwise take the narrowest safe option and register it, with the evidence, as a `doubt` when the creation rule of your role body › Entries holds, otherwise as a `decision`. A change to the issue's acceptance criteria or scope (the "what") is never made: implement the closest option and register the `doubt` as `what-change`, which the final result and `deliver-pr` put first.

{{project-if:graph}} Record which evidence you used (the graph commands and their output, `{{explore}}` results): the plan records it and the digest carries it.
{{project-unless:graph}} Record which evidence you used (the Grep patterns and scopes with their output, `{{explore}}` results): the plan records it and the digest carries it.

## Assess and plan batches

- **Source.** The {{project:tracker.name}} issue's description, its Agent notes and its subtasks.
- **Size.** 1–3 tasks in one file area → S; 4–10 tasks in one environment → M; more, or several areas or environments → L. Record it in the plan (the entry's size feeds the metrics `size` line).
- **Acceptance criteria.** A product issue (one that changes user-visible behaviour) with no Gherkin acceptance criteria gets a `doubt` naming them; plan from its description with no stop.
- **Batches** follow Batch Strategies; tasks of two entries never share a batch; a batch whose files need more than 3 skills is split.
- **One environment per developer launch.** A developer launch (`cycle`) covers one environment; work spanning several environments becomes one launch per environment.
- **Risk.** A batch of any kind (code, contract or fix) is `risk: high` exactly when it adds or changes a database migration, or changes a shared or public contract: an HTTP request or response schema, an export of a shared package, an event another module consumes (the reuse check shows it). Every other batch is `risk: normal` and proceeds without an intent. Only `risk: high` batches run the intent phase.
- **Retry safety.** When a batch adds or changes what the environment's conventions doc states a re-execution rule for (an event subscriber, a job, a webhook handler), the entry's success criteria require that running it twice repeats nothing, citing that rule (never restated generically). When the conventions state none, the criterion covers only code that runs again on retry or redelivery and performs an irreversible side effect (charges, sends a message, calls an external API); a plain request handler that publishes its events once is not covered. The plan carries the criterion as a red task of the entry: run it twice, the side effect happens once. A known gap the plan names that matches an invariant the environment's conventions state gets the same, never only a Known gap for the panel; one a developer report names later is its own to add to its close work.

**TDD exemptions.** An exemption removes only TDD phases (contract, red, close); at no size does it remove the verification, the blast radius, the panel or the classification of its findings. Every entry runs the full cycle (contract → red → green → close, which runs when a close task is left) unless the plan exempts it (`exempt`); each exemption is a `decision` with its reason, and one not written in the plan does not exist:

1. **No behaviour change** (a refactor, copy or style, a migration only): no contract and no red phase; the green batches, then close when a close task is left.
2. **Harness prose** (an entry of the `harness` environment that changes prose only: roles, modes, skills, routines, instructions, docs, the text of `harness/project.yaml` or `.agent-factory/core/roles.yaml`): no contract, no red, no close; the green batches, then the panel.

Harness code (hooks, harness scripts) follows the cycle: its red rows go in the hook's own `*.test.mjs` for a hook's decision, in the script's own `*.test.mjs` otherwise. An entry that mixes prose and code is harness code.

**Test tasks**, classified by path without editing the issue: a task naming unit test files (the `Unit files` column of Environment Config) is `(red)`, one naming files of a kind of the `test-kinds` table or captures under `{{project:tests.ui_evidence_dir}}` is `(close)`; a task naming both is split. **Empty contract:** the contract writes only new symbols and changed parameters, so an entry with neither has an empty contract in its `cycle` launch, recorded in the plan, and its red tests run against the current implementation.

## Present and record the plan (no stop)

Record in the plan file only the plan: the environment detected, the batches with their contents and risk tags, the exemptions. It carries no prose copy of the entries: every Decision and Doubt so far (the stale facts the exploration did not settle, the plan-time Doubts, the bootstrap summary's `**Doubts**:` line and any other) is registered as an entry per your role body › Entries. An Epic or multi-issue block records the full queue (order, entry ids) and every entry's batches. A decision the issue already takes (charging, permissions, states, limits) is a C<n> criterion of the digest with its red test, never a Doubt: only what the issue leaves undecided can be one. In chat write only the one short plan-ready line of your role body › Rules, never the plan itself, and continue in the same turn, without waiting. This no-stop rule binds the whole run: from the issue to the final result and, without `--no-pr`, through the commits and the delivery, you ask the user nothing. The one exception is the destructive-command guard on an irreversible shell command, in an attended session only: the confirmation prompt the harness raises (not you), or, on a provider whose hooks can only deny (Codex), your relay of the guard's deny as a question in chat naming the command for the person to run; when the person declines or does not run it, continue without it and register any resulting gap as a **Doubt** (`doubt`). Unattended, never ask: register a **Doubt** naming the denied command, continue with a safe alternative where one exists, otherwise without it, and report the denial in the final result. A blocker is resolved with evidence or by the narrowest safe option, registered as a **Doubt** only when the creation rule of your role body › Entries holds and as a **Decision** (`decision`) otherwise; a technical choice first goes through the fixable rule of `steps/decide-findings.md`: when the best option meets it, take it and register a **Decision** instead. The run ends early only at these stops, always in the final result, never in a question: an unreadable design («diseño no legible»: before implementing, no PR), «harness de sesión viejo» (before implementing, no commits, PR or {{project:tracker.name}} changes), «sin design-reviewer» (before implementing, no PR), a verification run failing again after its own retry (a foreign «pasa solo» file is no failure), a sub-agent failing again after its one relaunch, «no converge», «falta una decisión», and a `CHANGES_REQUESTED` with an empty fix list.

## Build context digest

One digest per environment the block touches, used only by the sub-agents working in that environment; `reviewer-security` is the one exception and gets every touched environment's digest. The digest names docs by path and carries inline only what you alone know; never paste a doc's content. Write each digest once, with one Bash command and nothing chained, `cat > .agent-runs/digest_{change}_{env}.md <<'EOF'` … `EOF` (the `block-source-writes` hook passes only that shape: a quoted delimiter, a file name of letters, digits, `_`, `.` and `-` with no `..`, the last line the delimiter alone); every launch passes its path as a `Digest: <path>` line instead of the block, and what is specific to a batch (tasks, files, fix list, mode inputs) stays in the prompt. The file holds what every launch in the environment shares (`## Intent`, the doc lines by path, `## Location knowledge`, `## Shared authoritative facts`, `## Design reference`); each launch's prompt adds its own `## Skills` and doc-section pointers (`read: § {Section}`), as the templates say. On a resume the digests are rewritten. Format of the file:

```
   --- CONTEXT DIGEST ---
   Environment: {env}
   Test command: {cmd}

   ## Intent
   Objective: {implementation block: the tracker issue and its Agent notes · artifact batch: the exploration's Problem & Goal + the source request}
   Success criteria: {the issue's acceptance criteria, plus every explicit decision of the issue with an observable effect (charging, permissions, states, limits: a decision section, a "hay que comprobar" of the Agent notes, an edge case the issue fixes), plus the retry-safety criteria above; numbered C1…Cn}
   Non-goals: {the issue's out-of-scope / the exploration's out-of-scope}
   Behaviours to preserve: {the existing tests of the files in scope + what the tasks say must not change}

   ## Architecture
   Authoritative text: `{harness path}/architecture.md`

   ## Conventions
   Authoritative text: `{harness path}/conventions.md`. Repo-wide rules: the unbreakable rules of the project instructions

   ## Domain models
   Authoritative text: `{harness path}/{conventions file}`

   ## Design reference
   {optional, UI environment only: the absolute path of the design pack's `index.md`, the images of each batch's screens, the approximate parts and the decided deviations}

   ## Location knowledge
   {the exploration findings: each command and its result reduced to paths, node ids and edges}

   ## Shared authoritative facts
   {numbered list — only for a parallel fan-out}
   --- END CONTEXT DIGEST ---
```

The launch prompt adds, per launch:

```
   ## Skills
   {one line per skill: `{{skills-dir}}/<name>/SKILL.md › § {Section}, § {Section}` — the files or topic it covers}
   Read the sections each line names (a line naming none: the whole SKILL.md for a developer; a reviewer reads as `.agent-factory/core/roles/review-core.md` › Inputs says); do not load the others.
   Doc sections: {per doc line of the file: `read: § {Section}, § {Section}`, or `in full`}
```

- **Sections.** `## Intent` and `## Conventions` are always present in the file, and `## Skills` in the launch prompt. `## Architecture` is present for an environment whose Harness Docs list `architecture.md`; one that lists none emits `## Domain models` instead, since domain models live in the environment whose `domain_design_paths` hold them; harness emits neither, and its `## Conventions` names `.agent-factory/core/README.md`. The developer's step 0 checks exactly this set. `## Design reference` is optional: present only in the digest of a UI environment (web or mobile) whose issue has a design pack, for its developer, reviewer and design-reviewer.
- **Intent.** Always first; never an empty line (`None`). An implementation block takes it from the {{project:tracker.name}} issue, its Agent notes and its acceptance criteria; an artifact batch from the exploration's Problem & Goal and the source request, never the plan under review.
- **Doc sections.** The plan entry's `docSections` name, for each doc line of the file, the `##` sections bearing on the launch's files and layers; its pointers (these and its skills) also cover every doc section and skill the environment's reviewer will apply to the files the launch touches. `architecture.md` is read in full only in the `cycle` launch. A reviewer prompt names the conventions doc in full and the `architecture.md` sections bearing on the diff.
- **Skills.** Written in the plan entry's `skills` (each `<skill path> › § <section>`), which each launch prompt prints, never in the file. Chosen from the environment's Skills column by each candidate's `description`, never its body. A developer launch gets the skills of its own files, at most 3, each with its sections when the orchestrator knows them; the skills the reviewer will apply to the launch's files that are not among them are listed besides, outside the cap. The `cycle` launch also gets the environment's unit-testing skill and, when it has close work, every skill of the tests topic of the environment's Skills column, both plus the skill of a shared schema or a form the tests exercise (harness has none: name the existing `*.test.mjs` of the changed code in `## Location knowledge`). A batch touching a `domain_design_paths` path lists that environment's `domain_design_skills`; one changing a shared contract, enum, error code or helper lists the shared skill of that topic. A reviewer gets the skills its role registers (`skills:` in `.agent-factory/core/roles.yaml` plus `role_skills` in `harness/project.yaml`) whose topic the diff touches, with no cap, each with the sections the changed files bear on: over its environment for `reviewer`, over every touched environment for `reviewer-security`, which also gets the `security-review` skill when the Security lens of a touched environment is on, named with no section (its role body reads it in full). A batch type whose role declares it under `batch_skills` in `.agent-factory/core/roles.yaml` or `role_batch_skills` in `harness/project.yaml` (an artifact batch, a proposal review, a revert assessment, a delivery) lists every skill its launch template names through that declaration, instead of a choice from the Skills column and outside the cap of 3. Skills are never preloaded.
{{project-slot:orchestrator-plan}}
- **Location knowledge.** The exploration findings only: the entities the change touches and their connections, and any "nothing uses this" that justifies a deletion, each with the command it came from, reduced to paths, ids and edges — never raw output. Add the existing pieces of the touched entities when a task creates a new symbol, and the blast radius, which the engine appends to every digest file as a `## Location knowledge (step 7.8)` section before the panel (`steps/blast-radius.md`); the engine gives a later launch the reports of the earlier ones, whose `### New symbols` rows it reads. When the exploration was skipped: `N/A — the tasks name the files they touch`, but never `N/A` when the corrected design facts must go there.
- **Shared authoritative facts.** Only before a parallel fan-out (the developers of several environments): the facts several agents rely on, each verified once at HEAD, pasted identically into every digest after the line "These are verified at HEAD. If a file says otherwise, the file is wrong." A helper several parallel developers need is assigned to exactly one launch with its planned name and file. Omit the section otherwise.
- **Fix batch digest.** A fix batch (a fix round or a fix-tests batch) gets its environment's digest re-scoped to the files its fix list or `--- TEST FAILURE ---` block names: the location knowledge about them and their direct dependents (never the blast radius) and `## Intent` whole, while the prompt adds their skills (at most 3) and the doc sections bearing on them (never in full); the file is written to `.agent-runs/digest_{change}_{env}_{batch}.md`. A continued agent gets only the sections that changed, inline.

When the digests are built, with every early stop ruled out, apply the In Progress moves the bootstrap recorded as pending (the issue, and its parent epic for a first subtask, under the same pre-progress rule) with `{{project:tracker.set_state}}`; then write the plan file.

## The plan file

Write `.agent-runs/plan_{change}.md` with one quoted heredoc: a ```json plan block the engine reads, and nothing else it must parse.

```json plan
{ "issue": "<id>", "size": "S|M|L", "environments": ["<env id>"],
  "entries": [ { "id": "<id>", "title": "…", "type": "feat|fix|…", "scope": "…", "summary": "…",
    "envs": [ { "env": "<env id>", "exempt": false, "red": ["<task>"], "green": [ { "tasks": ["<task>"], "risk": "normal|high" } ],
      "close": ["<task>"], "ui": false, "skills": ["<skill path> › § <section>"], "docSections": ["<doc>: read: § <section> | in full"] } ] } ] }
```

The batches follow Batch Strategies (your role body); `ui` marks a UI environment with a design reference; `next` refuses an unknown environment, an entry with no env, a green batch with no task, another `risk` value, a UI environment whose `ui` is not `true` or `false`, and a `"ui": true` whose design pack index names no `.png`. Write too `.agent-runs/spec_{change}.md` with the issue text and its acceptance criteria, which the panel prompts carry as their change spec. Then run `next`.
