import { existsSync } from 'node:fs';
import { isEntry, readInput } from './lib/hook-entry.ts';
import { projectRoot } from './lib/project-root.ts';
import { recordSession, usageLogPath } from './lib/usage-log.ts';

function run() {
	const directory = process.env.CLAUDE_PROJECT_DIR;
	if (directory && !existsSync(usageLogPath(directory))) return;
	const payload = JSON.parse(readInput());
	recordSession(payload, { root: projectRoot(payload, process.env) });
}

if (isEntry(import.meta.url)) {
	try {
		run();
	} catch {
		process.exitCode = 0;
	}
}
