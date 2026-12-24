---
name: explore-implement
description: >
  One command from an idea, or an epic, to its pull requests: explores, asks once before creating the {{project:tracker.name}} issues, then implements every subtask in order.
  Trigger: When user says "/explore-implement <idea | epic id> [--no-pr]".
---

# Explore and Implement

You chain the skills `explore`, `create-issue` and `task`. Read each at `{{skills-dir}}/<name>/SKILL.md` when you reach it and follow it whole: this file states only what differs. The current session is the orchestrator throughout.

## Input

`<idea | epic id> [--no-pr]`. An issue id (`{{project:tracker.issue_prefix}}XXX`) with child issues goes to The loop; one with none runs `task <ID>`; anything else is an idea. `--no-pr` goes on every `task` call of this command: it is the user's choice per call, never persisted. Without it every issue delivers its own pull request.

## With an idea

Follow `explore` whole, with these differences:

- **Ordered groups.** Groups may depend on each other. The note's frontmatter carries `groups: ordered`, and each group of its `## Plan` carries `Depends on: <n | none>` in place of `Independent because:`, naming at most one blocker, numbered before it, with no cycle. With a design's base group (`explore` › Gate Before Issue › Design groups), it stays the screen groups' only blocker: each of them says `Depends on: none`.
- **Phases question.** It replaces the vertical split offer of `explore`, and is asked before the plan review: when the plan is size L or has several groups, ask whether to do it in phases, an epic with at most 4 ordered subtasks. On yes, cut the plan into those groups in the same note, recording anything beyond them under `## Out of Scope`. On no, the plan is one group and becomes one issue.
- **One confirmation.** The last line of the readiness summary asks instead whether to create the {{project:tracker.name}} issue (or the epic with its subtasks) and implement it, naming both actions. Only an explicit yes goes on: nothing reaches the tracker without it, and the ban of `explore` on implementing ends with it.

After the yes, run `create-issue` without its own question, then ask nothing more: one issue runs `task <ID>`, an epic starts The loop.

## The loop

A run's record is `.agent-runs/metrics_none.md` when its `issue` line names that issue, and `.agent-runs/done/<id>/metrics_none.md` otherwise. A subtask is **finished** when its record has an `end` line and, in a delivering run where its branch has commits since the record's `harnessVersion`, also `deliver end`; with `--no-pr`, or when it stopped before implementing, `end` is enough. A finished subtask is never taken again, whatever its tracker state. With no record the tracker state decides: {{project:tracker.states.in_review}}, {{project:tracker.states.done}} and {{project:tracker.states.canceled}} are finished.

1. **Commits of the call.** Before the first checkout, record the session-start commit (`task` › Step 3.5, item 3). With `--no-pr`, also record the call commit, printed as `Call commit: <sha>` and reused for the whole conversation: in a new session, the `harnessVersion` of an independent subtask's record, and `git rev-parse HEAD` when none has one.
2. **Subtasks.** Read them with `{{project:tracker.children}}` and each one's state and relations with `{{project:tracker.read}}`, and drop the finished ones. A subtask with two blockers inside the epic stops the command: say so and point to `/task <epic>`. A design's base issue (a blocker outside the epic that its screen subtasks share) is taken first, as one more subtask of this list, and is the blocker of each of them.
3. **Pick one.** Walk the subtasks, started and pending alike, in dependency order. One is eligible when it has no blocker, or its blocker is finished, did not end `early` (the last `end` line of its record is `end early`) and was not left out; one whose blocker ended `early` or was left out is left out. Among the eligible ones, take one already started ({{project:tracker.states.in_progress}}, or with a record) before a pending one. With a record, check out its branch and run `node .agent-factory/bin/run-state.mjs restore <id>` when the current record is not that issue's. When the last `base` line of that record is not `{{project:ci.base_branch}}` and the blocker's pull request has merged, first run the branch sync of `deliver-pr` › Review comments in later turns, item 4, without going on to its step 6. Then go on with `node .agent-factory/bin/orchestrate.mjs next --modes {{modes-dir}}` (plus `--no-pr`); one whose record has `end` but not `deliver end` only needs its delivery. With no record, continue at item 4.
4. **Base.** An independent subtask: `{{project:ci.base_branch}}`. A dependent one: `{{project:ci.base_branch}}` when its blocker's pull request already merged; else the `branch` line of the blocker's record; else the head branch of its open pull request; with none of them it is left out.
5. **Leftovers.** Before leaving the branch of a subtask that ended `early`, commit on it, staged by path, the files it left uncommitted, with a conventional message naming that subtask. Never stage `.agent-runs/`.
6. **Check out and run.** Check out detached, so each subtask pushes its own task branch: a subtask already started whose branch exists, locally or on origin, gets that branch instead; an independent one with `--no-pr`, the call commit (its base stays `{{project:ci.base_branch}}`); otherwise `origin/<base>` after `git fetch --no-tags origin <base>`, or the local branch `<base>` when origin lacks it. Then run `task <id>` with the lines `Base: <base>`, `Epic: <epic id>` and `Session start: <sha>`.
7. **Next.** The run's `done` step prints `Next: /explore-implement <epic>`: go on from item 2 with no question.

An event of an earlier subtask's pull request waits as `{{modes-dir}}/orchestrator/steps/pr-events.md` says.

When no subtask is left to take, print one line per subtask: its pull request (its branch with `--no-pr`), draft or ready, and its Doubts, or why it was left out.
