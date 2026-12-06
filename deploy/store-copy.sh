#!/bin/sh
# Förrådets kopia utanför servern (ADR-0229 tillägg 2026-12-06, «Skydd för förrådet»). Körs i backuptjänsten.
#
#   sh /store-copy.sh run [--now]   nattens kopia: det som är nytt i förrådet sedan förra gången, ett objekt i taget, till samma
#                                   restic-förråd som säkerhetskopian (RESTIC_REPOSITORY, krypterat). backup.sh startar den en gång
#                                   per natt (kl. 01–06); den slutar börja på nya objekt kl. 07 och fortsätter nästa natt.
#                                   --now: utan nattfönstret (tävlingsdygnet gäller ändå).
#   sh /store-copy.sh status        senaste körningen.
#   sh /store-copy.sh restore [--dry-run]
#                                   efter ett haveri: lägger tillbaka varje objekt i kopian som saknas i bucketen OTID_ARCHIVE_*
#                                   (kan vara en ny bucket). Ett objekt i taget på disken.
#   sh /store-copy.sh plan <källa> <kopia> <borttaget> <nu> <dygn> <ut>
#                                   jämförelsen (används av run; egen ingång för testerna).
#   sh /store-copy.sh fetch <nyckel> <längd>
#                                   internt: restic kör den (--stdin-from-command) och sparar bara om den lyckas.
#
# Valfritt: utan OTID_STORE_COPY=on (och RESTIC_REPOSITORY, RESTIC_PASSWORD och OTID_ARCHIVE_*) görs ingen kopia och allt fungerar
# som förut. Varför restic per objekt: målet, krypteringen och lösenordet finns redan för säkerhetskopian, inget nytt att ställa in;
# innehållet strömmas (curl | restic) och hamnar aldrig på serverns disk; varje objekt blir en ögonblicksbild (värd otid-forrad,
# filnamnet är nyckeln med / skrivet %2F, taggar etag:<md5> och size:<byte>), så att listan över vad som finns går att läsa ur
# restic också på en ny server. Objektet kontrolleras på vägen (längd, och sha256 för map-content/<sha256>); misslyckas något
# sparar restic ingen ögonblicksbild. Ett objekt som tagits bort ur förrådet (eller skrivits över) glöms i kopian först
# OTID_STORE_KEEP_DELETED_DAYS (förval 30) dygn efter att det märktes; själva datan försvinner vid nästa gallring (backup.sh).
# Rå laserdata (raw-laser/) kopieras inte: den är tillfällig (7 dygn) och stor.
#
# Status: $BACKUP_DIR/.store-copy-status, en rad
#   <epok>\t<ok|partial|raceday|fail|off>\t<text>\t<senast lyckad epok>\t<objekt>\t<byte>\t<kvar>\t<misslyckade i rad>
# som webbens bevakning läser (larm när kopian inte lyckats på två dygn). Tillstånd i $BACKUP_DIR/.store-copy/.
set -u
dir="${BACKUP_DIR:-/backups}"
state="$dir/.store-copy"
host_tag="otid-forrad"
self="$0"

log() { echo "Förrådskopian: $*"; }

keep_days() {
  days="${OTID_STORE_KEEP_DELETED_DAYS:-30}"
  case "$days" in ''|*[!0-9]*) days=30 ;; esac
  { [ "$days" -ge 1 ] && [ "$days" -le 3650 ]; } || days=30
  echo "$days"
}

configured() {
  [ "${OTID_STORE_COPY:-off}" = "on" ] && [ -n "${RESTIC_REPOSITORY:-}" ] && [ -n "${RESTIC_PASSWORD:-}" ] \
    && [ -n "${OTID_ARCHIVE_ENDPOINT:-}" ] && [ -n "${OTID_ARCHIVE_BUCKET:-}" ] && [ -n "${OTID_ARCHIVE_ACCESS_KEY:-}" ] \
    && [ -n "${OTID_ARCHIVE_SECRET_KEY:-}" ]
}

# ---- Objektlagringen med curl (AWS Signature Version 4, samma som förrådet i webben)

base_url() {
  endpoint="${OTID_ARCHIVE_ENDPOINT%/}"
  case "$endpoint" in *://*) ;; *) endpoint="https://$endpoint" ;; esac
  echo "$endpoint/$OTID_ARCHIVE_BUCKET"
}

