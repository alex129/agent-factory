import { createRequire as __createRequire } from 'node:module';
const require = __createRequire(import.meta.url);

// scripts/run-state.ts
import { readFileSync as readFileSync4 } from "node:fs";
import { pathToFileURL } from "node:url";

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

// scripts/run-state/main.ts
import { existsSync as existsSync8, mkdirSync as mkdirSync4 } from "node:fs";
import { join as join10 } from "node:path";

// scripts/run-state/archive.ts
import { existsSync as existsSync2, mkdirSync, readdirSync, renameSync, rmdirSync, rmSync } from "node:fs";
import { join as join2 } from "node:path";

// scripts/run-state/files.ts
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join, relative, resolve as resolve2, sep } from "node:path";

// scripts/run-state/record.ts
var RUNS = ".agent-runs";
var METRICS = `${RUNS}/metrics_none.md`;
var REPLY_WORDS = ["done", "blocked", "intent", "APPROVED", "CHANGES_REQUESTED"];
var ENTRY_PREFIXES = { decision: "d", followup: "f", doubt: "q" };
var stamp = (now) => `${now().toISOString().slice(0, 19)}Z`;
var withNewline = (text) => text === "" || text.endsWith("\n") ? text : `${text}
`;
var launchLine = (name, attempt) => `launch ${name} ${attempt}`;
var replyLine = (report, word) => `reply ${report} ${word}`;
var acceptLine = (name) => `accept ${name}`;
var failedLine = (name) => `failed ${name}`;
var closeLine = (id, reason) => `close ${id} ${reason}`;
var entryLine = (kind, id) => `${kind} ${id}`;
var endLine = (reason) => `end ${reason}`;
var verifyLine = (kind, passed, tree, command) => `verify ${kind} ${passed ? "PASS" : "FAIL"} ${tree} ${command}`;
var verifyAcceptLine = (tree, command, file) => `verify accept ${tree} ${command} ${file}`;
function declaredReply(launch) {
  const declared = launch.match(/^Reply: .* reply (\S+) <word> --record (\S+)$/m);
  return declared === null ? void 0 : { report: declared[1], record: declared[2] };
}
var launchPrefix = (name) => `launch ${name}`;
var lastLaunchIndex = (lines, name) => lines.findLastIndex((line) => line.startsWith(launchPrefix(`${name} `)));
function hasReplyAfterLaunch(text, name, reply2) {
  const lines = text.split("\n");
  return lines.slice(lastLaunchIndex(lines, name) + 1).includes(reply2);
}
function gateStates(text, tree) {
  const states = /* @__PURE__ */ new Map();
  for (const line of text.split("\n")) {
    const gate = line.match(/^verify gate (PASS|FAIL) (\S+) (.+)$/);
    if (gate !== null && gate[2] === tree) {
      states.set(gate[3], gate[1]);
      continue;
    }
    const accept = line.match(/^verify accept (\S+) (.+) \S+$/);
    if (accept !== null && accept[1] === tree && states.get(accept[2]) === "FAIL") states.set(accept[2], "ACCEPTED");
  }
  return states;
}
function latestCounter(text, counter) {
  const matches = [...text.matchAll(new RegExp(`^${counter} (\\d+)\\s*$`, "gm"))];
  return matches.length === 0 ? 0 : Number(matches[matches.length - 1][1]);
}
var registeredIds = (text) => [...text.matchAll(/^(?:decision|followup|doubt) ([dfq]\d+)\s*$/gm)].map((match) => match[1]);
var closedIds = (text) => [...text.matchAll(/^close ([dfq]\d+) \S+\s*$/gm)].map((match) => match[1]);
function openDoubts(text) {
  const closed = closedIds(text);
  return [...text.matchAll(/^doubt (q\d+)\s*$/gm)].map((match) => match[1]).filter((id) => !closed.includes(id));
}
function lastEnd(text) {
  const line = text.split("\n").filter((item) => item.startsWith("end ")).at(-1);
  return line?.split(" ")[1]?.trim();
}
var recordedBranch = (text) => text.match(/^branch (.+)$/m)?.[1].trim();
var recordedIssue = (text) => text.match(/^issue (.*)$/m)?.[1].trim();
var isSingleWord = (value) => /^\S+$/.test(value);
var isSafeSegment = (value) => !["", ".", ".."].includes(value) && !/[/\\]/.test(value);
var recordedHarnessVersion = (text) => text.match(/^harnessVersion (\S+)\s*$/m)?.[1];
function checkRun(text, branch) {
  const recorded = recordedBranch(text);
  if (recorded === void 0 || branch === null || recorded === branch) return null;
  return `${METRICS} belongs to branch ${recorded}, not to ${branch}`;
}

// scripts/run-state/files.ts
var metricsPath = (cwd) => join(cwd, METRICS);
var readText = (file) => existsSync(file) ? readFileSync(file, "utf8") : "";
var readMetrics = (cwd) => readText(metricsPath(cwd));
function appendRecordLines(file, lines) {
  const text = readText(file);
  appendFileSync(file, `${withNewline(text).slice(text.length)}${lines.join("\n")}
`);
}
var repositoryPath = (root, path) => relative(root, resolve2(root, path)).split(sep).join("/");

// scripts/run-state/refusal.ts
var Refusal = class extends Error {
};

