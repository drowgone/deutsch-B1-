#!/bin/sh
# Pair only through the desktop's single-device approval flow.
set -eu
cd -- "$(dirname -- "$0")/.."
printf '%s\n' 'Platformadagi Wi-Fi belgisini bosing va ikkala ekrandagi kodni solishtiring.'
exec ./start.sh --background
