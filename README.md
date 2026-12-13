# DrumTutor

Interactive web-based drum tutor. Search 100k+ songs, listen to the drum
part, then practice along with real-time hit detection and feedback.
Connect a MIDI drum pad or use your keyboard.

Run it locally with zero setup — see Quick start below.

## Quick start (no Node.js needed)

1. Download or clone this repo
2. **macOS: double-click `start.command`** (or run `./start.sh` on any system)
3. Your browser opens `http://127.0.0.1:8787/drumtutor/` — plug in your USB
   MIDI kit and go. Chrome/Edge use Web MIDI directly; **Firefox/Safari work
   through the bundled bridge automatically.**

Requires Python 3.10+ (the launcher installs two small packages on first run).

## Screenshots

Find a song from 100k+ MIDI files without leaving the app:

![Search songs by name](docs/screenshots/0-search.png)

Listen mode — the drum part as scrolling notation with a playhead:

![Listen mode with drum notation](docs/screenshots/1-listen.png)

Practice mode — plays a segment and grades your hits live (timing + dynamics):

![Practice mode with live hit feedback](docs/screenshots/2-practice.png)

## Features

- **Search & download** — built-in search across BitMidi's 100k+ free MIDI
  files (with the local server); one click loads a song
- **MIDI file upload** — drop in any `.mid` file and the app extracts the drum track automatically
- **Listen mode** — play back the drum part with scrolling notation so you can hear and see what to play
- **Practice mode** — play along at any tempo with real-time hit grading (correct / early / late / miss)
- **Auto-learn curriculum** — progressive system that breaks songs into segments and gradually increases BPM
- **MIDI input** — plug in any MIDI drum pad or electronic kit for real instrument practice
- **Firefox & Safari support** — a local MIDI bridge (`bridge/bridge.py`) feeds the kit to
  browsers without the Web MIDI API over a localhost WebSocket
- **Adaptive BPM** — slow down difficult parts and work your way up to full speed
- **Latency calibration** — per-machine hit-timing offset (CAL control) so grading is accurate
- **Dynamics feedback** — compares your playing volume against the song (too loud / too soft)
- **Metronome** — built-in click track with configurable time signatures
- **Drum notation** — color-coded note lanes with General MIDI drum mapping
- **Recent files** — quickly reload previously opened MIDI files from browser storage

## Tech stack

- [Preact](https://preactjs.com/) + TypeScript
- [Vite](https://vitejs.dev/) build system
- [Tailwind CSS](https://tailwindcss.com/) v4
- [Web Audio API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API) for sample playback
- [Web MIDI API](https://developer.mozilla.org/en-US/docs/Web/API/Web_MIDI_API) for drum pad input
- [@tonejs/midi](https://github.com/Tonejs/Midi) for MIDI file parsing

## Development

```bash
npm install
npm run dev
```

Open `http://localhost:5173/drumtutor/` in your browser.

## Firefox / Safari (MIDI bridge)

Firefox and Safari do not implement the Web MIDI API, so they cannot see USB
MIDI devices directly. DrumTutor auto-detects this and connects to a tiny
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

## License

MIT
