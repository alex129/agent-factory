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

// hooks/lib/test-writes.ts
import { readdirSync, readFileSync as readFileSync2, realpathSync as realpathSync3, statSync } from "node:fs";
import { basename as basename2, dirname as dirname2, join as join2, posix, resolve as resolve3 } from "node:path";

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

// hooks/lib/protected-lock.ts
var PROTECTED_LOCK_NAME = "red-lock_protected_tests.md";

// hooks/lib/write-targets.ts
import { realpathSync as realpathSync2 } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve as resolve2 } from "node:path";

// hooks/lib/shell-tables.ts
var SHELL_RESERVED_PREFIXES = /* @__PURE__ */ new Set(["{", "}", "!", "if", "then", "elif", "else", "fi", "do", "done", "while", "until", "esac"]);
var SHELL_HEADER_WORDS = /* @__PURE__ */ new Set(["for", "select", "case"]);
var PNPM_BUILTIN_COMMANDS = new Set(
  [
    "add audit bin c cache cat-file cat-index catalog completion config create dedupe deploy doctor dlx env exec fetch find-hash",
    "i ignored-builds import init install install-test it licenses link list ln ls outdated pack patch patch-commit patch-remove",
    "prune publish rb rebuild recursive remove rm root run self-update server setup start store t test tst un uninstall unlink",
    "up update upgrade why help approve-builds stage sbom version"
  ].join(" ").split(" ")
);
var PREFIXES = {
  env: /* @__PURE__ */ new Set(["-u", "--unset", "-C", "--chdir", "-S", "--split-string"]),
  command: /* @__PURE__ */ new Set(),
  exec: /* @__PURE__ */ new Set(["-a"]),
  sudo: /* @__PURE__ */ new Set(["-u", "-g", "-C", "-h", "-p", "-U", "-r", "-t", "-D"]),
  doas: /* @__PURE__ */ new Set(["-u", "-C"]),
  nohup: /* @__PURE__ */ new Set(),
  nice: /* @__PURE__ */ new Set(["-n"]),
  time: /* @__PURE__ */ new Set(["-f", "-o"]),
  xargs: /* @__PURE__ */ new Set(["-I", "-n", "-L", "-P", "-d", "-E", "-s", "-a"])
};
var PNPM_OPTIONS_WITH_VALUE = /* @__PURE__ */ new Set([
  "--filter",
  "-F",
  "--filter-prod",
  "-C",
  "--dir",
  "--reporter",
  "--loglevel",
  "--package",
  "--workspace-concurrency",
  "--resume-from",
  "--test-pattern",
  "--changed-files-ignore-pattern"
]);

