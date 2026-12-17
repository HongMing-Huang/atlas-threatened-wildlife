import { useCallback, useEffect, useRef, useState } from "react";

interface ApiState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
}

/**
 * Small fetch hook with manual reload and optional polling. Loaders receive an
 * AbortSignal so in-flight requests are cancelled on dependency changes.
 */
export function useApi<T>(
  loader: (signal: AbortSignal) => Promise<T>,
  deps: unknown[],
  options: { pollMs?: number } = {},
) {
  const [state, setState] = useState<ApiState<T>>({ data: null, error: null, loading: true });
  const [nonce, setNonce] = useState(0);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const { pollMs } = options;

  useEffect(() => {
    const controller = new AbortController();
    let alive = true;
    setState((current) => ({ ...current, loading: true, error: null }));
    loaderRef
      .current(controller.signal)
      .then((data) => {
        if (alive) setState({ data, error: null, loading: false });
      })
      .catch((error) => {
        if (!alive || controller.signal.aborted) return;
        setState((current) => ({
          ...current,
          loading: false,
          error: error instanceof Error ? error.message : String(error),
        }));
      });
    return () => {
      alive = false;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);

  useEffect(() => {
    if (!pollMs) return;
    const timer = window.setInterval(() => setNonce((value) => value + 1), pollMs);
    return () => window.clearInterval(timer);
  }, [pollMs]);

  const reload = useCallback(() => setNonce((value) => value + 1), []);

  return { ...state, reload };
}

/**
 * Subscribes to server-sent sync events and falls back to polling when the
 * stream is unavailable (for example on the read-only snapshot deployment).
 */
export function useLiveSync(onSync: () => void) {
  const [connected, setConnected] = useState(false);
  const callbackRef = useRef(onSync);
  callbackRef.current = onSync;

  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const source = new EventSource("/api/events");
    source.addEventListener("hello", () => setConnected(true));
    source.addEventListener("sync.finished", () => callbackRef.current());
    source.onerror = () => setConnected(false);
    return () => source.close();
  }, []);

  useEffect(() => {
    if (connected) return;
    const timer = window.setInterval(() => callbackRef.current(), 60_000);
    return () => window.clearInterval(timer);
  }, [connected]);

  return connected;
}
