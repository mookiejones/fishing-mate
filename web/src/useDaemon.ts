import { useEffect, useState } from "react";
import { api, helmSocket } from "./api";
import type { DaemonState } from "./types";

export function useDaemon(): {
  state: DaemonState | null;
  error: string | null;
  refresh: () => Promise<void>;
} {
  const [state, setState] = useState<DaemonState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    try {
      setState(await api.state());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    void refresh();
    let socket: WebSocket | null = null;
    let closed = false;
    const connect = () => {
      socket = helmSocket();
      socket.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data) as { type?: string; state?: DaemonState };
          if (payload.state) setState(payload.state);
        } catch {
          /* ignore malformed frames */
        }
      };
      socket.onclose = () => {
        if (!closed) window.setTimeout(connect, 800);
      };
    };
    connect();
    const poll = window.setInterval(() => {
      void refresh();
    }, 1000);
    return () => {
      closed = true;
      window.clearInterval(poll);
      socket?.close();
    };
  }, []);

  return { state, error, refresh };
}
