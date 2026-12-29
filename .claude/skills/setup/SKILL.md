---
name: setup
description: Set up the agent harness of this project after `agent-factory init`: read the project, ask for what it cannot read, write the binding, the instructions and the rules, then build, check and prove the test commands. Run it as `/setup`; run again on an installed harness, it adds what is missing and corrects the test commands that fail.
disable-model-invocation: true
---

# Set up the agent harness

`agent-factory init` copied the core into `.agent-factory/core/`, wrote a neutral template binding in `harness/` (setting any existing harness aside) and built it. `init` detected only the base branch, the forge and the package manager; in a terminal it also asked the product name and description, the report language and the tracker (with its key and issue prefix), writing them to `harness/project.yaml`. It detected no environments and no test runner: the template has one root environment (`app`, path `./`) with generic values. This procedure discovers the environments, replaces the placeholder values with the facts of this project and completes what `init` did not answer. The core reference is `.agent-factory/core/README.md` (read › What a project provides and › Project binding before step b1).

Never edit `.agent-factory/` or a generated file (`CLAUDE.md`, `AGENTS.md`, `.claude/`, `.codex/`, `apps/*/AGENTS.md`). The sources are `harness/` and `.agents/skills/`.

## Answers mode

With the argument `--answers <path>`, run the whole procedure from that file and ask nothing: nobody answers questions. Without the argument nothing in this procedure changes.

One answer per line:

- `<n>: <answer>` answers question n of step b1 for every environment.
- `<n>.<env id>: <answer>` answers it for that environment only and wins over the plain `<n>` line.
- A follow-up goes on the same line after the choice, separated by `;` (`3.web: a; vitest`).
- `summary: yes` confirms the summary of step b2.
- `8: a` or `8.<env id>: a` turns the security review on (question 8 of step b1).
- `9: a` turns LSP on, and `b` leaves it off (question 9 of step b1).
- `10: a` or `10.<env id>: a` turns UI evidence on, and `b` turns it off (question 10 of step b1).
- `7: all` or `7: none` answers the question of step g: add every proposed lint rule, or none. The list is not known in advance, so the line cannot name rules. It applies when the project has a linter or question 6 chose one.
- A line for a question that does not apply is ignored.

Nothing is guessed. The run stops, writes the reason to `.agent-runs/setup-result.md` and ends, when:

- a question of step b1, or the one of step g, applies and has no line: `missing answer: <n>`;
- step b2 has no line `summary: yes`: `missing answer: summary`;
- a write is refused (step c): `stopped: refused write` plus the command of that step.

## Run again on an installed harness

The harness is installed when `harness/instructions.md` differs from `.agent-factory/core/templates/project/harness/instructions.md`: `init` writes that file from the template and never edits it, and the first `/setup` rewrites it. Compare them once, before anything else. Only when installed, read `run-again.md`, next to this file, and follow it. When the two are equal, ignore that file and run the whole procedure from step a to the end, even after this run has rewritten `harness/instructions.md`.

## a. Read the project

Read what the project already says about itself, before asking anything:

- `.agent-factory/previous/` (the agent files the project had: `CLAUDE.md`, `AGENTS.md`, `.claude/`, `.codex/`), for its rules, commands and conventions.
- `.agent-factory/previous/harness/` (the harness the project had, which `init` set aside) and `.agent-factory/previous/.agents/skills/` (the copies of core skills `init` moved out of `.agents/skills/`), for the facts and the project skills they carry.
- The package manifests, the lockfile and the workspace layout (the candidate environments are the deployable apps and packages; see Discover the environments below), the test configuration (any existing test method, whatever the runner: manifests, runner configs, scripts and CI jobs; it is written to the binding as it is, with no question; one whose specs save captures of the UI is a test kind with `captures: true` of its environment, apart from the unit tests), the existing linter (its config, scripts and CI jobs), the CI workflows (the forge, the jobs, the base branch) and the contributing docs.
- Each environment's docs folder, if any (its architecture and conventions docs become `docs.read_in_full` and `docs.conventions`).
- Each environment's dependencies (its `package.json` and the root one) and the versioned code files under its paths, to choose its template in step d.
- Whether the repository uses graphify as its code graph: a `graphify-out/` folder, graphify in a dependency manifest, a script or a CI workflow. No branch is assumed.
- For question 9: the languages of each environment among those a language server supports (`typescript`, which covers JavaScript, `python`, `go`, `java`, `kotlin`, `csharp`, `php`, `ruby`, `rust`, `swift`, `dart`, `cpp`, `scala`, `elixir`, and the rest of Serena's list), whether `uvx` is on PATH, and which JavaScript or TypeScript environments have no `tsconfig.json` or `jsconfig.json`.

Check this session for a connector or MCP matching the tracker `init` answered, if it did, and keep the result («connected: OK» or «no connection found: connect it before running /task») for the summary of step b2.

Write down each fact with the file it came from. A fact you cannot find is a question for step b1, never a guess.

**Discover the environments.** `init` does not detect them; this step owns it. From the manifests, the workspaces, the test configuration and the CI workflows, propose the environments: each with its id, its paths, its test runner, its commands, its quick checks and whether it has a UI (`ui.source`). An environment has a UI when its code renders what a user sees (pages, views, components, also functions that return HTML), even with no browser framework or dev server; `ui.source` is the folder of that code. An environment already configured in `harness/project.yaml` that differs from the template is kept as it is. When the binding still has only the template's root environment (`app`, path `./`), step b1 proposes replacing it, or splitting it into the environments you found, and after the answer step c writes them, updating together every key that references environments: `environments` (their `tests` included), `code_roots`, `ci.templates.local_hook_coverage` and the docs line of `harness/instructions.md`.

## b1. Ask the real choices

Ask one guided question per message, and only the choices the repository does not answer. Write each question as numbered text with the options `a)`, `b)`, `c)`… and always a last option «other: describe it». Use plain text in Claude Code and in Codex alike, never a question tool of a provider. Wait for the answer before the next question. Every other fact goes to the summary of step b2 as an editable default.

A value of `harness/project.yaml` that differs from the template was already answered or detected by `init`: it never gets a guided question; it goes to the summary as an editable default.

In answers mode, take each answer from the file instead of asking (see Answers mode). Check line 7 here too, with the others, before anything is written: when it applies and is missing, stop with `missing answer: 7`.

The questions, in this order, each only when it applies:

1. The issue tracker, unless `init` answered it: first free text, «Which issue tracker do you use? (or none)», then its team and issue prefix. Check this session for a connector or MCP matching the tracker and report «connected: OK» or «no connection found: connect it before running /task». The connector name goes to `tracker.connector`, else `connector: none`. The operations that read, find, create, set state and list children keep those `init` wrote, adjusted to the exact tools when a connection was found. When `init` wrote the file tracker `tasks/<ID>.md`, «none» is the default.
2. The environments, only when the binding still has just the root `app`: a) keep one root, b) split into the environments found in step a, c) other: describe it.
3. Per environment whose tests could not be read in step a, the test types it lacks (unit, integration, e2e), as a multiple choice with «none for now» and «other». For each type chosen, a question offering two or three standard runners for that type, the language and the stack (the most common first, saying what each installs) plus «other: name it». An existing test method is never asked about.
10. Asked after question 3, per environment that has a UI (`ui.source`), no test kind with `captures: true` (in the binding or found in step a) and no `ui.captures: false`: a) UI evidence in its pull requests (captures of each UI change, published on the pull request; in a public repository they are public, so their data is invented), b) no, c) other: describe it. On a), ask the runner question of question 3 for it.
4. Per environment, the convention template of step d: a) the template of the stack you detected, b) only `base`, c) other.
5. The code graph, only when step a found no evidence: «Does this project have a code graph?»: a) no, b) yes, and the command that leaves it ready to query, c) other: describe it.
6. The linter, only when step a found none: explain in a sentence why a linter matters (the agents' code and the deterministic rules of `deterministify` are checked with it), then offer two or three linters standard for the stack, «other: name it» and «none for now». It is installed only with that consent.
8. Per environment whose code handles HTTP requests, jobs or webhooks, even when the server starts elsewhere, unless it already has `security_review: true`: a) security review of its changes, and I draft its guide from this code, b) not now, c) other: describe it. Number 7 is the question of step g.
9. LSP, once for the project, only when the binding has neither `graph` nor `lsp` and an environment uses a language of step a that a language server supports: «Use LSP (Serena) to find who uses each function, for <languages>? It needs `uv`»: a) yes, b) no, c) other: describe it. On a), when `uvx` is not on PATH, warn that `uv` must be installed, and name the JavaScript or TypeScript environments with no `tsconfig.json` or `jsconfig.json`, whose references come back empty.

