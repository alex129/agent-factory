import { createRequire as __createRequire } from 'node:module';
const require = __createRequire(import.meta.url);

// scripts/run-state.mjs
import { readFileSync as readFileSync2 } from "node:fs";
import { pathToFileURL } from "node:url";

// hooks/lib/project-root.mjs
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
var GIT_ROOT_TIMEOUT_MS = 2e3;
function gitTopLevel(cwd) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  try {
    const root = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd,
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: GIT_ROOT_TIMEOUT_MS
    }).trim();
    return root || cwd;
  } catch {
    return cwd;
  }
}
var isNonEmptyString = (value) => typeof value === "string" && value !== "";
function repositoryRoot(cwd) {
  return gitTopLevel(resolve(isNonEmptyString(cwd) ? cwd : process.cwd()));
}

// scripts/lib/run-state-ops.mjs
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve as resolve2, sep } from "node:path";

// hooks/lib/shell-unwrap.mjs
var HEREDOC = /<<-?[ \t]*(['"]?)([A-Za-z_]\w*)\1([^\n]*)\n(?:[\s\S]*?\n)?[ \t]*\2[ \t]*(?=\n|$)/g;
var SEPARATORS = /* @__PURE__ */ new Set([";", "\n", "|", "&"]);
var SUBSHELL_PARENS = /* @__PURE__ */ new Set(["(", ")"]);
var SUBSTITUTION_OPENERS = /* @__PURE__ */ new Set(["$", "<", ">"]);
var withoutHeredocs = (command) => command.replace(HEREDOC, (_match, _quote, _tag, restOfLine) => restOfLine);
var isRedirectAmpersand = (command, index) => command[index - 1] === ">" || command[index - 1] === "<" || command[index + 1] === ">";
var isDoubledOperator = (command, index) => (command[index] === "&" || command[index] === "|") && command[index + 1] === command[index];
var isPipeWithStderr = (command, index) => command[index] === "|" && command[index + 1] === "&";
var opensSubstitution = (command, index) => command[index] === "(" && SUBSTITUTION_OPENERS.has(command[index - 1]);
function segments(command) {
  const out = [];
  let current = "";
  let quote = null;
  let substitutionDepth = 0;
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (quote) {
      current += c;
      if (c === "\\" && quote === '"') {
        current += command[i + 1] ?? "";
        i++;
      } else if (c === quote) {
        quote = null;
      }
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      current += c;
      continue;
    }
    if (c === "\\") {
      const next = command[i + 1] ?? "";
      current += next === "\n" ? " " : c + next;
      i++;
      continue;
    }
    if (c === "&" && isRedirectAmpersand(command, i)) {
      current += c;
      continue;
    }
    if (SUBSHELL_PARENS.has(c)) {
      if (substitutionDepth > 0 || opensSubstitution(command, i)) {
        substitutionDepth += c === "(" ? 1 : -1;
        current += c;
        continue;
      }
      out.push(current);
      current = "";
      continue;
    }
    if (SEPARATORS.has(c)) {
      if (isDoubledOperator(command, i) || isPipeWithStderr(command, i)) i++;
      out.push(current);
      current = "";
      continue;
    }
    current += c;
  }
  out.push(current);
  return out.filter((segment) => segment.trim());
}
function words(segment) {
  const out = [];
  let i = 0;
  const n = segment.length;
  while (i < n) {
    while (i < n && /\s/.test(segment[i])) i++;
    if (i >= n) break;
    let text = "";
    while (i < n && !/\s/.test(segment[i])) {
      const c = segment[i];
      if (c === "'") {
        const close = segment.indexOf("'", i + 1);
        const end = close < 0 ? n : close;
        text += segment.slice(i + 1, end);
        i = end + 1;
        continue;
      }
      if (c === '"') {
        i++;
        while (i < n && segment[i] !== '"') {
          if (segment[i] === "\\" && /["\\$`]/.test(segment[i + 1] ?? "")) {
            text += segment[i + 1];
            i += 2;
            continue;
          }
          text += segment[i++];
        }
        i++;
        continue;
      }
      if (c === "\\") {
        text += segment[i + 1] ?? "";
        i += 2;
        continue;
      }
      text += c;
      i++;
    }
    out.push(text);
  }
  return out;
}

// hooks/lib/command-template.mjs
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
function wordPattern(word, lenient) {
  const source = word.split(PLACEHOLDER).map((part) => {
    if (lenient && WHOLE_PLACEHOLDER.test(part)) return ".+";
    return CAPTURES[part] ?? part.replace(ESCAPABLE, "\\$&");
  }).join("");
  return new RegExp(`^${source}$`);
}
var parseTemplate = (template, lenient) => parseElements(template.replace(FILE_LIST_FORM, FILES_PLACEHOLDER), 0, void 0, lenient).elements;
var isFileWord = (word) => FILE_WORD.test(word) && !word.split("/").includes("..");
function matchFrom(elements, argv, position, captures) {
  if (elements.length === 0) return position === argv.length ? captures : void 0;
  const [element, ...rest] = elements;
  if (element.optional) return matchFrom([...element.optional, ...rest], argv, position, captures) ?? matchFrom(rest, argv, position, captures);
  if (element.files || element.any) {
    let end = position;
    while (end < argv.length && (element.any || isFileWord(argv[end]))) end++;
    for (let stop = end; stop > position; stop--) {
      const found = matchFrom(rest, argv, stop, element.files ? { ...captures, files: argv.slice(position, stop) } : captures);
      if (found) return found;
    }
    return void 0;
  }
  const matched = position < argv.length ? element.pattern.exec(argv[position]) : null;
  return matched ? matchFrom(rest, argv, position + 1, { ...captures, ...matched.groups }) : void 0;
}
var matchTemplate = (template, argv, lenient = false) => matchFrom(parseTemplate(template, lenient), argv, 0, { files: [] });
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

// hooks/lib/verify-wrapper.mjs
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
  if (kind === "gate") return checks;
  return [...checks, ...runs];
}
var WRAPPED_SEGMENT = new RegExp(`^\\s*node\\s+${PLAIN_CHARACTERS}*run-state\\.mjs\\s+verify\\s+(?:gate|final)\\s+--\\s+([\\s\\S]*)$`);

// scripts/lib/run-state-ops.mjs
var PHASES = ["plan", "implement", "verify", "review", "deliver", "ci"];
var COUNTERS = ["fixRounds", "verificationFailures"];
var ENTRY_PREFIXES = { decision: "d", followup: "f", doubt: "q" };
var CLOSE_REASONS = { q: ["answered", "resolved"], f: ["fixed"] };
var BATCH_PHASES = ["contract", "contract-fix", "red", "red-fix", "green", "close", "fix", "fix-tests"];
var END_REASONS = ["approved", "stalled", "needs-decision", "early"];
var REPLY_WORDS = ["done", "blocked", "intent", "APPROVED", "CHANGES_REQUESTED"];
var EARLY_FAILURES_MIN = 2;
var IDENTITY_KEYS = ["issue", "change", "lane", "size", "environments", "context", "harnessVersion", "conventions"];
var IDENTITY_FIXED = { change: "none", lane: "issue" };
var ROUND_END = /^round \d+ (first|fix) end /m;
var Refusal = class extends Error {
};
var metricsPath = (cwd) => join(cwd, ".agent-runs", "metrics_none.md");
var entryPath = (cwd, id) => join(cwd, ".agent-runs", `entry_${id}.md`);
var repositoryPath = (root, path) => relative(root, resolve2(root, path)).split(sep).join("/");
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
  if (!/^implement start /m.test(metricsText) || /^failed /m.test(metricsText)) return null;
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
  const close = op.match(/^close:(\w+):(\w+)$/);
  if (close) {
    const [, id, reason] = close;
    if (!registeredIds(text).includes(id)) throw new Refusal(`unknown id "${id}" in op "${op}"`);
    if (closedIds(text).includes(id)) throw new Refusal(`id "${id}" in op "${op}" is already closed`);
    if (!CLOSE_REASONS[id[0]]?.includes(reason)) throw new Refusal(`reason "${reason}" in op "${op}" is not allowed for ${id}`);
    return [`close ${id} ${reason}`];
  }
  const launch = op.match(/^launch:([\w-]+):(\d+)$/);
  if (launch) return [`launch ${launch[1]} ${launch[2]}`];
  const acceptance = op.match(/^accept:([\w-]+)$/);
  if (acceptance) return [`accept ${acceptance[1]}`];
  const failure = op.match(/^failed:([\w-]+)$/);
  if (failure) return [`failed ${failure[1]}`];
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
function git(cwd, args, env = process.env) {
  return spawnSync("git", args, { cwd, env, encoding: "utf8" });
}
function worktreeTree(cwd) {
  const directory = mkdtempSync(join(tmpdir(), "run-state-index-"));
  try {
    const index = join(directory, "index");
    const source = git(cwd, ["rev-parse", "--git-path", "index"]);
    if (source.status === 0 && existsSync(resolve2(cwd, source.stdout.trim()))) copyFileSync(resolve2(cwd, source.stdout.trim()), index);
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
  const command = joinArgv(args.slice(separator + 1));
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
  const root = realpathSync(cwd);
  const target = repositoryPath(root, file);
  if (target === "" || target === ".." || target.startsWith("../") || isAbsolute(target)) {
    throw new Refusal(`${file} is outside the repository: only a file of the repository can be accepted`);
  }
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
function runFile(cwd, path, label) {
  const file = repositoryPath(cwd, path);
  if (!file.startsWith(".agent-runs/") || !file.endsWith(".md") || !existsSync(join(cwd, file))) {
    throw new Refusal(`${label} "${path}" is not an existing .md file under .agent-runs/`);
  }
  return file;
}
function reply(args, { cwd }) {
  const [path, word, flag, record] = args;
  const recorded = args.length === 4 && flag === "--record";
  if (args.length !== 2 && !recorded) throw new Refusal("reply needs <report path> <word> [--record <record file>]");
  if (!REPLY_WORDS.includes(word)) throw new Refusal(`reply word "${word}" is not one of ${REPLY_WORDS.join("|")}`);
  const report = runFile(cwd, path, "report");
  const recordFile = recorded ? runFile(cwd, record, "record") : null;
  const lines = readFileSync(join(cwd, report), "utf8").split("\n");
  lines.splice(0, lines[0].startsWith("Status: ") ? 1 : 0, `Status: ${word}`);
  writeFileSync(join(cwd, report), lines.join("\n"));
  if (recordFile !== null) {
    const text = readFileSync(join(cwd, recordFile), "utf8");
    appendFileSync(join(cwd, recordFile), `${text === "" || text.endsWith("\n") ? "" : "\n"}reply ${report} ${word}
`);
  }
  return { code: 0, stdout: "", stderr: "" };
}
function entry(args, { cwd, input }) {
  const [kind] = args;
  if (args.length !== 1 || !Object.hasOwn(ENTRY_PREFIXES, kind) || !input?.trim()) {
    throw new Refusal("entry needs <decision|followup|doubt> and the text on stdin");
  }
  const prefix = ENTRY_PREFIXES[kind];
  mkdirSync(join(cwd, ".agent-runs"), { recursive: true });
  const files = readdirSync(join(cwd, ".agent-runs")).map((name) => name.match(/^entry_(.+)\.md$/)?.[1]);
  const numbers = [...registeredIds(readMetrics(cwd)), ...files].filter((id2) => id2?.startsWith(prefix) && /^\d+$/.test(id2.slice(1))).map((id2) => Number(id2.slice(1)));
  const id = `${prefix}${Math.max(0, ...numbers) + 1}`;
  writeFileSync(entryPath(cwd, id), `${input.replace(/\n+$/, "")}
`);
  appendMetrics(cwd, `${kind} ${id}`);
  return { code: 0, stdout: `${id}
`, stderr: "" };
}
function unrecordedReply(cwd, launchName, report, word) {
  const launch = readFileSync(join(cwd, ".agent-runs", `launch_${launchName}.md`), "utf8");
  const declared = launch.match(/^Reply: .* reply (\S+) <word> --record (\S+)$/m);
  if (declared?.[1] !== report) return null;
  const record = declared[2];
  const lines = existsSync(join(cwd, record)) ? readFileSync(join(cwd, record), "utf8").split("\n") : [];
  const launched = lines.findLastIndex((line) => line.startsWith(`launch ${launchName} `));
  if (lines.slice(launched + 1).includes(`reply ${report} ${word}`)) return null;
  return `${record} holds no \`reply ${report} ${word}\` after the last launch of ${launchName}: run the \`Reply:\` command of .agent-runs/launch_${launchName}.md`;
}
function checkReply(args, { cwd }) {
  const [path, word] = args;
  if (args.length !== 2) throw new Refusal("check-reply needs <report path> <word>");
  const report = repositoryPath(cwd, path);
  const directory = join(cwd, ".agent-runs");
  const names = existsSync(directory) ? readdirSync(directory).map((name) => name.match(/^launch_(.+)\.md$/)?.[1]) : [];
  const reasons = names.filter(Boolean).map((name) => unrecordedReply(cwd, name, report, word));
  const reason = reasons.find(Boolean);
  return reason ? { code: 2, stdout: "", stderr: `${reason}
` } : { code: 0, stdout: "", stderr: "" };
}
function main(argv, { cwd, now, input }) {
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
    if (argv[0] === "reply") return reply(argv.slice(1), { cwd });
    if (argv[0] === "entry") return entry(argv.slice(1), { cwd, input });
    if (argv[0] === "check-reply") return checkReply(argv.slice(1), { cwd });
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

// scripts/run-state.mjs
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const input = args[0] === "entry" ? readFileSync2(0, "utf8") : "";
  const { code, stdout, stderr } = main(args, { cwd: repositoryRoot(process.cwd()), now: () => /* @__PURE__ */ new Date(), input });
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  process.exitCode = code;
}
export {
  REPLY_WORDS,
  applyOps,
  checkEnd,
  checkReply,
  checkRun,
  endRule,
  entry,
  init,
  main,
  reply,
  verify,
  verifyAccept
};
