#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ "${1:-}" = "--check" ]; then
  exec ./runtime/node board.mjs --daily
fi
exec ./runtime/node board.mjs --open
