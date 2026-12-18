import { createRequire as __createRequire } from 'node:module';
const require = __createRequire(import.meta.url);

// scripts/run-state.mjs
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
var PHASES = ["plan", "implement", "verify", "review", "deliver", "ci"];
var COUNTERS = ["implementerBatches", "testWriterBatches", "reviewRounds", "fixRounds", "verificationFailures"];
var ENTRY_PREFIXES = { decision: "d", followup: "f", doubt: "q" };
var CLOSE_REASONS = { q: ["answered", "resolved"], f: ["fixed"] };
var BATCH_PHASES = ["contract", "contract-fix", "red", "red-fix", "green", "close", "fix", "fix-tests"];
var VERDICTS = ["APPROVED", "CHANGES_REQUESTED"];
var END_REASONS = ["approved", "stalled", "needs-decision", "early"];
var EARLY_FAILURES_MIN = 2;
var IDENTITY_KEYS = ["issue", "change", "lane", "size", "environments", "context", "harnessVersion"];
var IDENTITY_FIXED = { change: "none", lane: "issue" };
var ROUND_END = /^round \d+ (first|fix) end /m;
var Refusal = class extends Error {
};
var metricsPath = (cwd) => join(cwd, ".agent-runs", "metrics_none.md");
var entryPath = (cwd, id) => join(cwd, ".agent-runs", `entry_${id}.md`);
function stamp(now) {
  return `${now().toISOString().slice(0, 19)}Z`;
}
function latestCounter(text, counter) {
  const matches = [...text.matchAll(new RegExp(`^${counter} (\\d+)\\s*$`, "gm"))];
  return matches.length === 0 ? 0 : Number(matches.at(-1)[1]);
}
function registeredIds(text) {
  return [...text.matchAll(/^(?:decision|followup|doubt) ([dfq]\d+)\s*$/gm)].map((match) => match[1]);
}
function closedIds(text) {
  return [...text.matchAll(/^close ([dfq]\d+) \S+\s*$/gm)].map((match) => match[1]);
}
function openDoubts(text) {
  const closed = closedIds(text);
  return [...text.matchAll(/^doubt (q\d+)\s*$/gm)].map((match) => match[1]).filter((id) => !closed.includes(id));
}
function endRule(metricsText, reason) {
  if (!END_REASONS.includes(reason)) return `end reason "${reason}" is not one of ${END_REASONS.join("|")}`;
  if (ROUND_END.test(metricsText)) {
    const doubts = openDoubts(metricsText).length;
    if (reason === "approved" && doubts > 0) return `end approved with ${doubts} open Doubts: write end=needs-decision`;
    return null;
  }
  if (reason !== "early") return `end ${reason} needs a "round N first|fix end" line in metrics_none.md: run the review panel first`;
  if (!/^implement start /m.test(metricsText)) return null;
  if (latestCounter(metricsText, "verificationFailures") >= EARLY_FAILURES_MIN) return null;
  return 'end early after implement start needs verificationFailures of 2 or a "round N first|fix end" line in metrics_none.md';
}
function checkEnd(metricsText) {
  const endLines = metricsText.split("\n").filter((line) => line.startsWith("end "));
  if (endLines.length === 0) return null;
  return endRule(metricsText, endLines.at(-1).split(" ")[1]?.trim());
}
function headSha(cwd) {
  const result = spawnSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8" });
  const sha = result.status === 0 ? result.stdout.trim() : "";
  return sha === "" ? null : sha;
}
function opLines(op, text, { now, cwd }) {
  if (op === "ci-handback") return [`ci handback ${stamp(now)}`];
  const register = op.match(/^(decision|followup|doubt):(\w+)$/);
  if (register) {
    const [, kind, id] = register;
    if (!new RegExp(`^${ENTRY_PREFIXES[kind]}\\d+$`).test(id)) throw new Refusal(`id "${id}" in op "${op}" must start with ${ENTRY_PREFIXES[kind]}`);
    if (!existsSync(entryPath(cwd, id))) throw new Refusal(`entry file .agent-runs/entry_${id}.md is missing: write it before op "${op}"`);
    if (registeredIds(text).includes(id)) throw new Refusal(`id "${id}" in op "${op}" is already registered`);
    return [`${kind} ${id}`];
  }
  const close = op.match(/^close:(\w+):(\w+)$/);
  if (close) {
    const [, id, reason] = close;
    if (!registeredIds(text).includes(id)) throw new Refusal(`unknown id "${id}" in op "${op}"`);
    if (closedIds(text).includes(id)) throw new Refusal(`id "${id}" in op "${op}" is already closed`);
    if (!CLOSE_REASONS[id[0]]?.includes(reason)) throw new Refusal(`reason "${reason}" in op "${op}" is not allowed for ${id}`);
    return [`close ${id} ${reason}`];
  }
  const batch = op.match(/^batch:([\w-]*)$/);
  if (batch) {
    if (!BATCH_PHASES.includes(batch[1])) throw new Refusal(`unknown batch phase "${batch[1]}" in op "${op}"`);
    const sha = headSha(cwd);
    if (sha === null) throw new Refusal(`op "${op}" needs a commit: HEAD cannot be read`);
    if ([...text.matchAll(/^batch \S+ (\S+)\s*$/gm)].some((match) => match[1] === sha))
      throw new Refusal(`commit ${sha} in op "${op}" is already recorded`);
    return [`batch ${batch[1]} ${sha}`];
  }
  const phase = op.match(/^(\w+):(start|end)$/);
  if (phase) {
    if (!PHASES.includes(phase[1])) throw new Refusal(`unknown phase "${phase[1]}" in op "${op}"`);
    return [`${phase[1]} ${phase[2]} ${stamp(now)}`];
  }
  const round = op.match(/^round:(\d+):(\w+):start$/);
  if (round) {
    if (round[2] !== "first" && round[2] !== "fix") throw new Refusal(`unknown round kind "${round[2]}" in op "${op}"`);
    return [`round ${round[1]} ${round[2]} start ${stamp(now)}`];
  }
  const increment = op.match(/^(\w+)\+1$/);
  if (increment) {
    if (!COUNTERS.includes(increment[1])) throw new Refusal(`unknown counter "${increment[1]}" in op "${op}"`);
    return [`${increment[1]} ${latestCounter(text, increment[1]) + 1}`];
  }
  const assignment = op.match(/^(\w+)=(.*)$/);
  if (assignment) {
    const [, key, value] = assignment;
    if (COUNTERS.includes(key)) {
      if (!/^\d+$/.test(value)) throw new Refusal(`counter value "${value}" in op "${op}" is not an integer`);
      return [`${key} ${Number(value)}`];
    }
    if (key === "verdict") {
      const verdict = value.toUpperCase();
      if (!VERDICTS.includes(verdict)) throw new Refusal(`unknown verdict "${value}" in op "${op}"`);
      return [`verdict ${verdict}`];
    }
    if (key === "end") {
      const reason = endRule(text, value);
      if (reason) throw new Refusal(reason);
      return [`end ${value}`];
    }
  }
  throw new Refusal(`unknown op "${op}"`);
}
function applyOps(metricsText, ops, { now, cwd }) {
  let text = metricsText;
  const added = [];
  for (const op of ops) {
    for (const line of opLines(op, text, { now, cwd })) {
      added.push(line);
      text = `${text}${text === "" || text.endsWith("\n") ? "" : "\n"}${line}
`;
    }
  }
  return added;
}
function currentBranch(cwd) {
  const result = spawnSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd, encoding: "utf8" });
  const branch = result.status === 0 ? result.stdout.trim() : "";
  return branch === "" ? null : branch;
}
function checkRun(metricsText, branch) {
  const recorded = metricsText.match(/^branch (.+)$/m)?.[1].trim();
  if (recorded === void 0 || branch === null || recorded === branch) return null;
  return `.agent-runs/metrics_none.md belongs to branch ${recorded}, not to ${branch}`;
}
function init(args, { cwd, now }) {
  const resume = args.includes("--resume");
  const noTokens = args.includes("--no-tokens");
  const values = { ...IDENTITY_FIXED };
  for (const arg of args.filter((item) => item !== "--no-tokens" && item !== "--resume")) {
    const separator = arg.indexOf("=");
    const key = separator === -1 ? "" : arg.slice(0, separator);
    if (!IDENTITY_KEYS.includes(key) || key in IDENTITY_FIXED) throw new Refusal(`unknown init argument "${arg}"`);
    values[key] = arg.slice(separator + 1);
  }
  const lines = IDENTITY_KEYS.filter((key) => values[key] !== void 0).map((key) => `${key} ${values[key]}`);
  const branch = currentBranch(cwd);
  if (branch !== null) lines.push(`branch ${branch}`);
  if (!resume) lines.push(`plan start ${stamp(now)}`);
  mkdirSync(join(cwd, ".agent-runs"), { recursive: true });
  if (!resume) {
    for (const file of readdirSync(join(cwd, ".agent-runs")).filter((name) => /^entry_.+\.md$/.test(name))) rmSync(join(cwd, ".agent-runs", file));
  }
  writeFileSync(metricsPath(cwd), `${lines.join("\n")}
`);
  if (!noTokens && !resume) writeFileSync(join(cwd, ".agent-runs", "tokens.md"), "");
}
function readMetrics(cwd) {
  return existsSync(metricsPath(cwd)) ? readFileSync(metricsPath(cwd), "utf8") : "";
}
function main(argv, { cwd, now }) {
  const result = (code, stderr = "") => ({ code, stdout: "", stderr: stderr && `${stderr}
` });
  try {
    if (argv.length === 0) throw new Refusal("no op given");
    if (argv[0] === "init") {
      init(argv.slice(1), { cwd, now });
      return { ...result(0), stdout: "wrote .agent-runs/metrics_none.md\n" };
    }
    if (argv[0] === "check-run") {
      if (!existsSync(metricsPath(cwd))) return result(2, ".agent-runs/metrics_none.md is missing");
      const reason = checkRun(readMetrics(cwd), currentBranch(cwd));
      return reason ? result(2, reason) : result(0);
    }
    if (argv[0] === "check-end") {
      const reason = checkEnd(readMetrics(cwd));
      return reason ? result(2, reason) : result(0);
    }
    const text = readMetrics(cwd);
    const added = applyOps(text, argv, { now, cwd });
    mkdirSync(join(cwd, ".agent-runs"), { recursive: true });
    appendFileSync(metricsPath(cwd), `${text === "" || text.endsWith("\n") ? "" : "\n"}${added.join("\n")}
`);
    return result(0);
  } catch (error) {
    if (error instanceof Refusal) return result(1, error.message);
    throw error;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { code, stdout, stderr } = main(process.argv.slice(2), { cwd: process.cwd(), now: () => /* @__PURE__ */ new Date() });
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  process.exitCode = code;
}
export {
  applyOps,
  checkEnd,
  checkRun,
  endRule,
  init,
  main
};
