import { createRequire as createRuntimeRequire } from 'node:module';
const require = createRuntimeRequire(import.meta.url);

// scripts/project-root.mjs
import { execFileSync } from "node:child_process";
function gitTopLevel(cwd) {
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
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
  projectRoot,
  resolveProjectRoot
};
