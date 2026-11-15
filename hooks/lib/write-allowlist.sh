#!/bin/bash
# harness/hooks/lib/write-allowlist.sh
# Shared command parser and write allow-list for the write-fence hooks.
# Sourced, never executed. Used by block-non-docs-writes.sh (curator) and
# block-non-progress-writes.sh (revert-planner). Before calling
# run_write_allowlist_hook, the hook sets REPO_ROOT, WRITE_FENCE_ROLE,
# ALLOWED_TARGET, WRITABLE_SCOPE, DENY_SCOPE and DENY_GUIDANCE.
# Every write target of a Bash command (redirects, tee, cp destinations, mv,
# sed -i, rm, touch, mkdir, apply_patch headers) and of a Codex apply_patch
# payload must match ALLOWED_TARGET (relative, with an optional "./", or under
# this repository's absolute root), with no ".." segment, no glob or expansion
# characters and no git-metadata shape (HEAD, config, objects/, refs/, .git/
# and the like). Each target is also resolved through its deepest existing
# ancestor, symbolic links included, and must still match once resolved.
# The writers accept only an allow-list of short options, and cp never copies
# recursively. Only an allow-list of command names runs: the role's read
# commands, the parsed writers, read-only git and graphify, and the graph
# unpack and pinned install commands of the binding (graph.unpack,
# graph.install, graph.install_fallback). Directory changes, every
# other command, unknown wrapper or compound-command keyword are denied.
# Fail-safe: a write whose target cannot be parsed or resolved is denied, and
# so is a missing jq or an empty WRITE_FENCE_ROLE or ALLOWED_TARGET. An option through which an allow-listed
# word would run another program (env options, git global options and
# --ext-diff/--textconv, rg --pre/-z, sort --compress-program, sed e/w,
# printf -v) is denied, and so is every environment assignment. So are line
# continuations, heredoc delimiters that are not a plain (optionally fully
# quoted) word, and parameter expansions that are indirect (${!x}), transform
# (${x@P}), assign (${x=y}, ${x:=y}) or subscript (${x[i]}). Any ASCII control
# character other than newline and tab in the command, or in an apply_patch
# line that is not file content, is denied before anything is parsed.

source "$(dirname "${BASH_SOURCE[0]}")/project-binding.sh" || exit 2

HAS_CONTROL_CHARACTER='any(explode[]; . < 9 or (. > 10 and . < 32) or . == 127)'
PATCH_LINE_DEFINITIONS='
def patch_whitespace: "[\\s\\x{00a0}\\x{0085}\\x{1680}\\x{2000}-\\x{200a}\\x{2028}\\x{2029}\\x{202f}\\x{205f}\\x{3000}\\x{feff}]";
def codex_trimmed: sub("^" + patch_whitespace + "+"; "") | sub(patch_whitespace + "+$"; "");
def looks_like_patch_header: codex_trimmed | startswith("***");
def is_patch_content: test("^[-+ ]") and (looks_like_patch_header | not);
'
PATCH_NON_CONTENT_LINES="$PATCH_LINE_DEFINITIONS"'[(.tool_input.patch // "") | split("\n")[] | select(is_patch_content | not)] | join("\n")'
PATCH_TARGET_HEADER='^\*\*\* (Add File|Update File|Delete File|Move to): '
PATCH_HEADER_VERDICTS='
split("\n")[]
| select(looks_like_patch_header)
| . as $line
| codex_trimmed as $header
| if ($line | startswith("***") | not) then "deny:a patch header the " + $role + " hook cannot verify: " + $header
  elif ($header | IN("*** Begin Patch", "*** End Patch", "*** End of File")) then empty
  elif ($header | test($target_header)) then "target:" + ($header | sub($target_header; ""))
  else "deny:a patch header the " + $role + " hook cannot verify: " + $header
  end'

