#!/usr/bin/env python3
"""Generate the bundled starter MIDI files in public/songs/.

Hand-built practice grooves (not transcriptions of real songs) so they are
license-clean and guaranteed to contain a proper GM drum track:

  basic-rock.mid     basic rock groove, 90 BPM, 8 bars
  paradiddle.mid     paradiddle warm-up on snare, 80 BPM, 8 bars
  shuffle-blues.mid  shuffle/blues feel (triplet eighths), 100 BPM, 8 bars

NOTE: midiutil's time/duration arguments are in QUARTER NOTES (beats),
not ticks — pass fractional beats.

Run with:
  uv run --with midiutil python3 scripts/make_starters.py
"""

import os
from midiutil import MIDIFile

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                   "public", "songs")

# GM drum notes
KICK, SNARE, TOM_HI, CRASH, HHC, HHO = 36, 38, 48, 49, 42, 46

Q = 1.0        # one quarter note
E = 1 / 2      # eighth
T = 2 / 3      # triplet eighth (shuffle)
S = 1 / 4      # sixteenth


def make(name, title, bpm, events):
    """events: list of (beat, note, velocity, duration_beats)"""
    mf = MIDIFile(1)
    track = 0
    mf.addTrackName(track, 0, title)
    mf.addTempo(track, 0, bpm)
    for beat, note, vel, dur in sorted(events):
        mf.addNote(track, 9, note, beat, dur, vel)
    path = os.path.join(OUT, name)
    with open(path, "wb") as f:
        mf.writeFile(f)
    print(f"wrote {path} ({os.path.getsize(path)} bytes, {len(events)} notes)")


def basic_rock():
    ev = []
    for bar in range(8):
        b = float(bar * 4)
        if bar in (0, 4):
            ev.append((b, CRASH, 110, Q))
        for e in range(8):
            ev.append((b + e * E, HHC, 90 if e % 2 == 0 else 70, E))
        ev.append((b, KICK, 115, Q))
        ev.append((b + 2 * Q, KICK, 105, Q))
        ev.append((b + Q, SNARE, 110, Q))
        ev.append((b + 3 * Q, SNARE, 110, Q))
        if bar in (3, 7):
            for k, note in enumerate([SNARE, TOM_HI, TOM_HI, SNARE]):
                ev.append((b + 3 * Q + k * S, note, 90 + k * 5, S))
    make("basic-rock.mid", "Basic Rock Groove", 90, ev)


def paradiddle():
    ev = []
    for bar in range(8):
        b = float(bar * 4)
        # paradiddle: R L R R | L R L L on eighths, R = accented
        pattern = [1, 0, 1, 1, 0, 1, 0, 0]
        for e in range(8):
            ev.append((b + e * E, SNARE, 105 if pattern[e] else 75, E))
        for q in range(4):
            ev.append((b + q * Q, HHC, 80, Q))
        if bar % 2 == 0:
            ev.append((b, KICK, 100, Q))
    make("paradiddle.mid", "Paradiddle Warm-Up", 80, ev)


def shuffle_blues():
    ev = []
    for bar in range(8):
        b = float(bar * 4)
        # hats on triplet eighths: 0, 2/3, 1, 1+2/3, ...
        for e in range(8):
            beat = b + (e // 2) * Q + (e % 2) * T
            ev.append((beat, HHC, 85 if e % 2 == 0 else 65, E))
        ev.append((b, KICK, 110, Q))
        ev.append((b + Q + T, KICK, 85, Q))     # pushed kick
        ev.append((b + Q, SNARE, 105, Q))
        ev.append((b + 3 * Q, SNARE, 105, Q))
        if bar in (0, 4):
            ev.append((b, CRASH, 105, Q))
        if bar == 7:
            ev.append((b + 4 * Q - T, HHO, 95, Q))
    make("shuffle-blues.mid", "Shuffle Blues", 100, ev)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    basic_rock()
    paradiddle()
    shuffle_blues()
