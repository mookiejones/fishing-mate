import { useEffect, useState } from "react";
import { resolveTransport, type TransportKind } from "./transport";
import type { DaemonState } from "./types";

export function useDaemon(): {
  state: DaemonState | null;
  error: string | null;
  transport: TransportKind | null;
  refresh: () => Promise<void>;
} {
  const [state, setState] = useState<DaemonState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [transport, setTransport] = useState<TransportKind | null>(null);

  const refresh = async () => {
    try {
      const live = await resolveTransport();
      setState(await live.state());
      setTransport(live.kind);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;
    void (async () => {
      try {
        const live = await resolveTransport();
        if (cancelled) return;
        setTransport(live.kind);
        unsubscribe = live.subscribeState((next) => {
          setState(next);
          setError(null);
        });
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  return { state, error, transport, refresh };
}

export function useInspectorEvents(): InspectorEventState {
  const [events, setEvents] = useState<InspectorEventState["events"]>([]);
  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;
    void (async () => {
      const live = await resolveTransport();
      if (cancelled) return;
      unsubscribe = live.subscribeInspector((payload) => {
        if (payload.events && Array.isArray(payload.events)) {
          setEvents((payload.events as InspectorEventState["events"]).slice(-80));
          return;
        }
        setEvents((prev) => [...prev.slice(-120), payload]);
      });
    })();
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);
  return { events };
}

interface InspectorEventState {
  events: import("./types").InspectorEvent[];
}