PARENT_SEGMENT='(^|/)\.\.(/|$)'
GIT_METADATA_FILE='(^|/)(HEAD|config|packed-refs|index|commondir|gitdir)/*$'
GIT_METADATA_DIRECTORY='(^|/)(objects|refs|hooks|info|worktrees|\.git)(/|$)'
HEREDOC_OPERATOR=$'^[ \t]*[^ \t\n;&|<>()]+'
HEREDOC_DELIMITER='^[A-Za-z_][A-Za-z0-9_]*$'
PARAMETER_NAME='^#?([A-Za-z_][A-Za-z0-9_]*|[0-9]+|[-@*#?$0])'
LINE_CONTINUATION=$'\\\n'
WRITE_REDIRECT='^(.*[^0-9<>])?[0-9]*(>>|>|<>)[[:space:]]*([^[:space:]<>]*)(.*)$'
READ_REDIRECT='[0-9]*<+[[:space:]]*[^[:space:]<>]*'
SED_WRITING_SCRIPT='(^|[^A-Za-z0-9])[0-9gpiImM]*[ewW]([^A-Za-z0-9]|$)'
SED_FLAG_LONG_OPTIONS=' --quiet --silent --debug --posix --regexp-extended --separate --sandbox --unbuffered --null-data --zero-terminated --follow-symlinks --binary --help --version '
SED_FLAG_SHORT_OPTIONS='nrEsuzb'
GIT_SAFE_GLOBAL_OPTIONS=' --no-pager -P --no-optional-locks --literal-pathspecs --no-replace-objects '
GIT_PROGRAM_OPTIONS=' ext-diff textconv open-files-in-pager exec-path config-env '
RG_PROGRAM_OPTIONS=' --pre --pre-glob --search-zip --hostname-bin '
RG_VALUE_SHORT_OPTIONS='ABCEMTdefgjmrt'
SORT_PROGRAM_OPTIONS=' compress-program '
READER_OUTPUT_OPTIONS=' output '
SORT_VALUE_SHORT_OPTIONS='ktST'
UNIQ_VALUE_SHORT_OPTIONS='fsw'
UNIQ_VALUE_LONG_OPTIONS=' skip-fields skip-chars check-chars '

PLAIN_READERS=' cat rg grep ls head tail wc diff jq echo printf true : '
NO_OP_WORDS=' [ [[ test } '
DIRECTORY_CHANGERS=' cd pushd popd '
OPERAND_WRITERS=' rm mkdir touch tee mv '
DESTINATION_WRITERS=' cp '
TEE_SHORT_OPTIONS='a'
CP_SHORT_OPTIONS='pfnv'
MAX_SYMLINK_HOPS=40
MV_SHORT_OPTIONS='fnv'
RM_SHORT_OPTIONS='frRv'
MKDIR_SHORT_OPTIONS='pv'
TOUCH_SHORT_OPTIONS=''
WRAPPERS=' env nohup time command exec nice builtin stdbuf timeout '
GIT_READ_SUBCOMMANDS=' status diff log show ls-files grep blame rev-parse describe cat-file ls-tree shortlog rev-list merge-base name-rev '
GRAPH_COMMANDS=""
GRAPH_COMMANDS_READ=""
GRAPHIFY_READ_SUBCOMMANDS=' explain path query help --help -h --version '

HEREDOC_BODIES=""
MASKED=""
STATEMENT_WITHOUT_REDIRECTS=""

deny() {
  cat >&2 <<EOF
Blocked: ${DENY_SCOPE}

Rejected: ${1}

${DENY_GUIDANCE}
EOF
  exit 2
}

in_list() {
  [[ "$2" == *" $1 "* ]]
}

ensure_allowed_target() {
  local target="$1"
  case "$target" in
    /dev/null | /dev/stdout | /dev/stderr) return 0 ;;
    '') deny "a write with no parsable target" ;;
    *'$'* | *'`'* | *'*'* | *'?'* | *'['* | *']'* | *'{'* | *'}'* | *'~'* | *'\'*) deny "$target" ;;
  esac
  [[ "$target" =~ $PARENT_SEGMENT ]] && deny "$target"
  target=$(repository_relative "$target")
  [[ "$target" =~ $ALLOWED_TARGET ]] || deny "$1"
  ensure_not_git_metadata_shape "$1"
  ensure_resolved_target_allowed "$target" "$1"
}

ensure_resolved_target_allowed() {
  resolve_physical_path "$1" || deny "a target whose links cannot be resolved: $2"
  local resolved="${PHYSICAL_PATH#"$REPO_ROOT"/}"
  [ "$resolved" != "$PHYSICAL_PATH" ] && ! [[ "$resolved" =~ $PARENT_SEGMENT ]] \
    && [[ "$resolved" =~ $ALLOWED_TARGET ]] \
    || deny "a target that resolves outside the ${WRITABLE_SCOPE}: $2"
  ensure_not_git_metadata_shape "$resolved"
}

without_trailing_slashes() {
  local path="$1"
  while [ "${#path}" -gt 1 ] && [ "${path%/}" != "$path" ]; do
    path="${path%/}"
  done
  printf '%s' "$path"
}

resolve_physical_path() {
  local path="$1" remainder="" hops=0 link directory
  [ "${path#/}" != "$path" ] || path="$REPO_ROOT/$path"
  while :; do
    path=$(without_trailing_slashes "$path")
    if [ -L "$path" ]; then
      hops=$((hops + 1))
      [ "$hops" -le "$MAX_SYMLINK_HOPS" ] || return 1
      link=$(readlink "$path") || return 1
      [ "${link#/}" != "$link" ] || link="${path%/*}/$link"
      path="$link"
    elif [ -d "$path" ]; then
      directory=$(cd -P "$path" 2>/dev/null && pwd -P) || return 1
      PHYSICAL_PATH="${directory%/}$remainder"
      return 0
    elif [ -e "$path" ]; then
      directory=$(cd -P "${path%/*}/" 2>/dev/null && pwd -P) || return 1
      PHYSICAL_PATH="${directory%/}/${path##*/}$remainder"
      return 0
    elif [ -z "$path" ] || [ "$path" = "/" ]; then
      return 1
    else
      remainder="/${path##*/}$remainder"
      path="${path%/*}"
      [ -n "$path" ] || path="/"
    fi
  done
}

