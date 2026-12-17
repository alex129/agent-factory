# Expected result

- `/setup --answers` runs the whole setup of a project with no harness, from the answers file, and asks nothing.
- `harness/project.yaml` has one environment per app and package of the fixture, each with its test command, and the tracker `Task files`.
- `node .agent-factory/bin/build.mjs` and `node .agent-factory/bin/check.mjs` pass.
- `.agent-runs/setup-result.md` exists, holds no `missing answer` or `stopped:` line and lists no leftover.

The case removes the fixture's harness and generated agent files before the setup session starts.
