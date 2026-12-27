# Agent Factory

**A team of coding agents for your repository: one flow from an idea to a reviewed pull request, for Claude Code and Codex.**

[![Release](https://img.shields.io/github/v/release/alex129/agent-factory)](https://github.com/alex129/agent-factory/releases)
[![Tests](https://github.com/alex129/agent-factory/actions/workflows/tests.yml/badge.svg)](https://github.com/alex129/agent-factory/actions/workflows/tests.yml)

## Highlights

- **Plan before code.** An idea becomes a plan that a separate agent reviews, then a tracker issue.
- **Tests first.** For new behaviour, failing tests are committed before the implementation, which cannot edit them.
- **Independent review.** A panel of reviewers checks the change, and a separate agent tries to refute their blocking code findings.
- **Guard rails.** Hooks limit what each agent can write and run, and deny or confirm destructive commands.
- **One source, two agents.** The same setup is generated for Claude Code and Codex.
- **Yours to adapt.** Your project's facts live in your repository, and the core updates like a dependency.

## Requirements

- Node `>=22`, git and bash
- Claude Code, Codex or both
- A repository on GitHub, with the `gh` CLI
- A tracker the agents can reach, or plain task files
- Optional: `uv`, for the LSP references (the `lsp` key of the binding)

## Installation

In the root of your git repository:

```bash
npx github:alex129/agent-factory init          # install the latest release
npx github:alex129/agent-factory init <tag>    # or pin a release
```

`init` copies the core into `.agent-factory/` and writes a starting configuration in `harness/`. In a terminal it asks a few questions first. It needs no dependency in your project.

## Quick start

Open Claude Code or Codex in the repository and finish the configuration, then commit the result:

```text
/setup
```

Then take an idea to a pull request:

```text
/explore add a CSV export to the orders list    # plan it and create the issue
/task <ISSUE-ID>                                # implement it
```

On Codex, type `$` instead of `/`, for example `$task <ISSUE-ID>`. [Getting started](docs/getting-started.md) walks through every step.

## Daily workflow

| Command | What it does |
|---|---|
| `/explore <idea>` | Researches the idea, writes a reviewed plan and creates the issue |
| `/task <issue>` | Implements the issue and opens a pull request |
| `/explore-implement <idea \| epic id>` | Both steps with one confirmation, or the pending subtasks of an epic |
| `/code-review-pr [number]` | Reviews an open pull request with the review panel |
| `/setup` | Configures a new install; run again, it adds what is missing and corrects the test commands that fail |

Add `--no-pr` to `/task` or `/explore-implement` to stop at local commits, with no push or pull request.

A session looks like this:

```text
You:    /explore add a CSV export to the orders list
Agents: research the product, write a plan, have it reviewed and create the issue
You:    /task <ISSUE-ID>
Agents: write failing tests, implement, verify, review, fix and open the pull request
You:    review the pull request and merge it
```

```mermaid
flowchart LR
    idea(["Idea"]) --> explore
    explore["<b>Explore</b><br/>Reviewed plan and issue<br/><i>You set: tracker</i>"]
    build["<b>Build</b><br/>Failing tests, then code<br/><i>You set: environments, instructions,<br/>rules, skills</i>"]
    check["<b>Check</b><br/>Verification, review panel, fixes<br/><i>You set: test commands and kinds,<br/>security-review skill</i>"]
    deliver["<b>Deliver</b><br/>Pull request, CI, tracker<br/><i>You set: CI, report language</i>"]
    explore --> build --> check --> deliver
    deliver -->|approved| ready["Pull request<br/>ready for review"]
    deliver -->|not approved| draft["Draft<br/>pull request"]
    ready --> person(["A person merges"])
    draft --> person
```

Your project hooks apply to every phase. The agents never merge.

## Configuration

`/setup` writes these files for you, and you can edit them:

| Path | Holds |
|---|---|
| `harness/project.yaml` | Environments, test commands, tracker, CI and report language |
| `harness/instructions.md` | Rules for the whole repository |
| `harness/rules/` | Pointers to the conventions of each environment |
| `harness/hooks/` | Your own hooks |
| `harness/slots/` | Project text inserted into the core |
| `.agents/skills/` | Your recipes for writing code and tests |

After a change, regenerate the agent files and check them:

```bash
node .agent-factory/bin/build.mjs
node .agent-factory/bin/check.mjs    # also the check to run in CI
```

Never edit a generated file such as `CLAUDE.md` or `.claude/`. Each role's model and effort come from the core. See [Configuration](docs/configuration.md).

## Supported agents and trackers

| | Supported |
|---|---|
| Agents | Claude Code, Codex |
| Trackers | Linear, GitHub, Jira, or task files (`tasks/<ID>.md`) |
| Forge | GitHub |

## Upgrading

```bash
npx github:alex129/agent-factory update          # latest release
npx github:alex129/agent-factory update <tag>    # a given release
```

`update` replaces the core, migrates `harness/project.yaml`, then runs `build` and `check`; it runs no test and no command of your project. Then run `/setup` in Claude Code, which proves your test commands and corrects those that fail, review the diff and commit it. The generated `.gitignore` block re-includes `.agent-factory/core/` and `.agent-factory/bin/`, so a project that ignores `build/` or `bin/` now sees core files it never committed: commit them too.

Verification changes with it: the run lists the test files that import a changed file, verifies their environments and fails when a listed file was not run. The orchestrator completes that list before the first run only when the project has a code graph, a file or exported symbol was deleted or renamed, the search failed on a file, or an unchanged file of an environment that is neither a unit test nor a file of a test kind uses a changed one (an import the search cannot resolve, or code that is not JavaScript or TypeScript, does not trigger this). With `lsp` declared, a use of a changed symbol that the language server finds counts too, in any declared language, and the unit tests among those uses join the list. `tests.verification.dist_build`, when declared, runs before every verification run. A plan may also name `protectedTests`, unit test files that no developer launch can edit while the run lasts. A release that requires changes from your project is a major version; read the [release notes](https://github.com/alex129/agent-factory/releases) first.

## Documentation

| Guide | Contents |
|---|---|
| [Getting started](docs/getting-started.md) | Installing into a real project, step by step |
| [Concepts](docs/concepts.md) | Roles, modes, process skills, hooks and the generated outputs |
| [Configuration](docs/configuration.md) | `harness/project.yaml`, key by key |
| [CLI](docs/cli.md) | `init`, `update`, `build` and `check` |
| [Templates](docs/templates.md) | The optional convention templates |
| [Hooks](docs/hooks.md) | What each hook blocks and why |
| [Troubleshooting](docs/troubleshooting.md) | Common errors and FAQ |
| [Reference](docs/reference.md) | The technical summary installed with the core for the agents |

## Getting help

| Where | Best for |
|---|---|
| [Troubleshooting](docs/troubleshooting.md) | Errors from `build`, `check` or a hook |
| [GitHub Issues](https://github.com/alex129/agent-factory/issues) | Bugs, questions and feature requests |
| [Security policy](SECURITY.md) | Vulnerabilities, reported privately |

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) for the local setup, the tests and the commit conventions, and the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

© 2026 Alejandro Pérez. All rights reserved: no use, copying, modification or distribution without written permission, except as GitHub's Terms of Service allow for public repositories. See [LICENSE](LICENSE). For licensing, contact [@alex129](https://github.com/alex129) on GitHub.

`hooks/lib/` carries third-party code under its own MIT notice: see [Third-party code in the guard](docs/reference.md#third-party-code-in-the-guard).
