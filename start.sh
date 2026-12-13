#!/bin/bash
# Metronode — double-click launcher (macOS) / ./start.sh on any unix.
# Starts the local MIDI bridge + app server and opens your browser.
#
# Dependency strategy (system pip is blocked by PEP 668 on Arch/Fedora/Debian):
#   1. uv            -> fully isolated, best experience
#   2. system python -> used as-is if websockets+rtmidi already import
#                       (e.g. installed via pacman/apt/dnf)
#   3. local venv    -> .venv-bridge, pip is always allowed inside a venv
#   4. hint          -> distro-specific package install command

cd "$(dirname "$0")" || exit 1
VENV=".venv-bridge"

have_deps() { "$1" -c 'import websockets, rtmidi' 2>/dev/null; }

hint() {
  # best-guess distro package command for websockets + rtmidi
  if [ -r /etc/os-release ]; then
    . /etc/os-release
    case "$ID" in
      arch|cachyos|manjaro|endeavouros|garuda)
        echo "  sudo pacman -S python-websockets python-rtmidi" ;;
      fedora|rhel*)
        echo "  sudo dnf install python3-websockets python3-rtmidi" ;;
      debian|ubuntu|linuxmint|pop)
        echo "  sudo apt install python3-websockets python3-rtmidi" ;;
      *)
        echo "  use uv (https://docs.astral.sh/uv/) or your distro's python-websockets/python-rtmidi packages" ;;
    esac
  else
    echo "  use uv (https://docs.astral.sh/uv/) or your distro's python-websockets/python-rtmidi packages"
  fi
}

# 1) uv: picks its own Python 3.12 + dependencies, touches nothing system-wide.
#    Non-login shells often lack ~/.local/bin on PATH, so probe common spots.
UV=""
for u in uv "$HOME/.local/bin/uv" "$HOME/.cargo/bin/uv"; do
  if command -v "$u" >/dev/null 2>&1 || [ -x "$u" ]; then UV="$u"; break; fi
done
if [ -n "$UV" ]; then
  echo "Starting Metronode (via uv)..."
  exec "$UV" run --python 3.12 --with python-rtmidi --with 'websockets>=14' \
      python3 bridge/bridge.py --serve --open
fi

# find a python — python-rtmidi wheels go up to 3.12, so prefer 3.10-3.12
# NOTE: compare version_info[:2] — comparing the 3-tuple against (3,12) would
# reject every 3.12.x patch release (3.12.16 > (3,12) lexicographically).
PY=""
for cand in python3.12 python3.11 python3.10; do
  c="$(command -v "$cand" || true)"
  if [ -n "$c" ] && "$c" -c 'import sys; sys.exit(0 if (3,10) <= sys.version_info[:2] <= (3,12) else 1)'; then
    PY="$c"; break
  fi
done
NEW_PY_OK=0
if [ -n "$PY" ] && have_deps "$PY"; then
  # 2) system packages already provide everything (pacman/apt/dnf route)
  NEW_PY_OK=1
fi
if [ -z "$PY" ]; then
  c="$(command -v python3 || true)"
  if [ -n "$c" ] && "$c" -c 'import sys; sys.exit(0 if sys.version_info[:2] >= (3,10) else 1)'; then
    PY="$c"
    have_deps "$PY" && NEW_PY_OK=1
  fi
fi
if [ -z "$PY" ]; then
  echo "python3 (3.10+) not found. Install Python from https://python.org and double-click again."
  read -r -p "Press Return to close..."; exit 1
fi

# 3) not importable yet: build a project-local venv (immune to PEP 668).
# On Python newer than 3.12 python-rtmidi may lack wheels — best effort.
if [ "$NEW_PY_OK" != "1" ]; then
  if [ ! -x "$VENV/bin/python" ]; then
    echo "Creating local virtualenv (.venv-bridge) — first run only..."
    "$PY" -m venv "$VENV" || {
      echo "Could not create a virtualenv. Easiest fix: install uv"
      echo "(https://docs.astral.sh/uv/) and run:"
      echo "  uv run --python 3.12 bridge/bridge.py --serve --open"
      read -r -p "Press Return to close..."; exit 1
    }
  fi
  if ! have_deps "$VENV/bin/python"; then
    echo "Installing bridge dependencies into .venv-bridge (first run)..."
    "$VENV/bin/python" -m pip install -q --upgrade pip >/dev/null 2>&1
    "$VENV/bin/python" -m pip install -q 'websockets>=14' || {
      echo "pip install failed. Install system packages instead, e.g.:"
      hint
      read -r -p "Press Return to close..."; exit 1
    }
    MINOR=$("$VENV/bin/python" -c 'import sys; print(sys.version_info[1])')
    if [ "$MINOR" -le 12 ]; then
      "$VENV/bin/python" -m pip install -q python-rtmidi || \
        echo "WARNING: python-rtmidi unavailable for this Python; Firefox/Safari MIDI may not work (Chrome/Edge still will)."
    else
      # python-rtmidi ships wheels only up to 3.12; compiling from source
      # almost always fails — skip the pointless wait.
      echo "WARNING: Python 3.$MINOR has no python-rtmidi wheels; Firefox/Safari MIDI will not work with this venv (Chrome/Edge still will)."
      echo "         For full support: install uv (https://docs.astral.sh/uv/) or your distro's python-rtmidi package."
    fi
  fi
  PY="$VENV/bin/python"
fi

echo "Starting Metronode... close this window (or Ctrl-C) to stop."
exec "$PY" bridge/bridge.py --serve --open
