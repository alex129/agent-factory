import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mappingScalars, PROJECT_BINDING_FILE } from '../../scripts/binding-text-reader.mjs';
import { HEALTH_ROUTE, portFrom, RECEIVER_HOST, RECEIVER_PORT_VARIABLE, receiverPort } from '../../scripts/otel-receiver.mjs';
import { projectRoot } from './approval-log.mjs';

const ROOT_MODE = 'root';
const ANSWERS_MODE = 'answers';
const PORT_MODE = 'port';
const HEALTH_PROBE_TIMEOUT_MS = 1500;
const TELEMETRY_KEY = 'telemetry';
const RECEIVER_ID_FIELD = 'receiver_id';

function receiverIdOf(root) {
	return mappingScalars(readFileSync(join(root, PROJECT_BINDING_FILE), 'utf8'), TELEMETRY_KEY, [RECEIVER_ID_FIELD])[RECEIVER_ID_FIELD];
}

async function receiverAnswers(root) {
	const healthUrl = `http://${RECEIVER_HOST}:${receiverPort(process.env)}${HEALTH_ROUTE}`;
	const response = await fetch(healthUrl, { signal: AbortSignal.timeout(HEALTH_PROBE_TIMEOUT_MS) });
	const health = await response.json();
	return health?.receiver === receiverIdOf(root);
}

function stdinPayload() {
	try {
		return JSON.parse(readFileSync(0, 'utf8'));
	} catch {
		return {};
	}
}

function printRoot() {
	const root = projectRoot(stdinPayload(), process.env);
	if (root === null) {
		process.exitCode = 1;
		return;
	}
	process.stdout.write(root);
}

function printConfiguredPort() {
	const configured = portFrom(process.env[RECEIVER_PORT_VARIABLE]);
	if (configured !== null) process.stdout.write(String(configured));
}

async function runMode(mode, root) {
	if (mode === ROOT_MODE) {
		printRoot();
		return;
	}
	if (mode === PORT_MODE) {
		printConfiguredPort();
		return;
	}
	if (mode === ANSWERS_MODE) {
		process.exitCode = (await receiverAnswers(root)) ? 0 : 1;
		return;
	}
	process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	try {
		await runMode(process.argv[2], process.argv[3]);
	} catch {
		process.exitCode = 1;
	}
}
