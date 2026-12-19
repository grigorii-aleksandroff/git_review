#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
profile=$(mktemp -d)
trap 'rm -rf "$profile"' EXIT
"${CHROME:-google-chrome}" --headless --disable-gpu --disable-background-networking --no-first-run --user-data-dir="$profile" --window-size=1600,1000 --force-device-scale-factor=1 --screenshot="$PWD/docs/images/cover.png" "file://$PWD/scripts/cover.html"
