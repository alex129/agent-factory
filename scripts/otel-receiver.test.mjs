import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { FIXTURE_DIR, PACKAGE_DIR } from './fixture-project.mjs';

const FIXTURE_BINDING_TEXT = readFileSync(join(FIXTURE_DIR, 'harness', 'project.yaml'), 'utf8');
const FIXTURE_TELEMETRY = parseYaml(FIXTURE_BINDING_TEXT).telemetry;

function createBindingProject() {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'otel-receiver-project-')));
	cpSync(join(PACKAGE_DIR, 'scripts'), join(root, 'agent-factory', 'scripts'), { recursive: true });
	mkdirSync(join(root, 'harness'), { recursive: true });
	writeFileSync(join(root, 'harness', 'project.yaml'), FIXTURE_BINDING_TEXT);
	return root;
}

const PROJECT_ROOT = createBindingProject();
const PROJECT_SCRIPTS = join(PROJECT_ROOT, 'agent-factory', 'scripts');

const { pruneEventsLog, RECEIVER_HOST, RECEIVER_PORT, RECEIVER_PORT_VARIABLE, receiverPort } = await import(
	pathToFileURL(join(PROJECT_SCRIPTS, 'otel-receiver.ts')).href
);

const RECEIVER_ID = FIXTURE_TELEMETRY.receiver_id;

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
		return await import(pathToFileURL(join(PROJECT_SCRIPTS, 'otel-receiver.ts')).href);
	} catch (error) {
		return { loadError: error };
	}
}