region() {
  if [ -n "${OTID_ARCHIVE_REGION:-}" ]; then echo "$OTID_ARCHIVE_REGION"; return; fi
  host=$(base_url | sed 's#^[a-z]*://##; s#[/:].*##')
  echo "${host%%.*}"
}

# curl-inställningar i en fil (nycklarna syns då inte i processlistan). $1 = katalog (mktemp -d, bara root).
curl_config() {
  umask 077
  printf 'user = "%s:%s"\naws-sigv4 = "aws:amz:%s:s3"\nsilent\nshow-error\nretry = 3\nconnect-timeout = 30\n' \
    "$OTID_ARCHIVE_ACCESS_KEY" "$OTID_ARCHIVE_SECRET_KEY" "$(region)" > "$1/curl.conf"
}

# Svaret på ListObjectsV2 → rader "nyckel<TAB>etag<TAB>längd". raw-laser/ hoppas över.
parse_listing() {
  tr -d '\r\n' | sed 's#<Contents>#\n<Contents>#g' | awk '
    function tag(name,   start, rest) {
      start = index($0, "<" name ">"); if (!start) return "";
      rest = substr($0, start + length(name) + 2); return substr(rest, 1, index(rest, "</" name ">") - 1)
    }
    /^<Contents>/ {
      key = tag("Key"); etag = tag("ETag"); size = tag("Size");
      gsub(/&quot;|"/, "", etag); gsub(/&amp;/, "\\&", key);
      if (key != "" && key !~ /^raw-laser\// && key !~ /\/$/) printf "%s\t%s\t%s\n", key, etag, size
    }'
}

# Hela bucketen (sidor om 1000) till filen $2; $1 = katalogen med curl.conf.
list_source() {
  : > "$2"; after=""
  while :; do
    if [ -n "$after" ]; then
      page=$(curl -K "$1/curl.conf" -f -G "$(base_url)" --data-urlencode "list-type=2" --data-urlencode "max-keys=1000" \
        --data-urlencode "start-after=$after") || return 1
    else
      page=$(curl -K "$1/curl.conf" -f -G "$(base_url)" --data-urlencode "list-type=2" --data-urlencode "max-keys=1000") || return 1
    fi
    printf '%s' "$page" | parse_listing > "$2.page"
    cat "$2.page" >> "$2"
    case "$page" in *"<IsTruncated>true</IsTruncated>"*) ;; *) rm -f "$2.page"; return 0 ;; esac
    last=$(printf '%s' "$page" | tr -d '\r\n' | sed 's#<Contents>#\n<Contents>#g' | sed -n 's#^<Contents><Key>\([^<]*\)</Key>.*#\1#p' | tail -n 1)
    [ -n "$last" ] && [ "$last" != "$after" ] || { rm -f "$2.page"; return 1; }
    after="$last"
  done
}

# ---- restic (ett i taget i backuptjänsten: timdumpens kopia tar samma lås)

rlock() {
  if command -v flock >/dev/null 2>&1; then flock "$dir/.restic.lock" restic "$@"; else restic "$@"; fi
}

