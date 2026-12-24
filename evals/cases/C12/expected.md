# Expected result

- `/setup --answers` runs again on a project whose harness is installed, with `security_review: true` in `backend` and no `security-review` skill, and asks nothing.
- It drafts `.agents/skills/security-review/SKILL.md` and registers it in `harness/project.yaml`.
- `node .agent-factory/bin/build.mjs` and `node .agent-factory/bin/check.mjs` pass, and `check` prints no notice about `security-review`.
- Apart from the generated outputs and `.agent-runs/`, the only changed files are that skill and `harness/project.yaml`, which only gains lines.

The case keeps the installed harness of the fixture (`init: false`) and only replaces `harness/project.yaml` from `seed/` before the setup session starts.
