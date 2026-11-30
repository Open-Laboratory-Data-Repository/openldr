#!/usr/bin/env sh
# OpenLDR update helper (central management slice 4), Linux and macOS.
#
# The desktop app, or a launcher on its own, has already downloaded and checked the new release and
# unpacked it as <install>.new. It copied this script out of the install folder, started it, and
# exited. This script then:
#   1. waits for that process to exit;
#   2. moves <install> to <install>.old and <install>.new to <install>;
#   3. starts the new version, detached;
#   4. waits for <data>/update/started-<attempt>, which the new server writes once it listens;
#   5. if it does not appear in time: stops the new version, puts the old folder and the copy of the
#      database back, writes update/result.json, and starts the old version. When the copy of the
#      database cannot be put back, nothing is started: the old program must never run on a database
#      the new one changed.
#
#   update-helper.sh --install <dir> --data <dir> --wait-pid <pid> --version <v> --from <v>
#                    --attempt <uuid> --marker-rel <path> --start <command> [--start-arg <a>]...
#                    [--stop <command>] [--pg-backup <dir>] [--app-only] [--timeout <seconds>]
#   update-helper.sh --recover --install <dir>
#
# --stop is the launcher's own command (`<command> stop --data-dir <data>`); its place differs on
# macOS, so the caller names it. --recover only puts <install>.old back when <install> is missing (a
# power cut during step 2). A person runs it by hand from <data>/update/helper/; the docs say so.
#
# Only Linux is proven. The macOS path is the same script and is not proven, waits for the operator.
set -u

say() { printf '%s\n' "$1"; }
log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" >> "$LOG" 2>/dev/null || true; }
die() { say "update-helper: $1" >&2; log "stopped: $1"; exit 1; }

INSTALL='' DATA='' WAIT_PID='' VERSION='' FROM='' ATTEMPT='' MARKER_REL='' START='' STOP='' PG_BACKUP=''
APP_ONLY=0 RECOVER=0 TIMEOUT=180
START_ARGS_FILE=$(mktemp) || exit 1
trap 'rm -f "$START_ARGS_FILE"' EXIT
while [ $# -gt 0 ]; do
  case $1 in
    --install) INSTALL=${2-}; shift 2 ;;
    --data) DATA=${2-}; shift 2 ;;
    --wait-pid) WAIT_PID=${2-}; shift 2 ;;
    --version) VERSION=${2-}; shift 2 ;;
    --from) FROM=${2-}; shift 2 ;;
    --attempt) ATTEMPT=${2-}; shift 2 ;;
    --marker-rel) MARKER_REL=${2-}; shift 2 ;;
    --start) START=${2-}; shift 2 ;;
    --stop) STOP=${2-}; shift 2 ;;
    # One argument per line in a file, so an argument may hold spaces. A line break is refused.
    --start-arg)
      case ${2-} in *'
'*) say 'update-helper: a --start-arg holds a line break' >&2; exit 1 ;; esac
      printf '%s\n' "${2-}" >> "$START_ARGS_FILE"; shift 2 ;;
    --pg-backup) PG_BACKUP=${2-}; shift 2 ;;
    --app-only) APP_ONLY=1; shift ;;
    --recover) RECOVER=1; shift ;;
    --timeout) TIMEOUT=${2-}; shift 2 ;;
    *) say "update-helper: unknown argument $1" >&2; exit 1 ;;
  esac
done

LOG=/dev/null
case $INSTALL in ''|/) say 'update-helper: --install is missing or is /' >&2; exit 1 ;; esac
INSTALL=${INSTALL%/}
OLD="$INSTALL.old" NEW="$INSTALL.new" FAILED="$INSTALL.failed"

# A power cut during the swap leaves .old and no install. Put it back before anything else.
recover() {
  if [ ! -e "$INSTALL" ] && [ -d "$OLD" ]; then
    mv -- "$OLD" "$INSTALL" || die "could not move $OLD back to $INSTALL"
    say "update-helper: put $OLD back as $INSTALL"
  fi
}

if [ "$RECOVER" = 1 ]; then recover; exit 0; fi

for need in DATA WAIT_PID VERSION FROM ATTEMPT MARKER_REL START; do
  eval "v=\${$need}"
  [ -n "$v" ] || { say "update-helper: --$(printf '%s' "$need" | tr 'A-Z_' 'a-z-') is missing" >&2; exit 1; }
