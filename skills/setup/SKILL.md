---
name: setup
description: Set up the agent harness of this project after `agent-factory init`: read the project, ask for what it cannot read, write the binding, the instructions and the rules, then build and check. Run it once, as `/setup`.
disable-model-invocation: true
---

# Set up the agent harness

`agent-factory init` copied the core into `.agent-factory/core/`, wrote a template binding in `harness/` and built it. The template describes a made-up project: this procedure replaces it with the facts of this one. The core reference is `.agent-factory/core/README.md` (read › What a project provides and › Project binding before step b).

Never edit `.agent-factory/` or a generated file (`CLAUDE.md`, `AGENTS.md`, `.claude/`, `.codex/`, `apps/*/AGENTS.md`). The sources are `harness/` and `.agents/skills/`.

## a. Read the project

Read what the project already says about itself, before asking anything:

- `.agent-factory/previous/` (the agent files the project had: `CLAUDE.md`, `AGENTS.md`, `.claude/`, `.codex/`), for its rules, commands and conventions.
- The package manifests, the lockfile and the workspace layout (the environments are the deployable apps and packages), the test configuration (the unit test runner, its project names, the integration and e2e suites), the CI workflows (the forge, the jobs, the base branch) and the contributing docs.
- Each environment's docs folder, if any (its architecture and conventions docs become `docs.read_in_full` and `docs.conventions`).

Write down each fact with the file it came from. A fact you cannot find is a question for step b, never a guess.

## b. Ask for what you could not read

Ask the user, in one message, for only the missing facts, each with your best reading as the default so they can answer «ok»:

- the product name and a one-line description, and the language of the final reports;
- the issue tracker (its name, team, issue prefix, branch prefix, the labels `harness`, `feature`, `improvement`, `bug`, `refactor` and `chore`, the states, and the tools that read, list, find, create and move an issue) or «none»;
- the environments, each with its paths, the command that runs its tests, its quick checks, and whether it has a UI (`ui.source`);
- the commands that run an integration, e2e or UI-evidence suite, if any (the test kinds);
- the delivery facts: the forge CLI, the base branch, the pre-commit formatter, the lint command over explicit files.

Do not ask what the repository answers, and do not ask for anything the flow does not read.

## c. Write the binding, the instructions and the rules

- `harness/project.yaml`: replace every value of the template with the project's. Keep the keys the template has; fill what step a and b found, and leave `role_skills` and `role_batch_skills` empty until step d. Follow › Project binding of the core README for the keys, the tokens and the literal-only keys.
- `harness/instructions.md`: the repo-wide rules the project already states (move them from the previous `CLAUDE.md` or `AGENTS.md`), including a `## Simplicity` section: the smallest change that meets the goal, the standard tool used as it is, and no scripts, checks, conditions, configuration or abstractions of its own unless the task declares a concrete need. The roles and the `explore` and `create-issue` skills cite that rule by name.
- `harness/rules/<env>.md`: for each environment whose `rules_app` is a rank, short pointers to the sections of its conventions doc, plus the checks an agent may run there. Never restate a rule that lives in a conventions doc.

## d. Register skills, hooks and slots

- Skills the project already has under `.agents/skills/`: register each in `environments[].skills` (by topic), and in `role_skills` for the roles that load it. Do not write new stack skills here: the project adds them when it needs them.
- Project hooks, if the project has scripts that must run at session start or stop or on every tool call: put them in `harness/hooks/` and declare them under `hooks:` in the binding.
- Project text for the places where the core carries a slot (the core README › What a project provides explains slots): write `harness/slots/<name>.md` only when the project has such guidance.

## e. Build and check

Run `node .agent-factory/bin/build.mjs`, then `node .agent-factory/bin/check.mjs`. A build error names the file and the key: fix the source and run both again until they pass. Then show the user the list of files you wrote and the questions you had to answer with a default, and tell them to review `harness/project.yaml` and commit the generated outputs together with `harness/` and `.agent-factory/`.
