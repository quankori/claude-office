#!/usr/bin/env bash
# PreToolUse(mcp__db__.*): third line of defense for the database (after the ai_readonly role and postgres-mcp restricted mode).
# - Only the db-reader subagent may call mcp__db__* tools.
# - Strips comments and string literals, then requires exactly ONE statement starting with SELECT/WITH/EXPLAIN/SHOW,
#   with no write/DDL keywords (including inside CTEs), no SELECT INTO, FOR UPDATE/SHARE, or side-effect functions.
# - When in doubt, block. exit 2 + stderr = block.
# GUARD_SQL_DIALECT=postgres (default) | mysql. Written for bash 3.2+ and POSIX awk.
set -u

block() {
  printf 'guard-sql: BLOCKED - %s\n' "$1" >&2
  if [ -n "${2:-}" ]; then printf 'SQL: %s\n' "$(printf '%s' "$2" | tr '\n' ' ' | cut -c1-300)" >&2; fi
  echo "Use a single read-only SELECT/WITH/EXPLAIN/SHOW statement. Do not look for a workaround; record questions you cannot answer." >&2
  exit 2
}

command -v jq >/dev/null 2>&1 || block "jq is missing, so the SQL cannot be checked - blocking to be safe"

DIALECT=$(printf '%s' "${GUARD_SQL_DIALECT:-postgres}" | tr '[:upper:]' '[:lower:]')
case "$DIALECT" in postgres | postgresql | mysql | mariadb) ;; *) block "invalid GUARD_SQL_DIALECT: $DIALECT" ;; esac

INPUT=$(cat)
TOOL=$(printf '%s' "$INPUT" | jq -r '.tool_name // ""' 2>/dev/null) || block "could not read the input JSON"
AGENT=$(printf '%s' "$INPUT" | jq -r '.agent_type // ""' 2>/dev/null)

if [ "$AGENT" != "db-reader" ]; then
  block "only the db-reader subagent may use ${TOOL:-mcp__db__*} (caller: ${AGENT:-main session}). Hand data questions to db-reader."
fi

