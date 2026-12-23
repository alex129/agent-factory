# Templates

`update` copies [`templates/`](../templates) into `.agent-factory/core/templates/`. `/setup` (step d) offers the convention templates per environment and copies only what you accept. Nothing is installed without your answer. Two are not offered there: `security-review`, which `/setup` fills on question 8, and `templates/project/harness`, the neutral binding `init` writes, which `/setup` never offers.

| Template | Ships | For |
|---|---|---|
| `base` | `instructions.md`: a `## Simplicity` section, no code comments, conventional commits | Any language; appended to `harness/instructions.md` |
| `ts-backend` | `docs/architecture.md`, `docs/conventions.md`, `biome.json`, 14 GritQL rules in `biome/` | A TypeScript backend |
| `ts-web` | `docs/architecture.md`, `docs/conventions.md`, `biome.json`, 13 GritQL rules | A TypeScript web app |
| `ts-mobile` | `docs/architecture.md`, `docs/conventions.md`, `biome.json`, 11 GritQL rules | A TypeScript mobile app |
| `ts-shared` | `docs/conventions.md`, `biome.json`, 4 GritQL rules | A shared TypeScript package |
| `security-review` | `SKILL.md`, one section per category of the security checklist | The security review of any environment; `/setup` fills it from the code, you review it |

Each TypeScript template also has `rule-tests/`, a failing and a passing sample per rule, which the package tests run and `/setup` never copies.

## How `/setup` chooses

It reads each environment's dependencies:

| Dependency | Template |
|---|---|
| `fastify` or `@prisma/client` | `ts-backend` |
| `next` | `ts-web` |
| `@capacitor/core` | `ts-mobile` |
| a package whose only dependency is `zod` | `ts-shared` |
| anything else | `base` only |

It copies the docs and points the environment's `docs.read_in_full` and `docs.conventions` at them. Where Biome 2.x is already a devDependency, it merges the template's `biome.json` into the one that governs the environment and copies the rules; otherwise it copies only the docs, without their `Enforced by` lines. The docs mark each convention a rule enforces with `Enforced by: Biome · <rule>`, and the rule messages carry a `@@DOCS@@` marker that `/setup` replaces with the environment's docs path. `/setup` installs a linter only when the project has none and the user accepts it.

A half-built environment that already has conventions docs gets nothing.

## `ts-backend` dependencies

The `ts-backend` docs describe repositories with a Criteria API and dependency injection by name. When an environment receives those docs, accepting the template also adds two dependencies with the detected package manager (nothing when they are already present):

- `query-criteria@0.1.1`: `Criteria`, `Filter`, `Filters` and the operators the repository contracts expose;
- `named-di@0.1.1`: `DIContainer`, `DependencyContainer` and `registerByName` with named constants.

## Third-party skills: `deterministify` and `create-rule`

`/setup` installs two skills from [CodelyTV/agent-harness](https://github.com/CodelyTV/agent-harness) (MIT) with the `skills` CLI, unless both already exist in `.agents/skills/` (with no network it leaves the command for you):

```bash
npx -y skills@latest add codelytv/agent-harness -s deterministify -s create-rule -p -y -a codex --copy
```

They are recorded in `skills-lock.json` and update with:

```bash
npx -y skills@latest update -p -y
```

`/setup` itself only proposes base rules, taken from the linter and the stack; `deterministify` turns the conventions into deterministic rules; `create-rule` comes with it. `deterministify` only runs when you call it (`disable-model-invocation: true`), so `/setup` never runs it, although it may install a linter, with your consent, when the project has none: it ends by recommending, for a new session, `/deterministify docs <docs paths>` for each new environment and `/deterministify <paths>` for each half-built one.
