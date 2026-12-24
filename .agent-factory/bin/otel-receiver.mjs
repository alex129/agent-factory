import { createRequire as __createRequire } from 'node:module';
const require = __createRequire(import.meta.url);

// scripts/otel-receiver.ts
import path4 from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// scripts/otel-receiver-address.ts
var RECEIVER_HOST = "localhost";
var RECEIVER_PORT = 4318;
var RECEIVER_PORT_VARIABLE = "HARNESS_OTEL_RECEIVER_PORT";
var HEALTH_ROUTE = "/health";
var PORT_DIGITS = /^[1-9]\d*$/;
var MIN_PORT = 1;
var MAX_PORT = 65535;
var PORT_RANGE = `from ${MIN_PORT} to ${MAX_PORT}`;
function portFrom(text) {
  if (typeof text !== "string" || !PORT_DIGITS.test(text)) return null;
  const port = Number(text);
  return port >= MIN_PORT && port <= MAX_PORT ? port : null;
}
function receiverPort(env) {
  return portFrom(env[RECEIVER_PORT_VARIABLE]) ?? RECEIVER_PORT;
}

// scripts/otel-receiver/events-log.ts
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

// scripts/plain-object.ts
function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// scripts/otel-receiver/payload.ts
var API_REQUEST_BODY = "claude_code.api_request";
var API_REQUEST_EVENT = "api_request";
var FLATTENED_TEXT_FIELDS = {
  timestamp: "event.timestamp",
  sessionId: "session.id",
  agentId: "agent_id",
  querySource: "query_source",
  model: "model"
};
var FLATTENED_TOKEN_FIELDS = {
  input: "input_tokens",
  output: "output_tokens",
  cacheRead: "cache_read_tokens",
  cacheCreation: "cache_creation_tokens"
};
var ATTRIBUTE_VALUE_KINDS = ["stringValue", "intValue", "doubleValue", "boolValue"];
var listOf = (value) => Array.isArray(value) ? value : [];
function attributeValue(value) {
  if (!isPlainObject(value)) return null;
  const kind = ATTRIBUTE_VALUE_KINDS.find((name) => name in value);
  return kind === void 0 ? null : value[kind];
}
function recordAttributes(record) {
  const entries = listOf(record.attributes).filter((attribute) => isPlainObject(attribute) && typeof attribute.key === "string").map((attribute) => [attribute.key, attributeValue(attribute.value)]);
  return new Map(entries);
}
function isApiRequest(record, attributes) {
  return record.body?.stringValue === API_REQUEST_BODY || attributes.get("event.name") === API_REQUEST_EVENT;
}
var textOrNull = (value) => value === null || value === void 0 ? null : String(value);
function tokenCount(value) {
  const count = Number(value);
  return value === null || value === void 0 || !Number.isFinite(count) ? 0 : count;
}
function flattenApiRequest(attributes) {
  const text = Object.fromEntries(Object.entries(FLATTENED_TEXT_FIELDS).map(([field, key]) => [field, textOrNull(attributes.get(key))]));
  const tokens = Object.fromEntries(Object.entries(FLATTENED_TOKEN_FIELDS).map(([field, key]) => [field, tokenCount(attributes.get(key))]));
  return { ...text, ...tokens };
}
function apiRequestEvents(payload) {
  if (!isPlainObject(payload)) return [];
  return listOf(payload.resourceLogs).flatMap((resourceLog) => listOf(resourceLog?.scopeLogs)).flatMap((scopeLog) => listOf(scopeLog?.logRecords)).filter(isPlainObject).map((record) => ({ record, attributes: recordAttributes(record) })).filter(({ record, attributes }) => isApiRequest(record, attributes)).map(({ attributes }) => flattenApiRequest(attributes));
}
function parsePayload(body) {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

// scripts/otel-receiver/events-log.ts
var EVENTS_RETENTION_MS = 30 * 24 * 60 * 60 * 1e3;
var SCRIPT_NAME = "otel-receiver";
function appendEvents(receiverId, logPath, events) {
  if (events.length === 0) return;
  try {
    mkdirSync(path.dirname(logPath), { recursive: true });
    appendFileSync(logPath, events.map((event) => `${JSON.stringify(event)}
`).join(""));
  } catch (error) {
    process.stderr.write(`${receiverId}: cannot append to ${logPath}: ${error.message}
`);
  }
}
function createEventsLog(receiverId, logPath) {
  try {
    mkdirSync(path.dirname(logPath), { recursive: true });
    appendFileSync(logPath, "");
  } catch (error) {
    process.stderr.write(`${receiverId}: cannot create ${logPath}: ${error.message}
`);
  }
}
function isRetainedEvent(event, oldestKept) {
  if (!isPlainObject(event)) return false;
  if (typeof event.timestamp !== "string") return true;
  const at = Date.parse(event.timestamp);
  return !Number.isFinite(at) || at >= oldestKept;
}
function pruneEventsLog(logPath, now) {
  try {
    if (!existsSync(logPath)) return;
    const text = readFileSync(logPath, "utf8");
    const oldestKept = now.getTime() - EVENTS_RETENTION_MS;
    const kept = text.split("\n").map(parsePayload).filter((event) => isRetainedEvent(event, oldestKept));
    const content = kept.map((event) => `${JSON.stringify(event)}
`).join("");
    if (content === text) return;
    const temporary = `${logPath}.${process.pid}.tmp`;
    writeFileSync(temporary, content);
    renameSync(temporary, logPath);
  } catch (error) {
    process.stderr.write(`${SCRIPT_NAME}: cannot prune ${logPath}: ${error.message}
`);
  }
}

// scripts/otel-receiver/options.ts
import path3 from "node:path";

// scripts/otel-receiver/telemetry.ts
import { existsSync as existsSync2, readFileSync as readFileSync2 } from "node:fs";
import { homedir } from "node:os";
import path2 from "node:path";

// scripts/binding-text-reader.ts
var PROJECT_BINDING_FILE = "harness/project.yaml";
var BYTE_ORDER_MARK = "\uFEFF";
var INDENTATION = /^\s*/;
var TRAILING_COMMENT = /\s+#.*$/;
var MAPPING_ENTRY = /^[^'"[{][^:]*:(?:\s|$)/;
var SINGLE_QUOTED = /^'((?:[^']|'')*)'$/;
var DOUBLE_QUOTED = /^"(?:[^"\\]|\\.)*"$/;
var KEY_LINE = /^(\s*)([A-Za-z_][\w-]*):(?:\s+(.*))?$/;
var BindingShapeError = class extends Error {
};
function bindingLines(text) {
  return text.replace(BYTE_ORDER_MARK, "").split(/\r?\n/);
}
function indentationOf(line) {
  return line.length - line.replace(INDENTATION, "").length;
}
function isSkippedLine(line) {
  const trimmed = line.trim();
  return trimmed === "" || trimmed.startsWith("#");
}
function withoutTrailingComment(text) {
  return text.replace(TRAILING_COMMENT, "").trim();
}
function requireNonEmpty(value, lineNumber) {
  if (value.length === 0) throw new BindingShapeError(`line ${lineNumber}`);
  return value;
}
function parseScalar(text, lineNumber) {
  const value = text.trim();
  const singleQuoted = value.match(SINGLE_QUOTED);
  if (singleQuoted !== null) return requireNonEmpty(singleQuoted[1].replaceAll("''", "'"), lineNumber);
  if (DOUBLE_QUOTED.test(value)) return requireNonEmpty(JSON.parse(value), lineNumber);
  const plain = withoutTrailingComment(value);
  if (plain.startsWith("-") || plain.startsWith("[") || plain.startsWith("{") || MAPPING_ENTRY.test(plain)) {
    throw new BindingShapeError(`line ${lineNumber}`);
  }
  return requireNonEmpty(plain, lineNumber);
}
function topLevelSectionLines(lines, key) {
  const sectionLine = new RegExp(`^${key}:\\s*(?:#.*)?$`);
  const start = lines.findIndex((line) => sectionLine.test(line));
  if (start === -1) return null;
  const section = [];
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (!isSkippedLine(line) && indentationOf(line) === 0) break;
    section.push({ text: line, number: index + 1 });
  }
  return section;
}
function scalarFieldsAt(lines, fields, ownerLine) {
  const keyLines = lines.filter((line) => !isSkippedLine(line.text));
  if (keyLines.length === 0) throw new BindingShapeError(`line ${ownerLine}`);
  const keyIndentation = indentationOf(keyLines[0].text);
  const values = {};
  for (const line of keyLines) {
    if (indentationOf(line.text) !== keyIndentation) continue;
    const key = line.text.match(KEY_LINE);
    if (key === null || !fields.includes(key[2])) continue;
    if (key[3] === void 0) throw new BindingShapeError(`${key[2]}, line ${line.number}`);
    values[key[2]] = parseScalar(key[3], line.number);
  }
  const missing = fields.find((field) => !(field in values));
  if (missing !== void 0) throw new BindingShapeError(`${missing} missing, line ${ownerLine}`);
  return values;
}
function mappingScalars(text, key, fields) {
  const lines = bindingLines(text);
  const section = topLevelSectionLines(lines, key);
  if (section === null) throw new BindingShapeError(`no ${key} section`);
  const ownerLine = lines.findIndex((line) => line.startsWith(`${key}:`)) + 1;
  return scalarFieldsAt(section, fields, ownerLine);
}

