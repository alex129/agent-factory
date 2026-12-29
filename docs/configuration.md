# Configuration: `harness/project.yaml`

The binding holds every fact of the project that the generic flow reads. The build parses it with [`scripts/project-binding.ts`](../scripts/project-binding.ts) in four steps, each of the first two stopping at its first problem:

1. **Literal check.** `environments[].id`, `.label`, `.tasks_rank`, every `environments[].paths` entry and `telemetry.receiver_id` / `telemetry.events_log` must be literal values, because dependency-free readers (the hooks, the telemetry receiver) read them.
2. **Reference resolution.** Any string may name another value with `{{project:<dotted.key>}}`, resolved recursively. An unknown key or a cycle fails, naming it.
3. **Validation** against the schema below. A missing required key, an unknown key in a strict object or a value of the wrong type fails the build. The validator reports every such problem in one message, one per line in schema order, each as `harness/project.yaml: <key path> <problem>`, for example `harness/project.yaml: environments[web].tests[unit].run_file is missing`. A value of the wrong type is reported once, without walking its children.
4. **`'''` check.** Once the schema problems are fixed, a string containing `'''` (it would break the Codex TOML output) fails the build; only the first hit is reported.

`tests`, each `environments[]` item and each of its `tests` entries are **strict**: an unknown key in them fails the build; a renamed or removed key names its replacement (`environments[].scoped_checks` is renamed to `checks`; `environments[].ui.evidence`, `tests.red` and `tests.close` are removed in favour of `environments[].tests`). Everywhere else, extra keys are allowed, and the core reads many of them through tokens (see [Keys the core reads beyond the schema](#keys-the-core-reads-beyond-the-schema)).

> The validator checks the shape; the build also needs every key that a `{{project:…}}` token in the core names. Start from the neutral template binding `init` writes (a copy of [`templates/project/harness/project.yaml`](../templates/project/harness/project.yaml)) and let `/setup` replace its values, rather than writing one from scratch.

## Types

| Type | Meaning |
|---|---|
| string, number, boolean | A YAML scalar of that type |
| list | A YAML sequence; `list of string` holds only strings |
| mapping | A YAML mapping with any keys |
| rank | `false`, or a non-negative integer |

## Top-level keys

| Key | Type | Required | Holds |
|---|---|---|---|
| `product` | mapping | yes | `name`, `description`, `agents_title` (strings), `per_developer_connectors` (list of string) |
| `toolchain` | mapping | yes | `package_manager`, `unit_test_runner` (strings): the toolchain words `check` keeps out of the core roles |
| `environments` | list | yes | One entry per environment, see [`environments[]`](#environments) |
| `tests` | mapping (strict) | yes | See [`tests`](#tests) |
| `migrations` | mapping | yes | See [`migrations`](#migrations) |
| `ci` | mapping | yes | `forge`, `forge_connector` (strings) are validated; see [the other `ci` keys](#keys-the-core-reads-beyond-the-schema) |
| `graph` | mapping | no | Code-graph commands; absent means the project has no code graph and the generated texts never name one |
| `lsp` | mapping (strict) | no | `languages` (non-empty list of string): the Serena language ids of the code, such as `typescript` (it covers JavaScript), `python`, `go`, `java`, `kotlin`, `csharp`, `php`, `ruby`, `rust`, `swift`, `dart`, `cpp`, `scala` or `elixir`; the rest are those of the `Language` enum of Serena 2.1.0 (`solidlsp/ls_config.py`). The build does not check an id: one Serena does not know fails the call with the cause. Absent means `refs.mjs` is never called by the run and the generated roles do not name it. It needs `uv` (`uvx`) on PATH |
| `conventions` | list of string | yes | Repository-wide convention docs |
| `code_roots` | list of string | yes | Path prefixes that hold source code; the write guards protect them |
| `tracker` | mapping | yes | `name`, `issue_prefix`, `connector`, `read`, `children`, `find`, `set_state`, `create` (strings) required; `project` (string, the tracker project new issues go to) optional; no default: `none` is the file tracker on `tasks/<ID>.md`. When an operation names a tool and the session has no tool with that exact name, the orchestrator uses the tool whose name ends with the same operation on the server serving the tracker (its prefix may differ by session); when none exists or the move fails, the run reports `Tracker: <issue> not moved to <state> — <reason>` |
| `reports` | mapping | yes | Language, section titles, fixed sentences and templates of the final result and the pull request (`templates.doubt` is required and must be a string; other keys are free); the defaults come from `defaults.yaml`, see Defaults and retired keys |
| `telemetry` | mapping | yes | `receiver_id`, `events_log` (literal strings) |
| `hooks` | mapping (strict) | no | See [`hooks`](#hooks) |
| `permissions` | mapping | no | See [`permissions`](#permissions) |
| `harness` | mapping | no | `docs: {path, read_in_full}`: the docs of the built-in `harness` environment |
| `role_skills` | mapping of list of string | no | Project skills per role, merged after the role's process skills (`developer` for the builder; `update` moves the old `implementer` and `test-writer` keys there). `reviewer-security` lists `security-review` when an environment has `security_review: true` |
| `role_batch_skills` | mapping of mapping of list of string | no | Project skills per role and batch type (`deliverer.deliver`, `revert-planner.assess`, `developer.artifact`; `update` moves the old `implementer` and `test-writer` keys to `developer`, merging per batch type) |

## `environments[]`

Every key is required unless marked optional; an unknown key fails the build.

| Key | Type | Holds |
|---|---|---|
| `id` | string (literal) | The environment id, unique in the list |
| `label` | string (literal) | Display name |
| `tasks_rank` | number (literal) | Order of the environment in task plans |
| `explore_signal` | string | What in a request points at this environment |
| `paths` | list of string (literal) | Path prefixes of the environment |
| `docs` | mapping | `path` (string), `read_in_full` (list of string), `conventions` (string): the docs folder, the docs agents read in full, the conventions doc |
| `skills` | list | `{topic: string, names: list of string}`: project skills by topic |
| `checks` | list of string, optional | Verification commands of the environment besides its tests. Its **gate** is `checks` and then the `run` of its `unit` tests |
| `batch` | mapping | `green_batches`, `strategy`, `parallel` (strings): how the orchestrator splits the green phase |
| `rules_app` | rank | `false` for no path rules, or the rank of `harness/rules/<id>.md` among the rendered rules |
| `security_review` | boolean | Whether a diff here launches `reviewer-security`. `true` needs the `security-review` skill, listed in `role_skills.reviewer-security` and in the environment's `skills`: `check` fails when neither lists it or `.agents/skills/security-review/SKILL.md` is missing, and prints a notice when only one does |
| `domain_design_paths` | list of string | Paths whose design the domain skills govern |
| `domain_design_skills` | list of string | Those skills |
| `ui` | mapping, optional | `source` (string): the UI source folder, for environments with screens. `captures` (boolean, optional): `false` records that the project wants no UI evidence for the environment, so `/setup` does not ask again |
| `tests` | list | The tests of the environment, see [`environments[].tests[]`](#environmentstests); `[]` declares none |

When `tests.verification.harness` exists, the build adds a built-in `harness` environment whose paths are the harness sources and whose docs are `harness.docs`, which is then required (usually `path: .agent-factory/core/`, `read_in_full: [README.md]`; `/setup` writes it together with `tests.verification.harness`).

## `environments[].tests[]`

Each environment declares its tests once; the gate, the generated tables and the hooks derive from them. Ids are unique within an environment, and an unknown key fails the build.

`unit` is the reserved id of the tests written first:

| Key | Type | Required | Holds |
|---|---|---|---|
| `id` | string | yes | `unit` |
| `files` | list of string | yes | Globs of the unit test files |
| `run` | string | no | The whole suite; the gate runs it after `checks`. Without it the gate runs `checks` alone |
| `run_file` | string | yes | The command for given files, with `<file>` |
| `unit_projects` | list of string | no | The values the `<unit project>` placeholder of `run_file` accepts |
| `dir` | string | no | Directory the `<file>` paths of `run_file` are relative to, for the given files and for a check that matches `run_file` |

Any other id is one of the project's test kinds:

| Key | Type | Required | Holds |
|---|---|---|---|
| `id` | string | yes | Kind id |
| `files` | list of string | yes | Globs of the kind's test files |
| `skill` | string | yes | Skill that explains how to write them |
| `run_file` | string | yes | Command for given files, run from the repository root, with `<file>…` |
| `dir` | string | no | Directory the file paths are relative to |
| `before` | list of string | no | Commands run once before the first `run_file` that names them |
| `ready` | string | no | A command that proves what the kind needs to run, for instance its browser. The step engine runs it at the start of a run, before the first developer launch, only for the environments of the plan and once per distinct command; a failure stops the run there, and each `next` runs it again until it passes. A success is not run again in that run |
| `checks` | list of string | no | Static commands run when the block touched files of the kind (with `<files>`) |
| `captures` | boolean | yes | The kind produces UI captures |
| `in_session` | boolean | yes | The developer runs it when it writes it; otherwise only the final run does. With `ci.ui_evidence.branch` set, the final run at delivery also runs the block's files of the `captures` kinds, whatever `in_session` says |

## `tests`

| Key | Type | Required | Holds |
|---|---|---|---|
| `support` | list of string | yes | Test support paths (mothers, mocks, fixtures) the developer writes with the tests; only the files a red-lock file lists are locked: an entry's red tests and the plan's `protectedTests` |
| `ui_evidence_dir` | string | yes | Where UI evidence captures go |
| `services_check` | string | no | Command that checks the services the test kinds need |
| `verification` | mapping | yes | See below |

**`tests.verification`**:

| Key | Type | Required | Holds |
|---|---|---|---|
| `package_typecheck` | string | yes | Type-check command for one package |
| `dist_packages` | list of string | yes | Packages whose change requires a build before the evidence runs |
| `dist_build` | string | no | The command that builds them, run once before the first evidence run, before the runners of every verification run and by the `/setup` probe of the test commands |
| `harness_build`, `harness_check`, `harness_test` | string | no | Commands of the harness verification |
| `harness` | string | no | The full harness verification; its presence adds the `harness` environment |

A key left out means «not configured»: the step that would use it does not run.

When `harness` ends with ` && <harness_test>`, the command without that ending is also a declared verification command, and a verification that launches the `harness` environment together with an environment whose gate includes `harness_test` tells the harness runner to run it instead of `harness`, so that command runs once.

## `migrations`

All strings, all required (use `none` when the project has no migrations): `tool`, `folder`, `migration_file`, `lock_file`, `applied_table`, `schema`, `seed`, `codec`, `codec_skill`, `migrate_command`, `skill`, `rollback_runbook`, `rollback_runbook_url`.

## `hooks`

Optional and strict. Each value lists hook names; each name is the script `harness/hooks/<name>.sh`.

| Key | Runs |
|---|---|
| `session_start` | On SessionStart |
| `stop` | On Stop, after any core Stop entry |
| `global` | Before every tool call of every agent (PreToolUse), and in the Codex dispatcher |
| `roles` | Mapping of role → hook names, for that role only (`update` moves the old `implementer` and `test-writer` keys to `developer`) |

A name that exists both in the core and in `harness/hooks/` fails the build.

## UI evidence

At delivery the deliverer runs `publish-evidence.mjs`, with no CI job. It takes the `**/<tests.ui_evidence_dir><issue>/**/*.png` of the working tree, keeps them on the branch `ci.ui_evidence.branch` (one commit with no history, holding the folders of the open pull requests only) and creates or updates one pull request comment that starts with `ci.ui_evidence.comment_marker`. The branch also holds a `README.md` gallery in each capture folder; the comment holds no image, only the file names and a link to each gallery, grouped by environment. The script reads the comment back and reports `not captured` when it was stored altered or cannot be read. It needs `ci.forge`, `ci.forge_url` and a usable `gh`; `branch: none` turns publication off. In a public repository the images are public, so captured data is invented, never real.

## `permissions`

Optional. `deny` is a list of non-empty strings, each a Claude Code permission rule (for example `Read(secrets/**)`). The build appends them to the `permissions.deny` of `.claude/settings.json`, after the core list (edits of the generated copies, reads of `.env`, `.env.local` and `.env.*.local`) and before the forge rule: when `ci.forge` is GitHub (compared case-insensitively), `mcp__<ci.forge_connector>__merge_pull_request` is denied too. The key is omitted when the list is empty. Codex gets no deny rules.

## Keys the core reads beyond the schema

These are not type-checked (except `reports.templates.doubt`, which is required and must be a string), but `init`, `build` and `check` stop before the build with «cannot resolve {{project:<key>}}: add `<key>` to harness/project.yaml, or guard the line with {{project-if:<key>}}» when a core text or a project source names one that is missing and is not under a `{{project-if:<key>}}` guard. The template binding carries all of them except `reports`, which comes from `defaults.yaml` (see below).

| Key | Holds |
|---|---|
| `ci` | `forge_cli`, `forge_url`, `service`, `contributing_doc`, `install`, `workflows`, `workflow_files`, `jobs`, `names`, `labels`, `base_branch`, `main_branch`, `pre_commit`, `format_files`, `lint_files`, `lint_config` (the root-relative paths of the linter config files, or `none`; protected like a conventions doc), `review_excluded_paths`, and the templates and texts the delivery posts |
| `tracker` | `team`, `branch_prefix`, `labels` (`harness`, `feature`, `improvement`, `bug`, `refactor`, `chore`), `states` (`in_progress`, `in_review`, `done`, `canceled`, `backlog`, `todo`, `triage`); `done` is also the state the session moves the issue to when its delivered pull request is merged and the merged event reaches that session (one subscribed to its activity, e.g. a Claude Code remote session), otherwise nothing moves |
| `reports` | `language`, `language_name`, `sections`, `texts`, `templates` (`summary`, `follow_up`, `doubt`, `rollback`); the core adds the ✅/❌ icon before `texts.review_approved` and `texts.review_unapproved`, which must not start with one |
| `graph` | `setup`, `install`, `install_fallback` (optional), `covers` (`setup` and `covers` are guarded in the core text and optional; a `graph` lacking them builds and the text skips the step) |
| `design` | `system`, `tokens`, `conventions`, `components`, `styles` |

## Tokens in the sources

| Token | Effect |
|---|---|
| `{{project:<dotted.key>}}` | The value: a scalar, or a list of scalars joined with `, `; a segment after a list of entries with an `id` selects the entry (`environments.web.paths`). A value of `none` fails the build naming the file and the key: guard the line with `{{project-if:<dotted.key>}}` |
| `{{project-block:<name>}}` on its own line | A generated block (`environment-config`, `batch-strategies`, `test-commands`, `test-kinds`, …) |
| `{{project-if:<dotted.key>}} <text>` | Keeps `<text>` only when the key exists and is not empty; the string `none` counts as empty. `test_kinds` is filled when an environment declares a test kind. Guards may be stacked at the start of a line; the line is kept only when every one holds |
| `{{project-unless:<dotted.key>}} <text>` | Keeps `<text>` only when the key is missing or empty; the string `none` counts as empty |
| `{{project-slot:<name>}}` | The content of `harness/slots/<name>.md`, or nothing |

## Defaults and retired keys

`defaults.yaml` at the package root holds the keys that have a default; today the whole `reports` section. The template binding `init` writes does not carry them: `init` and `update` add every key of `defaults.yaml` the project lacks, deep through mappings, and never overwrite a value the project has (lists and scalars are never merged), so a binding always has `reports.templates.doubt` after them. Project facts never go in `defaults.yaml`.

`RETIRED_KEYS` in `scripts/project-binding/retired-keys.ts` is the one list of keys a release stopped using: a removed key (`{ key, hint }`, with `decide: true` when the project must decide what replaces it) or a renamed one (`{ key, renamedTo }`; `[]` in a key matches every item of a list). `update` removes the removed keys (a `decide` key prints `removed <key> — to decide: <hint>`) and moves the value of a renamed key to its new name; when the new key is already set it wins, the old key is removed (`removed <old> (<new> already set; its value was <json>)`) and the references to the old key are repointed to the new one. `RETIRED_DEFAULTS` next to it lists the exact earlier default values (`{ key, previous }`) of a `defaults.yaml` text or template: a binding value equal to one of them becomes the current default (`updated <key> (previous default)`); any other value is the project's and is kept. When `reports.language` is not `en`, each `reports` key `update` adds from `defaults.yaml` and each previous default it updates prints `— to decide: translate it to <language_name>`. When `tests.verification.harness` is set and the `harness` section is missing, `update` also adds the generic `harness.docs` (`added harness.docs`). The validator derives its «is not a known key» hints from the same list. A key that is neither in `defaults.yaml` nor retired is never touched. Each change prints as `harness/project.yaml: <change>`.

`update` also converts a binding with the earlier test keys (`environments[].test_command`, `test_commands`, `tests.unit`, `tests.kinds`, `environments[].tests.unit_projects`) to `environments[].tests`, once, keeping every gate's commands:

- each environment gets the unit globs that can match under one of its `paths`; with none it gets no `unit` entry and keeps its `checks` whole;
- its test command leaves `checks` and becomes `run` (compared by resolved value). It then runs last, which is printed when a check followed it; a command the gate did not run is printed and `unit` gets no `run`;
- each kind moves under its environment, with `run` renamed to `run_file`;
- references to the old keys are repointed, or replaced by their value when there is no single new place, in the binding, `harness/instructions.md`, `harness/rules/` and `harness/slots/`. A key inside `{{project-if:…}}` or `{{project-unless:…}}` is not rewritten: the build fails naming the file, the key and its replacement;
- a `test_commands` command that no gate runs, and any other key of the old `environments[].tests` mapping, is removed and printed;
- a unit glob that matches no environment and, when no environment gets a `unit` entry, the old `run_file` are removed and printed;
- with a kind whose environment is not declared, a kind called `unit` or a reference that does not resolve, the old keys stay and the validation names each problem.

## Minimal shape

The smallest binding the validator accepts. It is useful to read the required keys at a glance; to build, add the keys of the previous section (or start from the template).

```yaml
product:
  name: Acme
  description: an example project
  agents_title: Acme
  per_developer_connectors: []
toolchain:
  package_manager: pnpm
  unit_test_runner: vitest
environments: []
tests:
  support: []
  ui_evidence_dir: ui-evidence/
  verification:
    package_typecheck: pnpm tsc --noEmit
    dist_packages: []
migrations:
  tool: none
  folder: none
  migration_file: none
  lock_file: none
  applied_table: none
  schema: none
  seed: none
  codec: none
  codec_skill: none
  migrate_command: none
  skill: none
  rollback_runbook: none
  rollback_runbook_url: none
ci:
  forge: GitHub
  forge_connector: github
conventions: []
code_roots:
  - src/
tracker:
  name: GitHub Issues
  issue_prefix: '#'
  connector: github
  read: get_issue
  children: list_issues
  find: list_issues
  set_state: save_issue
  create: save_issue
reports:
  templates:
    doubt: '### Doubt: <title>'
telemetry:
  receiver_id: acme
  events_log: ~/.cache/acme/otel-events.jsonl
```

## Complete example

The reference binding [`evals/fixture/harness/project.yaml`](../evals/fixture/harness/project.yaml) is a complete binding of a small pnpm monorepo with six environments; the neutral template `init` copies into a new project is [`templates/project/harness/project.yaml`](../templates/project/harness/project.yaml). One environment from the reference:

```yaml
environments:
  - id: web
    label: Web
    tasks_rank: 2
    explore_signal: Web views and the texts they render
    paths:
      - apps/web/
    docs:
      path: apps/web/docs/
      read_in_full:
        - conventions.md
      conventions: conventions.md
    skills:
      - topic: views
        names:
          - web-views
      - topic: HTTP contracts
        names:
          - shared-schemas
    checks:
      - pnpm biome check apps/web
    batch:
      green_batches: 1 fixed
      strategy: Contract → red → Implementation → close
      parallel: No (sequential dependencies)
    rules_app: 0
    security_review: false
    domain_design_paths: []
    domain_design_skills: []
    ui:
      source: apps/web/src
    tests:
      - id: unit
        files:
          - apps/web/src/**/*.test.ts
        run: pnpm test
        run_file: pnpm --filter <pkg> exec vitest run <file>
```
