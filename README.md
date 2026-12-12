# DrumTutor

Interactive web-based drum tutor. Upload any MIDI file, listen to the drum part, then practice along with real-time hit detection and feedback. Connect a MIDI drum pad or use your keyboard.

**[Try it live](https://backmeupplz.github.io/drumtutor/)**

## Features

- **MIDI file upload** — drop in any `.mid` file and the app extracts the drum track automatically
- **Listen mode** — play back the drum part with scrolling notation so you can hear and see what to play
- **Practice mode** — play along at any tempo with real-time hit grading (correct / early / late / miss)
- **Auto-learn curriculum** — progressive system that breaks songs into segments and gradually increases BPM
- **MIDI input** — plug in any MIDI drum pad or electronic kit for real instrument practice
- **Firefox & Safari support** — a local MIDI bridge (`bridge/bridge.py`) feeds the kit to
  browsers without the Web MIDI API over a localhost WebSocket
- **Adjustable BPM** — slow down difficult parts and work your way up to full speed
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
pip install -r bridge/requirements.txt   # python 3.8–3.12 (rtmidi has wheels up to 3.12)
python3 bridge/bridge.py                 # or: npm run bridge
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
