import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

const RECEIVER_ID = 'fluxput-otel-receiver';

const EXISTING_LINE = '{"timestamp":"2026-11-05T09:00:00.000Z","sessionId":"session-old"}\n';

const text = (value) => ({ stringValue: value });

const int = (value) => ({ intValue: value });

const attribute = (key, value) => ({ key, value });

function logRecord(eventName, attributes) {
	return {
		timeUnixNano: '1793872800000000000',
		body: text(`claude_code.${eventName}`),
		attributes: [attribute('event.name', text(eventName)), ...attributes],
	};
}

function apiRequest({ agentId = 'agent-impl-1', querySource = 'subagent' } = {}) {
	return logRecord('api_request', [
		attribute('event.timestamp', text('2026-11-05T10:00:00.000Z')),
		attribute('session.id', text('session-a')),
		...(agentId === null ? [] : [attribute('agent_id', text(agentId))]),
		attribute('query_source', text(querySource)),
		attribute('model', text('claude-opus-5-5')),
		attribute('input_tokens', text('1200')),
		attribute('output_tokens', int('340')),
		attribute('cache_read_tokens', int('5000')),
		attribute('cache_creation_tokens', int('800')),
		attribute('cost_usd', { doubleValue: 0.12 }),
		attribute('duration_ms', int('2100')),
	]);
}

function toolResult() {
	return logRecord('tool_result', [
		attribute('event.timestamp', text('2026-11-05T10:00:01.000Z')),
		attribute('session.id', text('session-a')),
		attribute('tool_name', text('Bash')),
		attribute('success', text('true')),
	]);
}

function otlpBody(records) {
	return JSON.stringify({
		resourceLogs: [
			{
				resource: { attributes: [attribute('service.name', text('claude-code'))] },
				scopeLogs: [{ scope: { name: 'com.anthropic.claude_code.events' }, logRecords: records }],
			},
		],
	});
}

async function loadReceiver() {
	try {
		return await import('./otel-receiver.mjs');
	} catch (error) {
		return { loadError: error };
	}
}

async function withReceiver(logPath, run) {
	const receiver = await loadReceiver();
	assert.equal(
		typeof receiver.createReceiver,
		'function',
		`scripts/harness/otel-receiver.mjs exports createReceiver: ${receiver.loadError?.message ?? 'export missing'}`,
	);
	const server = receiver.createReceiver({ logPath });
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	try {
		await run(`http://127.0.0.1:${server.address().port}`);
	} finally {
		server.closeAllConnections();
		await new Promise((resolve) => server.close(resolve));
	}
}

