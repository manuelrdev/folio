#!/usr/bin/env bash
# CI: open every reader in a debug build of Folio on a virtual display, check that
# each one really rendered, and save a screenshot per step to e2e-out/.
# Usage: scripts/e2e/run-readers.sh <debug folio binary>
set -uo pipefail
bin=$1
here=$(cd "$(dirname "$0")" && pwd)
out=e2e-out lib=/tmp/folio-e2e-lib
mkdir -p "$out"
python3 "$here/make-test-library.py" "$lib"

# CI runners have no GPU: WebKitGTK's Skia GPU path asserts on llvmpipe, so draw on the CPU
export DISPLAY=:99 LIBGL_ALWAYS_SOFTWARE=1 NO_AT_BRIDGE=1 WEBKIT_SKIA_ENABLE_CPU_RENDERING=1 WEBKIT_DISABLE_COMPOSITING_MODE=1
Xvfb :99 -screen 0 1440x900x24 >/dev/null 2>&1 &
sleep 2
data="${XDG_DATA_HOME:-$HOME/.local/share}/app.folio.reader"

# 1st start creates the database; then point it at the test library
"$bin" >"$out/first-run.log" 2>&1 & pid=$!
for _ in $(seq 30); do [ -f "$data/library.sqlite3" ] && break; sleep 1; done
sleep 3; kill $pid; wait $pid 2>/dev/null
sqlite3 "$data/library.sqlite3" "INSERT OR REPLACE INTO settings(key,value) VALUES
  ('library_folders','[\"$lib\"]'),('autoUpdate','false'),('autoFetchMetadata','false'),('eyeComfort','false');"

steps="set:backdrop=\"galaxy\";wait:9000;diag:library;openfmt:epub~Plain;wait:3500;diag:epub;close;wait:800"
steps+=";openfmt:epub~Calibre;wait:3500;diag:epub-calibre-cover;next;wait:1500;diag:epub-calibre-text;close;wait:800"
steps+=";openfmt:pdf;wait:3500;diag:pdf;close;wait:800"
steps+=";openfmt:cbz;wait:3500;diag:cbz;close;wait:800"
steps+=";set:eyeComfort=true;openfmt:pdf;wait:3000;diag:pdf-eye-comfort;close;set:eyeComfort=false;wait:800"
[ -f "$lib/E2E Audiobook.m4b" ] && steps+=";openfmt:m4b;wait:4000;expand;wait:1500;diag:audio;close"
steps+=";probe:/tmp/folio-probe/probe.m4b;probe:/tmp/folio-probe/probe.mp3;probe:/tmp/folio-probe/probe.ogg"
log="$out/folio.log"
FOLIO_E2E="$steps" "$bin" >"$log" 2>&1 & pid=$!

# screenshot each diag step as soon as it is logged
shot=0
for _ in $(seq 120); do
  sleep 1
  n=$(grep -c '"label"' "$log" 2>/dev/null || true)
  while [ "${n:-0}" -gt "$shot" ]; do
    shot=$((shot + 1))
    label=$(grep '"label"' "$log" | sed -n "${shot}p" | sed -E 's/.*"label":"([^"]+)".*/\1/')
    import -window root "$out/$shot-$label.png" 2>/dev/null || true
  done
  grep -q "folio:e2e\] done" "$log" && break
  kill -0 $pid 2>/dev/null || break
done
kill $pid 2>/dev/null
echo "----- log -----"; cat "$log"
python3 "$here/check-diag.py" "$log"
