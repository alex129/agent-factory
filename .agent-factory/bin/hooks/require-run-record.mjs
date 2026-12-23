import { createRequire as __createRequire } from 'node:module';
const require = __createRequire(import.meta.url);

// hooks/require-run-record.ts
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join as join3 } from "node:path";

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
function lenientText(payload, ...path) {
  try {
    return textOf(valueAt(payload, ...path));
  } catch {
    return "";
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

// hooks/lib/write-targets.ts
import { realpathSync as realpathSync2 } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve as resolve2 } from "node:path";

// hooks/lib/shell-tables.ts
var PNPM_BUILTIN_COMMANDS = new Set(
  [
    "add audit bin c cache cat-file cat-index catalog completion config create dedupe deploy doctor dlx env exec fetch find-hash",
    "i ignored-builds import init install install-test it licenses link list ln ls outdated pack patch patch-commit patch-remove",
    "prune publish rb rebuild recursive remove rm root run self-update server setup start store t test tst un uninstall unlink",
    "up update upgrade why help approve-builds stage sbom version"
  ].join(" ").split(" ")
);

// hooks/lib/transfer-targets.ts
var SHARED_LONG_OPTIONS = {
  backup: "flag",
  context: "flag",
  debug: "flag",
  force: "flag",
  interactive: "flag",
  "no-clobber": "flag",
  "no-target-directory": "no-target-directory",
  "strip-trailing-slashes": "flag",
  suffix: "value",
  "target-directory": "target-directory",
  update: "flag",
  verbose: "flag",
  help: "flag",
  version: "flag"
};
var TRANSFER_LONG_OPTIONS = {
  cp: {
    ...SHARED_LONG_OPTIONS,
    archive: "recursive",
    recursive: "recursive",
    "attributes-only": "flag",
    "copy-contents": "flag",
    dereference: "flag",
    link: "flag",
    "keep-directory-symlink": "flag",
    "no-dereference": "flag",
    "no-preserve": "value",
    "one-file-system": "flag",
    parents: "parents",
    preserve: "flag",
    reflink: "flag",
    "remove-destination": "flag",
    sparse: "value",
    "symbolic-link": "flag"
  },
  mv: { ...SHARED_LONG_OPTIONS, exchange: "flag", "no-copy": "flag" }
};

// hooks/lib/write-targets.ts
var MAX_READINGS = 64;
var UNRESOLVED_TARGET = `the command changes directory in more ways than the hook follows (over ${MAX_READINGS} readings of a relative write target); write to an absolute path or drop the directory changes.`;
function realPath(path) {
  try {
    return realpathSync2(path);
  } catch {
    const parent = dirname(path);
    return parent === path ? path : join(realPath(parent), basename(path));
  }
}

// hooks/lib/non-progress-writes.ts
var PROGRESS_PATH = /^\.agent-runs\/[^/]/;
var PATCH_TARGET = new RegExp(`^\\*\\*\\*${SPACE}+(Add File:|Update File:|Delete File:|Move to:)${SPACE}*`);
var TRAILING_SPACE = new RegExp(`${SPACE}+$`);
function isProgressPath(path, roots) {
  const root = roots.find((candidate) => path.startsWith(`${candidate}/`));
  const fromRoot = (root === void 0 ? path : path.slice(root.length + 1)).replace(/^\.\//, "");
  const wrapped = `/${fromRoot}/`;
  return PROGRESS_PATH.test(fromRoot) && !wrapped.includes("/../") && !wrapped.includes("/.git/");
}
function patchTargets(text) {
  return text.split("\n").flatMap((line) => {
    const header = PATCH_TARGET.exec(line);
    return header ? [line.slice(header[0].length).replace(TRAILING_SPACE, "")] : [];
  });
}
function writtenPaths(payload) {
  const filePath = textOf(valueAt(payload, "tool_input", "file_path") || valueAt(payload, "tool_input", "notebook_path"));
  const patch = textOf(valueAt(payload, "tool_input", "patch"));
  const command = textOf(valueAt(payload, "tool_input", "command"));
  return [...filePath === "" ? [] : [filePath], ...patchTargets(patch), ...command.includes("apply_patch") ? patchTargets(command) : []];
}
function decideNonProgressWrites(payload, env) {
  const paths = writtenPaths(payload);
  if (paths.length === 0) return void 0;
  const root = projectRoot(payload, env);
  const roots = [root, realPath(root)];
  const rejected = paths.find((path) => !isProgressPath(path, roots));
  if (rejected === void 0) return void 0;
  return `Blocked: this role may write only under .agent-runs/. Write reports there; delegate code changes to the developer.
Target rejected: ${rejected}`;
}

// hooks/lib/code-roots.ts
import { readFileSync as readFileSync2 } from "node:fs";
import { join as join2 } from "node:path";
var UNAVAILABLE = { roots: [], rootBinding: false };
function codeRoots(payload, env) {
  const directory = isNonEmptyString(env.CLAUDE_PROJECT_DIR) ? env.CLAUDE_PROJECT_DIR : gitTopLevel(lenientText(payload, "cwd") || ".");
  if (directory === "") return UNAVAILABLE;
  try {
    const roots = JSON.parse(readFileSync2(join2(directory, ".agent-factory", "binding.json"), "utf8")).code_roots;
    if (!Array.isArray(roots) || !roots.every((root) => typeof root === "string")) return UNAVAILABLE;
    if (roots.some((root) => root === "." || root === "./")) return { roots: [], rootBinding: true };
    return roots.join("|") === "" ? UNAVAILABLE : { roots, rootBinding: false };
  } catch {
    return UNAVAILABLE;
  }
}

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

// hooks/require-run-record.ts
var BLOCK_MESSAGE = "Blocked: no run record for this branch (.agent-runs/metrics_none.md is missing or belongs to another branch), so no code can be written. Reply blocked naming the missing run record; the orchestrator starts it with node .agent-factory/bin/run-state.mjs init (orchestrator step 1) and relaunches you.";
var PATH_FIELDS = ["file_path", "notebook_path"];
function hasRunRecord(root, runState) {
  return spawnSync(process.execPath, [runState, "check-run"], { cwd: root, stdio: "ignore" }).status === 0;
}
function relativeTo(root, payload) {
  const toolInput = payload.tool_input;
  if (typeof toolInput !== "object" || toolInput === null || Array.isArray(toolInput)) return payload;
  const prefix = `${root}/`;
  const relative = Object.entries(toolInput).map(([name, value]) => [
    name,
    PATH_FIELDS.includes(name) && typeof value === "string" && value.startsWith(prefix) ? value.slice(prefix.length) : value
  ]);
  return { ...payload, tool_input: Object.fromEntries(relative) };
}
function writesCode(payload) {
  try {
    return decideNonProgressWrites(payload, process.env) !== void 0 || decideSourceWrites(payload, process.env) !== void 0;
  } catch {
    return true;
  }
}
function payloadOf(input) {
  try {
    return parsePayload(input);
  } catch {
    return void 0;
  }
}
function decide(input) {
  const payload = payloadOf(input);
  const { CLAUDE_PROJECT_DIR: directory } = process.env;
  const root = isNonEmptyString(directory) ? directory : gitTopLevel(lenientText(payload, "cwd") || ".");
  if (root === "") return void 0;
  const runState = join3(root, ".agent-factory", "bin", "run-state.mjs");
  if (!existsSync(runState) || hasRunRecord(root, runState)) return void 0;
  return payload === void 0 || writesCode(relativeTo(root, payload)) ? BLOCK_MESSAGE : void 0;
}
if (isEntry(import.meta.url)) guard("require-run-record", decide);
