import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { BindingShapeError, mappingScalars, PROJECT_BINDING_FILE } from '../binding-text-reader.ts';

const TELEMETRY_KEY = 'telemetry';
const TELEMETRY_FIELDS = ['receiver_id', 'events_log'];
const HOME_PREFIX = '~/';

export interface Telemetry {
	receiverId: string;
	eventsLog: string;
}

export function underHome(file: string) {
	return file.startsWith(HOME_PREFIX) ? path.join(homedir(), file.slice(HOME_PREFIX.length)) : file;
}

function readTelemetry(repositoryRoot: string): Telemetry {
	const file = path.join(repositoryRoot, PROJECT_BINDING_FILE);
	if (!existsSync(file)) throw new Error(`${PROJECT_BINDING_FILE} does not exist under ${repositoryRoot}`);
	try {
		const values = mappingScalars(readFileSync(file, 'utf8'), TELEMETRY_KEY, TELEMETRY_FIELDS) as Record<string, string>;
		return { receiverId: values.receiver_id as string, eventsLog: underHome(values.events_log as string) };
	} catch (error) {
		if (!(error instanceof BindingShapeError)) throw error;
		throw new Error(`${PROJECT_BINDING_FILE}: ${TELEMETRY_KEY} needs ${TELEMETRY_FIELDS.join(' and ')} as scalars (${error.message})`);
	}
}

export function telemetryReader(repositoryRoot: string) {
	let telemetry: Telemetry | null = null;
	return () => {
		telemetry ??= readTelemetry(repositoryRoot);
		return telemetry;
	};
}
