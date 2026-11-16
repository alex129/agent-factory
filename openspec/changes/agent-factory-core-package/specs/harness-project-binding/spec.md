## MODIFIED Requirements

### Requirement: Project binding is the single source of project specifics
The harness SHALL hold every project specific that roles, process skills, harness instructions, harness rules and harness scripts need in one binding file, `harness/project.yaml`. The binding SHALL cover the product, the environments (identifier, label, paths, docs, skills, verification and scoped checks, batch strategy, UI and test facts), the ordered test-command rows, the test globs and static lints, migrations, CI and forge, the code graph, the repo-wide conventions, the code roots, the tracker (name, issue prefix, team, tracker tools) and the language and section names of pull request reports. A project fact the binding holds SHALL be written once, in the binding, for the sources this change makes binding-driven: the role sources under `harness/roles/`, the process skills (`task`, `deliver-pr`, `curate-learnings`, `code-review-pr`, `proposer-routine-procedure` and the `openspec-*` skills), `harness/instructions.md`, `harness/rules/*` and the harness scripts SHALL take it from the binding through a token, a generated block or a binding read and SHALL NOT restate it, and the generated instruction and configuration outputs the build renders (`CLAUDE.md`, `AGENTS.md`, the per-app rule outputs, the Codex instruction appendices and `openspec/config.yaml`) SHALL carry it as rendered from the binding. The hooks under `harness/hooks/**`, the routines under `.claude/routines/` and the domain skills under `.agents/skills/` are project configuration and project knowledge, outside this rule: they MAY name the stack and other project facts. The build SHALL validate the binding before generating anything and SHALL fail, naming the key, when a required key is missing, a value has the wrong type, or a value contains `'''`.

A binding read by the `agent-factory` package (capability `harness-distribution`) SHALL follow the package's generic schema, with its `schema_version`. In that schema each environment entry SHALL carry its own verification commands (unit, integration, end-to-end and burn-in, each optional where the environment has none), and no key SHALL be named after an environment (such as `backend_unit`, `web_e2e` or `burn_in_<env>`). The generic schema SHALL also hold the report language and the report texts, the main-thread appendix the build adds to the instructions, the code roots, the code graph's pinned install command, the stack data the core hooks need (the integration test command and the stack-specific destructive-command rules), the external and hand-copied skills the build copies unchanged, and the path of each environment's agent instruction file. For such a project, the core role and mode sources, the core instructions, the process skills and the core hooks the package ships SHALL take these facts from the binding, and only the hooks the project adds through its overrides MAY name the stack.

#### Scenario: A project value is changed once
- **WHEN** a maintainer changes the test command of one environment in `harness/project.yaml` and runs `pnpm harness:build`
- **THEN** every generated output that shows that command shows the new value, and no role or skill source was edited

#### Scenario: Missing required key
- **WHEN** `harness/project.yaml` has an environment without its paths
- **THEN** `pnpm harness:build` fails, naming the environment and the missing key, and writes no output

#### Scenario: Value that would break a generated TOML file
- **WHEN** a binding value contains `'''`
- **THEN** `pnpm harness:build` fails, naming the key, because the value would break a Codex TOML output

#### Scenario: Environment-named key refused by the package
- **WHEN** a binding read by the `agent-factory` package holds a top-level verification key `backend_unit`
- **THEN** `agent-factory build` fails, naming the key and the environment entry where the command belongs

#### Scenario: Core hook takes stack data from the binding
- **WHEN** a project's binding sets its integration test command and `agent-factory build` regenerates the runtime
- **THEN** the vendored scoped-test hook allows that command for the roles that may run it, and no core hook source names the command

### Requirement: Harness scripts read the binding
The harness scripts SHALL take every project specific they need from the binding and SHALL NOT keep their own copy: the routing evals read their columns from the binding's environments, the proposal check reads the environment section order from it, the review consolidation reads its environment list from it, and the seal checker reads the project's excluded paths from it. The routing evals SHALL NOT parse a role's table. The seal checker SHALL read the binding as it stands at the merge-base it fingerprints against, never at the head it checks; the harness's own excluded paths stay defined in the seal checker.

The harness scripts the `agent-factory` package ships (capability `harness-distribution`) SHALL follow the same rule, and in addition the package's burn-in script SHALL read its environments and their burn-in commands from the binding. The core hooks the package ships SHALL read the binding through the dependency-free binding reader, so that they run before any install. A project whose harness scripts are still its own in-repo copy is not bound by this paragraph.

#### Scenario: New environment reaches the scripts
- **WHEN** the binding gains an environment `integrations`
- **THEN** the routing evals build an `integrations` column, the proposal check accepts an `## N. Integrations` section in the binding's order and the review consolidation accepts reports for `integrations`, with no edit to the scripts

#### Scenario: New environment reaches the package's burn-in script
- **WHEN** a binding read by the `agent-factory` package gains an environment `integrations` with a burn-in command
- **THEN** the package's burn-in script accepts `integrations` as an environment, with no edit to the script

#### Scenario: Head cannot widen the seal exclusions
- **WHEN** a commit after the last `Review-Seal` trailer adds an excluded path to `harness/project.yaml` and changes a file under that path
- **THEN** the seal checker uses the excluded paths of the binding at the merge-base, the changed file counts, and the seal does not match

