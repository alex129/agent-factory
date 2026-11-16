import { createRequire as createRuntimeRequire } from 'node:module';
const require = createRuntimeRequire(import.meta.url);

// scripts/otel-receiver.mjs
import { appendFileSync, existsSync as existsSync2, mkdirSync, readFileSync as readFileSync2, renameSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import path2 from "node:path";
import { pathToFileURL } from "node:url";

// scripts/binding-text-reader.mjs
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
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
function readBindingText(repoRoot) {
  const file = path.join(repoRoot, PROJECT_BINDING_FILE);
  if (!existsSync(file)) throw new Error(`${PROJECT_BINDING_FILE} does not exist under ${repoRoot}`);
  return readFileSync(file, "utf8");
}
function bindingLines(text) {
  return text.replace(BYTE_ORDER_MARK, "").split(/\r?\n/);
}
function indentationOf(line) {
  return line.match(INDENTATION)[0].length;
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
function scalarFieldsAt(lines, fields, ownerLine, optionalFields = []) {
  const keyLines = lines.filter((line) => !isSkippedLine(line.text));
  if (keyLines.length === 0) throw new BindingShapeError(`line ${ownerLine}`);
  const keyIndentation = indentationOf(keyLines[0].text);
  const values = {};
  for (const line of keyLines) {
    if (indentationOf(line.text) !== keyIndentation) continue;
    const key = line.text.match(KEY_LINE);
    if (key === null || !fields.includes(key[2]) && !optionalFields.includes(key[2])) continue;
    if (key[3] === void 0) throw new BindingShapeError(`${key[2]}, line ${line.number}`);
    values[key[2]] = parseScalar(key[3], line.number);
  }
  const missing = fields.find((field) => !(field in values));
  if (missing !== void 0) throw new BindingShapeError(`${missing} missing, line ${ownerLine}`);
  return values;
}
function mappingSection(text, key) {
  const lines = bindingLines(text);
  const section = topLevelSectionLines(lines, key);
  if (section === null) throw new BindingShapeError(`no ${key} section`);
  return { section, ownerLine: lines.findIndex((line) => line.startsWith(`${key}:`)) + 1 };
}
function mappingScalars(text, key, fields) {
  const { section, ownerLine } = mappingSection(text, key);
  return scalarFieldsAt(section, fields, ownerLine);
}

// scripts/project-root.mjs
import { execFileSync } from "node:child_process";
var GIT_ROOT_TIMEOUT_MS = 2e3;
function gitTopLevel(cwd) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd,
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: GIT_ROOT_TIMEOUT_MS
    }).trim();
  } catch {
    return "";
  }
}
function resolveProjectRoot({ cwd = process.cwd(), env = process.env } = {}) {
  const topLevel = gitTopLevel(cwd);
  if (topLevel !== "") return topLevel;
  const projectDir = env.CLAUDE_PROJECT_DIR;
  if (typeof projectDir === "string" && projectDir !== "") return projectDir;
  throw new Error(`cannot resolve the project root: ${cwd} is not inside a git work tree and CLAUDE_PROJECT_DIR is not set`);
}
var cachedRoot = null;
function projectRoot() {
  if (cachedRoot === null) cachedRoot = resolveProjectRoot();
  return cachedRoot;
}