// scripts/run-state/archive.ts
var DONE = "done";
var KEPT = ["explorations", DONE];
function checkIssueSegment(issue) {
  if (!isSafeSegment(issue)) throw new Refusal(`issue "${issue}" cannot name a folder of ${RUNS}/${DONE}/`);
}
function recordedArchive(cwd) {
  if (!existsSync2(metricsPath(cwd))) return null;
  const issue = recordedIssue(readMetrics(cwd)) ?? "none";
  checkIssueSegment(issue);
  return issue;
}
function moveEntries(from, to, names) {
  for (const name of names) {
    rmSync(join2(to, name), { recursive: true, force: true });
    renameSync(join2(from, name), join2(to, name));
  }
}
function archiveRun(cwd, issue) {
  const directory = join2(cwd, RUNS);
  const target = join2(directory, DONE, issue);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  moveEntries(
    directory,
    target,
    readdirSync(directory).filter((name) => !KEPT.includes(name))
  );
}
function restore([issue = ""], { cwd }) {
  checkIssueSegment(issue);
  const directory = join2(cwd, RUNS);
  const source = join2(directory, DONE, issue);
  if (!existsSync2(source)) throw new Refusal(`no archive of issue ${issue} in ${RUNS}/${DONE}/`);
  const current = recordedArchive(cwd);
  if (current === issue) throw new Refusal(`the current run record already is issue ${issue}`);
  if (current !== null) archiveRun(cwd, current);
  moveEntries(source, directory, readdirSync(source));
  rmdirSync(source);
  return { code: 0, stdout: `restored ${issue}
`, stderr: "" };
}

// scripts/run-state/end-rule.ts
var END_REASONS = ["approved", "stalled", "needs-decision", "early"];
var EARLY_FAILURES_MIN = 2;
var ROUND_END = /^round \d+ (first|fix) end /m;
var END_RUN = /^accept end_run\d+$/;
function reviewedEndRule(text, reason) {
  const doubts = openDoubts(text).length;
  if (reason === "approved" && doubts > 0) return `end approved with ${doubts} open Doubts: write end=needs-decision`;
  return null;
}
function endRule(text, reason) {
  if (!END_REASONS.includes(reason)) return `end reason "${reason}" is not one of ${END_REASONS.join("|")}`;
  if (ROUND_END.test(text)) return reviewedEndRule(text, reason);
  if (reason !== "early") return `end ${reason} needs a "round N first|fix end" line in metrics_none.md: run the review panel first`;
  if (!/^implement start /m.test(text) || /^failed /m.test(text)) return null;
  if (latestCounter(text, "verificationFailures") >= EARLY_FAILURES_MIN) return null;
  return 'end early after implement start needs verificationFailures of 2 or a "round N first|fix end" line in metrics_none.md';
}
function checkEnd(text) {
  const reason = lastEnd(text);
  return reason === void 0 ? null : endRule(text, reason);
}
function sinceLastEndRun(text) {
  const lines = text.split("\n");
  return lines.slice(lines.findLastIndex((line) => END_RUN.test(line)) + 1).join("\n");
}
function verificationRule(text, tree) {
  const states = gateStates(sinceLastEndRun(text), tree);
  if (states.size === 0)
    return "end approved needs a verified green: no gate verification ran on the current code, run step 7.5 through run-state verify gate";
  const red = [...states].find(([, status]) => status === "FAIL");
  return red === void 0 ? null : `end approved needs a verified green: the latest gate verification of "${red[0]}" failed on the current code`;
}

// scripts/run-state/entry.ts
import { mkdirSync as mkdirSync2, readdirSync as readdirSync2, writeFileSync } from "node:fs";
import { join as join3 } from "node:path";
function nextId(cwd, prefix) {
  const files = readdirSync2(join3(cwd, RUNS)).map((name) => name.match(/^entry_(.+)\.md$/)?.[1]);
  const numbers = [...registeredIds(readMetrics(cwd)), ...files].filter((id) => id?.startsWith(prefix) === true && /^\d+$/.test(id.slice(1))).map((id) => Number(id.slice(1)));
  return `${prefix}${Math.max(0, ...numbers) + 1}`;
}
function entry(args, { cwd, input }) {
  const [kind] = args;
  if (args.length !== 1 || !Object.hasOwn(ENTRY_PREFIXES, kind) || !input?.trim()) {
    throw new Refusal("entry needs <decision|followup|doubt> and the text on stdin");
  }
  mkdirSync2(join3(cwd, RUNS), { recursive: true });
  const id = nextId(cwd, ENTRY_PREFIXES[kind]);
  writeFileSync(join3(cwd, RUNS, `entry_${id}.md`), `${input.replace(/\n+$/, "")}
`);
  appendRecordLines(metricsPath(cwd), [entryLine(kind, id)]);
  return { code: 0, stdout: `${id}
`, stderr: "" };
}

// scripts/run-state/git.ts
import { spawnSync } from "node:child_process";
var OUTPUT_MAX_BUFFER = 256 * 1024 * 1024;
function git(cwd, args, env = process.env) {
  return spawnSync("git", args, { cwd, env, encoding: "utf8", maxBuffer: OUTPUT_MAX_BUFFER });
}
function gitText(cwd, args) {
  const result = git(cwd, args);
  return result.status === 0 ? result.stdout.trim() : "";
}
var headSha = (cwd) => gitText(cwd, ["rev-parse", "HEAD"]) || null;
var currentBranch = (cwd) => gitText(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]) || null;

