import { useState, useRef, useEffect } from "preact/hooks";
import type { DrumTrack } from "../engine/types";
import { parseMidiFile } from "../engine/midi-file";
import {
  saveRecentMidi,
  getRecentMidis,
  loadRecentMidi,
  deleteRecentMidi,
} from "../engine/midi-storage";

interface Props {
  onLoad: (track: DrumTrack) => void;
}

interface SearchResult {
  path: string;
  title: string;
}

/**
 * Locate the local bridge's HTTP API: same-origin when served by the
 * bridge itself, else the default bridge port (dev server on 5173, etc).
 */
async function findApiBase(): Promise<string | null> {
  const candidates = ["", "http://127.0.0.1:8787"];
  for (const c of candidates) {
    try {
      const r = await fetch(`${c}/api/status`, { signal: AbortSignal.timeout(1500) });
      if (r.ok) return c;
    } catch {
      /* try next */
    }
  }
  return null;
}

export function SongPicker({ onLoad }: Props) {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recents, setRecents] = useState<
    { filename: string; timestamp: number }[]
  >([]);
  const fileRef = useRef<HTMLInputElement>(null);

  // BitMidi search state
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  const [searching, setSearching] = useState(false);
  const [loadPath, setLoadPath] = useState<string | null>(null);
  const [searchErr, setSearchErr] = useState<string | null>(null);
  const apiBaseRef = useRef<string | null | undefined>(undefined);
  const searchSeqRef = useRef(0);
  const searchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    getRecentMidis().then(setRecents).catch(() => {});
  }, []);

  const handleFile = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    setLoading(true);
    setError(null);
    try {
      const buffer = await file.arrayBuffer();
      const track = parseMidiFile(buffer);
      await saveRecentMidi(file.name, buffer);
      setRecents(await getRecentMidis());
      onLoad(track);
    } catch (err: any) {
      setError(err.message);
    }
    setLoading(false);
  };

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
      const track = parseMidiFile(buffer);
      const filename =
        decodeURIComponent(trimmed.split("/").pop() || "url-file.mid");
      await saveRecentMidi(filename, buffer);
      setRecents(await getRecentMidis());
      onLoad(track);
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
      const track = parseMidiFile(buffer);
      await saveRecentMidi(filename, buffer); // bump timestamp
      setRecents(await getRecentMidis());
      onLoad(track);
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

  const doSearch = async (nextPage = 0) => {
    if (!query.trim()) return;
    const seq = ++searchSeqRef.current;
    searchAbortRef.current?.abort();
    const ctrl = new AbortController();
    searchAbortRef.current = ctrl;
    setSearching(true);
    setSearchErr(null);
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
      setResults(data.results);
      setTotal(data.total);
      setPage(nextPage);
      if (data.results.length === 0) setSearchErr("No results — try other words.");
    } catch (err: any) {
      if (err?.name === "AbortError" || seq !== searchSeqRef.current) return;
      setResults([]);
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
      const track = parseMidiFile(buffer);
      await saveRecentMidi(res.title, buffer);
      setRecents(await getRecentMidis());
      onLoad(track);
    } catch (err: any) {
      setSearchErr(err.message);
    }
    setLoadPath(null);
  };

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

      {results && results.length > 0 && (
        <div class="flex flex-col gap-1 max-h-[260px] overflow-y-auto">
          {results.map((res) => (
            <button
              key={res.path}
              class="px-3 py-1.5 bg-[#1a1a1a] border border-[#2a2a2a] rounded text-xs text-left text-[#e0e0e0] hover:border-[#22c55e] hover:text-[#22c55e] transition-colors"
              onClick={() => loadResult(res)}
              disabled={loadPath !== null}
            >
              {loadPath === res.path ? "Loading..." : res.title}
            </button>
          ))}
          {total !== null && total > results.length && (
            <button
              class="text-xs text-[#888] hover:text-[#e0e0e0] mt-1"
              onClick={() => doSearch(page + 1)}
              disabled={searching}
            >
              more ({total} results)
            </button>
          )}
        </div>
      )}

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
    </div>
  );
}