// scripts/otel-receiver/telemetry.ts
var TELEMETRY_KEY = "telemetry";
var TELEMETRY_FIELDS = ["receiver_id", "events_log"];
var HOME_PREFIX = "~/";
function underHome(file) {
  return file.startsWith(HOME_PREFIX) ? path2.join(homedir(), file.slice(HOME_PREFIX.length)) : file;
}
function readTelemetry(repositoryRoot) {
  const file = path2.join(repositoryRoot, PROJECT_BINDING_FILE);
  if (!existsSync2(file)) throw new Error(`${PROJECT_BINDING_FILE} does not exist under ${repositoryRoot}`);
  try {
    const values = mappingScalars(readFileSync2(file, "utf8"), TELEMETRY_KEY, TELEMETRY_FIELDS);
    return { receiverId: values.receiver_id, eventsLog: underHome(values.events_log) };
  } catch (error) {
    if (!(error instanceof BindingShapeError)) throw error;
    throw new Error(`${PROJECT_BINDING_FILE}: ${TELEMETRY_KEY} needs ${TELEMETRY_FIELDS.join(" and ")} as scalars (${error.message})`);
  }
}
function telemetryReader(repositoryRoot) {
  let telemetry = null;
  return () => {
    telemetry ??= readTelemetry(repositoryRoot);
    return telemetry;
  };
}

