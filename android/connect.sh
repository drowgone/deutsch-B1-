#!/bin/sh
# Re-establish the private loopback link after Wi-Fi or wireless debugging restarts.
set -eu
cd -- "$(dirname -- "$0")/.."
adb=${ANDROID_HOME:-"$HOME/Android/Sdk"}/platform-tools/adb
if [ ! -x "$adb" ]; then adb=adb; fi
if [ -n "${1:-}" ]; then
    "$adb" connect "$1"
    export ANDROID_SERIAL="$1"
fi
"$adb" get-state >/dev/null
python3 -B movie_server.py --background --no-open
"$adb" reverse tcp:8743 tcp:8743
printf '%s\n' 'Deutsch B1 serveri telefonga ulandi.'
