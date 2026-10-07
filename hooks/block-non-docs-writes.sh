#!/bin/bash
# harness/hooks/block-non-docs-writes.sh
# Curator-only (Design 11). The curator may write only under apps/<x>/docs/,
# packages/<x>/docs/ and openspec/progress/ (relative, with an optional "./",
# or under this repository's absolute root). Every write target of a Bash
# command (redirects, tee, cp/mv/ln/install destinations, sed -i, rm, touch,
# mkdir, truncate, dd of=, apply_patch headers) and of a Codex apply_patch
# payload must sit under one of those prefixes, with no ".." segment and no
# glob or expansion characters. Interpreters, mutating git subcommands and
# package-manager scripts are denied outright. Fail-safe: a write whose target
# cannot be parsed is denied, and so is a missing jq.

if ! command -v jq >/dev/null 2>&1; then
  echo "Blocked: jq is not available, so this hook cannot inspect the command. Install jq." >&2
  exit 2
fi

REPO_ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P) || exit 2

INPUT=$(cat)
CMD=$(printf '%s' "$INPUT" | jq -r '.tool_input.command // empty') || exit 2
PATCH=$(printf '%s' "$INPUT" | jq -r '.tool_input.patch // empty') || exit 2

ALLOWED_TARGET='^(apps/[A-Za-z0-9_-][A-Za-z0-9._-]*/docs/|packages/[A-Za-z0-9_-][A-Za-z0-9._-]*/docs/|openspec/progress/)[^[:space:]]+$'
PARENT_SEGMENT='(^|/)\.\.(/|$)'
PATCH_HEADER='^\*\*\*[[:space:]]+(Add File:|Update File:|Delete File:|Move to:)[[:space:]]*'
HEREDOC_DELIMITER='^([[:space:]]*)([\"'"'"']?)([A-Za-z0-9_.-]+)([\"'"'"']?)'
WRITE_REDIRECT='^(.*[^0-9<>]|)[0-9]*(>>|>|<>)[[:space:]]*([^[:space:]<>]*)(.*)$'
READ_REDIRECT='[0-9]*<+[[:space:]]*[^[:space:]<>]*'
SED_WRITING_SCRIPT='(^|[;{}/_])[wWe]([_/]|$)'

INTERPRETERS=' node nodejs python python2 python3 perl ruby bash sh zsh dash ksh fish deno bun php awk gawk mawk nawk lua tclsh pwsh osascript eval source . alias function sudo doas vi vim nvim nano emacs ed ex '
OPAQUE_WRITERS=' patch tar unzip gunzip gzip zip bzip2 bunzip2 xz unxz 7z split csplit shred rsync scp sftp ftp curl wget '
OPERAND_WRITERS=' rm rmdir unlink touch mkdir truncate chmod chown chgrp mv '
DESTINATION_WRITERS=' cp ln install '
PACKAGE_MANAGERS=' pnpm npm npx pnpx yarn bunx uv uvx pip pip3 '
WRAPPERS=' env nohup time command exec nice builtin stdbuf timeout if then else elif do while until '
GIT_READ_SUBCOMMANDS=' status diff log show ls-files grep blame rev-parse describe cat-file ls-tree shortlog rev-list merge-base name-rev '
GRAPHIFY_READ_SUBCOMMANDS=' explain path query help --help -h --version '

WROTE_SOMETHING=0
CHANGED_DIRECTORY=0
HEREDOC_BODIES=""
MASKED=""
STATEMENT_WITHOUT_REDIRECTS=""

deny() {
  cat >&2 <<EOF
Blocked: the curator may write only under apps/*/docs/, packages/*/docs/ and
openspec/progress/.

Rejected: ${1}

Distil learnings into the environment docs listed in your targets, and write
your report under openspec/progress/. No other paths are writable, and shell
writes whose target cannot be confirmed (interpreters, substitutions, globs,
git checkout/restore/apply, package scripts) are denied.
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
  target="${target#"$REPO_ROOT"/}"
  target="${target#./}"
  [[ "$target" =~ $ALLOWED_TARGET ]] || deny "$1"
  WROTE_SOMETHING=1
}

