import path from 'node:path';
import { PORT_RANGE, portFrom, RECEIVER_PORT } from '../otel-receiver-address.ts';
import { underHome } from './telemetry.ts';

const PORT_OPTION = '--port';
const LOG_OPTION = '--log';
export const USAGE = `usage: node .agent-factory/bin/otel-receiver.mjs [${PORT_OPTION} <n>] [${LOG_OPTION} <path>]`;

export class UsageError extends Error {}

export interface CliOptions {
	port: number;
	logPath: string | null;
}

function parsePort(text: string) {
	const port = portFrom(text);
	if (port === null) throw new UsageError(`${PORT_OPTION} needs an integer ${PORT_RANGE}, got ${text}`);
	return port;
}

function optionValue(args: string[], index: number) {
	const value = args[index + 1];
	if (value === undefined || value === '' || value.startsWith('--')) throw new UsageError(`${args[index]} needs a value`);
	return value;
}

export function parseCliOptions(args: string[]) {
	const options: CliOptions = { port: RECEIVER_PORT, logPath: null };
	for (let index = 0; index < args.length; index += 2) {
		const option = args[index];
		if (option === PORT_OPTION) options.port = parsePort(optionValue(args, index));
		else if (option === LOG_OPTION) options.logPath = path.resolve(underHome(optionValue(args, index)));
		else throw new UsageError(`unknown argument: ${option}`);
	}
	return options;
}
