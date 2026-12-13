<p align="center"><img src="public/favicon.svg" alt="Metronode logo" width="96" /></p>

# Metronode

Learn drums with real songs: search 100k+ MIDI files, listen to the drum part
in scrolling notation, then practice along with real-time hit detection —
timing, calibration, and dynamics feedback — on your electronic kit or a MIDI
pad.

> **Based on [drumtutor](https://github.com/backmeupplz/drumtutor) by
> [backmeupplz](https://github.com/backmeupplz).** The app concept, core
> engine, and drum samples are theirs; this fork adds the features marked
> *(new)* below and is maintained independently. Please visit the original
> repo — see [Credits](#credits).

Run it locally with zero setup — see Quick start below.

## Quick start (no Node.js needed)

1. Download or clone this repo
2. **macOS: double-click `start.command`** (or run `./start.sh` on any system)
3. Your browser opens `http://127.0.0.1:8787/metronode/` — plug in your USB
   MIDI kit and go. Chrome/Edge use Web MIDI directly; **Firefox/Safari work
   through the bundled bridge automatically.**

Requires Python 3.10+. On first run the launcher sorts out the two bridge
packages automatically: it uses **uv** if installed, your **system packages**
if already present (e.g. `sudo pacman -S python-websockets python-rtmidi` on
Arch/CachyOS — system `pip` is blocked there by design), or otherwise creates
its own virtualenv (`.venv-bridge`) and installs into that.

## Screenshots

Find a song from 100k+ MIDI files without leaving the app:

![Search songs by name](docs/screenshots/0-search.png)

Listen mode — the drum part as scrolling notation with a playhead:

![Listen mode with drum notation](docs/screenshots/1-listen.png)

Practice mode — plays a segment and grades your hits live (timing + dynamics):

![Practice mode with live hit feedback](docs/screenshots/2-practice.png)

Beginner kit view — rings close on the TD-1K pad where the next hit belongs
(amber = hands, blue = feet); the **Kit** chip swaps back to notation:

![Beginner kit view](docs/screenshots/3-kit.png)

## Features

- **Search & download** *(new)* — built-in search across BitMidi's 100k+ free
  MIDI files (with the local server); paginate, sort, and it remembers your
  last query
- **Starter grooves** *(new)* — the bundled server also serves three
  hand-made practice MIDIs (rock beat, paradiddle, shuffle blues) that work
  even when BitMidi is down
- **MIDI file upload** — drop in any `.mid` file and the app extracts the drum
  track automatically
- **Listen mode** — play back the drum part with scrolling notation so you can
  hear and see what to play
- **Beginner kit view** *(new)* — first-person TD-1K layout instead of
  notation: approach rings close exactly on the beat over the pad to hit
  (amber = hands, blue = feet), and your real hits flash green/red in
  Practice mode. Default on; the **Kit** chip in the transport bar toggles
  it off again for notation
- **Practice mode** — play along at any tempo with real-time hit grading
  (correct / early / late / miss)
- **Auto-learn curriculum** — progressive system that breaks songs into
  segments and gradually increases BPM
- **MIDI input** — plug in any MIDI drum pad or electronic kit
- **Firefox & Safari support** *(new)* — a local MIDI bridge (`bridge/bridge.py`)
  feeds your kit to browsers without the Web MIDI API over a localhost
  WebSocket; the transport bar now shows a live bridge/kit status chip and
  lets you pick which MIDI input the bridge listens to
- **Adaptive BPM** — slow down difficult parts and work your way up to full speed
- **Latency calibration** *(new)* — per-machine hit-timing offset (CAL control)
  so grading is accurate; **Auto-calibrate** *(new)* plays 16 clicks and measures
  your pads for you
- **Practice stats** *(new)* — attempts, average accuracy, and a streak sparkline
  accumulate in the browser across sessions
- **Kit / click mixer** *(new)* — separate volume sliders for drum samples and
  the metronome
- **Dynamics feedback** *(new)* — compares your playing volume against the song
  (too loud / too soft)
- **Electronic-kit mapping** *(new)* — Roland TD-style rim/edge zones map to
  their head counterparts so every pad counts
- **Drum-track picker** *(new)* — MIDI files with several drum tracks ask which
  one you want instead of silently guessing
- **Metronome** — built-in click track with configurable time signatures and
  an 8th-note subdivision toggle *(new)*
- **Auto-listen** *(new)* — the Listen playback starts by itself the moment a
  song loads; no extra click
- **Drum notation** — color-coded note lanes with General MIDI drum mapping
- **Recent files** — quickly reload previously opened MIDI files from browser
  storage

## Tech stack

- [Preact](https://preactjs.com/) + TypeScript
- [Vite](https://vitejs.dev/) build system
- [Tailwind CSS](https://tailwindcss.com/) v4
- [Web Audio API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API) for sample playback
- [Web MIDI API](https://developer.mozilla.org/en-US/docs/Web/API/Web_MIDI_API) for drum pad input
- [@tonejs/midi](https://github.com/Tonejs/Midi) for MIDI file parsing
- Python + [python-rtmidi](https://pypi.org/project/python-rtmidi/) for the
  MIDI bridge *(new)*

## Development

```bash
npm install
npm run dev
```

Open `http://localhost:5173/metronode/` in your browser.

The bundled starter songs in `public/songs/` are generated with
`uv run --with midiutil python3 scripts/make_starters.py` — note that
midiutil's `addNote` time/duration arguments are in **quarter-note beats**,
not ticks.

## Firefox / Safari (MIDI bridge)

Firefox and Safari do not implement the Web MIDI API, so they cannot see USB
MIDI devices directly. Metronode auto-detects this and connects to a tiny
local bridge instead:

```bash
pip install -r bridge/requirements.txt   # python 3.10–3.12 (rtmidi has wheels up to 3.12)
python3 bridge/bridge.py                 # or: npm run bridge
python3 bridge/bridge.py --serve         # + app server + BitMidi search API
```

The bridge enumerates system MIDI inputs (CoreMIDI on macOS, ALSA on Linux,
WinMM on Windows) and streams them to the page over `ws://127.0.0.1:8765`.
The app picks the bridge automatically when Web MIDI is missing, if Web MIDI
is denied, or when you open the page with `?midi=bridge`. Chrome/Edge keep
using Web MIDI as before — the bridge is optional.

Test without hardware:

```bash
python3 bridge/bridge.py --fake   # synthesizes a "Fake TD-1K" input port
```

## Build

```bash
npm run build
npm run preview
```

## Credits

- **Original project & concept:** [drumtutor](https://github.com/backmeupplz/drumtutor)
  by [backmeupplz](https://github.com/backmeupplz) — the player, notation,
  sample kit, and learning engine come from there. Upstream describes the
  project as MIT but ships no LICENSE file, so treat the original code with
  its author's terms in mind (their README also lists funding links).
- **MIDI search:** [BitMidi](https://bitmidi.com) — 100k+ community MIDI
  files. Files belong to their uploaders and original copyright holders;
  download them for personal practice only.

## License

The fork's own additions (MIDI bridge, search proxy server, launcher,
latency calibration, dynamics grading, e-kit zone mapping) are MIT. Code
derived from upstream keeps its original terms as described above.