// scripts/run-state/init.ts
import { mkdirSync as mkdirSync3, readdirSync as readdirSync3, rmSync as rmSync2, writeFileSync as writeFileSync2 } from "node:fs";
import { join as join4 } from "node:path";
var IDENTITY_KEYS = ["issue", "change", "lane", "size", "environments", "context", "harnessVersion", "conventions", "base", "epic"];
var IDENTITY_FIXED = { change: "none", lane: "issue" };
var FLAGS = ["--no-tokens", "--resume"];
var WORD_KEYS = ["base", "epic"];
function identityValues(args) {
  const values = { ...IDENTITY_FIXED };
  for (const arg of args.filter((item) => !FLAGS.includes(item))) {
    const separator = arg.indexOf("=");
    const key = separator === -1 ? "" : arg.slice(0, separator);
    if (!IDENTITY_KEYS.includes(key) || key in IDENTITY_FIXED) throw new Refusal(`unknown init argument "${arg}"`);
    values[key] = arg.slice(separator + 1);
    if (WORD_KEYS.includes(key) && !isSingleWord(values[key])) throw new Refusal(`init argument "${arg}" needs a value with no whitespace`);
  }
  if (values.issue !== void 0) checkIssueSegment(values.issue);
  return values;
}
function removeEntries(directory) {
  for (const file of readdirSync3(directory).filter((name) => /^entry_.+\.md$/.test(name))) rmSync2(join4(directory, file));
}
function clearEarlierRun(cwd) {
  const earlier = recordedArchive(cwd);
  if (earlier === null) removeEntries(join4(cwd, RUNS));
  else archiveRun(cwd, earlier);
}
function init(args, { cwd, now }) {
  const resume = args.includes("--resume");
  const values = identityValues(args);
  const lines = IDENTITY_KEYS.filter((key) => values[key] !== void 0).map((key) => `${key} ${values[key]}`);
  const branch = currentBranch(cwd);
  if (branch !== null) lines.push(`branch ${branch}`);
  if (!resume) lines.push(`plan start ${stamp(now)}`);
  const directory = join4(cwd, RUNS);
  mkdirSync3(directory, { recursive: true });
  if (!resume) clearEarlierRun(cwd);
  writeFileSync2(metricsPath(cwd), `${lines.join("\n")}
`);
  if (!args.includes("--no-tokens") && !resume) writeFileSync2(join4(directory, "tokens.md"), "");
}

// hooks/lib/run-record.ts
var CONVENTIONS_LINE = /^conventions (.*)$/gm;
function recordedConventions(text) {
  const line = [...text.matchAll(CONVENTIONS_LINE)].at(-1)?.[1] ?? "";
  return line.split(",").map((entry2) => entry2.trim()).filter(isNonEmptyString);
}

// scripts/run-state/tree.ts
import { copyFileSync, existsSync as existsSync3, mkdtempSync, rmSync as rmSync3, statSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as join5, resolve as resolve3 } from "node:path";
function copyIndex(cwd, index) {
  const source = git(cwd, ["rev-parse", "--git-path", "index"]);
  if (source.status !== 0) return;
  const file = resolve3(cwd, source.stdout.trim());
  if (!existsSync3(file)) return;
  const seconds = Number(statSync(file, { bigint: true }).mtimeMs / 1000n);
  copyFileSync(file, index);
  utimesSync(index, seconds, seconds);
}
function worktreeTree(cwd) {
  const directory = mkdtempSync(join5(tmpdir(), "run-state-index-"));
  try {
    const index = join5(directory, "index");
    copyIndex(cwd, index);
    const env = { ...process.env, GIT_INDEX_FILE: index };
    const added = git(cwd, ["add", "-A"], env);
    const pruned = added.status === 0 ? git(cwd, ["rm", "-r", "-f", "-q", "--cached", "--ignore-unmatch", "--", RUNS], env) : added;
    const written = pruned.status === 0 ? git(cwd, ["write-tree"], env) : pruned;
    if (written.status !== 0) throw new Refusal(`cannot compute the tree of the worktree: ${written.stderr.trim()}`);
    return written.stdout.trim();
  } finally {
    rmSync3(directory, { recursive: true, force: true });
  }
}

