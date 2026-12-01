#!/bin/sh
# Installs the latest layer8 release into /Applications and opens it.
set -eu

[ "$(uname -s)" = Darwin ] || { echo "layer8 runs on macOS only" >&2; exit 1; }

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

echo "Downloading layer8…"
curl -fsSL -o "$tmp/layer8.app.tar.gz" https://github.com/crashPopeye/layer8/releases/latest/download/layer8.app.tar.gz
tar -xzf "$tmp/layer8.app.tar.gz" -C "$tmp"

rm -rf /Applications/layer8.app
mv "$tmp/layer8.app" /Applications/
echo "Installed /Applications/layer8.app"
open /Applications/layer8.app
