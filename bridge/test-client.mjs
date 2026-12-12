// Drives the REAL BridgeInput client class against the running bridge.
import { BridgeInput, webMidiAvailable } from "/tmp/mb-test/mb.mjs";

console.log("webMidiAvailable in node:", webMidiAvailable());

const bi = new BridgeInput();
const ports = await bi.init();
console.log("init resolved, ports:", JSON.stringify(ports));

let stateChanges = 0;
bi.onStateChange(() => { stateChanges++; });

const events = [];
const ok = bi.connect("0", (ev) => { events.push(ev); });
console.log("connect('0'):", ok, "| deviceName:", bi.deviceName, "| connected:", bi.connected);

// exercise the "rescan" client->server path
try { bi.ws.send(JSON.stringify({ type: "rescan" })); } catch {}

await new Promise((r) => setTimeout(r, 3000));

const noteons = events.filter((e) => e.type === "noteon");
const notes = {};
for (const e of noteons) notes[e.note] = (notes[e.note] || 0) + 1;
console.log("received events:", events.length, "| noteons:", noteons.length);
console.log("notes seen (GM: 36=kick 38=snare 42=hh):", JSON.stringify(notes));
console.log("velocities sane:", noteons.every((e) => e.velocity > 0 && e.velocity <= 127));
console.log("stateChanges fired:", stateChanges);
console.log(notes[36] > 0 && notes[38] > 0 && notes[42] > 0 ? "PASS: groove flows bridge -> TS client" : "FAIL");
bi.close();
process.exit(0);