// scripts/run-state/ops.ts
var PHASES = ["plan", "implement", "verify", "review", "deliver", "ci"];
var COUNTERS = ["fixRounds", "verificationFailures"];
var CLOSE_REASONS = { q: ["answered", "resolved"], f: ["fixed"] };
var BATCH_PHASES = ["contract", "contract-fix", "red", "red-fix", "green", "close", "fix", "fix-tests"];
function closeOp([id, reason], { op, text }) {
  if (!registeredIds(text).includes(id)) throw new Refusal(`unknown id "${id}" in op "${op}"`);
  if (closedIds(text).includes(id)) throw new Refusal(`id "${id}" in op "${op}" is already closed`);
  if (!CLOSE_REASONS[id[0]]?.includes(reason)) throw new Refusal(`reason "${reason}" in op "${op}" is not allowed for ${id}`);
  return closeLine(id, reason);
}
function batchOp([batch], { op, text, cwd }) {
  if (!BATCH_PHASES.includes(batch)) throw new Refusal(`unknown batch phase "${batch}" in op "${op}"`);
  const sha = headSha(cwd);
  if (sha === null) throw new Refusal(`op "${op}" needs a commit: HEAD cannot be read`);
  if ([...text.matchAll(/^batch \S+ (\S+)\s*$/gm)].some((match) => match[1] === sha))
    throw new Refusal(`commit ${sha} in op "${op}" is already recorded`);
  return `batch ${batch} ${sha}`;
}
function phaseOp([phase, edge], { op, now }) {
  if (!PHASES.includes(phase)) throw new Refusal(`unknown phase "${phase}" in op "${op}"`);
  return `${phase} ${edge} ${stamp(now)}`;
}
function roundOp([round, kind], { op, now }) {
  if (kind !== "first" && kind !== "fix") throw new Refusal(`unknown round kind "${kind}" in op "${op}"`);
  return `round ${round} ${kind} start ${stamp(now)}`;
}
function incrementOp([counter], { op, text }) {
  if (!COUNTERS.includes(counter)) throw new Refusal(`unknown counter "${counter}" in op "${op}"`);
  return `${counter} ${latestCounter(text, counter) + 1}`;
}
function endOp(value, { text, cwd }) {
  const reason = endRule(text, value) ?? (value === "approved" ? verificationRule(text, worktreeTree(cwd)) : null);
  if (reason) throw new Refusal(reason);
  return endLine(value);
}
function baseOp(value, op) {
  if (!isSingleWord(value)) throw new Refusal(`base value in op "${op}" needs a value with no whitespace`);
  return `base ${value}`;
}
function conventionsOp([value], { op, text }) {
  const paths = value.split(",");
  if (paths.includes("")) throw new Refusal(`conventions value in op "${op}" holds an empty path`);
  if (!isSingleWord(value)) throw new Refusal(`conventions value in op "${op}" needs a value with no whitespace`);
  return `conventions ${[.../* @__PURE__ */ new Set([...recordedConventions(text), ...paths])].join(",")}`;
}
function assignmentOp([key, value], context) {
  if (key === "base") return baseOp(value, context.op);
  if (COUNTERS.includes(key)) {
    if (!/^\d+$/.test(value)) throw new Refusal(`counter value "${value}" in op "${context.op}" is not an integer`);
    return `${key} ${Number(value)}`;
  }
  return key === "end" ? endOp(value, context) : void 0;
}
var RULES = [
  [/^ci-handback$/, (_, { now }) => `ci handback ${stamp(now)}`],
  [/^close:(\w+):(\w+)$/, closeOp],
  [/^launch:([\w-]+):(\d+)$/, ([name, attempt]) => launchLine(name, attempt)],
  [/^accept:([\w-]+)$/, ([name]) => acceptLine(name)],
  [/^failed:([\w-]+)$/, ([name]) => failedLine(name)],
  [/^batch:([\w-]*)$/, batchOp],
  [/^(\w+):(start|end)$/, phaseOp],
  [/^round:(\d+):(\w+):start$/, roundOp],
  [/^(\w+)\+1$/, incrementOp],
  [/^conventions\+=([\s\S]*)$/, conventionsOp],
  [/^(\w+)=([\s\S]*)$/, assignmentOp]
];
function opLine(context) {
  for (const [pattern, build] of RULES) {
    const match = context.op.match(pattern);
    const line = match === null ? void 0 : build(match.slice(1), context);
    if (line !== void 0) return line;
  }
  throw new Refusal(`unknown op "${context.op}"`);
}
function applyOps(metricsText, ops, { now, cwd }) {
  let text = metricsText;
  const added = [];
  for (const op of ops) {
    const line = opLine({ op, text, now, cwd });
    added.push(line);
    text = `${withNewline(text)}${line}
`;
  }
  return added;
}

// scripts/run-state/replies.ts
import { existsSync as existsSync4, readdirSync as readdirSync4, readFileSync as readFileSync2, writeFileSync as writeFileSync3 } from "node:fs";
import { join as join6 } from "node:path";
function runFile(cwd, path, label) {
  const file = repositoryPath(cwd, path);
  if (!file.startsWith(`${RUNS}/`) || !file.endsWith(".md") || !existsSync4(join6(cwd, file))) {
    throw new Refusal(`${label} "${path}" is not an existing .md file under ${RUNS}/`);
  }
  return file;
}
function writeStatus(file, word) {
  const lines = readFileSync2(file, "utf8").split("\n");
  lines.splice(0, lines[0].startsWith("Status: ") ? 1 : 0, `Status: ${word}`);
  writeFileSync3(file, lines.join("\n"));
}
function reply(args, { cwd }) {
  const [path, word, flag, record] = args;
  const recorded = args.length === 4 && flag === "--record";
  if (args.length !== 2 && !recorded) throw new Refusal("reply needs <report path> <word> [--record <record file>]");
  if (!REPLY_WORDS.includes(word)) throw new Refusal(`reply word "${word}" is not one of ${REPLY_WORDS.join("|")}`);
  const report = runFile(cwd, path, "report");
  const recordFile = recorded ? runFile(cwd, record, "record") : null;
  writeStatus(join6(cwd, report), word);
  if (recordFile !== null) appendRecordLines(join6(cwd, recordFile), [replyLine(report, word)]);
  return { code: 0, stdout: "", stderr: "" };
}
function unrecordedReply(cwd, launchName, report, word) {
  const declared = declaredReply(readFileSync2(join6(cwd, RUNS, `launch_${launchName}.md`), "utf8"));
  if (declared?.report !== report) return null;
  const { record } = declared;
  if (hasReplyAfterLaunch(readText(join6(cwd, record)), launchName, replyLine(report, word))) return null;
  return `${record} holds no \`${replyLine(report, word)}\` after the last launch of ${launchName}: run the \`Reply:\` command of ${RUNS}/launch_${launchName}.md`;
}
function launchNames(cwd) {
  const directory = join6(cwd, RUNS);
  const files = existsSync4(directory) ? readdirSync4(directory) : [];
  return files.flatMap((name) => name.match(/^launch_(.+)\.md$/)?.[1] ?? []);
}
function checkReply(args, { cwd }) {
  const [path, word] = args;
  if (args.length !== 2) throw new Refusal("check-reply needs <report path> <word>");
  const report = repositoryPath(cwd, path);
  const reason = launchNames(cwd).map((name) => unrecordedReply(cwd, name, report, word)).find(Boolean);
  return reason ? { code: 2, stdout: "", stderr: `${reason}
` } : { code: 0, stdout: "", stderr: "" };
}

