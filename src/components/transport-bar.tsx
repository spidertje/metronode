import { useState, useRef, useCallback } from "preact/hooks";
import type { LearningState } from "../engine/types";
import type { MidiDevice } from "../engine/midi-input";
import type { MidiSourceMode } from "../hooks/use-midi-input";
import { webMidiAvailable } from "../engine/midi-bridge";

export interface BridgeInfo {
  online: boolean;
  ports: number;
}

interface Props {
  currentBpm: number;
  targetBpm: number;
  segmentIndex: number;
  totalSegments: number;
  metronomeEnabled: boolean;
  state: LearningState;
  // MIDI
  midiConnected: boolean;
  midiDeviceName: string;
  midiDevices: MidiDevice[];
  midiError: string | null;
  midiMode?: MidiSourceMode | null;
  bridge: BridgeInfo | null;
  onMidiInit: () => void;
  onMidiConnect: (id: string) => void;
  onMidiDisconnect: () => void;
  // Calibration
  calMs: number;
  onAdjustCal: (delta: number) => void;
  calibrating: boolean;
  calReport: string | null;
  onCalibrate: () => void;
  // Controls
  onToggleMetronome: () => void;
  subdiv: "4" | "8";
  onToggleSubdiv: () => void;
  kitView: boolean;
  onToggleKit: () => void;
  onSetTargetBpm: (bpm: number) => void;
  onReset: () => void;
  // Mix
  kitVol: number;
  clickVol: number;
  onSetKitVol: (v: number) => void;
  onSetClickVol: (v: number) => void;
}

