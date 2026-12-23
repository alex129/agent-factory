import { createRequire as __createRequire } from 'node:module';
const require = __createRequire(import.meta.url);

// hooks/require-end.ts
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync as readFileSync2 } from "node:fs";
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

// hooks/require-end.ts
var CHECK_RUN_FOREIGN_STATUS = 2;
function lastOpenPhase(metrics) {
  const open = /* @__PURE__ */ new Map();
  let order = 0;
  for (const line of metrics.split("\n")) {
    const [phase, event] = line.trim().split(/\s+/);
    if (event === "start") open.set(phase, ++order);
    if (event === "end") open.delete(phase);
  }
  return [...open].sort(([, first], [, second]) => first - second).at(-1)?.[0] ?? "none";
}
function runStateScript(root, operation, stdio) {
  const script = join(root, ".agent-factory", "bin", "run-state.mjs");
  return spawnSync(process.execPath, [script, operation], { cwd: root, stdio: ["ignore", stdio, stdio] }).status;
}
function openRunMetrics(input) {
  const payload = parsePayload(input);
  if (lenientText(payload, "stop_hook_active") === "true") return void 0;
  const directory = resolve(lenientText(payload, "cwd") || ".");
  const root = gitTopLevel(directory) || directory;
  const file = join(root, ".agent-runs", "metrics_none.md");
  const transcript = lenientText(payload, "transcript_path");
  if (!existsSync(file) || transcript === "" || !readFileSync2(transcript, "utf8").includes("metrics_none.md")) return void 0;
  if (!existsSync(join(root, ".agent-factory", "bin", "run-state.mjs"))) return void 0;
  return { root, metrics: readFileSync2(file, "utf8") };
}
function decide(input) {
  const run = openRunMetrics(input);
  if (run === void 0 || runStateScript(run.root, "check-run", "ignore") === CHECK_RUN_FOREIGN_STATUS) return;
  if (run.metrics.split("\n").some((line) => line.startsWith("end "))) {
    if (runStateScript(run.root, "check-end", "inherit") !== 0) process.exitCode = 2;
    return;
  }
  block(
    `The run has not reached its end: .agent-runs/metrics_none.md has no \`end\` line (last phase started and not ended: ${lastOpenPhase(run.metrics)}). Steps 7.5, 7.8, 8\u20139 and 10 run at every size and with every exemption. Continue from that phase and write \`end <reason>\` at step 10 (or \`end early\` / \`end needs-decision\` on a step-5 stop).`
  );
}
if (isEntry(import.meta.url)) {
  try {
    decide(readInput());
  } catch {
    process.exitCode = 0;
  }
}