ensure_patch_headers_allowed() {
  local line target
  while IFS= read -r line; do
    [[ "$line" =~ $PATCH_HEADER ]] || continue
    target="${line#"${BASH_REMATCH[0]}"}"
    target="${target%"${target##*[![:space:]]}"}"
    ensure_allowed_target "$target"
  done <<< "$1"
}

has_patch_header() {
  local line
  while IFS= read -r line; do
    [[ "$line" =~ $PATCH_HEADER ]] && return 0
  done <<< "$1"
  return 1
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
    $'\n') MASKED_CHAR=" " ;;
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
  [[ "$rest" =~ $HEREDOC_DELIMITER ]] || deny "an unparsable heredoc"
  PENDING_DELIMITERS+=("${BASH_REMATCH[3]}")
  if [ -n "${BASH_REMATCH[2]}${BASH_REMATCH[4]}" ]; then
    PENDING_QUOTED+=(1)
  else
    PENDING_QUOTED+=(0)
  fi
  PENDING_DASH+=("$dash")
  HEREDOC_OPERATOR_LENGTH=$((2 + dash + ${#BASH_REMATCH[0]}))
}

append_heredoc_body() {
  if [ "$2" = "0" ]; then
    case "$1" in
      *'$('* | *'`'*) deny "a command substitution inside a heredoc" ;;
    esac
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
# backslash become "_", comments are dropped, and heredoc bodies are cut out
# (kept in HEREDOC_BODIES). An unterminated quote or heredoc is denied.
mask_command() {
  local text="$1" out="" state="none" i=0 char
  while [ "$i" -lt "${#text}" ]; do
    char="${text:i:1}"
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
  local statement="$1"
  while [[ "$statement" =~ $WRITE_REDIRECT ]]; do
    ensure_allowed_target "${BASH_REMATCH[3]}"
    statement="${BASH_REMATCH[1]} ${BASH_REMATCH[4]}"
  done
  STATEMENT_WITHOUT_REDIRECTS=$(printf '%s' "$statement" | sed -E "s/$READ_REDIRECT/ /g")
}

check_operand_writer() {
  local name="$1"
  shift
  local -a operands=()
  local skip_next=0 word
  for word in "$@"; do
    if [ "$skip_next" = "1" ]; then
      skip_next=0
      continue
    fi
    case "$name:$word" in
      truncate:-s | truncate:-r | mkdir:-m | touch:-d | touch:-t | touch:-r) skip_next=1; continue ;;
    esac
    [[ "$word" == -* ]] && continue
    operands+=("$word")
  done
  [ "${#operands[@]}" -ge 1 ] || deny "$name with no parsable target"
  for word in "${operands[@]}"; do
    ensure_allowed_target "$word"
  done
}

check_destination_writer() {
  local name="$1"
  shift
  local -a operands=()
  local target_directory="" expect_target=0 word
  for word in "$@"; do
    if [ "$expect_target" = "1" ]; then
      target_directory="$word"
      expect_target=0
      continue
    fi
    case "$word" in
      -t | --target-directory) expect_target=1; continue ;;
      --target-directory=*) target_directory="${word#--target-directory=}"; continue ;;
      -*) continue ;;
    esac
    operands+=("$word")
  done
  if [ "$expect_target" = "1" ]; then
    deny "$name with no parsable target"
  fi
  if [ -n "$target_directory" ]; then
    ensure_allowed_target "$target_directory"
    return
  fi
  [ "${#operands[@]}" -ge 1 ] || deny "$name with no parsable target"
  ensure_allowed_target "${operands[${#operands[@]}-1]}"
}

check_sed() {
  local in_place=0 has_script_flag=0 expect_script=0 word
  local -a scripts=() operands=()
  for word in "$@"; do
    if [ "$expect_script" = "1" ]; then
      scripts+=("$word")
      expect_script=0
      continue
    fi
    case "$word" in
      -f | --file | --file=* | -f*) deny "sed with a script file" ;;
      -e | --expression) has_script_flag=1; expect_script=1; continue ;;
      --expression=*) has_script_flag=1; scripts+=("${word#--expression=}"); continue ;;
      --in-place | --in-place=*) in_place=1; continue ;;
      --*) continue ;;
      -*)
        [[ "$word" == *i* ]] && in_place=1
        continue
        ;;
    esac
    operands+=("$word")
  done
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

check_git() {
  local -a words=("$@")
  local index=0 word
  while [ "$index" -lt "${#words[@]}" ]; do
    case "${words[index]}" in
      -C | -c | --git-dir | --work-tree | --namespace) index=$((index + 2)) ;;
      -*) index=$((index + 1)) ;;
      *) break ;;
    esac
  done
  local subcommand="${words[index]}"
  in_list "$subcommand" "$GIT_READ_SUBCOMMANDS" || deny "git $subcommand"
  for word in "${words[@]}"; do
    [[ "$word" == --output* ]] && deny "git $subcommand --output"
  done
}

