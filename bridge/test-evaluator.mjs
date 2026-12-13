// Unit tests for evaluator + TD-1K zone equivalences (run after esbuild bundle)
import { evaluateSegment } from "/tmp/eval-test/eval.mjs";
import { areNotesEquivalent } from "/tmp/eval-test/eval.mjs";

let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) { pass++; console.log("  ok:", name); } else { fail++; console.log("FAIL:", name); } };

// --- TD-1K zone equivalences
t("42==22 (hh bow/edge closed)", areNotesEquivalent(42, 22));
t("46==26 (hh bow/edge open)", areNotesEquivalent(46, 26));
t("49==55 (crash bow/edge)", areNotesEquivalent(49, 55));
t("57==52 (crash2 bow/edge)", areNotesEquivalent(57, 52));
t("48==50 (tom head/rim)", areNotesEquivalent(48, 50));
t("36!=38 (kick vs snare)", !areNotesEquivalent(36, 38));

// --- evaluateSegment: timing + velocity
// bpm 120 -> beat 0.5s. expected: snare@0.5 v90, kick@1.0 v80, hat@1.5 v50
const expected = [
  { note: 38, velocity: 90, time: 0.5, ticks: 0 },
  { note: 36, velocity: 80, time: 1.0, ticks: 0 },
  { note: 42, velocity: 50, time: 1.5, ticks: 0 },
];
const hits = [
  { note: 38, velocity: 60, time: 0.52 },   // correct timing, 30 softer
  { note: 22, velocity: 80, time: 1.01 },   // edge HH note but kick expected... should NOT match kick
  { note: 36, velocity: 80, time: 1.0 },    // correct
  { note: 42, velocity: 50, time: 1.45 },   // early but within 15%? beat=0.5 -> correct window 75ms -> |−0.05|=50ms correct
];
const r = evaluateSegment(expected, hits, 0, 120, 120);
t("3 results", r.hits.length === 3);
t("snare correct", r.hits[0].quality === "correct");
t("snare velocityDelta -30", r.hits[0].velocityDelta === -30);
t("kick matched (not stolen by 22)", r.hits[1].playedNote === 36);
t("hat correct despite -50ms", r.hits[2].quality === "correct");
t("accuracy ~1.0", Math.abs(r.accuracy - 1.0) < 0.01);
t("dynamics present", r.dynamics !== null);
t("avgSignedDelta -10", Math.abs(r.dynamics.avgSignedDelta + 10) < 0.01);
t("tooSoft count 1", r.dynamics.tooSoft === 1);
t("matchedCount 3", r.dynamics.matchedCount === 3);

// --- edge note DOES match when expected is HH bow
const r2 = evaluateSegment(
  [{ note: 42, velocity: 70, time: 0.5, ticks: 0 }],
  [{ note: 22, velocity: 70, time: 0.5, time_origin: 0 }],
  0, 120, 120
);
t("22 hit matches 42 expectation (zone equiv works in evaluator)", r2.hits[0].quality === "correct");

// --- miss case
const r3 = evaluateSegment(expected, [], 0, 120, 120);
t("all misses -> accuracy 0, no dynamics", r3.accuracy === 0 && r3.dynamics === null);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