#### Scenario: Burn-in for an environment the binding does not hold
- **WHEN** the package's burn-in script is asked to run for an environment id the binding does not declare
- **THEN** it fails, naming the id and the environments the binding declares

### Requirement: Roles and process skills state process only
The role sources under `harness/roles/` and the process skills (`task`, `deliver-pr`, `curate-learnings`, `code-review-pr`, `proposer-routine-procedure` and the `openspec-*` skills) SHALL describe the process only. A project path, package, tool, command, tracker detail, report section name or product term SHALL reach them only through a binding token or block. Knowledge about how the project is built or tested SHALL live in the domain skills the context digest lists, which are its single source; a role SHALL refer to it as the rules of the skills the digest names, activated by the binding (domain design rules by the binding's domain design paths). The leader's Skills rule SHALL list the environment's domain design skills under the digest's `## Skills` whenever a batch touches a path in that environment's `domain_design_paths`, so the agents keep receiving the same domain design knowledge. `revert-planner` SHALL remain, judging the reversibility of persisted-state changes in general, with the migration tool specifics in the binding and the `backend-db-migrations` skill. The hooks under `harness/hooks/**`, the routines under `.claude/routines/` and the domain skills SHALL remain project configuration and project knowledge, and MAY name the stack.

In the `agent-factory` package the same rule SHALL cover the mode sources, the core hooks and their library, and the process skills `create-branch`, `create-pr`, `create-issue`, `enrich-issue` and `test-impact`, whose project parts (tracker field values, branch and title conventions, the mapping of the project's code to its test areas) reach them through binding tokens or named extension slots. Core role and mode sources SHALL address environments through the binding's environment list and SHALL NOT name an environment id.

#### Scenario: E2e isolation knowledge lives in the testing skills
- **WHEN** a test-writer writes an e2e test for the web environment
- **THEN** it takes the isolation, seeding and domain-folder rules from `web-e2e-tests`, which lists every e2e domain folder that exists, and its role text names none of them

#### Scenario: Domain design rules come from the skills
- **WHEN** an implementer batch touches a path the binding lists as a domain design path
- **THEN** the leader's digest lists that environment's domain design skills under `## Skills`, the implementer applies the domain design rules of those skills, and its role text names no aggregate, use case or persistence call

#### Scenario: Drifted fact corrected while moving
- **WHEN** a role states a fact that contradicts the domain skill it moves into, such as "no credit accounts are seeded" against `web-e2e-tests`
- **THEN** the skill keeps the fact that matches the code and the role no longer states it

#### Scenario: Tracker named through a token
- **WHEN** the package's `create-issue` skill is rendered for a project whose binding names GitHub Issues as its tracker
- **THEN** the generated skill names GitHub Issues and the project's issue prefix, and its core source names no tracker

### Requirement: Term check stops project specifics in process text
`pnpm harness:check` SHALL fail when a role source or a process skill source names a project specific outside a binding token, naming the file, the line and the term. The terms SHALL be derived from the binding (paths, packages, tools, commands, tracker details and product terms it declares) plus a curated list kept in the harness, and an explicit allowlist SHALL hold the harness's own vocabulary (such as `openspec/progress`, `pnpm harness:*` and the role names). A generic environment word SHALL count only inside a path or a command, never as a plain word. The check SHALL NOT read hooks, routines, domain skills or generated outputs.

In the `agent-factory` package the curated term list SHALL belong to the project, the allowlist to the core (which holds the process skill name `openspec-to-linear`, kept unchanged), and the check SHALL also read the core mode sources, the core instructions, the core hooks and their library and the harness scripts other than their tests; `agent-factory check` SHALL run it over the core with the project's terms, and the package's own tests SHALL run it with the stack terms of its two synthetic fixture projects. It SHALL still not read the project's own hooks, routines, domain skills or generated outputs.

#### Scenario: Product path in a role
- **WHEN** a role source gains the text `apps/web/e2e/domain/`
- **THEN** `pnpm harness:check` fails, naming the role file, the line and the term

#### Scenario: Generic word is not a term
- **WHEN** a role source says "web-first assertions" or "webhook"
- **THEN** the term check does not report it

#### Scenario: Harness vocabulary allowed
- **WHEN** a role source names `openspec/progress/impl_{change}_batch{N}.md` and `pnpm harness:test`
- **THEN** the term check does not report them

#### Scenario: Routine names the stack
- **WHEN** `.claude/routines/nightly-repair.md` names `pnpm --filter backend test`, a command the binding also holds
- **THEN** the term check does not report it and no requirement of this capability is broken, because routines may name the stack

#### Scenario: Stack command in a core hook
- **WHEN** a core hook of the package names `pnpm test:backend:integration:debug`, a command of a synthetic fixture's binding, outside a binding read
- **THEN** the package's term check with the synthetic fixtures' stack terms fails, naming the hook file, the line and the term

#### Scenario: Core skill name allowed
- **WHEN** a core role or process skill of the package names the skill `openspec-to-linear` and the term check runs with a term list that holds the tracker name `linear`
- **THEN** the term check does not report it, because the core allowlist holds the skill name