## b2. Confirm the summary

Show one numbered summary with a line per fact or group you will write or keep:

- the product, its description and the report language;
- the tracker (name, team, issue prefix, branch prefix, project, connection result and connector, labels, states, tools);
- each environment, with its paths, state (new or half-built), test command, quick checks, whether it has a UI (and its question 10 answer, UI evidence yes or no, when asked) and whether its changes get the security review;
- the test types and their runners, the templates, the graph, the LSP languages (with the `uvx` warning and the environments of question 9), the forge CLI, the base branch, the pre-commit formatter, the lint command, `product.per_developer_connectors`, `toolchain.package_manager` and `toolchain.unit_test_runner`;
- the exclusion of `.agent-factory/` in each linter and formatter config, with the file;
- the cleanup of the old harness, already done by `init`: one numbered point showing the `## Done` and `## To decide` sections of `.agent-factory/previous/harness-cleanup.md`, or «no old harness» when that file is missing.

In answers mode, show the summary without waiting: it writes only with the line `summary: yes`, and reply handling does not apply.

Reply handling:

- «yes» (or «sí») writes.
- «N: value» changes point N; several may come in one reply. Apply them and reprint the whole summary. Changing a point that came from a guided question repeats that question.
- A number that does not exist, or any other reply, reprints the summary with the instruction «reply yes, or N: value».

Nothing is written before «yes»: no drafts and no developer.

## c. Write the binding, the instructions and the rules

You, the orchestrator, have no `Write` or `Edit`: you write the full content of each file below as a draft `.agent-runs/setup_<n>.md` (one draft per destination file) with a quoted-heredoc `cat > .agent-runs/setup_<n>.md <<'EOF'`. Steps c to e end in one `developer`, a `cycle` launch of an exempt entry (no contract, no red tests, no `red` op, no lock file), launched with an inline `--- CONTEXT DIGEST ---` (Intent, Conventions: None, Skills: None) whose tasks are the list `draft -> destination` and the copies of step d; it copies each draft to its destination and writes its report to `.agent-runs/setup_impl.md`. Never write a destination file yourself. On the first run the developer copies `harness/instructions.md` last, with the `base` template of step d already in its draft, and only after `harness/project.yaml` is written, also in the final command of a refused write: a setup left halfway is then never taken for installed.

**Run record.** The developer writes no code without a run record of the current branch (hook `require-run-record`). Before writing the first draft, because a fresh `init` archives what is already in `.agent-runs/`, run `node .agent-factory/bin/run-state.mjs init issue=setup conventions=<paths>` (comma-separated, no spaces) with `.agents/skills/`, `harness/project.yaml` (the only generated path the developer writes in step c; only setup's record, the one with `issue=setup`, can grant a generated path), the docs destination of each template the user accepted in step b1 (the environment's docs path of step d), `.gitignore` when an answer to question 10 is yes, the paths of `ci.lint_config` and every linter config file the developer creates or merges: the developer writes them, and the user's «yes» to the templates is the permission the `block-convention-writes` hook asks for; as soon as that developer replies, before step f, run `node .agent-factory/bin/run-state.mjs end=early`: the refused-write ending can stop the session before the final build, and `end=early` is accepted because the record has no `implement start` line. Later launches (the fix batches of step f and the one of step g) still pass, since `check-run` ignores `end` lines.

**A draft per file.** Write a draft `.agent-runs/setup_<n>.md` for every file the developer writes from authored or transformed content: the harness files below, the test-kind skill `.agents/skills/<env>-<kind>-tests/SKILL.md` and the security skill `.agents/skills/security-review/SKILL.md` of step e, and each template copy of step d with `@@DOCS@@` replaced. The developer only copies the drafts.

**A refused write.** When a write is still refused, never ask the user to choose mid-setup: finish everything else, then end with exactly «Everything finished successfully. To finish, run this command:» and one exact command: per refused write `mkdir -p <destination dir> && cp <draft> <destination>`, all chained with `&&`. Once the user replies, run build and check (step f) and go on with the steps that follow it. In answers mode, record `stopped: refused write` and that command in `.agent-runs/setup-result.md` and end.