repository_relative() {
  local path="${1#"$REPO_ROOT"/}"
  printf '%s' "${path#./}"
}

has_git_metadata_shape() {
  local path shaped=1
  path=$(repository_relative "$1")
  shopt -s nocasematch
  if [[ "$path" =~ $GIT_METADATA_FILE ]] || [[ "$path" =~ $GIT_METADATA_DIRECTORY ]]; then
    shaped=0
  fi
  shopt -u nocasematch
  return "$shaped"
}

ensure_not_git_metadata_shape() {
  has_git_metadata_shape "$1" && deny "a path shaped like git metadata: $1"
  return 0
}

ensure_patch_verdicts_allowed() {
  local verdict
  while IFS= read -r verdict; do
    case "$verdict" in
      '') ;;
      target:*) ensure_allowed_target "${verdict#target:}" ;;
      deny:*) deny "${verdict#deny:}" ;;
      *) deny "a patch the ${WRITE_FENCE_ROLE} hook cannot verify" ;;
    esac
  done <<< "$1"
}

has_patch_target() {
  [[ $'\n'"$1" == *$'\n'target:* ]]
}

patch_field_verdicts() {
  printf '%s' "$INPUT" | jq -r --arg target_header "$PATCH_TARGET_HEADER" --arg role "$WRITE_FENCE_ROLE" \
    "$PATCH_LINE_DEFINITIONS (.tool_input.patch // \"\") | $PATCH_HEADER_VERDICTS"
}

patch_text_verdicts() {
  printf '%s' "$1" | jq -Rrs --arg target_header "$PATCH_TARGET_HEADER" --arg role "$WRITE_FENCE_ROLE" \
    "$PATCH_LINE_DEFINITIONS . | $PATCH_HEADER_VERDICTS"
}

masked_quoted_char() {
  case "$1" in
    [A-Za-z0-9/._,:=+@%-]) MASKED_CHAR="$1" ;;
    '$' | '`')
      if [ "$2" = "double" ]; then MASKED_CHAR="$1"; else MASKED_CHAR="_"; fi
      ;;
    *) MASKED_CHAR="_" ;;
  esac
}

masked_escaped_char() {
  case "$1" in
    [A-Za-z0-9/._-]) MASKED_CHAR="$1" ;;
    *) MASKED_CHAR="_" ;;
  esac
}

starts_word() {
  case "${1: -1}" in
    '' | ' ' | $'\t' | $'\n' | ';' | '&' | '|' | '(') return 0 ;;
  esac
  return 1
}

PENDING_DELIMITERS=()
PENDING_QUOTED=()
PENDING_DASH=()

parse_heredoc_operator() {
  local rest="$1" dash=0
  if [ "${rest:0:1}" = "-" ]; then
    dash=1
    rest="${rest:1}"
  fi
  [[ "$rest" =~ $HEREDOC_OPERATOR ]] || deny "an unparsable heredoc"
  local operator="${BASH_REMATCH[0]}"
  local word="${operator#"${operator%%[![:space:]]*}"}" delimiter quoted=1
  case "$word" in
    \'?*\' | \"?*\") delimiter="${word:1:${#word}-2}" ;;
    *) delimiter="$word"; quoted=0 ;;
  esac
  [[ "$delimiter" =~ $HEREDOC_DELIMITER ]] || deny "a heredoc delimiter that is not a plain word: $word"
  PENDING_DELIMITERS+=("$delimiter")
  PENDING_QUOTED+=("$quoted")
  PENDING_DASH+=("$dash")
  HEREDOC_OPERATOR_LENGTH=$((2 + dash + ${#operator}))
}

ensure_safe_parameter_expansion() {
  local expansion="$1"
  [ "${expansion:0:1}" = "!" ] && deny "an indirect parameter expansion"
  [[ "$expansion" =~ $PARAMETER_NAME ]] || deny "an unparsable parameter expansion"
  case "${expansion:${#BASH_REMATCH[0]}:2}" in
    '@'* | '='* | ':=' | '['*) deny "a parameter expansion that transforms, assigns or subscripts a variable" ;;
  esac
  return 0
}

ensure_safe_parameter_expansions() {
  local rest="$1"
  while [[ "$rest" == *'${'* ]]; do
    rest="${rest#*'${'}"
    ensure_safe_parameter_expansion "$rest"
  done
}

append_heredoc_body() {
  if [ "$2" = "0" ]; then
    case "$1" in
      *'$('* | *'`'*) deny "a command substitution inside a heredoc" ;;
      *"$LINE_CONTINUATION"*) deny "a line continuation inside a heredoc" ;;
    esac
    ensure_safe_parameter_expansions "$1"
  fi
  HEREDOC_BODIES+="$1"$'\n'
}

