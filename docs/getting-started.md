# Getting started

This guide installs Agent Factory into an existing repository and takes it to a first reviewed pull request.

## 1. Check the requirements

| Requirement | Why |
|---|---|
| Node `>=22` | Runs the CLI (`init`, `update`, `build`, `check`) and the bundled scripts in `.agent-factory/bin/` |
| git | The project root is `git rev-parse --show-toplevel` of the working directory |
| bash | Runs the project hooks (`harness/hooks/<name>.sh`); the core hooks are Node scripts and block only when `node` is on `PATH` |
| Claude Code and/or Codex | They run the agents |
| Read access to `alex129/agent-factory` | `npx github:alex129/agent-factory` fetches the package from GitHub and downloads the built CLI from the release asset `agent-factory.tgz` |
| A tracker and a forge reachable by the agents | The binding names the tools that read and move issues and the forge CLI (for instance `gh`) the delivery uses |

The project itself needs no dependency for the harness: the scripts are bundled with their dependencies and ship prebuilt in `dist/bin/` of the release asset `agent-factory.tgz`, built at release.

## 2. Install the core

From the repository root, on a clean working tree:

```bash
npx github:alex129/agent-factory init
```

Add `<tag>` (from the [releases page](https://github.com/alex129/agent-factory/releases)) to pin a version; without it the latest release is installed. `init`:

1. copies the core into `.agent-factory/core/` and the bundled scripts into `.agent-factory/bin/`, and writes `.agent-factory/core.sha256` and `.agent-factory/version`;
2. sets an existing `harness/` aside untouched in `.agent-factory/previous/harness/` (valid or not; only `update` migrates a binding), copies your previous agent files (`CLAUDE.md`, `AGENTS.md`, `apps/*/AGENTS.md`, `.claude/`, `.codex/`) to `.agent-factory/previous/` (printing one `<path> -> .agent-factory/previous/<path>` line for each path it sets aside) and writes a neutral template binding and instructions in `harness/`, filled with what it detects (package manager, forge, base branch, formatter) and, in a terminal, with your answers to a few questions (product name and description, report language, tracker, base branch), each with a default; it detects no environments or test runner: the template has one root environment (`app`, path `./`) and with no TTY or with `CI` set it asks nothing; copies of core skills in `.agents/skills/` move to `.agent-factory/previous/.agents/skills/`;
3. builds every generated output and prints `agent-factory init -> open Claude and run /setup`.

In a terminal, `init` shows a banner with the version, a spinner with a check mark per step, the warnings grouped as they occur (files set aside) and a closing summary: `Next: open Claude and run /setup`. With no TTY, or with `CI` or `NO_COLOR` set, it prints the plain lines listed above and nothing else. See [CLI › Terminal output](cli.md#terminal-output).

What `init` could not detect or ask keeps the template placeholders. It builds, but it is not complete yet.

## 3. Run `/setup`

Open Claude Code in the repository and run `/setup`. It runs only when you call it (`disable-model-invocation: true`) and completes what `init` did not answer, keeping the values `init` wrote as defaults, in seven steps:

1. **Read the project and discover the environments**: manifests, workspaces, test configuration, commands, CI, docs, dependencies; it proposes the environments and replaces or splits the root one after your answer.
2. **Ask** for what it could not read, one guided question per message (options a) b) c) and always «other: describe it»): the issue tracker (and whether a connector is connected), the missing test types with two or three runners to choose from (installed and verified before anything is written; an existing test method is respected as is), the linter when the project has none (installed only with your consent), the convention template per environment, whether each environment with a UI and no captures gets UI evidence in its pull requests (a «no» is stored as `ui.captures: false` and not asked again), and whether each environment that handles HTTP requests, jobs or webhooks gets a security review. Then it shows a numbered summary of every default: reply «yes» to write, or «N: value» (several per reply) to change a point; nothing is written before «yes».
3. **Write** `harness/project.yaml`, `harness/instructions.md` and `harness/rules/<env>.md` with the facts it found.
4. **Offer the convention templates** (see [Templates](templates.md)) and copy only what you accept. Whatever you accept, it also excludes `.agent-factory/` in the ignore setting of your linter and formatter.
5. **Register** skills, hooks and slots. For an accepted security review it drafts the `security-review` skill from your code and registers it; the closing message asks you to review it.
6. **Build and check**, then **prove the test commands**: it installs the missing dependencies and runs each environment's unit test command against a test file and a copy of it broken on purpose (after `tests.verification.dist_build`, when declared), correcting what fails until it passes.
7. **Propose base lint rules**, when the linter has a command that takes files: each with what it forbids, where and why; reply `all`, the numbers or `none`. A rule the code already breaks goes in as a warning (left out or turned off when warnings fail the lint command or CI) and the closing message says how many places break it. No product code is changed.

