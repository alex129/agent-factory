import { createRequire as createRuntimeRequire } from 'node:module';
const require = createRuntimeRequire(import.meta.url);

// scripts/diff-size.mjs
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
var NUMSTAT_BINARY = "-";
var NUMSTAT_SEPARATOR = "	";
var NUL_BYTE = 0;
var LINE_FEED = 10;
var COMMAND_MAX_BUFFER = 256 * 1024 * 1024;
function runGit(cwd, args) {
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: COMMAND_MAX_BUFFER, stdio: ["ignore", "pipe", "pipe"] });
}
function numstatCount(cell) {
  return cell === NUMSTAT_BINARY ? 0 : Number(cell);
}
function numstatSize(output) {
  const rows = output.split("\n").filter((line) => line.trim() !== "").map((line) => line.split(NUMSTAT_SEPARATOR));
  return {
    files: rows.length,
    added: rows.reduce((sum, [added]) => sum + numstatCount(added), 0),
    removed: rows.reduce((sum, [, removed]) => sum + numstatCount(removed), 0)
  };
}
function lineCount(content) {
  if (content.length === 0 || content.includes(NUL_BYTE)) return 0;
  const feeds = content.filter((byte) => byte === LINE_FEED).length;
  return content.at(-1) === LINE_FEED ? feeds : feeds + 1;
}
function readableFileContent(path) {
  try {
    return statSync(path).isFile() ? readFileSync(path) : null;
  } catch {
    return null;
  }
}
function untrackedSize(cwd) {
  const contents = runGit(cwd, ["ls-files", "--others", "--exclude-standard", "-z"]).split("\0").filter((file) => file !== "").map((file) => readableFileContent(join(cwd, file))).filter((content) => content !== null);
  return { files: contents.length, added: contents.reduce((sum, content) => sum + lineCount(content), 0), removed: 0 };
}
function addSizes(left, right) {
  return { files: left.files + right.files, added: left.added + right.added, removed: left.removed + right.removed };
}
function branchDiffSize({ cwd, base }) {
  return numstatSize(runGit(cwd, ["diff", "--numstat", `${base}...HEAD`]));
}
function worktreeDiffSize({ cwd }) {
  return addSizes(numstatSize(runGit(cwd, ["diff", "--numstat", "HEAD"])), untrackedSize(cwd));
}
export {
  COMMAND_MAX_BUFFER,
  branchDiffSize,
  runGit,
  worktreeDiffSize
};
