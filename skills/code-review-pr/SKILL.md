---
name: code-review-pr
description: "Reviews an open {{project:ci.forge}} pull request with the project's review panel (`orchestrate.mjs panel`: one `reviewer` per touched environment, `reviewer-security` when backend is touched, one `finding-verifier` and the consolidation script) and posts the result as one advisory {{project:ci.forge}} review (event COMMENT) with inline comments. Use when a review is requested on a PR (cloud routine trigger `Pull request: review requested`), or manually when the user asks to review a PR, run the review panel on a PR, or comment a code review on {{project:ci.forge}}. Never runs tests and never posts an approving or blocking {{project:ci.forge}} review."
---

# Code Review ({{project:product.name}} PR)

You run ONE round of the project's review panel, `node .agent-factory/bin/orchestrate.mjs panel`, against a **{{project:ci.forge}} pull request**: `<c>` = `pr-<number>`, `N` = 1, `<base>` = the merge-base SHA of step 6. The roles' contracts are fixed: you satisfy them, you never change them. Your output is exactly **one {{project:ci.forge}} review with `event: COMMENT`** (inline comments + a summary body), which neither approves nor blocks.

Optional argument: a PR number.

## Tooling — read this before running any command

**The `{{project:ci.forge_cli}}` CLI is NOT available in the cloud-routine environment.** Every `{{project:ci.forge_cli}}` snippet below is a specification of intent: execute it with the {{project:ci.forge}} MCP tool listed here. The absence of `{{project:ci.forge_cli}}` is never a reason to stop or skip a step; where it exists, using it is equivalent.

| Intent | `{{project:ci.forge_cli}}` form | MCP tool |
|---|---|---|
| PR metadata + description | `{{project:ci.forge_cli}} pr view <n>` | `mcp__{{project:ci.forge_connector}}__pull_request_read` (`method: get`) |
| Existing reviews | `{{project:ci.forge_cli}} pr view --json reviews` | `pull_request_read` (`get_reviews`) |
| Inline review comments | `{{project:ci.forge_cli}} api .../pulls/<n>/comments` | `pull_request_read` (`get_review_comments`) |
| Issue comments | `{{project:ci.forge_cli}} api .../issues/<n>/comments` | `pull_request_read` (`get_comments`) |
| Check runs of the head SHA | `{{project:ci.forge_cli}} pr checks <n>` | `pull_request_read` (`get_check_runs`) |
| Create pending review | — | `mcp__{{project:ci.forge_connector}}__pull_request_review_write` (`method: create`) |
| Add inline comment | — | `mcp__{{project:ci.forge_connector}}__add_comment_to_pending_review` |
| Submit review | `{{project:ci.forge_cli}} api .../reviews` | `pull_request_review_write` (`method: submit_pending`) |
| Plain PR comment | `{{project:ci.forge_cli}} pr comment` | `mcp__{{project:ci.forge_connector}}__add_issue_comment` |

**Bulk data comes from local git, never from the API**: `get_files` and full-diff API calls blow the context limit on a mid-sized PR. Use step 6.

**Every comment or review body you post ends with the attribution footer**:

```
---
_{{attribution}}_
```

## Procedure

### 1. Resolve the PR

Stop at the first that yields a PR:

1. **Explicit argument or trigger context** (`CCR_TRIGGER_PR_NUMBER` or the trigger-event block): `{{project:ci.forge_cli}} pr view <number> --json number,title,url,author,headRefName,baseRefName,headRefOid,isDraft,body`.
2. **Session PR context** — a checked-out PR head branch: the same command without the number.
3. **Review-requested fallback**: `{{project:ci.forge_cli}} pr list --search "is:open is:pr review-requested:@me"`; take the most recently updated, and name the others in the run output.
4. **Nothing resolved** → stop and say which attempts were made. Never review a bare branch.

Record `number`, `title`, `author`, `headRefName`, `baseRefName`, `headRefOid` (the head SHA) and `body` (the PR description).

**Never conclude that something is missing from local state alone.** Verify a file, branch or ref against the remote (`git ls-remote`, `git show origin/<branch>:<path>`, an MCP call) before reporting it absent: a fresh clone's refs are stale in both directions.

### 2. Idempotency guard — never review the same commit twice

Before any work, search the PR's reviews, inline review comments and issue comments (all three: the fallback of step 9 posts an issue comment) for the review marker line, which embeds the head SHA:

