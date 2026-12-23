import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mappingScalars, PROJECT_BINDING_FILE } from '../../scripts/binding-text-reader.mjs';
import { HEALTH_ROUTE, RECEIVER_HOST, receiverPort } from '../../scripts/otel-receiver-address.mjs';

const HEALTH_PROBE_TIMEOUT_MS = 1500;
const TELEMETRY_KEY = 'telemetry';
const RECEIVER_ID_FIELD = 'receiver_id';

function receiverIdOf(root: string) {
	const fields: Record<string, unknown> = mappingScalars(readFileSync(join(root, PROJECT_BINDING_FILE), 'utf8'), TELEMETRY_KEY, [RECEIVER_ID_FIELD]);
	return fields[RECEIVER_ID_FIELD];
}

export async function receiverAnswers(root: string, env: NodeJS.ProcessEnv): Promise<boolean> {
	try {
		const healthUrl = `http://${RECEIVER_HOST}:${receiverPort(env)}${HEALTH_ROUTE}`;
		const response = await fetch(healthUrl, { signal: AbortSignal.timeout(HEALTH_PROBE_TIMEOUT_MS) });
		const health = (await response.json()) as { receiver?: unknown } | null;
		return health?.receiver === receiverIdOf(root);
	} catch {
		return false;
	}
}
