# Concepts

Agent Factory separates a **generic core**, shipped by this package, from the **project's facts**, kept in the project. The build combines both into the files each provider reads.

```mermaid
flowchart LR
    core[".agent-factory/core/<br/>roles, modes, skills, hooks"] --> build["build"]
    project["harness/ + .agents/skills/<br/>binding, instructions, rules, skills"] --> build
    build --> claude["CLAUDE.md, .claude/"]
    build --> codex["AGENTS.md, .codex/"]
```

## Roles

A role is one agent with one job, defined in [`roles/<role>.md`](../roles) and configured in [`roles.yaml`](../roles.yaml): its model tier, its effort, its process skills and its hooks.

| Role | Tier | Job |
|---|---|---|
| `orchestrator` | orchestrator | Orchestrates a `/task` run from plan to delivery; never edits files |
| `developer` | builder | Develops one queue entry in one environment: the contract and the red unit tests, then the green batches and the close tests, and the fix rounds |
| `verify-runner` | light | Runs the verification commands of the touched environments |
| `reviewer` | prime | Reviews one environment's diff with three checklists: correctness, conventions and tests |
| `reviewer-security` | prime | Reviews the security of a diff that touches a security-reviewed environment, including tenant isolation, authorization, injection and secrets |
| `design-reviewer` | support | Compares UI captures with the design artboards |
| `finding-verifier` | support | Assumes each finding false and traces the code to confirm or refute it |
| `proposal-reviewer` | prime | Reviews the plan of an exploration note |
| `revert-planner` | light | Rates the reversibility of database migrations |
| `deliverer` | light | Delivers the block: commits, pull request, CI loop, UI evidence, tracker |
| `explore` | light | The read-only search agent the orchestrator uses for broad searches (on Claude Code, the built-in `Explore` agent; on Codex, a generated agent) |

Agents never talk freely. Each sub-agent writes a report under `.agent-runs/`, declares its reply word with `run-state.mjs reply <report path> <word>` (the `Reply:` line of its launch file adds the record the engine reads) and replies with a short status block whose first line is `<word> -> <report path>` (for instance `done -> .agent-runs/dev_none_red.md`); the `require-report` hook rejects any other reply.

**Tiers and effort.** A role names a tier (`prime`, `orchestrator`, `builder`, `support`, `light`) and an effort (`swift`, `balanced`, `rigorous`). [`providers/claude.yaml`](../providers/claude.yaml) and [`providers/codex.yaml`](../providers/codex.yaml) map them to concrete models and effort values (on Claude Code, `prime` and `orchestrator` are Opus, `builder` and `support` Sonnet, and `light` Haiku; on Codex, the GPT models `codex.yaml` names). Roles that share a tier move together when the mapping changes.

## Modes

A long role is split into modes, loaded only when their phase starts. They live in [`roles/modes/<role>/`](../roles/modes):

| Role | Modes |
|---|---|
| `orchestrator` | `steps/` (the text the step engine prints) and `launch/` (the launch file templates) |
| `developer` | `cycle`, `fix`, `artifact`, `ui`, `stability` |
| `reviewer` | `accessibility` (UI environments) |
| review roles | `delta` (re-review of a fix round) |

## The developer cycle

Per queue entry and environment the orchestrator launches one `developer` in one `cycle`. Developers of different environments run in parallel, those of environments whose paths overlap one after the other; never two in one environment. At each commit point the engine commits every changed, deleted and untracked file outside `.agent-runs/`, whatever the report lists, except a file owned only by the environment of another launch of the same turn that is not accepted yet, which that launch commits. When the commit holds a file another environment owns that is not equal to or under a path of the `conventions` line of the run record, the engine registers one `decision` naming those files. Each of these commits carries an `Agent-Environment: <env>` trailer in its message body.

1. **Contract and red.** The developer writes the contract (stubs, DI, routes, empty components), then the red unit tests, each failing for the right reason, and runs `orchestrate.mjs red`, which commits them as `red` and writes `.agent-runs/red-lock_<env>.md`, listing the red files, one path per line. A `--no-pr` run commits locally at every commit point, with no push or pull request.
2. **Green and close.** The same developer makes every green batch of the entry pass in order, without editing, deleting or moving a red file, then writes the close tests (those of the test kinds the project declares, and UI evidence) when there is close work. The engine deletes the lock file and commits the launch as `green`. A red test the developer disputes comes back as `blocked`; when the orchestrator upholds it, the file leaves the lock and the developer is relaunched.
3. **Fix rounds** are `fix` launches: the repro test first, then the fix. No red lock file exists then. They follow the verification and the review panel, and repeat until the panel approves, stalls or needs a decision.

