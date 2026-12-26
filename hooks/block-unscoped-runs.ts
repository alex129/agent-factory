import { block, guard, isEntry } from './lib/hook-entry.ts';
import { parsePayload, textOf, valueAt } from './lib/payload.ts';
import { projectRoot } from './lib/project-root.ts';
import { type Binding, bindingUnavailableMessage, decideScopedRun, loadAgentFactoryBinding } from './lib/scoped-runs.ts';
import { isBiomeWrite, isBlockedVerification, normalizeCommand } from './lib/verification-patterns.ts';

const ROLE = 'developer';

function decide(input: string, role: string): string | undefined {
	const payload = parsePayload(input);
	const command = textOf(valueAt(payload, 'tool_input', 'command'));
	if (command === '' || isBiomeWrite(command) || !isBlockedVerification(normalizeCommand(command))) return undefined;
	const root = projectRoot(payload, process.env);
	let binding: Binding;
	try {
		binding = loadAgentFactoryBinding(root);
	} catch {
		return `Blocked: ${bindingUnavailableMessage}`;
	}
	const verdict = decideScopedRun(binding, role, command, root);
	return verdict.allowed ? undefined : `Blocked: ${verdict.message}`;
}

if (isEntry(import.meta.url)) {
	const role = process.argv[2] ?? '';
	if (role === ROLE) guard('block-unscoped-runs', (input) => decide(input, role));
	else block(`Blocked: block-unscoped-runs needs its role as its first argument (${ROLE}), got '${role}'.`);
}
