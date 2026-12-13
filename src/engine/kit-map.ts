/**
 * Beginner kit view: TD-1K pad geometry + GM-note → pad mapping.
 * Geometry is a first-person top-down sketch of the TD-1K (manual overview):
 * crash upper-left, ride upper-right, hats left, snare centre-left,
 * T1/T2 racked centre, floor tom right, pedals at the feet.
 */

export type PadId =
  | "KIK" | "SNR" | "T1" | "T2" | "T3" | "HH" | "HHP" | "CR" | "RD";

export interface PadGeom {
  x: number;
  y: number;
  r: number;
  kind: "drum" | "cymbal" | "pedal";
  label: string;
  limb: "hand" | "foot";
}

export const KIT_PADS: Record<PadId, PadGeom> = {
  CR:  { x: 320, y: 135, r: 72, kind: "cymbal", label: "CRASH",     limb: "hand" },
  RD:  { x: 625, y: 150, r: 82, kind: "cymbal", label: "RIDE",      limb: "hand" },
  HH:  { x: 205, y: 305, r: 62, kind: "cymbal", label: "HI-HAT",    limb: "hand" },
  T1:  { x: 412, y: 268, r: 56, kind: "drum",   label: "TOM 1",     limb: "hand" },
  T2:  { x: 540, y: 252, r: 56, kind: "drum",   label: "TOM 2",     limb: "hand" },
  T3:  { x: 655, y: 390, r: 70, kind: "drum",   label: "FLOOR TOM", limb: "hand" },
  SNR: { x: 330, y: 430, r: 80, kind: "drum",   label: "SNARE",     limb: "hand" },
  KIK: { x: 470, y: 575, r: 52, kind: "pedal",  label: "KICK",      limb: "foot" },
  HHP: { x: 215, y: 555, r: 44, kind: "pedal",  label: "HH PEDAL",  limb: "foot" },
};

/**
 * GM note → TD-1K pad. Rack toms (45/47/48/50) all land on TOM 1 because the
 * evaluator already grades them as interchangeable (areNotesEquivalent chains
 * 45-47-48-50) — a beginner hitting "a rack tom" in time is graded correct,
 * so the ring should light "a rack tom" too. Floor toms land on the floor pad.
 * Cymbal edge zones (22/26/55/52/53) fold into their bow pad like NOTE_REMAP.
 */
const NOTE_PAD: Record<number, PadId> = {
  35: "KIK", 36: "KIK",
  37: "SNR", 38: "SNR", 39: "SNR", 40: "SNR",
  41: "T3",  43: "T3",
  45: "T1",  47: "T1",  48: "T1",  50: "T1",
  22: "HH",  23: "HH",  26: "HH",  42: "HH",  46: "HH",
  44: "HHP",
  21: "CR",  49: "CR",  52: "CR",  55: "CR",  57: "CR",
  51: "RD",  53: "RD",  54: "RD",  59: "RD",
};

export function padForNote(note: number): PadId | null {
  return NOTE_PAD[note] ?? null;
}
