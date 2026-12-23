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
function guard(name, decide) {
  try {
    const message = decide(readInput());
    if (message !== void 0) block(message);
  } catch (error) {
    block(`Blocked: ${name} could not inspect the call: ${errorMessage(error)}`);
  }
}

// hooks/lib/payload.ts
var parsePayload = (input) => input.trim() === "" ? {} : JSON.parse(input);
function lenientPayload(input) {
  try {
    return parsePayload(input);
  } catch {
    return {};
  }
}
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

// hooks/lib/code-roots.ts
import { readFileSync as readFileSync2 } from "node:fs";
import { join } from "node:path";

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
var isNonEmptyString = (value) => typeof value === "string" && value !== "";

// hooks/lib/code-roots.ts
var UNAVAILABLE = { roots: [], rootBinding: false };
function codeRoots(payload, env) {
  const directory = isNonEmptyString(env.CLAUDE_PROJECT_DIR) ? env.CLAUDE_PROJECT_DIR : gitTopLevel(lenientText(payload, "cwd") || ".");
  if (directory === "") return UNAVAILABLE;
  try {
    const roots = JSON.parse(readFileSync2(join(directory, ".agent-factory", "binding.json"), "utf8")).code_roots;
    if (!Array.isArray(roots) || !roots.every((root) => typeof root === "string")) return UNAVAILABLE;
    if (roots.some((root) => root === "." || root === "./")) return { roots: [], rootBinding: true };
    return roots.join("|") === "" ? UNAVAILABLE : { roots, rootBinding: false };
  } catch {
    return UNAVAILABLE;
  }
}

// hooks/lib/verification-patterns.ts
var SPACE = "[ \\t\\n\\v\\f\\r]";
var WORD = "[^ \\t\\n\\v\\f\\r]";
var LEADING_CD = new RegExp(`^${SPACE}*cd${SPACE}+[^&]+${SPACE}*&&${SPACE}*`);
var LEADING_ASSIGNMENTS = new RegExp(`^([A-Z_][A-Z0-9_]*=${WORD}+${SPACE}+)+`);
var FILTER_EQUALS = new RegExp(`--filter=(${WORD}+)`, "g");
var FILTER_SHORT = new RegExp(`(^|${SPACE})-F${SPACE}+(${WORD}+)`, "g");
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

// hooks/lib/source-writes.ts
var VERIFY_LOG = / > \.agent-runs\/verify_[A-Za-z0-9_-]+_final[0-9]+_[A-Za-z0-9_-]+\.log( 2>&1)?( |$)/g;
var TASK_FILE = / >>? tasks\/[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*\.md( |$)/g;
var RUNS_PATH = "\\.agent-runs/[A-Za-z0-9_-][A-Za-z0-9_.-]*(/[A-Za-z0-9_-][A-Za-z0-9_.-]*)*";
var RUNS_REDIRECTION = new RegExp(` >>? ${RUNS_PATH}( |$)`, "g");
var CHANGES_DIRECTORY = new RegExp(`(^|[^A-Za-z0-9_])(cd|pushd)${SPACE}`);
var WRITE_SHAPE = new RegExp(`(${SPACE}>${SPACE}|${SPACE}>>${SPACE}|\\|${SPACE}*tee|sed${SPACE}+-i|^(cp|mv)${SPACE})`);
var PATCH_HEADER = `^\\*\\*\\*${SPACE}+(Add File:|Update File:|Delete File:|Move to:)${SPACE}*`;
var RUNS_PATCH_TARGET = new RegExp(`${PATCH_HEADER}${RUNS_PATH}${SPACE}*$`);
var WRITE_LINE = "cat >>? (\\.agent-runs|tasks)/[A-Za-z0-9_.-]+\\.md";
var ENTRY_LINE = "node \\.agent-factory/bin/run-state\\.mjs entry (decision|followup|doubt)";
var HEREDOC_LINE = new RegExp(`^(?:${WRITE_LINE}|${ENTRY_LINE}) <<(['"])([A-Za-z_][A-Za-z0-9_]*)\\3$`);
var ESCAPABLE = /[.^$*+?(){}|[\]\\]/g;
var REJECTION = "Blocked: this agent must not write to source directories. Delegate to developer.";
function isProgressHeredoc(command) {
  const [first, ...rest] = command.split("\n");
  const word = HEREDOC_LINE.exec(first)?.[4];
  if (word === void 0 || first.includes("..")) return false;
  return rest.at(-1) === word && !rest.slice(0, -1).includes(word);
}
function scanned(command, rootBinding) {
  const lines = command.split("\n");
  const changesDirectory = lines.some((line) => CHANGES_DIRECTORY.test(line));
  return lines.map((line) => {
    let text = line.replace(VERIFY_LOG, " ");
    if (!changesDirectory) text = text.replace(TASK_FILE, " ");
    return rootBinding ? text.replace(RUNS_REDIRECTION, " ") : text;
  });
}
function writesFromCommand(command, { roots, rootBinding }) {
  const namesCodeRoot = roots.length === 0 || roots.some((root) => command.includes(root));
  if (command === "" || !namesCodeRoot || isProgressHeredoc(command)) return false;
  return scanned(command, rootBinding).some((line) => WRITE_SHAPE.test(line));
}
function writesFromPatch(patch, { roots, rootBinding }) {
  if (patch === "") return false;
  const alternatives = roots.map((root) => root.replace(ESCAPABLE, "\\$&")).join("|");
  const target = new RegExp(`${PATCH_HEADER}${alternatives === "" ? "" : `(${alternatives})`}`);
  return patch.split("\n").some((line) => !(rootBinding && RUNS_PATCH_TARGET.test(line)) && target.test(line));
}
function decideSourceWrites(payload, env, role) {
  const agentType = lenientText(payload, "agent_type");
  if (role && agentType !== "" && agentType !== role) return void 0;
  const command = lenientText(payload, "tool_input", "command");
  const patch = lenientText(payload, "tool_input", "patch");
  const available = codeRoots(payload, env);
  return writesFromCommand(command, available) || writesFromPatch(patch, available) ? REJECTION : void 0;
}

// hooks/block-source-writes.ts
if (isEntry(import.meta.url)) {
  guard("block-source-writes", (input) => decideSourceWrites(lenientPayload(input), process.env, process.argv[2]));
}
