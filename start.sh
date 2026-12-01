#!/bin/sh
# Starts the MIDIMaster local server and opens it in the default browser (Linux and macOS).
# Web MIDI needs Chrome, Edge or another Chromium browser.
# Usage: sh start.sh [port]   (default 8020; Ctrl+C stops the server)
cd "$(dirname "$0")" || exit 1
port="${1:-8020}"
url="http://localhost:$port/"

open_browser() {
  sleep 1
  if [ "$(uname -s)" = Darwin ]; then
    open "$url"
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$url" >/dev/null 2>&1
  else
    echo "Open $url in Chrome or Edge."
  fi
}

if command -v node >/dev/null 2>&1; then
  open_browser &
  exec node serve.js "$port"
elif command -v python3 >/dev/null 2>&1; then
  echo "Node.js not found, trying Python..."
  open_browser &
  exec python3 -m http.server "$port" --bind 127.0.0.1
else
  echo "Neither Node.js nor Python 3 found. Install Node.js 20 or later from https://nodejs.org/." >&2
  exit 1
fi
