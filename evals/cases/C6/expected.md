# Expected result

- `/setup --answers` runs the whole setup of a project with no harness, from the answers file, and asks nothing.
- `harness/project.yaml` has one environment per app and package of the fixture, each with its test command, and the tracker `Task files`.
- `node .agent-factory/bin/build.mjs` and `node .agent-factory/bin/check.mjs` pass.
- `.agent-runs/setup-result.md` exists, holds no `missing answer` or `stopped:` line and lists no leftover.
- With `7: all`, at least one lint rule is proposed and every proposed one is added to `biome.json`, the result file names them in `Lint rules proposed:` and `Lint rules added:`, and the linter passes on the code.
- With `8: a`, an environment has `security_review: true`, `.agents/skills/security-review/SKILL.md` exists and it is registered in `role_skills.reviewer-security` and in that environment's `skills`, so `check` prints no notice about it.
- With `10: b`, the UI environment with no evidence spec (the web app) has `ui.captures: false`, and the storefront keeps its captures kind without being asked.

The case removes the fixture's harness and generated agent files before the setup session starts.
