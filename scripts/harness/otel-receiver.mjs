import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BindingShapeError, mappingScalars, PROJECT_BINDING_FILE } from './binding-text-reader.mjs';

export const RECEIVER_HOST = 'localhost';
export const RECEIVER_PORT = 4318;
export const RECEIVER_PORT_VARIABLE = 'HARNESS_OTEL_RECEIVER_PORT';
export const HEALTH_ROUTE = '/health';
const PORT_DIGITS = /^[1-9]\d*$/;
const EVENTS_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

const LOGS_ROUTE = '/v1/logs';
const OTLP_ROUTE_PREFIX = '/v1/';
const MAX_BODY_BYTES = 16 * 1024 * 1024;
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const BUNDLE_DIR_NAME = 'bin';
const REPOSITORY_ROOT = path.resolve(SCRIPT_DIR, ...(path.basename(SCRIPT_DIR) === BUNDLE_DIR_NAME ? ['..', '..'] : ['..', '..', '..']));
const TELEMETRY_KEY = 'telemetry';
const TELEMETRY_FIELDS = ['receiver_id', 'events_log'];
const HOME_PREFIX = '~/';
const SCRIPT_NAME = 'otel-receiver';

const PORT_OPTION = '--port';
const LOG_OPTION = '--log';
const MIN_PORT = 1;
const MAX_PORT = 65535;
const EXIT_USAGE = 2;
const USAGE = `usage: node .agent-factory/bin/otel-receiver.mjs [${PORT_OPTION} <n>] [${LOG_OPTION} <path>]`;

class UsageError extends Error {}

const API_REQUEST_BODY = 'claude_code.api_request';
const API_REQUEST_EVENT = 'api_request';

const OTLP_ACCEPTED = JSON.stringify({ partialSuccess: {} });

const FLATTENED_TEXT_FIELDS = {
	timestamp: 'event.timestamp',
	sessionId: 'session.id',
	agentId: 'agent_id',
	querySource: 'query_source',
	model: 'model',
};

const FLATTENED_TOKEN_FIELDS = {
	input: 'input_tokens',
	output: 'output_tokens',
	cacheRead: 'cache_read_tokens',
	cacheCreation: 'cache_creation_tokens',
};

const ATTRIBUTE_VALUE_KINDS = ['stringValue', 'intValue', 'doubleValue', 'boolValue'];

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

const listOf = (value) => (Array.isArray(value) ? value : []);

function underHome(file) {
	return file.startsWith(HOME_PREFIX) ? path.join(homedir(), file.slice(HOME_PREFIX.length)) : file;
}

let telemetry = null;

function bindingTelemetry() {
	if (telemetry !== null) return telemetry;
	const file = path.join(REPOSITORY_ROOT, PROJECT_BINDING_FILE);
	if (!existsSync(file)) throw new Error(`${PROJECT_BINDING_FILE} does not exist under ${REPOSITORY_ROOT}`);
	try {
		const values = mappingScalars(readFileSync(file, 'utf8'), TELEMETRY_KEY, TELEMETRY_FIELDS);
		telemetry = { receiverId: values.receiver_id, eventsLog: underHome(values.events_log) };
		return telemetry;
	} catch (error) {
		if (!(error instanceof BindingShapeError)) throw error;
		throw new Error(`${PROJECT_BINDING_FILE}: ${TELEMETRY_KEY} needs ${TELEMETRY_FIELDS.join(' and ')} as scalars (${error.message})`);
	}
}

function attributeValue(value) {
	if (!isObject(value)) return null;
	const kind = ATTRIBUTE_VALUE_KINDS.find((name) => name in value);
	return kind === undefined ? null : value[kind];
}

function recordAttributes(record) {
	const entries = listOf(record.attributes)
		.filter((attribute) => isObject(attribute) && typeof attribute.key === 'string')
		.map((attribute) => [attribute.key, attributeValue(attribute.value)]);
	return new Map(entries);
}

function isApiRequest(record, attributes) {
	return record.body?.stringValue === API_REQUEST_BODY || attributes.get('event.name') === API_REQUEST_EVENT;
}

const textOrNull = (value) => (value === null || value === undefined ? null : String(value));

function tokenCount(value) {
	const count = Number(value);
	return value === null || value === undefined || !Number.isFinite(count) ? 0 : count;
}

function flattenApiRequest(attributes) {
	const text = Object.fromEntries(Object.entries(FLATTENED_TEXT_FIELDS).map(([field, key]) => [field, textOrNull(attributes.get(key))]));
	const tokens = Object.fromEntries(Object.entries(FLATTENED_TOKEN_FIELDS).map(([field, key]) => [field, tokenCount(attributes.get(key))]));
	return { ...text, ...tokens };
}

function apiRequestEvents(payload) {
	if (!isObject(payload)) return [];
	return listOf(payload.resourceLogs)
		.flatMap((resourceLog) => listOf(resourceLog?.scopeLogs))
		.flatMap((scopeLog) => listOf(scopeLog?.logRecords))
		.filter(isObject)
		.map((record) => ({ record, attributes: recordAttributes(record) }))
		.filter(({ record, attributes }) => isApiRequest(record, attributes))
		.map(({ attributes }) => flattenApiRequest(attributes));
}

