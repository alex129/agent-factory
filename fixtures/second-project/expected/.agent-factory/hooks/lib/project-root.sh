project_root() {
  local top
  top=$(git rev-parse --show-toplevel 2>/dev/null)
  if [ -n "$top" ]; then
    printf '%s' "$top"
    return 0
  fi
  if [ -n "${CLAUDE_PROJECT_DIR:-}" ]; then
    printf '%s' "$CLAUDE_PROJECT_DIR"
    return 0
  fi
  printf 'cannot resolve the project root: %s is not inside a git work tree and CLAUDE_PROJECT_DIR is not set\n' "$PWD" >&2
  return 1
}