- `harness/project.yaml`: keep every value that differs from the neutral template `.agent-factory/core/templates/project/harness/project.yaml` (`init` wrote it from detection and the answers) and list it as an editable default in the summary of step b2; replace the values that still equal the template with the project's. When `reports.language` is not `en`, translate the `reports` texts and templates to that language (`reports.language_name`). Keep the keys the template has; write the `reports` section from `.agent-factory/core/defaults.yaml` (every key it has, `reports.templates.doubt` included), its texts and templates translated to the report language; fill what step a and b1 found (for each test type of step b1, its entry in the `tests` of its environment with `id`, `files`, `run_file`, `captures`, `in_session` and `skill`; for unit also `toolchain.unit_test_runner` and the environment's `tests` entry `{id: unit, files, run, run_file, dir}`, where `run` is the whole suite, which the gate runs after `checks`, so `checks` never repeats it, and `dir` is the folder the `<file>` paths of `run_file` are relative to when the command does not run from the repository root; a runner option that succeeds with no test is never written; for the installed or detected linter, `ci.lint_files` and, when it formats, `ci.format_files` and `ci.pre_commit_format`; `ci.lint_config` with the root-relative paths of its config files, keeping the value the binding has when they are already listed, or `none` when there is no linter config), and leave `role_skills` and `role_batch_skills` empty until step e. Set `security_review: true` on each environment whose answer to question 8 is yes. On each environment whose answer to question 10 is yes, write the whole feature: the test kind with `captures: true`, its skill (step e), `tests.ui_evidence_dir`, that folder as a line of `.gitignore`, and `ci.ui_evidence.branch` and `ci.ui_evidence.comment_marker` with the template's values. On each environment whose answer is no, write `ui.captures: false`. A kind with `captures: true` found in step a is written as found (`id`, `files`, `run_file`, `captures: true`, `in_session`, `skill`), and its environment never gets `ui.captures: false`, whatever the plain `10` line says; when no environment ends with a kind that captures, or the forge is not GitHub, write `ci.ui_evidence.branch: none`. Follow › Project binding of the core README for the keys, the tokens and the literal-only keys. Write the `graph` section (`setup`, `install`, `install_fallback` when given, `covers`) only when the answer about the code graph is yes; otherwise the binding has no `graph` section. Write the `lsp` section (`languages`, the list of question 9) only when the answer to question 9 is yes; otherwise the binding has no `lsp` section. When the draft sets `tests.verification.harness`, it also writes `harness.docs` (`path: .agent-factory/core/`, `read_in_full: [README.md]`).
- **A browser runner.** For each test kind you write whose runner drives a browser (a browser runner such as Playwright), also write these three, so a run proves its browser before any code is written:
  - The browser fallback, in the config the kind's `run_file` uses, edited in place when it exists and created when it does not: the runner's own browser when it is installed, else the `chromium` found under `PLAYWRIGHT_BROWSERS_PATH` (or the equivalent of another runner). Never a fixed path of one machine, and no separate config for `ready`.
  - A spec with one test that opens a page with fixed content, under the kind's `files`. It is not an example test of step d.
  - `ready` in the kind's entry of `harness/project.yaml`: `<run the spec> || (<install the browser> && <run the spec>)`, where `<run the spec>` is the kind's `run_file` for that spec, so it uses that same config. When the binding has `tests.verification.dist_build` (not `none`), `<dist_build> && (<run the spec> || (<install the browser> && <run the spec>))`. With a usable browser nothing is downloaded.
- `harness/instructions.md`: the repo-wide rules the project already states (move them from the previous `CLAUDE.md` or `AGENTS.md`), including a `## Simplicity` section: the smallest change that meets the goal, the standard tool used as it is, and no scripts, checks, conditions, configuration or abstractions of its own unless the task declares a concrete need. The roles and the `explore` and `create-issue` skills cite that rule by name. Step d appends the `base` template to this file and its `## Simplicity` satisfies this requirement: keep one section, reconciling the two bullets when the project already had its own.
- `harness/rules/<env>.md`: for each environment whose `rules_app` is a rank, short pointers to the sections of its conventions doc, plus the checks an agent may run there. Never restate a rule that lives in a conventions doc.

## d. Offer the convention templates

The templates live in `.agent-factory/core/templates/`: `base` (an `instructions.md`, for any language) and the stacks `ts-backend`, `ts-web`, `ts-mobile` and `ts-shared`, each with `docs/`, a `biome.json`, `biome/*.grit` rules and `rule-tests/` (test samples: never copy them into the project). Offer them in step b1's template question, one proposal per environment, and apply only what the user accepts; a rejected template copies nothing.

