/**
 * Locate the local bridge's HTTP API: same-origin when served by the
 * bridge itself, else the default bridge port (dev server on 5173, etc).
 * Returns the base string ("" = same origin) or null when no bridge answers.
 */
export async function findApiBase(timeoutMs = 1500): Promise<string | null> {
  const candidates = ["", "http://127.0.0.1:8787"];
  for (const c of candidates) {
    try {
      const r = await fetch(`${c}/api/status`, { signal: AbortSignal.timeout(timeoutMs) });
      if (r.ok) return c;
    } catch {
      /* try next */
    }
  }
  return null;
}

/** Live bridge health: online flag + how many MIDI inputs it sees. */
export interface BridgeStatus {
  online: boolean;
  ports: number;
  fake: boolean;
  api?: string;
}

export async function probeBridge(apiBase: string | null): Promise<BridgeStatus | null> {
  const bases = apiBase !== null ? [apiBase] : ["", "http://127.0.0.1:8787"];
  for (const c of bases) {
    try {
      const r = await fetch(`${c}/api/status`, { signal: AbortSignal.timeout(1500) });
      if (r.ok) {
        const d = await r.json();
        return {
          online: true,
          ports: Array.isArray(d.ports) ? d.ports.length : 0,
          fake: !!d.fake,
          api: d.api,
        };
      }
    } catch {
      /* try next */
    }
  }
  return { online: false, ports: 0, fake: false };
}
