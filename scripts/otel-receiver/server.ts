import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { HEALTH_ROUTE, RECEIVER_HOST } from '../otel-receiver-address.ts';
import { appendEvents } from './events-log.ts';
import { apiRequestEvents, parsePayload } from './payload.ts';

const LOGS_ROUTE = '/v1/logs';
const OTLP_ROUTE_PREFIX = '/v1/';
const MAX_BODY_BYTES = 16 * 1024 * 1024;
const OTLP_ACCEPTED = JSON.stringify({ partialSuccess: {} });

interface Receiver {
	receiverId: string;
	logPath: string;
}

function sendJson(response: ServerResponse, status: number, body: string) {
	response.writeHead(status, { 'content-type': 'application/json' });
	response.end(body);
}

function readBody(request: IncomingMessage, onBody: (body: string) => void) {
	const chunks: Buffer[] = [];
	let size = 0;
	request.on('data', (chunk: Buffer) => {
		size += chunk.length;
		if (size <= MAX_BODY_BYTES) chunks.push(chunk);
	});
	request.on('end', () => onBody(size <= MAX_BODY_BYTES ? Buffer.concat(chunks).toString('utf8') : ''));
	request.on('error', () => onBody(''));
}

function routeOf(request: IncomingMessage) {
	try {
		return new URL(request.url ?? '/', `http://${RECEIVER_HOST}`).pathname;
	} catch {
		return null;
	}
}

function answer({ receiverId, logPath }: Receiver, request: IncomingMessage, response: ServerResponse) {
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
}

export function receiverServer(receiver: Receiver) {
	return createServer((request, response) => answer(receiver, request, response));
}
