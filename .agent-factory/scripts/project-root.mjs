import { createRequire as createRuntimeRequire } from 'node:module';
const require = createRuntimeRequire(import.meta.url);

// scripts/project-root.mjs
import { execFileSync } from "node:child_process";
var GIT_ROOT_TIMEOUT_MS = 2e3;
function gitTopLevel(cwd) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd,
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: GIT_ROOT_TIMEOUT_MS
    }).trim();
  } catch {
    return "";
  }
}
function resolveProjectRoot({ cwd = process.cwd(), env = process.env } = {}) {
  const topLevel = gitTopLevel(cwd);
  if (topLevel !== "") return topLevel;
  const projectDir = env.CLAUDE_PROJECT_DIR;
  if (typeof projectDir === "string" && projectDir !== "") return projectDir;
  throw new Error(`cannot resolve the project root: ${cwd} is not inside a git work tree and CLAUDE_PROJECT_DIR is not set`);
}
var cachedRoot = null;
function projectRoot() {
  if (cachedRoot === null) cachedRoot = resolveProjectRoot();
  return cachedRoot;
}
export {
  gitTopLevel,
  projectRoot,
  resolveProjectRoot
};
