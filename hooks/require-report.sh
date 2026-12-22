#!/usr/bin/env bash

INPUT=$(cat) || exit 0
command -v jq >/dev/null 2>&1 || exit 0

TOOL=$(printf '%s' "$INPUT" | jq -r '.tool_name // empty' 2>/dev/null) || exit 0
[ "$TOOL" = "SubagentHandback" ] || exit 0
AGENT_TYPE=$(printf '%s' "$INPUT" | jq -r '.agent_type // empty' 2>/dev/null)
[ "$AGENT_TYPE" != "Explore" ] || exit 0
MESSAGE=$(printf '%s' "$INPUT" | jq -r '.tool_input.message // empty' 2>/dev/null) || exit 0
BASE=$(printf '%s' "$INPUT" | jq -r '.cwd // empty' 2>/dev/null)
BASE="${BASE:-${CLAUDE_PROJECT_DIR:-$PWD}}"

HINT='escribe el informe con Write en la ruta de tu prompt, declara tu respuesta con el comando `Reply:` de tu fichero de lanzamiento (o, si no tienes ninguno, con `node .agent-factory/bin/run-state.mjs reply <informe> <palabra>`) y entrega solo el bloque de estado `<palabra> -> <ruta>`'

reject() {
  echo "$1; $HINT" >&2
  exit 2
}

FIRST_LINE=$(printf '%s\n' "$MESSAGE" | head -n 1)
REPLY_RE='^(done|blocked|intent|APPROVED|CHANGES_REQUESTED) -> (.+)$'
[[ "$FIRST_LINE" =~ $REPLY_RE ]] || reject "la primera línea del mensaje no es \`<palabra> -> <ruta>\`"
REPLY_PATH="${BASH_REMATCH[2]}"
case "$REPLY_PATH" in
  .agent-runs/*.md | */.agent-runs/*.md) ;;
  *) reject "la ruta $REPLY_PATH no es un informe bajo .agent-runs/ (.md)" ;;
esac

LINES=$(printf '%s\n' "${MESSAGE%$'\n'}" | wc -l)
[ "$LINES" -le 5 ] || reject "el mensaje tiene $LINES líneas (máximo 5)"

case "$REPLY_PATH" in
  /*) FULL="$REPLY_PATH" ;;
  *) FULL="$BASE/$REPLY_PATH" ;;
esac
[ -f "$FULL" ] || reject "el informe $REPLY_PATH no existe"
[ "$(head -n 1 "$FULL" 2>/dev/null)" != "Status: in progress" ] || reject "el informe $REPLY_PATH sigue en \`Status: in progress\`"

exit 0
