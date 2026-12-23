import { createRequire as __createRequire } from 'node:module';
const require = __createRequire(import.meta.url);

// hooks/lib/hook-entry.ts
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
var BLOCK_STATUS = 2;
function isEntry(moduleUrl) {
  const script = process.argv[1];
  return script !== void 0 && moduleUrl === pathToFileURL(realpathSync(script)).href;
}
var readInput = () => readFileSync(0, "utf8");
var errorMessage = (error) => error instanceof Error ? error.message : String(error);
function block(message) {
  process.stderr.write(`${message}
`);
  process.exitCode = BLOCK_STATUS;
}
function guard(name, decide2) {
  try {
    const message = decide2(readInput());
    if (message !== void 0) block(message);
  } catch (error) {
    block(`Blocked: ${name} could not inspect the call: ${errorMessage(error)}`);
  }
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

// hooks/lib/verification-patterns.ts
var SPACE = "[ \\t\\n\\v\\f\\r]";
var WORD = "[^ \\t\\n\\v\\f\\r]";
var LEADING_CD = new RegExp(`^${SPACE}*cd${SPACE}+[^&]+${SPACE}*&&${SPACE}*`);
var LEADING_ASSIGNMENTS = new RegExp(`^([A-Z_][A-Z0-9_]*=${WORD}+${SPACE}+)+`);
var FILTER_EQUALS = new RegExp(`--filter=(${WORD}+)`, "g");
var FILTER_SHORT = new RegExp(`(^|${SPACE})-F${SPACE}+(${WORD}+)`, "g");
var NOT_SINGLE = /[&|;<>`\n\r]|\$\(/;
var ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
var BIOME_COMMANDS = /* @__PURE__ */ new Set(["biome", "node_modules/.bin/biome", "./node_modules/.bin/biome"]);
var PACKAGE_SCRIPT_PREFIX = `(pnpm|npm|yarn)(${SPACE}+(-${WORD}*(${SPACE}+[^- \\t\\n\\v\\f\\r]${WORD}*)?|run|run-script))*${SPACE}+`;
var VERIFICATION_SCRIPT = `(test${WORD}*|tst([^A-Za-z0-9_:-]|$)|t([^A-Za-z0-9_:-]|$)|e2e${WORD}*|ts-check)`;
var WORKSPACE_NAME = "[^ \\t\\n\\v\\f\\r|;&]+";
var YARN_WORKSPACE_PREFIX = `yarn(${SPACE}+-${WORD}*)*${SPACE}+(workspace${SPACE}+${WORKSPACE_NAME}|workspaces${SPACE}+(foreach|run)(${SPACE}+${WORKSPACE_NAME})*)${SPACE}+(run${SPACE}+)?`;
var RUNNERS = "(vitest|tsc|jest|eslint|biome|prettier|playwright)";
var ALTERNATIVES = [
  `tsc(${SPACE}|$)`,
  `${PACKAGE_SCRIPT_PREFIX}${VERIFICATION_SCRIPT}`,
  `${YARN_WORKSPACE_PREFIX}${VERIFICATION_SCRIPT}`,
  `npx${SPACE}+(jest|vitest|tsc|eslint|biome|prettier|playwright)`,
  `(\\./)?node_modules/\\.bin/${RUNNERS}`,
  `playwright${SPACE}+test`,
  `bun${SPACE}+test`,
  `jest(${SPACE}|$)`,
  `vitest(${SPACE}|$)`,
  `biome${SPACE}+(check|ci|lint)`,
  `eslint(${SPACE}|$)`,
  `prettier${SPACE}+--(check|write)`,
  `pytest(${SPACE}|$)`,
  `cargo${SPACE}+test`,
  `go${SPACE}+test`,
  `mypy(${SPACE}|$)`,
  `ruff${SPACE}+check`
];
var BLOCKED = new RegExp(`(^|[|;&(\` \\t\\n\\v\\f\\r])(${ALTERNATIVES.join("|")})`);
function normalizeCommand(command) {
  return command.replace(/['"\\]/g, "").split("\n").map(
    (line) => line.replace(LEADING_CD, "").replace(LEADING_ASSIGNMENTS, "").replace(FILTER_EQUALS, "--filter $1").replace(FILTER_SHORT, "$1--filter $2")
  ).join("\n");
}
function biomeArguments(words) {
  const [command, ...args] = words;
  if (command === "pnpm") {
    const rest = args[0] === "exec" ? args.slice(1) : args;
    return rest[0] === "biome" ? rest : void 0;
  }
  if (command === "npx") return args[0] === "biome" ? args : void 0;
  return BIOME_COMMANDS.has(command) ? words : void 0;
}
function isBiomeWrite(command) {
  if (NOT_SINGLE.test(command)) return false;
  const words = command.split(/[ \t]+/).filter((word) => word !== "");
  while (words.length > 0 && ASSIGNMENT.test(words[0])) words.shift();
  return biomeArguments(words)?.slice(1).includes("--write") ?? false;
}
var isBlockedVerification = (text) => text.split("\n").some((line) => BLOCKED.test(line));

// hooks/block-verification.ts
function decide(input) {
  const command = textOf(valueAt(parsePayload(input), "tool_input", "command"));
  if (command === "" || isBiomeWrite(command) || !isBlockedVerification(normalizeCommand(command))) return void 0;
  return `Blocked: verification commands belong to the verify-runner, not this agent.

Command rejected: ${command}

The orchestrator launches one verify-runner per touched environment, after all
developer launches complete; it runs the tests/typecheck/linters and writes
its report under .agent-runs/. Read that report instead of running them.`;
}
if (isEntry(import.meta.url)) guard("block-verification", decide);
