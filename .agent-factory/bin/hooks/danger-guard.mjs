import { createRequire as __createRequire } from 'node:module';
const require = __createRequire(import.meta.url);

// hooks/lib/danger-guard.ts
import { resolve as resolve4 } from "node:path";

// hooks/lib/danger-context.ts
import { readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { resolve as resolve2 } from "node:path";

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

// hooks/lib/danger-context.ts
function canonical(path) {
  try {
    return [path, realpathSync.native(path)];
  } catch {
    return [path];
  }
}
function readProtectedBranches(projectDirectory) {
  try {
    const binding = JSON.parse(readFileSync(resolve2(projectDirectory, ".agent-factory", "binding.json"), "utf8"));
    return [binding?.ci?.base_branch, binding?.ci?.main_branch].filter((branch) => typeof branch === "string" && branch !== "");
  } catch {
    return [];
  }
}
function targetContext(cwd, projectDirectory) {
  let root = null;
  let branches = null;
  const home = homedir();
  return {
    cwd,
    home,
    homes: canonical(home),
    cwds: canonical(cwd),
    roots: () => {
      root = root ?? canonical(repositoryRoot(cwd));
      return root;
    },
    protectedBranches: () => {
      branches = branches ?? readProtectedBranches(projectDirectory);
      return branches;
    },
    currentBranch: () => gitOutput(cwd, ["rev-parse", "--abbrev-ref", "HEAD"])
  };
}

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

// hooks/lib/git-rules.ts
var GIT_GLOBAL_OPTIONS_WITH_VALUE = /* @__PURE__ */ new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env", "--super-prefix"]);
var GIT_PUSH_OPTIONS_WITH_VALUE = /* @__PURE__ */ new Set(["-o", "--push-option", "--repo", "--receive-pack", "--exec"]);
var GIT_PATHSPEC_OPTIONS_WITH_VALUE = /* @__PURE__ */ new Set(["-s", "--source", "-b", "-B", "--orphan", "--conflict", "--pathspec-from-file"]);
var DISCARD_ALL_PATHSPECS = /* @__PURE__ */ new Set([".", "./", ":/", ":/.", "*", ":/*"]);
var REFS_HEADS = "refs/heads/";
var isShortCluster = (word) => /^-[A-Za-z]+$/.test(word);
var hasShortFlag = (args, letter) => args.some((word) => isShortCluster(word) && word.includes(letter));
var hasLongFlag = (args, flag) => args.some((word) => word === flag || word.startsWith(`${flag}=`));
function gitInvocation(argv) {
  if (baseName(argv[0]) !== "git") return null;
  const i = skipOptions(argv, 1, GIT_GLOBAL_OPTIONS_WITH_VALUE).next;
  if (i >= argv.length) return null;
  return { subcommand: argv[i], args: argv.slice(i + 1) };
}
var gitRule = (subcommands, test) => (argv) => {
  const git = gitInvocation(argv);
  return git !== null && subcommands.includes(git.subcommand) && test(git.args);
};
var isGitResetHard = gitRule(["reset"], (args) => args.includes("--hard"));
var isGitPushForce = gitRule(["push"], (args) => {
  if (hasLongFlag(args, "--force") || hasLongFlag(args, "--force-with-lease") || hasShortFlag(args, "f")) return true;
  return positionals(args, GIT_PUSH_OPTIONS_WITH_VALUE).some((word) => word.startsWith("+") && word.length > 1);
});
var isGitPushDelete = gitRule(["push"], (args) => {
  if (hasLongFlag(args, "--delete") || hasShortFlag(args, "d")) return true;
  return positionals(args, GIT_PUSH_OPTIONS_WITH_VALUE).some((word) => word.startsWith(":") && word.length > 1);
});
var isGitClean = gitRule(["clean"], (args) => {
  const forced = hasLongFlag(args, "--force") || hasShortFlag(args, "f");
  const dryRun = hasLongFlag(args, "--dry-run") || hasShortFlag(args, "n");
  return forced && !dryRun;
});
var namesEveryPath = (args) => positionals(args, GIT_PATHSPEC_OPTIONS_WITH_VALUE).some((word) => DISCARD_ALL_PATHSPECS.has(word));
var restoresWorktree = (args) => {
  if (hasLongFlag(args, "--worktree") || hasShortFlag(args, "W")) return true;
  return !(hasLongFlag(args, "--staged") || hasShortFlag(args, "S"));
};
var isGitCheckoutDiscardAll = gitRule(["checkout"], namesEveryPath);
var isGitRestoreDiscardAll = gitRule(["restore"], (args) => restoresWorktree(args) && namesEveryPath(args));
var isGitDiscardAll = (argv) => isGitCheckoutDiscardAll(argv) || isGitRestoreDiscardAll(argv);
var isGitCommitAmend = gitRule(["commit"], (args) => hasLongFlag(args, "--amend"));
var isGitStashDrop = gitRule(["stash"], (args) => ["drop", "clear"].includes(positionals(args, /* @__PURE__ */ new Set())[0]));
var isGitBranchForceDelete = gitRule(["branch"], (args) => {
  if (hasShortFlag(args, "D")) return true;
  const deletes = hasLongFlag(args, "--delete") || hasShortFlag(args, "d");
  const forced = hasLongFlag(args, "--force") || hasShortFlag(args, "f");
  return deletes && forced;
});
function destinationBranch(refspec) {
  const unforced = refspec.replace(/^\+/, "");
  const separator = unforced.indexOf(":");
  const destination = separator < 0 ? unforced : unforced.slice(separator + 1);
  return destination.startsWith(REFS_HEADS) ? destination.slice(REFS_HEADS.length) : destination;
}
var isGitPushProtected = (context) => gitRule(["push"], (args) => {
  const protectedBranches = context.protectedBranches();
  if (protectedBranches.length === 0) return false;
  if (hasLongFlag(args, "--all") || hasLongFlag(args, "--mirror")) return true;
  const [, ...refspecs] = positionals(args, GIT_PUSH_OPTIONS_WITH_VALUE);
  const current = () => context.currentBranch();
  const destinations = refspecs.length === 0 ? [current()] : refspecs.map(destinationBranch).map((branch) => branch === "HEAD" || branch === "@" ? current() : branch);
  return destinations.some((branch) => protectedBranches.includes(branch));
});

// hooks/lib/command-rules.ts
var PRISMA_OPTIONS_WITH_VALUE = /* @__PURE__ */ new Set(["--schema", "--url", "--file", "--name"]);
var DOCKER_GLOBAL_OPTIONS_WITH_VALUE = /* @__PURE__ */ new Set(["--context", "-c", "--host", "-H", "--config", "--log-level", "-l"]);
var SQL_CLIENTS = /* @__PURE__ */ new Set(["psql", "mysql"]);
var DESTRUCTIVE_SQL = /\bdrop\s+(database|schema|table)\b|\btruncate\b/i;
var GH_OPTIONS_WITH_VALUE = new Set(
  "-R --repo -X --method -f --raw-field -F --field -H --header -q --jq -t --template --input --hostname --cache -p --preview".split(" ")
);
var MERGE_MUTATIONS = /\b(mergePullRequest|enablePullRequestAutoMerge)\b/;
var MERGE_PATH = /\/(auto_)?merge$/;
function ghMethod(args) {
  for (let i = 0; i < args.length; i++) {
    const word = args[i];
    if (word === "-X" || word === "--method") return args[i + 1]?.toUpperCase();
    if (word.startsWith("--method=")) return word.slice("--method=".length).toUpperCase();
    if (/^-X./.test(word)) return word.slice(2).toUpperCase();
  }
  return void 0;
}
function isGhApiMerge(args) {
  if (MERGE_MUTATIONS.test(args.join(" "))) return true;
  const [, path] = positionals(args, GH_OPTIONS_WITH_VALUE);
  return path !== void 0 && MERGE_PATH.test(path.replace(/\?.*$/, "")) && ghMethod(args) === "PUT";
}
function isPullRequestMerge(argv) {
  const program = baseName(argv[0]);
  if (program !== "gh" && program !== "glab") return false;
  const args = argv.slice(1);
  const [group, action] = positionals(args, GH_OPTIONS_WITH_VALUE);
  if (program === "glab") return group === "mr" && action === "merge";
  if (group === "pr") return action === "merge";
  return group === "api" && isGhApiMerge(args);
}
function prismaCommand(argv) {
  if (baseName(argv[0]) !== "prisma") return null;
  const args = argv.slice(1);
  return { words: positionals(args, PRISMA_OPTIONS_WITH_VALUE), args };
}
function isPrismaReset(argv) {
  const prisma = prismaCommand(argv);
  if (prisma === null) return false;
  const [group, action] = prisma.words;
  if (group === "migrate" && action === "reset") return true;
  return group === "db" && action === "push" && (hasLongFlag(prisma.args, "--force-reset") || hasLongFlag(prisma.args, "--accept-data-loss"));
}
function isPrismaDbExecute(argv) {
  const prisma = prismaCommand(argv);
  return prisma !== null && prisma.words[0] === "db" && prisma.words[1] === "execute";
}
function isSqlDrop(argv) {
  const program = baseName(argv[0]);
  if (program === "dropdb") return true;
  if (!SQL_CLIENTS.has(program) && !isPrismaDbExecute(argv)) return false;
  return DESTRUCTIVE_SQL.test(argv.slice(1).join(" "));
}
function isTerraformDestroy(argv) {
  if (baseName(argv[0]) !== "terraform") return false;
  const [subcommand] = positionals(argv.slice(1), /* @__PURE__ */ new Set());
  if (subcommand === "destroy") return true;
  return subcommand === "apply" && hasLongFlag(argv, "-destroy");
}
function composeDownArgs(argv) {
  const program = baseName(argv[0]);
  if (program === "docker-compose") {
    const down2 = argv.indexOf("down");
    return down2 < 0 ? null : argv.slice(down2 + 1);
  }
  if (program !== "docker") return null;
  const compose = argv.indexOf("compose");
  if (compose < 0) return null;
  const down = argv.indexOf("down", compose + 1);
  return down < 0 ? null : argv.slice(down + 1);
}
function isDockerVolumeRemove(argv) {
  if (baseName(argv[0]) !== "docker") return false;
  const [group, action] = positionals(argv.slice(1), DOCKER_GLOBAL_OPTIONS_WITH_VALUE);
  return group === "volume" && (action === "rm" || action === "remove");
}
function isInfraDestroy(argv) {
  if (isTerraformDestroy(argv) || isDockerVolumeRemove(argv)) return true;
  const downArgs = composeDownArgs(argv);
  return downArgs !== null && (hasLongFlag(downArgs, "--volumes") || hasShortFlag(downArgs, "v"));
}

// hooks/lib/delete-rules.ts
import { basename, resolve as resolve3, sep } from "node:path";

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

// hooks/lib/delete-rules.ts
var HOME_PREFIX = /^(~|\$HOME|\$\{HOME\})(?=\/|$)/;
var UNPROVABLE = /[$`]|^~/;
var GLOB = /[*?[]/;
var LITERAL_DANGEROUS = /* @__PURE__ */ new Set(["/", ".", "..", "*"]);
var TARGET_DANGEROUS = "dangerous";
var TARGET_UNPROVABLE = "unprovable";
var TARGET_SAFE = "safe";
function rmTargets(argv) {
  if (baseName(argv[0]) !== "rm") return [];
  const args = argv.slice(1);
  const options = [];
  const operands = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--") {
      operands.push(...args.slice(i + 1));
      break;
    }
    (isOption(args[i]) ? options : operands).push(args[i]);
  }
  const recursive = options.includes("--recursive") || hasShortFlag(options, "r") || hasShortFlag(options, "R");
  return recursive ? operands : [];
}
function findDeleteTargets(argv) {
  if (baseName(argv[0]) !== "find" || !argv.includes("-delete")) return [];
  const starts = findStartPaths(argv);
  return starts.length > 0 ? starts : ["."];
}
var withoutTrailingSlashes = (word) => word.length > 1 ? word.replace(/\/+$/, "") || "/" : word;
var isAncestorOrSelf = (candidate, path) => candidate === path || candidate === sep || path.startsWith(`${candidate}${sep}`);
var isStrictlyInside = (path, container) => path.startsWith(`${container}${sep}`);
function isDangerousPath(resolved, context) {
  return canonical(resolved).some(
    (path) => basename(path) === ".git" || context.homes.includes(path) || context.cwds.includes(path) || context.roots().some((root) => isAncestorOrSelf(path, root))
  );
}
function isDangerousGlob(pattern, context) {
  const components = pattern.split("/");
  const firstGlob = components.findIndex((component) => GLOB.test(component));
  if (components.slice(firstGlob).includes("..")) return true;
  const prefix = components.slice(0, firstGlob).join("/");
  const directory = resolve3(context.cwd, prefix || ".");
  if (isDangerousPath(directory, context)) return true;
  return !canonical(directory).some((path) => context.roots().some((root) => isStrictlyInside(path, root)));
}
function targetVerdict(operand, context) {
  const word = withoutTrailingSlashes(operand);
  if (LITERAL_DANGEROUS.has(word)) return TARGET_DANGEROUS;
  const expanded = word.replace(HOME_PREFIX, context.home);
  if (UNPROVABLE.test(expanded)) return TARGET_UNPROVABLE;
  const dangerous = GLOB.test(expanded) ? isDangerousGlob(expanded, context) : isDangerousPath(resolve3(context.cwd, expanded), context);
  return dangerous ? TARGET_DANGEROUS : TARGET_SAFE;
}
var recursiveDeleteRule = (verdict) => (context) => (argv) => [...rmTargets(argv), ...findDeleteTargets(argv)].some((target) => targetVerdict(target, context) === verdict);

// hooks/lib/danger-rules.ts
var ALWAYS_DENY = "deny";
function hasUnquotedOutputRedirection(command) {
  let quote = null;
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (c === "\\" && quote !== "'") i++;
    else if (quote !== null) quote = c === quote ? null : quote;
    else if (c === '"' || c === "'") quote = c;
    else if (c === ">" && command[i + 1] !== "(") return true;
  }
  return false;
}
var runsCd = (argvs) => argvs.some((argv) => baseName(argv[0]) === "cd");
var isCdWithRedirection = (command, argvs) => runsCd(argvs) && hasUnquotedOutputRedirection(withoutHeredocs(command));
var RULES = [
  {
    id: "git-reset-hard",
    why: "throws away uncommitted work and moves the branch with no undo",
    alternative: "`git stash`, a mixed `git reset <commit>`, or `git restore --staged --worktree -- <path>` on named paths",
    match: () => isGitResetHard
  },
  {
    id: "git-push-force",
    why: "overwrites shared remote history",
    alternative: "push to a new branch; `git push --force-with-lease` is guarded too, so report instead",
    match: () => isGitPushForce
  },
  {
    id: "git-push-delete",
    why: "deletes a branch on the remote",
    alternative: "leave the remote branch in place and report that it should be deleted",
    match: () => isGitPushDelete
  },
  {
    id: "git-clean",
    why: "permanently deletes untracked files",
    alternative: "`git clean -n` to list them, then `rm` the named paths",
    match: () => isGitClean
  },
  {
    id: "git-discard-all",
    why: "discards every uncommitted change in the working tree",
    alternative: "`git restore --staged --worktree -- <path>` on named paths",
    match: () => isGitDiscardAll
  },
  {
    id: "git-branch-force-delete",
    why: "deletes a branch even when its work was never merged",
    alternative: "`git branch -d <branch>`, which refuses an unmerged branch",
    match: () => isGitBranchForceDelete
  },
  {
    id: "recursive-delete-dangerous",
    why: "recursively deletes the home directory, the repository or an ancestor of it, a .git directory, or a glob that cannot be proven to stay inside the repository",
    alternative: "delete named literal paths inside the repository, such as `rm -rf .agent-runs/<file>`",
    match: recursiveDeleteRule(TARGET_DANGEROUS)
  },
  {
    id: "recursive-delete-unprovable",
    why: "recursively deletes a target held in a variable or a command substitution, which cannot be proven safe before it runs",
    alternative: "write the literal path; a literal path outside the home, the repository, its ancestors and `.git` is allowed",
    match: recursiveDeleteRule(TARGET_UNPROVABLE),
    always: ALWAYS_DENY
  },
  {
    id: "cd-with-redirection",
    why: "runs `cd` and redirects output in the same command, a shape that triggers a manual approval prompt no setting can silence",
    alternative: "drop the `cd` and use absolute paths, `git -C <dir>`, `pnpm --dir <dir>` or `pnpm --filter <pkg>`, or `npm --prefix <dir>`; a `cd` with no redirection is allowed",
    matchCommand: isCdWithRedirection,
    always: ALWAYS_DENY
  },
  {
    id: "pr-merge",
    why: "publishes the change to its base branch",
    alternative: "leave the merge to a person and report the pull request as ready",
    match: () => isPullRequestMerge
  },
  {
    id: "git-push-protected",
    why: "pushes to the base or main branch and bypasses the pull request",
    alternative: "push the work branch and open a pull request",
    match: (context) => isGitPushProtected(context)
  },
  {
    id: "git-commit-amend",
    why: "rewrites a commit that may already be pushed",
    alternative: "make a new commit",
    match: () => isGitCommitAmend
  },
  {
    id: "git-stash-drop",
    why: "deletes stashed work with no undo",
    alternative: "keep the stash and look at it with `git stash list`",
    match: () => isGitStashDrop
  },
  {
    id: "prisma-reset",
    why: "drops and recreates the database, losing all its data",
    alternative: "`prisma migrate dev` or `prisma migrate deploy`",
    match: () => isPrismaReset
  },
  {
    id: "sql-drop",
    why: "drops or empties a database, schema or table",
    alternative: "a scoped `DELETE \u2026 WHERE \u2026` after a backup",
    match: () => isSqlDrop
  },
  {
    id: "infra-destroy",
    why: "destroys infrastructure or data volumes",
    alternative: "`terraform plan -destroy` to review, or `docker compose down` without `-v`",
    match: () => isInfraDestroy
  }
];

// hooks/lib/command-template.ts
var PLAIN_CHARACTERS = "[A-Za-z0-9_./:@%+=,-]";
var ALLOWED_WORD = `(?:${PLAIN_CHARACTERS}|'[^']*')+(?![^\\s>])`;
var ALLOWED_REDIRECTION = `\\s*(?:2?>>?\\s*${PLAIN_CHARACTERS}+|2>&1)`;
var ALLOWED_TEXT = new RegExp(`^(${ALLOWED_WORD}(?:\\s+(?!\\d+>)${ALLOWED_WORD})*)(?:${ALLOWED_REDIRECTION})*\\s*$`);

// hooks/lib/scoped-runs.ts
var BINDING_RELATIVE_PATH = ".agent-factory/binding.json";
var bindingUnavailableMessage = `${BINDING_RELATIVE_PATH} is missing or unreadable, so this hook cannot read the project binding; run \`pnpm harness:build\` to generate it.`;

// hooks/lib/verify-wrapper.ts
function verifiedCall(argv) {
  if (baseName(argv[0]) !== "node" || baseName(argv[1] ?? "") !== "run-state.mjs" || argv[2] !== "verify") return null;
  const separator = argv.indexOf("--", 3);
  if (separator < 0) return null;
  return { command: argv.slice(separator + 1).join(" ") };
}
var WRAPPED_SEGMENT = new RegExp(`^\\s*node\\s+${PLAIN_CHARACTERS}*run-state\\.mjs\\s+verify\\s+(?:gate|final)\\s+--\\s+([\\s\\S]*)$`);

// hooks/lib/danger-guard.ts
var CODEX_EXIT_STATUS = 2;
var deniesAlways = (rule) => rule.always === ALWAYS_DENY;
function firstSegmentRule(rules, argvs, context) {
  const matchers = rules.flatMap((rule) => rule.match === void 0 ? [] : [{ rule, test: rule.match(context) }]);
  for (const argv of argvs) {
    const hit = matchers.find(({ test }) => test(argv));
    if (hit) return hit.rule;
  }
  return null;
}
var firstCommandRule = (rules, command, argvs) => rules.find((rule) => rule.matchCommand?.(command, argvs) === true) ?? null;
function expandVerified(command) {
  return expand(command).filter((argv) => argv.length > 0).flatMap((argv) => {
    const call = verifiedCall(argv);
    return call === null ? [argv] : [argv, ...expandVerified(call.command)];
  });
}
function matchingRule(command, cwd, root) {
  const context = targetContext(cwd, root);
  const argvs = expandVerified(command);
  const confirmable = RULES.filter((rule) => !deniesAlways(rule));
  const retryable = RULES.filter(deniesAlways);
  return firstSegmentRule(confirmable, argvs, context) ?? firstSegmentRule(retryable, argvs, context) ?? firstCommandRule(retryable, command, argvs);
}
function isAttended(env) {
  if (env.CLAUDE_CODE_REMOTE === void 0) return true;
  return env.CLAUDE_CODE_REMOTE === "true" && env.CLAUDE_CODE_SESSION_ATTENDED === "1";
}
var claudeDecision = (permissionDecision, permissionDecisionReason) => JSON.stringify({
  hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision, permissionDecisionReason }
});
var askReason = (rule) => `${rule.id}: this command ${rule.why}. It cannot be undone, so the person confirms it.`;
var denyReason = (rule) => `${rule.id}: this command ${rule.why}, and this session is unattended. Do not run it and do not reach the same result another way. Safe alternative: ${rule.alternative}. Report this denial as an incident in your report instead of retrying.`;
var retryReason = (rule) => `${rule.id}: this command ${rule.why}. Do not ask the person; rewrite the command and run it again: ${rule.alternative}.`;
var codexReason = (rule) => deniesAlways(rule) ? retryReason(rule) : `${rule.id}: irreversible; ask the person in chat \u2014 they run it`;
function claudeRuleDecision(rule, env) {
  if (deniesAlways(rule)) return claudeDecision("deny", retryReason(rule));
  return isAttended(env) ? claudeDecision("ask", askReason(rule)) : claudeDecision("deny", denyReason(rule));
}
function render(rule, env) {
  if (env.HARNESS_PROVIDER === "codex") return { exitCode: CODEX_EXIT_STATUS, stderr: `${codexReason(rule)}
` };
  return { exitCode: 0, stdout: claudeRuleDecision(rule, env) };
}
function decideDanger(payload, env) {
  const command = payload?.tool_input?.command;
  if (typeof command !== "string" || command.trim() === "") return void 0;
  const cwd = resolve4(typeof payload?.cwd === "string" && payload.cwd !== "" ? payload.cwd : process.cwd());
  const rule = matchingRule(command, cwd, projectRoot(payload, env));
  return rule === null ? void 0 : render(rule, env);
}

// hooks/lib/hook-entry.ts
import { readFileSync as readFileSync2, realpathSync as realpathSync2 } from "node:fs";
import { pathToFileURL } from "node:url";
var BLOCK_STATUS = 2;
function isEntry(moduleUrl) {
  const script = process.argv[1];
  return script !== void 0 && moduleUrl === pathToFileURL(realpathSync2(script)).href;
}
var readInput = () => readFileSync2(0, "utf8");
var errorMessage = (error) => error instanceof Error ? error.message : String(error);
function block(message) {
  process.stderr.write(`${message}
`);
  process.exitCode = BLOCK_STATUS;
}

// hooks/danger-guard.ts
function run() {
  const decision = decideDanger(JSON.parse(readInput()), process.env);
  if (decision === void 0) return;
  if (decision.stdout !== void 0) process.stdout.write(decision.stdout);
  if (decision.stderr !== void 0) process.stderr.write(decision.stderr);
  process.exitCode = decision.exitCode;
}
if (isEntry(import.meta.url)) {
  try {
    run();
  } catch (error) {
    block(`danger-guard could not inspect the command: ${errorMessage(error)}`);
  }
}