consume_heredoc_bodies() {
  local remainder="$1" index line terminator body found
  for index in "${!PENDING_DELIMITERS[@]}"; do
    body=""
    found=0
    while [ -n "$remainder" ]; do
      if [[ "$remainder" == *$'\n'* ]]; then
        line="${remainder%%$'\n'*}"
        remainder="${remainder#*$'\n'}"
      else
        line="$remainder"
        remainder=""
      fi
      terminator="$line"
      if [ "${PENDING_DASH[index]}" = "1" ]; then
        terminator="${terminator#"${terminator%%[!$'\t']*}"}"
      fi
      if [ "$terminator" = "${PENDING_DELIMITERS[index]}" ]; then
        found=1
        break
      fi
      body+="$line"$'\n'
    done
    [ "$found" = "1" ] || deny "an unterminated heredoc"
    append_heredoc_body "$body" "${PENDING_QUOTED[index]}"
  done
  PENDING_DELIMITERS=()
  PENDING_QUOTED=()
  PENDING_DASH=()
  REMAINING_TEXT="$remainder"
}

# Rewrites the command so that only real shell syntax survives: quote marks
# are dropped, operator and blank characters inside quotes or after a
# backslash become "_" (except "$(", "$((" and "`" inside double quotes, which
# still expand there and so stay visible to the substitution guard), comments
# are dropped, and heredoc bodies are cut out
# (kept in HEREDOC_BODIES). An unterminated quote or heredoc is denied.
mask_command() {
  local text="$1" out="" state="none" i=0 char
  while [ "$i" -lt "${#text}" ]; do
    char="${text:i:1}"
    if [ "$state" != "single" ]; then
      [ "${text:i:2}" = "$LINE_CONTINUATION" ] && deny "a line continuation, which the ${WRITE_FENCE_ROLE} never needs"
      [ "${text:i:2}" = '${' ] && ensure_safe_parameter_expansion "${text:i+2}"
    fi
    case "$state" in
      single)
        if [ "$char" = "'" ]; then
          state="none"
        else
          masked_quoted_char "$char" single
          out+="$MASKED_CHAR"
        fi
        ;;
      double)
        if [ "$char" = '"' ]; then
          state="none"
        elif [ "$char" = '\' ]; then
          out+="_"
          i=$((i + 1))
        elif [ "${text:i:2}" = '$(' ]; then
          out+='$('
          i=$((i + 1))
        else
          masked_quoted_char "$char" double
          out+="$MASKED_CHAR"
        fi
        ;;
      none)
        if [ "$char" = "'" ]; then
          state="single"
        elif [ "$char" = '"' ]; then
          state="double"
        elif [ "$char" = '\' ]; then
          masked_escaped_char "${text:i+1:1}"
          out+="$MASKED_CHAR"
          i=$((i + 1))
        elif [ "$char" = "#" ] && starts_word "$out"; then
          while [ "$i" -lt "${#text}" ] && [ "${text:i+1:1}" != $'\n' ]; do
            i=$((i + 1))
          done
        elif [ "${text:i:3}" = "<<<" ]; then
          out+="<<<"
          i=$((i + 2))
        elif [ "${text:i:2}" = "<<" ]; then
          parse_heredoc_operator "${text:i+2}"
          out+=" <<HEREDOC "
          i=$((i + HEREDOC_OPERATOR_LENGTH))
          continue
        elif [ "$char" = $'\n' ] && [ "${#PENDING_DELIMITERS[@]}" -gt 0 ]; then
          consume_heredoc_bodies "${text:i+1}"
          out+=$'\n'
          text="$REMAINING_TEXT"
          i=0
          continue
        else
          out+="$char"
        fi
        ;;
    esac
    i=$((i + 1))
  done
  [ "$state" = "none" ] || deny "an unterminated quote"
  [ "${#PENDING_DELIMITERS[@]}" -eq 0 ] || deny "an unterminated heredoc"
  MASKED="$out"
}

normalize_redirects() {
  printf '%s' "$1" | sed -E \
    -e 's/[0-9]*[<>]&[0-9]+-?/ /g' \
    -e 's/[0-9]*[<>]&-/ /g' \
    -e 's/&>>/ >> /g' \
    -e 's/&>/ > /g' \
    -e 's/>&/ > /g' \
    -e 's/>\|/>/g'
}

split_statements() {
  printf '%s\n' "$1" | sed -E 's/(&&|\|\||\|&|;;|[;&|])/\n/g'
}