// hooks/lib/shell-words.ts
var HEREDOC = /<<-?[ \t]*(['"]?)([A-Za-z_]\w*)\1([^\n]*)\n(?:[\s\S]*?\n)?[ \t]*\2[ \t]*(?=\n|$)/g;
var SEPARATORS = /* @__PURE__ */ new Set([";", "\n", "|", "&"]);
var SUBSHELL_PARENS = /* @__PURE__ */ new Set(["(", ")"]);
var SUBSTITUTION_OPENERS = /* @__PURE__ */ new Set(["$", "<", ">"]);
var END_OF_OPTIONS = "--";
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
var baseName = (word) => word.replace(/^.*\//, "");
var isOption = (word) => word.startsWith("-") && word !== "-";
function skipOptions(argv, start, optionsWithValue) {
  const seen = /* @__PURE__ */ new Set();
  let i = start;
  while (i < argv.length && isOption(argv[i])) {
    const option = argv[i];
    seen.add(option.replace(/=.*$/, ""));
    i += optionsWithValue.has(option) ? 2 : 1;
    if (option === END_OF_OPTIONS) break;
  }
  return { next: i, seen };
}
function positionals(args, optionsWithValue) {
  const out = [];
  let i = 0;
  while (i < args.length) {
    const { next, seen } = skipOptions(args, i, optionsWithValue);
    if (seen.has(END_OF_OPTIONS)) return [...out, ...args.slice(next)];
    if (next >= args.length) break;
    out.push(args[next]);
    i = next + 1;
  }
  return out;
}

// hooks/lib/shell-unwrap.ts
var FUNCTION_KEYWORD = "function";
var COPROC_KEYWORD = "coproc";
var TIMEOUT_OPTIONS_WITH_VALUE = /* @__PURE__ */ new Set(["-s", "--signal", "-k", "--kill-after"]);
var XARGS_REPLACE_OPTIONS = /* @__PURE__ */ new Set(["-I", "-i", "--replace"]);
var RUNTIME_OPERAND = "$XARGS_INPUT";
var ASSIGNMENT = /^[A-Za-z_]\w*=/;
var SHELLS = /* @__PURE__ */ new Set(["bash", "sh", "zsh", "dash", "ksh"]);
var SHELL_COMMAND_FLAG = /^-[A-Za-z]*c[A-Za-z]*$/;
var LOOKUP_FLAG = /^-[vV]$/;
var MAX_DEPTH = 8;
var NPX_OPTIONS_WITH_VALUE = /* @__PURE__ */ new Set(["-p", "--package", "--cache", "--userconfig"]);
var NPX_SHELL_FLAGS = /* @__PURE__ */ new Set(["-c", "--call"]);
var PNPM_RUNNER_SUBCOMMANDS = /* @__PURE__ */ new Set(["exec", "dlx"]);
var PNPM_SHELL_FLAGS = /* @__PURE__ */ new Set(["-c", "--shell-mode"]);
var FIND_ACTIONS = /* @__PURE__ */ new Set(["-exec", "-execdir", "-ok", "-okdir"]);
var FIND_ACTION_TERMINATORS = /* @__PURE__ */ new Set([";", "+"]);
var FIND_SYMLINK_OPTIONS = /* @__PURE__ */ new Set(["-H", "-L", "-P"]);
var FIND_PLACEHOLDER = "{}";
var FIND_DEFAULT_START = ".";
var hasAny = (seen, flags) => [...flags].some((flag) => seen.has(flag));
var shellString = (argv, start) => ({ inner: argv.slice(start).join(" ") });
function shellInvocation(argv, start) {
  for (let j = start + 1; j < argv.length; j++) {
    const option = argv[j];
    if (!option.startsWith("-") && !option.startsWith("+")) break;
    if (option === "-o" || option === "+o") {
      j++;
      continue;
    }
    if (SHELL_COMMAND_FLAG.test(option)) return { inner: argv[j + 1] ?? "" };
  }
  return { argv: argv.slice(start) };
}
var hasLiteralOperand = (argv) => argv.slice(1).some((word) => !isOption(word));
function withXargsInput(argv, fedByXargs) {
  if (!fedByXargs || argv.length === 0 || hasLiteralOperand(argv)) return argv;
  return [...argv, RUNTIME_OPERAND];
}
var opensCompoundAt = (argv, index) => SHELL_RESERVED_PREFIXES.has(argv[index] ?? "");
var coprocBodyStart = (argv, index) => opensCompoundAt(argv, index + 2) ? index + 2 : index + 1;
function keywordStep(argv, i) {
  const word = argv[i];
  if (SHELL_RESERVED_PREFIXES.has(word)) return { next: i + 1 };
  if (SHELL_HEADER_WORDS.has(word)) return { done: { argv: [] } };
  if (word === FUNCTION_KEYWORD) return { next: i + 2 };
  if (word === COPROC_KEYWORD) return { next: coprocBodyStart(argv, i) };
  return ASSIGNMENT.test(word) ? { next: i + 1 } : void 0;
}
function prefixStep(argv, i) {
  const name = baseName(argv[i]);
  if (name === "command" && LOOKUP_FLAG.test(argv[i + 1] ?? "")) return { stop: true };
  if (name === "timeout") return { next: skipOptions(argv, i + 1, TIMEOUT_OPTIONS_WITH_VALUE).next + 1 };
  if (!Object.hasOwn(PREFIXES, name)) return void 0;
  const options = skipOptions(argv, i + 1, PREFIXES[name]);
  return { next: options.next, ...name === "xargs" ? { fedByXargs: !hasAny(options.seen, XARGS_REPLACE_OPTIONS) } : {} };
}
function npxStep(argv, i) {
  const { next, seen } = skipOptions(argv, i + 1, NPX_OPTIONS_WITH_VALUE);
  return hasAny(seen, NPX_SHELL_FLAGS) ? { done: shellString(argv, next) } : { next };
}
function pnpmStep(argv, i) {
  const global = skipOptions(argv, i + 1, PNPM_OPTIONS_WITH_VALUE);
  const subcommand = argv[global.next];
  if (subcommand !== void 0 && !PNPM_BUILTIN_COMMANDS.has(subcommand)) return { next: global.next };
  if (!PNPM_RUNNER_SUBCOMMANDS.has(subcommand ?? "")) return { stop: true };
  const runner = skipOptions(argv, global.next + 1, PNPM_OPTIONS_WITH_VALUE);
  return hasAny(runner.seen, PNPM_SHELL_FLAGS) ? { done: shellString(argv, runner.next) } : { next: runner.next };
}
function runnerStep(argv, i) {
  const name = baseName(argv[i]);
  if (name === "eval") return { done: shellString(argv, i + 1) };
  if (SHELLS.has(name)) return { done: shellInvocation(argv, i) };
  if (name === "npx") return npxStep(argv, i);
  return name === "pnpm" ? pnpmStep(argv, i) : { stop: true };
}
function peel(argv) {
  let i = 0;
  let fedByXargs = false;
  while (i < argv.length) {
    const step = keywordStep(argv, i) ?? prefixStep(argv, i) ?? runnerStep(argv, i);
    if ("done" in step) return step.done;
    if ("stop" in step) break;
    fedByXargs = step.fedByXargs ?? fedByXargs;
    i = step.next;
  }
  return { argv: withXargsInput(argv.slice(i), fedByXargs) };
}
function findStartPaths(argv) {
  let i = 1;
  while (i < argv.length) {
    const word = argv[i];
    if (FIND_SYMLINK_OPTIONS.has(word) || /^-O\d*$/.test(word)) i++;
    else if (word === "-D") i += 2;
    else break;
  }
  const starts = [];
  while (i < argv.length && !/^[-(!]/.test(argv[i])) starts.push(argv[i++]);
  return starts;
}
var actionEnd = (argv, start) => {
  let end = start;
  while (end < argv.length && !FIND_ACTION_TERMINATORS.has(argv[end])) end++;
  return end;
};
function findActionSegments(argv, depth) {
  const starts = findStartPaths(argv);
  const placeholderTargets = starts.length > 0 ? starts : [FIND_DEFAULT_START];
  const out = [];
  for (let i = 1; i < argv.length; i++) {
    if (!FIND_ACTIONS.has(argv[i])) continue;
    const end = actionEnd(argv, i + 1);
    for (const segment of expandWords(argv.slice(i + 1, end), depth + 1)) {
      out.push(segment.flatMap((word) => word === FIND_PLACEHOLDER ? placeholderTargets : [word]));
    }
    i = end;
  }
  return out;
}
function expandWords(argvWords, depth) {
  if (depth > MAX_DEPTH) return argvWords.length > 0 ? [argvWords] : [];
  const peeled = peel(argvWords);
  if (peeled.inner !== void 0) return expandAt(peeled.inner, depth + 1);
  const argv = peeled.argv;
  if (argv.length === 0) return [];
  if (baseName(argv[0]) === "find") return [argv, ...findActionSegments(argv, depth)];
  return [argv];
}
function expandAt(command, depth) {
  return segments(withoutHeredocs(String(command ?? ""))).flatMap((segment) => expandWords(words(segment), depth));
}
var expand = (command) => expandAt(command, 0);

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
var RECURSIVE_LETTERS = /* @__PURE__ */ new Set(["r", "R", "a"]);
var VALUE_LETTERS = /* @__PURE__ */ new Set(["t", "S"]);
var SHORT_CLUSTER = /^-[^-]/;
function longOption(table, name) {
  if (Object.hasOwn(table, name)) return [name];
  return Object.keys(table).filter((candidate) => candidate.startsWith(name));
}
function takeLong(state, index) {
  const [name, ...assigned] = state.args[index].slice(2).split("=");
  const inline = assigned.length > 0 ? assigned.join("=") : void 0;
  const matches2 = longOption(state.table, name);
  const kinds = matches2.map((match) => state.table[match]);
  if (kinds.includes("no-target-directory")) state.noTargetDirectory = true;
  if (kinds.includes("recursive")) state.recursive = true;
  if (matches2.length !== 1) return index;
  const [kind] = kinds;
  if (kind === "parents") state.parents = true;
  if (kind === "target-directory") {
    state.valued = inline ?? state.args[index + 1];
    return inline === void 0 ? index + 1 : index;
  }
  return kind === "value" && inline === void 0 ? index + 1 : index;
}
function takeShort(state, index) {
  const word = state.args[index];
  for (let position = 1; position < word.length; position++) {
    const letter = word[position];
    if (letter === "T") state.noTargetDirectory = true;
    if (RECURSIVE_LETTERS.has(letter)) state.recursive = true;
    if (!VALUE_LETTERS.has(letter)) continue;
    const attached = word.slice(position + 1);
    const value = attached || state.args[index + 1];
    if (letter === "t") state.valued = value;
    return attached ? index : index + 1;
  }
  return index;
}
function transferOperands(command, args) {
  const state = {
    table: TRANSFER_LONG_OPTIONS[command],
    args,
    operands: [],
    noTargetDirectory: false,
    recursive: false,
    parents: false
  };
  for (let index = 0; index < args.length; index++) {
    const word = args[index];
    if (word === "--") {
      state.operands.push(...args.slice(index + 1));
      break;
    }
    if (word.startsWith("--")) index = takeLong(state, index);
    else if (SHORT_CLUSTER.test(word)) index = takeShort(state, index);
    else state.operands.push(word);
  }
  const { operands, valued, noTargetDirectory, recursive, parents } = state;
  const targetDirectory = valued !== void 0;
  return {
    sources: targetDirectory ? operands : operands.slice(0, -1),
    destination: targetDirectory ? valued : operands.at(-1),
    targetDirectory,
    noTargetDirectory: noTargetDirectory && !targetDirectory,
    recursive,
    parents
  };
}
function transferTargets(name, args) {
  const { sources, destination, targetDirectory, noTargetDirectory, recursive: parsedRecursive, parents } = transferOperands(name, args);
  const sourceTargets = name === "mv" ? sources.map((path) => ({ path, wholeDirectory: true })) : [];
  if (!isNonEmptyString(destination)) return sourceTargets;
  const recursive = name === "cp" && parsedRecursive;
  return [
    ...sourceTargets,
    {
      path: destination,
      sources,
      recursive,
      parents: name === "cp" && parents,
      directory: targetDirectory || !noTargetDirectory && destination.endsWith("/"),
      noTargetDirectory
    }
  ];
}

// hooks/lib/write-targets.ts
var PATCH_TARGET = /^\*\*\*[ \t]+(?:Add File:|Update File:|Delete File:|Move to:)[ \t]*(.*?)\s*$/;
var REDIRECT_OPERATOR = />>?\|?/g;
var NO_OPTIONS_WITH_VALUE = /* @__PURE__ */ new Set();
var IN_PLACE_EDITORS = {
  sed: /* @__PURE__ */ new Set(["-e", "--expression", "-f", "--file", "-l", "--line-length"]),
  perl: /* @__PURE__ */ new Set(["-e", "-E"])
};
var EVERY_OPERAND_WRITERS = /* @__PURE__ */ new Set(["tee", "rm", "unlink"]);
var DIRECTORY_REMOVERS = /* @__PURE__ */ new Set(["rm", "unlink"]);
var TRANSFERRERS = /* @__PURE__ */ new Set(["cp", "mv"]);
var GIT_FILE_RESTORERS = /* @__PURE__ */ new Set(["checkout", "restore", "rm", "mv"]);
var GIT_GLOBAL_VALUE_OPTIONS = /* @__PURE__ */ new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env", "--super-prefix"]);
var IN_PLACE = /^(-[A-Za-z]*i|--in-place)/;
var SED_SCRIPT_OPTION = /^(?:-[^-]*[ef]|--expression|--file)/;
var DIRECTORY_CHANGERS = /* @__PURE__ */ new Set(["cd", "pushd"]);
var STACK_OPERAND = /^[+-]\d*$/;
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
function readings(path, directories, cwd) {
  let suffixes = /* @__PURE__ */ new Set([join(path)]);
  for (const directory of [...directories].reverse()) {
    const prefixed = [...suffixes].map((suffix) => isAbsolute(suffix) ? suffix : join(directory, suffix));
    suffixes = /* @__PURE__ */ new Set([...suffixes, ...prefixed]);
    if (suffixes.size > MAX_READINGS) return void 0;
  }
  return [...suffixes].map((suffix) => resolve2(cwd, suffix));
}
var within = (directory, path) => isAbsolute(path) ? path : join(directory, path);
function patchTargets(text) {
  return text.split("\n").flatMap((line) => {
    const match = PATCH_TARGET.exec(line);
    return match ? [match[1]] : [];
  });
}
function redirectTargets(argv, clobberTarget) {
  return argv.flatMap((word, index) => {
    const [, ...afterOperators] = word.split(REDIRECT_OPERATOR);
    return afterOperators.flatMap((target, position) => {
      if (target !== "") return [target];
      const isLast = position === afterOperators.length - 1;
      const next = argv[index + 1] ?? clobberTarget;
      return isLast && next !== void 0 ? [next] : [];
    });
  });
}
function writerOperandTargets(argv) {
  const name = baseName(argv[0] ?? "");
  const args = argv.slice(1);
  if (EVERY_OPERAND_WRITERS.has(name)) {
    return positionals(args, NO_OPTIONS_WITH_VALUE).map((path) => ({ path, wholeDirectory: DIRECTORY_REMOVERS.has(name) }));
  }
  if (TRANSFERRERS.has(name)) return transferTargets(name, args);
  if (!Object.hasOwn(IN_PLACE_EDITORS, name) || !args.some((word) => IN_PLACE.test(word))) return [];
  const operands = positionals(args, IN_PLACE_EDITORS[name]);
  return (name === "sed" && !args.some((word) => SED_SCRIPT_OPTION.test(word)) ? operands.slice(1) : operands).map((path) => ({ path }));
}
function gitPathspecs(argv) {
  if (baseName(argv[0] ?? "") !== "git") return [];
  const args = argv.slice(1);
  const subcommand = args.findIndex((word, index) => !word.startsWith("-") && !GIT_GLOBAL_VALUE_OPTIONS.has(args[index - 1]));
  if (subcommand < 0 || !GIT_FILE_RESTORERS.has(args[subcommand])) return [];
  const directory = args.slice(0, subcommand).reduce((current, word, index, globals) => globals[index - 1] === "-C" ? within(current, word) : current, "");
  return positionals(args.slice(subcommand + 1), NO_OPTIONS_WITH_VALUE).map((pathspec) => within(directory, pathspec));
}
function changedDirectory(argv) {
  if (!DIRECTORY_CHANGERS.has(baseName(argv[0] ?? ""))) return void 0;
  const [target] = positionals(argv.slice(1), NO_OPTIONS_WITH_VALUE);
  return target === void 0 || STACK_OPERAND.test(target) ? void 0 : target;
}
function commandTargets(command) {
  const commands = expand(command);
  const directories = commands.map(changedDirectory).filter(isNonEmptyString);
  const targets = commands.flatMap((argv, index) => [
    ...redirectTargets(argv, commands[index + 1]?.[0]).map((path) => ({ path, directories })),
    ...writerOperandTargets(argv).map((target) => ({ directories, ...target })),
    ...gitPathspecs(argv).map((path) => ({ path, directories, pathspec: true, wholeDirectory: true }))
  ]);
  return command.includes("apply_patch") ? [...targets, ...patchTargets(command).map((path) => ({ path, directories }))] : targets;
}
function writeTargets(toolInput) {
  const paths = [toolInput.file_path, toolInput.notebook_path].filter(isNonEmptyString);
  if (isNonEmptyString(toolInput.patch)) paths.push(...patchTargets(toolInput.patch));
  const targets = paths.map((path) => ({ path, directories: [] }));
  if (isNonEmptyString(toolInput.command)) targets.push(...commandTargets(toolInput.command));
  return targets;
}

// hooks/lib/test-writes.ts
var RUNS_DIRECTORY = ".agent-runs";
var LOCK_FILE_NAME = /^red-lock_.+\.md$/;
var BULLET = /^-\s+/;
var BACKTICKS = /^`+|`+$/g;
var LOCKED_FILE = "the file is listed in a red lock file: the red tests of this entry are fixed until the orchestrator engine deletes the lock. Report a wrong red test under Disputed tests instead.";
var PROTECTED_FILE = "the issue gives this test as the rule, so no launch of this run edits it: put new cases in another test file.";
var LOCK_WRITE = "a red lock file is written only by orchestrate.mjs; the developer never writes, deletes or moves it.";
var GLOB = /[*?[{]/;
var PATHSPEC_UNSAFE = /[*?[\\]|(?<=^|\/):/;
function lockFiles(root) {
  try {
    return readdirSync(join2(root, RUNS_DIRECTORY)).filter((name) => LOCK_FILE_NAME.test(name)).map((name) => join2(root, RUNS_DIRECTORY, name));
  } catch {
    return [];
  }
}
function lockedPaths(root, locks) {
  const paths = /* @__PURE__ */ new Set();
  for (const lock of locks) {
    for (const line of readFileSync2(lock, "utf8").split("\n")) {
      const trimmed = line.trim();
      if (trimmed === "" || trimmed.startsWith("#")) continue;
      const path = trimmed.replace(BULLET, "").replace(BACKTICKS, "").trim();
      if (path !== "") paths.add(realPath(resolve3(root, path)));
    }
  }
  return paths;
}
function ancestors(path) {
  const chain = [];
  let current = dirname2(path);
  while (!chain.includes(current)) {
    chain.push(current);
    current = dirname2(current);
  }
  return chain;
}
function matches(candidate, path) {
  if (candidate === path) return true;
  if (!GLOB.test(candidate)) return false;
  try {
    return posix.matchesGlob(path, candidate);
  } catch {
    return true;
  }
}
function reaches({ candidate, whole }, paths) {
  return [...paths].some((path) => matches(candidate, path) || whole && ancestors(path).some((ancestor) => matches(candidate, ancestor)));
}
function isDirectory(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
function candidatesOf(target, real, cwd) {
  const { wholeDirectory, directory, sources = [], recursive, parents, noTargetDirectory } = target;
  const copied = real.filter((reading) => directory || isDirectory(reading)).flatMap((reading) => sources.map((source) => ({ candidate: join2(reading, parents ? source : basename2(source)), whole: recursive })));
  const candidates = [...real.map((candidate) => ({ candidate, whole: wholeDirectory || noTargetDirectory })), ...copied];
  return candidates.map(({ candidate, whole }) => ({ candidate: realPath(resolve3(cwd, candidate)), whole }));
}
function rejection(target, cwd, { root, locked, guarded, locks }) {
  const { path, directories = [], pathspec } = target;
  if (pathspec && PATHSPEC_UNSAFE.test(path)) return LOCKED_FILE;
  const reached = readings(path, directories, cwd);
  if (reached === void 0) return UNRESOLVED_TARGET;
  const real = reached.map(realPath);
  const runs = join2(root, RUNS_DIRECTORY);
  const resolved = candidatesOf(target, real, cwd);
  if (real.some((reading) => LOCK_FILE_NAME.test(basename2(reading)) && dirname2(reading) === runs)) return LOCK_WRITE;
  if (resolved.some((candidate) => reaches(candidate, locks))) return LOCK_WRITE;
  if (resolved.some((candidate) => reaches(candidate, guarded))) return PROTECTED_FILE;
  return resolved.some((candidate) => reaches(candidate, locked)) ? LOCKED_FILE : void 0;
}
function decideTestWrites(payload, env) {
  const root = realpathSync3(projectRoot(payload, env));
  const locks = lockFiles(root);
  if (locks.length === 0) return void 0;
  const guarded = lockedPaths(
    root,
    locks.filter((lock) => basename2(lock) === PROTECTED_LOCK_NAME)
  );
  const context = { root, locked: lockedPaths(root, locks), guarded, locks: new Set(locks.map(realPath)) };
  const cwd = isNonEmptyString(payload?.cwd) ? payload.cwd : root;
  const rejected = writeTargets(payload?.tool_input ?? {}).map((target) => ({ path: target.path, reason: rejection(target, cwd, context) })).find((verdict) => verdict.reason !== void 0);
  return rejected === void 0 ? void 0 : `Blocked: ${rejected.reason}
Target rejected: ${rejected.path}`;
}

// hooks/block-test-writes.ts
if (isEntry(import.meta.url)) {
  guard("block-test-writes", (input) => decideTestWrites(JSON.parse(input), process.env));
}
