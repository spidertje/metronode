import { useState, useRef, useCallback } from "preact/hooks";
import { AudioEngine } from "../engine/audio-engine";

interface Mix {
  kit: number;
  click: number;
}

function loadMix(): Mix {
  try {
    const raw = localStorage.getItem("metronode:mix");
    if (raw) {
      const m = JSON.parse(raw);
      const kit = Number(m.kit), click = Number(m.click);
      return {
        kit: Number.isFinite(kit) ? Math.max(0, Math.min(1.5, kit)) : 1,
        click: Number.isFinite(click) ? Math.max(0, Math.min(1.5, click)) : 1,
      };
    }
  } catch {
    /* fall through to defaults */
  }
  return { kit: 1, click: 1 };
}

export function useAudioEngine() {
  const engineRef = useRef<AudioEngine | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [mix, setMix] = useState<Mix>(loadMix);

  const applyMix = useCallback((m: Mix, engine?: AudioEngine | null) => {
    const eng = engine ?? engineRef.current;
    eng?.setKitVolume(m.kit);
    eng?.setClickVolume(m.click);
  }, []);

  const init = useCallback(async () => {
    if (engineRef.current?.loaded) return engineRef.current;
    setLoading(true);

    const engine = new AudioEngine();
    const base = import.meta.env.BASE_URL + "samples";
    await engine.loadKit(base);
    engineRef.current = engine;
    applyMix(loadMix(), engine);
    setLoaded(true);
    setLoading(false);
    return engine;
  }, [applyMix]);

  const trigger = useCallback((note: number, velocity: number) => {
    engineRef.current?.trigger(note, velocity);
  }, []);

  const setKitVolume = useCallback((v: number) => {
    setMix((m) => {
      const next = { ...m, kit: Math.max(0, Math.min(1.5, v)) };
      localStorage.setItem("metronode:mix", JSON.stringify(next));
      applyMix(next);
      return next;
    });
  }, [applyMix]);

  const setClickVolume = useCallback((v: number) => {
    setMix((m) => {
      const next = { ...m, click: Math.max(0, Math.min(1.5, v)) };
      localStorage.setItem("metronode:mix", JSON.stringify(next));
      applyMix(next);
      return next;
    });
  }, [applyMix]);

  return {
    engine: engineRef.current,
    loaded,
    loading,
    init,
    trigger,
    mix,
    setKitVolume,
    setClickVolume,
  };
}