check_redirects() {
  local statement="$1" target
  while [[ "$statement" =~ $WRITE_REDIRECT ]]; do
    target="${BASH_REMATCH[3]}"
    statement="${BASH_REMATCH[1]} ${BASH_REMATCH[4]}"
    ensure_allowed_target "$target"
  done
  STATEMENT_WITHOUT_REDIRECTS=$(printf '%s' "$statement" | sed -E "s/$READ_REDIRECT/ /g")
}

writer_short_options() {
  case "$1" in
    tee) WRITER_OPTIONS="$TEE_SHORT_OPTIONS" ;;
    cp) WRITER_OPTIONS="$CP_SHORT_OPTIONS" ;;
    mv) WRITER_OPTIONS="$MV_SHORT_OPTIONS" ;;
    rm) WRITER_OPTIONS="$RM_SHORT_OPTIONS" ;;
    mkdir) WRITER_OPTIONS="$MKDIR_SHORT_OPTIONS" ;;
    touch) WRITER_OPTIONS="$TOUCH_SHORT_OPTIONS" ;;
    *) deny "a writer outside the ${WRITE_FENCE_ROLE}'s allow-list: $1" ;;
  esac
}

ensure_writer_option_allowed() {
  local name="$1" option="$2" cluster index
  [[ "$option" == --* ]] && deny "$name $option"
  cluster="${option#-}"
  for ((index = 0; index < ${#cluster}; index++)); do
    [[ "$WRITER_OPTIONS" == *"${cluster:index:1}"* ]] || deny "$name $option"
  done
}

collect_writer_operands() {
  local name="$1" word
  shift
  writer_short_options "$name"
  WRITER_OPERANDS=()
  for word in "$@"; do
    if [[ "$word" == -?* ]]; then
      ensure_writer_option_allowed "$name" "$word"
    else
      WRITER_OPERANDS+=("$word")
    fi
  done
}

check_operand_writer() {
  local name="$1" word
  collect_writer_operands "$@"
  if [ "$name" != "tee" ] && [ "${#WRITER_OPERANDS[@]}" -eq 0 ]; then
    deny "$name with no parsable target"
  fi
  for word in "${WRITER_OPERANDS[@]}"; do
    ensure_allowed_target "$word"
  done
  return 0
}

check_destination_writer() {
  local name="$1" word
  collect_writer_operands "$@"
  [ "${#WRITER_OPERANDS[@]}" -ge 2 ] || deny "$name with no parsable source and destination"
  for word in "${WRITER_OPERANDS[@]}"; do
    ensure_not_git_metadata_shape "$word"
  done
  ensure_allowed_target "${WRITER_OPERANDS[${#WRITER_OPERANDS[@]}-1]}"
}

read_sed_short_options() {
  local cluster="${1#-}" index char
  for ((index = 0; index < ${#cluster}; index++)); do
    char="${cluster:index:1}"
    [[ "$SED_FLAG_SHORT_OPTIONS" == *"$char"* ]] && continue
    case "$char" in
      i) in_place=1; return ;;
      l) [ "$index" -eq $((${#cluster} - 1)) ] && expect_value=1; return ;;
      e)
        has_script_flag=1
        if [ "$index" -eq $((${#cluster} - 1)) ]; then
          expect_script=1
        else
          scripts+=("${cluster:index+1}")
        fi
        return
        ;;
      f) deny "sed with a script file" ;;
      *) deny "sed -$char" ;;
    esac
  done
}

check_sed() {
  local in_place=0 has_script_flag=0 expect_script=0 expect_value=0 options_ended=0 word
  local -a scripts=() operands=()
  for word in "$@"; do
    if [ "$expect_script" = "1" ]; then
      scripts+=("$word")
      expect_script=0
      continue
    fi
    if [ "$expect_value" = "1" ]; then
      expect_value=0
      continue
    fi
    if [ "$options_ended" = "1" ]; then
      operands+=("$word")
      continue
    fi
    case "$word" in
      --) options_ended=1; continue ;;
      --expression) has_script_flag=1; expect_script=1; continue ;;
      --expression=*) has_script_flag=1; scripts+=("${word#--expression=}"); continue ;;
      --in-place | --in-place=*) in_place=1; continue ;;
      --line-length) expect_value=1; continue ;;
      --line-length=*) continue ;;
      --?*)
        in_list "$word" "$SED_FLAG_LONG_OPTIONS" || deny "sed $word"
        continue
        ;;
      -?*) read_sed_short_options "$word"; continue ;;
    esac
    operands+=("$word")
  done
  [ "$expect_script" = "1" ] && deny "sed -e with no script"
  if [ "$has_script_flag" = "0" ] && [ "${#operands[@]}" -ge 1 ]; then
    scripts+=("${operands[0]}")
    operands=("${operands[@]:1}")
  fi
  local script
  for script in "${scripts[@]}"; do
    [[ "$script" =~ $SED_WRITING_SCRIPT ]] && deny "sed with a w/W/e command"
  done
  [ "$in_place" = "1" ] || return 0
  [ "${#operands[@]}" -ge 1 ] || deny "sed -i with no parsable target"
  for word in "${operands[@]}"; do
    ensure_allowed_target "$word"
  done
}

is_program_option() {
  local name="${1#--}" program_option
  name="${name%%=*}"
  [ -n "$name" ] || return 1
  for program_option in $2; do
    [[ "$program_option" == "$name"* ]] && return 0
  done
  return 1
}

check_git() {
  local -a words=("$@")
  local index=0 word
  while [ "$index" -lt "${#words[@]}" ] && [[ "${words[index]}" == -* ]]; do
    in_list "${words[index]}" "$GIT_SAFE_GLOBAL_OPTIONS" || deny "git global option ${words[index]}"
    index=$((index + 1))
  done
  local subcommand="${words[index]}"
  in_list "$subcommand" "$GIT_READ_SUBCOMMANDS" || deny "git $subcommand"
  for word in "${words[@]:index+1}"; do
    case "$word" in
      --output* | -O*) deny "git $subcommand $word" ;;
      --text) ;;
      --?*) is_program_option "$word" "$GIT_PROGRAM_OPTIONS" && deny "git $subcommand $word" ;;
    esac
  done
  return 0
}

