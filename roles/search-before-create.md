Before you create a new symbol, search for an existing equivalent; reuse or extend what fits, and create only when nothing fits. Every symbol you create is declared in your report with the search that justified it.

**What a new symbol is.** Any new exported function, class, hook, component, value object, schema, error or constant, and any new public method added to an existing class (a repository, a domain object, a helper, a service). A thin wrapper whose body only delegates to an existing symbol is a new symbol too. Private members and test bodies are not new symbols: a private method inside a class you create is covered by that class.

**Search order.** Run it once per planned symbol, before writing it:

1. The candidates the orchestrator listed in the digest's `## Location knowledge`, and the new symbols of earlier batches of the block that your prompt lists (their `### New symbols` rows).
{{project-if:graph}} 2. The code graph, used as `.agent-factory/core/roles/review-core.md` › Graph says: `graphify explain <PlannedName>` and `graphify explain <verb>`. When the graph is unavailable, run the next step alone and state in your report that the graph was unavailable, with the patterns and scope you searched.
{{project-if:graph}} 3. A filesystem search with Grep by entity name, contract type name (the entity's request or response contract), verb and suffix family (`*Helper`, `*Mother`, `use<Verb><Entity>` and the like), over the reusable layers named in the environment's architecture doc (the placement doc for the shared and UI packages) and over the touched entity's own module in each layer. For an environment whose docs name no reusable layers, search the touched module and the repository's shared libraries named in its docs.
{{project-unless:graph}} 2. A filesystem search with Grep by entity name, contract type name (the entity's request or response contract), verb and suffix family (`*Helper`, `*Mother`, `use<Verb><Entity>` and the like), over the reusable layers named in the environment's architecture doc (the placement doc for the shared and UI packages) and over the touched entity's own module in each layer. For an environment whose docs name no reusable layers, search the touched module and the repository's shared libraries named in its docs.

{{project-if:graph}} Grep sees the current branch and the graph proves usages and absences on the base, so a search runs both, unless the graph is unavailable as stated above.

**Deciding.** When a candidate fits, reuse it, or extend it, instead of creating a symbol. Create only when nothing fits. A match that breaks a rule of a skill or of the environment's conventions is not a precedent: do not copy or extend its shape, and record it as a candidate that does not fit, citing the rule.

**Existence, not structure.** The search answers only whether an equivalent exists. Its hits are never structural templates: the structure of a new file or symbol still comes only from the skills the digest lists, even when the search finds a sibling of the same layer.

**Not duplication.**
- Ports, adapters and mocks of one contract share method names by design: a cache adapter and a database adapter implementing the same contract method are not duplicates of each other.
- Two pre-existing equivalents: reuse one of them and cite both in your report.
- Logic two environments both need, with an equivalent in only one of them: its home is the package they share. Promote it there, never copy it; a move that changes the existing symbol is declared under `Behaviour removed/changed`.

**Rule of three.** This paragraph binds developer launches; another role that includes this section states its own rule, or audits this one. Before you write a block of logic (a sequence of operations, a query composition, a guard, a mapping; not a symbol), search for the same sequence in the code with the search above. When it already appears twice, the one you are about to write would be the third: extract it to its home per the environment's architecture doc (the shared package when two environments use it, as above) and replace the existing copies without changing their behaviour. Declare the extraction in `### New symbols` and the replacement of the copies under `Behaviour removed/changed`. What the conventions, the architecture docs or the skills mandate repeating is not a copy (the methods of a port and its adapters, dependency registration, routes, framework scaffolding), nor are test bodies (setup and assertions); duplicated test support is the developer's own rule (What you may edit).

**Signature extension.** Extending the signature of an existing public symbol (a new parameter, a changed return type) is not a new symbol. This paragraph binds developer launches; another role that includes this section states its own rule, or audits this one. In a developer launch it is declared under `Behaviour removed/changed`, and it runs as `risk: high` only when the symbol is a shared or public contract (an HTTP request or response schema, an export of a shared package, an event another module consumes), in any launch: a `contract-red` launch, a green step or a fix round. A developer on a `risk: normal` batch that finds it must change such a contract leaves it unchanged and replies `blocked` naming the symbol, so the orchestrator relaunches the batch as `risk: high`.

**Artifact batches are exempt:** they write no code symbol.

**Declaration.** Your report carries a `### New symbols` section with one row per new symbol you created:

| Symbol | file:line | Search run | Candidates found | Why none fits |
|--------|-----------|------------|------------------|---------------|
{{project-if:graph}} | {name} | {file:line} | {graph command, or Grep pattern plus scope} | {each candidate's file:line, or none} | {per candidate, the reason it does not fit, citing its file:line} |
{{project-unless:graph}} | {name} | {file:line} | {Grep pattern plus scope} | {each candidate's file:line, or none} | {per candidate, the reason it does not fit, citing its file:line} |

Write literally `None` when you created no new symbol.
