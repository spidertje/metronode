import { useState, useRef, useEffect } from "preact/hooks";
import type { DrumTrack } from "../engine/types";
import { parseMidiFile } from "../engine/midi-file";
import {
  saveRecentMidi,
  getRecentMidis,
  loadRecentMidi,
  deleteRecentMidi,
} from "../engine/midi-storage";
import { findApiBase } from "../utils/bridge-status";
import { getPracticeSummary, type PracticeSummary } from "../stats/practice-log";

interface Props {
  /** source carries the raw buffer so the app can re-parse alternate drum tracks */
  onLoad: (track: DrumTrack, source?: { buffer: ArrayBuffer }) => void;
}

interface SearchResult {
  path: string;
  title: string;
}

/** Bundled practice grooves — always available, offline, real drum tracks */
const STARTERS: { file: string; title: string; desc: string }[] = [
  { file: "basic-rock.mid", title: "Basic Rock Groove", desc: "90 BPM · kick+snare+8th hats" },
  { file: "paradiddle.mid", title: "Paradiddle Warm-Up", desc: "80 BPM · snare rudiment on 8ths" },
  { file: "shuffle-blues.mid", title: "Shuffle Blues", desc: "100 BPM · triplet shuffle feel" },
];

function fmtDuration(s?: number): string {
  if (!s) return "";
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, "0")}`;
}

export function SongPicker({ onLoad }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recents, setRecents] = useState<
    { filename: string; timestamp: number; meta?: { bpm?: number; durationSeconds?: number } }[]
  >([]);
  const fileRef = useRef<HTMLInputElement>(null);

  // BitMidi search state
  const [query, setQuery] = useState(() => localStorage.getItem("metronode:lastQuery") ?? "");
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  const [searching, setSearching] = useState(false);
  const [loadPath, setLoadPath] = useState<string | null>(null);
  const [searchErr, setSearchErr] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<"relevance" | "title">("relevance");
  // Results that failed to load as drum-less — mark them so the user
  // doesn't poke the same piano-only file twice.
  const [drumless, setDrumless] = useState<Set<string>>(new Set());
  const apiBaseRef = useRef<string | null | undefined>(undefined);
  const searchSeqRef = useRef(0);
  const searchAbortRef = useRef<AbortController | null>(null);

  const [summary, setSummary] = useState<PracticeSummary | null>(null);

  useEffect(() => {
    getRecentMidis().then(setRecents).catch(() => {});
    getPracticeSummary().then(setSummary).catch(() => {});
  }, []);

  /** Shared load path: parse, remember, hand to app */
  const accept = async (buffer: ArrayBuffer, filename: string) => {
    const track = parseMidiFile(buffer);
    await saveRecentMidi(filename, buffer, {
      bpm: track.bpm,
      durationSeconds: track.durationSeconds,
    });
    setRecents(await getRecentMidis());
    onLoad(track, { buffer });
  };

  const handleFile = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    setLoading(true);
    setError(null);
    try {
      const buffer = await file.arrayBuffer();
      await accept(buffer, file.name);
    } catch (err: any) {
      setError(err.message);
    }
    setLoading(false);
  };

  const [url, setUrl] = useState("");

  const handleUrl = async () => {
    if (!url.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const trimmed = url.trim();
      const response = await fetch(trimmed);
      if (!response.ok)
        throw new Error(`Failed to fetch: ${response.statusText}`);
      const buffer = await response.arrayBuffer();
      const filename =
        decodeURIComponent(trimmed.split("/").pop() || "url-file.mid");
      await accept(buffer, filename);
    } catch (err: any) {
      setError(err.message);
    }
    setLoading(false);
  };

  const handleRecent = async (filename: string) => {
    setLoading(true);
    setError(null);
    try {
      const buffer = await loadRecentMidi(filename);
      await accept(buffer, filename); // also bumps timestamp
    } catch (err: any) {
      setError(err.message);
    }
    setLoading(false);
  };

  const handleDeleteRecent = async (
    e: Event,
    filename: string
  ) => {
    e.stopPropagation();
    await deleteRecentMidi(filename);
    setRecents(await getRecentMidis());
  };

  const handleStarter = async (s: (typeof STARTERS)[number]) => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}songs/${s.file}`);
      if (!r.ok) throw new Error(`starter file missing (${r.status})`);
      const buffer = await r.arrayBuffer();
      await accept(buffer, s.title);
    } catch (err: any) {
      setError(err.message);
    }
    setLoading(false);
  };

  const doSearch = async (nextPage = 0) => {
    if (!query.trim()) return;
    const seq = ++searchSeqRef.current;
    searchAbortRef.current?.abort();
    const ctrl = new AbortController();
    searchAbortRef.current = ctrl;
    setSearching(true);
    setSearchErr(null);
    localStorage.setItem("metronode:lastQuery", query.trim());
    if (nextPage === 0) {
      setResults([]); // fresh query replaces accumulated pages
    }
    try {
      if (apiBaseRef.current === undefined) {
        apiBaseRef.current = await findApiBase();
      }
      const base = apiBaseRef.current;
      if (base === null) {
        throw new Error(
          "Search needs the local bridge: python3 bridge/bridge.py --serve"
        );
      }
      const r = await fetch(
        `${base}/api/search?q=${encodeURIComponent(query.trim())}&page=${nextPage}`,
        { signal: ctrl.signal }
      );
      const data = await r.json();
      if (seq !== searchSeqRef.current) return; // a newer search won
      if (!r.ok) throw new Error(data.error || `search failed (${r.status})`);
      setResults((prev) => {
        const seen = new Set((prev ?? []).map((x) => x.path));
        const merged = [...(prev ?? [])];
        for (const item of data.results) {
          if (!seen.has(item.path)) merged.push(item);
        }
        return merged;
      });
      setTotal(data.total);
      setPage(nextPage);
      if (data.results.length === 0 && nextPage === 0)
        setSearchErr("No results — try other words.");
    } catch (err: any) {
      if (err?.name === "AbortError" || seq !== searchSeqRef.current) return;
      if (nextPage === 0) setResults([]);
      setSearchErr(err.message);
    }
    if (seq === searchSeqRef.current) setSearching(false);
  };

  const loadResult = async (res: SearchResult) => {
    const base = apiBaseRef.current ?? "";
    setLoadPath(res.path);
    setSearchErr(null);
    try {
      const r = await fetch(
        `${base}/api/download?path=${encodeURIComponent(res.path)}`
      );
      if (!r.ok) {
        const data = await r.json().catch(() => ({}));
        throw new Error(data.error || `download failed (${r.status})`);
      }
      const buffer = await r.arrayBuffer();
      await accept(buffer, res.title);
    } catch (err: any) {
      if (/no drum track/i.test(err.message)) {
        setDrumless((prev) => new Set(prev).add(res.path));
        setSearchErr(
          `"${res.title}" has no drum track. Try a version with "drums" in the title, or another result.`
        );
      } else {
        setSearchErr(err.message);
      }
    }
    setLoadPath(null);
  };

  const shownResults =
    results === null
      ? null
      : sortMode === "title"
        ? [...results].sort((a, b) => a.title.localeCompare(b.title))
        : results;

  return (
    <div class="flex flex-col gap-4 p-6 bg-[#141414] border border-[#2a2a2a] rounded max-w-md mx-auto">
      <h2 class="text-lg text-[#f59e0b]">Find a song</h2>

      {error && <p class="text-sm text-[#ef4444]">{error}</p>}

      {/* BitMidi search */}
      <div class="flex gap-2">
        <input
          type="text"
          value={query}
          onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") doSearch(0);
          }}
          placeholder="Search 100k+ songs (BitMidi)..."
          class="flex-1 px-3 py-2 bg-[#0a0a0a] border border-[#2a2a2a] rounded text-sm text-[#e0e0e0] placeholder-[#555]"
        />
        <button
          class="px-4 py-2 bg-[#22c55e] text-[#0a0a0a] rounded text-sm font-bold hover:bg-[#16a34a]"
          onClick={() => doSearch(0)}
          disabled={searching}
        >
          {searching ? "..." : "Search"}
        </button>
      </div>

      {searchErr && <p class="text-xs text-[#ef4444]">{searchErr}</p>}

      {shownResults && shownResults.length > 0 && (
        <div class="flex flex-col gap-1">
          <div class="flex items-center gap-2 text-[10px] text-[#888] mb-0.5">
            <span>{shownResults.length}{total !== null ? ` of ${total}` : ""} results</span>
            <span class="flex-1" />
            <label class="flex items-center gap-1">
              sort
              <select
                class="bg-[#0a0a0a] border border-[#2a2a2a] rounded px-1 py-0.5 text-[10px] text-[#e0e0e0]"
                value={sortMode}
                onChange={(e) =>
                  setSortMode((e.target as HTMLSelectElement).value as "relevance" | "title")
                }
              >
                <option value="relevance">relevance</option>
                <option value="title">A–Z</option>
              </select>
            </label>
          </div>
          <div class="flex flex-col gap-1 max-h-[260px] overflow-y-auto">
            {shownResults.map((res) => (
              <button
                key={res.path}
                class="px-3 py-1.5 bg-[#1a1a1a] border border-[#2a2a2a] rounded text-xs text-left text-[#e0e0e0] hover:border-[#22c55e] hover:text-[#22c55e] transition-colors"
                onClick={() => loadResult(res)}
                disabled={loadPath !== null}
              >
                {loadPath === res.path ? "Loading..." : res.title}
                {drumless.has(res.path) && (
                  <span class="ml-2 text-[#ef4444]" title="This file has no drum track">
                    ⚠ no drums
                  </span>
                )}
              </button>
            ))}
            {total !== null && total > shownResults.length && (
              <button
                class="text-xs text-[#888] hover:text-[#e0e0e0] mt-1"
                onClick={() => doSearch(page + 1)}
                disabled={searching}
              >
                more ({total} results)
              </button>
            )}
          </div>
        </div>
      )}

      {/* Bundled starter grooves */}
      <div class="flex flex-col gap-2">
        <p class="text-xs text-[#888]">
          Starter grooves (built in — work without internet)
        </p>
        <div class="flex flex-wrap gap-2">
          {STARTERS.map((s) => (
            <button
              key={s.file}
              class="px-3 py-1.5 bg-[#1a1a1a] border border-[#2a2a2a] rounded text-xs text-left text-[#e0e0e0] hover:border-[#f59e0b] hover:text-[#f59e0b] transition-colors"
              onClick={() => handleStarter(s)}
              disabled={loading}
              title={s.desc}
            >
              {s.title}
              <span class="block text-[10px] text-[#666]">{s.desc}</span>
            </button>
          ))}
        </div>
      </div>

      <div class="flex items-center gap-2 text-[#888] text-xs">
        <div class="flex-1 h-px bg-[#2a2a2a]" />
        or your own file
        <div class="flex-1 h-px bg-[#2a2a2a]" />
      </div>

      {recents.length > 0 && (
        <div class="flex flex-col gap-2">
          <p class="text-xs text-[#888]">Recent files</p>
          <div class="flex flex-wrap gap-2">
            {recents.map((r) => (
              <button
                key={r.filename}
                class="group flex items-center gap-1 px-3 py-1 bg-[#1a1a1a] border border-[#2a2a2a] rounded text-xs text-[#e0e0e0] hover:border-[#f59e0b] hover:text-[#f59e0b] transition-colors"
                onClick={() => handleRecent(r.filename)}
                disabled={loading}
              >
                <span class="truncate max-w-[160px]">{r.filename}</span>
                {r.meta?.bpm ? (
                  <span class="text-[10px] text-[#666] group-hover:text-[#999]">
                    {r.meta.bpm} BPM
                    {r.meta.durationSeconds ? ` · ${fmtDuration(r.meta.durationSeconds)}` : ""}
                  </span>
                ) : null}
                <span
                  class="ml-1 opacity-0 group-hover:opacity-100 text-[#888] hover:text-[#ef4444] transition-opacity"
                  onClick={(e) => handleDeleteRecent(e, r.filename)}
                >
                  ×
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div class="flex flex-col gap-2">
        <input
          ref={fileRef}
          type="file"
          accept=".mid,.midi"
          onChange={handleFile}
          class="hidden"
        />
        <button
          class="px-4 py-2 bg-[#f59e0b] text-[#0a0a0a] rounded text-sm font-bold hover:bg-[#d97706]"
          onClick={() => fileRef.current?.click()}
          disabled={loading}
        >
          {loading ? "Loading..." : "Upload .mid file"}
        </button>
      </div>

      <div class="flex gap-2">
        <input
          type="text"
          value={url}
          onInput={(e) => setUrl((e.target as HTMLInputElement).value)}
          placeholder="MIDI file URL..."
          class="flex-1 px-3 py-2 bg-[#0a0a0a] border border-[#2a2a2a] rounded text-sm text-[#e0e0e0] placeholder-[#555]"
        />
        <button
          class="px-4 py-2 bg-[#2a2a2a] text-[#e0e0e0] rounded text-sm hover:bg-[#333]"
          onClick={handleUrl}
          disabled={loading}
        >
          Fetch
        </button>
      </div>

      {/* Your progress — accumulated from graded attempts */}
      {summary && summary.attempts > 0 && (
        <div class="mt-2 pt-3 border-t border-[#2a2a2a] text-xs text-[#888]">
          <div class="flex items-center gap-3">
            <span class="text-[#e0e0e0] font-bold">Your practice</span>
            <span class="flex-1" />
            {summary.streakDays > 0 && (
              <span class="text-[#f59e0b]" title="Consecutive days with practice">
                🔥 {summary.streakDays}d
              </span>
            )}
          </div>
          <div class="flex items-center gap-3 mt-1">
            <span>
              {summary.attempts} attempts · {summary.songs} song
              {summary.songs === 1 ? "" : "s"} · avg {Math.round(summary.avgAccuracy * 100)}%
            </span>
            <span class="flex items-end gap-[2px] h-4" title="Attempts per day, last 14 days">
              {(() => {
                const max = Math.max(...summary.last14, 1);
                return summary.last14.map((n, i) => (
                  <span
                    key={i}
                    class="w-1.5 bg-[#22c55e] rounded-sm"
                    style={{ height: `${Math.max(8, (n / max) * 100)}%`, opacity: n ? 0.9 : 0.15 }}
                  />
                ));
              })()}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
