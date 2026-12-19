## Summary

<!-- What changes and why. Link the issue if there is one. -->

## Type of change

- [ ] `fix` — a bug fix (patch release)
- [ ] `feat` — a new capability (minor release)
- [ ] Breaking change — projects must change their binding, layout or CLI usage (`!` or `BREAKING CHANGE:` footer, major release)
- [ ] `docs`, `test`, `ci`, `chore` or `refactor` — no release

## Checklist

- [ ] The pull request title follows Conventional Commits
- [ ] `node bin/agent-factory.mjs update --from .`, `node .agent-factory/bin/build.mjs` and `node .agent-factory/bin/check.mjs` ran, and the regenerated files are committed
- [ ] `pnpm test` passes
- [ ] `pnpm fixture:build` passes
- [ ] The core stays generic (no project names, paths or toolchain commands in roles, process skills or providers)
- [ ] Docs updated (README, `docs/`) when behaviour or configuration changed; README section titles cited by the core are unchanged

## Evals expectation

<!-- Evals expect: tokens lower, cost lower, quality same -->

Fill it (uncomment the line) for harness changes evaluated with the `run-evals` label.

## How it was verified

<!-- Commands run and their results. -->
