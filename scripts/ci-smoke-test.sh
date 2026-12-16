#!/usr/bin/env bash
# CI only: launch Folio on a virtual X display, make sure it is still running
# after a cold start, and save a screenshot to smoke/.
# Usage: [SMOKE_WAIT=seconds] scripts/ci-smoke-test.sh <binary> [args…]
set -uo pipefail

bin=$1; shift
mkdir -p smoke
export DISPLAY=:99
Xvfb :99 -screen 0 1440x900x24 >/dev/null 2>&1 &
xvfb=$!
sleep 2

# containers run as root without user namespaces, where WebKit's sandbox can't start
if [ "$(id -u)" = 0 ]; then export WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1; fi
export LIBGL_ALWAYS_SOFTWARE=1 NO_AT_BRIDGE=1

wait_s=${SMOKE_WAIT:-30}
"$bin" "$@" >smoke/folio.log 2>&1 &
app=$!
sleep "$wait_s"

status=0
if kill -0 "$app" 2>/dev/null; then
  echo "Folio is running after $wait_s s"
  import -window root smoke/screenshot.png || true
else
  wait "$app"; echo "Folio exited early with status $?"
  status=1
fi
if grep -E "panicked|Segmentation fault" smoke/folio.log; then status=1; fi
echo "----- log -----"; cat smoke/folio.log

kill "$app" 2>/dev/null; sleep 1; kill -9 "$app" 2>/dev/null
kill "$xvfb" 2>/dev/null
exit $status
