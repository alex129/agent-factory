import { createRequire as __createRequire } from 'node:module';
const require = __createRequire(import.meta.url);

// scripts/run-state.mjs
import { spawnSync } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix, resolve } from "node:path";
import { pathToFileURL } from "node:url";
var PHASES = ["plan", "implement", "verify", "review", "deliver", "ci"];
var COUNTERS = ["fixRounds", "verificationFailures"];
var ENTRY_PREFIXES = { decision: "d", followup: "f", doubt: "q" };
var CLOSE_REASONS = { q: ["answered", "resolved"], f: ["fixed"] };
var BATCH_PHASES = ["contract", "contract-fix", "red", "red-fix", "green", "close", "fix", "fix-tests"];
var END_REASONS = ["approved", "stalled", "needs-decision", "early"];
var EARLY_FAILURES_MIN = 2;
var IDENTITY_KEYS = ["issue", "change", "lane", "size", "environments", "context", "harnessVersion", "conventions"];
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
    if (key === "end") {
      const reason = endRule(text, value) ?? (value === "approved" ? verificationRule(text, cwd) : null);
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
function readBinding(cwd) {
  try {
    return JSON.parse(readFileSync(join(cwd, ".agent-factory", "binding.json"), "utf8"));
  } catch {
    return {};
  }
}
var TEMPLATE_PARTS = /(<[^>]*>…?|\s…)/;
var REGEX_SPECIALS = /[.*+?^${}()|[\]\\]/g;
function templatePattern(template) {
  const source = template.split(TEMPLATE_PARTS).map((part, index) => {
    if (index % 2 === 0) return part.replace(REGEX_SPECIALS, "\\$&");
    return part.startsWith("<") ? ".+" : "(?: .+)?";
  }).join("");
  return new RegExp(`^${source}$`);
}
function declaredTemplates(binding, kind) {
  const kinds = binding.tests?.kinds ?? [];
  if (kind === "final") return kinds.map((item) => item.run).filter((run) => typeof run === "string");
  return [...(binding.environments ?? []).flatMap((environment) => environment.checks ?? []), ...kinds.flatMap((item) => item.checks ?? [])];
}
var matchesTemplate = (command, templates) => templates.some((template) => templatePattern(template).test(command));
function git(cwd, args, env = process.env) {
  return spawnSync("git", args, { cwd, env, encoding: "utf8" });
}
function worktreeTree(cwd) {
  const directory = mkdtempSync(join(tmpdir(), "run-state-index-"));
  try {
    const index = join(directory, "index");
    const source = git(cwd, ["rev-parse", "--git-path", "index"]);
    if (source.status === 0 && existsSync(resolve(cwd, source.stdout.trim()))) copyFileSync(resolve(cwd, source.stdout.trim()), index);
    const env = { ...process.env, GIT_INDEX_FILE: index };
    const added = git(cwd, ["add", "-A"], env);
    const pruned = added.status === 0 ? git(cwd, ["rm", "-r", "-q", "--cached", "--ignore-unmatch", "--", ".agent-runs"], env) : added;
    const written = pruned.status === 0 ? git(cwd, ["write-tree"], env) : pruned;
    if (written.status !== 0) throw new Refusal(`cannot compute the tree of the worktree: ${written.stderr.trim()}`);
    return written.stdout.trim();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
function appendMetrics(cwd, line) {
  const text = readMetrics(cwd);
  appendFileSync(metricsPath(cwd), `${text === "" || text.endsWith("\n") ? "" : "\n"}${line}
`);
}
function verify(args, { cwd }) {
  const [kind] = args;
  const separator = args.indexOf("--");
  if (kind !== "gate" && kind !== "final" || separator !== 1 || separator === args.length - 1) {
    throw new Refusal("verify needs <gate|final> -- <command>");
  }
  const command = args.slice(separator + 1).join(" ");
  if (!matchesTemplate(command, declaredTemplates(readBinding(cwd), kind))) {
    throw new Refusal(`"${command}" matches no ${kind === "final" ? "test kind run" : "environment or test kind check"} the project declares`);
  }
  const ran = spawnSync("bash", ["-c", command], { cwd, stdio: "inherit" });
  const code = ran.status ?? 1;
  if (!existsSync(metricsPath(cwd))) return { code, stdout: "", stderr: "" };
  appendMetrics(cwd, `verify ${kind} ${code === 0 ? "PASS" : "FAIL"} ${worktreeTree(cwd)} ${command}`);
  return { code, stdout: "", stderr: "" };
}
function changedSinceHarnessVersion(cwd, version) {
  const diff = git(cwd, ["diff", "--name-only", version]);
  if (diff.status !== 0) throw new Refusal(`cannot read the changes since harnessVersion ${version}: ${diff.stderr.trim()}`);
  const untracked = git(cwd, ["ls-files", "--others", "--exclude-standard"]);
  return [...diff.stdout.split("\n"), ...untracked.stdout.split("\n").filter((name) => !name.startsWith(".agent-runs/"))].filter(Boolean);
}
function verifyAccept(args, { cwd }) {
  const [command, file] = args;
  if (args.length !== 2 || command === "" || file === "") throw new Refusal('verify-accept needs "<command>" <file>');
  if (!existsSync(metricsPath(cwd))) throw new Refusal(".agent-runs/metrics_none.md is missing: run init first");
  const version = readMetrics(cwd).match(/^harnessVersion (\S+)\s*$/m)?.[1];
  if (version === void 0) throw new Refusal("the metrics file has no harnessVersion line: cannot tell whether the file belongs to the block");
  const target = posix.normalize(file);
  if (changedSinceHarnessVersion(cwd, version).includes(target)) {
    throw new Refusal(`${file} changed since harnessVersion ${version}, so it belongs to the block: fix the failure instead of accepting it`);
  }
  appendMetrics(cwd, `verify accept ${worktreeTree(cwd)} ${command} ${file}`);
  return { code: 0, stdout: "", stderr: "" };
}
function verificationRule(text, cwd) {
  const tree = worktreeTree(cwd);
  const state = /* @__PURE__ */ new Map();
  for (const line of text.split("\n")) {
    const gate = line.match(/^verify gate (PASS|FAIL) (\S+) (.+)$/);
    if (gate !== null && gate[2] === tree) {
      state.set(gate[3], gate[1]);
      continue;
    }
    const accept = line.match(/^verify accept (\S+) (.+) \S+$/);
    if (accept !== null && accept[1] === tree && state.get(accept[2]) === "FAIL") state.set(accept[2], "ACCEPTED");
  }
  if (state.size === 0)
    return "end approved needs a verified green: no gate verification ran on the current code, run step 7.5 through run-state verify gate";
  const red = [...state].find(([, status]) => status === "FAIL");
  return red === void 0 ? null : `end approved needs a verified green: the latest gate verification of "${red[0]}" failed on the current code`;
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
    if (argv[0] === "verify") return verify(argv.slice(1), { cwd });
    if (argv[0] === "verify-accept") return verifyAccept(argv.slice(1), { cwd });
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
  main,
  verify,
  verifyAccept
};
