import { createRequire as __createRequire } from 'node:module';
const require = __createRequire(import.meta.url);

// hooks/record-agent-session.ts
import { existsSync as existsSync2 } from "node:fs";

// hooks/lib/hook-entry.ts
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
function isEntry(moduleUrl) {
  const script = process.argv[1];
  return script !== void 0 && moduleUrl === pathToFileURL(realpathSync(script)).href;
}
var readInput = () => readFileSync(0, "utf8");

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

// hooks/lib/usage-log.ts
import { appendFileSync, existsSync, readFileSync as readFileSync2 } from "node:fs";
import { join } from "node:path";

// hooks/lib/json-lines.ts
function parseJsonLines(text) {
  return text.split("\n").flatMap((line) => {
    try {
      const record = JSON.parse(line);
      return record !== null && typeof record === "object" ? [record] : [];
    } catch {
      return [];
    }
  });
}

// hooks/lib/usage-log.ts
var SESSION_EVENT = "session";
var AGENT_EVENT = "agent";
var USAGE_LOG_NAME = "tokens.md";
var AGENT_RECORDING_EVENTS = /* @__PURE__ */ new Set(["SubagentStart", "SubagentStop"]);
function usageLogPath(root) {
  return join(root, ".agent-runs", USAGE_LOG_NAME);
}
var isSessionRecordOf = (session) => (record) => record.event === SESSION_EVENT && record.session === session;
var isAgentRecordOf = (session, agentId) => (record) => record.event === AGENT_EVENT && record.session === session && record.agentId === agentId;
function agentOf(payload) {
  if (!AGENT_RECORDING_EVENTS.has(payload?.hook_event_name)) return null;
  if (!isNonEmptyString(payload?.agent_id) || !isNonEmptyString(payload?.agent_type)) return null;
  return { agentId: payload.agent_id, agentType: payload.agent_type };
}
function missingRecords(records, session, agent) {
  const missing = [];
  if (!records.some(isSessionRecordOf(session))) missing.push({ event: SESSION_EVENT, session });
  if (agent !== null && !records.some(isAgentRecordOf(session, agent.agentId))) {
    missing.push({ event: AGENT_EVENT, session, agentId: agent.agentId, agentType: agent.agentType });
  }
  return missing;
}
function recordSession(payload, { root }) {
  const session = payload?.session_id;
  if (!isNonEmptyString(session)) return;
  const log = usageLogPath(root);
  if (!existsSync(log)) return;
  const missing = missingRecords(parseJsonLines(readFileSync2(log, "utf8")), session, agentOf(payload));
  if (missing.length === 0) return;
  appendFileSync(log, missing.map((record) => `${JSON.stringify(record)}
`).join(""));
}

// hooks/record-agent-session.ts
function run() {
  const directory = process.env.CLAUDE_PROJECT_DIR;
  if (directory && !existsSync2(usageLogPath(directory))) return;
  const payload = JSON.parse(readInput());
  recordSession(payload, { root: projectRoot(payload, process.env) });
}
if (isEntry(import.meta.url)) {
  try {
    run();
  } catch {
    process.exitCode = 0;
  }
}