short_options_include() {
  local cluster="${1#-}" index char
  for ((index = 0; index < ${#cluster}; index++)); do
    char="${cluster:index:1}"
    [ "$char" = "$2" ] && return 0
    [[ "$3" == *"$char"* ]] && return 1
  done
  return 1
}

check_rg() {
  local word
  for word in "$@"; do
    case "$word" in
      --) ;;
      --?*) in_list "${word%%=*}" "$RG_PROGRAM_OPTIONS" && deny "rg $word" ;;
      -?*) short_options_include "$word" z "$RG_VALUE_SHORT_OPTIONS" && deny "rg $word" ;;
    esac
  done
  return 0
}

check_printf() {
  [[ "$1" == -v* ]] && deny "printf -v"
  return 0
}

check_reader() {
  local name="$1"
  shift
  case "$name" in
    rg) check_rg "$@" ;;
    printf) check_printf "$@" ;;
  esac
  return 0
}

read_declared_graph_commands() {
  [ -z "$GRAPH_COMMANDS_READ" ] || return 0
  GRAPH_COMMANDS=$(binding_values "$REPO_ROOT" graph.unpack graph.install graph.install_fallback 2>/dev/null)
  GRAPH_COMMANDS_READ=1
}

masked_word() {
  local word="$1" quote="" out="" i
  case "$word" in
    \'*\') quote=single ;;
    \"*\") quote=double ;;
  esac
  [ -n "$quote" ] || { printf '%s' "$word"; return; }
  for ((i = 1; i < ${#word} - 1; i++)); do
    masked_quoted_char "${word:i:1}" "$quote"
    out+="$MASKED_CHAR"
  done
  printf '%s' "$out"
}

holds_quoted_literal() {
  local literal="${1:1:${#1}-2}" escaped pattern
  escaped=$(printf '%s' "$literal" | sed 's/[][\.*^$+?(){}|]/\\&/g')
  pattern="(^|[[:space:]])('${escaped}'|\"${escaped}\")([[:space:]]|\$)"
  [[ "$CMD" =~ $pattern ]]
}

matches_declared_command() {
  local -a declared
  read -ra declared <<< "$1"
  shift
  [ "${#declared[@]}" -eq "$#" ] || return 1
  local index=0 word
  for word in "$@"; do
    [ "$(masked_word "${declared[index]}")" = "$word" ] || return 1
    case "${declared[index]}" in
      \'*\' | \"*\") holds_quoted_literal "${declared[index]}" || return 1 ;;
    esac
    index=$((index + 1))
  done
}

is_declared_graph_command() {
  read_declared_graph_commands
  local command
  while IFS= read -r command; do
    [ -n "$command" ] || continue
    matches_declared_command "$command" "$@" && return 0
  done <<< "$GRAPH_COMMANDS"
  return 1
}

check_pnpm() {
  is_declared_graph_command pnpm "$@" && return
  [ "$1" = "run" ] && is_declared_graph_command pnpm "${@:2}" && return
  deny "pnpm $*"
}

check_uv() {
  is_declared_graph_command uv "$@" && return
  deny "uv $*"
}

check_pip() {
  is_declared_graph_command pip "$@" && return
  deny "pip $*"
}

check_graphify() {
  in_list "$1" "$GRAPHIFY_READ_SUBCOMMANDS" || deny "graphify $1"
}

check_find() {
  local word
  for word in "$@"; do
    case "$word" in
      -delete | -exec | -execdir | -ok | -okdir | -fprint | -fprint0 | -fprintf | -fls) deny "find $word" ;;
    esac
  done
}

xargs_option_takes_value() {
  case "$1" in
    -n | -L | -P | -I | -d | -E | -s | -a | --max-args | --max-lines | --max-procs | --delimiter | --eof | --max-chars | --arg-file | --process-slot-var) return 0 ;;
  esac
  return 1
}

check_xargs() {
  local -a words=("$@")
  local index=0
  while [ "$index" -lt "${#words[@]}" ]; do
    case "${words[index]}" in
      -*)
        if xargs_option_takes_value "${words[index]}"; then
          index=$((index + 2))
        else
          index=$((index + 1))
        fi
        ;;
      *) break ;;
    esac
  done
  [ "$index" -lt "${#words[@]}" ] || return 0
  in_list "${words[index]}" "$PLAIN_READERS" || deny "xargs ${words[index]}"
  [ "${words[index]}" = "rg" ] && deny "xargs rg, whose options arrive on stdin"
  check_reader "${words[@]:index}"
}