// scripts/otel-receiver.mjs
var RECEIVER_HOST = "localhost";
var RECEIVER_PORT = 4318;
var RECEIVER_PORT_VARIABLE = "AGENT_FACTORY_OTEL_RECEIVER_PORT";
var HEALTH_ROUTE = "/health";
var PORT_DIGITS = /^[1-9]\d*$/;
var EVENTS_RETENTION_MS = 30 * 24 * 60 * 60 * 1e3;
var LOGS_ROUTE = "/v1/logs";
var OTLP_ROUTE_PREFIX = "/v1/";
var MAX_BODY_BYTES = 16 * 1024 * 1024;
var TELEMETRY_KEY = "telemetry";
var TELEMETRY_FIELDS = ["receiver_id", "events_log"];
var HOME_PREFIX = "~/";
var SCRIPT_NAME = "otel-receiver";
var PORT_OPTION = "--port";
var LOG_OPTION = "--log";
var MIN_PORT = 1;
var MAX_PORT = 65535;
var EXIT_USAGE = 2;
var USAGE = `usage: node .agent-factory/scripts/otel-receiver.mjs [${PORT_OPTION} <n>] [${LOG_OPTION} <path>]`;
var UsageError = class extends Error {
};
var API_REQUEST_BODY = "claude_code.api_request";
var API_REQUEST_EVENT = "api_request";
var OTLP_ACCEPTED = JSON.stringify({ partialSuccess: {} });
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
var isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var listOf = (value) => Array.isArray(value) ? value : [];
function underHome(file) {
  return file.startsWith(HOME_PREFIX) ? path2.join(homedir(), file.slice(HOME_PREFIX.length)) : file;
}
var telemetry = null;
function bindingTelemetry() {
  if (telemetry !== null) return telemetry;
  const text = readBindingText(projectRoot());
  try {
    const values = mappingScalars(text, TELEMETRY_KEY, TELEMETRY_FIELDS);
    telemetry = { receiverId: values.receiver_id, eventsLog: underHome(values.events_log) };
    return telemetry;
  } catch (error) {
    if (!(error instanceof BindingShapeError)) throw error;
    throw new Error(`${PROJECT_BINDING_FILE}: ${TELEMETRY_KEY} needs ${TELEMETRY_FIELDS.join(" and ")} as scalars (${error.message})`);
  }
}
function attributeValue(value) {
  if (!isObject(value)) return null;
  const kind = ATTRIBUTE_VALUE_KINDS.find((name) => name in value);
  return kind === void 0 ? null : value[kind];
}
function recordAttributes(record) {
  const entries = listOf(record.attributes).filter((attribute) => isObject(attribute) && typeof attribute.key === "string").map((attribute) => [attribute.key, attributeValue(attribute.value)]);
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
  if (!isObject(payload)) return [];
  return listOf(payload.resourceLogs).flatMap((resourceLog) => listOf(resourceLog?.scopeLogs)).flatMap((scopeLog) => listOf(scopeLog?.logRecords)).filter(isObject).map((record) => ({ record, attributes: recordAttributes(record) })).filter(({ record, attributes }) => isApiRequest(record, attributes)).map(({ attributes }) => flattenApiRequest(attributes));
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
    mkdirSync(path2.dirname(logPath), { recursive: true });
    appendFileSync(logPath, events.map((event) => `${JSON.stringify(event)}
`).join(""));
  } catch (error) {
    process.stderr.write(`${receiverId}: cannot append to ${logPath}: ${error.message}
`);
  }
}
function createEventsLog(receiverId, logPath) {
  try {
    mkdirSync(path2.dirname(logPath), { recursive: true });
    appendFileSync(logPath, "");
  } catch (error) {
    process.stderr.write(`${receiverId}: cannot create ${logPath}: ${error.message}
`);
  }
}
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
function createReceiver({ logPath = bindingTelemetry().eventsLog }) {
  const { receiverId } = bindingTelemetry();
  return createServer((request, response) => {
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
  });
}
function portFrom(text) {
  if (typeof text !== "string" || !PORT_DIGITS.test(text)) return null;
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
  if (value === void 0 || value === "" || value.startsWith("--")) throw new UsageError(`${args[index]} needs a value`);
  return value;
}
function parseCliOptions(args) {
  const options = { port: RECEIVER_PORT, logPath: null };
  for (let index = 0; index < args.length; index += 2) {
    const option = args[index];
    if (option === PORT_OPTION) options.port = parsePort(optionValue(args, index));
    else if (option === LOG_OPTION) options.logPath = path2.resolve(underHome(optionValue(args, index)));
    else throw new UsageError(`unknown argument: ${option}`);
  }
  return options;
}
function receiverPort(env) {
  return portFrom(env[RECEIVER_PORT_VARIABLE]) ?? RECEIVER_PORT;
}
function isRetainedEvent(event, oldestKept) {
  if (!isObject(event)) return false;
  if (typeof event.timestamp !== "string") return true;
  const at = Date.parse(event.timestamp);
  return !Number.isFinite(at) || at >= oldestKept;
}
function pruneEventsLog(logPath, now) {
  try {
    if (!existsSync2(logPath)) return;
    const text = readFileSync2(logPath, "utf8");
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