// scripts/run-state/verification.ts
import { spawnSync as spawnSync2 } from "node:child_process";
import { existsSync as existsSync7, readFileSync as readFileSync3, realpathSync } from "node:fs";
import { isAbsolute, join as join9 } from "node:path";

// hooks/lib/shell-words.ts
var HEREDOC = /<<-?[ \t]*(['"]?)([A-Za-z_]\w*)\1([^\n]*)\n(?:[\s\S]*?\n)?[ \t]*\2[ \t]*(?=\n|$)/g;
var SEPARATORS = /* @__PURE__ */ new Set([";", "\n", "|", "&"]);
var SUBSHELL_PARENS = /* @__PURE__ */ new Set(["(", ")"]);
var SUBSTITUTION_OPENERS = /* @__PURE__ */ new Set(["$", "<", ">"]);
var withoutHeredocs = (command) => command.replace(HEREDOC, (_match, _quote, _tag, restOfLine) => restOfLine);
var isRedirectAmpersand = (command, index) => command[index - 1] === ">" || command[index - 1] === "<" || command[index + 1] === ">";
var isDoubledOperator = (command, index) => (command[index] === "&" || command[index] === "|") && command[index + 1] === command[index];
var isPipeWithStderr = (command, index) => command[index] === "|" && command[index + 1] === "&";
var opensSubstitution = (command, index) => command[index] === "(" && SUBSTITUTION_OPENERS.has(command[index - 1]);
function cut(state) {
  state.out.push(state.current);
  state.current = "";
}
function takeQuoted(state, command, index) {
  const c = command[index];
  state.current += c;
  if (c === "\\" && state.quote === '"') {
    state.current += command[index + 1] ?? "";
    return index + 1;
  }
  if (c === state.quote) state.quote = null;
  return index;
}
function takeParen(state, command, index) {
  const c = command[index];
  if (state.substitutionDepth === 0 && !opensSubstitution(command, index)) {
    cut(state);
    return;
  }
  state.substitutionDepth += c === "(" ? 1 : -1;
  state.current += c;
}
function takeEscape(state, command, index) {
  const next = command[index + 1] ?? "";
  state.current += next === "\n" ? " " : command[index] + next;
  return index + 1;
}
function takeSeparator(state, command, index) {
  cut(state);
  return isDoubledOperator(command, index) || isPipeWithStderr(command, index) ? index + 1 : index;
}
function takeUnquoted(state, command, index) {
  const c = command[index];
  if (c === "\\") return takeEscape(state, command, index);
  if (c === '"' || c === "'") {
    state.quote = c;
    state.current += c;
    return index;
  }
  if (c === "&" && isRedirectAmpersand(command, index)) {
    state.current += c;
    return index;
  }
  if (SUBSHELL_PARENS.has(c)) {
    takeParen(state, command, index);
    return index;
  }
  if (SEPARATORS.has(c)) return takeSeparator(state, command, index);
  state.current += c;
  return index;
}
function segments(command) {
  const state = { out: [], current: "", quote: null, substitutionDepth: 0 };
  for (let i = 0; i < command.length; i++) {
    i = state.quote ? takeQuoted(state, command, i) : takeUnquoted(state, command, i);
  }
  cut(state);
  return state.out.filter((segment) => segment.trim());
}
function doubleQuoted(segment, start) {
  let text = "";
  let i = start;
  while (i < segment.length && segment[i] !== '"') {
    if (segment[i] === "\\" && /["\\$`]/.test(segment[i + 1] ?? "")) {
      text += segment[i + 1];
      i += 2;
      continue;
    }
    text += segment[i++];
  }
  return { text, next: i + 1 };
}
function wordPiece(segment, i) {
  const c = segment[i];
  if (c === "'") {
    const close = segment.indexOf("'", i + 1);
    const end = close < 0 ? segment.length : close;
    return { text: segment.slice(i + 1, end), next: end + 1 };
  }
  if (c === '"') return doubleQuoted(segment, i + 1);
  if (c === "\\") return { text: segment[i + 1] ?? "", next: i + 2 };
  return { text: c, next: i + 1 };
}
function words(segment) {
  const out = [];
  let i = 0;
  while (i < segment.length) {
    while (i < segment.length && /\s/.test(segment[i])) i++;
    if (i >= segment.length) break;
    let text = "";
    while (i < segment.length && !/\s/.test(segment[i])) {
      const piece = wordPiece(segment, i);
      text += piece.text;
      i = piece.next;
    }
    out.push(text);
  }
  return out;
}

// hooks/lib/command-template.ts
var FILE_PLACEHOLDER = "<file>";
var FILES_PLACEHOLDER = "<file>\u2026";
var FILE_LIST_FORM = "<file> <file> \u2026";
var PLACEHOLDER = /(<[^>]+>)/;
var WHOLE_PLACEHOLDER = /^<[^>]+>$/;
var FILE_WORD = /^[A-Za-z0-9_@][A-Za-z0-9_@/.+()[\]-]*$/;
var CAPTURES = {
  "<pkg>": "(?<pkg>[A-Za-z0-9@][A-Za-z0-9@_/-]*(?:\\.[A-Za-z0-9@_/-]+)*)",
  "<unit project>": "(?<unit>[A-Za-z0-9_.-]+)",
  "<title>": "(?<title>[A-Za-z0-9 _.,:+/@#-]+)"
};
var QUOTED_TEXT = /'[^']*'|"(?:\\.|[^"\\])*"/g;
var UNQUOTED_GLOB = /[*?[\]{}~&;|<>`$()]/;
var ESCAPABLE = /[.*+?^${}()|[\]\\]/g;
var COMPOSITE_SEPARATOR = " && ";
function readWord(text, start, closer) {
  let word = "";
  let i = start;
  while (i < text.length && !/\s/.test(text[i]) && text[i] !== closer) {
    if (text[i] === "<") {
      const end = text.indexOf(">", i);
      word += text.slice(i, end + 1);
      i = end + 1;
      continue;
    }
    if (text[i] !== "'") word += text[i];
    i++;
  }
  return { word, next: i };
}
function wordPattern(word, lenient) {
  const source = word.split(PLACEHOLDER).map((part) => {
    if (lenient && WHOLE_PLACEHOLDER.test(part)) return ".+";
    return CAPTURES[part] ?? part.replace(ESCAPABLE, "\\$&");
  }).join("");
  return new RegExp(`^${source}$`);
}
function wordElement(word, lenient) {
  if (word === FILE_PLACEHOLDER || word === FILES_PLACEHOLDER) return { files: true };
  if (lenient && WHOLE_PLACEHOLDER.test(word)) return { any: true };
  return { pattern: wordPattern(word, lenient) };
}
function parseElements(text, start, closer, lenient) {
  const elements = [];
  let i = start;
  while (i < text.length) {
    if (/\s/.test(text[i])) {
      i++;
      continue;
    }
    if (text[i] === closer) return { elements, next: i + 1 };
    if (text[i] === "[") {
      const inner = parseElements(text, i + 1, "]", lenient);
      elements.push({ optional: inner.elements });
      i = inner.next;
      continue;
    }
    const { word, next } = readWord(text, i, closer);
    elements.push(wordElement(word, lenient));
    i = next;
  }
  return { elements, next: i };
}
var parseTemplate = (template, lenient) => parseElements(template.replace(FILE_LIST_FORM, FILES_PLACEHOLDER), 0, void 0, lenient).elements;
var isFileWord = (word) => FILE_WORD.test(word) && !word.split("/").includes("..");
function matchRun({ elements, argv, position, captures }) {
  const [element, ...rest] = elements;
  let end = position;
  while (end < argv.length && (element.any || isFileWord(argv[end]))) end++;
  for (let stop = end; stop > position; stop--) {
    const next = element.files ? { ...captures, files: argv.slice(position, stop) } : captures;
    const found = matchFrom({ elements: rest, argv, position: stop, captures: next });
    if (found) return found;
  }
  return void 0;
}
function matchFrom(match) {
  const { elements, argv, position, captures } = match;
  if (elements.length === 0) return position === argv.length ? captures : void 0;
  const [element, ...rest] = elements;
  if (element.optional) {
    return matchFrom({ ...match, elements: [...element.optional, ...rest] }) ?? matchFrom({ ...match, elements: rest });
  }
  if (element.files || element.any) return matchRun(match);
  const matched = position < argv.length ? element.pattern?.exec(argv[position]) : null;
  return matched ? matchFrom({ elements: rest, argv, position: position + 1, captures: { ...captures, ...matched.groups } }) : void 0;
}
var matchTemplate = (template, argv, lenient = false) => matchFrom({ elements: parseTemplate(template, lenient), argv, position: 0, captures: { files: [] } });
var SPECIAL_WORD = /[*?[\]{}~&;|<>`$()'"\\]/;
var PLAIN_CHARACTERS = "[A-Za-z0-9_./:@%+=,-]";
var ALLOWED_WORD = `(?:${PLAIN_CHARACTERS}|'[^']*')+(?![^\\s>])`;
var ALLOWED_REDIRECTION = `\\s*(?:2?>>?\\s*${PLAIN_CHARACTERS}+|2>&1)`;
var ALLOWED_TEXT = new RegExp(`^(${ALLOWED_WORD}(?:\\s+(?!\\d+>)${ALLOWED_WORD})*)(?:${ALLOWED_REDIRECTION})*\\s*$`);
var quoteWord = (word) => word === "" || !/\s/.test(word) && SPECIAL_WORD.test(word) ? `'${word.replaceAll("'", "'\\''")}'` : word;
var joinArgv = (argv) => argv.map(quoteWord).join(" ");
function singleSimpleCommand(command) {
  if (UNQUOTED_GLOB.test(command.replace(QUOTED_TEXT, ""))) return void 0;
  const parts = segments(withoutHeredocs(command));
  return parts.length === 1 ? words(parts[0]) : void 0;
}
function commandMatchesTemplate(template, command) {
  const parts = template.split(COMPOSITE_SEPARATOR);
  const commands = segments(withoutHeredocs(command));
  if (parts.length !== commands.length) return false;
  return parts.every((part, index) => {
    const argv = singleSimpleCommand(commands[index]);
    return argv !== void 0 && matchTemplate(part, argv, true) !== void 0;
  });
}
var matchesCommandTemplate = (command, templates) => templates.some((template) => commandMatchesTemplate(template, command));

// hooks/lib/unit-dir.ts
import { existsSync as existsSync5 } from "node:fs";
import { join as join7, posix } from "node:path";
var matchesAny = (path, globs) => globs.some((glob) => posix.matchesGlob(path, glob));
var hasUnit = (environment) => environment.unit !== void 0;
function pathUnderDir(root, dir, file) {
  if (existsSync5(join7(root, dir, file))) return file;
  const prefix = `${posix.join(dir, "/")}`;
  return file.startsWith(prefix) && existsSync5(join7(root, file)) ? file.slice(prefix.length) : void 0;
}
function isUnitTestUnderDir(root, { dir = "", files }, file) {
  const kept = pathUnderDir(root, dir, file);
  return kept !== void 0 && matchesAny(posix.join(dir, kept), files);
}
var runFilesOf = ({ run_file }, argv) => matchTemplate(run_file, argv)?.files ?? [];
function candidatesOf(binding, argv) {
  return (binding.environments ?? []).filter(hasUnit).flatMap((environment) => {
    const files = runFilesOf(environment.unit, argv);
    return files.length === 0 ? [] : [{ environment, files }];
  });
}
var isCheckOf = (command, { checks = [] }) => matchesCommandTemplate(command, checks);
function chosenAmong(root, command, candidates) {
  const owners = candidates.filter(({ environment }) => isCheckOf(command, environment));
  if (owners.length === 1) return owners;
  const declaring = owners.length === 0 ? candidates : owners;
  const holding = declaring.filter(
    ({ environment, files }) => environment.unit.dir !== void 0 && files.some((file) => isUnitTestUnderDir(root, environment.unit, file))
  );
  if (holding.length > 0) return holding;
  return declaring.some(({ environment }) => environment.unit.dir === void 0) ? [] : declaring;
}
function unitRunWithDir(root, binding, command) {
  const argv = singleSimpleCommand(command);
  if (argv === void 0) return void 0;
  const chosen = chosenAmong(root, command, candidatesOf(binding, argv));
  const environments = chosen.map(({ environment }) => environment);
  if (environments.length === 0 || environments.some(({ unit }) => unit.dir === void 0)) return void 0;
  const holds = ({ environment, files }) => files.some((file) => isUnitTestUnderDir(root, environment.unit, file));
  return { argv, files: chosen[0].files, environments, ambiguous: chosen.filter(holds).length > 1 };
}
var dirsOf = ({ environments }) => environments.map(({ unit }) => unit.dir).join(", ");

// hooks/lib/scoped-runs.ts
var BINDING_RELATIVE_PATH = ".agent-factory/binding.json";
var bindingUnavailableMessage = `${BINDING_RELATIVE_PATH} is missing or unreadable, so this hook cannot read the project binding; run \`pnpm harness:build\` to generate it.`;
function unitRunFiles(binding) {
  const runs = (binding?.environments ?? []).filter(hasUnit).map((environment) => environment.unit.run_file);
  return [...new Set(runs)].filter((run) => typeof run === "string");
}

// hooks/lib/verify-wrapper.ts
var matchesTemplate = matchesCommandTemplate;
function declaredTemplates(binding, kind) {
  const kinds = binding?.tests?.kinds ?? [];
  const runs = kinds.map((item) => item.run).filter((run) => typeof run === "string");
  const checks = [
    ...(binding?.environments ?? []).flatMap((environment) => environment.checks ?? []),
    ...binding?.harness_checks ?? [],
    ...kinds.flatMap((item) => item.checks ?? [])
  ];
  if (kind === "final") return runs;
  if (kind === "gate") return [...checks, ...unitRunFiles(binding)];
  return [...checks, ...runs];
}
var WRAPPED_SEGMENT = new RegExp(`^\\s*node\\s+${PLAIN_CHARACTERS}*run-state\\.mjs\\s+verify\\s+(?:gate|final)\\s+--\\s+([\\s\\S]*)$`);

// scripts/run-state/unit-paths.ts
import { existsSync as existsSync6 } from "node:fs";
import { join as join8 } from "node:path";
var NOT_RUN = "not run \u2014 no unit test file";
function hasUnitTestOnDisk(root, { files }) {
  const listed = git(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]).stdout.split("\0");
  return listed.some((file) => file !== "" && matchesAny(file, files) && existsSync6(join8(root, file)));
}
function wholeRun(root, binding, command) {
  const environments = (binding.environments ?? []).filter(hasUnit);
  const isRun = ({ unit }) => unit.run !== void 0 && matchesCommandTemplate(command, [unit.run]);
  const suites = environments.filter(isRun);
  if (suites.length === 0) return void 0;
  const elsewhere = (binding.environments ?? []).some(
    (environment) => environment.checks?.includes(command) && !(hasUnit(environment) && isRun(environment))
  );
  const skipped = !elsewhere && !suites.some(({ unit }) => hasUnitTestOnDisk(root, unit));
  return { command: skipped ? void 0 : command, notes: [] };
}
function keptPath(root, run, file) {
  for (const { unit } of run.environments) {
    const path = pathUnderDir(root, unit.dir, file);
    if (path !== void 0) return { unit, path };
  }
  if (existsSync6(join8(root, file))) return void 0;
  throw new Refusal(
    `${file} does not exist, neither under ${dirsOf(run)} nor at the root of the repository: correct the path and run the command once more`
  );
}
function fileRun(root, run) {
  const resolved = run.files.map((file) => ({ file, kept: keptPath(root, run, file) }));
  const dropped = resolved.filter(({ kept: kept2 }) => kept2 === void 0).map(({ file }) => file);
  const notes = dropped.length === 0 ? [] : [`dropped, outside ${dirsOf(run)}: ${dropped.join(", ")}`];
  const kept = resolved.flatMap((item) => item.kept === void 0 ? [] : [item.kept]);
  const isTest = ({ unit, path }) => matchesAny(join8(unit.dir, path), unit.files);
  if (!kept.some(isTest)) return { command: void 0, notes };
  const start = run.argv.findLastIndex((_, index) => run.files.every((file, offset) => run.argv[index + offset] === file));
  const argv = [...run.argv.slice(0, start), ...kept.map(({ path }) => path), ...run.argv.slice(start + run.files.length)];
  return { command: joinArgv(argv), notes };
}
function unitCommand(root, binding, command) {
  const whole = wholeRun(root, binding, command);
  if (whole !== void 0) return whole;
  const run = unitRunWithDir(root, binding, command);
  if (run === void 0) return { command, notes: [] };
  if (run.ambiguous) {
    throw new Refusal(`"${command}" is ambiguous: unit test files under ${dirsOf(run)}; pass the files of one environment`);
  }
  return fileRun(root, run);
}

// scripts/run-state/verification.ts
function readBinding(cwd) {
  try {
    return JSON.parse(readFileSync3(join9(cwd, ".agent-factory", "binding.json"), "utf8"));
  } catch {
    return {};
  }
}
function verify(args, { cwd }) {
  const [kind] = args;
  const separator = args.indexOf("--");
  if (kind !== "gate" && kind !== "final" || separator !== 1 || separator === args.length - 1) {
    throw new Refusal("verify needs <gate|final> -- <command>");
  }
  const given = joinArgv(args.slice(separator + 1));
  const binding = readBinding(cwd);
  if (!matchesTemplate(given, declaredTemplates(binding, kind))) {
    throw new Refusal(`"${given}" matches no ${kind === "final" ? "test kind run" : "environment or test kind check"} the project declares`);
  }
  const { command, notes } = kind === "gate" ? unitCommand(cwd, binding, given) : { command: given, notes: [] };
  const printed = (lines) => lines.map((line) => `${line}
`).join("");
  if (command === void 0) return { code: 0, stdout: printed([...notes, NOT_RUN]), stderr: "" };
  const ran = spawnSync2("bash", ["-c", command], { cwd, stdio: "inherit" });
  const code = ran.status ?? 1;
  if (existsSync7(metricsPath(cwd))) appendRecordLines(metricsPath(cwd), [verifyLine(kind, code === 0, worktreeTree(cwd), command)]);
  return { code, stdout: printed(notes), stderr: "" };
}
function changedSinceHarnessVersion(cwd, version) {
  const diff = git(cwd, ["diff", "--name-only", version]);
  if (diff.status !== 0) throw new Refusal(`cannot read the changes since harnessVersion ${version}: ${diff.stderr.trim()}`);
  const untracked = git(cwd, ["ls-files", "--others", "--exclude-standard"]);
  const added = untracked.stdout.split("\n").filter((name) => !name.startsWith(`${RUNS}/`));
  return [...diff.stdout.split("\n"), ...added].filter(Boolean);
}
function acceptedTarget(cwd, file) {
  const target = repositoryPath(realpathSync(cwd), file);
  if (target === "" || target === ".." || target.startsWith("../") || isAbsolute(target)) {
    throw new Refusal(`${file} is outside the repository: only a file of the repository can be accepted`);
  }
  return target;
}
function verifyAccept(args, { cwd }) {
  const [command, file] = args;
  if (args.length !== 2 || command === "" || file === "") throw new Refusal('verify-accept needs "<command>" <file>');
  if (!existsSync7(metricsPath(cwd))) throw new Refusal(`${METRICS} is missing: run init first`);
  const version = recordedHarnessVersion(readMetrics(cwd));
  if (version === void 0) throw new Refusal("the metrics file has no harnessVersion line: cannot tell whether the file belongs to the block");
  const target = acceptedTarget(cwd, file);
  if (changedSinceHarnessVersion(cwd, version).includes(target)) {
    throw new Refusal(`${file} changed since harnessVersion ${version}, so it belongs to the block: fix the failure instead of accepting it`);
  }
  const recorded = unitCommand(cwd, readBinding(cwd), command).command ?? command;
  appendRecordLines(metricsPath(cwd), [verifyAcceptLine(worktreeTree(cwd), recorded, file)]);
  return { code: 0, stdout: "", stderr: "" };
}

// scripts/run-state/main.ts
var outcome = (code, stderr = "") => ({ code, stdout: "", stderr: stderr && `${stderr}
` });
function initCommand(args, context) {
  init(args, context);
  return { ...outcome(0), stdout: `wrote ${METRICS}
` };
}
function checkRunCommand(_args, { cwd }) {
  if (!existsSync8(metricsPath(cwd))) return outcome(2, `${METRICS} is missing`);
  const reason = checkRun(readMetrics(cwd), currentBranch(cwd));
  return reason ? outcome(2, reason) : outcome(0);
}
function checkEndCommand(_args, { cwd }) {
  const reason = checkEnd(readMetrics(cwd));
  return reason ? outcome(2, reason) : outcome(0);
}
function recordOps(ops, { cwd, now }) {
  const added = applyOps(readMetrics(cwd), ops, { now, cwd });
  mkdirSync4(join10(cwd, RUNS), { recursive: true });
  appendRecordLines(metricsPath(cwd), added);
  return outcome(0);
}
var COMMANDS = {
  init: initCommand,
  "check-run": checkRunCommand,
  "check-end": checkEndCommand,
  "check-reply": checkReply,
  "verify-accept": verifyAccept,
  entry,
  reply,
  restore,
  verify
};
function main(argv, context) {
  try {
    if (argv.length === 0) throw new Refusal("no op given");
    const [command, ...args] = argv;
    return Object.hasOwn(COMMANDS, command) ? COMMANDS[command](args, context) : recordOps(argv, context);
  } catch (error) {
    if (error instanceof Refusal) return outcome(1, error.message);
    throw error;
  }
}

// scripts/run-state.ts
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const input = args[0] === "entry" ? readFileSync4(0, "utf8") : "";
  const { code, stdout, stderr } = main(args, { cwd: repositoryRoot(process.cwd()), now: () => /* @__PURE__ */ new Date(), input });
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  process.exitCode = code;
}
export {
  main
};
