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

// hooks/lib/require-verify-wrapper.ts
import { existsSync as existsSync2, readFileSync as readFileSync2 } from "node:fs";
import { join as join2, posix as posix2 } from "node:path";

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
var plainCommandText = (raw) => ALLOWED_TEXT.exec(raw.trim())?.[1] ?? null;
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

// hooks/lib/unit-dir.ts
import { existsSync } from "node:fs";
import { join, posix } from "node:path";
var matchesAny = (path, globs) => globs.some((glob) => posix.matchesGlob(path, glob));
var hasUnit = (environment) => environment.unit !== void 0;
function pathUnderDir(root, dir, file) {
  if (existsSync(join(root, dir, file))) return file;
  const prefix = `${posix.join(dir, "/")}`;
  return file.startsWith(prefix) && existsSync(join(root, file)) ? file.slice(prefix.length) : void 0;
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

// hooks/lib/verification-patterns.ts
var SPACE = "[ \\t\\n\\v\\f\\r]";
var WORD = "[^ \\t\\n\\v\\f\\r]";
var LEADING_CD = new RegExp(`^${SPACE}*cd${SPACE}+[^&]+${SPACE}*&&${SPACE}*`);
var LEADING_ASSIGNMENTS = new RegExp(`^([A-Z_][A-Z0-9_]*=${WORD}+${SPACE}+)+`);
var FILTER_EQUALS = new RegExp(`--filter=(${WORD}+)`, "g");
var FILTER_SHORT = new RegExp(`(^|${SPACE})-F${SPACE}+(${WORD}+)`, "g");
var NOT_SINGLE = /[&|;<>`\n\r]|\$\(/;
var ASSIGNMENT2 = /^[A-Za-z_][A-Za-z0-9_]*=/;
var BIOME_COMMANDS = /* @__PURE__ */ new Set(["biome", "node_modules/.bin/biome", "./node_modules/.bin/biome"]);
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
function normalizeCommand(command) {
  return command.replace(/['"\\]/g, "").split("\n").map(
    (line) => line.replace(LEADING_CD, "").replace(LEADING_ASSIGNMENTS, "").replace(FILTER_EQUALS, "--filter $1").replace(FILTER_SHORT, "$1--filter $2")
  ).join("\n");
}
function biomeArguments(words2) {
  const [command, ...args] = words2;
  if (command === "pnpm") {
    const rest = args[0] === "exec" ? args.slice(1) : args;
    return rest[0] === "biome" ? rest : void 0;
  }
  if (command === "npx") return args[0] === "biome" ? args : void 0;
  return BIOME_COMMANDS.has(command) ? words2 : void 0;
}
function isBiomeWrite(command) {
  if (NOT_SINGLE.test(command)) return false;
  const words2 = command.split(/[ \t]+/).filter((word) => word !== "");
  while (words2.length > 0 && ASSIGNMENT2.test(words2[0])) words2.shift();
  return biomeArguments(words2)?.slice(1).includes("--write") ?? false;
}
var isBlockedVerification = (text) => text.split("\n").some((line) => BLOCKED.test(line));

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
var soloRunTemplates = (binding) => unitRunFiles(binding);
function verifiedCall(argv) {
  if (baseName(argv[0]) !== "node" || baseName(argv[1] ?? "") !== "run-state.mjs" || argv[2] !== "verify") return null;
  const separator = argv.indexOf("--", 3);
  if (separator < 0) return null;
  return { command: argv.slice(separator + 1).join(" ") };
}
var WRAPPED_SEGMENT = new RegExp(`^\\s*node\\s+${PLAIN_CHARACTERS}*run-state\\.mjs\\s+verify\\s+(?:gate|final)\\s+--\\s+([\\s\\S]*)$`);
var mentionsVerifyCall = (segment) => /run-state\.mjs\s+verify\b/.test(segment);
var WHOLE_SINGLE_QUOTED = /^'([^']*)'$/;
var wrappedCommandText = (segment) => {
  const raw = WRAPPED_SEGMENT.exec(segment);
  const plain = raw === null ? null : plainCommandText(raw[1]);
  return plain?.replace(WHOLE_SINGLE_QUOTED, "$1") ?? null;
};

// hooks/lib/require-verify-wrapper.ts
var WRAPPER_SHAPE = "node .agent-factory/bin/run-state.mjs verify <gate|final> -- <command>";
function readBinding(root) {
  try {
    return JSON.parse(readFileSync2(join2(root, ".agent-factory", "binding.json"), "utf8"));
  } catch {
    return {};
  }
}
var matchesVerificationPattern = (text) => !isBiomeWrite(text) && isBlockedVerification(normalizeCommand(text));
var soloHint = (candidate, soloRuns) => {
  const alike = soloRuns.filter((template) => template.split(" ")[0] === candidate.split(" ")[0]);
  return alike.length === 0 ? "" : `; the scoped run of one unit file runs unwrapped, as declared: ${alike.join(" | ")}`;
};
function hiddenCommandRefusal(text) {
  if (text.includes("<<")) {
    return `Blocked: a heredoc or here-string (<<, <<-, <<<) can hide a command from the wrapper check. The verify-runner writes its report through the file tool, never through a heredoc. Run the exact declared command through the wrapper: ${WRAPPER_SHAPE}`;
  }
  if (/[$`{}\\]/.test(text)) {
    return `Blocked: a dollar sign, a backtick, a brace or a backslash (quoted or not) can hide a command from the wrapper check. Write the declared command plain, on one line, through the wrapper: ${WRAPPER_SHAPE}`;
  }
  return null;
}
function wrappedRefusal(segment, command, templates) {
  const plain = wrappedCommandText(segment);
  if (plain !== null && matchesTemplate(plain, [...templates.declared, ...templates.solo])) return null;
  return `Blocked: "${command ?? segment.trim()}" matches no check or test kind run the project declares, so run-state records nothing for it. Run the exact declared command through the wrapper: ${WRAPPER_SHAPE}`;
}
function soloPathRefusal(command, { root, binding }) {
  const run = unitRunWithDir(root, binding, command);
  if (run === void 0) return null;
  const runsThere = (file) => run.environments.some(({ unit: { dir = "", files } }) => existsSync2(join2(root, dir, file)) && matchesAny(posix2.join(dir, file), files));
  if (!run.ambiguous && run.files.every(runsThere)) return null;
  return `Blocked: "${command}" names a file that is no unit test file under ${dirsOf(run)}: the paths of a solo re-run are relative to that folder and name the files of one environment`;
}
function bareRefusal(segment, { declared, solo }, project) {
  const candidates = [words(segment), ...expand(segment)].map(joinArgv);
  const isDeclared = candidates.some((candidate) => matchesTemplate(candidate, declared));
  if (!isDeclared && matchesTemplate(candidates[0], solo)) {
    const plain = plainCommandText(segment);
    if (plain !== null && matchesTemplate(plain, solo)) return soloPathRefusal(plain, project);
    return `Blocked: "${segment.trim()}" holds an expansion or a shell operator the scoped run does not declare, so it is not the declared command: ${solo.join(" | ")}`;
  }
  if (!isDeclared && !candidates.some(matchesVerificationPattern)) return null;
  return `Blocked: "${segment.trim()}" is a verification command, so it runs through the wrapper that records its result for the run: ${WRAPPER_SHAPE}${soloHint(candidates[0], solo)}`;
}
function segmentRefusal(segment, templates, project) {
  const call = verifiedCall(words(segment));
  if (call !== null || mentionsVerifyCall(segment)) return wrappedRefusal(segment, call?.command, templates);
  return bareRefusal(segment, templates, project);
}
function refusal(text, project) {
  const { binding } = project;
  const hidden = hiddenCommandRefusal(text);
  if (hidden !== null) return hidden;
  const templates = { declared: declaredTemplates(binding, "any"), solo: soloRunTemplates(binding) };
  for (const segment of segments(text)) {
    const reason = segmentRefusal(segment, templates, project);
    if (reason !== null) return reason;
  }
  return null;
}
function decideVerifyWrapper(payload, env) {
  const command = payload?.tool_input?.command;
  if (typeof command !== "string" || command.trim() === "") return void 0;
  const root = projectRoot(payload, env);
  return refusal(command, { root, binding: readBinding(root) }) ?? void 0;
}

// hooks/require-verify-wrapper.ts
if (isEntry(import.meta.url)) {
  guard("require-verify-wrapper", (input) => decideVerifyWrapper(JSON.parse(input), process.env));
}
