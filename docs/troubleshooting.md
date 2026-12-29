# Troubleshooting and FAQ

## Build and check errors

| Message | Cause | Fix |
|---|---|---|
| `harness:check found drift between harness/ source and generated files: - differs: <file>` | A generated file was edited by hand, or a source changed without a build | Move the change to its source (see the reference's [Source vs generated](reference.md#source-vs-generated)), run `node .agent-factory/bin/build.mjs` and commit the regenerated files |
| `harness:check found .agent-factory/ out of step with .agent-factory/core.sha256` | A file under `.agent-factory/core/` or `.agent-factory/bin/` was edited, added or removed | Re-run `npx github:alex129/agent-factory update <tag>` with the installed tag; to change the core, contribute to this repository |
| `harness/project.yaml: <key> is missing` | A required binding key is absent | Add it; see [Configuration](configuration.md) |
| `harness/project.yaml: <key> is not a known key` | A typo or an unknown key inside `tests` or an `environments[]` item, which are strict. A renamed or removed key names its replacement (`scoped_checks` is renamed to `checks`; `ui.evidence`, `tests.red` and `tests.close` are removed in favour of `environments[].tests`) | Fix or remove the key, or use the replacement the message names. The validator lists every problem at once, one per line |
| `harness/project.yaml: <key> must be <type>` | A value of the wrong type | Use the type the [Configuration](configuration.md) tables give |
| `harness/project.yaml: <key> must be a literal value, not a {{project:…}} reference` | A reference in a literal-only key (`environments[].id`, `label`, `tasks_rank`, `paths`, `telemetry.*`) | Write the value itself |
| `<file>: cannot resolve {{project:<key>}}: add <key> to harness/project.yaml, or guard the line with {{project-if:<key>}}` | Core text or a project source names a binding key your binding lacks, outside a `{{project-if:<key>}}` guard. `init`, `build` and `check` stop with this message before the build | Add the key to `harness/project.yaml` (the reference binding `evals/fixture/harness/project.yaml` in this repository carries every key the core reads), or guard the line with `{{project-if:<key>}}` in your own source. `update` keeps a binding that is valid in shape, so it stops with this message until the key is added |
| `<file>: {{project:<key>}} is none here: guard the line with {{project-if:<key>}}` | A project source (instructions, rules, slot or skill) holds an unguarded `{{project:<key>}}` token and the key is `none` in the binding | Put `{{project-if:<key>}} ` at the start of the line, or give the key a real value. The `none` string counts as empty for `project-if` and `project-unless` |
| `… unresolved token(s) {{…}}` | A source still contains a token after rendering | Fix the token name in the source the message names |
| `… names batch "<batch>", which role "<role>" does not declare in its batch_skills` | `role_batch_skills` lacks a batch type the core uses | Add the role and batch with a list (empty is fine), as the template does |
| `ENOENT … harness/rules/<env>.md` | An environment has `rules_app` set to a rank but no rules file | Write `harness/rules/<env>.md`, or set `rules_app: false` |
| `skill descriptions YAML truncates` | A plain YAML `description:` contains ` #` | Quote the description |
| `<env>: security_review is true but no security-review skill is registered`, or `… but .agents/skills/security-review/SKILL.md does not exist` | The environment has the security review on and the project's `security-review` skill is not registered or does not exist; without the file `reviewer-security` blocks. `update` ends with the same error | Fix it by hand: create `.agents/skills/security-review/SKILL.md` from `.agent-factory/core/templates/security-review/SKILL.md` (or rename your security skill to `security-review`), list it in `role_skills.reviewer-security` and in the environment's `skills`, or set `security_review: false`; then run the build |
| `harness:check notice -> <config file> does not exclude .agent-factory`, or Biome's «Found a nested root configuration» | The root Biome config includes `.agent-factory/`, and Biome 2.x stops on the templates in it. The notice never fails the check | Add `"!.agent-factory"` as the last entry of `files.includes`; with no `files.includes`, add `"files": { "includes": ["**", "!.agent-factory"] }` |
| `agent-factory: unknown command <x>` | A command other than `init`, `update`, `build`, `check` | See [CLI](cli.md) |

## Run engine refusals

| Message | Meaning | Fix |
|---|---|---|
| `.agent-runs/digest_none_<env>.md: it has a ## Design reference section, but no entry of that environment has "ui": true with a .png in …` | The digest of a UI environment says there is a design, but no plan entry of that environment has `"ui": true`, or the design pack index names no `.png` | Build the design pack and set `"ui": true` as `steps/design.md` says, or remove the section from the digest when the issue has no design |

## Hook messages

| Message | Meaning |
|---|---|
| `Blocked: <hook> could not inspect the call: …` | The hook crashed or read a payload it could not parse and refuses the call rather than guess |
| A hook error with exit code 127, and the call goes through | `node` is not on the provider's `PATH`, so no core hook can run and none blocks. Install it or fix the `PATH` |
| `Blocked: this agent must not write to source directories. Delegate to developer.` | `block-source-writes`: an orchestrator or read-only role tried to write a code root (the orchestrator's fence applies only to the orchestrator's own calls, not to its sub-agents) |
| `Blocked: this role may write only under .agent-runs/` | `block-non-progress-writes` |
| `Blocked: verification commands belong to the verify-runner, not this agent.` | `block-verification` |
| `Blocked: this is not a scoped run; …` | `block-unscoped-runs`: the developer ran a verification command outside the allowed scoped shapes |
| `Blocked: the file is listed in a red lock file…` / ``a red lock file is written only by orchestrate.mjs…`` | `block-test-writes`: during the `cycle` launch the developer wrote, deleted or moved a red test file that `.agent-runs/red-lock_<env>.md` lists, or touched a lock file. Do not edit the red test: report it under `Disputed tests` and the orchestrator decides (an upheld dispute removes it from the lock). With no lock file the hook never blocks; a red lock is written only by the `red` op. `the issue gives this test as the rule…` names a file of the plan's `protectedTests`, locked for the whole run: put new cases in another test file. A stale lock left after a stopped run is deleted by the orchestrator (`rm -f .agent-runs/red-lock_<env>.md`) |
| `Blocked: an implementation never changes the project conventions without a grant…` | `block-convention-writes`: the developer wrote to a conventions doc, a linter config of `ci.lint_config` or a project skill the run record's `conventions` line does not list. Keep the code on the convention, or add a line `Convention changes: <path>[, <path>]` to the issue and run it again, or have someone with write permission in the repository answer the pull request's Follow-up with «do it in this pull request». The sibling messages `generated copies and the project binding are never written…` (a generated copy or `harness/project.yaml`: change its source and rebuild) and `only the orchestrator, the red op of orchestrate.mjs and the reply op of run-state.mjs write the run record…` (the run record, a `run-state.mjs` subcommand other than `reply`, which every role may run, or an `orchestrate.mjs` subcommand other than `red`) are never granted by an issue or a pull request answer (only the `/setup` run record grants a generated path) |
| `Blocked: no run record for this branch…` | `require-run-record`: the developer tried to write code with no `.agent-runs/metrics_none.md` of the current branch. The orchestrator runs `run-state.mjs init` and relaunches the launch |
| `cd-with-redirection: …` | `danger-guard`: drop the `cd` and use absolute paths, `git -C`, `pnpm --dir` or `npm --prefix` |
| `recursive-delete-unprovable: …` | `danger-guard`: write the literal path instead of a variable |

[Hooks](hooks.md) explains every rule.

## FAQ

**Do I need both Claude Code and Codex?**
No. The build always generates both sets of files; use either provider.

**Can I edit `CLAUDE.md`, `AGENTS.md` or anything under `.claude/` or `.codex/`?**
No: they are generated. Edit `harness/instructions.md`, `harness/rules/`, `.agents/skills/` or the binding and rebuild. `check` fails on any hand edit.

**Can I change a role's model?**
Models come from the tiers in `.agent-factory/core/providers/*.yaml`, which is core: a change there is overwritten by the next `update` and fails `check` until then. Change it in this repository.

**My binding names `implementer` or `test-writer` in `role_skills`, `role_batch_skills` or `hooks.roles`.**
Those roles are now the single `developer`. `update` moves each key to `developer`, merging the lists without duplicates (per batch type in `role_batch_skills`) and printing `moved <section>.<old> -> <section>.developer`; run it and commit the binding.

**`update` printed «to decide».**
The migration changed the binding and left one decision to you: a removed key with no automatic replacement (`tests.red`, `tests.close`, a removed `tests.verification.*` run, `ui.evidence`: declare the runs in the environment's `tests` or `checks`; `ci.names.publish_ui_evidence` and `ci.ui_evidence.burn_in_artifact`: the delivery publishes the captures itself, so delete your own publish job and cleanup workflow, or keep publication off with `ci.ui_evidence.branch: none`), or, when `reports.language` is not `en`, a `reports` text added or updated in English that you translate. Edit `harness/project.yaml`, then commit.

**The orchestrator stopped continuing a developer and launched a new one.**
The context cap: in fix rounds a developer is continued only while `run-metrics.mjs context` reports at most 350,000 tokens (`overThreshold: false`); above that the orchestrator launches a fresh developer of the same environment with a handover, and a resumed `cycle` starts at the step its reports and the lock file name.

**Where do the agents write their reports?**
Under `.agent-runs/` in the project. Those are working files; the agents never commit them.

**`npx github:alex129/agent-factory` fails to fetch, or prints `cannot read release tags`.**
`npx` and `git ls-remote` use your git credentials: check that your account can read the repository over https and that the tag exists on the [releases page](https://github.com/alex129/agent-factory/releases). With SSH only, pass the tag (`update <tag>`). The command then downloads the asset `agent-factory.tgz` of that release over https from GitHub: check that the release has the asset and that the download is reachable. npm 12 refuses git dependencies by default: run `npx --allow-git=all github:alex129/agent-factory <command>`.

**What does `init` do to my existing `CLAUDE.md` and `.claude/`?**
It copies them to `.agent-factory/previous/` (git-ignored) before writing its own, together with an existing `harness/`, valid or not, set aside untouched (only `update` migrates a binding), so `/setup` can read what you had; it prints one `<path> -> .agent-factory/previous/<path>` line for each path it sets aside. Whatever the binding, `init` and `update` also set aside the project skills in `.agents/skills/` and the project hooks in `harness/hooks/` named like a core skill or hook into `.agent-factory/previous/`, and remove a moved hook from the `hooks` declarations of `harness/project.yaml` (printing `harness/project.yaml: removed hook <name>`).

**How do I go back to a previous version?**
Run `update <older tag>` and commit; the core and the outputs are regenerated from that version.
