## ADDED Requirements

### Requirement: Package layout and CLI
The harness core SHALL be distributed as the private package `@fluxput/agent-factory`, versioned in the repository `fluxput/agent-factory`, whose history of the moved files starts from Fluxput's history of those paths. The package SHALL hold the harness core only: role and mode sources, provider mappings, the core hooks with their library, the harness scripts, the process skills and their eval cases, the core part of the role registry, the core instructions and the core term allowlist. It SHALL expose one command, `agent-factory`, with the subcommands `build`, `check` and `test`, each acting on the project whose root it resolves (or the root passed with `--project`): `build` validates the project's binding and writes every generated output and the runtime folder; `check` fails when a fresh regeneration differs from any committed generated file, the runtime folder included, or when the term check reports a term; `test` runs the skill routing evals over the merged core and project skill set with the core and project eval cases. `build` SHALL accept `--out <dir>` to write the outputs into another directory without touching the project. Every subcommand SHALL exit with a non-zero code on failure and name what failed.

#### Scenario: Build writes the outputs of a project
- **WHEN** `agent-factory build` runs in a project with a valid binding
- **THEN** every provider's generated configuration, the instruction files, the generated OpenSpec configuration and the `.agent-factory/` runtime folder are written into the project

#### Scenario: Check catches a hand-edited output
- **WHEN** a generated file or a file under `.agent-factory/` is edited by hand and `agent-factory check` runs
- **THEN** the command exits non-zero and names each file that differs from a fresh regeneration

#### Scenario: Build into another directory
- **WHEN** `agent-factory build --out /tmp/outputs` runs in a project
- **THEN** the outputs are written under `/tmp/outputs` and no file of the project changes

### Requirement: Two source roots and the name-collision failure
The build SHALL read two source roots: the package root, holding the core, and the project root, holding the binding, the overrides, the project's rules, its domain skills under its skill root, its eval cases and its term list. A generated output SHALL combine the two roots without copying project text into the package or package text into the project's sources. The build SHALL fail, naming the colliding name and both paths, and write no output, when a project skill has the name of a core skill or a project hook has the name of a core hook.

#### Scenario: Project skill named like a core skill
- **WHEN** a project's skill root holds a skill named `deliver-pr`, the name of a core process skill
- **THEN** `agent-factory build` fails, naming `deliver-pr` and both skill paths, and writes no output

#### Scenario: Domain skills reach every provider
- **WHEN** a project holds a domain skill under its skill root and runs `agent-factory build`
- **THEN** the skill is available under the same name to every supported provider, next to the core process skills

### Requirement: Override model
A project SHALL customise the core only through `harness/overrides/`, never by editing the package. The override model SHALL offer: a `roles.yaml` overlay that sets a role's `skills:` list, model tier, effort tier and extra hooks (`hooks:`, each naming a hook file the project holds under `harness/overrides/hooks/`); provider role descriptions that replace a role's core description for that provider; named extension slots, each declared once in a core role, mode, process skill or the core instructions and filled with the project's text, or left empty when the project gives none; and the project skill root. The build SHALL fail, naming the file and the key, when the overlay names a role the core does not define, sets a field outside those four, or lists a hook with no file under `harness/overrides/hooks/`, and when a slot file names a slot no core source declares.

#### Scenario: Project lists a role's skills
- **WHEN** the overlay sets the `implementer` role's `skills:` list
- **THEN** the generated implementer lists those skills as its project skills on every provider, and the core role source is unchanged

#### Scenario: Project adds a hook to a role
- **WHEN** the overlay lists the hook `check-locale` under the `implementer` role's `hooks:` and the project holds `harness/overrides/hooks/check-locale.sh`
- **THEN** the hook is vendored under `.agent-factory/hooks/` and every provider's generated implementer configuration runs it, next to the core hooks of that role

#### Scenario: Slot filled with project rules
- **WHEN** the project fills the slot that the core instructions declare for project rules
- **THEN** the generated instruction files carry the project's text at that place, and a project that leaves the slot empty gets no text there

