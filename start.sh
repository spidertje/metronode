#!/bin/bash
# DrumTutor — double-click launcher (macOS) / ./start.sh on any unix.
# Starts the local MIDI bridge + app server and opens your browser.
# Requires: python3 (3.10+). One-time pip install of two small packages.

cd "$(dirname "$0")" || exit 1

# find a python — python-rtmidi (MIDI in) ships wheels up to 3.12, so
# prefer 3.10–3.12 over a newer default python3
PY=""
for cand in python3.12 python3.11 python3.10; do
  c="$(command -v "$cand" || true)"
  if [ -n "$c" ] && "$c" -c 'import sys; sys.exit(0 if (3,10) <= sys.version_info <= (3,12) else 1)'; then
    PY="$c"; break
  fi
done
if [ -z "$PY" ]; then
  c="$(command -v python3 || true)"
  if [ -n "$c" ] && "$c" -c 'import sys; sys.exit(0 if sys.version_info >= (3,10) else 1)'; then
    PY="$c"
    echo "NOTE: no Python 3.10-3.12 found. The app works, but MIDI input in"
    echo "      Firefox/Safari needs Python <=3.12. Best fix: install uv"
    echo "      (https://docs.astral.sh/uv/) and run:"
    echo "        uv run --python 3.12 bridge/bridge.py --serve --open"
    echo
  fi
fi
if [ -z "$PY" ]; then
  echo "python3 (3.10+) not found. Install Python from https://python.org and double-click again."
  read -r -p "Press Return to close..."; exit 1
fi

# one-time dependency install (websockets required; rtmidi best-effort)
"$PY" -c 'import websockets' 2>/dev/null || {
  echo "Installing websockets (first run)..."
  "$PY" -m pip install --user websockets || {
    echo "pip install failed — try: $PY -m pip install --user websockets python-rtmidi"
    read -r -p "Press Return to close..."; exit 1
  }
}
"$PY" -c 'import rtmidi' 2>/dev/null || {
  echo "Installing python-rtmidi (first run)..."
  "$PY" -m pip install --user python-rtmidi || echo "WARNING: python-rtmidi unavailable for this Python; Firefox/Safari MIDI may not work (Chrome/Edge still will)."
}

echo "Starting DrumTutor... close this window (or Ctrl-C) to stop."
exec "$PY" bridge/bridge.py --serve --open
