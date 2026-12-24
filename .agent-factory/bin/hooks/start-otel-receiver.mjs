import { createRequire as __createRequire } from 'node:module';
const require = __createRequire(import.meta.url);

// hooks/start-otel-receiver.ts
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join as join2 } from "node:path";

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

// hooks/lib/hook-entry.ts
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
function isEntry(moduleUrl) {
  const script = process.argv[1];
  return script !== void 0 && moduleUrl === pathToFileURL(realpathSync(script)).href;
}
var readInput = () => readFileSync(0, "utf8");

// hooks/lib/payload.ts
var parsePayload = (input) => input.trim() === "" ? {} : JSON.parse(input);
function lenientPayload(input) {
  try {
    return parsePayload(input);
  } catch {
    return {};
  }
}

// hooks/lib/project-root.ts
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
var GIT_TIMEOUT_MS = 2e3;
function gitOutput(cwd, args) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  try {
    return execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: GIT_TIMEOUT_MS }).trim();
  } catch {
    return "";
  }
}
var gitTopLevel = (cwd) => gitOutput(cwd, ["rev-parse", "--show-toplevel"]);
var isNonEmptyString = (value) => typeof value === "string" && value !== "";
function repositoryRoot(cwd) {
  const directory = resolve(isNonEmptyString(cwd) ? cwd : process.cwd());
  return gitTopLevel(directory) || directory;
}
function projectRoot(payload, env) {
  if (isNonEmptyString(env.CLAUDE_PROJECT_DIR)) return env.CLAUDE_PROJECT_DIR;
  return repositoryRoot(payload?.cwd);
}

// hooks/lib/receiver-health.ts
import { readFileSync as readFileSync2 } from "node:fs";
import { join } from "node:path";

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

// hooks/lib/receiver-health.ts
var HEALTH_PROBE_TIMEOUT_MS = 1500;
var TELEMETRY_KEY = "telemetry";
var RECEIVER_ID_FIELD = "receiver_id";
function receiverIdOf(root) {
  const fields = mappingScalars(readFileSync2(join(root, PROJECT_BINDING_FILE), "utf8"), TELEMETRY_KEY, [RECEIVER_ID_FIELD]);
  return fields[RECEIVER_ID_FIELD];
}
async function receiverAnswers(root, env) {
  try {
    const healthUrl = `http://${RECEIVER_HOST}:${receiverPort(env)}${HEALTH_ROUTE}`;
    const response = await fetch(healthUrl, { signal: AbortSignal.timeout(HEALTH_PROBE_TIMEOUT_MS) });
    const health = await response.json();
    return health?.receiver === receiverIdOf(root);
  } catch {
    return false;
  }
}

// hooks/start-otel-receiver.ts
var RECEIVER_SCRIPTS = [
  [".agent-factory", "bin", "otel-receiver.mjs"],
  ["agent-factory", "scripts", "otel-receiver.ts"]
];
async function startReceiver() {
  const root = projectRoot(lenientPayload(readInput()), process.env);
  const receiver = RECEIVER_SCRIPTS.map((segments) => join2(root, ...segments)).find((script) => existsSync(script));
  if (receiver === void 0 || await receiverAnswers(root, process.env)) return;
  const port = portFrom(process.env[RECEIVER_PORT_VARIABLE]);
  const args = port === null ? [receiver] : [receiver, "--port", String(port)];
  spawn(process.execPath, args, { detached: true, stdio: "ignore" }).unref();
}
if (isEntry(import.meta.url)) {
  try {
    await startReceiver();
  } catch {
    process.exitCode = 0;
  }
}
