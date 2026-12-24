import { createRequire as __createRequire } from 'node:module';
const require = __createRequire(import.meta.url);

// hooks/codex-dispatch.ts
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync as readFileSync2, statSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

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

// hooks/codex-dispatch.ts
var DEFAULT_ROLE = "orchestrator";
var CODEX_GUARD = "danger-guard";
var MISSING_HOOK_STATUS = 127;
var own = (lists, role) => Object.hasOwn(lists, role) ? lists[role] : void 0;
function coreHooks(root) {
  const installed = join(root, ".agent-factory", "bin", "hooks");
  if (root !== "" && existsSync(installed) && statSync(installed).isDirectory()) return { directory: installed, extension: ".mjs" };
  const self = fileURLToPath(import.meta.url);
  return { directory: dirname(self), extension: extname(self) };
}
function stepsFor(root, role) {
  const dispatch2 = JSON.parse(readFileSync2(join(root || ".", ".codex", "hooks", "dispatch.json"), "utf8"));
  const { directory, extension } = coreHooks(root);
  const core = (entry) => {
    const [name, ...args] = entry.trim().split(/\s+/);
    const env = name === CODEX_GUARD ? { ...process.env, HARNESS_PROVIDER: "codex" } : process.env;
    return { program: process.execPath, script: join(directory, `${name}${extension}`), args, env };
  };
  const project = (entry) => {
    const [name, ...args] = entry.trim().split(/\s+/);
    return { program: "bash", script: join(root || ".", "harness", "hooks", `${name}.sh`), args, env: process.env };
  };
  return [
    ...dispatch2.global.map(core),
    ...dispatch2.project_global.map(project),
    ...(own(dispatch2.roles, role) ?? dispatch2.roles[DEFAULT_ROLE]).map(core),
    ...(own(dispatch2.project_roles, role) ?? []).map(project)
  ];
}
function runStep({ program, script, args, env }, input) {
  if (!existsSync(script)) {
    process.stderr.write(`codex-dispatch cannot run the missing hook ${script}
`);
    process.exitCode = MISSING_HOOK_STATUS;
    return true;
  }
  const result = spawnSync(program, [script, ...args], { input, env, encoding: "utf8", stdio: ["pipe", "pipe", "inherit"] });
  if (result.status !== 0) {
    process.exitCode = result.status ?? BLOCK_STATUS;
    return true;
  }
  const output = result.stdout.replace(/\n+$/, "");
  if (output !== "") process.stdout.write(output);
  return output !== "";
}
function dispatch() {
  const input = readInput();
  const payload = lenientPayload(input);
  const role = lenientText(payload, "agent_type") || lenientText(payload, "agentType") || DEFAULT_ROLE;
  for (const step of stepsFor(gitTopLevel(process.cwd()), role)) {
    if (runStep(step, input)) return;
  }
}
if (isEntry(import.meta.url)) {
  try {
    dispatch();
  } catch (error) {
    block(`codex-dispatch could not run the hooks: ${errorMessage(error)}`);
  }
}
