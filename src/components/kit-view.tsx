import { useEffect, useRef } from "preact/hooks";
import type { MidiNote } from "../engine/types";
import { KIT_PADS, padForNote, type PadId } from "../engine/kit-map";

/** A user hit in song-time coordinates, queued by app.tsx on every note-on */
export interface KitHitEvent {
  note: number;
  /** playhead position (song seconds) at the moment of the hit */
  song: number;
}

interface KitViewProps {
  /** expected notes, sorted by time (song coordinates) */
  notes: MidiNote[];
  /** current playhead in song coordinates; undefined = not running */
  getTime: () => number | undefined;
  /** song-seconds per real-second (1 in Listen; currentBpm/track.bpm in practice) */
  songSecPerRealSec: number;
  /** practice mode: green/red flashes come from the real hit stream */
  live: boolean;
  /** queue drained every frame by this component */
  hitQueueRef: { current: KitHitEvent[] };
  /** ± tolerance in song seconds for crediting a hit to an expected note */
  matchWindowSong: number;
}

const APPROACH_REAL = 1.4; // seconds of visual lead time before a note lands
const COLOR = {
  hand: "#f59e0b",
  foot: "#38bdf8",
  ok: "#22c55e",
  bad: "#ef4444",
};

const SVGNS = "http://www.w3.org/2000/svg";
function svgEl(tag: string, attrs: Record<string, string | number>): SVGElement {
  const n = document.createElementNS(SVGNS, tag);
  for (const k in attrs) n.setAttribute(k, String(attrs[k]));
  return n;
}