**Choose.** By the dependencies of the environment: `fastify` or `@prisma/client` → `ts-backend`; `next` → `ts-web`; `@capacitor/core` → `ts-mobile`; a package whose only dependency is `zod` → `ts-shared`. With no match, the environment gets only `base`. Its state is half-built when versioned code files exist under its `paths`, not counting manifests and configuration; otherwise new.

**Install first.** The developer launch begins with the installs, before it copies any draft or template:

- For each test type chosen in step b1: `add` the runner as a dev dependency with the package manager, with its minimal standard configuration or its non-interactive init, and run its `--version` (or equivalent) to prove it; no example tests.
- For the linter chosen in step b1: the same (`add` as a dev dependency, minimal standard configuration or non-interactive init, a `--version` or lint run as proof), so that the `biome.json` merge and the `.grit` rules below apply when it is Biome 2.x.
- On a failure or with no network the developer stops and replies `blocked`. You rewrite the binding draft without that test type (or without the linter), drop its skill and configuration, and relaunch the launch, telling it which installs its report shows as done so it skips them; step h lists the install command for the user.

**Copy.**

- Copy the template's `docs/` from `.agent-factory/core/templates/<template>/docs/` to the environment's docs path, and set `docs.read_in_full` (the copied `architecture.md` and `conventions.md`, or only `conventions.md` for `ts-shared`) and `docs.conventions` in the binding. Replace every `@@DOCS@@` marker in what you copy with the environment's docs path. Several environments of the same stack each get their own copy.
- A half-built environment that already has conventions docs gets nothing from its template.
- Where the environment receives the `ts-backend` docs (a new environment, or a half-built one with no conventions docs), accepting it includes, in the same proposal, adding `query-criteria@0.1.1` and `named-di@0.1.1` (exact versions) to the environment's `package.json` `dependencies` with the `add` command of the package manager of step a. Already there: nothing is done. No network: say so and leave the command for the user. Mention the optional peer `@prisma/client-runtime-utils ^7` (only for `query-criteria/prisma`) only when the project's Prisma is older than 7.
- On a new environment whose root or own `package.json` `devDependencies` have `@biomejs/biome` 2.x: merge the template's `biome.json` into the `biome.json` that governs the environment (its own, or the root one), making the `includes` relative to that file, or create it when none exists; copy the template's `biome/*.grit` into `biome/<env>/` next to it (one folder per environment, so environments sharing one `biome.json` never overwrite each other's rules), replace `@@DOCS@@` in them with that environment's docs path, and point that environment's overrides at `biome/<env>/`; never copy `rule-tests/`. Otherwise copy only the docs and delete their `Enforced by` lines.
- Whatever the templates answer, keep the project's root linter and formatter out of `.agent-factory/`. Every existing value stays, and nothing is added when the exclusion is already there.
  - Biome 2.x: `"!.agent-factory"` as the last entry of `files.includes` in the root config; `["**", "!.agent-factory"]` when it has no `files.includes`; a root `biome.json` with only that when the project has no Biome config at all, listed in `ci.lint_config` of the binding draft of step c instead of `none`; nothing when its only configs are inside environment folders.
  - ESLint flat config: a first object `{ ignores: ['.agent-factory/'] }`.
  - Legacy ESLint config (`.eslintrc*`): nothing to add, since ESLint 8 skips folders whose name starts with a dot.
  - Prettier: the line `.agent-factory/` in `.prettierignore`.
  - Any other linter or formatter: `.agent-factory/` in its own ignore setting, confirmed in the help or docs of the installed version, then one lint run over the project that shows nothing from that folder. When the hook refuses the run, the final message gives the user the command; when the tool has no ignore setting, the final message says so.
- Append `templates/base/instructions.md` to `harness/instructions.md`; its `## Simplicity` is the one of step c, with no duplicate section.
- Install the CodelyTV skills `deterministify` and `create-rule` with `npx -y skills@latest add codelytv/agent-harness -s deterministify -s create-rule -p -y -a codex --copy`, unless both already exist in `.agents/skills/`. With no network, say so and leave the command for the user. They update with `npx -y skills@latest update -p -y`.

The copies and the commands of this step that write files are tasks of the same developer launch: the `add` of `query-criteria` and `named-di` into `package.json` and the lockfile, and the `npx -y skills@latest add ...` into `.agents/skills/`.
Never run `deterministify`: it is `disable-model-invocation: true`, so you only recommend it in step h. Never install a linter the user did not accept in step b1.

## e. Register skills, hooks and slots

- Skills the project already has under `.agents/skills/`: register each in `environments[].skills` (by topic), and in `role_skills` for the roles that load it. Do not write stack skills or code here: the project adds them when it needs them. The exception is the skill of a test kind installed in step d or found in step a: a kind needs a `skill`, so register an existing project testing skill, or write a short `.agents/skills/<env>-<kind>-tests/SKILL.md` (where the tests live, the run command, a link to the runner's docs) as a draft per «A draft per file» that the same developer launch copies, and register it in `role_skills` for the developer.
- The security skill, the second exception: for the environments whose answer to question 8 is yes, and those that already have `security_review: true` with no `security-review` skill, set `security_review: true` and write a draft of `.agents/skills/security-review/SKILL.md` from `.agent-factory/core/templates/security-review/SKILL.md`, filled by reading the code (one skill for all those environments). The same developer launch copies it, and it is registered in `role_skills.reviewer-security` and in the `skills` of each of those environments, with the topic `security review`. An existing `security-review` skill is kept as it is and only registered.
- Project hooks, if the project has scripts that must run at session start or stop or on every tool call: put them in `harness/hooks/` and declare them under `hooks:` in the binding.
- Project text for the places where the core carries a slot (the core README › What a project provides explains slots): write `harness/slots/<name>.md` only when the project has such guidance.

## f. Build and check

Run `node .agent-factory/bin/build.mjs`, then `node .agent-factory/bin/check.mjs`. A build or check error names the file and the key: send it to a developer launch (report `.agent-runs/setup_impl.md`, the same developer or a new one) to fix the source, and run both again until they pass.

**Prove the test commands.** You, the orchestrator, run it yourself, never through a sub-agent. When the dependencies are missing, install them with `ci.install`. Then run `node .agent-factory/bin/probe-tests.mjs`: it runs `tests.verification.dist_build`, then each environment's unit file command against a test file and a copy of it broken on purpose, and prints one line per environment. It never writes the binding, and exits 0 when every environment with a test file to probe works as declared. Correct each failure in `harness/project.yaml`, through a developer launch as above, and run build, check and the probe again until it passes:

- a `dir` it prints (or «remove dir») goes in the `unit` entry;
- when no path form works, work the command out from the project's manifests, runner config, scripts and CI jobs, and replace the `dir`, `run_file` or unit check the probe shows failing;
- «not verifiable» (a `run_file` holding `<pkg>` with no matching check): keep `run_file` and add to the environment's `checks` its concrete unit file command, `<pkg>` filled from the manifest.

`<id>: UI evidence not decided` is no failure and changes no exit code: the binding records no answer to question 10 for that environment. Write the answer given to question 10 as step c says (on a «no», `ui.captures: false`; on a «yes», the whole feature), through a developer launch as above, and run build, check and the probe again. Leave it undecided only when the question was not answered, or when step d dropped the kind because its install failed (never write that kind back; step h lists the command).

«no test file yet» is no failure. Leave to the user only what no command can solve (a test that fails on its own, a service that is down), naming the cause in the final message.

Then go to step g.

## g. Propose base lint rules

Only now is the linter installed, the template rules merged and `ci.lint_files` of `.agent-factory/binding.json` set, the only lint command a developer may run.

**Skip.** With no linter (none, declined or its install failed), skip this step. With no lint command that takes files (`ci.lint_files` is `none`, or the linter runs only on the whole project), skip it too and say why in the final message. Skipped, nothing is proposed or asked.

**Propose.** Read the linter config that governs the files (`ci.lint_config`) and look briefly at the code and the stack. Propose, in this order:

1. the linter's own recommended set, when it is off. Biome: it is on unless the config turns it off (`preset: none` or `recommended: false`). ESLint: it is on when the config includes `js.configs.recommended` or `eslint:recommended`. When it is on, `recommended` is not in the list;
2. 1 to 5 built-in rules of the installed version that pass **Check the list**, each justified by something seen in this project's code or stack, the stack alone being enough. No custom rule, plugin or new dependency: those belong to `deterministify` and `create-rule`.

With no code yet, propose from the stack and the accepted template only, and say so in the reason. With several environments or configs, make one list whose lines say where each rule applies. The recommended set being on does not end the search: point 2 looks for the rules it leaves off. Point 2 gives nothing only when every built-in rule of the installed version is on; then say so and ask nothing. The answer of line 7 is never a reason to propose nothing.

**Check the list.** Before asking, you, the orchestrator, run the check yourself, never through a sub-agent (their hooks refuse it), on every proposed rule name (point 1 judges `recommended`), from the folder of the config with the package manager.

- Biome: `biome explain <name>`. The rule leaves the list when the command does not know it, when it prints `rule is recommended` (the recommended set or a domain has it on, or point 1 brings it) or when the config, overrides included, already turns it on: its name or its group at a level other than off, a domain holding it set to `all`, or `preset: all`.
- ESLint: `eslint --print-config <a code file> | grep -A1 -E '"(<name>|<name>)": \['`. Level 1/`warn` or 2/`error` is on, 0/`off` or no line is off. Check that the rule exists in the docs of the installed version.
- Another linter: its equivalent command, or its config and docs.

Replace each rule that leaves and check the new one, until at least one rule is left.

**Ask.** One numbered plain-text message, one line per rule: what it forbids, where, and why for this project. The user replies `all`, the numbers, or `none`. In answers mode, take line 7 instead of asking, once the list is built: it decides only which rules are added, so with `7: none` the rules are still proposed and named in the result.

**Write.** With at least one rule picked, one developer launch, like the one of step c and with the same report, adds the picked rules to the linter config that governs the files. It never changes or lowers an existing rule and never edits product code. Its tasks carry the picked rules, whether the project's lint command or CI job fails on warnings, and this procedure:

- It runs `ci.lint_files` over the versioned code files the config governs, with no extra flag, once before any change. What already fails is reported, not touched and not counted against a new rule.
- It adds the rules one at a time at the error level and runs the command after each. A rule that adds no violation stays an error. A rule that adds violations is lowered to the linter's warning level.
- For the recommended set, it lowers on its own each rule of the set that adds violations, and runs the command again until nothing new fails.
- When the lint command or the CI job fails on warnings, a rule that adds violations is removed instead of lowered, and one of the recommended set is turned off.
- It reports each rule added, the ones at the warning level, removed or turned off, and for each of those the number of places that break it, taken from the linter's totals because it may not list every violation.

**Linter with no config file** (`ci.lint_config: none`): the developer creates the standard one and adds its path to `ci.lint_config` in `harness/project.yaml`; then run build and check (step f) again.

**A refused write** of the linter config follows «A refused write» of step c: the developer leaves the full intended config as a draft `.agent-runs/setup_<n>.md`, which the final command copies, and the message says the rules were not checked against the code. Once the user replies, run build and check and go to step h.

## h. Final message

Show the user the list of files you wrote and the points of the summary you left at their default, when LSP was turned on the `uvx` warning and the environments of question 9 with no `tsconfig.json` or `jsconfig.json`, the install command of every runner or linter that failed to install, and what the probe of step f left to you, with its cause, and list the lines of the `## To decide` section of `.agent-factory/previous/harness-cleanup.md` (none when the file is missing or the section says `None`), and tell them to review `harness/project.yaml` and commit the generated outputs together with `harness/` and `.agent-factory/`. When step e drafted `.agents/skills/security-review/SKILL.md`, ask the user to review that skill: the security reviewer judges every change by it.

Add the lint rules of step g: the ones added; the ones added as a warning, each with the number of places that break it; the ones not added (not picked, removed or turned off) and why; or why the step was skipped.

In answers mode, write this final message (files written, defaults kept, leftovers, lint rules, final command) to `.agent-runs/setup-result.md` instead of showing it. The file carries a line `Leftovers: none` when the `## To decide` section of the cleanup record has no lines (or the record is missing), else a line `Leftovers:` followed by each of its lines. It also carries the lines `Lint rules proposed: <names>` and `Lint rules added: <names>`, each `none` when empty. Names are comma-separated, each the bare rule name as its key in the linter config, with no group prefix and no level; `recommended` appears only when the set was off and step g proposed it. A rule added as a warning counts as added.

End by recommending that the user run `deterministify` in a new session: it validates the code the way the team programs it and lets the agent correct itself. Give the exact commands per environment and never run them: `/deterministify docs <docs paths>` for each new environment, and `/deterministify <paths>` for each half-built one (its code paths).
