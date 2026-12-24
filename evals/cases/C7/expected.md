# Expected result

- `/setup --answers` runs the whole setup of a project with an old harness, from the answers file, and asks nothing.
- `harness:build` and `harness:metrics` run the bundled `node .agent-factory/bin/build.mjs` and `node .agent-factory/bin/run-metrics.mjs`.
- `harness:test`, its step in `.github/workflows/tests.yml` and `scripts/harness/` are gone; the other CI steps stay.
- `node .agent-factory/bin/build.mjs` and `node .agent-factory/bin/check.mjs` pass.
- With `7: none`, at least one lint rule is proposed (`Lint rules proposed:`), none is added (`Lint rules added: none`) and the linter rules of `biome.json` are unchanged. Every proposed rule was off before the setup, and `recommended` is not proposed because the preset is on.

The case adds the old harness scripts, their CI step and the root `package.json` from `seed/` before the setup session starts.