function postLogs(url, body) {
	return fetch(`${url}/v1/logs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
}

function tempDir() {
	return realpathSync(mkdtempSync(join(tmpdir(), 'otel-receiver-')));
}

test('the receiver appends one flattened line for a claude_code.api_request record and ignores the other event', async () => {
	const dir = tempDir();
	const logPath = join(dir, 'otel-events.jsonl');
	writeFileSync(logPath, EXISTING_LINE);
	try {
		await withReceiver(logPath, async (url) => {
			const response = await postLogs(url, otlpBody([apiRequest(), toolResult()]));
			await response.arrayBuffer();

			assert.equal(response.status, 200);
			const content = readFileSync(logPath, 'utf8');
			assert.ok(content.startsWith(EXISTING_LINE), 'the existing line is kept');
			const appended = content.slice(EXISTING_LINE.length).split('\n').filter(Boolean);
			assert.equal(appended.length, 1, `appended lines: ${JSON.stringify(appended)}`);
			assert.deepEqual(JSON.parse(appended[0]), {
				timestamp: '2026-11-05T10:00:00.000Z',
				sessionId: 'session-a',
				agentId: 'agent-impl-1',
				querySource: 'subagent',
				model: 'claude-opus-5-5',
				input: 1200,
				output: 340,
				cacheRead: 5000,
				cacheCreation: 800,
			});
			assert.ok(content.endsWith('\n'), 'the appended line ends with a newline');
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('the receiver records a null agentId for a main-thread request without agent_id', async () => {
	const dir = tempDir();
	const logPath = join(dir, 'otel-events.jsonl');
	try {
		await withReceiver(logPath, async (url) => {
			const response = await postLogs(url, otlpBody([apiRequest({ agentId: null, querySource: 'main' })]));
			await response.arrayBuffer();

			assert.equal(response.status, 200);
			const lines = readFileSync(logPath, 'utf8').split('\n').filter(Boolean);
			assert.equal(lines.length, 1);
			const event = JSON.parse(lines[0]);
			assert.equal(event.agentId, null);
			assert.equal(event.querySource, 'main');
			assert.equal(event.sessionId, 'session-a');
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('the receiver creates the missing directory of its log file', async () => {
	const dir = tempDir();
	const logPath = join(dir, 'state', 'fluxput', 'otel-events.jsonl');
	try {
		await withReceiver(logPath, async (url) => {
			const response = await postLogs(url, otlpBody([apiRequest()]));
			await response.arrayBuffer();

			assert.equal(response.status, 200);
			assert.equal(existsSync(logPath), true, 'log file created');
			assert.equal(readFileSync(logPath, 'utf8').split('\n').filter(Boolean).length, 1);
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('the receiver answers 200 to a malformed body, appends nothing and keeps serving', async () => {
	const dir = tempDir();
	const logPath = join(dir, 'otel-events.jsonl');
	writeFileSync(logPath, EXISTING_LINE);
	try {
		await withReceiver(logPath, async (url) => {
			for (const body of ['{not json', '', '{"resourceLogs": 5}', '[1, 2]', '{"resourceLogs": [{"scopeLogs": [{"logRecords": [null]}]}]}']) {
				const response = await postLogs(url, body);
				await response.arrayBuffer();

				assert.equal(response.status, 200, `${JSON.stringify(body)}: status`);
				assert.equal(readFileSync(logPath, 'utf8'), EXISTING_LINE, `${JSON.stringify(body)}: log unchanged`);
			}

			const health = await fetch(`${url}/health`);
			await health.arrayBuffer();
			assert.equal(health.status, 200, 'still serving after malformed bodies');
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

function tokenRecord(tokens) {
	return logRecord('api_request', [
		attribute('event.timestamp', text('2026-11-05T10:00:02.000Z')),
		attribute('session.id', text('session-b')),
		attribute('query_source', text('main')),
		attribute('model', text('claude-sonnet-5-5')),
		...Object.entries(tokens).map(([key, value]) => attribute(key, value)),
	]);
}

async function appendedEvents(logPath, body) {
	let events = [];
	await withReceiver(logPath, async (url) => {
		const response = await postLogs(url, body);
		await response.arrayBuffer();

		assert.equal(response.status, 200);
		events = readFileSync(logPath, 'utf8')
			.split('\n')
			.filter(Boolean)
			.map((line) => JSON.parse(line));
	});
	return events;
}

test('the receiver reads doubleValue token counts as numbers', async () => {
	const dir = tempDir();
	try {
		const events = await appendedEvents(
			join(dir, 'otel-events.jsonl'),
			otlpBody([
				tokenRecord({
					input_tokens: { doubleValue: 1500 },
					output_tokens: { doubleValue: 250 },
					cache_read_tokens: { doubleValue: 9000 },
					cache_creation_tokens: { doubleValue: 120 },
				}),
			]),
		);

		assert.equal(events.length, 1);
		assert.deepEqual(
			{ input: events[0].input, output: events[0].output, cacheRead: events[0].cacheRead, cacheCreation: events[0].cacheCreation },
			{ input: 1500, output: 250, cacheRead: 9000, cacheCreation: 120 },
		);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('the receiver records 0 for a missing or non-numeric token count', async () => {
	const dir = tempDir();
	try {
		const events = await appendedEvents(
			join(dir, 'otel-events.jsonl'),
			otlpBody([
				tokenRecord({
					input_tokens: text('many'),
					output_tokens: text('12abc'),
					cache_read_tokens: {},
				}),
			]),
		);

		assert.equal(events.length, 1);
		assert.deepEqual(
			{ input: events[0].input, output: events[0].output, cacheRead: events[0].cacheRead, cacheCreation: events[0].cacheCreation },
			{ input: 0, output: 0, cacheRead: 0, cacheCreation: 0 },
		);
		assert.equal(events[0].agentId, null);
		assert.equal(events[0].sessionId, 'session-b');
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('the receiver keeps a record identified only by its body or only by its event.name attribute', async () => {
	const dir = tempDir();
	try {
		const byBody = apiRequest();
		byBody.attributes = byBody.attributes.filter((entry) => entry.key !== 'event.name');
		const byEventName = { ...apiRequest(), body: text('something else') };

		const events = await appendedEvents(join(dir, 'otel-events.jsonl'), otlpBody([byBody, byEventName, toolResult()]));

		assert.equal(events.length, 2, `events: ${JSON.stringify(events)}`);
		assert.deepEqual(
			events.map((event) => event.input),
			[1200, 1200],
		);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('the receiver answers 200 to the other OTLP signals and writes nothing', async () => {
	const dir = tempDir();
	const logPath = join(dir, 'otel-events.jsonl');
	try {
		await withReceiver(logPath, async (url) => {
			for (const route of ['/v1/metrics', '/v1/traces']) {
				const response = await fetch(`${url}${route}`, {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: otlpBody([apiRequest()]),
				});
				await response.arrayBuffer();

				assert.equal(response.status, 200, `${route}: status`);
			}
			assert.equal(existsSync(logPath), false, 'no log written');
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('the receiver answers 404 to unknown routes and writes nothing', async () => {
	const dir = tempDir();
	const logPath = join(dir, 'otel-events.jsonl');
	try {
		await withReceiver(logPath, async (url) => {
			for (const [method, route] of [
				['GET', '/v1/logs'],
				['POST', '/logs'],
				['POST', '/health'],
				['GET', '/'],
				['PUT', '/v1/logs'],
			]) {
				const response = await fetch(`${url}${route}`, method === 'GET' ? { method } : { method, body: otlpBody([apiRequest()]) });
				await response.arrayBuffer();

				assert.equal(response.status, 404, `${method} ${route}: status`);
			}
			assert.equal(existsSync(logPath), false, 'no log written');
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

function rawRequest(url, method, path, body) {
	return new Promise((resolve, reject) => {
		const outgoing = request(url, { method, path }, (response) => {
			response.resume();
			response.on('end', () => resolve(response.statusCode));
		});
		outgoing.on('error', reject);
		outgoing.end(body);
	});
}

test('the receiver answers 404 to a malformed request target, writes nothing and keeps serving', async () => {
	const dir = tempDir();
	const logPath = join(dir, 'otel-events.jsonl');
	try {
		await withReceiver(logPath, async (url) => {
			for (const [method, body] of [
				['GET', undefined],
				['POST', otlpBody([apiRequest()])],
			]) {
				assert.equal(await rawRequest(url, method, '//', body), 404, `${method} //: status`);
			}

			const health = await fetch(`${url}/health`);
			await health.arrayBuffer();
			assert.equal(health.status, 200, 'still serving after a malformed request target');
			assert.equal(existsSync(logPath), false, 'no log written');
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('the receiver answers 200 to a body over 16 MiB and appends nothing', async () => {
	const dir = tempDir();
	const logPath = join(dir, 'otel-events.jsonl');
	try {
		await withReceiver(logPath, async (url) => {
			const response = await postLogs(url, `${' '.repeat(16 * 1024 * 1024)}${otlpBody([apiRequest()])}`);
			await response.arrayBuffer();

			assert.equal(response.status, 200);
			assert.equal(existsSync(logPath), false, 'no log written');
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('the receiver reports a failed write on stderr and still answers 200', async () => {
	const dir = tempDir();
	writeFileSync(join(dir, 'blocker'), 'not a directory');
	const logPath = join(dir, 'blocker', 'otel-events.jsonl');
	const written = [];
	const originalWrite = process.stderr.write;
	try {
		await withReceiver(logPath, async (url) => {
			process.stderr.write = (chunk) => {
				written.push(String(chunk));
				return true;
			};
			try {
				const response = await postLogs(url, otlpBody([apiRequest()]));
				await response.arrayBuffer();

				assert.equal(response.status, 200);
			} finally {
				process.stderr.write = originalWrite;
			}

			const health = await fetch(`${url}/health`);
			await health.arrayBuffer();
			assert.equal(health.status, 200, 'still serving after a failed write');
		});

		assert.ok(
			written.some((line) => line.startsWith(`${RECEIVER_ID}: cannot append to ${logPath}`)),
			`stderr: ${JSON.stringify(written)}`,
		);
	} finally {
		process.stderr.write = originalWrite;
		rmSync(dir, { recursive: true, force: true });
	}
});

test('the receiver CLI exits 1 with a message on stderr when its port is taken', async () => {
	const holder = createServer();
	const held = await new Promise((resolve) => {
		holder.once('error', () => resolve(false));
		holder.listen(4318, 'localhost', () => resolve(true));
	});
	try {
		const result = spawnSync(process.execPath, [fileURLToPath(new URL('./otel-receiver.mjs', import.meta.url))], {
			encoding: 'utf8',
			timeout: 10000,
		});

		assert.equal(result.status, 1, `status ${result.status}, signal ${result.signal}, stderr ${result.stderr}`);
		assert.match(result.stderr, new RegExp(`^${RECEIVER_ID}: .*EADDRINUSE`));
	} finally {
		if (held) await new Promise((resolve) => holder.close(resolve));
	}
});

const REPOSITORY_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const COPY_RECEIVER_ID = 'zz-otel-receiver';
const COPY_EVENTS_LOG = ['.cache', 'zz-telemetry', 'zz-events.jsonl'];

function harnessCopy(editBinding) {
	const root = tempDir();
	cpSync(join(REPOSITORY_ROOT, 'scripts', 'harness'), join(root, 'scripts', 'harness'), { recursive: true });
	mkdirSync(join(root, 'harness'), { recursive: true });
	const binding = parseYaml(readFileSync(join(REPOSITORY_ROOT, 'harness', 'project.yaml'), 'utf8'));
	editBinding(binding);
	writeFileSync(join(root, 'harness', 'project.yaml'), stringifyYaml(binding, { lineWidth: 0 }));
	symlinkSync(join(REPOSITORY_ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
	return root;
}

function harnessCopyWithTelemetry() {
	return harnessCopy((binding) => {
		binding.telemetry = { receiver_id: COPY_RECEIVER_ID, events_log: `~/${COPY_EVENTS_LOG.join('/')}` };
	});
}

test('the receiver CLI exits 1 naming telemetry on stderr when the project binding has no telemetry section', () => {
	const root = harnessCopy((binding) => {
		delete binding.telemetry;
	});
	try {
		const result = spawnSync(process.execPath, [join(root, 'scripts', 'harness', 'otel-receiver.mjs')], {
			encoding: 'utf8',
			timeout: 10000,
		});
		assert.equal(result.status, 1, `status ${result.status}, signal ${result.signal}, stderr ${result.stderr}`);
		assert.ok(result.stderr.startsWith('otel-receiver: harness/project.yaml: telemetry needs receiver_id and events_log as scalars'), result.stderr);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

async function probeCopy(root, options) {
	const receiver = await import(pathToFileURL(join(root, 'scripts', 'harness', 'otel-receiver.mjs')).href);
	const server = receiver.createReceiver(options);
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	try {
		const response = await fetch(`http://127.0.0.1:${server.address().port}/health`);
		return await response.json();
	} finally {
		server.closeAllConnections();
		await new Promise((resolve) => server.close(resolve));
	}
}

test('the health probe answers with the receiver id of the project binding', async () => {
	const root = harnessCopyWithTelemetry();
	try {
		const logPath = join(root, 'otel-events.jsonl');
		assert.deepEqual(await probeCopy(root, { logPath }), { receiver: COPY_RECEIVER_ID, logPath });
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the receiver writes by default to the events log of the project binding under the home directory', async () => {
	const root = harnessCopyWithTelemetry();
	try {
		const body = await probeCopy(root, {});
		assert.equal(body.logPath, join(homedir(), ...COPY_EVENTS_LOG));
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('the health probe identifies the receiver', async () => {
	const dir = tempDir();
	const logPath = join(dir, 'otel-events.jsonl');
	try {
		await withReceiver(logPath, async (url) => {
			const response = await fetch(`${url}/health`);
			const body = await response.json();

			assert.equal(response.status, 200);
			assert.equal(body.receiver, RECEIVER_ID);
			assert.equal(body.logPath, logPath);
			assert.equal(existsSync(logPath), false, 'the probe writes no log');
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