#### Scenario: Overlay sets a forbidden field
- **WHEN** the overlay sets the `tools` of a role
- **THEN** `agent-factory build` fails, naming the overlay file and the key

#### Scenario: Slot unknown to the core
- **WHEN** the project adds a slot file whose name no core source declares
- **THEN** `agent-factory build` fails, naming the slot file

### Requirement: Vendored runtime
`agent-factory build` SHALL write everything that runs during an agent session, a hook or a CI job into the project's committed `.agent-factory/` folder: the hooks and their library under `.agent-factory/hooks/`, and the scripts that roles, skills, hooks and CI call under `.agent-factory/scripts/`, together with `model-prices.json`. Each script SHALL be a single bundle that runs on the pinned Node with no installed dependency, the YAML parser included. Role, mode and skill sources SHALL call these scripts through the `{{runtime-dir}}` token, which the build resolves to `.agent-factory`, and the generated hook configuration of every provider SHALL reference the hooks under the project's `.agent-factory/hooks/`. Nothing SHALL be generated on install.

#### Scenario: Script runs without node_modules
- **WHEN** a session in a fresh clone with no installed dependencies runs `node .agent-factory/scripts/review-seal.mjs`
- **THEN** the script runs and reads the binding without a missing-module error

#### Scenario: Runtime token resolved
- **WHEN** a role source calls `node {{runtime-dir}}/scripts/run-metrics.mjs`
- **THEN** every provider's generated role carries `node .agent-factory/scripts/run-metrics.mjs` at that place

#### Scenario: Hooks referenced from the runtime
- **WHEN** the outputs are generated for any supported provider
- **THEN** every hook command in the provider's configuration points at a file under the project's `.agent-factory/hooks/`

### Requirement: Explicit project-root resolution
Every runtime script and every hook SHALL resolve the project root explicitly: the top level of the git work tree of the current directory, and when there is none, `CLAUDE_PROJECT_DIR`. No script or hook SHALL derive the project root from its own location by relative depth. When neither source gives a root, the script or hook SHALL fail, naming both sources it tried.

#### Scenario: Script vendored at another depth
- **WHEN** `node .agent-factory/scripts/openspec-check.mjs <change>` runs from a subdirectory of the project
- **THEN** it reads the project's `openspec/` folder and binding at the work tree's top level

#### Scenario: Hook outside a git work tree
- **WHEN** a hook runs in a directory that is not a git work tree and `CLAUDE_PROJECT_DIR` is set
- **THEN** the hook resolves the project root to `CLAUDE_PROJECT_DIR`

#### Scenario: Hook with no root source
- **WHEN** a hook runs in a directory that is not a git work tree and `CLAUDE_PROJECT_DIR` is unset
- **THEN** the hook fails, naming the git work tree and `CLAUDE_PROJECT_DIR` as the sources it tried

### Requirement: Package hosts its own harness
The package repository SHALL be a project of its own harness: it SHALL hold its own binding, with one environment, the harness itself, whose verification command is `pnpm test` and whose red and close test globs classify the package's `scripts/*.test.mjs`, and it SHALL commit the provider outputs and the `.agent-factory/` runtime that its own CLI generates from that binding, so that the change flow runs inside a checkout of the package.

#### Scenario: Pipeline starts in a package checkout
- **WHEN** a session starts in a fresh checkout of `fluxput/agent-factory` and runs `/task` on one of the package's issues
- **THEN** the leader agent is generated, every hook command resolves to a file under the checkout's `.agent-factory/hooks/`, and the leader's gate runs `pnpm test`

### Requirement: Versioned binding schema
The binding SHALL declare `schema_version` as `<major>.<minor>`. The package SHALL support one major version of the schema and SHALL refuse a binding of another major version, or without `schema_version`, before generating anything, with a message that names the binding's version, the version the package supports and the migration to apply.