export function KitView(p: KitViewProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  // latest props for the rAF loop without re-creating it on every render
  const propsRef = useRef(p);
  propsRef.current = p;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const svg = svgEl("svg", {
      viewBox: "-90 -15 1050 720",
      preserveAspectRatio: "xMidYMid meet",
    });
    svg.style.width = "100%";
    svg.style.height = "100%";
    svg.style.display = "block";

    const defs = svgEl("defs", {});
    defs.innerHTML = `
      <radialGradient id="kg-drum" cx="40%" cy="35%" r="75%">
        <stop offset="0%" stop-color="#262626"/><stop offset="100%" stop-color="#161616"/>
      </radialGradient>
      <radialGradient id="kg-cym" cx="45%" cy="40%" r="70%">
        <stop offset="0%" stop-color="#1e1e1e"/><stop offset="100%" stop-color="#141414"/>
      </radialGradient>`;
    svg.appendChild(defs);

    const flashEls = new Map<PadId, SVGElement>();
    for (const id in KIT_PADS) {
      const pad = KIT_PADS[id as PadId];
      const g = svgEl("g", {});
      g.appendChild(svgEl("ellipse", {
        cx: pad.x, cy: pad.y + pad.r * 0.28, rx: pad.r * 0.95, ry: pad.r * 0.35,
        fill: "#000", opacity: 0.35,
      }));
      if (pad.kind === "pedal") {
        g.appendChild(svgEl("rect", {
          x: pad.x - pad.r, y: pad.y - pad.r * 0.62, width: pad.r * 2,
          height: pad.r * 1.24, rx: 16, fill: "url(#kg-drum)",
          stroke: "#3a3a3a", "stroke-width": 2,
        }));
        g.appendChild(svgEl("path", {
          d: `M${pad.x - pad.r * 0.5} ${pad.y + pad.r * 0.3} q${pad.r * 0.5} -${pad.r * 0.55} ${pad.r} 0`,
          stroke: "#4a4a4a", "stroke-width": 3, fill: "none",
        }));
      } else if (pad.kind === "cymbal") {
        g.appendChild(svgEl("circle", {
          cx: pad.x, cy: pad.y, r: pad.r, fill: "url(#kg-cym)",
          stroke: "#3a3a3a", "stroke-width": 3,
        }));
        g.appendChild(svgEl("circle", {
          cx: pad.x, cy: pad.y, r: pad.r * 0.62, fill: "none",
          stroke: "#2a2a2a", "stroke-width": 2,
        }));
        g.appendChild(svgEl("circle", {
          cx: pad.x, cy: pad.y, r: pad.r * 0.14, fill: "#2f2f2f",
        }));
      } else {
        g.appendChild(svgEl("circle", {
          cx: pad.x, cy: pad.y, r: pad.r, fill: "url(#kg-drum)",
          stroke: "#3a3a3a", "stroke-width": 3,
        }));
        g.appendChild(svgEl("circle", {
          cx: pad.x, cy: pad.y, r: pad.r * 0.86, fill: "none",
          stroke: "#222", "stroke-width": 2,
        }));
      }
      const label = svgEl("text", {
        x: pad.x, y: pad.y + pad.r + 24, "text-anchor": "middle",
        fill: "#9a9a9a", "font-size": 15, "font-weight": 600,
      });
      label.textContent = pad.label;
      g.appendChild(label);
      const flash =
        pad.kind === "pedal"
          ? svgEl("rect", {
              x: pad.x - pad.r, y: pad.y - pad.r * 0.62, width: pad.r * 2,
              height: pad.r * 1.24, rx: 16, fill: "transparent",
            })
          : svgEl("circle", { cx: pad.x, cy: pad.y, r: pad.r, fill: "transparent" });
      g.appendChild(flash);
      flashEls.set(id as PadId, flash);
      svg.appendChild(g);
    }
    const ringLayer = svgEl("g", {});
    svg.appendChild(ringLayer);
    host.appendChild(svg);

    // per-pad visual state
    const flashes = new Map<PadId, { color: string; until: number }>();
    const setFlash = (pad: PadId, color: string, durMs: number) => {
      flashes.set(pad, { color, until: performance.now() + durMs });
    };

    let raf = 0;
    // demo-mode bookkeeping: only flash each expected note once
    let seenNotes: Set<string> | null = null;
    let seenArr: MidiNote[] | null = null;
    let scanFrom = 0;
    let lastArr: MidiNote[] | null = null;

    const frame = () => {
      const { notes, getTime, live, hitQueueRef, matchWindowSong, songSecPerRealSec } =
        propsRef.current;
      const now = getTime();
      const realNow = performance.now();

      if (notes !== lastArr) {
        lastArr = notes;
        scanFrom = 0;
        seenArr = null;
      }

      // apply active flashes
      for (const [pad, f] of flashes) {
        const el = flashEls.get(pad)!;
        if (realNow < f.until) {
          el.setAttribute("fill", f.color);
          el.setAttribute("opacity", "0.55");
        } else {
          el.setAttribute("opacity", "0");
        }
      }

      // drain the real hit queue (practice: user; listen: jamming along)
      const queue = hitQueueRef.current;
      if (queue.length) {
        for (const hit of queue) {
          const pad = padForNote(hit.note);
          if (!pad) continue;
          if (live) {
            // correct = expected note for this pad within the grading window
            const ok = notes.some(
              (n) =>
                padForNote(n.note) === pad &&
                Math.abs(n.time - hit.song) <= matchWindowSong
            );
            setFlash(pad, ok ? COLOR.ok : COLOR.bad, 200);
          } else {
            setFlash(pad, KIT_PADS[pad].limb === "foot" ? COLOR.foot : COLOR.hand, 160);
          }
        }
        queue.length = 0;
      }

      // approach rings + demo flashes
      while (ringLayer.firstChild) ringLayer.removeChild(ringLayer.firstChild);
      if (now !== undefined) {
        const sRatio = Math.max(0.05, songSecPerRealSec);
        const windowSong = APPROACH_REAL * sRatio;
        if (seenArr !== notes) {
          seenArr = notes;
          seenNotes = new Set();
        }
        // advance scan start past long-past notes
        while (scanFrom < notes.length && notes[scanFrom].time < now - 0.2) scanFrom++;

        for (let i = scanFrom; i < notes.length; i++) {
          const n = notes[i];
          if (n.time > now + windowSong) break;
          const pad = padForNote(n.note);
          if (!pad) continue;
          const geom = KIT_PADS[pad];
          const dt = n.time - now; // song seconds until it lands
          if (dt <= 0) {
            // demo: the app itself is playing this note → light the pad
            if (!live && seenNotes && !seenNotes.has(n.note + "@" + n.time)) {
              seenNotes.add(n.note + "@" + n.time);
              setFlash(pad, geom.limb === "foot" ? COLOR.foot : COLOR.hand, 180);
            }
            continue;
          }
          const k = Math.min(1, dt / windowSong); // 1 = far, 0 = land NOW
          const color = geom.limb === "foot" ? COLOR.foot : COLOR.hand;
          ringLayer.appendChild(
            svgEl("circle", {
              cx: geom.x, cy: geom.y, r: geom.r + k * 70, fill: "none",
              stroke: color, "stroke-width": 2 + 3 * (1 - k),
              opacity: 0.2 + 0.8 * (1 - k),
            })
          );
          if (k < 0.14) setFlash(pad, color, 90);
        }
      }

      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      host.removeChild(svg);
    };
  }, []);

  return (
    <div class="flex flex-col min-h-0 h-full">
      <div ref={hostRef} class="flex-1 min-h-0" />
      <div class="flex items-center justify-center gap-4 text-[11px] text-[#888] py-1 flex-wrap">
        <span>
          <i class="inline-block w-2.5 h-2.5 rounded-full mr-1 align-[-1px]" style="background:#f59e0b" />hands
        </span>
        <span>
          <i class="inline-block w-2.5 h-2.5 rounded-full mr-1 align-[-1px]" style="background:#38bdf8" />feet
        </span>
        <span>hit when the ring closes on the pad</span>
      </div>
    </div>
  );
}