function parsePayload(body) {
	try {
		return JSON.parse(body);
	} catch {
		return null;
	}
}

function appendEvents(receiverId, logPath, events) {
	if (events.length === 0) return;
	try {
		mkdirSync(path.dirname(logPath), { recursive: true });
		appendFileSync(logPath, events.map((event) => `${JSON.stringify(event)}\n`).join(''));
	} catch (error) {
		process.stderr.write(`${receiverId}: cannot append to ${logPath}: ${error.message}\n`);
	}
}

function createEventsLog(receiverId, logPath) {
	try {
		mkdirSync(path.dirname(logPath), { recursive: true });
		appendFileSync(logPath, '');
	} catch (error) {
		process.stderr.write(`${receiverId}: cannot create ${logPath}: ${error.message}\n`);
	}
}

function sendJson(response, status, body) {
	response.writeHead(status, { 'content-type': 'application/json' });
	response.end(body);
}

function readBody(request, onBody) {
	const chunks = [];
	let size = 0;
	request.on('data', (chunk) => {
		size += chunk.length;
		if (size <= MAX_BODY_BYTES) chunks.push(chunk);
	});
	request.on('end', () => onBody(size <= MAX_BODY_BYTES ? Buffer.concat(chunks).toString('utf8') : ''));
	request.on('error', () => onBody(''));
}

function routeOf(request) {
	try {
		return new URL(request.url ?? '/', `http://${RECEIVER_HOST}`).pathname;
	} catch {
		return null;
	}
}

export function createReceiver({ logPath = bindingTelemetry().eventsLog }) {
	const { receiverId } = bindingTelemetry();
	return createServer((request, response) => {
		const route = routeOf(request);
		if (request.method === 'GET' && route === HEALTH_ROUTE) {
			sendJson(response, 200, JSON.stringify({ receiver: receiverId, logPath }));
			return;
		}
		if (request.method === 'POST' && route?.startsWith(OTLP_ROUTE_PREFIX)) {
			readBody(request, (body) => {
				if (route === LOGS_ROUTE) appendEvents(receiverId, logPath, apiRequestEvents(parsePayload(body)));
				sendJson(response, 200, OTLP_ACCEPTED);
			});
			return;
		}
		sendJson(response, 404, JSON.stringify({ receiver: receiverId, error: 'not found' }));
	});
}

export function portFrom(text) {
	if (typeof text !== 'string' || !PORT_DIGITS.test(text)) return null;
	const port = Number(text);
	return port >= MIN_PORT && port <= MAX_PORT ? port : null;
}

function parsePort(text) {
	const port = portFrom(text);
	if (port === null) throw new UsageError(`${PORT_OPTION} needs an integer from ${MIN_PORT} to ${MAX_PORT}, got ${text}`);
	return port;
}

function optionValue(args, index) {
	const value = args[index + 1];
	if (value === undefined || value === '' || value.startsWith('--')) throw new UsageError(`${args[index]} needs a value`);
	return value;
}

function parseCliOptions(args) {
	const options = { port: RECEIVER_PORT, logPath: null };
	for (let index = 0; index < args.length; index += 2) {
		const option = args[index];
		if (option === PORT_OPTION) options.port = parsePort(optionValue(args, index));
		else if (option === LOG_OPTION) options.logPath = path.resolve(underHome(optionValue(args, index)));
		else throw new UsageError(`unknown argument: ${option}`);
	}
	return options;
}

export function receiverPort(env) {
	return portFrom(env[RECEIVER_PORT_VARIABLE]) ?? RECEIVER_PORT;
}

function isRetainedEvent(event, oldestKept) {
	if (!isObject(event)) return false;
	if (typeof event.timestamp !== 'string') return true;
	const at = Date.parse(event.timestamp);
	return !Number.isFinite(at) || at >= oldestKept;
}

export function pruneEventsLog(logPath, now) {
	try {
		if (!existsSync(logPath)) return;
		const text = readFileSync(logPath, 'utf8');
		const oldestKept = now.getTime() - EVENTS_RETENTION_MS;
		const kept = text
			.split('\n')
			.map(parsePayload)
			.filter((event) => isRetainedEvent(event, oldestKept));
		const content = kept.map((event) => `${JSON.stringify(event)}\n`).join('');
		if (content === text) return;
		const temporary = `${logPath}.${process.pid}.tmp`;
		writeFileSync(temporary, content);
		renameSync(temporary, logPath);
	} catch (error) {
		process.stderr.write(`${SCRIPT_NAME}: cannot prune ${logPath}: ${error.message}\n`);
	}
}

function openReceiver(options) {
	try {
		const { receiverId, eventsLog } = bindingTelemetry();
		const logPath = options.logPath ?? eventsLog;
		return { receiverId, logPath, server: createReceiver({ logPath }) };
	} catch (error) {
		process.stderr.write(`${SCRIPT_NAME}: ${error.message}\n`);
		process.exitCode = 1;
		return null;
	}
}

function readCliOptions(args) {
	try {
		return parseCliOptions(args);
	} catch (error) {
		if (!(error instanceof UsageError)) throw error;
		process.stderr.write(`${SCRIPT_NAME}: ${error.message}\n${USAGE}\n`);
		process.exitCode = EXIT_USAGE;
		return null;
	}
}

function startCli(args) {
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