ensure_no_reader_output() {
  local name="$1" option="$2" value_options="$3"
  case "$option" in
    --?*) is_program_option "$option" "$READER_OUTPUT_OPTIONS" && deny "$name $option" ;;
    -?*) short_options_include "$option" o "$value_options" && deny "$name $option" ;;
  esac
  return 0
}

check_sort() {
  local word
  for word in "$@"; do
    ensure_no_reader_output sort "$word" "$SORT_VALUE_SHORT_OPTIONS"
    case "$word" in
      --?*) is_program_option "$word" "$SORT_PROGRAM_OPTIONS" && deny "sort $word" ;;
    esac
  done
  return 0
}

uniq_short_option_expects_value() {
  local cluster="${1#-}" index char
  for ((index = 0; index < ${#cluster}; index++)); do
    char="${cluster:index:1}"
    if [[ "$UNIQ_VALUE_SHORT_OPTIONS" == *"$char"* ]]; then
      [ "$index" -eq $((${#cluster} - 1)) ]
      return
    fi
  done
  return 1
}

uniq_option_expects_value() {
  case "$1" in
    --*=*) return 1 ;;
    --?*) is_program_option "$1" "$UNIQ_VALUE_LONG_OPTIONS" ;;
    -?*) uniq_short_option_expects_value "$1" ;;
    *) return 1 ;;
  esac
}

check_uniq() {
  local -a operands=()
  local expect_value=0 options_ended=0 word
  for word in "$@"; do
    if [ "$expect_value" = "1" ]; then
      expect_value=0
      continue
    fi
    if [ "$options_ended" = "0" ] && [[ "$word" == -?* ]]; then
      [ "$word" = "--" ] && { options_ended=1; continue; }
      ensure_no_reader_output uniq "$word" "$UNIQ_VALUE_SHORT_OPTIONS"
      uniq_option_expects_value "$word" && expect_value=1
      continue
    fi
    operands+=("$word")
  done
  [ "${#operands[@]}" -ge 2 ] && deny "uniq with an output file: ${operands[1]}"
  return 0
}

check_apply_patch() {
  local verdicts
  verdicts=$(patch_text_verdicts "$HEREDOC_BODIES") || deny "a patch the ${WRITE_FENCE_ROLE} hook cannot parse"
  ensure_patch_verdicts_allowed "$verdicts"
  has_patch_target "$verdicts" || deny "apply_patch with no parsable target"
}

is_denied_wrapper_option() {
  case "$1:$2" in
    time:-p) return 1 ;;
    env:* | time:*) return 0 ;;
  esac
  return 1
}

wrapper_option_takes_value() {
  case "$1:$2" in
    nice:-n | nice:--adjustment) return 0 ;;
    timeout:-s | timeout:--signal | timeout:-k | timeout:--kill-after) return 0 ;;
    stdbuf:-i | stdbuf:-o | stdbuf:-e) return 0 ;;
    exec:-a) return 0 ;;
  esac
  return 1
}

is_command_lookup() {
  [ "$1" = "command" ] && [[ "$2" =~ ^-[pvV]*[vV][pvV]*$ ]]
}

