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

| Role | Job |
|---|---|
| `leader` | Orchestrates a `/task` run from plan to delivery; never edits files |
| `implementer` | Writes production code for one batch |
| `test-writer` | Writes the tests of one queue entry: red unit tests first, integration, e2e and evidence tests at the close |
| `verify-runner` | Runs the verification commands of the touched environments |
| `reviewer` | Reviews one environment's diff with three checklists |
| `reviewer-security` | Reviews the security of a diff that touches a security-reviewed environment |
| `design-reviewer` | Compares UI captures with the design artboards |
| `finding-verifier` | Assumes each finding false and traces the code to confirm or refute it |
| `proposal-reviewer` | Reviews the plan of an exploration note |
| `revert-planner` | Rates the reversibility of database migrations |
| `deliverer` | Delivers the block: commits, pull request, CI loop, tracker |
| `explore` | The read-only search agent the leader uses for broad searches (on Claude Code, the built-in `Explore` agent; on Codex, a generated agent) |

Agents never talk freely. Each sub-agent writes a report under `.agent-runs/` and replies with a short status block whose first line is `<word> -> <report path>` (for instance `done -> .agent-runs/impl_none_batch1.md`); the `require-report` hook rejects any other reply.

**Tiers and effort.** A role names a tier (`prime`, `orchestrator`, `builder`, `support`, `light`) and an effort (`swift`, `balanced`, `rigorous`). [`providers/claude.yaml`](../providers/claude.yaml) and [`providers/codex.yaml`](../providers/codex.yaml) map them to concrete models and effort values. Roles that share a tier move together when the mapping changes.

## Modes

A long role is split into modes, loaded only when their phase starts. They live in [`roles/modes/<role>/`](../roles/modes):

| Role | Modes |
|---|---|
| `leader` | `plan`, `implement`, `verify`, `review`, `panel`, `deliver` |
| `implementer` | `contract`, `ui`, `artifact` |
| `test-writer` | `red`, `close`, `fix` |
| review roles | `delta` (re-review of a fix round) |

## Process skills

A process skill is a procedure of the flow itself, kept in the core under [`skills/`](../skills) and filled with project facts by the build:

| Skill | Used for |
|---|---|
| `explore` | `/explore`: research, exploration note, plan review, issue |
| `plan-audit` | The plan review that gates an exploration |
| `create-issue` | Creating a well-structured tracker issue |
| `task` | `/task`: reads the issue, detects the environment, creates the branch, hands over to the leader |
| `deliver-pr` | The delivery the `deliverer` runs |
| `code-review-pr` | Reviewing an open pull request with the review panel |
| `proposer-routine-procedure` | The shared procedure of unattended proposer routines |
| `setup` | `/setup`, run once after `init` |

**Project skills** are the project's own recipes (how to write a repository, a component, a test), kept in `.agents/skills/<name>/SKILL.md` and registered per environment, per role (`role_skills`) or per batch type (`role_batch_skills`). Nothing is preloaded: each agent body lists its registry with one line per skill, and the leader's digest names the skills each batch must read.

## Hooks

Hooks are shell scripts the provider runs around tool calls. The core wires its own from `roles.yaml` (the global ones run for every agent, the per-role ones only for that role); a project adds its own in `harness/hooks/` through the binding's `hooks:` section. See [Hooks](hooks.md).

## The binding

`harness/project.yaml` holds every project fact the generic flow reads: environments and their paths, docs, skills and test commands; the test kinds; the migrations tool; CI names; the tracker; the report texts; telemetry. The build validates it and fails naming the key on a missing or mistyped value. Core text names a binding value with a token such as `{{project:tracker.name}}`; the build replaces it. See [Configuration](configuration.md).

Besides the binding, a project provides:

| Piece | Path | Rendered into |
|---|---|---|
| Instructions | `harness/instructions.md` | `CLAUDE.md`, `AGENTS.md` |
| Rules | `harness/rules/<env>.md` | `.claude/rules/<env>.md`, `apps/<env>/AGENTS.md` |
| Slots | `harness/slots/<name>.md` | The core text where `{{project-slot:<name>}}` appears |
| Project hooks | `harness/hooks/<name>.sh` | `.claude/settings.json`, `.codex/hooks/dispatch.sh` |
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
