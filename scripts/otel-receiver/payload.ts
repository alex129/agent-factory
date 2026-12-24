import { isPlainObject } from '../plain-object.ts';

const API_REQUEST_BODY = 'claude_code.api_request';
const API_REQUEST_EVENT = 'api_request';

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

type Attributes = Map<string, unknown>;

interface LogRecord {
	body?: { stringValue?: unknown };
	attributes?: unknown;
}

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function attributeValue(value: unknown) {
	if (!isPlainObject(value)) return null;
	const kind = ATTRIBUTE_VALUE_KINDS.find((name) => name in value);
	return kind === undefined ? null : value[kind];
}

function recordAttributes(record: LogRecord): Attributes {
	const entries = listOf(record.attributes)
		.filter((attribute): attribute is { key: string; value: unknown } => isPlainObject(attribute) && typeof attribute.key === 'string')
		.map((attribute): [string, unknown] => [attribute.key, attributeValue(attribute.value)]);
	return new Map(entries);
}

function isApiRequest(record: LogRecord, attributes: Attributes) {
	return record.body?.stringValue === API_REQUEST_BODY || attributes.get('event.name') === API_REQUEST_EVENT;
}

const textOrNull = (value: unknown) => (value === null || value === undefined ? null : String(value));

function tokenCount(value: unknown) {
	const count = Number(value);
	return value === null || value === undefined || !Number.isFinite(count) ? 0 : count;
}

function flattenApiRequest(attributes: Attributes) {
	const text = Object.fromEntries(Object.entries(FLATTENED_TEXT_FIELDS).map(([field, key]) => [field, textOrNull(attributes.get(key))]));
	const tokens = Object.fromEntries(Object.entries(FLATTENED_TOKEN_FIELDS).map(([field, key]) => [field, tokenCount(attributes.get(key))]));
	return { ...text, ...tokens };
}

export function apiRequestEvents(payload: unknown) {
	if (!isPlainObject(payload)) return [];
	return listOf(payload.resourceLogs)
		.flatMap((resourceLog) => listOf((resourceLog as { scopeLogs?: unknown } | null)?.scopeLogs))
		.flatMap((scopeLog) => listOf((scopeLog as { logRecords?: unknown } | null)?.logRecords))
		.filter(isPlainObject)
		.map((record) => ({ record: record as LogRecord, attributes: recordAttributes(record as LogRecord) }))
		.filter(({ record, attributes }) => isApiRequest(record, attributes))
		.map(({ attributes }) => flattenApiRequest(attributes));
}

export function parsePayload(body: string): unknown {
	try {
		return JSON.parse(body);
	} catch {
		return null;
	}
}
