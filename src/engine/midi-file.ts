/**
 * MIDI file parsing using @tonejs/midi — extracts drum track.
 */

import { Midi } from "@tonejs/midi";
import type { DrumTrack, MidiNote } from "./types";

/**
 * Fix common MIDI mapping issue:
 * - If file has many note 44 (pedal HH) but no note 42 (closed HH), remap 44→42.
 *   Many MIDI files misuse pedal HH for the main closed hi-hat pattern.
 */
function fixHiHatMapping(notes: MidiNote[]): MidiNote[] {
  const count42 = notes.filter((n) => n.note === 42).length;
  const count44 = notes.filter((n) => n.note === 44).length;

  if (count42 === 0 && count44 > 20) {
    return notes.map((n) =>
      n.note === 44 ? { ...n, note: 42 } : n
    );
  }

  return notes;
}

/** Parse a MIDI file from an ArrayBuffer.
 * opts.trackIndex selects a specific source track (for files that carry
 * several drum tracks — the picker then offers a choice). */
export function parseMidiFile(
  buffer: ArrayBuffer,
  opts?: { trackIndex?: number }
): DrumTrack {
  const midi = new Midi(buffer);

  // Candidate drum tracks: any track with a meaningful number of notes in
  // the GM drum range. Files often have several (or none).
  const drumCounts = midi.tracks.map(
    (t) => t.notes.filter((n) => n.midi >= 35 && n.midi <= 81).length
  );
  const candidates = midi.tracks
    .map((t, i) => ({
      index: i,
      name: t.name || (t.channel === 9 ? `Drums (ch ${t.channel + 1})` : `Track ${i + 1}`),
      noteCount: drumCounts[i],
    }))
    .filter((c) => c.noteCount >= 10);

  // If the file has real percussion-channel tracks, bass/pads that merely sit
  // in the same MIDI note range must not pose as drum-track choices.
  const percCandidates = candidates.filter((c) => midi.tracks[c.index].channel === 9);
  const drumCandidates = percCandidates.length ? percCandidates : candidates;

  // Find drum track: explicit choice, else channel 10 (index 9), else the
  // candidate with the most drum notes.
  let drumTrack: (typeof midi.tracks)[number] | undefined;
  if (opts?.trackIndex !== undefined && midi.tracks[opts.trackIndex]) {
    drumTrack = midi.tracks[opts.trackIndex];
  } else {
    drumTrack = midi.tracks.find((t) => t.channel === 9 && drumCounts[midi.tracks.indexOf(t)] > 0);
    if (!drumTrack && drumCandidates.length > 0) {
      const best = [...drumCandidates].sort((a, b) => b.noteCount - a.noteCount)[0];
      drumTrack = midi.tracks[best.index];
    }
  }

  if (!drumTrack || drumTrack.notes.filter((n) => n.midi >= 21 && n.midi <= 81).length === 0) {
    throw new Error("No drum track found in MIDI file");
  }

  let notes: MidiNote[] = drumTrack.notes
    .filter((n) => n.midi >= 21 && n.midi <= 81)
    .map((n) => ({
      note: n.midi,
      velocity: Math.round(n.velocity * 127),
      time: n.time,
      ticks: n.ticks,
    }))
    .sort((a, b) => a.time - b.time);

  // Auto-fix: if file uses note 44 (pedal HH) but has no note 42 (closed HH),
  // remap 44→42. Many MIDI files misuse 44 for the main hi-hat pattern.
  notes = fixHiHatMapping(notes);

  // Get BPM from tempo map
  const bpm = midi.header.tempos.length > 0 ? midi.header.tempos[0].bpm : 120;

  // Get time signature
  const ts = midi.header.timeSignatures[0];
  const timeSignature: [number, number] = ts
    ? [ts.timeSignature[0], ts.timeSignature[1]]
    : [4, 4];

  const lastNote = notes[notes.length - 1];
  const durationSeconds = lastNote ? lastNote.time + 1 : 0;

  return {
    name: drumTrack.name || midi.name || "Untitled",
    bpm: Math.round(bpm * 10) / 10,
    timeSignature,
    ppq: midi.header.ppq,
    durationSeconds,
    notes,
    // Present when the file has several plausible drum tracks so the UI can
    // offer "this file has N drum tracks — pick one".
    drumTracks:
      opts?.trackIndex === undefined && drumCandidates.length > 1 ? drumCandidates : undefined,
  };
}
