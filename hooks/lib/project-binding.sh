BINDING_VALUES_SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/binding-values.mjs"

binding_values() {
  command -v node >/dev/null 2>&1 || return 1
  node "$BINDING_VALUES_SCRIPT" "$@"
}

code_roots_pattern() {
  local root roots line pattern=""
  root=$(project_root) || return 1
  roots=$(binding_values "$root" code.roots) || return 1
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    pattern+="${pattern:+|}$(printf '%s' "$line" | sed 's/[][\.*^$+?(){}|]/\\&/g')"
  done <<< "$roots"
  printf '%s' "$pattern"
}