strip_wrappers() {
  local -a words=("$@")
  local word wrapper
  while [ "${#words[@]}" -gt 0 ]; do
    word="${words[0]}"
    while [[ "$word" == [\(\{\!]* ]]; do
      word="${word:1}"
    done
    if [ -z "$word" ]; then
      words=("${words[@]:1}")
      continue
    fi
    words[0]="$word"
    if [[ "$word" =~ ^[A-Za-z_][A-Za-z0-9_]*= ]]; then
      deny "an environment assignment, which can point a reader at another program: ${word%%=*}"
    fi
    in_list "$word" "$WRAPPERS" || break
    wrapper="$word"
    words=("${words[@]:1}")
    while [ "${#words[@]}" -gt 0 ] && [[ "${words[0]}" == -* ]]; do
      if is_command_lookup "$wrapper" "${words[0]}"; then
        WORDS=()
        return
      fi
      is_denied_wrapper_option "$wrapper" "${words[0]}" && deny "$wrapper ${words[0]}"
      if wrapper_option_takes_value "$wrapper" "${words[0]}"; then
        words=("${words[@]:2}")
      else
        words=("${words[@]:1}")
      fi
    done
    if [ "$wrapper" = "timeout" ] && [ "${#words[@]}" -gt 0 ]; then
      words=("${words[@]:1}")
    fi
  done
  WORDS=("${words[@]}")
}

check_statement() {
  local statement="$1"
  statement="${statement#"${statement%%[![:space:]]*}"}"
  [ -z "$statement" ] && return
  check_redirects "$statement"
  local -a words
  read -ra words <<< "$STATEMENT_WITHOUT_REDIRECTS"
  [ "${#words[@]}" -eq 0 ] && return
  strip_wrappers "${words[@]}"
  [ "${#WORDS[@]}" -eq 0 ] && return

  local name="${WORDS[0]}"
  in_list "$name" "$NO_OP_WORDS" && return
  case "$name" in
    *'$'* | *'*'* | *'?'* | *'['* | *'{'* | *'~'* | *'/'*) deny "a command name that is not a plain word: $name" ;;
  esac

  local -a args=("${WORDS[@]:1}")
  if in_list "$name" "$PLAIN_READERS"; then
    check_reader "$name" "${args[@]}"
  elif in_list "$name" "$DIRECTORY_CHANGERS"; then
    deny "a directory change, which the ${WRITE_FENCE_ROLE} never needs: $name"
  elif in_list "$name" "$OPERAND_WRITERS"; then
    check_operand_writer "$name" "${args[@]}"
  elif in_list "$name" "$DESTINATION_WRITERS"; then
    check_destination_writer "$name" "${args[@]}"
  else
    case "$name" in
      sed | gsed) check_sed "${args[@]}" ;;
      git) check_git "${args[@]}" ;;
      graphify) check_graphify "${args[@]}" ;;
      pnpm) check_pnpm "${args[@]}" ;;
      uv) check_uv "${args[@]}" ;;
      pip) check_pip "${args[@]}" ;;
      find) check_find "${args[@]}" ;;
      xargs) check_xargs "${args[@]}" ;;
      sort) check_sort "${args[@]}" ;;
      uniq) check_uniq "${args[@]}" ;;
      apply_patch | applypatch) check_apply_patch ;;
      *)
        is_declared_graph_command "$name" "${args[@]}" && return
        deny "a command outside the ${WRITE_FENCE_ROLE}'s allow-list: $name"
        ;;
    esac
  fi
}

check_command() {
  mask_command "$1"
  case "$MASKED" in
    *'$('* | *'`'* | *'<('* | *'>('* | *'()'*) deny "a command substitution, process substitution or function definition" ;;
  esac
  local statement
  while IFS= read -r statement; do
    check_statement "$statement"
  done < <(split_statements "$(normalize_redirects "$MASKED")")
}

run_write_allowlist_hook() {
  if ! command -v jq >/dev/null 2>&1; then
    echo "Blocked: jq is not available, so this hook cannot inspect the command. Install jq." >&2
    exit 2
  fi

  local required_variable
  for required_variable in WRITE_FENCE_ROLE ALLOWED_TARGET; do
    if [ -z "${!required_variable:-}" ]; then
      echo "Blocked: this write-fence hook is misconfigured: ${required_variable} is not set, so it cannot decide which writes to allow." >&2
      exit 2
    fi
  done

  INPUT=$(cat)

  CMD_HAS_CONTROL_CHARACTER=$(printf '%s' "$INPUT" | jq -r "(.tool_input.command // \"\") | $HAS_CONTROL_CHARACTER") || exit 2
  PATCH_HEADERS_HAVE_CONTROL_CHARACTER=$(printf '%s' "$INPUT" | jq -r "$PATCH_NON_CONTENT_LINES | $HAS_CONTROL_CHARACTER") || exit 2
  if [ "$CMD_HAS_CONTROL_CHARACTER" = "true" ] || [ "$PATCH_HEADERS_HAVE_CONTROL_CHARACTER" = "true" ]; then
    deny "a control character the ${WRITE_FENCE_ROLE} never needs"
  fi

  CMD=$(printf '%s' "$INPUT" | jq -r '.tool_input.command // empty') || exit 2
  PATCH_VERDICTS=$(patch_field_verdicts) || deny "a patch the ${WRITE_FENCE_ROLE} hook cannot parse"

  if [ -n "$CMD" ]; then
    check_command "$CMD"
  fi

  ensure_patch_verdicts_allowed "$PATCH_VERDICTS"

  exit 0
}
