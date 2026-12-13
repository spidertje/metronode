/** High-resolution timing utilities */

/** Convert BPM to seconds per beat */
export function bpmToSecondsPerBeat(bpm: number): number {
  return 60 / bpm;
}
