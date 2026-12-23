import { guard, isEntry } from './lib/hook-entry.ts';
import { parsePayload, textOf, valueAt } from './lib/payload.ts';
import { isBiomeWrite, isBlockedVerification, normalizeCommand } from './lib/verification-patterns.ts';

function decide(input: string): string | undefined {
	const command = textOf(valueAt(parsePayload(input), 'tool_input', 'command'));
	if (command === '' || isBiomeWrite(command) || !isBlockedVerification(normalizeCommand(command))) return undefined;
	return `Blocked: verification commands belong to the verify-runner, not this agent.

Command rejected: ${command}

The orchestrator launches one verify-runner per touched environment, after all
developer launches complete; it runs the tests/typecheck/linters and writes
its report under .agent-runs/. Read that report instead of running them.`;
}

if (isEntry(import.meta.url)) guard('block-verification', decide);