# Every string value under keys like sql/query/queries/statement(s)/*_sql/*_query.
if ! SQLS=$(printf '%s' "$INPUT" | jq -c '
  [ (.tool_input // {}) | .. | objects | to_entries[]
    | select(.key | test("(^|_)(sql|query|queries|statement|statements)$"; "i"))
    | .value | if type == "array" then .[] else . end
    | if type == "string" then . else tojson end ]' 2>/dev/null); then
  block "could not read tool_input"
fi
COUNT=$(printf '%s' "$SQLS" | jq 'length')
[ "$COUNT" -eq 0 ] && exit 0 # the tool carries no SQL (list schemas, table details...)

# Replace string literals with '' and comments with spaces. Keep the content of "identifiers"
# (Postgres can call a function through a quoted name). exit 3 on an unterminated string/comment.
# shellcheck disable=SC2016 # this is an awk program, not shell
AWK_STRIP='
function unterminated(what) { print "UNTERMINATED " what; exit 3 }
{ buf = buf $0 "\n" }
END {
  s = buf; n = length(s); out = ""; i = 1
  my = (dialect == "mysql" || dialect == "mariadb")
  while (i <= n) {
    c = substr(s, i, 1); c2 = substr(s, i, 2)
    if (c2 == "--" || (my && c == "#")) {
      while (i <= n && substr(s, i, 1) != "\n") i++
      out = out " "; continue
    }
    if (c2 == "/*") {
      depth = 1; i += 2
      while (i <= n && depth > 0) {
        d2 = substr(s, i, 2)
        if (!my && d2 == "/*") { depth++; i += 2 }
        else if (d2 == "*/") { depth--; i += 2 }
        else i++
      }
      if (depth > 0) unterminated("comment")
      out = out " "; continue
    }
    if (c == "\047" || (my && c == "\"")) {
      q = c; esc = my
      p = (i > 1) ? substr(s, i - 1, 1) : " "
      pp = (i > 2) ? substr(s, i - 2, 1) : " "
      if ((p == "E" || p == "e") && pp !~ /[A-Za-z0-9_]/) esc = 1
      i++; closed = 0
      while (i <= n) {
        d = substr(s, i, 1)
        if (esc && d == "\\") { i += 2; continue }
        if (d == q) {
          if (substr(s, i + 1, 1) == q) { i += 2; continue }
          i++; closed = 1; break
        }
        i++
      }
      if (!closed) unterminated("string")
      out = out " \047\047 "; continue
    }
    if (c == "\"" || (my && c == "`")) {
      q = c; i++; closed = 0; ident = ""
      while (i <= n) {
        d = substr(s, i, 1)
        if (d == q) {
          if (substr(s, i + 1, 1) == q) { ident = ident d; i += 2; continue }
          i++; closed = 1; break
        }
        ident = ident d; i++
      }
      if (!closed) unterminated("identifier")
      out = out " " ident " "; continue
    }
    if (!my && c == "$") {
      prev = (i > 1) ? substr(s, i - 1, 1) : " "
      rest = substr(s, i + 1)
      if (prev !~ /[A-Za-z0-9_]/ && match(rest, /^([A-Za-z_][A-Za-z0-9_]*)?\$/)) {
        tag = "$" substr(rest, 1, RLENGTH)
        body = substr(s, i + length(tag))
        k = index(body, tag)
        if (k == 0) unterminated("dollar-quote")
        i = i + length(tag) + k - 1 + length(tag)
        out = out " \047\047 "; continue
      }
    }
    out = out c; i++
  }
  print out
}'

check_sql() {
  local sql=$1 norm stmt toks first t prev has_select=0
  if ! norm=$(printf '%s' "$sql" | awk -v dialect="$DIALECT" "$AWK_STRIP"); then
    block "SQL has an unterminated string/comment/identifier" "$sql"
  fi
  stmt=$(printf '%s' "$norm" | tr '[:lower:]' '[:upper:]')

  # Trim trailing whitespace and ;. Any ; left means several statements.
  while :; do
    case "$stmt" in
      *[[:space:]] | *';') stmt=${stmt%?} ;;
      *) break ;;
    esac
  done
  case "$stmt" in *';'*) block "several statements in one call" "$sql" ;; esac

  toks=$(printf '%s' "$stmt" | tr -c 'A-Z0-9_$' ' ')
  set -f
  # shellcheck disable=SC2086 # token splitting is intended
  set -- $toks
  set +f
  [ $# -eq 0 ] && block "empty SQL" "$sql"
  first=$1
  case "$first" in
    SELECT | WITH | EXPLAIN | SHOW) ;;
    *) block "the statement must start with SELECT/WITH/EXPLAIN/SHOW (got $first)" "$sql" ;;
  esac

  prev=""
  for t in "$@"; do
    case "$t" in
      INSERT | UPDATE | DELETE | MERGE | UPSERT | TRUNCATE | DROP | ALTER | CREATE | RENAME | \
        GRANT | REVOKE | COPY | VACUUM | REINDEX | CLUSTER | REFRESH | LOCK | CALL | DO | EXECUTE | PREPARE | \
        DEALLOCATE | LISTEN | NOTIFY | UNLISTEN | SET | RESET | DISCARD | CHECKPOINT | IMPORT | REASSIGN | \
        SECURITY | INTO | OUTFILE | DUMPFILE | SHARE | HANDLER)
        block "write/DDL/lock keyword not allowed: $t" "$sql" ;;
      PG_TERMINATE_BACKEND | PG_CANCEL_BACKEND | PG_RELOAD_CONF | PG_ROTATE_LOGFILE | PG_SLEEP* | DBLINK* | \
        NEXTVAL | SETVAL | LO_* | LOWRITE | LOREAD | PG_READ_FILE | PG_READ_BINARY_FILE | PG_LS_* | PG_STAT_FILE | \
        PG_FILE_* | PG_LOGICAL_* | PG_*REPLICATION* | PG_CREATE_* | PG_DROP_* | PG_COPY_* | PG_*ADVISORY* | \
        SET_CONFIG | PG_NOTIFY | PG_SWITCH_* | PG_PROMOTE | PG_*BACKUP* | PG_WAL_* | PG_STAT_RESET* | \
        PG_STAT_STATEMENTS_RESET | QUERY_TO_XML* | CURSOR_TO_XML* | TXID_CURRENT* | PG_CURRENT_XACT_ID* | \
        PG_LOG_BACKEND_MEMORY_CONTEXTS | PG_IMPORT_SYSTEM_COLLATIONS | PG_EXPORT_SNAPSHOT | \
        SLEEP | BENCHMARK | GET_LOCK | RELEASE_LOCK | RELEASE_ALL_LOCKS | LOAD_FILE | SYS_EXEC | SYS_EVAL)
        block "function with side effects or system access: $t" "$sql" ;;
      SELECT | WITH) has_select=1 ;;
    esac
    case "$prev $t" in
      "COMMENT ON" | "START TRANSACTION" | "LOAD DATA") block "statement not allowed: $prev $t" "$sql" ;;
    esac
    prev=$t
  done

  if [ "$first" = EXPLAIN ] && [ "$has_select" = 0 ]; then
    block "EXPLAIN is only allowed for SELECT/WITH" "$sql"
  fi
  return 0
}

i=0
while [ "$i" -lt "$COUNT" ]; do
  check_sql "$(printf '%s' "$SQLS" | jq -r --argjson i "$i" '.[$i]')"
  i=$((i + 1))
done
exit 0