check_package_manager() {
  local name="$1"
  shift
  local -a words=("$@")
  [ "${words[0]}" = "run" ] && words=("${words[@]:1}")
  if [ "$name" = "pnpm" ] && [ "${#words[@]}" -eq 1 ] && [ "${words[0]}" = "graph:unpack" ]; then
    return
  fi
  deny "$name $*"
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

is_mutating_name() {
  in_list "$1" "$INTERPRETERS$OPAQUE_WRITERS$OPERAND_WRITERS$DESTINATION_WRITERS$PACKAGE_MANAGERS tee sed gsed dd git apply_patch applypatch "
}

check_xargs() {
  local word
  for word in "$@"; do
    is_mutating_name "${word##*/}" && deny "xargs ${word##*/}"
  done
  return 0
}

check_dd() {
  local word
  for word in "$@"; do
    [[ "$word" == of=* ]] && ensure_allowed_target "${word#of=}"
  done
  return 0
}

check_sort() {
  local word
  for word in "$@"; do
    case "$word" in
      -o* | --output | --output=*) deny "sort --output" ;;
    esac
  done
}

check_uniq() {
  local -a operands=()
  local word
  for word in "$@"; do
    [[ "$word" == -* ]] || operands+=("$word")
  done
  [ "${#operands[@]}" -ge 2 ] && ensure_allowed_target "${operands[1]}"
  return 0
}

check_tee() {
  local word
  for word in "$@"; do
    [[ "$word" == -* ]] || ensure_allowed_target "$word"
  done
}

check_apply_patch() {
  has_patch_header "$HEREDOC_BODIES" || deny "apply_patch with no parsable target"
  ensure_patch_headers_allowed "$HEREDOC_BODIES"
}

wrapper_option_takes_value() {
  case "$1:$2" in
    env:-u | env:--unset | env:-C | env:--chdir | env:-S | env:--split-string) return 0 ;;
    nice:-n | nice:--adjustment) return 0 ;;
    timeout:-s | timeout:--signal | timeout:-k | timeout:--kill-after) return 0 ;;
    stdbuf:-i | stdbuf:-o | stdbuf:-e) return 0 ;;
    exec:-a) return 0 ;;
  esac
  return 1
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
      words=("${words[@]:1}")
      continue
    fi
    in_list "$word" "$WRAPPERS" || break
    wrapper="$word"
    words=("${words[@]:1}")
    while [ "${#words[@]}" -gt 0 ] && [[ "${words[0]}" == -* ]]; do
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

  local command_word="${WORDS[0]}"
  case "$command_word" in
    '[' | '[[') return ;;
    *'$'* | *'*'* | *'?'* | *'['* | *'{'* | *'~'*) deny "a command name that is not a plain word: $command_word" ;;
  esac

  local name="${command_word##*/}"
  local -a args=("${WORDS[@]:1}")
  if in_list "$name" "$INTERPRETERS" || in_list "$name" "$OPAQUE_WRITERS"; then
    deny "$name"
  elif in_list "$name" "$OPERAND_WRITERS"; then
    check_operand_writer "$name" "${args[@]}"
  elif in_list "$name" "$DESTINATION_WRITERS"; then
    check_destination_writer "$name" "${args[@]}"
  elif in_list "$name" "$PACKAGE_MANAGERS"; then
    check_package_manager "$name" "${args[@]}"
  else
    case "$name" in
      tee) check_tee "${args[@]}" ;;
      sed | gsed) check_sed "${args[@]}" ;;
      git) check_git "${args[@]}" ;;
      graphify) check_graphify "${args[@]}" ;;
      find) check_find "${args[@]}" ;;
      xargs) check_xargs "${args[@]}" ;;
      dd) check_dd "${args[@]}" ;;
      sort) check_sort "${args[@]}" ;;
      uniq) check_uniq "${args[@]}" ;;
      apply_patch | applypatch) check_apply_patch ;;
      cd | pushd | popd) CHANGED_DIRECTORY=1 ;;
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

if [ -n "$CMD" ]; then
  check_command "$CMD"
  if [ "$CHANGED_DIRECTORY" = "1" ] && [ "$WROTE_SOMETHING" = "1" ]; then
    deny "a write after changing directory"
  fi
fi

if [ -n "$PATCH" ]; then
  ensure_patch_headers_allowed "$PATCH"
fi

exit 0
