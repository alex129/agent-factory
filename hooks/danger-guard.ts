import { decideDanger } from './lib/danger-guard.ts';
import { block, errorMessage, isEntry, readInput } from './lib/hook-entry.ts';

function run() {
	const decision = decideDanger(JSON.parse(readInput()), process.env);
	if (decision === undefined) return;
	if (decision.stdout !== undefined) process.stdout.write(decision.stdout);
	if (decision.stderr !== undefined) process.stderr.write(decision.stderr);
	process.exitCode = decision.exitCode;
}

if (isEntry(import.meta.url)) {
	try {
		run();
	} catch (error) {
		block(`danger-guard could not inspect the command: ${errorMessage(error)}`);
	}
}
