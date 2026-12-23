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

// hooks/block-non-progress-writes.ts
if (isEntry(import.meta.url)) {
  guard("block-non-progress-writes", (input) => decideNonProgressWrites(parsePayload(input), process.env));
}