// scripts/otel-receiver/options.ts
var PORT_OPTION = "--port";
var LOG_OPTION = "--log";
var USAGE = `usage: node .agent-factory/bin/otel-receiver.mjs [${PORT_OPTION} <n>] [${LOG_OPTION} <path>]`;
var UsageError = class extends Error {
};
function parsePort(text) {
  const port = portFrom(text);
  if (port === null) throw new UsageError(`${PORT_OPTION} needs an integer ${PORT_RANGE}, got ${text}`);
  return port;
}
function optionValue(args, index) {
  const value = args[index + 1];
  if (value === void 0 || value === "" || value.startsWith("--")) throw new UsageError(`${args[index]} needs a value`);
  return value;
}
function parseCliOptions(args) {
  const options = { port: RECEIVER_PORT, logPath: null };
  for (let index = 0; index < args.length; index += 2) {
    const option = args[index];
    if (option === PORT_OPTION) options.port = parsePort(optionValue(args, index));
    else if (option === LOG_OPTION) options.logPath = path3.resolve(underHome(optionValue(args, index)));
    else throw new UsageError(`unknown argument: ${option}`);
  }
  return options;
}

// scripts/otel-receiver/server.ts
import { createServer } from "node:http";
var LOGS_ROUTE = "/v1/logs";
var OTLP_ROUTE_PREFIX = "/v1/";
var MAX_BODY_BYTES = 16 * 1024 * 1024;
var OTLP_ACCEPTED = JSON.stringify({ partialSuccess: {} });
function sendJson(response, status, body) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(body);
}
function readBody(request, onBody) {
  const chunks = [];
  let size = 0;
  request.on("data", (chunk) => {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  });
  request.on("end", () => onBody(size <= MAX_BODY_BYTES ? Buffer.concat(chunks).toString("utf8") : ""));
  request.on("error", () => onBody(""));
}
function routeOf(request) {
  try {
    return new URL(request.url ?? "/", `http://${RECEIVER_HOST}`).pathname;
  } catch {
    return null;
  }
}
function answer({ receiverId, logPath }, request, response) {
  const route = routeOf(request);
  if (request.method === "GET" && route === HEALTH_ROUTE) {
    sendJson(response, 200, JSON.stringify({ receiver: receiverId, logPath }));
    return;
  }
  if (request.method === "POST" && route?.startsWith(OTLP_ROUTE_PREFIX)) {
    readBody(request, (body) => {
      if (route === LOGS_ROUTE) appendEvents(receiverId, logPath, apiRequestEvents(parsePayload(body)));
      sendJson(response, 200, OTLP_ACCEPTED);
    });
    return;
  }
  sendJson(response, 404, JSON.stringify({ receiver: receiverId, error: "not found" }));
}
function receiverServer(receiver) {
  return createServer((request, response) => answer(receiver, request, response));
}

// scripts/otel-receiver.ts
var SCRIPT_DIR = path4.dirname(fileURLToPath(import.meta.url));
var EXIT_USAGE = 2;
var bindingTelemetry = telemetryReader(path4.resolve(SCRIPT_DIR, "..", ".."));
function createReceiver({ logPath = bindingTelemetry().eventsLog }) {
  const { receiverId } = bindingTelemetry();
  return receiverServer({ receiverId, logPath });
}
function openReceiver(options) {
  try {
    const { receiverId, eventsLog } = bindingTelemetry();
    const logPath = options.logPath ?? eventsLog;
    return { receiverId, logPath, server: createReceiver({ logPath }) };
  } catch (error) {
    process.stderr.write(`${SCRIPT_NAME}: ${error.message}
`);
    process.exitCode = 1;
    return null;
  }
}
function readCliOptions(args) {
  try {
    return parseCliOptions(args);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    process.stderr.write(`${SCRIPT_NAME}: ${error.message}
${USAGE}
`);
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
  server.on("error", (error) => {
    process.stderr.write(`${receiverId}: ${error.message}
`);
    process.exitCode = 1;
  });
  server.listen(options.port, RECEIVER_HOST, () => {
    if (options.logPath === null) pruneEventsLog(logPath, /* @__PURE__ */ new Date());
    createEventsLog(receiverId, logPath);
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) startCli(process.argv.slice(2));
export {
  HEALTH_ROUTE,
  RECEIVER_HOST,
  RECEIVER_PORT,
  RECEIVER_PORT_VARIABLE,
  createReceiver,
  portFrom,
  pruneEventsLog,
  receiverPort
};
