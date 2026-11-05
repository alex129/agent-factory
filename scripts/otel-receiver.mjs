import { appendFileSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const RECEIVER_ID = 'fluxput-otel-receiver';
const RECEIVER_HOST = 'localhost';
const RECEIVER_PORT = 4318;
const DEFAULT_LOG_PATH = path.join(homedir(), '.cache', 'fluxput', 'otel-events.jsonl');

const LOGS_ROUTE = '/v1/logs';
const OTLP_ROUTE_PREFIX = '/v1/';
const HEALTH_ROUTE = '/health';
const MAX_BODY_BYTES = 16 * 1024 * 1024;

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

function appendEvents(logPath, events) {
	if (events.length === 0) return;
	try {
		mkdirSync(path.dirname(logPath), { recursive: true });
		appendFileSync(logPath, events.map((event) => `${JSON.stringify(event)}\n`).join(''));
	} catch (error) {
		process.stderr.write(`${RECEIVER_ID}: cannot append to ${logPath}: ${error.message}\n`);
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

export function createReceiver({ logPath }) {
	return createServer((request, response) => {
		const route = routeOf(request);
		if (request.method === 'GET' && route === HEALTH_ROUTE) {
			sendJson(response, 200, JSON.stringify({ receiver: RECEIVER_ID, logPath }));
			return;
		}
		if (request.method === 'POST' && route?.startsWith(OTLP_ROUTE_PREFIX)) {
			readBody(request, (body) => {
				if (route === LOGS_ROUTE) appendEvents(logPath, apiRequestEvents(parsePayload(body)));
				sendJson(response, 200, OTLP_ACCEPTED);
			});
			return;
		}
		sendJson(response, 404, JSON.stringify({ receiver: RECEIVER_ID, error: 'not found' }));
	});
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const server = createReceiver({ logPath: DEFAULT_LOG_PATH });
	server.on('error', (error) => {
		process.stderr.write(`${RECEIVER_ID}: ${error.message}\n`);
		process.exitCode = 1;
	});
	server.listen(RECEIVER_PORT, RECEIVER_HOST);
}
