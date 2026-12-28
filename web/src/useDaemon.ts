import { useEffect, useState } from "react";
import { markArrival } from "./status/arrival";
import { resolveTransport, type TransportKind } from "./transport";
import type { DaemonState } from "./types";

/**
 * The last state anything on the page received. A new screen starts from it, so
 * changing screens never takes E-Stop away while a socket opens. Each screen
 * still opens its own socket: closing it is one of the ways a steer hold ends.
 */
let newest: DaemonState | null = null;

function received(state: DaemonState): DaemonState {
  markArrival(state);
  newest = state;
  return state;
}

export function useDaemon(): {
  state: DaemonState | null;
  error: string | null;
  transport: TransportKind | null;
  refresh: () => Promise<void>;
} {
  const [state, setState] = useState<DaemonState | null>(newest);
  const [error, setError] = useState<string | null>(null);
  const [transport, setTransport] = useState<TransportKind | null>(null);

  const refresh = async () => {
    try {
      const live = await resolveTransport();
      setState(received(await live.state()));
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
          setState(received(next));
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
