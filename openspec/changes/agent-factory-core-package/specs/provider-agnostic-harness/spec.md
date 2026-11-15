## MODIFIED Requirements

### Requirement: Single neutral source of truth for the harness
The harness SHALL be defined once, provider-neutrally, as the source for roles, project instructions, hook scripts, rules and skills. No provider-specific configuration file SHALL be hand-edited: every provider artifact SHALL be produced from the neutral source. The neutral source SHALL include the project binding `harness/project.yaml` (capability `harness-project-binding`): the project specifics the roles, process skills, instructions and rules carry SHALL come from the binding at build time, so the neutral source is neutral of the provider and its process text is neutral of the project.

For a project that builds its harness with the `agent-factory` package (capability `harness-distribution`), the neutral source SHALL span two roots: the package, which holds the core (roles, modes, provider mappings, core hooks, harness scripts, process skills and their eval cases), and the project, which holds the binding, the overrides, the rules, the domain skills and the project eval cases. The project SHALL change the core only through its overrides and SHALL NOT edit or copy core sources.

#### Scenario: A role is changed once
- **WHEN** a maintainer changes a role's protocol
- **THEN** the change is made only in the neutral role source, and every provider's role configuration reflects it after regeneration

#### Scenario: No hand-edited provider file
- **WHEN** a maintainer needs to alter provider behaviour
- **THEN** they edit the neutral source, never a generated provider file, because generated files are overwritten from source

#### Scenario: A project fact is changed once
- **WHEN** a maintainer changes a project fact, such as an environment's docs path
- **THEN** the change is made only in `harness/project.yaml`, and every provider's generated roles, skills and instructions reflect it after regeneration

#### Scenario: Core change reaches a consuming project through a release
- **WHEN** a role's protocol changes in the `agent-factory` package and a project upgrades to the release that carries it
- **THEN** the project's regenerated outputs reflect the change with no edit to the project's own sources

### Requirement: Provider outputs are generated and committed
Every supported provider's harness configuration SHALL be generated from the neutral source and committed to the repository, so that a fresh checkout and any unattended session have the configuration present without running a build step.

For a project that builds its harness with the `agent-factory` package, `agent-factory build` SHALL generate these outputs from the two source roots, and SHALL also generate the `.agent-factory/` runtime folder, which the project commits like every other generated output; no output SHALL be generated on install.

#### Scenario: Fresh checkout has provider configuration
- **WHEN** a developer clones the repository
- **THEN** each supported provider's generated configuration is already present in the working tree, with no build step required to use it

#### Scenario: Generated trees are marked generated
- **WHEN** a generated provider tree is committed
- **THEN** it is marked as generated so it is excluded from language statistics and diff noise

#### Scenario: Fresh checkout of a consuming project runs its hooks
- **WHEN** a developer clones a project that builds its harness with the `agent-factory` package and starts a session before installing any dependency
- **THEN** the provider configuration and the `.agent-factory/` runtime are present, and the hooks run from it

### Requirement: Hook parity across providers
Every provider SHALL run the same hook scripts, referenced from a single shared location rather than copied per provider. A source-write attempt SHALL be blocked identically on every provider, and progress-cleanup deletions SHALL be allowed identically on every provider. The following hooks SHALL apply identically on every provider:
- the implementer's scoped-verification hook;
- the test-writer's scoped test-run hook;
- the curator's docs-only write hook;
- the revert-planner's progress-report-only write hook, over shell and patch writes, and its verification block;
- for each lens role and the finding-verifier, the reviewer's source-write block and verification block, through an explicit dispatch entry.

A role SHALL NEVER fall back to the leader's policy because its type is unknown.

The destructive-command guard SHALL be a global hook. It SHALL run for every agent on every provider (main session, every sub-agent and built-in sub-agents) from the same shared script, and it SHALL take its decision before any role hook that could auto-allow the same command. Where a provider's hooks can only allow or deny, the guard SHALL deny the commands it would otherwise hold for confirmation. The hook trust surface of a provider that trusts hooks by content SHALL remain byte-stable across role changes and when the global guard is added.

For a project that builds its harness with the `agent-factory` package, the single shared location SHALL be the project's vendored `.agent-factory/hooks/` folder, and the hooks the project adds through its overrides SHALL be vendored and referenced from the same folder.

#### Scenario: Source write blocked on every provider
- **WHEN** a role attempts to write application source on any supported provider
- **THEN** the shared block-source-writes hook denies the write with the same decision on every provider

#### Scenario: Progress cleanup allowed on every provider
- **WHEN** a role deletes a progress file on any supported provider
- **THEN** the shared allow-progress-cleanup hook permits the deletion with the same decision on every provider

#### Scenario: Scoped and curator hooks on every provider
- **WHEN** the implementer runs an unscoped test command, or the curator writes outside documentation paths, on any supported provider
- **THEN** the shared hook blocks it with the same decision on every provider

#### Scenario: Revert-planner hooks on every provider
- **WHEN** the revert-planner attempts a shell or patch write to anything other than its progress report, or runs a verification command, on any supported provider
- **THEN** the shared hooks block it with the same decision on every provider

#### Scenario: Lens and verifier hooks on every provider
- **WHEN** a lens or the finding-verifier attempts a source write or runs a verification command on any supported provider
- **THEN** the shared block-source-writes and block-verification hooks deny it with the same decision on every provider, and never the leader's policy

#### Scenario: Trust surface stays stable across role changes
- **WHEN** a role's configuration changes and the outputs are regenerated
- **THEN** the hook-trust manifest of a content-trusting provider is unchanged, so previously trusted hooks stay trusted

#### Scenario: Global guard runs for every agent on every provider
- **WHEN** any agent, on any supported provider, runs an irreversible shell command
- **THEN** the shared destructive-command guard evaluates it before any role hook can auto-allow it

#### Scenario: Allow-or-deny provider denies instead of asking
- **WHEN** an agent on a provider whose hooks cannot ask for confirmation runs a command the guard flags
- **THEN** the guard denies it, telling the agent to ask the person in chat, and the provider's hook-trust manifest is unchanged by the guard's addition

#### Scenario: Hooks run from the vendored runtime
- **WHEN** a project that builds its harness with the `agent-factory` package generates its outputs for any supported provider
- **THEN** every role's hook entries and the global guard reference scripts under the project's `.agent-factory/hooks/`, and the project's extra hooks sit in the same folder
