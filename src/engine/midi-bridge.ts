/**
 * Bridge MIDI input — connects to the local Python MIDI bridge
 * (bridge/bridge.py) over WebSocket. Used automatically in browsers
 * without the Web MIDI API (Firefox, Safari, ...).
 *
 * Implements the same surface as MidiInput so hooks can use either source.
 */

import type {
  MidiInputCallback,
  MidiDevice,
} from "./midi-input";

export const BRIDGE_URL_DEFAULT = "ws://127.0.0.1:8765";

interface BridgePortsMessage {
  type: "ports";
  ports: { id: string; name: string }[];
}

interface BridgeMessageMessage {
  type: "message";
  port: string;
  data: number[];
}

export class BridgeInput {
  private ws: WebSocket | null = null;
  private ports: MidiDevice[] = [];
  private callback: MidiInputCallback | null = null;
  private activePortId: string | null = null;
  private stateChangeCb: (() => void) | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private explicitlyClosed = false;
  private lastPortsJson = "";
  url: string;

  constructor(url: string = BRIDGE_URL_DEFAULT) {
    this.url = url;
  }

  /** Open the WebSocket; resolves with the current port list. */
  init(url?: string): Promise<MidiDevice[]> {
    if (url) this.url = url;
    this.explicitlyClosed = false;

    return new Promise<MidiDevice[]>((resolve, reject) => {
      let settled = false;
      let ws: WebSocket;
      try {
        ws = new WebSocket(this.url);
      } catch (e) {
        reject(new Error(`Invalid bridge URL: ${this.url}`));
        return;
      }

      ws.onopen = () => {
        // ports message resolves the promise; timeout guard in case the
        // server is old/broken and never sends it
        setTimeout(() => {
          if (!settled) {
            settled = true;
            resolve(this.ports);
          }
        }, 1500);
      };

      ws.onmessage = (ev: MessageEvent) => {
        let msg: BridgePortsMessage | BridgeMessageMessage;
        try {
          msg = JSON.parse(String(ev.data));
        } catch {
          return;
        }

        if (msg.type === "ports") {
          this.ports = msg.ports.map((p) => ({ id: p.id, name: p.name }));
          const json = JSON.stringify(this.ports);
          if (json !== this.lastPortsJson) {
            this.lastPortsJson = json;
            // keep the active connection valid across rescans if the
            // port index survived
            if (this.activePortId !== null &&
                !this.ports.some((p) => p.id === this.activePortId)) {
              this.activePortId = null;
            }
            this.stateChangeCb?.();
          }
          if (!settled) {
            settled = true;
            resolve(this.ports);
          }
        } else if (msg.type === "message") {
          if (this.callback && msg.port === this.activePortId) {
            this.handleMessage(msg.data);
          }
        }
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          reject(
            new Error(
              "MIDI bridge not reachable at " +
                this.url +
                ". Start it with: python3 bridge/bridge.py"
            )
          );
        }
      };

      ws.onclose = () => {
        if (settled && !this.explicitlyClosed) {
          // auto-reconnect with backoff
          this.reconnectTimer = setTimeout(() => {
            this.init().catch(() => {});
          }, 1500);
        }
        if (!settled) {
          settled = true;
          reject(
            new Error(
              "Could not connect to MIDI bridge at " +
                this.url +
                ". Start it with: python3 bridge/bridge.py"
            )
          );
        }
      };

      this.ws = ws;
    });
  }

  listDevices(): MidiDevice[] {
    return [...this.ports];
  }

  connect(portId: string, callback: MidiInputCallback): boolean {
    if (!this.ports.some((p) => p.id === portId)) return false;
    this.activePortId = portId;
    this.callback = callback;
    // Tell the bridge which input to open — matters when the kit is not
    // the first MIDI input on the machine (audio interfaces, webcams...).
    try {
      this.ws?.send(JSON.stringify({ type: "connect", port: portId }));
    } catch {
      /* not open yet; the port stays at the bridge default */
    }
    return true;
  }

  disconnect(): void {
    this.activePortId = null;
    this.callback = null;
  }

  /** Close the WebSocket for good (no reconnect). */
  close(): void {
    this.explicitlyClosed = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    try {
      this.ws?.close();
    } catch {
      /* already closed */
    }
    this.ws = null;
  }

  onStateChange(cb: () => void): void {
    this.stateChangeCb = cb;
  }

  get connected(): boolean {
    return this.activePortId !== null && this.ws?.readyState === WebSocket.OPEN;
  }

  get deviceName(): string {
    return this.ports.find((p) => p.id === this.activePortId)?.name ?? "";
  }

  /** Parse raw MIDI status bytes, same semantics as MidiInput. */
  private handleMessage(data: number[]): void {
    if (!this.callback || data.length < 1) return;

    const status = data[0] & 0xf0;
    const note = data.length > 1 ? data[1] : 0;
    const velocity = data.length > 2 ? data[2] : 0;
    const timestamp = performance.now();

    switch (status) {
      case 0x90: // Note On
        if (velocity > 0) {
          this.callback({ type: "noteon", note, velocity, timestamp });
        } else {
          this.callback({ type: "noteoff", note, velocity: 0, timestamp });
        }
        break;
      case 0x80: // Note Off
        this.callback({ type: "noteoff", note, velocity, timestamp });
        break;
      case 0xa0: // Aftertouch / poly aftertouch (cymbal grab)
        this.callback({ type: "aftertouch", note, velocity, timestamp });
        break;
    }
  }
}

/** True when the browser has the Web MIDI API (Chrome/Edge, and Node). */
export function webMidiAvailable(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof (navigator as Navigator).requestMIDIAccess === "function"
  );
}
