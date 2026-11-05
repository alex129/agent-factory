Before you create a new symbol, search for an existing equivalent; reuse or extend what fits, and create only when nothing fits. Every symbol you create is declared in your report with the search that justified it.

**What a new symbol is.** Any new exported function, class, hook, component, value object, schema, error or constant, and any new public method added to an existing class (a repository, a domain object, a helper, a service). A thin wrapper whose body only delegates to an existing symbol is a new symbol too. Private members and test bodies are not new symbols: a private method inside a class you create is covered by that class.

**Search order.** Run it once per planned symbol, before writing it:

1. The candidates the leader listed in the digest's `## Location knowledge`, including the new symbols of earlier batches of the block.
2. The code graph: `{{project:graph.unpack}}` once, then `graphify explain <PlannedName>` and `graphify explain <verb>` (a bare name lists every candidate id; pick one and query it again). Use only `graphify explain` and `graphify path`, never `graphify query`. When `graphify` is not on PATH, install it with the pinned command the project instructions give; when that install fails, run the next step alone and state in your report that the graph was unavailable, with the patterns and scope you searched.
3. A filesystem search with Grep by entity name, contract type name (the entity's request or response contract), verb and suffix family (`*Helper`, `*Mother`, `use<Verb><Entity>` and the like), over the reusable layers named in the environment's architecture doc (the placement doc for the shared and UI packages) and over the touched entity's own module in each layer. For an environment whose docs name no reusable layers, search the touched module and the repository's shared libraries named in its docs.

Grep sees the current branch and the graph proves usages and absences on the base, so a search runs both, unless the graph is unavailable as stated above.

**Deciding.** When a candidate fits, reuse it, or extend it, instead of creating a symbol. Create only when nothing fits. A match that breaks a rule of a skill or of the environment's conventions is not a precedent: do not copy or extend its shape, and record it as a candidate that does not fit, citing the rule.

**Existence, not structure.** The search answers only whether an equivalent exists. Its hits are never structural templates: the structure of a new file or symbol still comes only from the skills the digest lists, even when the search finds a sibling of the same layer.

**Not duplication.**
- Ports, adapters and mocks of one contract share method names by design: a cache adapter and a database adapter implementing the same contract method are not duplicates of each other.
- Two pre-existing equivalents: reuse one of them and cite both in your report.
- Logic two environments both need, with an equivalent in only one of them: its home is the package they share. Promote it there, never copy it; a move that changes the existing symbol is declared under `Behaviour removed/changed`.

**Signature extension.** Extending the signature of an existing public symbol (a new parameter, a changed return type) is not a new symbol. This paragraph binds implementer batches; another role that includes this section states its own rule, or audits this one. In an implementer batch it is declared under `Behaviour removed/changed` and runs as `risk: high` in any batch: a code batch, a contract batch or a fix round. An implementer on a `risk: normal` batch that finds it must extend an existing public signature leaves the signature unchanged and replies `blocked` naming the symbol, so the leader relaunches the batch as `risk: high`.

**Artifact batches are exempt:** they write no code symbol.

**Declaration.** Your report carries a `### New symbols` section with one row per new symbol you created:

| Symbol | file:line | Search run | Candidates found | Why none fits |
|--------|-----------|------------|------------------|---------------|
| {name} | {file:line} | {graph command, or Grep pattern plus scope} | {each candidate's file:line, or none} | {per candidate, the reason it does not fit, citing its file:line} |

Write literally `None` when you created no new symbol.
