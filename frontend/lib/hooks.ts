"use client";

import { useCallback, useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";

type ResourceState<T> = { data: T | undefined; error: string | null; loading: boolean };

/**
 * Fetches a resource on mount (and whenever `key` changes), optionally re-polling.
 * `interval` receives the latest data and returns the next poll delay in ms, or null to stop.
 * Previous data is kept on error so a transient failure never blanks the screen.
 */
export function useResource<T>(
  key: string,
  load: () => Promise<T>,
  interval?: (data: T | undefined) => number | null,
) {
  const [state, setState] = useState<ResourceState<T>>({ data: undefined, error: null, loading: true });
  const [nonce, setNonce] = useState(0);
  const runLoad = useEffectEvent(load);
  const nextDelay = useEffectEvent((data: T | undefined) => interval?.(data) ?? null);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      let latest: T | undefined;
      try {
        latest = await runLoad();
        if (cancelled) return;
        setState({ data: latest, error: null, loading: false });
      } catch (error) {
        if (cancelled) return;
        setState((current) => ({ ...current, error: error instanceof Error ? error.message : "Request failed", loading: false }));
      }
      const delay = nextDelay(latest);
      if (!cancelled && delay) timer = setTimeout(tick, delay);
    };
    void tick();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const mutate = useCallback((data: T) => setState({ data, error: null, loading: false }), []);
  return { ...state, reload, mutate };
}

const STORAGE_EVENT = "vendorflow-storage";
function subscribeStorage(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(STORAGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(STORAGE_EVENT, callback);
  };
}

/** A value persisted to localStorage (e.g. the demo reviewer name). Server render uses the fallback. */
export function useStoredState(key: string, fallback: string) {
  const value = useSyncExternalStore(
    subscribeStorage,
    () => window.localStorage.getItem(key) ?? fallback,
    () => fallback,
  );
  const update = useCallback(
    (next: string) => {
      window.localStorage.setItem(key, next);
      window.dispatchEvent(new Event(STORAGE_EVENT));
    },
    [key],
  );
  return [value, update] as const;
}

/** Re-renders periodically so relative timestamps ("2 min ago") stay fresh. */
export function useNow(intervalMs = 30000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