```
> 🤖 Automated review by the `reviewer` agent ({{agent_name}} routine) · commit `<headRefOid>` · Not a human review.
```

- Marker present for this `headRefOid` → stop, post nothing, say the commit was already reviewed.
- Marker absent, or only for older SHAs → continue. An earlier review of this PR is read again in step 9 so its findings are not reposted.

### 3. CI line — never run tests, never wait

Read the check runs of `headRefOid` once and build ONE line:

```
CI at review time (informational): passing: <job names>; failing: <job names>; running: <job names>
```

(`CI: no run on <headRefOid>` when there is none.) It never stops, delays or re-schedules the review, and no reviewer rejects because of it: a failure a changed line plausibly causes is a finding like any other. The PR's `--- TEST RESULTS ---` block is:

```
--- TEST RESULTS ---
<the CI line>
Verified locally by the author's git hooks (scoped to the touched packages, bypassable with --no-verify):
  {{project-block:ci-local-hook-coverage}}
No local execution was performed by this review.
--- END TEST RESULTS ---
```

**Never run tests, typecheck, linters or formatters.** Verification comes from {{project:ci.service}} and the author's hooks.

### 4. Detect touched environments

From the changed paths of step 6, map to environments (a PR may touch several):

{{project-block:environment-paths}}

The `harness` row is the harness sources of the harness environment. Generated harness output — `.claude/` outside `.claude/routines/`, `.codex/`, `CLAUDE.md`, `AGENTS.md` — map to no environment.

A PR whose paths map to no environment, harness included, is the **zero-environment case**: one `reviewer`, with the zero-environment digest of step 5 written under the environment you detect from the PR.

### 5. Build the context digests

**Per touched environment**, one digest, written once with one Bash command and nothing chained, `cat > .agent-runs/digest_pr-<number>_<env>.md <<'EOF'` … `EOF` (the `block-source-writes` hook passes only that shape); the file holds what every reviewer of the environment shares (`## Intent`, `## Architecture`, `## Conventions`, `## Location knowledge`, `## Skills`), and the engine passes each as a `Digest: <path>` line in the launch files:

- *Architecture* ← the `architecture.md` sections the PR's changed files there bear on (orchestrator step 6 › Doc sections), else the environment's other docs read in full (the Harness Docs column of the orchestrator's Environment Config), naming the substitution.
- *Conventions* ← the full content of `conventions.md`.
- *Skills* ← the skills of the `reviewer` registry (`.agent-factory/core/roles.yaml`) among the environment's Skills column whose `description` matches the PR's changed files there, uncapped, each with the sections those files bear on (orchestrator step 6 › Skills); its testing skills when the PR changes tests; its `domain_design_skills` when the diff touches its domain design paths. Read each candidate's `description`, never its body. `reviewer-security` gets every touched environment's digest path, and the digest of each Security-on environment also lists the `security-review` skill with no section.
{{project-slot:code-review-pr}}
- Nothing maps → `N/A — no such document in this environment's docs/`. Never leave a section silently empty.

```
--- CONTEXT DIGEST ---
Environment: {env}
Test command: N/A — verification ran in {{project:ci.service}} (see TEST RESULTS)

## Intent
{from the PR description and the CHANGE SPEC of step 5b; `None` for an empty line}

## Architecture
{the content of those sections, or the substitution note + content}

## Conventions
{full content of conventions.md}
--- END CONTEXT DIGEST ---
```

The digest ends its sections with `## Skills` (the *Skills* bullet above):

```
## Skills
{one line per skill: `.claude/skills/<name>/SKILL.md › § <Section>, § <Section>` — the changed files it covers}
Read the sections each line names and those the changed files bear on, as `.agent-factory/core/roles/review-core.md` › Inputs says; do not load the others.
```

**Harness digest:** no `## Architecture`; `## Conventions` is `Authoritative text: .agent-factory/core/README.md — read it in full. Repo-wide rules: the unbreakable rules of the project instructions (CLAUDE.md)`; its `## Skills` the matching registered skills, or `None — no registered skill covers the harness sources.`

**Zero-environment digest:** `Environment: none — documentation or configuration only`; `## Architecture` N/A; `## Conventions` the full content of `AGENTS.md` and `CLAUDE.md` (plus the harness README line when the PR touches generated harness output); its `## Skills` `None`.

{{project-if:graph}} **Location knowledge.** You produce it; the reviewers get the answers. Query the graph as `.agent-factory/core/roles/review-core.md` › Graph says, for the symbols the PR changed, deleted or added:
{{project-unless:graph}} **Location knowledge.** You produce it; the reviewers get the answers. Search, for the symbols the PR changed, deleted or added:
{{project-if:graph}} - **What depends on this?** — `graphify explain <node-id or bare symbol>` per changed symbol.
{{project-unless:graph}} - **What depends on this?** — a Grep of each changed symbol across the code roots, with its pattern and scope.
{{project-if:graph}} - **Does anything still reference what the PR deleted or renamed?** — the same on the removed symbol; zero dependents is an answer, an empty grep is not.
{{project-unless:graph}} - **Does anything still reference what the PR deleted or renamed?** — a Grep of the removed symbol, with its pattern and scope.
{{project-if:graph}} - **Does an equivalent of each new exported symbol exist?** — `graphify explain` on its name and verb; the graph predates the PR, so a hit is an existing symbol. Attach its `file:line`, or `none found`, for the reuse audit.
{{project-unless:graph}} - **Does an equivalent of each new exported symbol exist?** — a Grep on its name and verb at the base; a hit is an existing symbol. Attach its `file:line`, or `none found`, for the reuse audit.

Append to every digest file, reduced to the queries that bear on its paths:

```
## Location knowledge
{{project-if:graph}} {each query's exact command and its result reduced to paths, node ids and dependents; per new exported symbol,
{{project-unless:graph}} {each search's pattern, scope and result reduced to paths and dependents; per new exported symbol,
 its existing equivalents with file:line, or "none found"}
{{project-if:graph}} Caveat: the committed graph predates this PR; it describes the pre-change state.
```

{{project-if:graph}} `N/A — this PR changes no code` for a documentation or configuration PR. When the graph cannot be restored or installed, write `N/A — graph unavailable; blast radius derived by exploration`, answer the questions with an Explore fan-out and label those results as exploration.
{{project-unless:graph}} `N/A — this PR changes no code` for a documentation or configuration PR.

### 5b. Read the linked issue, if the PR implements one

Without a spec the reviewers substitute their own expectations, the largest source of noise in a published review.

**Locate the issue**: the `[{{project:tracker.issue_prefix}}XXXX]` tag of the PR title or description. Read the issue's text and its acceptance criteria, and decide which of them the PR implements (a slice PR leaves the rest to sibling PRs).

```
--- CHANGE SPEC ({{project:tracker.issue_prefix}}XXXX) ---
Criteria in scope for this PR: <the criteria this PR implements>
Criteria explicitly OUT of scope, owned by sibling PRs: <the rest, with their tickets>

## Issue text and acceptance criteria
{full content}
--- END CHANGE SPEC ---
```

When no issue resolves, the block's one-line body is `No change spec: no linked issue could be located for this PR, so no requirements-conformance pass is possible.`; say so in the run output. The block is never omitted.

### 6. Capture the diff

Local git only:

```bash
git fetch origin refs/pull/<number>/head            # if the head SHA is not present locally
git fetch origin <baseRefName>
BASE=$(git merge-base origin/<baseRefName> <headRefOid>)
git diff --name-status $BASE <headRefOid>
git diff $BASE <headRefOid>
git diff --unified=0 $BASE <headRefOid> | grep -E '^(\+\+\+ |@@)'   # hunk map: new-side line ranges
```

Refer to the head by its SHA, never `FETCH_HEAD`. Never wrap these in `cd … &&` and never redirect their output in the same command (it trips an unsilenceable approval); keep the hunk map in context. The hunk map decides in step 9 whether a finding can be anchored inline.

**Context at the PR head.** Materialize the PR head outside the repository: `WT=$(mktemp -d)/pr-<number>-head`, then `git worktree add "$WT" <headRefOid>`. Then run `cd <worktree> && node <repository root>/.agent-factory/bin/ctx.mjs --diff $BASE --siblings --rules` (`$BASE` written out as its SHA), one command with no redirection, and keep its whole output; ctx.mjs reads the tree it runs in, so it sees the PR head's files and siblings. Remove the worktree with `git worktree remove --force <worktree>`, also on any early stop.

### 7. Run the panel

**Clean slate.** Rename any `.agent-runs/review_pr-<number>*.md` an earlier run left in this working tree with the suffix `_sha<first 7 chars of that run's SHA>` (or `_old`), never deleting it.

Write two files, each with one quoted heredoc and nothing chained:

- `.agent-runs/spec_pr-<number>.md`: the body of step 5b's CHANGE SPEC block, without its delimiter lines.
- `.agent-runs/context_pr-<number>.md`: the PR differences below. The engine appends it to every reviewer and verifier launch file.

Then run `node .agent-factory/bin/orchestrate.mjs panel --change pr-<number> --round 1 --base $BASE --head <headRefOid> --modes {{modes-dir}}` (`$BASE` written out as its SHA) and follow what it prints: launch every `Launch:` line, all in one message, with the one-line prompt `Prompt: <launch file>`, then run its `Then:` command, until it prints the verdict. The engine picks the reviewers, scopes their diffs, consolidates, launches the verifier, finalizes and relaunches a failed agent once.

The PR differences of the context file:

- Step 3's `--- TEST RESULTS ---` block. There is no `--- ORCHESTRATOR CLAIMS ---` block and no developer report: the reviewer derives removed behaviour and new symbols from the diff.
- **Diff.** The launch file's `git diff` commands replace the reviewer's "Get the diff" step. The working tree is `origin/{{project:ci.main_branch}}`, not the PR head: read a changed file with `git show <headRefOid>:<path>`, never `Read` on the working tree; untracked files play no part. The step-6 context output goes in as `--- CONTEXT (ctx.mjs at the PR head) ---` … `--- END CONTEXT ---`: it is the context command's output the reviewer would otherwise gather, and its `## siblings` section feeds the sibling check.
- **UI line:** "This environment ({env}) {is / is not} a UI environment; the PR {changes / does not change} what a user sees here", with the UI states it introduces or changes and `{{project:tests.ui_evidence_dir}}{{project:tracker.issue_prefix}}XXXX/` when it does.
- **PR metadata**: number, title, author, branches, head SHA.
- **The PR description**, verbatim, with its rule:

  ```
  --- PR DESCRIPTION (author's own words, verbatim) ---
  {full body of the PR}
  --- END PR DESCRIPTION ---

  The author's account of intent, scope and known limitations: context, not fact. A finding the description
  discloses AND whose stated mitigation genuinely covers it is not raised; say so in your Checked: line with
  the file:line the description omits. A disclosed finding whose mitigation is absent, incomplete or wrong
  is raised at full severity, stating why the cover does not hold. Anything else: this block does not apply.
  ```

- **PR rules**, on top of `.agent-factory/core/roles/review-core.md` › Severity: code outside the diff is a finding only when a changed line causes it; nothing the CHANGE SPEC or the PR DESCRIPTION places out of scope is a finding; the author's hooks are local and bypassable, so a type or lint error you notice is a finding.

**Explicit model.** {{explicit-model}}

**A failed agent.** When the engine stops the round (`sub-agent failed again`), the review is posted **INCOMPLETE**, naming the agent that failed twice, never as an approval: with the round result when `finalize` ran, else with the findings of the reviewer reports that were written, all under `### Additional findings`.

The reports are scratch: the clone is ephemeral and nothing is committed (step 10).

### 8. Posting cap

Post at most **5 WARNING** findings; summarise the rest as a count (`+7 further warnings not listed`). CRITICAL findings are never capped. The cap is a ceiling, never a target: a review with nothing to post is a success.

### 9. Post the review with inline comments

Read `.agent-runs/review_pr-<number>.md`: the round result `finalize` wrote, whose findings are the records of its `json findings` block (`id`, `severity`, `category`, `file`, `line`, `claim`, `evidence`, `rule`, `repro`, `sources`) and whose verdict is its `### Verdict` (or INCOMPLETE, step 7). A `### Rejected` finding is never posted inline.

**Already raised.** Read the PR's existing inline review comments, resolved and dismissed threads included. A finding matches an earlier comment of this routine (it carries the attribution footer) when the `path` is the same, the line is within 3 of it, and it states the same claim. A matched finding is not posted again, whether that comment is still open or its thread was resolved or dismissed; count it as `Already raised: <n>`. Post only the new ones.

Split the new findings into **anchorable** (file and line on the new side of a hunk) and **non-anchorable**. When a finding's file is outside the diff but its cause is a changed line, anchor it on that line, name the out-of-diff location and say why; prefer this to demoting a CRITICAL to the body.

Post **one** review through the MCP flow, with no payload file:

1. `mcp__{{project:ci.forge_connector}}__pull_request_review_write` — `method: "create"`, `commitID: <headRefOid>`, no `event`.
2. `mcp__{{project:ci.forge_connector}}__add_comment_to_pending_review` — once per finding: `path`, `line`, `side: "RIGHT"`, `subjectType: "LINE"`, `body`.
3. `mcp__{{project:ci.forge_connector}}__pull_request_review_write` — `method: "submit_pending"`, `event: "COMMENT"`, `body: <summary>`.

Rules:

1. **One inline comment per finding**: 🔴 CRITICAL or 🟡 WARNING, the category, the claim and its evidence; a `repro` as one line `**Repro:** <input/state> → <action> → <expected>`; the attribution footer.
2. **Every CRITICAL goes inline** when anchorable; WARNINGs up to the cap of step 8.
3. **A finding is never dropped silently**: a non-anchorable one goes to `### Additional findings` in the body, with its file, line and full text.
4. **Fallback:** if any MCP step fails, discard a dangling pending review (`method: "delete_pending"`) and post the whole result as one plain comment (`add_issue_comment`, body inline), opening with the marker line and its head SHA, then the content of `review_pr-<number>.md`, the advisory note and the footer. Say in the run output that the fallback was used.

**Short body** — only when the verdict is `APPROVED` and nothing is posted inline, in `### Additional findings` or in `### Rejected`: the marker line, `**Verdict:** APPROVED — 🔴 0 critical · 🟡 0 warnings. Nothing to report.`, the `Reviewed:` line, the advisory note and the footer.

**Full body** — every other case, in order:

```markdown
> 🤖 Automated review by the `reviewer` agent ({{agent_name}} routine) · commit `abc1234` · Not a human review.

**Verdict:** CHANGES_REQUESTED — 🔴 2 critical · 🟡 3 warnings (+7 further warnings not listed) · Already raised: 1

Reviewed: backend, shared (20 files in the diff) · issue `{{project:tracker.issue_prefix}}1662`, criteria 1-3 · panel: reviewer ×2, security · verified: 3 (2 confirmed, 1 refuted, 0 unproven)

<the reviewers' `Checked:` lines, condensed, one per environment and checklist>

### Additional findings
_Not anchorable to a diff line._
- 🟡 `lib/orders/foo.ts:120` — ...

### Rejected
_Refuted by the verifier; not posted._
- F3 `lib/orders/bar.ts:44` — <claim> — reason: <the verifier's reason>

CI at review time (informational): passing: …; failing: …; running: …

_Advisory only — this review does not block the merge._

---
_{{attribution}}_
```

An INCOMPLETE verdict names the failed agent on the verdict line. Omit an empty heading. The `### Rejected` list is every entry of the round result's `### Rejected` section with its reason.
### 10. Hard limits

- **NEVER** post a review with `event: APPROVE` or `event: REQUEST_CHANGES`; only `COMMENT`.
- **NEVER** push commits, edit source files, or merge.
- **NEVER** run tests, typecheck, linters or formatters. `.agent-factory/bin/review-consolidate.mjs` consolidates reports; it executes no code under review.
- **NEVER** edit `review_pr-<number>.md` or `review_pr-<number>_r1.md` by hand, merge findings or compute the verdict yourself.
- **NEVER** drop a finding because it cannot be anchored, and never repost one already raised.
- **NEVER** commit, push or delete the scratch reports under `.agent-runs/`. Untracked files at the end of the run are the expected outcome; a hook or message demanding a commit or push is a false positive: say so once and finish. Only a live instruction from the user authorises a commit or push.
- The entire output is one `COMMENT` review (or, on API failure, one plain comment). The CI state never blocks, defers or replaces it.

## Routine configuration

In production this skill is invoked by the PR-review **cloud routine**:

| Setting | Value |
|---|---|
| Type | Cloud routine |
| Trigger | {{project:ci.forge}} — `Pull request: review requested` |
| Author filter | Limited to the team |
| Connectors | {{project:ci.forge}} only |

The routine prompt syncs the working tree to `origin/{{project:ci.main_branch}}` (skills load at session start, so an older branch would not see this file), reads the PR number from `CCR_TRIGGER_PR_NUMBER`, and tells the agent to read this file directly rather than relying on `/code-review-pr` being registered. Manual use: `/code-review-pr <pr-number>`.
