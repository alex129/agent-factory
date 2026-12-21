## Simplicity

- Make the smallest change that meets the goal.
- If a standard tool or library already covers the need, use it as is: with its own configuration, without a wrapper.
- No scripts, checks, conditions (for example "only fail on what is new"), configuration or abstractions of your own, unless the task states a concrete need. What the conventions, the architecture docs and the project skills already require (a port and its adapter, an entry boundary, a validation) is part of the need, not unrequested complexity.
- It applies when writing the work (issues, ideas, proposals), when implementing and when reviewing: unrequested complexity is a finding, and its fix is the simplest alternative.

## Code comments

- Write no comments or JSDoc in code: names and tests carry the intent, and a comment drifts from the code with nothing checking it. The only exception is linter and compiler directives (`biome-ignore`, `eslint-disable`, `@ts-expect-error`, `@ts-ignore`, triple-slash directives and the equivalent of your language).

## Commits

- Use conventional commits, because changelog and version tools read the header. The header (first line) is at most 100 characters: shorten the summary, never the type, the scope or the issue id.
