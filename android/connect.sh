#!/bin/sh
# Pair the installed debug app once. Future connections use pinned TLS over Wi-Fi.
set -eu
cd -- "$(dirname -- "$0")/.."
adb=${ANDROID_HOME:-"$HOME/Android/Sdk"}/platform-tools/adb
if [ ! -x "$adb" ]; then adb=adb; fi
if [ -n "${1:-}" ]; then
    "$adb" connect "$1"
    export ANDROID_SERIAL="$1"
fi
"$adb" get-state >/dev/null
python3 -B mobile_link.py "$adb"
python3 -B movie_server.py --background --no-open
"$adb" reverse --remove tcp:8743 2>/dev/null || true
printf '%s\n' 'Deutsch B1 serveri telefonga ulandi.'
