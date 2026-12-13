import { useState, useCallback, useRef, useEffect, useMemo } from "preact/hooks";
import type { DrumTrack } from "./engine/types";
import type { AudioEngine } from "./engine/audio-engine";
import { parseMidiFile } from "./engine/midi-file";
import { useAudioEngine } from "./hooks/use-audio-engine";
import { useMidiInput } from "./hooks/use-midi-input";
import { useLearningSession } from "./hooks/use-learning-session";
import { SongPicker } from "./components/song-picker";
import { SegmentView } from "./components/segment-view";
import { SongOverview } from "./components/song-overview";
import { TransportBar, type BridgeInfo } from "./components/transport-bar";
import { KitView, type KitHitEvent } from "./components/kit-view";
import { PracticeHud } from "./components/practice-hud";
import { CurriculumPanel } from "./components/curriculum-panel";
import { probeBridge } from "./utils/bridge-status";

/** Calculate measure duration in seconds */
function measureDuration(bpm: number, timeSig: [number, number]): number {
  return (60 / bpm) * timeSig[0];
}

/** Format seconds as m:ss */
function formatTime(s: number): string {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, "0")}`;
}

const MEASURES_PER_ROW = 4;
const LISTEN_ROWS = 2;
const LISTEN_WINDOW_MEASURES = MEASURES_PER_ROW * LISTEN_ROWS;

export function App() {
  const audio = useAudioEngine();

  // Playhead animation
  const [playheadTime, setPlayheadTime] = useState<number | undefined>(undefined);
  const rafRef = useRef<number>(0);
  const playStartRef = useRef<number>(0);
  const playheadRef = useRef<number | undefined>(undefined);
  playheadRef.current = playheadTime;

  // Beginner kit view (TD-1K layout with hit rings) — default on, persisted
  const [kitView, setKitView] = useState<boolean>(
    () => localStorage.getItem("metronode:kit") !== "0"
  );
  const kitViewRef = useRef(kitView);
  kitViewRef.current = kitView;
  const toggleKit = useCallback(() => {
    setKitView((v) => {
      localStorage.setItem("metronode:kit", v ? "0" : "1");
      return !v;
    });
  }, []);
  // hits are queued for KitView's live flashes; drained every frame
  const hitQueueRef = useRef<KitHitEvent[]>([]);

  // MIDI note handler
  const handleNoteOn = useCallback(
    (note: number, velocity: number) => {
      audio.trigger(note, velocity);
      learningRef.current?.recordHit(note, velocity);
      if (kitViewRef.current && playheadRef.current !== undefined) {
        hitQueueRef.current.push({ note, song: playheadRef.current });
        if (hitQueueRef.current.length > 64) hitQueueRef.current.shift();
      }
    },
    [audio.trigger]
  );

  const midi = useMidiInput(handleNoteOn);
  const learning = useLearningSession(audio.engine);
  const learningRef = useRef(learning);
  learningRef.current = learning;

  // Bridge health probe — feeds the transport-bar status chip
  const [bridgeInfo, setBridgeInfo] = useState<BridgeInfo | null>(null);
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      const st = await probeBridge(null);
      if (!stop && st) setBridgeInfo({ online: st.online, ports: st.ports });
    };
    tick();
    const iv = setInterval(tick, 5000);
    return () => { stop = true; clearInterval(iv); };
  }, []);

  // Song bookkeeping for the drum-track chooser (#14)
  const songSourceRef = useRef<{ buffer: ArrayBuffer } | null>(null);
  const [drumChoices, setDrumChoices] = useState<
    DrumTrack["drumTracks"] | null
  >(null);
  // Audio context refused to unlock (no user gesture yet) — surface a button
  const [audioBlocked, setAudioBlocked] = useState(false);
  const pendingListenRef = useRef(false);

  /** Start a parsed track: reset chooser state and auto-start listening */
  const startTrack = useCallback(
    (
      track: DrumTrack,
      source?: { buffer: ArrayBuffer },
      engine?: AudioEngine | null
    ) => {
      songSourceRef.current = source ?? null;
      setDrumChoices(
        track.drumTracks && track.drumTracks.length > 1 ? track.drumTracks : null
      );
      learning.load(track);
      const eng = engine ?? audio.engine;
      if (eng && eng.ctx.state === "running") {
        // Clicking a result already unlocked audio — go straight to Listen
        // so the song greets the user instead of a wall of buttons. Deferred
        // one render: the learning hook only has the engine after the
        // audio-init re-render completes.
        pendingListenRef.current = true;
        setAudioBlocked(false);
      } else {
        setAudioBlocked(true);
      }
    },
    [audio, learning]
  );

  // Fire the deferred auto-listen once the engine is wired into the hook
  useEffect(() => {
    if (
      pendingListenRef.current &&
      learning.session.state === "SONG_LOADED" &&
      audio.loaded
    ) {
      pendingListenRef.current = false;
      learning.listen(0);
    }
  }, [audio.loaded, learning.session.state]);

  // Auto-init audio on song load
  const handleSongLoad = useCallback(
    async (track: DrumTrack, source?: { buffer: ArrayBuffer }) => {
      // audio.init() returns the live engine (the audio.engine ref is still
      // null during the render that kicked this off).
      const eng = audio.engine ?? (await audio.init());
      startTrack(track, source, eng);
    },
    [audio, startTrack]
  );

  const chooseDrumTrack = useCallback(
    (index: number) => {
      const src = songSourceRef.current;
      if (!src) return;
      try {
        const t2 = parseMidiFile(src.buffer, { trackIndex: index });
        // Re-parse with an explicit track doesn't re-report candidates —
        // carry the existing list so the user can keep switching.
        t2.drumTracks = drumChoices ?? undefined;
        startTrack(t2, src);
      } catch {
        /* track had no usable notes — keep current selection */
      }
    },
    [startTrack, drumChoices]
  );

  // Clear the chooser when we fall back to the picker
  useEffect(() => {
    if (learning.session.state === "IDLE") {
      setDrumChoices(null);
      setAudioBlocked(false);
    }
  }, [learning.session.state]);

  // Spacebar pauses/resumes listen mode
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      e.preventDefault();

      const s = learningRef.current;
      if (s.session.state === "LISTENING") {
        if (s.listenPaused) s.resumeListen();
        else s.pauseListen();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Auto-init audio on MIDI detect — but never let a stalled audio unlock
  // block MIDI device discovery
  const handleMidiInit = useCallback(async () => {
    const audioP = audio.loaded ? null : audio.init();
    await midi.init();
    if (audioP) await audioP;
  }, [audio, midi.init]);

  // Animate playhead
  useEffect(() => {
    const state = learning.session.state;

    if (state === "LISTENING") {
      if (learning.listenPaused) {
        setPlayheadTime(learning.getListenPosition());
        cancelAnimationFrame(rafRef.current);
        return;
      }

      const animate = () => {
        setPlayheadTime(learning.getListenPosition());
        rafRef.current = requestAnimationFrame(animate);
      };
      rafRef.current = requestAnimationFrame(animate);
      return () => cancelAnimationFrame(rafRef.current);
    }

    // Segment listen playhead (preview)
    if (learning.segmentListening) {
      const animate = () => {
        setPlayheadTime(learning.getSegmentListenPosition());
        rafRef.current = requestAnimationFrame(animate);
      };
      rafRef.current = requestAnimationFrame(animate);
      return () => cancelAnimationFrame(rafRef.current);
    }

    if (state !== "PLAYING" && state !== "PREP_COUNT") {
      cancelAnimationFrame(rafRef.current);
      if (state !== "EVALUATE") setPlayheadTime(undefined);
      return;
    }

    if (state === "PLAYING" && audio.engine) {
      playStartRef.current = audio.engine.currentTime;
      const segment = learning.currentSegment;
      if (!segment || !learning.session.track) return;

      const bpmRatio = learning.session.track.bpm / learning.currentBpm;

      const animate = () => {
        if (!audio.engine) return;
        const elapsed = audio.engine.currentTime - playStartRef.current;
        const scaledTime = segment.startTime + elapsed / bpmRatio;
        setPlayheadTime(scaledTime);
        rafRef.current = requestAnimationFrame(animate);
      };
      rafRef.current = requestAnimationFrame(animate);
    }

    return () => cancelAnimationFrame(rafRef.current);
  }, [learning.session.state, learning.listenPaused, learning.segmentListening]);

  const segment = learning.currentSegment;
  const track = learning.session.track;
  const isAutoMode = learning.session.autoLearn !== null;

  // Listen window: page-based scrolling
  const listenWindowRef = useRef<{ start: number; end: number } | null>(null);

  const listenRows = useMemo(() => {
    if (!track || learning.session.state !== "LISTENING") {
      listenWindowRef.current = null;
      return null;
    }

    const measDur = measureDuration(track.bpm, track.timeSignature);
    const pos = playheadTime ?? 0;
    const pageMeasures = MEASURES_PER_ROW * LISTEN_ROWS;
    const pageDur = pageMeasures * measDur;

    let windowStart: number;
    const cur = listenWindowRef.current;

    if (cur && pos >= cur.start && pos < cur.end) {
      windowStart = cur.start;
    } else {
      const pagIndex = Math.max(0, Math.floor(pos / pageDur));
      windowStart = pagIndex * pageDur;
      listenWindowRef.current = { start: windowStart, end: windowStart + pageDur };
    }

    const rows: { start: number; end: number; notes: typeof track.notes }[] = [];
    for (let r = 0; r < LISTEN_ROWS; r++) {
      const rowStart = windowStart + r * MEASURES_PER_ROW * measDur;
      const rowEnd = rowStart + MEASURES_PER_ROW * measDur;
      const notes = track.notes.filter(
        (n) => n.time >= rowStart - 0.001 && n.time < rowEnd + 0.001
      );
      rows.push({ start: rowStart, end: rowEnd, notes });
    }

    return rows;
  }, [track, learning.session.state, playheadTime]);

  const seekRelative = useCallback(
    (measures: number) => {
      if (!track) return;
      const measDur = measureDuration(track.bpm, track.timeSignature);
      const pos = learning.getListenPosition();
      const newPos = pos + measures * measDur;
      listenWindowRef.current = null;
      learning.seekListen(newPos);
      if (learning.listenPaused) {
        setPlayheadTime(newPos);
      }
    },
    [track, learning]
  );

  const handleListenTimeClick = useCallback(
    (time: number) => {
      listenWindowRef.current = null;
      learning.seekListen(time);
      setPlayheadTime(time);
    },
    [learning]
  );

  const handleListenSegmentSelect = useCallback(
    (index: number) => {
      const seg = learning.session.segments[index];
      if (!seg) return;
      listenWindowRef.current = null;
      learning.seekListen(seg.startTime);
      setPlayheadTime(seg.startTime);
    },
    [learning]
  );

  const listenSegmentIndex = useMemo(() => {
    if (learning.session.state !== "LISTENING" || playheadTime == null) return -1;
    const segs = learning.session.segments;
    for (let i = segs.length - 1; i >= 0; i--) {
      if (playheadTime >= segs[i].startTime) return i;
    }
    return 0;
  }, [learning.session.state, learning.session.segments, playheadTime]);

  const handleSwitchToPractice = useCallback(() => {
    if (learning.session.state === "SONG_LOADED") {
      learning.switchToPractice(0);
      return;
    }
    const idx = listenSegmentIndex >= 0 ? listenSegmentIndex : 0;
    learning.switchToPractice(idx);
  }, [learning, listenSegmentIndex]);

  const handleSwitchToListen = useCallback(() => {
    const seg = learning.currentSegment;
    listenWindowRef.current = null;
    learning.listen(seg?.startTime ?? 0);
  }, [learning]);

  const handleAutoLearnJumpToStep = useCallback(
    (stepIndex: number) => {
      learning.jumpToAutoStep(stepIndex);
    },
    [learning]
  );

  return (
    <div class="flex flex-col h-full">
      <TransportBar
        currentBpm={learning.currentBpm}
        targetBpm={learning.targetBpm}
        segmentIndex={learning.session.currentSegmentIndex}
        totalSegments={learning.session.segments.length}
        metronomeEnabled={learning.metronomeOn}
        state={learning.session.state}
        midiConnected={midi.connected}
        midiDeviceName={midi.deviceName}
        midiDevices={midi.devices}
        midiError={midi.error}
        midiMode={midi.mode}
        bridge={bridgeInfo}
        onMidiInit={handleMidiInit}
        onMidiConnect={midi.connect}
        onMidiDisconnect={midi.disconnect}
        calMs={learning.calMs}
        onAdjustCal={learning.adjustCalMs}
        calibrating={learning.calibrating}
        calReport={learning.calReport}
        onCalibrate={learning.startCalibration}
        onToggleMetronome={learning.toggleMetronome}
        subdiv={learning.subdiv}
        onToggleSubdiv={learning.toggleSubdiv}
        kitView={kitView}
        onToggleKit={toggleKit}
        onSetTargetBpm={learning.setTargetBpm}
        onReset={learning.stop}
        kitVol={audio.mix.kit}
        clickVol={audio.mix.click}
        onSetKitVol={audio.setKitVolume}
        onSetClickVol={audio.setClickVolume}
      />

      {/* Multi-drum-track files: let the user pick the right part */}
      {drumChoices && learning.session.state !== "IDLE" && (
        <div class="px-4 py-1.5 bg-[#161616] border-b border-[#2a2a2a] text-xs text-[#888] flex items-center gap-2 flex-wrap">
          <span>This file has {drumChoices.length} drum tracks:</span>
          {drumChoices.map((c) => (
            <button
              key={c.index}
              class="px-2 py-0.5 rounded bg-[#2a2a2a] text-[#e0e0e0] hover:bg-[#333] hover:text-[#f59e0b]"
              onClick={() => chooseDrumTrack(c.index)}
              title={`Use "${c.name}" — ${c.noteCount} notes`}
            >
              {c.name} ({c.noteCount})
            </button>
          ))}
          <span class="text-[10px] text-[#666]">
            click one to switch — the auto-pick is the busiest track
          </span>
        </div>
      )}

      {/* Audio unlock fallback — browser refused to start sound */}
      {audioBlocked && audio.engine && (
        <button
          class="fixed bottom-20 left-1/2 -translate-x-1/2 z-30 px-4 py-2 bg-[#f59e0b] text-[#0a0a0a] rounded font-bold text-sm shadow-lg"
          onClick={async () => {
            const eng = audio.engine!;
            await eng.resume();
            if (eng.ctx.state === "running") {
              setAudioBlocked(false);
              if (learning.session.state === "SONG_LOADED") learning.listen(0);
            }
          }}
        >
          🔊 Click to enable sound
        </button>
      )}

      <div class="flex-1 flex flex-col overflow-hidden">
        {/* Song picker — only in IDLE */}
        {learning.session.state === "IDLE" && (
          <div class="flex flex-col gap-4 p-4">
            <SongPicker onLoad={handleSongLoad} />
          </div>
        )}

        {/* Windowed listen view — 2 rows of 4 measures */}
        {learning.session.state === "LISTENING" && track && listenRows && (
          <div class={"flex flex-col p-2 min-h-0 " + (kitView ? "shrink-0" : "flex-1")}>
            <div class="flex items-center gap-3 px-2 pb-1 text-xs text-[#888]">
              <span>{formatTime(playheadTime ?? 0)}</span>
              <div class="flex-1 h-1.5 bg-[#2a2a2a] rounded relative cursor-pointer"
                onClick={(e) => {
                  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  const frac = (e.clientX - rect.left) / rect.width;
                  const t = frac * track.durationSeconds;
                  learning.seekListen(t);
                  setPlayheadTime(t);
                }}>
                <div
                  class="h-full bg-[#f59e0b] rounded pointer-events-none"
                  style={{
                    width: `${((playheadTime ?? 0) / track.durationSeconds) * 100}%`,
                  }}
                />
              </div>
              <span>{formatTime(track.durationSeconds)}</span>
            </div>

            {!kitView && (
            <div class="flex-1 flex flex-col gap-0 min-h-0">
              {listenRows.map((row, i) => (
                <div key={i} class="flex-1 min-h-0">
                  <SegmentView
                    notes={row.notes}
                    startTime={row.start}
                    endTime={row.end}
                    bpm={track.bpm}
                    timeSig={track.timeSignature}
                    playheadTime={playheadTime}
                    onTimeClick={handleListenTimeClick}
                  />
                </div>
              ))}
            </div>
            )}

            {learning.listenPaused && (
              <div class="flex items-center justify-center gap-3 pt-1">
                <button
                  class="px-3 py-1 bg-[#2a2a2a] text-[#e0e0e0] rounded text-xs hover:bg-[#333]"
                  onClick={() => seekRelative(-LISTEN_WINDOW_MEASURES)}
                >
                  &laquo; {LISTEN_WINDOW_MEASURES} bars
                </button>
                <button
                  class="px-3 py-1 bg-[#2a2a2a] text-[#e0e0e0] rounded text-xs hover:bg-[#333]"
                  onClick={() => seekRelative(-1)}
                >
                  &lsaquo; 1 bar
                </button>
                <button
                  class="px-3 py-1 bg-[#2a2a2a] text-[#e0e0e0] rounded text-xs hover:bg-[#333]"
                  onClick={() => seekRelative(1)}
                >
                  1 bar &rsaquo;
                </button>
                <button
                  class="px-3 py-1 bg-[#2a2a2a] text-[#e0e0e0] rounded text-xs hover:bg-[#333]"
                  onClick={() => seekRelative(LISTEN_WINDOW_MEASURES)}
                >
                  {LISTEN_WINDOW_MEASURES} bars &raquo;
                </button>
              </div>
            )}
          </div>
        )}

        {/* Beginner kit view — TD-1K layout, rings close on the beat */}
        {kitView && track && learning.session.state !== "IDLE" && (
          <div class="flex-1 p-2 min-h-0">
            <KitView
              notes={
                learning.session.state === "LISTENING"
                  ? track.notes
                  : segment?.notes ?? []
              }
              getTime={() => playheadRef.current}
              songSecPerRealSec={
                learning.session.state === "LISTENING"
                  ? 1
                  : learning.currentBpm / track.bpm
              }
              live={learning.session.state === "PLAYING"}
              hitQueueRef={hitQueueRef}
              matchWindowSong={0.25 * (60 / track.bpm)}
            />
          </div>
        )}

        {/* Segment Notation View (practice mode) */}
        {!kitView &&
          segment &&
          learning.session.state !== "IDLE" &&
          learning.session.state !== "LISTENING" &&
          track &&
          (() => {
            const measDur = measureDuration(track.bpm, track.timeSignature);
            const segMeasures = Math.ceil((segment.endTime - segment.startTime) / measDur);
            const isPlayingOrEval =
              learning.session.state === "PLAYING" || learning.session.state === "EVALUATE";
            const showHitResults = isPlayingOrEval ? learning.hitResults : undefined;
            const showExtraHits = isPlayingOrEval ? learning.extraHits : undefined;

            // Single segment fits in one row
            if (segMeasures <= MEASURES_PER_ROW) {
              return (
                <div class="flex-1 p-2">
                  <SegmentView
                    notes={segment.notes}
                    startTime={segment.startTime}
                    endTime={segment.endTime}
                    bpm={track.bpm}
                    timeSig={track.timeSignature}
                    playheadTime={playheadTime}
                    hitResults={showHitResults}
                    extraHits={showExtraHits}
                  />
                </div>
              );
            }

            // Multi-row: split into rows of MEASURES_PER_ROW, paged by playhead
            const totalRows = Math.ceil(segMeasures / MEASURES_PER_ROW);
            const maxVisibleRows = 3;
            const rowDur = MEASURES_PER_ROW * measDur;

            // Determine which page of rows to show based on playhead
            let pageStartRow = 0;
            if (playheadTime != null && playheadTime >= segment.startTime) {
              const elapsed = playheadTime - segment.startTime;
              const currentRow = Math.floor(elapsed / rowDur);
              pageStartRow = Math.max(0, Math.min(
                currentRow - Math.floor(maxVisibleRows / 2),
                totalRows - maxVisibleRows
              ));
            }
            pageStartRow = Math.max(0, pageStartRow);
            const visibleRows = Math.min(maxVisibleRows, totalRows);

            // Build rows with global note indices for hitResults mapping
            const rows: { start: number; end: number; notes: typeof segment.notes; globalIndices: number[] }[] = [];
            for (let r = 0; r < totalRows; r++) {
              const rowStart = segment.startTime + r * rowDur;
              const rowEnd = Math.min(rowStart + rowDur, segment.endTime);
              const rowNotes: typeof segment.notes = [];
              const globalIndices: number[] = [];
              for (let ni = 0; ni < segment.notes.length; ni++) {
                const n = segment.notes[ni];
                if (n.time >= rowStart - 0.001 && n.time < rowEnd + 0.001) {
                  rowNotes.push(n);
                  globalIndices.push(ni);
                }
              }
              rows.push({ start: rowStart, end: rowEnd, notes: rowNotes, globalIndices });
            }

            const visibleSlice = rows.slice(pageStartRow, pageStartRow + visibleRows);

            return (
              <div class="flex-1 flex flex-col p-2 min-h-0 gap-0">
                {visibleSlice.map((row, i) => {
                  // Remap hitResults: global segment indices → row-local indices
                  let rowHitResults: Map<number, import("./engine/types").HitResult> | undefined;
                  if (showHitResults) {
                    rowHitResults = new Map();
                    for (let ni = 0; ni < row.globalIndices.length; ni++) {
                      const hr = showHitResults.get(row.globalIndices[ni]);
                      if (hr) rowHitResults.set(ni, hr);
                    }
                  }
                  // Filter extra hits to this row's time range
                  const rowExtraHits = showExtraHits?.filter(
                    (eh) => eh.songTime >= row.start - 0.001 && eh.songTime < row.end + 0.001
                  );
                  return (
                    <div key={pageStartRow + i} class="flex-1 min-h-0">
                      <SegmentView
                        notes={row.notes}
                        startTime={row.start}
                        endTime={row.end}
                        bpm={track.bpm}
                        timeSig={track.timeSignature}
                        playheadTime={playheadTime}
                        hitResults={rowHitResults}
                        extraHits={rowExtraHits}
                      />
                    </div>
                  );
                })}
                {totalRows > maxVisibleRows && (
                  <div class="text-[10px] text-[#666] text-center py-0.5">
                    Rows {pageStartRow + 1}-{pageStartRow + visibleRows} of {totalRows}
                  </div>
                )}
              </div>
            );
          })()}
      </div>

      <PracticeHud
        state={learning.session.state}
        statusMessage={learning.session.statusMessage}
        accuracy={learning.session.lastResult?.accuracy ?? null}
        dynamics={learning.session.lastResult?.dynamics ?? null}
        streak={learning.session.streak}
        listenPaused={learning.listenPaused}
        autoLearn={learning.session.autoLearn}
        onPlay={learning.beginPlaying}
        onNext={learning.goNext}
        onListen={learning.listen}
        onListenSegment={learning.listenSegment}
        onPauseListen={learning.pauseListen}
        onResumeListen={learning.resumeListen}
        onSwitchToListen={handleSwitchToListen}
        onSwitchToPractice={handleSwitchToPractice}
        onStartAutoLearn={learning.startAutoLearn}
        onStopAutoLearn={learning.stopAutoLearn}
        onPauseAutoLearn={learning.pauseAutoLearn}
        onResumeAutoLearn={learning.resumeAutoLearn}
        autoLearnPaused={learning.autoLearnPaused}
      />

      {/* Curriculum panel in auto-learn mode */}
      {isAutoMode && learning.session.autoLearn && (
        <CurriculumPanel
          curriculum={learning.session.autoLearn.curriculum}
          currentStepIndex={learning.session.autoLearn.currentStepIndex}
          onJumpToStep={handleAutoLearnJumpToStep}
        />
      )}

      {/* Song overview in manual mode */}
      {!isAutoMode && learning.session.segments.length > 0 && (
        <SongOverview
          segments={learning.session.segments}
          currentIndex={learning.session.state === "LISTENING" ? listenSegmentIndex : learning.session.currentSegmentIndex}
          passedSegments={learning.session.passedSegments}
          onSelect={learning.session.state === "LISTENING" ? handleListenSegmentSelect : learning.goToSegment}
        />
      )}
    </div>
  );
}