async function withReceiver(logPath, run) {
	const receiver = await loadReceiver();
	assert.equal(
		typeof receiver.createReceiver,
		'function',
		`the receiver module exports createReceiver: ${receiver.loadError?.message ?? 'export missing'}`,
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

const CLI_USAGE = 'usage: node .agent-factory/bin/otel-receiver.mjs [--port <n>] [--log <path>]';
const CLI_TEST_TIMEOUT_MS = 30000;
const CLI_EXIT_DEADLINE_MS = 20000;

async function freePort() {
	const probe = createServer();
	await new Promise((resolve) => probe.listen(0, 'localhost', resolve));
	const { port } = probe.address();
	await new Promise((resolve) => probe.close(resolve));
	return port;
}

const REPOSITORY_ROOT = PROJECT_ROOT;

async function runReceiverCli(args, { cwd, root = REPOSITORY_ROOT, exitDeadlineMs = CLI_EXIT_DEADLINE_MS, seedHome = () => {} } = {}) {
	const script = join(root, 'agent-factory', 'scripts', 'otel-receiver.ts');
	const address = join(dirname(script), 'otel-receiver-address.ts');
	const declared = /\bconst RECEIVER_PORT = (\d+);/.exec(readFileSync(address, 'utf8'));
	assert.notEqual(declared, null, `${address} no longer declares RECEIVER_PORT`);
	const productionPort = Number(declared[1]);
	const givenPorts = args.flatMap((arg, index) => (arg === '--port' ? [args[index + 1]] : []));
	assert.ok(
		givenPorts.every((value) => Number(value) !== productionPort),
		`the receiver CLI never runs on its production port: ${args.join(' ')}`,
	);
	const port = givenPorts.length === 0 ? await freePort() : null;
	const home = tempDir();
	seedHome(home);
	let stderr = '';
	const child = spawn(process.execPath, [script, ...(port === null ? [] : ['--port', String(port)]), ...args], {
		cwd: cwd ?? home,
		env: { ...process.env, HOME: home },
		stdio: ['ignore', 'ignore', 'pipe'],
		timeout: exitDeadlineMs,
		killSignal: 'SIGKILL',
	});
	child.stderr.setEncoding('utf8');
	child.stderr.on('data', (chunk) => {
		stderr += chunk;
	});
	const exited = new Promise((resolve) => child.once('close', (code, signal) => resolve({ code, signal, stderr })));
	const stderrIncludes = (expected) =>
		new Promise((resolve) => {
			const check = () => {
				if (stderr.includes(expected)) resolve(stderr);
			};
			child.stderr.on('data', check);
			check();
		});
	const stop = async () => {
		child.kill();
		await exited;
		rmSync(home, { recursive: true, force: true });
	};
	return { home, port, exited, stderrIncludes, stop };
}

async function withCli(args, options, run) {
	const cli = await runReceiverCli(args, options);
	try {
		await run(cli);
	} finally {
		await cli.stop();
	}
}

test('the receiver CLI exits 1 with the EADDRINUSE message and never creates its events log when its port is taken', {
	timeout: CLI_TEST_TIMEOUT_MS,
}, async () => {
	const dir = tempDir();
	const logPath = join(dir, 'events.jsonl');
	const holder = createServer();
	await new Promise((resolve) => holder.listen(0, 'localhost', resolve));
	const { address, port } = holder.address();
	try {
		await withCli(['--port', String(port), '--log', logPath], {}, async ({ exited }) => {
			const result = await exited;

			assert.equal(result.code, 1, `code ${result.code}, signal ${result.signal}, stderr ${result.stderr}`);
			assert.equal(result.stderr, `${RECEIVER_ID}: listen EADDRINUSE: address already in use ${address}:${port}\n`);
			assert.equal(existsSync(logPath), false, 'a failed bind creates no events log');
		});
	} finally {
		await new Promise((resolve) => holder.close(resolve));
		rmSync(dir, { recursive: true, force: true });
	}
});

test('the receiver CLI exits 2 with the exact usage message on an invalid port, a missing value or an unknown argument', {
	timeout: CLI_TEST_TIMEOUT_MS,
}, async () => {
	const dir = tempDir();
	const cases = [
		[['--port', 'abc'], 'otel-receiver: --port needs an integer from 1 to 65535, got abc'],
		[['--port', '0'], 'otel-receiver: --port needs an integer from 1 to 65535, got 0'],
		[['--port', '65536'], 'otel-receiver: --port needs an integer from 1 to 65535, got 65536'],
		[['--port', '-1'], 'otel-receiver: --port needs an integer from 1 to 65535, got -1'],
		[['--port', '1.5'], 'otel-receiver: --port needs an integer from 1 to 65535, got 1.5'],
		[['--log'], 'otel-receiver: --log needs a value'],
		[['--port'], 'otel-receiver: --port needs a value'],
		[['--port', '--log', join(dir, 'events.jsonl')], 'otel-receiver: --port needs a value'],
		[['--log', '--port', '1234'], 'otel-receiver: --log needs a value'],
		[['--bogus'], 'otel-receiver: unknown argument: --bogus'],
	];
	try {
		for (const [args, message] of cases) {
			await withCli(args, {}, async ({ exited }) => {
				const result = await exited;

				assert.equal(result.code, 2, `${args.join(' ')}: code ${result.code}, signal ${result.signal}, stderr ${result.stderr}`);
				assert.equal(result.stderr, `${message}\n${CLI_USAGE}\n`, `${args.join(' ')}: stderr`);
			});
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

const LEADING_ZERO_EXIT_DEADLINE_MS = 5000;

test('the receiver CLI exits 2 with the exact usage message on a --port with a leading zero', { timeout: CLI_TEST_TIMEOUT_MS }, async () => {
	const port = await freePort();
	for (const value of [`0${port}`, `00${port}`]) {
		await withCli(['--port', value], { exitDeadlineMs: LEADING_ZERO_EXIT_DEADLINE_MS }, async ({ exited }) => {
			const result = await exited;

			assert.equal(result.code, 2, `${value}: code ${result.code}, signal ${result.signal}, stderr ${result.stderr}`);
			assert.equal(result.stderr, `otel-receiver: --port needs an integer from 1 to 65535, got ${value}\n${CLI_USAGE}\n`, `${value}: stderr`);
		});
	}
});

const COPY_RECEIVER_ID = 'zz-otel-receiver';
const COPY_EVENTS_LOG = ['.cache', 'zz-telemetry', 'zz-events.jsonl'];

function harnessCopy(editBinding) {
	const root = tempDir();
	cpSync(join(PACKAGE_DIR, 'scripts'), join(root, 'agent-factory', 'scripts'), { recursive: true });
	mkdirSync(join(root, 'harness'), { recursive: true });
	const binding = parseYaml(FIXTURE_BINDING_TEXT);
	editBinding(binding);
	writeFileSync(join(root, 'harness', 'project.yaml'), stringifyYaml(binding, { lineWidth: 0 }));
	return root;
}

function harnessCopyWithTelemetry() {
	return harnessCopy((binding) => {
		binding.telemetry = { receiver_id: COPY_RECEIVER_ID, events_log: `~/${COPY_EVENTS_LOG.join('/')}` };
	});
}

test('the receiver CLI exits 1 naming telemetry on stderr when the project binding has no telemetry section', {
	timeout: CLI_TEST_TIMEOUT_MS,
}, async () => {
	const root = harnessCopy((binding) => {
		delete binding.telemetry;
	});
	try {
		await withCli([], { root }, async ({ exited }) => {
			const result = await exited;

			assert.equal(result.code, 1, `code ${result.code}, signal ${result.signal}, stderr ${result.stderr}`);
			assert.ok(
				result.stderr.startsWith('otel-receiver: harness/project.yaml: telemetry needs receiver_id and events_log as scalars'),
				result.stderr,
			);
		});
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

async function probeCopy(root, options) {
	const receiver = await import(pathToFileURL(join(root, 'agent-factory', 'scripts', 'otel-receiver.ts')).href);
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

const CLI_READY_DEADLINE_MS = 10000;
const CLI_POLL_INTERVAL_MS = 50;

function bindingEventsLog(home) {
	const binding = parseYaml(FIXTURE_BINDING_TEXT);
	return join(home, binding.telemetry.events_log.replace(/^~\//, ''));
}

async function cliHealth(port, exited, { deadlineMs = CLI_READY_DEADLINE_MS } = {}) {
	const deadline = Date.now() + deadlineMs;
	let lastError = null;
	while (Date.now() < deadline) {
		const outcome = await Promise.race([
			fetch(`http://localhost:${port}/health`).then(
				(response) => response.json(),
				(error) => ({ unreachable: error }),
			),
			exited.then((exit) => ({ exit })),
		]);
		if (outcome.exit) throw new Error(`receiver CLI exited before answering: ${JSON.stringify(outcome.exit)}`);
		if (!outcome.unreachable) return outcome;
		lastError = outcome.unreachable;
		await delay(CLI_POLL_INTERVAL_MS);
	}
	throw new Error(`receiver CLI never answered on port ${port}: ${lastError?.cause?.message ?? lastError?.message}`);
}

test('the receiver CLI creates its empty events log with its parent directories once listening on the --port it was given', {
	timeout: CLI_TEST_TIMEOUT_MS,
}, async () => {
	const dir = tempDir();
	const port = await freePort();
	const logPath = join(dir, 'nested', 'deeper', 'events.jsonl');
	try {
		await withCli(['--port', String(port), '--log', logPath], {}, async ({ exited }) => {
			const health = await cliHealth(port, exited);

			assert.deepEqual(health, { receiver: RECEIVER_ID, logPath });
			assert.equal(existsSync(logPath), true, `events log created once listening: ${logPath}`);
			assert.equal(readFileSync(logPath, 'utf8'), '');
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('the receiver CLI keeps the content of an existing events log when it starts again', { timeout: CLI_TEST_TIMEOUT_MS }, async () => {
	const dir = tempDir();
	const port = await freePort();
	const logPath = join(dir, 'events.jsonl');
	const previousEvents = '{"sessionId":"s1","event":"api_request"}\n{"sessionId":"s1","event":"api_request"}\n';
	writeFileSync(logPath, previousEvents);
	try {
		await withCli(['--port', String(port), '--log', logPath], {}, async ({ exited }) => {
			const health = await cliHealth(port, exited);

			assert.equal(health.logPath, logPath);
			assert.equal(readFileSync(logPath, 'utf8'), previousEvents);
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('the receiver CLI expands a --log under ~/ to HOME and appends the posted api_request events there', {
	timeout: CLI_TEST_TIMEOUT_MS,
}, async () => {
	const port = await freePort();
	await withCli(['--port', String(port), '--log', '~/telemetry/events.jsonl'], {}, async ({ exited, home }) => {
		const logPath = join(home, 'telemetry', 'events.jsonl');
		const health = await cliHealth(port, exited);
		const response = await postLogs(`http://localhost:${port}`, otlpBody([apiRequest()]));
		await response.arrayBuffer();

		assert.equal(health.logPath, logPath);
		assert.equal(response.status, 200);
		const lines = readFileSync(logPath, 'utf8').split('\n').filter(Boolean);
		assert.equal(lines.length, 1, `lines: ${JSON.stringify(lines)}`);
		assert.equal(JSON.parse(lines[0]).agentId, 'agent-impl-1');
	});
});

test('the receiver CLI resolves a relative --log against its working directory and appends the posted api_request events there', {
	timeout: CLI_TEST_TIMEOUT_MS,
}, async () => {
	const cwd = tempDir();
	const port = await freePort();
	const logPath = join(cwd, 'relative', 'events.jsonl');
	try {
		await withCli(['--port', String(port), '--log', 'relative/events.jsonl'], { cwd }, async ({ exited }) => {
			const health = await cliHealth(port, exited);
			const response = await postLogs(`http://localhost:${port}`, otlpBody([apiRequest()]));
			await response.arrayBuffer();

			assert.equal(health.logPath, logPath);
			assert.equal(response.status, 200);
			assert.equal(readFileSync(logPath, 'utf8').split('\n').filter(Boolean).length, 1);
		});
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
});

test('the receiver CLI without --port or --log listens on the free port runReceiverCli adds and creates the events log of the project binding under HOME', {
	timeout: CLI_TEST_TIMEOUT_MS,
}, async () => {
	await withCli([], {}, async ({ exited, home, port }) => {
		const logPath = bindingEventsLog(home);
		assert.equal(typeof port, 'number', `runReceiverCli added no --port: ${port}`);
		const health = await cliHealth(port, exited);

		assert.deepEqual(health, { receiver: RECEIVER_ID, logPath });
		assert.equal(existsSync(logPath), true, `default events log created once listening: ${logPath}`);
		assert.equal(readFileSync(logPath, 'utf8'), '');
	});
});

test('runReceiverCli ignores a home or env option, runs the receiver CLI with a fresh temporary HOME and never removes the caller directory', {
	timeout: CLI_TEST_TIMEOUT_MS,
}, async () => {
	const sentinel = tempDir();
	const marker = join(sentinel, 'marker');
	writeFileSync(marker, 'sentinel');
	try {
		let cliHome = null;
		await withCli([], { home: sentinel, env: { HOME: sentinel } }, async ({ exited, home, port }) => {
			cliHome = home;
			const health = await cliHealth(port, exited);

			assert.notEqual(home, sentinel);
			assert.notEqual(home, homedir());
			assert.equal(home.startsWith(realpathSync(tmpdir())), true, `HOME ${home} is not under the temporary directory`);
			assert.equal(health.logPath, bindingEventsLog(home));
		});

		assert.equal(readFileSync(marker, 'utf8'), 'sentinel', 'the caller directory survives stop()');
		assert.notEqual(cliHome, null);
		assert.equal(existsSync(cliHome), false, `stop() removes the HOME runReceiverCli created: ${cliHome}`);
	} finally {
		rmSync(sentinel, { recursive: true, force: true });
	}
});

test('runReceiverCli kills a receiver CLI still running at its exit deadline so its exit never stays pending', {
	timeout: CLI_TEST_TIMEOUT_MS,
}, async () => {
	await withCli([], { exitDeadlineMs: 500 }, async ({ exited }) => {
		const result = await exited;

		assert.equal(result.code, null, `code ${result.code}, signal ${result.signal}, stderr ${result.stderr}`);
		assert.equal(result.signal, 'SIGKILL');
	});
});

test('cliHealth waits between attempts and gives up at its deadline when the receiver never answers', { timeout: CLI_TEST_TIMEOUT_MS }, async () => {
	const refuser = createServer();
	let attempts = 0;
	refuser.on('connection', (socket) => {
		attempts += 1;
		socket.destroy();
	});
	await new Promise((resolve) => refuser.listen(0, 'localhost', resolve));
	const deadlineMs = 300;
	try {
		await assert.rejects(cliHealth(refuser.address().port, new Promise(() => {}), { deadlineMs }), /receiver CLI never answered on port/);

		assert.ok(attempts >= 2, `attempts: ${attempts}`);
		assert.ok(attempts <= Math.ceil(deadlineMs / CLI_POLL_INTERVAL_MS) + 1, `attempts: ${attempts}`);
	} finally {
		await new Promise((resolve) => refuser.close(resolve));
	}
});

test('the receiver CLI reports on stderr an events log it cannot create and keeps listening', { timeout: CLI_TEST_TIMEOUT_MS }, async () => {
	const dir = tempDir();
	const port = await freePort();
	writeFileSync(join(dir, 'blocker'), 'not a directory');
	const logPath = join(dir, 'blocker', 'events.jsonl');
	const expectedPrefix = `${RECEIVER_ID}: cannot create ${logPath}: `;
	try {
		await withCli(['--port', String(port), '--log', logPath], {}, async ({ exited, stderrIncludes }) => {
			const outcome = await Promise.race([stderrIncludes(expectedPrefix).then((stderr) => ({ stderr })), exited.then((exit) => ({ exit }))]);
			assert.equal(outcome.exit, undefined, `receiver CLI exited: ${JSON.stringify(outcome.exit)}`);
			const { stderr } = outcome;
			const health = await cliHealth(port, exited);

			assert.ok(stderr.startsWith(expectedPrefix), `stderr: ${JSON.stringify(stderr)}`);
			assert.equal(stderr.split('\n').filter(Boolean).length, 1, `stderr: ${JSON.stringify(stderr)}`);
			assert.deepEqual(health, { receiver: RECEIVER_ID, logPath });
			assert.equal(existsSync(logPath), false);
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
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

const RECEIVER_CLI_GUARDRAIL =
	'no harness test names the receiver script outside runReceiverCli, and the file that holds runReceiverCli never names the production port';
const GUARDRAIL_MARKER = '\ntest(RECEIVER_CLI_GUARDRAIL,';
const RECEIVER_HELPER = 'runReceiverCli';
const HELPER_FILE = 'otel-receiver.test.mjs';
const RECEIVER_REFERENCE = /(?<![\w-])otel-receiver(?=['"`])|receiver\.mjs|(?<!start-otel-)receiver\.ts/g;
const HELPER_DEFINITION = new RegExp(`\\bfunction ${RECEIVER_HELPER}\\(`, 'g');
const CLOSING = { '(': ')', '{': '}', '[': ']' };

function closingQuoteIndex(source, openIndex) {
	const quote = source[openIndex];
	let index = openIndex + 1;
	while (index < source.length && source[index] !== quote) {
		if (source[index] === '\\') index += 1;
		index += 1;
	}
	return index;
}

function closingIndex(source, openIndex) {
	const open = source[openIndex];
	const close = CLOSING[open];
	let depth = 0;
	for (let index = openIndex; index < source.length; index += 1) {
		const char = source[index];
		if (char === '\\') index += 1;
		else if (char === "'" || char === '"' || char === '`') index = closingQuoteIndex(source, index);
		else if (char === open) depth += 1;
		else if (char === close) {
			depth -= 1;
			if (depth === 0) return index;
		}
	}
	return source.length - 1;
}

function withoutGuardrailTest(source) {
	const start = source.lastIndexOf(GUARDRAIL_MARKER);
	if (start === -1) return source;
	const end = source.indexOf('\n});', start + 1);
	const stop = end === -1 ? source.length : end + 4;
	return `${source.slice(0, start)}${source.slice(start, stop).replace(/[^\n]/g, ' ')}${source.slice(stop)}`;
}

function lineOf(source, index) {
	return source.slice(0, index).split('\n').length;
}

function spanAfter(source, openIndex) {
	return { start: openIndex, end: closingIndex(source, openIndex) };
}

function helperDefinitions(source) {
	return [...source.matchAll(HELPER_DEFINITION)].map((match) => {
		const paramsEnd = closingIndex(source, match.index + match[0].length - 1);
		return { start: match.index, end: spanAfter(source, source.indexOf('{', paramsEnd)).end };
	});
}

function importSpans(source) {
	return [...source.matchAll(/\bimport\(/g)].map((match) => spanAfter(source, match.index + match[0].length - 1));
}

function isDocumentationText(source, match) {
	const lineStart = source.lastIndexOf('\n', match.index) + 1;
	const lineEnd = source.indexOf('\n', match.index);
	const before = source.slice(lineStart, match.index);
	const after = source.slice(match.index + match[0].length, lineEnd === -1 ? source.length : lineEnd);
	const markdownCode = /['"][^'"]*`scripts\/otel-$/.test(before) && /^`/.test(after);
	const usageMessage = /['"]usage: node \.agent-factory\/bin\/otel-$/.test(before) && /^ \[/.test(after);
	return markdownCode || usageMessage;
}

function receiverScriptViolations(file, source, { holdsHelper, productionPort }) {
	const scanned = holdsHelper ? withoutGuardrailTest(source) : source;
	const definitions = helperDefinitions(scanned);
	const helper = holdsHelper && definitions.length === 1 ? definitions[0] : null;
	const imports = importSpans(scanned);
	const inside = (span, index) => span.start < index && index < span.end;
	const references = [...scanned.matchAll(RECEIVER_REFERENCE)].filter(
		(match) =>
			!(helper !== null && inside(helper, match.index)) && !imports.some((span) => inside(span, match.index)) && !isDocumentationText(scanned, match),
	);
	const callsHelper = holdsHelper || scanned.includes(`${RECEIVER_HELPER}(`);
	return [
		...(holdsHelper && helper === null ? [`${file}: defines ${RECEIVER_HELPER} ${definitions.length} times, not once`] : []),
		...(callsHelper && new RegExp(`\\b${productionPort}\\b`).test(scanned) ? [`${file}: names the production port ${productionPort}`] : []),
		...references.map((match) => `${file}:${lineOf(scanned, match.index)}: names the receiver script outside ${RECEIVER_HELPER}`),
	];
}

test(RECEIVER_CLI_GUARDRAIL, { timeout: CLI_TEST_TIMEOUT_MS }, async () => {
	const receiverSource = readFileSync(fileURLToPath(new URL('./otel-receiver-address.ts', import.meta.url)), 'utf8');
	const declared = /\bconst RECEIVER_PORT = (\d+);/.exec(receiverSource);
	assert.notEqual(declared, null, 'scripts/otel-receiver-address.ts no longer declares RECEIVER_PORT');
	const port = declared[1];
	const scan = (file, source, holdsHelper = false) => receiverScriptViolations(file, source, { holdsHelper, productionPort: port });
	const outside = (file, lines) => lines.map((line) => `${file}:${line}: names the receiver script outside ${RECEIVER_HELPER}`);

	const harnessDir = join(PACKAGE_DIR, 'scripts');
	const testFiles = readdirSync(harnessDir).filter((name) => name.endsWith('.test.mjs'));
	assert.ok(testFiles.includes(HELPER_FILE), `${HELPER_FILE} is not among the harness tests`);
	assert.deepEqual(
		testFiles.flatMap((name) => scan(`scripts/${name}`, readFileSync(join(harnessDir, name), 'utf8'), name === HELPER_FILE)),
		[],
	);

	const ownSource = readFileSync(fileURLToPath(import.meta.url), 'utf8');
	const [helper] = helperDefinitions(withoutGuardrailTest(ownSource));
	const helperText = ownSource.slice(helper.start, helper.end + 1);
	assert.match(helperText, /\benv: \{ \.\.\.process\.env, HOME: home \},/);
	assert.match(helperText, /\n\tconst home = tempDir\(\);\n/);
	assert.equal(helperText.match(/\bhome\s*=(?!=)/g)?.length, 1, helperText);
	assert.equal(helperText.match(/\bHOME\b/g)?.length, 1, helperText);
	assert.deepEqual(helperText.match(/\brmSync\([^,)]*/g), ['rmSync(home'], helperText);
	assert.match(helperText, /\btimeout: exitDeadlineMs,\n\t\tkillSignal: 'SIGKILL',/);
	assert.match(helperText, /\bexitDeadlineMs = CLI_EXIT_DEADLINE_MS\b/);
	assert.ok(CLI_EXIT_DEADLINE_MS < CLI_TEST_TIMEOUT_MS, `${CLI_EXIT_DEADLINE_MS} >= ${CLI_TEST_TIMEOUT_MS}`);
	for (const args of [
		['--port', port],
		['--log', 'events.jsonl', '--port', `0${port}`],
		['--port', '9', '--port', port],
	]) {
		await assert.rejects(
			async () => {
				const cli = await runReceiverCli(args);
				await cli.stop();
			},
			/the receiver CLI never runs on its production port/,
			args.join(' '),
		);
	}

	const renamed = scan(HELPER_FILE, ownSource.replace('async function runReceiverCli(', 'async function launchReceiver('), true);
	assert.equal(renamed[0], `${HELPER_FILE}: defines ${RECEIVER_HELPER} 0 times, not once`);
	assert.ok(
		renamed.slice(1).length > 0 && renamed.slice(1).every((violation) => violation.endsWith(`names the receiver script outside ${RECEIVER_HELPER}`)),
		JSON.stringify(renamed),
	);
	const directLine = ownSource.split('\n').length + 2;
	assert.deepEqual(
		scan(
			HELPER_FILE,
			`${ownSource}\ntest('direct', () => {\n\tspawnSync(process.execPath, [join(REPOSITORY_ROOT, 'scripts', 'otel-receiver.mjs')]);\n});\n`,
			true,
		),
		outside(HELPER_FILE, [directLine]),
	);
	const helperScriptLine = lineOf(ownSource, ownSource.indexOf('otel-receiver.ts', helper.start));
	assert.deepEqual(scan(HELPER_FILE, `${ownSource}\nasync function runReceiverCli() {}\n`, true), [
		`${HELPER_FILE}: defines ${RECEIVER_HELPER} 2 times, not once`,
		...outside(HELPER_FILE, [helperScriptLine]),
	]);
	assert.deepEqual(scan(HELPER_FILE, `${ownSource}\nconst PRODUCTION = ${port};\n`, true), [`${HELPER_FILE}: names the production port ${port}`]);

	const script = "const RECEIVER_SCRIPT = fileURLToPath(new URL('./otel-receiver.mjs', import.meta.url));";
	const cases = [
		[
			'f2-repro.test.mjs',
			[
				script,
				"test('a', () => {",
				"\tspawnSync(process.execPath, [RECEIVER_SCRIPT, '--port', '9'], { env: { HOME: home, ...process.env } });",
				'});',
			],
			[1],
		],
		[
			'f3-repro.test.mjs',
			[
				script,
				"test('b', () => {",
				"\tspawnSync(process.execPath, [RECEIVER_SCRIPT, '--port', String(p)], { env: { ...process.env, HOME: home } });",
				'\tspawnSync(process.execPath, [RECEIVER_SCRIPT], { env: { ...process.env, HOME: home } });',
				'});',
			],
			[1],
		],
		[
			'f3-inline.test.mjs',
			[
				"test('b', () => {",
				"\tspawnSync(process.execPath, [join(dir, 'otel-receiver.mjs'), '--port', String(p)], { env: { ...process.env, HOME: home } });",
				"\tspawnSync(process.execPath, [join(dir, 'otel-receiver.mjs')], { env: { ...process.env, HOME: home } });",
				'});',
			],
			[2, 3],
		],
		[
			'f1-multiline-const.test.mjs',
			[
				'const RECEIVER_SCRIPT =',
				"\tfileURLToPath(new URL('./otel-receiver.mjs', import.meta.url));",
				"test('a', () => {",
				"\tspawnSync(process.execPath, [RECEIVER_SCRIPT, '--port', '9'], { env: { ...process.env, HOME: home } });",
				'});',
			],
			[2],
		],
		[
			'f1-let.test.mjs',
			['let script;', "script = join('scripts', 'otel-receiver.mjs');", "test('a', () => spawn(process.execPath, [script]));"],
			[2],
		],
		['f1-var-split.test.mjs', ["var script = 'scripts/otel-' + 'receiver.mjs';", "var other = 'scripts/' + 'otel-receiver' + '.mjs';"], [1, 2]],
		['split.test.mjs', ["var script = 'scripts/otel-' + 'receiver.ts';"], [1]],
		[
			'f1-exec.test.mjs',
			[
				"test('a', () => {",
				"\texecSync('node scripts/otel-receiver.mjs --port 9', { env: { ...process.env, HOME: home } });",
				"\texec('node ' + dir + '/otel-receiver.mjs');",
				"\texecSync('usage: node x; node scripts/otel-receiver.mjs');",
				'});',
			],
			[2, 3, 4],
		],
		[
			'f4-real-home.test.mjs',
			[
				'const realHome = homedir();',
				"test('a', () => spawn(process.execPath, [join(root, 'otel-receiver.mjs'), '--port', '9'], { env: { ...process.env, HOME: realHome } }));",
			],
			[2],
		],
	];
	for (const [file, lines, expected] of cases) {
		assert.deepEqual(scan(file, lines.join('\n')), outside(file, expected), file);
	}

	const allowed = [
		'async function runReceiverCli(args) {',
		"\tconst script = join(root, 'scripts', 'otel-receiver.mjs');",
		'\treturn spawn(process.execPath, [script, ...args]);',
		'}',
		"test('ok', async () => {",
		"\tawait import('./otel-receiver.mjs');",
		"\tawait import(pathToFileURL(join(root, 'scripts', 'otel-receiver.mjs')).href);",
		"\tassert.equal(stderr, 'usage: node .agent-factory/bin/otel-receiver.mjs [--port <n>]');",
		"\tassert.ok(text.includes('`scripts/otel-receiver.mjs`'));",
		"\tassert.equal(id, 'fluxput-otel-receiver');",
		"\tawait runReceiverCli(['--port', '9']);",
		'});',
	].join('\n');
	assert.deepEqual(scan('helper.test.mjs', allowed, true), []);
	assert.deepEqual(scan('other.test.mjs', allowed), outside('other.test.mjs', [2]));
});

const DAY_MS = 24 * 60 * 60 * 1000;

test('receiverPort returns the HARNESS_OTEL_RECEIVER_PORT value from 1 to 65535 and the default port for any other value', () => {
	for (const [value, expected] of [
		['1', 1],
		['8080', 8080],
		['65535', 65535],
		[undefined, RECEIVER_PORT],
		['', RECEIVER_PORT],
		['0', RECEIVER_PORT],
		['-1', RECEIVER_PORT],
		['01', RECEIVER_PORT],
		['0080', RECEIVER_PORT],
		['+80', RECEIVER_PORT],
		[' 80', RECEIVER_PORT],
		['1e3', RECEIVER_PORT],
		['1.5', RECEIVER_PORT],
		['abc', RECEIVER_PORT],
		['65536', RECEIVER_PORT],
	]) {
		const env = value === undefined ? {} : { [RECEIVER_PORT_VARIABLE]: value };

		assert.equal(receiverPort(env), expected, `${JSON.stringify(value)}`);
	}
	assert.equal(RECEIVER_PORT_VARIABLE, 'HARNESS_OTEL_RECEIVER_PORT');
});

function eventLine(timestamp, sessionId) {
	return `${JSON.stringify({ timestamp, sessionId })}\n`;
}

async function refusesConnections(port) {
	try {
		const response = await fetch(`http://${RECEIVER_HOST}:${port}/health`);
		await response.arrayBuffer();
		return false;
	} catch {
		return true;
	}
}

test('the receiver CLI ignores HARNESS_OTEL_RECEIVER_PORT and listens only on the --port it was given', {
	timeout: CLI_TEST_TIMEOUT_MS,
}, async () => {
	const dir = tempDir();
	const logPath = join(dir, 'events.jsonl');
	const port = await freePort();
	const variablePort = await freePort();
	const previous = process.env[RECEIVER_PORT_VARIABLE];
	process.env[RECEIVER_PORT_VARIABLE] = String(variablePort);
	try {
		await withCli(['--port', String(port), '--log', logPath], {}, async ({ exited }) => {
			const health = await cliHealth(port, exited);

			assert.deepEqual(health, { receiver: RECEIVER_ID, logPath });
			assert.equal(await refusesConnections(variablePort), true, `the receiver CLI listens on ${RECEIVER_PORT_VARIABLE}=${variablePort}`);
		});
	} finally {
		if (previous === undefined) delete process.env[RECEIVER_PORT_VARIABLE];
		else process.env[RECEIVER_PORT_VARIABLE] = previous;
		rmSync(dir, { recursive: true, force: true });
	}
});

function agedEventsLog(now) {
	const recent = eventLine(new Date(now - DAY_MS).toISOString(), 'session-recent');
	const noTimestamp = `${JSON.stringify({ sessionId: 'session-no-timestamp' })}\n`;
	const nullTimestamp = eventLine(null, 'session-null-timestamp');
	const unparseable = eventLine('yesterday', 'session-bad-timestamp');
	const numeric = `${JSON.stringify({ timestamp: now, sessionId: 'session-numeric-timestamp' })}\n`;
	const edge = eventLine(new Date(now - 29 * DAY_MS).toISOString(), 'session-edge');
	const original = [
		eventLine(new Date(now - 31 * DAY_MS).toISOString(), 'session-old'),
		recent,
		'{not json\n',
		noTimestamp,
		'[1]\n',
		nullTimestamp,
		'null\n',
		'42\n',
		unparseable,
		'"text"\n',
		eventLine(new Date(now - 400 * DAY_MS).toISOString(), 'session-older'),
		numeric,
		'\n',
		edge,
	].join('');
	return { original, kept: `${recent}${noTimestamp}${nullTimestamp}${unparseable}${numeric}${edge}` };
}

function writeBindingEventsLog(home, content) {
	const logPath = bindingEventsLog(home);
	mkdirSync(dirname(logPath), { recursive: true });
	writeFileSync(logPath, content);
}

test('the receiver CLI prunes the binding events log under HOME once listening, keeping every JSON object event in order unless its string timestamp is older than 30 days, dropping non-object lines and leaving no temporary file', {
	timeout: CLI_TEST_TIMEOUT_MS,
}, async () => {
	const { original, kept } = agedEventsLog(Date.now());
	await withCli([], { seedHome: (home) => writeBindingEventsLog(home, original) }, async ({ exited, home, port }) => {
		const logPath = bindingEventsLog(home);
		const health = await cliHealth(port, exited);

		assert.equal(health.logPath, logPath);
		assert.equal(readFileSync(logPath, 'utf8'), kept);
		assert.deepEqual(
			readdirSync(dirname(logPath)).filter((name) => name.endsWith('.tmp')),
			[],
		);
	});
});

test('the receiver CLI never rewrites an explicit --log file: its old events and non-object lines stay byte-for-byte once listening', {
	timeout: CLI_TEST_TIMEOUT_MS,
}, async () => {
	const dir = tempDir();
	const logPath = join(dir, 'events.jsonl');
	const port = await freePort();
	const { original } = agedEventsLog(Date.now());
	writeFileSync(logPath, original);
	try {
		await withCli(['--port', String(port), '--log', logPath], {}, async ({ exited }) => {
			const health = await cliHealth(port, exited);

			assert.equal(health.logPath, logPath);
			assert.equal(readFileSync(logPath, 'utf8'), original);
			assert.deepEqual(
				readdirSync(dir).filter((name) => name.endsWith('.tmp')),
				[],
			);
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('the receiver CLI with --log never creates the binding events log under an empty HOME once listening', {
	timeout: CLI_TEST_TIMEOUT_MS,
}, async () => {
	const dir = tempDir();
	const logPath = join(dir, 'events.jsonl');
	const port = await freePort();
	try {
		await withCli(['--port', String(port), '--log', logPath], {}, async ({ exited, home }) => {
			const health = await cliHealth(port, exited);

			assert.equal(health.logPath, logPath);
			assert.equal(existsSync(logPath), true, `the --log file is created once listening: ${logPath}`);
			assert.equal(existsSync(bindingEventsLog(home)), false, `the binding events log is never created: ${bindingEventsLog(home)}`);
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('the receiver CLI with --log leaves the binding events log under HOME byte-for-byte untouched once listening, its 40-day-old event and non-object line included', {
	timeout: CLI_TEST_TIMEOUT_MS,
}, async () => {
	const dir = tempDir();
	const logPath = join(dir, 'events.jsonl');
	const port = await freePort();
	const seeded = `${eventLine(new Date(Date.now() - 40 * DAY_MS).toISOString(), 'session-stale')}[1]\n`;
	try {
		await withCli(
			['--port', String(port), '--log', logPath],
			{ seedHome: (home) => writeBindingEventsLog(home, seeded) },
			async ({ exited, home }) => {
				const health = await cliHealth(port, exited);

				assert.equal(health.logPath, logPath);
				assert.equal(readFileSync(bindingEventsLog(home), 'utf8'), seeded);
				assert.deepEqual(
					readdirSync(dirname(bindingEventsLog(home))).filter((name) => name.endsWith('.tmp')),
					[],
				);
			},
		);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('the receiver CLI leaves the binding events log byte-for-byte untouched, old events and non-object lines included, when its port is taken', {
	timeout: CLI_TEST_TIMEOUT_MS,
}, async () => {
	const { original } = agedEventsLog(Date.now());
	const holder = createServer();
	await new Promise((resolve) => holder.listen(0, 'localhost', resolve));
	const { port } = holder.address();
	try {
		await withCli(['--port', String(port)], { seedHome: (home) => writeBindingEventsLog(home, original) }, async ({ exited, home }) => {
			const result = await exited;

			assert.equal(result.code, 1, `code ${result.code}, signal ${result.signal}, stderr ${result.stderr}`);
			assert.match(result.stderr, /EADDRINUSE/);
			assert.equal(readFileSync(bindingEventsLog(home), 'utf8'), original);
		});
	} finally {
		await new Promise((resolve) => holder.close(resolve));
	}
});

test('the receiver CLI reports an unreadable binding events log on stderr as a failed prune and still answers /health', {
	timeout: CLI_TEST_TIMEOUT_MS,
}, async () => {
	await withCli(
		[],
		{ seedHome: (home) => mkdirSync(bindingEventsLog(home), { recursive: true }) },
		async ({ exited, home, port, stderrIncludes }) => {
			const logPath = bindingEventsLog(home);
			const expectedPrefix = `otel-receiver: cannot prune ${logPath}: `;
			const outcome = await Promise.race([stderrIncludes(expectedPrefix).then((stderr) => ({ stderr })), exited.then((exit) => ({ exit }))]);
			assert.equal(outcome.exit, undefined, `receiver CLI exited: ${JSON.stringify(outcome.exit)}`);
			const health = await cliHealth(port, exited);

			assert.ok(
				outcome.stderr.split('\n').some((line) => line.startsWith(expectedPrefix)),
				outcome.stderr,
			);
			assert.deepEqual(health, { receiver: RECEIVER_ID, logPath });
		},
	);
});

function capturedStderr(run) {
	const written = [];
	const originalWrite = process.stderr.write;
	process.stderr.write = (chunk) => {
		written.push(String(chunk));
		return true;
	};
	try {
		run();
	} finally {
		process.stderr.write = originalWrite;
	}
	return written;
}

test('pruneEventsLog does not throw and reports an unreadable or unwritable log on stderr', () => {
	const dir = tempDir();
	try {
		const unreadable = join(dir, 'unreadable.jsonl');
		mkdirSync(unreadable);
		const unwritable = join(dir, 'unwritable.jsonl');
		const stale = eventLine(new Date(Date.now() - 40 * DAY_MS).toISOString(), 'session-stale');
		writeFileSync(unwritable, stale);
		mkdirSync(`${unwritable}.${process.pid}.tmp`);

		for (const [label, logPath] of [
			['unreadable', unreadable],
			['unwritable', unwritable],
		]) {
			let written = [];
			assert.doesNotThrow(() => {
				written = capturedStderr(() => pruneEventsLog(logPath, new Date()));
			}, label);
			assert.equal(written.length, 1, `${label}: ${JSON.stringify(written)}`);
			assert.ok(written[0].startsWith(`otel-receiver: cannot prune ${logPath}: `), `${label}: ${written[0]}`);
		}
		assert.equal(readFileSync(unwritable, 'utf8'), stale, 'unwritable log unchanged');
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('pruneEventsLog creates no file and writes nothing on stderr when the log is missing', () => {
	const dir = tempDir();
	try {
		const logPath = join(dir, 'missing', 'otel-events.jsonl');

		const written = capturedStderr(() => pruneEventsLog(logPath, new Date()));

		assert.deepEqual(written, []);
		assert.equal(existsSync(logPath), false);
		assert.deepEqual(readdirSync(dir), []);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