It ends by recommending, for a new session, `deterministify` (it validates the code the way your team programs it and lets the agent self-correct) with the exact commands per environment; `/setup` never runs it.

Review the result as you would any configuration change: every value of `harness/project.yaml` is described in [Configuration](configuration.md).

### Run `/setup` again

On an installed harness (`harness/instructions.md` differs from the template `init` wrote) `/setup` adds what is missing and keeps what is already set, but for the test commands that fail. Before its message it installs the missing dependencies and runs each unit test command, as in step 6. It shows one numbered message and writes no versioned file before your reply:

- what `check` reports: what `/setup` can write comes with what it will write, and the rest with the fix `check` gives, left to you;
- the test commands that fail, each with the value it will write: it may replace a `dir`, `run_file` or unit check shown failing;
- apart, the optional things the project lacks (for instance a test type, the code graph, LSP references, a linter, a security review or the `ready` command of a test kind that captures the UI, which proves its browser at the start of each run, before any code is written).

Reply «yes» to write what is missing, or «yes, 3, 5» to also add those optional lines. A declined option is not stored, so the next run lists it again. With nothing missing and nothing optional, it says so and writes nothing. It never rewrites `harness/instructions.md`, the rules, the slots or an existing skill, and it adds no convention template and no app or package created after the first setup.

## 4. Commit

Commit the sources and the generated outputs together:

- sources: `harness/`, `.agents/skills/` (if any);
- core copy: `.agent-factory/` (`previous/` is git-ignored);
- generated: `CLAUDE.md`, `AGENTS.md`, `.claude/`, `.codex/`, `apps/<env>/AGENTS.md`, `.gitattributes`, `.gitignore`.

Add the drift check to CI so a hand edit or a forgotten build fails the pipeline:

```bash
node .agent-factory/bin/check.mjs
```

## 5. Explore an idea

```text
/explore add a CSV export to the orders list
```

`/explore` is a thinking partner. It researches what the product does today, writes an exploration note under `.agent-runs/explorations/` (never committed), has the `proposal-reviewer` review the plan, and ends by creating the tracker issue: acceptance criteria and the plan in the issue's agent notes, or an epic with up to four independent sub-issues.

## 6. Implement the issue

```text
/task <ISSUE-ID>
```

The `orchestrator` creates the task branch, plans the batches, runs the test-first cycle, the verification and the review panel, and delivers a pull request. Useful flags:

| Flag | Effect |
|---|---|
| `--no-pr` | Stop at the final result: commits locally at every commit point, no push or pull request |
| `--all` | On an epic of independent sub-issues, implement the whole epic in one block and one pull request instead of listing the sub-issues |

To run sections 5 and 6 as one command:

```text
/explore-implement add a CSV export to the orders list
```

It explores the same way, asks once whether to create the issues and implement them, and then asks nothing more. A large plan can be split into an epic with up to four ordered sub-issues, each with its own pull request, stacked on the one it depends on. A sub-issue left in doubt is delivered as a draft and the run goes on; one that ends early leaves out only those that depend on it. `/explore-implement <EPIC-ID>` goes on with an epic from the next pending sub-issue, and `--no-pr` works as in `/task`.

## Running locally

Run the agent in Claude Code's sandbox, so a command the hooks do not foresee is still confined. In your user settings (`~/.claude/settings.json`, never the repository's):

```json
{
  "sandbox": {
    "enabled": true,
    "failIfUnavailable": true,
    "allowUnsandboxedCommands": false,
    "autoAllowBashIfSandboxed": false,
    "credentials": { "envVars": { "deny": ["GITHUB_TOKEN", "NPM_TOKEN"] } }
  }
}
```

List in `credentials.envVars` the variables your shell holds that no command of the run needs. On Linux and WSL2 the sandbox needs `bubblewrap` and `socat` installed.

## 7. Keep it up to date

```bash
npx github:alex129/agent-factory update
```

Add `<tag>` to pin a version; without it the latest release is installed. `update` also runs `build` and `check`. Review the regenerated diff and commit it. See [CLI](cli.md) and [Troubleshooting](troubleshooting.md).