#### Scenario: Binding of an older major version
- **WHEN** a project whose binding declares `schema_version: "0.9"` runs `agent-factory build` with a package that supports major version 1
- **THEN** the build fails before writing any output and the message names `0.9`, the supported major version and the migration

#### Scenario: Binding without a version
- **WHEN** a binding has no `schema_version`
- **THEN** `agent-factory build` fails, naming the missing key

### Requirement: Harness version in run metrics
The run metrics SHALL record `harnessVersion` as the version of the package that built the project's outputs plus the commit that last changed the project's harness layer (the binding, the overrides, the rules, the project skills and the project eval cases), so that a metric names both the core release and the project layer it ran with.

#### Scenario: Version recorded for a run
- **WHEN** a run starts in a project built with package version `1.4.0`
- **THEN** its metrics record a `harnessVersion` holding `1.4.0` and the commit of the project's harness layer

### Requirement: Releases as git tags
The package SHALL be released by semantic-release from its default branch as `vX.Y.Z` git tags, each with a GitHub release and its notes, and with the package version in its manifest equal to the tag. No release SHALL publish to a package registry. A project SHALL NOT declare the package as a dependency of its root manifest: `agent-factory build` SHALL write the release tag it was run from into the project's `.agent-factory/version`, and a project SHALL run the CLI of that tag on the fly (`pnpm dlx github:fluxput/agent-factory#vX.Y.Z build|check|test`) only where it regenerates or checks its harness.

#### Scenario: Feature commit released
- **WHEN** a `feat:` commit is merged into the package's default branch and the release workflow runs
- **THEN** a new minor `vX.Y.Z` tag and a GitHub release with its notes exist, the manifest version equals the tag, and no registry receives a publish

#### Scenario: Pinned release recorded without a dependency
- **WHEN** a project runs `pnpm dlx github:fluxput/agent-factory#v1.4.0 build`
- **THEN** its `.agent-factory/version` holds `v1.4.0` and its root manifest gains no dependency on `@fluxput/agent-factory`

### Requirement: MIT notice ships with the ported code
The MIT license notice of the code ported from `rsc-harness` SHALL ship in the package and SHALL be written by `agent-factory build` into `.agent-factory/`, next to the vendored hooks and scripts that carry ported code.

#### Scenario: Notice in a consumer
- **WHEN** a project runs `agent-factory build`
- **THEN** its `.agent-factory/` folder holds the `rsc-harness` MIT notice next to the vendored guard and consolidation code

### Requirement: Core is generic, proven on fixture projects and a golden diff
The package SHALL hold no project specific in its core text. Its tests SHALL prove it on two synthetic fixture projects that differ in environment ids, report language and tracker: each builds without error and reproduces its committed expected outputs byte for byte. The term check SHALL run over all core text (roles, modes, process skills, core hooks, the scripts other than their tests, and the core instructions) with a term list of Fluxput's stack terms and report no term. Building Fluxput's project layer, with its binding migrated to the package's schema, SHALL reproduce Fluxput's committed outputs except for a recorded golden diff, reviewed by a person, that holds only the paths moved to `.agent-factory/` and the generalized wording. The package's CI SHALL run an acceptance comparison that rebuilds those outputs and fails on any difference the golden diff does not hold.

#### Scenario: Second fixture with other environments
- **WHEN** the package's tests build the fixture project whose environments are `api` and `site`, whose report language is English and whose tracker is GitHub Issues
- **THEN** the build succeeds, its outputs equal the fixture's expected outputs, and no output names an environment, language or tracker of the other fixture

#### Scenario: Stack term in core text
- **WHEN** a core role gains the text `pnpm --filter backend test`
- **THEN** the package's term check with Fluxput's stack terms fails, naming the file, the line and the term

#### Scenario: Unreviewed output difference
- **WHEN** Fluxput's outputs built from the package differ from its committed outputs at a place the reviewed golden diff does not hold
- **THEN** the acceptance comparison fails, naming the output and the difference
