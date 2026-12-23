import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { portFrom, RECEIVER_PORT_VARIABLE } from '../scripts/otel-receiver-address.mjs';
import { isEntry, readInput } from './lib/hook-entry.ts';
import { lenientPayload } from './lib/payload.ts';
import { projectRoot } from './lib/project-root.ts';
import { receiverAnswers } from './lib/receiver-health.ts';

const RECEIVER_SCRIPTS = [
	['.agent-factory', 'bin', 'otel-receiver.mjs'],
	['agent-factory', 'scripts', 'otel-receiver.mjs'],
];

async function startReceiver() {
	const root = projectRoot(lenientPayload(readInput()), process.env);
	const receiver = RECEIVER_SCRIPTS.map((segments) => join(root, ...segments)).find((script) => existsSync(script));
	if (receiver === undefined || (await receiverAnswers(root, process.env))) return;
	const port = portFrom(process.env[RECEIVER_PORT_VARIABLE]);
	const args = port === null ? [receiver] : [receiver, '--port', String(port)];
	spawn(process.execPath, args, { detached: true, stdio: 'ignore' }).unref();
}

if (isEntry(import.meta.url)) {
	try {
		await startReceiver();
	} catch {
		process.exitCode = 0;
	}
}
