import { createRequire as __createRequire } from 'node:module';
const require = __createRequire(import.meta.url);

// hooks/require-report.ts
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync as readFileSync2, statSync } from "node:fs";
import { join, resolve } from "node:path";

// hooks/lib/hook-entry.ts
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
var BLOCK_STATUS = 2;
function isEntry(moduleUrl) {
  const script = process.argv[1];
  return script !== void 0 && moduleUrl === pathToFileURL(realpathSync(script)).href;
}
var readInput = () => readFileSync(0, "utf8");
function block(message) {
  process.stderr.write(`${message}
`);
  process.exitCode = BLOCK_STATUS;
}

// hooks/lib/payload.ts
var parsePayload = (input) => input.trim() === "" ? {} : JSON.parse(input);
function valueAt(payload, ...path) {
  let current = payload;
  for (const name of path) {
    if (current === null || current === void 0) return void 0;
    if (typeof current !== "object" || Array.isArray(current)) throw new TypeError(`the payload has no object to read ${name} from`);
    current = current[name];
  }
  return current;
}
function textOf(value) {
  if (value === void 0 || value === null || value === false) return "";
  return (typeof value === "string" ? value : JSON.stringify(value)).replace(/\n+$/, "");
}
function lenientText(payload, ...path) {
  try {
    return textOf(valueAt(payload, ...path));
  } catch {
    return "";
  }
}

// hooks/lib/project-root.ts
import { execFileSync } from "node:child_process";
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

// hooks/require-report.ts
var HINT = "escribe el informe con Write en la ruta de tu prompt, declara tu respuesta con el comando `Reply:` de tu fichero de lanzamiento (o, si no tienes ninguno, con `node .agent-factory/bin/run-state.mjs reply <informe> <palabra>`) y entrega solo el bloque de estado `<palabra> -> <ruta>`";
var REPLY_LINE = /^(done|blocked|intent|APPROVED|CHANGES_REQUESTED) -> (.+)$/;
var REPORT_PATH = /^(?:.*\/)?\.agent-runs\/.*\.md$/;
var MAX_LINES = 5;
var REJECTION_STATUS = 2;
function formRejection(message) {
  const [first] = message.split("\n");
  const reply = REPLY_LINE.exec(first);
  if (reply === null) return "la primera l\xEDnea del mensaje no es `<palabra> -> <ruta>`";
  if (!REPORT_PATH.test(reply[2])) return `la ruta ${reply[2]} no es un informe bajo .agent-runs/ (.md)`;
  const lines = message.split("\n").length;
  return lines > MAX_LINES ? `el mensaje tiene ${lines} l\xEDneas (m\xE1ximo ${MAX_LINES})` : void 0;
}
function reportRejection({ word, path, base }) {
  const file = resolve(base, path);
  if (!existsSync(file) || !statSync(file).isFile()) return `el informe ${path} no existe`;
  if (readFileSync2(file, "utf8").split("\n")[0] === "Status: in progress") return `el informe ${path} sigue en \`Status: in progress\``;
  const runState = join(base, ".agent-factory", "bin", "run-state.mjs");
  if (!existsSync(runState)) return void 0;
  const check = spawnSync(process.execPath, [runState, "check-reply", path, word], { cwd: base, encoding: "utf8" });
  return check.status === REJECTION_STATUS ? `${check.stdout}${check.stderr}`.replace(/\n+$/, "") : void 0;
}
function baseDirectory(payload) {
  const directory = lenientText(payload, "cwd") || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  return gitTopLevel(directory) || directory;
}
function rejectionOf(payload) {
  if (lenientText(payload, "tool_name") !== "SubagentHandback" || lenientText(payload, "agent_type") === "Explore") return void 0;
  const message = lenientText(payload, "tool_input", "message");
  const malformed = formRejection(message);
  if (malformed !== void 0) return malformed;
  const [, word, path] = REPLY_LINE.exec(message.split("\n")[0]) ?? [];
  return reportRejection({ word, path, base: baseDirectory(payload) });
}
if (isEntry(import.meta.url)) {
  try {
    const reason = rejectionOf(parsePayload(readInput()));
    if (reason !== void 0) block(`${reason}; ${HINT}`);
  } catch {
    process.exitCode = 0;
  }
}
