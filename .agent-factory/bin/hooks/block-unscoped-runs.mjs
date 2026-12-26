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
function guard(name, decide2) {
  try {
    const message = decide2(readInput());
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

// hooks/lib/scoped-runs.ts
import { readFileSync as readFileSync2 } from "node:fs";
import { posix as posix2 } from "node:path";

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
var PLAIN_CHARACTERS = "[A-Za-z0-9_./:@%+=,-]";
var ALLOWED_WORD = `(?:${PLAIN_CHARACTERS}|'[^']*')+(?![^\\s>])`;
var ALLOWED_REDIRECTION = `\\s*(?:2?>>?\\s*${PLAIN_CHARACTERS}+|2>&1)`;
var ALLOWED_TEXT = new RegExp(`^(${ALLOWED_WORD}(?:\\s+(?!\\d+>)${ALLOWED_WORD})*)(?:${ALLOWED_REDIRECTION})*\\s*$`);
function singleSimpleCommand(command) {
  if (UNQUOTED_GLOB.test(command.replace(QUOTED_TEXT, ""))) return void 0;
  const parts = segments(withoutHeredocs(command));
  return parts.length === 1 ? words(parts[0]) : void 0;
}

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

// hooks/lib/scoped-runs.ts
var BINDING_RELATIVE_PATH = ".agent-factory/binding.json";
var FILE_WITH_EXTENSION = /\.[A-Za-z0-9]+$/;
var GLOB_WILDCARD = /[*?]/;
var bindingUnavailableMessage = `${BINDING_RELATIVE_PATH} is missing or unreadable, so this hook cannot read the project binding; run \`pnpm harness:build\` to generate it.`;
function assertBindingShape(binding) {
  const { environments, tests, ci } = binding ?? {};
  const valid = Array.isArray(environments) && Array.isArray(tests?.kinds) && typeof tests?.verification?.package_typecheck === "string" && typeof ci?.lint_files === "string" && typeof ci?.format_files === "string";
  if (!valid) throw new Error(`${BINDING_RELATIVE_PATH} does not have the expected shape`);
}
function loadAgentFactoryBinding(root) {
  const binding = JSON.parse(readFileSync2(posix2.join(root.replaceAll("\\", "/"), BINDING_RELATIVE_PATH), "utf8"));
  assertBindingShape(binding);
  return binding;
}
function isKindFile(binding, file) {
  const bases = ["", ...binding.environments.flatMap((environment) => environment.paths)];
  return binding.tests.kinds.some(
    (kind) => bases.some((base) => {
      const candidate = posix2.join(base, file);
      return matchesAny(candidate, kind.files) || kind.dir !== void 0 && matchesAny(posix2.join(kind.dir, candidate), kind.files);
    })
  );
}
function unitFileExists({ root, environment: { paths, unit } }, file) {
  if (unit.dir === void 0) return paths.some((path) => matchesAny(posix2.join(path, file), unit.files));
  return !file.startsWith(posix2.join(unit.dir, "/")) && isUnitTestUnderDir(root, unit, file);
}
function unitFileAllowed(binding, target, file) {
  if (file.endsWith("/") || GLOB_WILDCARD.test(file) || !FILE_WITH_EXTENSION.test(posix2.basename(file))) return false;
  const { unit } = target.environment;
  if (isKindFile(binding, file) || unit.dir !== void 0 && isKindFile(binding, posix2.join(unit.dir, file))) return false;
  const project = target.captures.unit;
  return unitFileExists(target, file) && (project === void 0 || (unit.unit_projects ?? []).includes(project));
}
function unitRunFiles(binding) {
  const runs = (binding?.environments ?? []).filter(hasUnit).map((environment) => environment.unit.run_file);
  return [...new Set(runs)].filter((run) => typeof run === "string");
}
function unitRunAllowed(binding, argv, root) {
  return binding.environments.filter(hasUnit).some((environment) => {
    const captures = matchTemplate(environment.unit.run_file, argv);
    if (captures === void 0 || captures.files.length === 0) return false;
    return captures.files.every((file) => unitFileAllowed(binding, { root, environment, captures }, file));
  });
}
function relativeHint(binding, argv) {
  const dirs = binding.environments.filter(hasUnit).filter(({ unit }) => unit.dir !== void 0 && matchTemplate(unit.run_file, argv) !== void 0).map(({ unit }) => `\`${unit.dir}\``);
  if (dirs.length === 0) return "";
  return `

The files of a unit run are relative to ${[...new Set(dirs)].join(" or ")} and must be unit test files that exist there.`;
}
function kindFilesAllowed(kind, files) {
  return files.every((file) => matchesAny(posix2.join(kind.dir ?? "", file), kind.files));
}
function kindsFor(binding) {
  return binding.tests.kinds.filter((kind) => kind.captures || kind.in_session);
}
function forms(binding) {
  return [
    ...unitRunFiles(binding),
    binding.tests.verification.package_typecheck,
    ...kindsFor(binding).map((kind) => kind.run),
    binding.ci.lint_files,
    binding.ci.format_files
  ];
}
function allowedFormsMessage(binding, role) {
  return `the ${role} may run only, as a single command with no chaining, pipes, redirects or substitutions:
${forms(binding).map((form) => `  ${form}`).join("\n")}`;
}
function isAllowed(binding, argv, root) {
  if (unitRunAllowed(binding, argv, root)) return true;
  if (matchTemplate(binding.tests.verification.package_typecheck, argv)) return true;
  const kindAllowed = kindsFor(binding).some((kind) => {
    const matched = matchTemplate(kind.run, argv);
    return matched !== void 0 && matched.files.length > 0 && kindFilesAllowed(kind, matched.files);
  });
  if (kindAllowed) return true;
  return [binding.ci.lint_files, binding.ci.format_files].some((template) => {
    const matched = matchTemplate(template, argv);
    return matched !== void 0 && matched.files.length > 0 && matched.files.every((file) => FILE_WITH_EXTENSION.test(file));
  });
}
function decideScopedRun(binding, role, command, root = process.cwd()) {
  const argv = singleSimpleCommand(command);
  if (argv !== void 0 && isAllowed(binding, argv, root)) return { allowed: true };
  const hint = argv === void 0 ? "" : relativeHint(binding, argv);
  return {
    allowed: false,
    message: `this is not a scoped run; ${allowedFormsMessage(binding, role)}

Command rejected: ${command}

Scoped checks are feedback, not the gate. The orchestrator runs the full block-level verification once for the whole block. Unscoped runs, directory or glob paths, extra flags, package selectors, the root type check, package test scripts, the suites of the test kinds all belong to the orchestrator.${hint}`
  };
}

// hooks/lib/verification-patterns.ts
var SPACE = "[ \\t\\n\\v\\f\\r]";
var WORD = "[^ \\t\\n\\v\\f\\r]";
var LEADING_CD = new RegExp(`^${SPACE}*cd${SPACE}+[^&]+${SPACE}*&&${SPACE}*`);
var LEADING_ASSIGNMENTS = new RegExp(`^([A-Z_][A-Z0-9_]*=${WORD}+${SPACE}+)+`);
var FILTER_EQUALS = new RegExp(`--filter=(${WORD}+)`, "g");
var FILTER_SHORT = new RegExp(`(^|${SPACE})-F${SPACE}+(${WORD}+)`, "g");
var NOT_SINGLE = /[&|;<>`\n\r]|\$\(/;
var ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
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
  while (words2.length > 0 && ASSIGNMENT.test(words2[0])) words2.shift();
  return biomeArguments(words2)?.slice(1).includes("--write") ?? false;
}
var isBlockedVerification = (text) => text.split("\n").some((line) => BLOCKED.test(line));

// hooks/block-unscoped-runs.ts
var ROLE = "developer";
function decide(input, role) {
  const payload = parsePayload(input);
  const command = textOf(valueAt(payload, "tool_input", "command"));
  if (command === "" || isBiomeWrite(command) || !isBlockedVerification(normalizeCommand(command))) return void 0;
  const root = projectRoot(payload, process.env);
  let binding;
  try {
    binding = loadAgentFactoryBinding(root);
  } catch {
    return `Blocked: ${bindingUnavailableMessage}`;
  }
  const verdict = decideScopedRun(binding, role, command, root);
  return verdict.allowed ? void 0 : `Blocked: ${verdict.message}`;
}
if (isEntry(import.meta.url)) {
  const role = process.argv[2] ?? "";
  if (role === ROLE) guard("block-unscoped-runs", (input) => decide(input, role));
  else block(`Blocked: block-unscoped-runs needs its role as its first argument (${ROLE}), got '${role}'.`);
}
