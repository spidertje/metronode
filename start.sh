#!/bin/bash
# DrumTutor — double-click launcher (macOS) / ./start.sh on any unix.
# Starts the local MIDI bridge + app server and opens your browser.
# Requires: python3 (3.10+). One-time pip install of two small packages.

cd "$(dirname "$0")" || exit 1

# find a python
PY="$(command -v python3 || true)"
if [ -z "$PY" ]; then
  echo "python3 not found. Install Python from https://python.org and double-click again."
  read -r -p "Press Return to close..."; exit 1
fi

# check version >= 3.10
"$PY" -c 'import sys; sys.exit(0 if sys.version_info >= (3,10) else 1)' || {
  echo "This launcher needs Python 3.10 or newer (found: $($PY --version))."
  echo "Tip: install the newest python-rtmidi wheels with 'uv run --python 3.12 bridge/bridge.py --serve --open'."
  read -r -p "Press Return to close..."; exit 1
}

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
