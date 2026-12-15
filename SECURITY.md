# Security policy

## Supported versions

Only the latest release receives security fixes. Update with `npx github:alex129/agent-factory#<latest tag> update`.

## Reporting a vulnerability

Please do **not** open a public issue for a security problem.

Report it privately through GitHub's [private vulnerability reporting](https://github.com/alex129/agent-factory/security/advisories/new) (the **Security** tab → **Report a vulnerability**). If that form is not available to you, contact the maintainer, [@alex129](https://github.com/alex129), on GitHub and ask for a private channel before sharing details.

Include what you can of:

- the affected version (`.agent-factory/version` in your project) and provider (Claude Code or Codex);
- the component (a hook, a script of `.agent-factory/bin/`, the CLI, a role or skill text);
- the steps to reproduce and the impact.

You will get an acknowledgement as soon as the maintainer has read the report, and a fix or a mitigation will be released as a patch version with a GitHub security advisory.

## Scope

Agent Factory runs agents with access to your repository and your shell. In scope are, for example: a hook that lets a guarded command or write through, a script that executes untrusted input, or a generated configuration that grants more than the role needs. The behaviour of the model providers themselves is out of scope; report it to the provider.