The lock file is the guard: the `block-test-writes` hook blocks the developer's writes, deletes and moves of every file a `.agent-runs/red-lock_*.md` lists and its writes to the lock files themselves; with no lock file the hook blocks nothing. A plan may also name `protectedTests`, unit test files the issue gives as the rule: the engine keeps them in `.agent-runs/red-lock_protected_tests.md` for the whole run and removes it at the last step. An entry exempt from the red phase has no red lock file and starts at its first green step, its commit named `contract`.

**UI evidence.** With `ci.ui_evidence.branch` set, the captures of the block are taken again at delivery, and again after a fix made during it, and `publish-evidence.mjs` puts them on that branch with a gallery page per capture folder, and links those pages from one comment of the pull request, ready or draft, which it reads back before it reports them published (see [Configuration › UI evidence](configuration.md#ui-evidence)). `/setup` asks each environment with a UI and no captures whether it wants them.

**Context cap.** In fix rounds the orchestrator continues a developer only while its context stays at or below 350,000 tokens (`run-metrics.mjs context`); above that it launches a fresh developer with a handover.

## Process skills

A process skill is a procedure of the flow itself, kept in the core under [`skills/`](../skills) and filled with project facts by the build:

| Skill | Used for |
|---|---|
| `explore` | `/explore`: research, exploration note, plan review, issue |
| `plan-audit` | The plan review that gates an exploration |
| `create-issue` | Creating a well-structured tracker issue |
| `task` | `/task`: reads the issue, detects the environment, creates the branch, hands over to the orchestrator |
| `deliver-pr` | The delivery the `deliverer` runs |
| `code-review-pr` | Reviewing an open pull request with the review panel |
| `setup` | `/setup`, after `init`; run again, it adds what is missing and corrects the test commands that fail |
| `explore-implement` | `/explore-implement`: from an idea or an epic to its pull requests, chaining `explore`, `create-issue` and `task` with one confirmation |

**Project skills** are the project's own recipes (how to write a repository, a component, a test), kept in `.agents/skills/<name>/SKILL.md` and registered per environment, per role (`role_skills`) or per batch type (`role_batch_skills`). Nothing is preloaded: each agent body lists its registry with one line per skill, and the orchestrator's digest names the skills each batch must read.

## Hooks

Hooks are scripts the provider runs around tool calls: the core ones are Node bundles, the project ones shell scripts. The core wires its own from `roles.yaml` (the global ones run for every agent, the per-role ones only for that role); a project adds its own in `harness/hooks/` through the binding's `hooks:` section. See [Hooks](hooks.md).

## The binding

`harness/project.yaml` holds every project fact the generic flow reads: environments and their paths, docs, skills and test commands; the test kinds; the migrations tool; CI names; the tracker; the report texts; telemetry. The build validates it and fails naming the key on a missing or mistyped value. Core text names a binding value with a token such as `{{project:tracker.name}}`; the build replaces it. See [Configuration](configuration.md).

Besides the binding, a project provides:

| Piece | Path | Rendered into |
|---|---|---|
| Instructions | `harness/instructions.md` | `CLAUDE.md`, `AGENTS.md` |
| Rules | `harness/rules/<env>.md` | `.claude/rules/<env>.md`, `apps/<env>/AGENTS.md` |
| Slots | `harness/slots/<name>.md` | The core text where `{{project-slot:<name>}}` appears |
| Project hooks | `harness/hooks/<name>.sh` | `.claude/settings.json`, `.codex/hooks/dispatch.json` |
| Skills | `.agents/skills/<name>/` | `.claude/skills/`, `.codex/skills/` |

## Generated outputs

Everything outside `harness/`, `.agents/skills/` and `.agent-factory/` that the build writes is generated and committed:

| Provider | Files |
|---|---|
| Claude Code | `CLAUDE.md`, `.claude/agents/`, `.claude/agent-modes/`, `.claude/skills/`, `.claude/rules/`, `.claude/settings.json` |
| Codex | `AGENTS.md`, `apps/<env>/AGENTS.md`, `.codex/agents/`, `.codex/agent-modes/`, `.codex/skills/`, `.codex/config.toml`, `.codex/hooks.json`, `.codex/hooks/` |
| Both | `.agent-factory/binding.json` (the binding as the hooks read it), managed blocks in `.gitattributes` and `.gitignore` |

Never edit a generated file: the next build overwrites it, and `check` fails on the drift until then. Change the source and rebuild.

## Where things run

| Path | Holds |
|---|---|
| `.agent-runs/` | Reports, digests, metrics and exploration notes of the runs (working files the agents never commit) |
| `.agent-factory/previous/` | The agent files the project had before `init` (git-ignored) |
| `~/.cache/…/otel-events.jsonl` | The telemetry log the local OpenTelemetry receiver writes (path from `telemetry.events_log`), used for the token metrics of a run |