done
case $TIMEOUT in ''|*[!0-9]*) say 'update-helper: --timeout must be a whole number of seconds' >&2; exit 1 ;; esac
case $DATA in "$INSTALL"|"$INSTALL"/*|"$OLD"|"$OLD"/*|"$NEW"|"$NEW"/*) say 'update-helper: the data folder is inside the install folder' >&2; exit 1 ;; esac
mkdir -p "$DATA/update" || exit 1
LOG="$DATA/update/helper.log"
log "update $FROM -> $VERSION, attempt $ATTEMPT"

STARTED="$DATA/update/started-$ATTEMPT"
RESULT="$DATA/update/result.json"

# A JSON string's inside: a backslash and a double quote each get a backslash. A path may hold either.
json_text() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }

# A result the boot step reads (packages/bootstrap/src/update-files.ts).
write_result() {
  tmp="$RESULT.$$.tmp"
  printf '{\n  "attempt": "%s",\n  "version": "%s",\n  "from": "%s",\n  "outcome": "%s",\n  "error": "%s",\n  "at": "%s"\n}\n' \
    "$(json_text "$ATTEMPT")" "$(json_text "$VERSION")" "$(json_text "$FROM")" "$1" "$(json_text "$2")" \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$tmp" && mv -f -- "$tmp" "$RESULT"
  log "result $1: $2"
}

# Starts the start command with its arguments, detached, and prints its pid.
start_detached() {
  set -- "$START"
  while IFS= read -r a; do set -- "$@" "$a"; done < "$START_ARGS_FILE"
  if command -v setsid >/dev/null 2>&1; then
    setsid "$@" > /dev/null 2>&1 < /dev/null &
  else
    nohup "$@" > /dev/null 2>&1 < /dev/null &
  fi
  printf '%s\n' "$!"
}

alive() { [ -n "$1" ] && kill -0 "$1" 2>/dev/null; }

recover

# 1. The app (or launcher) that started this script must be gone before its folder moves.
i=0
while alive "$WAIT_PID"; do
  i=$((i + 1))
  [ "$i" -le 60 ] || { write_result failed "OpenLDR $FROM did not exit, so the update to $VERSION did not start."; exit 1; }
  sleep 1
done

# 2. Before the swap: everything a rollback would need must be there.
[ -d "$NEW" ] || { write_result failed 'The new version was not found beside the install, so nothing changed.'; exit 1; }
if [ -n "$PG_BACKUP" ] && [ ! -d "$PG_BACKUP" ]; then
  write_result failed 'The copy of the database was not found, so the update did not start.'
  exit 1
fi
# An older .old goes only when the install is there and its marker names $FROM, so the one good copy
# is never removed.
if [ -e "$OLD" ]; then
  if [ -d "$INSTALL" ] && grep -q "\"version\": *\"$FROM\"" "$INSTALL/$MARKER_REL" 2>/dev/null; then
    rm -rf -- "$OLD" || die "could not remove the older $OLD"
  else
    write_result failed "$OLD is there and $INSTALL is not $FROM, so nothing changed."
    exit 1
  fi
fi
mv -- "$INSTALL" "$OLD" || { write_result failed "Could not move $INSTALL aside, so nothing changed."; exit 1; }
if ! mv -- "$NEW" "$INSTALL"; then
  mv -- "$OLD" "$INSTALL"
  write_result failed 'Could not move the new version into place, so nothing changed.'
  exit 1
fi
log "swapped: $INSTALL is $VERSION, $OLD is $FROM"

# 3. Start the new version.
PID=$(start_detached)
log "started the new version, pid $PID"

# 4. Wait for the new server to say it listens. Looked at once more after the last sleep, so a start
#    in the final second still counts.
i=0
while [ "$i" -lt "$TIMEOUT" ]; do
  if [ -e "$STARTED" ]; then log 'the new version started'; exit 0; fi
  sleep 1
  i=$((i + 1))
done
if [ -e "$STARTED" ]; then log 'the new version started'; exit 0; fi

# 5. It did not start in time. Stop exactly what was started, and confirm it is gone.
log "no started file after $TIMEOUT seconds: rolling back"
if [ "$APP_ONLY" = 0 ] && [ -n "$STOP" ] && [ -x "$STOP" ]; then
  "$STOP" stop --data-dir "$DATA" > /dev/null 2>&1 || true
fi
if alive "$PID"; then
  kill -TERM "$PID" 2>/dev/null
  i=0
  while alive "$PID" && [ "$i" -lt 15 ]; do sleep 1; i=$((i + 1)); done
  if alive "$PID"; then kill -KILL "$PID" 2>/dev/null; sleep 1; fi
fi
if alive "$PID"; then
  write_result failed "OpenLDR $VERSION did not start and would not stop (pid $PID), so $FROM was not put back."
  die "the new version (pid $PID) would not stop"
fi

rm -rf -- "$FAILED"
mv -- "$INSTALL" "$FAILED" || { write_result failed "OpenLDR $VERSION did not start, and could not be moved aside."; die 'could not move the new version aside'; }
mv -- "$OLD" "$INSTALL" || { write_result failed "OpenLDR $VERSION did not start, and $FROM could not be put back."; die "could not put $OLD back"; }

# The database next. The old program must never start on a database the new one may have changed:
# when the copy cannot be put back, OpenLDR stays stopped and the result says so.
if [ -n "$PG_BACKUP" ]; then
  restore_failed() {
    write_result failed "OpenLDR $VERSION did not start, and the copy of the database was not found or could not be put back, so OpenLDR was left stopped. Put the database copy back by hand before you start $FROM."
    die 'the copy of the database could not be put back'
  }
  [ -d "$PG_BACKUP" ] || restore_failed
  rm -rf -- "$DATA/postgres.failed"
  if [ -d "$DATA/postgres" ]; then mv -- "$DATA/postgres" "$DATA/postgres.failed" || restore_failed; fi
  cp -Rp -- "$PG_BACKUP" "$DATA/postgres" || restore_failed
  log 'put the copy of the database back'
fi
write_result rolled_back "OpenLDR $VERSION did not start within $TIMEOUT seconds, so $FROM was put back."
OLDPID=$(start_detached)
log "started $FROM again, pid $OLDPID"
exit 0