export function TransportBar({
  currentBpm,
  targetBpm,
  segmentIndex,
  totalSegments,
  metronomeEnabled,
  state,
  midiConnected,
  midiDeviceName,
  midiDevices,
  midiError,
  midiMode,
  bridge,
  onMidiInit,
  onMidiConnect,
  onMidiDisconnect,
  calMs,
  onAdjustCal,
  calibrating,
  calReport,
  onCalibrate,
  onToggleMetronome,
  subdiv,
  onToggleSubdiv,
  kitView,
  onToggleKit,
  onSetTargetBpm,
  onReset,
  kitVol,
  clickVol,
  onSetKitVol,
  onSetClickVol,
}: Props) {
  const showReset = state !== "IDLE" && state !== "SONG_LOADED";
  const [editingBpm, setEditingBpm] = useState(false);
  const [midiOpen, setMidiOpen] = useState(false);
  const [calOpen, setCalOpen] = useState(false);
  const [mixOpen, setMixOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const commitBpm = useCallback(() => {
    const val = parseInt(inputRef.current?.value ?? "", 10);
    if (!isNaN(val) && val > 0) {
      onSetTargetBpm(val);
    }
    setEditingBpm(false);
  }, [onSetTargetBpm]);

  const startEditing = useCallback(() => {
    setEditingBpm(true);
    requestAnimationFrame(() => {
      inputRef.current?.select();
    });
  }, []);

  const handleMidiClick = useCallback(() => {
    if (midiConnected) {
      onMidiDisconnect();
      return;
    }
    if (midiDevices.length === 0) {
      onMidiInit();
    }
    setMidiOpen((v) => !v);
  }, [midiConnected, midiDevices.length, onMidiInit, onMidiDisconnect]);

  // Firefox/Safari without the bridge running — the single most common
  // "no sound / no hits" cause, so say it out loud.
  const needsBridgeDown =
    !midiConnected &&
    !webMidiAvailable() &&
    bridge !== null &&
    !bridge.online;

  return (
    <div class="flex items-center gap-3 px-4 py-2 bg-[#141414] border-b border-[#2a2a2a] text-sm">
      <span class="text-[#f59e0b] font-bold">metronode</span>

      {/* MIDI selector */}
      <div class="relative">
        <button
          class={`flex items-center gap-1.5 px-2 py-0.5 rounded text-xs ${
            midiConnected
              ? "bg-[#1a2e1a] text-[#22c55e] hover:bg-[#1a3a1a]"
              : needsBridgeDown
                ? "bg-[#2e2415] text-[#f59e0b] hover:bg-[#3a2d1a]"
                : midiError
                  ? "bg-[#2e1a1a] text-[#ef4444] hover:bg-[#3a1a1a]"
                  : "bg-[#2a2a2a] text-[#888] hover:bg-[#333]"
          }`}
          onClick={handleMidiClick}
          title={
            midiConnected
              ? `${midiDeviceName} — click to disconnect`
              : needsBridgeDown
                ? "MIDI bridge not running — double-click start.command (Firefox/Safari need it)"
                : "Connect MIDI device"
          }
        >
          <span
            class={`w-1.5 h-1.5 rounded-full ${
              midiConnected
                ? "bg-[#22c55e]"
                : needsBridgeDown
                  ? "bg-[#f59e0b]"
                  : "bg-[#555]"
            }`}
          />
          {midiConnected
            ? midiDeviceName.split(" ").slice(0, 2).join(" ")
            : needsBridgeDown
              ? "start the bridge"
              : "MIDI"}
        </button>

        {midiOpen && !midiConnected && (
          <div class="absolute top-full left-0 mt-1 bg-[#1a1a1a] border border-[#333] rounded shadow-lg z-20 min-w-[200px]">
            {midiDevices.length === 0 ? (
              <div class="px-3 py-2 text-xs text-[#888]">
                {midiError ? midiError : "Detecting..."}
                <button
                  class="block mt-1 text-[#f59e0b] hover:underline"
                  onClick={() => { onMidiInit(); }}
                >
                  Refresh
                </button>
              </div>
            ) : (
              midiDevices.map((d) => (
                <button
                  key={d.id}
                  class="block w-full px-3 py-2 text-xs text-left text-[#e0e0e0] hover:bg-[#2a2a2a]"
                  onClick={() => {
                    onMidiConnect(d.id);
                    setMidiOpen(false);
                  }}
                >
                  {d.name}
                </button>
              ))
            )}
            {midiMode === "bridge" && (
              <div class="px-3 py-2 text-[10px] text-[#666] border-t border-[#333]">
                {bridge?.online ? (
                  <>
                    <span class="text-[#22c55e]">bridge running</span> —{" "}
                    {bridge.ports} MIDI input{bridge.ports === 1 ? "" : "s"} found.
                    Pick your kit above.
                  </>
                ) : (
                  <>
                    Bridge not running — double-click <code>start.command</code>{" "}
                    (or <code>python3 bridge/bridge.py --serve</code>)
                  </>
                )}
              </div>
            )}
            {bridge?.online && midiDevices.length > 1 && (
              <div class="px-3 py-1 text-[10px] text-[#666]">
                More than one input listed? Pick the one named after your
                drum kit — the bridge switches to it.
              </div>
            )}
          </div>
        )}
      </div>

      <div class="flex items-center gap-1 ml-auto">
        <span class="text-[#888]">BPM</span>
        <span class="text-[#e0e0e0] font-bold">{currentBpm}</span>
        <span class="text-[#555]">/</span>
        {editingBpm ? (
          <input
            ref={inputRef}
            type="number"
            defaultValue={targetBpm}
            class="w-12 px-1 py-0 bg-[#0a0a0a] border border-[#f59e0b] rounded text-sm text-[#e0e0e0] text-center"
            onBlur={commitBpm}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitBpm();
              if (e.key === "Escape") setEditingBpm(false);
            }}
          />
        ) : (
          <span
            class="text-[#888] cursor-pointer hover:text-[#f59e0b] border-b border-dashed border-[#555]"
            onClick={startEditing}
            title="Click to set target BPM"
          >
            {targetBpm}
          </span>
        )}
      </div>

      <div class="flex items-center gap-1">
        <span class="text-[#888]">Seg</span>
        <span class="text-[#e0e0e0] font-bold">
          {totalSegments > 0 ? segmentIndex + 1 : 0}
        </span>
        <span class="text-[#555]">/</span>
        <span class="text-[#888]">{totalSegments}</span>
      </div>

      <button
        class={`px-2 py-0.5 rounded text-xs font-bold ${
          metronomeEnabled
            ? "bg-[#f59e0b] text-[#0a0a0a]"
            : "bg-[#2a2a2a] text-[#555]"
        } hover:opacity-80`}
        onClick={onToggleMetronome}
        title="Metronome click track — ON plays a steady click, OFF silences it"
      >
        Click
      </button>

      <button
        class={`px-2 py-0.5 rounded text-xs ${
          subdiv === "8"
            ? "bg-[#3a2d1a] text-[#f59e0b]"
            : "bg-[#2a2a2a] text-[#666]"
        } hover:opacity-80`}
        onClick={onToggleSubdiv}
        title={
          subdiv === "8"
            ? "Click on the off-beat eighths too — click to go back to quarters"
            : "Also click the off-beat eighths (helps with 8th-note grooves)"
        }
      >
        8ths
      </button>

      <button
        class={`px-2 py-0.5 rounded text-xs ${
          kitView
            ? "bg-[#3a2d1a] text-[#f59e0b]"
            : "bg-[#2a2a2a] text-[#666]"
        } hover:opacity-80`}
        onClick={onToggleKit}
        title={
          kitView
            ? "Beginner kit view ON — TD-1K layout with rings that close on the beat. Click to show notation instead."
            : "Show the TD-1K kit layout with hit rings (beginner-friendly alternative to notation)"
        }
      >
        Kit
      </button>

      {/* Mix: kit vs click level */}
      <div class="relative">
        <button
          class={`px-2 py-0.5 rounded text-xs ${
            kitVol !== 1 || clickVol !== 1
              ? "bg-[#1a2e1a] text-[#22c55e] hover:bg-[#1a3a1a]"
              : "bg-[#2a2a2a] text-[#888] hover:bg-[#333]"
          }`}
          onClick={() => setMixOpen((v) => !v)}
          title="Volume mix — kit samples vs metronome click"
        >
          VOL
        </button>
        {mixOpen && (
          <div class="absolute top-full right-0 mt-1 bg-[#1a1a1a] border border-[#333] rounded shadow-lg z-20 w-[210px] px-3 py-2 text-xs text-[#888]">
            <label class="block mb-2">
              Kit
              <input
                type="range"
                min="0"
                max="1.5"
                step="0.05"
                value={kitVol}
                class="w-full accent-[#22c55e]"
                onInput={(e) =>
                  onSetKitVol(parseFloat((e.target as HTMLInputElement).value))
                }
              />
            </label>
            <label class="block">
              Click
              <input
                type="range"
                min="0"
                max="1.5"
                step="0.05"
                value={clickVol}
                class="w-full accent-[#f59e0b]"
                onInput={(e) =>
                  onSetClickVol(parseFloat((e.target as HTMLInputElement).value))
                }
              />
            </label>
          </div>
        )}
      </div>

      {/* Hit timing calibration */}
      <div class="relative">
        <button
          class={`px-2 py-0.5 rounded text-xs ${
            calMs === 0
              ? "bg-[#2a2a2a] text-[#888] hover:bg-[#333]"
              : "bg-[#1a2e1a] text-[#22c55e] hover:bg-[#1a3a1a]"
          }`}
          onClick={() => setCalOpen((v) => !v)}
          title="Hit timing calibration — if every hit reads early/late, nudge it here"
        >
          CAL {calMs > 0 ? "+" : ""}{calMs}ms
        </button>
        {calOpen && (
          <div class="absolute top-full right-0 mt-1 bg-[#1a1a1a] border border-[#333] rounded shadow-lg z-20 w-[250px] px-3 py-2 text-xs text-[#888]">
            <p class="mb-2">
              Shifts when your hits are graded. If hits consistently read
              <span class="text-[#ef4444]"> late</span>, try negative values;
              <span class="text-[#eab308]"> early</span>, positive. Start ±10–30 ms.
            </p>
            <div class="flex gap-1 mb-2">
              <button
                class="px-2 py-1 bg-[#2a2a2a] text-[#e0e0e0] rounded hover:bg-[#333]"
                onClick={() => onAdjustCal(-5)}
              >
                −5ms
              </button>
              <button
                class="px-2 py-1 bg-[#2a2a2a] text-[#e0e0e0] rounded hover:bg-[#333]"
                onClick={() => onAdjustCal(5)}
              >
                +5ms
              </button>
              {calMs !== 0 && (
                <button
                  class="px-2 py-1 bg-[#2a2a2a] text-[#888] rounded hover:bg-[#333]"
                  onClick={() => onAdjustCal(-calMs)}
                >
                  reset
                </button>
              )}
            </div>
            <button
              class={`w-full px-2 py-1.5 rounded font-bold text-xs ${
                calibrating
                  ? "bg-[#3a2d1a] text-[#f59e0b]"
                  : "bg-[#22c55e] text-[#0a0a0a] hover:bg-[#16a34a]"
              }`}
              onClick={onCalibrate}
              disabled={calibrating}
              title="Plays 16 clicks — hit your snare along with them and the offset is measured automatically"
            >
              {calibrating ? "Calibrating…" : "Auto-calibrate"}
            </button>
            <p class="mt-1 text-[10px]">
              Needs a connected MIDI kit. Plays 16 clicks — hit along, we set
              CAL from the result.
            </p>
            {calReport && (
              <p class={`mt-1 text-[10px] ${calibrating ? "text-[#f59e0b]" : "text-[#22c55e]"}`}>
                {calReport}
              </p>
            )}
          </div>
        )}
      </div>

      {showReset && (
        <button
          class="px-3 py-1 bg-[#2a2a2a] text-[#888] rounded text-xs hover:bg-[#333] hover:text-[#e0e0e0]"
          onClick={onReset}
          title="Reset — stop all audio and return to song selection"
        >
          Reset
        </button>
      )}
    </div>
  );
}
