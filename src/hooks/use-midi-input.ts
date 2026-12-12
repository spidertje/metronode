import { useState, useRef, useCallback, useEffect } from "preact/hooks";
import { MidiInput, type MidiDevice, type MidiInputCallback } from "../engine/midi-input";
import { BridgeInput, webMidiAvailable } from "../engine/midi-bridge";

export type MidiSourceMode = "webmidi" | "bridge";

export function useMidiInput(onNoteOn?: (note: number, velocity: number) => void) {
  const webMidiRef = useRef<MidiInput | null>(null);
  const bridgeRef = useRef<BridgeInput | null>(null);
  const [mode, setMode] = useState<MidiSourceMode | null>(null);
  const [devices, setDevices] = useState<MidiDevice[]>([]);
  const [connected, setConnected] = useState(false);
  const [deviceName, setDeviceName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const setupRefresh = useCallback((src: MidiInput | BridgeInput) => {
    src.onStateChange(() => setDevices(src.listDevices()));
  }, []);

  const init = useCallback(async (): Promise<MidiDevice[]> => {
    setError(null);

    const forceBridge =
      typeof location !== "undefined" &&
      new URLSearchParams(location.search).get("midi") === "bridge";

    // Prefer the Web MIDI API when available (Chrome/Edge); fall back to
    // the local bridge for Firefox/Safari. ?midi=bridge forces the bridge.
    if (webMidiAvailable() && !forceBridge) {
      try {
        const input = new MidiInput();
        const devs = await input.init();
        webMidiRef.current = input;
        setupRefresh(input);
        setMode("webmidi");
        setDevices(devs);
        return devs;
      } catch (e: any) {
        // Web MIDI present but broken/denied — try the bridge as fallback
        setError(`Web MIDI failed: ${e.message}. Trying MIDI bridge...`);
      }
    }

    try {
      const bridge = new BridgeInput();
      const devs = await bridge.init();
      bridgeRef.current = bridge;
      setupRefresh(bridge);
      setMode("bridge");
      setDevices(devs);
      setError(null);
      return devs;
    } catch (e: any) {
      setError(e.message);
      return [];
    }
  }, [setupRefresh]);

  const connect = useCallback(
    (deviceId: string) => {
      const callback: MidiInputCallback = (event) => {
        if (event.type === "noteon" && onNoteOn) {
          onNoteOn(event.note, event.velocity);
        }
      };

      const src = bridgeRef.current ?? webMidiRef.current;
      if (!src) return false;

      const ok = src.connect(deviceId, callback);
      if (ok) {
        setConnected(true);
        setDeviceName(src.deviceName);
      }
      return ok;
    },
    [onNoteOn]
  );

  const disconnect = useCallback(() => {
    webMidiRef.current?.disconnect();
    bridgeRef.current?.disconnect();
    setConnected(false);
    setDeviceName("");
  }, []);

  useEffect(() => {
    return () => {
      webMidiRef.current?.disconnect();
      bridgeRef.current?.close();
    };
  }, []);

  return { mode, devices, connected, deviceName, error, init, connect, disconnect };
}
