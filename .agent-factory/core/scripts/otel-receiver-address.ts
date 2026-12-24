export const RECEIVER_HOST = 'localhost';
export const RECEIVER_PORT = 4318;
export const RECEIVER_PORT_VARIABLE = 'HARNESS_OTEL_RECEIVER_PORT';
export const HEALTH_ROUTE = '/health';
const PORT_DIGITS = /^[1-9]\d*$/;
const MIN_PORT = 1;
const MAX_PORT = 65535;

export const PORT_RANGE = `from ${MIN_PORT} to ${MAX_PORT}`;

export function portFrom(text: unknown) {
	if (typeof text !== 'string' || !PORT_DIGITS.test(text)) return null;
	const port = Number(text);
	return port >= MIN_PORT && port <= MAX_PORT ? port : null;
}

export function receiverPort(env: NodeJS.ProcessEnv) {
	return portFrom(env[RECEIVER_PORT_VARIABLE]) ?? RECEIVER_PORT;
}
