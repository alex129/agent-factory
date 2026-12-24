import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { RECEIVER_HOST } from './otel-receiver-address.ts';
import { createEventsLog, pruneEventsLog, SCRIPT_NAME } from './otel-receiver/events-log.ts';
import { type CliOptions, parseCliOptions, USAGE, UsageError } from './otel-receiver/options.ts';
import { receiverServer } from './otel-receiver/server.ts';
import { telemetryReader } from './otel-receiver/telemetry.ts';

export { HEALTH_ROUTE, portFrom, RECEIVER_HOST, RECEIVER_PORT, RECEIVER_PORT_VARIABLE, receiverPort } from './otel-receiver-address.ts';
export { pruneEventsLog } from './otel-receiver/events-log.ts';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const EXIT_USAGE = 2;
const bindingTelemetry = telemetryReader(path.resolve(SCRIPT_DIR, '..', '..'));

export function createReceiver({ logPath = bindingTelemetry().eventsLog }) {
	const { receiverId } = bindingTelemetry();
	return receiverServer({ receiverId, logPath });
}

function openReceiver(options: CliOptions) {
	try {
		const { receiverId, eventsLog } = bindingTelemetry();
		const logPath = options.logPath ?? eventsLog;
		return { receiverId, logPath, server: createReceiver({ logPath }) };
	} catch (error) {
		process.stderr.write(`${SCRIPT_NAME}: ${(error as Error).message}\n`);
		process.exitCode = 1;
		return null;
	}
}

function readCliOptions(args: string[]) {
	try {
		return parseCliOptions(args);
	} catch (error) {
		if (!(error instanceof UsageError)) throw error;
		process.stderr.write(`${SCRIPT_NAME}: ${error.message}\n${USAGE}\n`);
		process.exitCode = EXIT_USAGE;
		return null;
	}
}

function startCli(args: string[]) {
	const options = readCliOptions(args);
	if (options === null) return;
	const receiver = openReceiver(options);
	if (receiver === null) return;
	const { server, receiverId, logPath } = receiver;
	server.on('error', (error) => {
		process.stderr.write(`${receiverId}: ${error.message}\n`);
		process.exitCode = 1;
	});
	server.listen(options.port, RECEIVER_HOST, () => {
		if (options.logPath === null) pruneEventsLog(logPath, new Date());
		createEventsLog(receiverId, logPath);
	});
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) startCli(process.argv.slice(2));
