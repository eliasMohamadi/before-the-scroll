import { useCallback, useEffect, useRef, useState } from "react";
import type { State } from "../shared/types.ts";
import { call, Unreachable } from "./api.ts";

const CACHE = "pos.state";

export function readJson<T>(key: string): T | null {
  try { return JSON.parse(localStorage.getItem(key) ?? "null") as T | null; } catch { return null; }
}
export function writeJson(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked: the app still works online */ }
}

export function useApp() {
  const [state, setState] = useState<State | null>(() => readJson<State>(CACHE));
  const [online, setOnline] = useState(true);
  const [now, setNow] = useState(() => new Date());
  const sent = useRef(0);
  const shown = useRef(0);

  const send = useCallback(async (method: string, path: string, body?: unknown): Promise<State> => {
    const order = ++sent.current;
    try {
      const next = await call(method, path, body);
      setOnline(true);
      // A slow refresh must not overwrite the result of a newer save.
      if (order > shown.current) { shown.current = order; setState(next); writeJson(CACHE, next); }
      return next;
    } catch (e) {
      setOnline(!(e instanceof Unreachable));
      throw e;
    }
  }, []);
  const refresh = useCallback(() => send("GET", "/api/state").then(() => {}, () => {}), [send]);

  useEffect(() => {
    void refresh();
    const wake = () => { if (document.visibilityState === "visible") { setNow(new Date()); void refresh(); } };
    const tick = setInterval(wake, 30_000);
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => { clearInterval(tick); document.removeEventListener("visibilitychange", wake); window.removeEventListener("online", wake); };
  }, [refresh]);

  return { state, online, now, send, refresh };
}
export type App = ReturnType<typeof useApp>;
/** The app once there is something to show. */
export type Ready = App & { state: State };

/** Form text that survives a failed save, a closed tab, or a dead battery. Stays on this device. */
export function useDraft<T extends object>(key: string, initial: () => T) {
  const [draft, setDraft] = useState<T>(() => ({ ...initial(), ...readJson<Partial<T>>(key) }));
  const update = (change: Partial<T>) => setDraft((old) => {
    const next = { ...old, ...change };
    writeJson(key, next);
    return next;
  });
  return { draft, update, clear: () => localStorage.removeItem(key) };
}
