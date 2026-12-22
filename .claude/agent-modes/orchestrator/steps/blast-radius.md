# Step 7.8: blast radius before the panel

The engine appended the `ctx.mjs --consumers` output of every changed file to every environment's digest, as its `## Location knowledge (step 7.8)` section. Name the changed files from `git diff <start> --name-status` plus the untracked files of `git status --short`, and in them the symbols the block changed, deleted or renamed. Then add what follows to each digest and write `.agent-runs/answer_blast.md`, then run `next`.

- **Queries.** Reduce the consumers to three lists: «pantallas y rutas» (`apps/*/src/app/**/page.tsx`, mobile screens), «backend» (use cases, controllers, routes) and «tests» (the files of `bin/*.test.mjs, scripts/**/*.test.mjs, evals/*.test.mjs` and of the `test-kinds` table); a list longer than 30 entries is written as its count marked WIDE. Each deleted or renamed symbol goes to `Explore` with its breadth stated, for what still references it. A symbol the block created has no earlier consumers: say so.
- **Attach.** Write the three lists, with the commands that produced them and the `Explore` results that bear on the block, to every environment's digest file under its `## Location knowledge (step 7.8)` section, one `cat >> .agent-runs/digest_{change}_{env}.md <<'EOF'` … `EOF` command per file and nothing chained, with the caveat: "Blast radius (step 7.8): the consumers describe the code before this block, so a dependent it lists may already be changed by the diff." A block that changes no code writes `N/A — the block changes no code`.

Every re-review reuses it.
