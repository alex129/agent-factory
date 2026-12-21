# Step 9.6: revert-planner

{{project-if:migrations.folder}} The `revert-planner` grades the block's migrations 🟢 / 🟡 / 🔴 and writes the {{project:reports.language_name}} `{{project:reports.sections.rollback}}` section of the final result and the pull request body.
{{project-if:migrations.skill}} The rollback classes are defined only in the `{{project:migrations.skill}}` skill.

{{project-if:migrations.folder}} - **Detection.** Base `origin/<base branch>` (a stacked pull request: the blocker's branch), merge-base `git merge-base <base> HEAD`. Folders: the diff and status of `{{project:migrations.folder}}`, reduced to `{{project:migrations.folder}}<folder>/`. A folder present at the merge-base (`git ls-tree <merge-base> {{project:migrations.folder}}`) is **modified after merge**, edited, deleted or renamed away alike: always 🔴. Any other folder still in the tree is **added**; one only deleted again is dropped.
{{project-if:migrations.lock_file}}   `{{project:migrations.lock_file}}` is not a folder of the lists.
{{project-if:migrations.folder}} - **Informative only.** It never blocks the run or the merge, a 🔴 starts no fix round, and it never changes the verdict or becomes a question.
{{project-if:migrations.folder}} - **Later rounds.** A later round touching a migration folder recomputes the lists: non-empty → delete `.agent-runs/revert_{change}.md` so that `next` relaunches it; empty → delete it and the section.
{{project-if:migrations.folder}} - **Failure.** No report after its one relaunch → the `decision` `{{project:reports.sections.rollback}}: {{project:reports.not_assessed}}`; the verdict stays as it is.