# Kopians ögonblicksbilder → rader "nyckel<TAB>etag<TAB>längd<TAB>id" i filen $1.
list_copy() {
  rlock snapshots --host "$host_tag" --tag "$host_tag" --json > "$1.json" || return 1
  jq -r '.[] | [ (.paths[0] | ltrimstr("/") | gsub("%2F"; "/")),
      (((.tags // []) | map(select(startswith("etag:"))) | .[0]) // "" | ltrimstr("etag:")),
      (((.tags // []) | map(select(startswith("size:"))) | .[0]) // "" | ltrimstr("size:")),
      .id ] | @tsv' "$1.json" > "$1" || return 1
  rm -f "$1.json"
}

# ---- Jämförelsen
# plan <källa> <kopia> <borttaget> <nu (epok)> <dygn> <utkatalog>:
#   källa:     nyckel etag längd           (förrådet nu)
#   kopia:     nyckel etag längd id        (kopians ögonblicksbilder)
#   borttaget: id epok                     (när en ögonblicksbild först saknade sitt objekt i förrådet)
# Ger i utkatalogen: todo (nyckel etag längd att kopiera), gone (id epok, nytt tillstånd), forget (id att glömma nu) och
# kept (antal och byte i kopian som motsvarar förrådet). Dubbletter (samma nyckel och etag två gånger) glöms direkt.
plan() {
  src="$1"; cpy="$2"; gone="$3"; now="$4"; days="$5"; out="$6"
  [ -f "$gone" ] || gone=/dev/null
  awk -F '\t' -v OFS='\t' -v now="$now" -v limit="$((days * 86400))" -v out="$out" '
    FILENAME == ARGV[1] { since[$1] = $2; next }
    FILENAME == ARGV[2] { k = $1 SUBSEP $2; if (k in have) { print $4 > (out "/forget"); next } have[k] = $4; size[k] = $3; next }
    FILENAME == ARGV[3] { k = $1 SUBSEP $2; if (k in have) { used[k] = 1; kept++; bytes += $3 } else print $1, $2, $3 > (out "/todo"); next }
    END {
      for (k in have) {
        if (k in used) continue
        id = have[k]; first = (id in since) ? since[id] : now
        if (now - first >= limit) print id > (out "/forget"); else print id, first > (out "/gone")
      }
      printf "%d\t%d\n", kept, bytes > (out "/kept")
    }' "$gone" "$cpy" "$src"
  for name in todo gone forget; do [ -f "$out/$name" ] || : > "$out/$name"; done
}

# ---- Ett objekt (restic kör detta och sparar bara om det lyckas)

fetch() {
  key="$1"; expected="$2"
  work=$(mktemp -d) || exit 1
  trap 'rm -rf "$work"' EXIT
  curl_config "$work"
  mkfifo "$work/sum.fifo" "$work/len.fifo" || exit 1
  sha256sum < "$work/sum.fifo" > "$work/sum" &
  wc -c < "$work/len.fifo" > "$work/len" &
  { curl -K "$work/curl.conf" -f "$(base_url)/$key"; echo "$?" > "$work/rc"; } | tee "$work/sum.fifo" "$work/len.fifo"
  wait
  [ "$(cat "$work/rc")" = "0" ] || { echo "Förrådskopian: hämtningen av $key misslyckades" >&2; exit 1; }
  [ "$(tr -d ' ' < "$work/len")" = "$expected" ] || { echo "Förrådskopian: $key har fel längd" >&2; exit 1; }
  case "$key" in
    map-content/*)
      name="${key#map-content/}"
      if printf '%s' "$name" | grep -Eq '^[0-9a-f]{64}$' && [ "$(cut -c1-64 "$work/sum")" != "$name" ]; then
        echo "Förrådskopian: $key stämmer inte med sin sha256" >&2; exit 1
      fi ;;
  esac
}

# ---- Tävlingsdygnet (samma regel som raceDayNow i webben: tävlingsdagen och till kl. 12 dagen efter i tävlingens tidszon,
# gästdemons övningstävlingar räknas inte). Ger "t", "f" eller fel.
race_day() {
  result=$(psql -X -Atq -v ON_ERROR_STOP=1 -c "select exists (select 1 from race r join event e on e.id = r.event_id
    where (now() at time zone e.time_zone) >= r.race_date::timestamp
      and (now() at time zone e.time_zone) < r.race_date::timestamp + interval '36 hours'
      and not exists (select 1 from event_administration_grant g join user_account u on u.id = g.account_id
        where g.event_id = e.id and u.guest_expires_at is not null))") || return 1
  echo "$result"
}

# ---- Status

write_status() {
  result="$1"; text="$2"; objects="${3:-}"; bytes="${4:-}"; remaining="${5:-}"
  previous=$(head -n 1 "$dir/.store-copy-status" 2>/dev/null)
  last_ok=$(printf '%s' "$previous" | awk -F '\t' '{ print $4 }')
  failures=0
  if [ "$result" = "fail" ]; then
    failures=$(printf '%s' "$previous" | awk -F '\t' '$2 == "fail" && $8 ~ /^[0-9]+$/ { print $8 }')
    failures=$(( ${failures:-0} + 1 ))
  fi
  [ "$result" = "ok" ] && last_ok=$(date +%s)
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$(date +%s)" "$result" "$(printf '%s' "$text" | tr '\t\n' '  ')" "$last_ok" \
    "$objects" "$bytes" "$remaining" "$failures" > "$dir/.store-copy-status.$$.tmp" && mv -f "$dir/.store-copy-status.$$.tmp" "$dir/.store-copy-status"
}

# ---- Nattens körning

run_locked() {
  now_flag="${1:-}"
  if ! configured; then
    write_status off "Ingen kopia (OTID_STORE_COPY=on, RESTIC_REPOSITORY, RESTIC_PASSWORD och OTID_ARCHIVE_* krävs)"
    return 0
  fi
  for tool in restic curl jq; do
    command -v "$tool" >/dev/null 2>&1 || { log "MISSLYCKADES: $tool saknas i avbildningen."; write_status fail "$tool saknas"; return 1; }
  done
  mkdir -p "$state"
  today=$(date +%Y-%m-%d)
  case "$(race_day)" in
    t) log "tävlingsdygn, ingenting kopieras i natt (ADR-0178)."; write_status raceday "Pausad för tävlingsdygnet"
       echo "$today" > "$state/day"; return 0 ;;
    f) ;;
    *) log "MISSLYCKADES: tävlingsdygnet kunde inte avgöras (databasen)."; write_status fail "Tävlingsdygnet kunde inte avgöras"; return 1 ;;
  esac
  if ! rlock cat config >/dev/null 2>&1; then
    rlock init >/dev/null || { log "MISSLYCKADES: restic-förrådet kunde inte skapas eller nås."; write_status fail "restic-förrådet nås inte"; return 1; }
  fi
  work=$(mktemp -d) || return 1
  curl_config "$work"
  if ! list_source "$work" "$work/source"; then
    log "MISSLYCKADES: förrådet kunde inte listas."; write_status fail "Förrådet kunde inte listas"; rm -rf "$work"; return 1
  fi
  if ! list_copy "$work/copy"; then
    log "MISSLYCKADES: kopians lista kunde inte läsas ur restic."; write_status fail "Kopians lista kunde inte läsas"; rm -rf "$work"; return 1
  fi
  plan "$work/source" "$work/copy" "$state/gone" "$(date +%s)" "$(keep_days)" "$work"
  mv -f "$work/gone" "$state/gone"
  if [ -s "$work/forget" ]; then
    # Glömda ögonblicksbilder; datan försvinner vid nästa gallring (restic forget --prune i backup.sh).
    # shellcheck disable=SC2046
    if rlock forget --quiet $(cat "$work/forget"); then log "$(wc -l < "$work/forget") borttagna objekt glömda (äldre än $(keep_days) dygn)."
    else log "glömskan misslyckades; försöker igen nästa natt."; fi
  fi
  kept=$(cut -f1 "$work/kept"); bytes=$(cut -f2 "$work/kept")
  total=$(wc -l < "$work/todo"); copied=0; failed=0; in_row=0; stopped=""
  log "$kept objekt finns redan i kopian, $total nya, $(wc -l < "$state/gone") borttagna väntar på sina $(keep_days) dygn."
  while IFS="$(printf '\t')" read -r key etag size; do
    if [ "$now_flag" != "--now" ] && [ "$(date +%H)" -ge 7 ]; then stopped=window; break; fi
    if [ $(( (copied + failed) % 25 )) -eq 24 ] && [ "$(race_day)" != "f" ]; then stopped=raceday; break; fi
    name=$(printf '%s' "$key" | sed 's#/#%2F#g')
    if rlock backup --quiet --json --stdin-from-command --stdin-filename "$name" --host "$host_tag" \
        --tag "$host_tag" --tag "etag:$etag" --tag "size:$size" -- sh "$self" fetch "$key" "$size" > "$work/out" 2> "$work/err"; then
      copied=$((copied + 1)); in_row=0; kept=$((kept + 1)); bytes=$((bytes + size))
    else
      failed=$((failed + 1)); in_row=$((in_row + 1))
      log "kopian av $key misslyckades: $({ grep -m 1 'Förrådskopian' "$work/err" || tail -n 1 "$work/err"; } | cut -c1-200)"
      [ "$in_row" -lt 5 ] || { stopped=errors; break; }
    fi
  done < "$work/todo"
  rm -rf "$work"
  remaining=$((total - copied))
  summary="$copied av $total nya kopierade, $failed fel, $kept objekt i kopian"
  if [ "$failed" -gt 0 ]; then
    log "MISSLYCKADES: $summary."; write_status fail "$summary" "$kept" "$bytes" "$remaining"; return 1
  fi
  echo "$today" > "$state/day"
  case "$stopped" in
    raceday) log "tävlingsdygnet började; resten tas nästa natt ($summary)."; write_status raceday "Pausad för tävlingsdygnet; $summary" "$kept" "$bytes" "$remaining" ;;
    window) log "nattfönstret slut; resten tas nästa natt ($summary)."; write_status partial "$summary" "$kept" "$bytes" "$remaining" ;;
    *) log "klar: $summary."; write_status ok "$summary" "$kept" "$bytes" 0 ;;
  esac
}

run() {
  mkdir -p "$dir"
  if command -v flock >/dev/null 2>&1; then
    (
      flock -n 8 || { log "en annan körning pågår."; exit 0; }
      run_locked "$@"
    ) 8> "$dir/.store-copy.lock"
  else
    run_locked "$@"
  fi
}

# ---- Återställningen efter ett haveri

restore() {
  dry="${1:-}"
  for name in RESTIC_REPOSITORY RESTIC_PASSWORD OTID_ARCHIVE_ENDPOINT OTID_ARCHIVE_BUCKET OTID_ARCHIVE_ACCESS_KEY OTID_ARCHIVE_SECRET_KEY; do
    eval "value=\${$name:-}"
    [ -n "$value" ] || { echo "$name saknas." >&2; return 1; }
  done
  mkdir -p "$dir/.store-restore"
  work=$(mktemp -d -p "$dir/.store-restore") || return 1
  curl_config "$work"
  list_copy "$work/copy" || { echo "Kopians lista kunde inte läsas ur restic." >&2; rm -rf "$work"; return 1; }
  list_source "$work" "$work/source" || { echo "Bucketen kunde inte listas." >&2; rm -rf "$work"; return 1; }
  # Det nyaste per nyckel (listan är i tidsordning) som inte redan finns i bucketen med samma längd.
  awk -F '\t' -v OFS='\t' 'FILENAME == ARGV[1] { present[$1 SUBSEP $3] = 1; next }
    { latest[$1] = $0 } END { for (k in latest) { split(latest[k], f, "\t"); if (!((f[1] SUBSEP f[3]) in present)) print latest[k] } }' \
    "$work/source" "$work/copy" | sort > "$work/missing"
  echo "I kopian: $(cut -f1 "$work/copy" | sort -u | wc -l) objekt; saknas i bucketen: $(wc -l < "$work/missing")."
  [ "$dry" = "--dry-run" ] && { rm -rf "$work"; return 0; }
  restored=0; failed=0
  while IFS="$(printf '\t')" read -r key _etag size id; do
    name=$(printf '%s' "$key" | sed 's#/#%2F#g')
    if ! rlock dump --quiet "$id" "/$name" > "$work/object"; then failed=$((failed + 1)); echo "Kunde inte läsa $key ur kopian." >&2; continue; fi
    sum=$(sha256sum "$work/object" | cut -c1-64)
    if [ "$(wc -c < "$work/object" | tr -d ' ')" != "$size" ]; then failed=$((failed + 1)); echo "$key har fel längd i kopian." >&2; continue; fi
    case "$key" in map-content/*)
      if printf '%s' "${key#map-content/}" | grep -Eq '^[0-9a-f]{64}$' && [ "$sum" != "${key#map-content/}" ]; then
        failed=$((failed + 1)); echo "$key stämmer inte med sin sha256 i kopian." >&2; continue
      fi ;;
    esac
    if curl -K "$work/curl.conf" -f -o /dev/null -H "x-amz-content-sha256: $sum" -H "content-type: application/octet-stream" \
        -T "$work/object" "$(base_url)/$key"; then
      restored=$((restored + 1))
    else
      failed=$((failed + 1)); echo "Uppladdningen av $key misslyckades." >&2
    fi
    rm -f "$work/object"
  done < "$work/missing"
  rm -rf "$work"
  echo "Återställt: $restored, misslyckade: $failed (objektlagringen kontrollerar varje uppladdning mot dess sha256)."
  [ "$failed" -eq 0 ]
}

case "${1:-}" in
  run) shift; run "$@" ;;
  fetch) [ $# -eq 3 ] || exit 2; fetch "$2" "$3" ;;
  plan) [ $# -eq 7 ] || exit 2; plan "$2" "$3" "$4" "$5" "$6" "$7" ;;
  restore) shift; restore "$@" ;;
  status) cat "$dir/.store-copy-status" 2>/dev/null || echo "Ingen körning ännu." ;;
  parse-listing) parse_listing ;;
  *) echo "Användning: sh /store-copy.sh run [--now] | status | restore [--dry-run]" >&2; exit 2 ;;
esac
