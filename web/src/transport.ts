/**
 * Helm / inspector transport.
 *
 * Live FastAPI REST + WebSocket stays the default for local development and
 * the Jetson. When `VITE_STANDALONE_SIM=true` (GitHub Pages) or no daemon is
 * reachable, the in-browser simulator engine takes over.
 */

import type { DaemonState, InspectorEvent, LocalConfig } from "./types";
import { getBrowserSim } from "./sim/runtime";

export type TransportKind = "live" | "browser-sim";

export interface HelmTransport {
  kind: TransportKind;
  state: () => Promise<DaemonState>;
  arm: () => Promise<DaemonState>;
  disarm: () => Promise<DaemonState>;
  estop: () => Promise<DaemonState>;
  clearEstop: () => Promise<DaemonState>;
  steer: (direction: string) => Promise<DaemonState>;
  heartbeat: () => Promise<DaemonState>;
  release: () => Promise<DaemonState>;
  motor: (name: string) => Promise<DaemonState>;
  powerPole: (payload: { action?: string; angle_deg?: number }) => Promise<DaemonState>;
  override: (enabled: boolean) => Promise<DaemonState>;
  environment: (payload: Record<string, number>) => Promise<DaemonState>;
  remoteOverride: () => Promise<DaemonState>;
  linkLoss: (lost: boolean) => Promise<DaemonState>;
  getConfig: () => Promise<LocalConfig>;
  putConfig: (payload: Partial<LocalConfig>) => Promise<LocalConfig>;
  recorder: (enabled: boolean) => Promise<{ enabled: boolean; path: string | null }>;
  inspector: () => Promise<{ events: InspectorEvent[] }>;
  previewUrl: (query: Record<string, string | number>) => string;
  subscribeState: (listener: (state: DaemonState) => void) => () => void;
  subscribeInspector: (listener: (event: InspectorEvent) => void) => () => void;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
    ...init,
  });
  if (!response.ok) {
    let detail = response.statusText;
    try {
      const body = (await response.json()) as { detail?: string };
      if (body.detail) detail = body.detail;
    } catch {
      /* ignore */
    }
    throw new Error(detail);
  }
  return (await response.json()) as T;
}

function helmSocket(): WebSocket {
  const proto = window.location.protocol === "https:" ? "wss" : "ws";
  return new WebSocket(`${proto}://${window.location.host}/ws/helm`);
}

function inspectorSocket(): WebSocket {
  const proto = window.location.protocol === "https:" ? "wss" : "ws";
  return new WebSocket(`${proto}://${window.location.host}/ws/inspector`);
}

function liveTransport(): HelmTransport {
  return {
    kind: "live",
    state: async () => ({ ...(await request<DaemonState>("/api/state")), transport: "live" }),
    arm: () => request<DaemonState>("/api/arm", { method: "POST" }),
    disarm: () => request<DaemonState>("/api/disarm", { method: "POST" }),
    estop: () => request<DaemonState>("/api/estop", { method: "POST" }),
    clearEstop: () => request<DaemonState>("/api/estop/clear", { method: "POST" }),
    steer: (direction) =>
      request<DaemonState>("/api/steer", { method: "POST", body: JSON.stringify({ direction }) }),
    heartbeat: () => request<DaemonState>("/api/steer/heartbeat", { method: "POST" }),
    release: () => request<DaemonState>("/api/steer/release", { method: "POST" }),
    motor: (name) => request<DaemonState>("/api/motor", { method: "POST", body: JSON.stringify({ name }) }),
    powerPole: (payload) =>
      request<DaemonState>("/api/powerpole", { method: "POST", body: JSON.stringify(payload) }),
    override: (enabled) =>
      request<DaemonState>("/api/interlock/override", {
        method: "POST",
        body: JSON.stringify({ enabled }),
      }),
    environment: (payload) =>
      request<DaemonState>("/api/sim/environment", { method: "POST", body: JSON.stringify(payload) }),
    remoteOverride: () => request<DaemonState>("/api/sim/remote-override", { method: "POST" }),
    linkLoss: (lost) =>
      request<DaemonState>("/api/sim/link-loss", { method: "POST", body: JSON.stringify({ lost }) }),
    getConfig: () => request<LocalConfig>("/api/config"),
    putConfig: (payload) =>
      request<LocalConfig>("/api/config", { method: "PUT", body: JSON.stringify(payload) }),
    recorder: (enabled) =>
      request<{ enabled: boolean; path: string | null }>("/api/recorder", {
        method: "POST",
        body: JSON.stringify({ enabled }),
      }),
    inspector: () => request<{ events: InspectorEvent[] }>("/api/inspector"),
    previewUrl: (query) => {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(query)) params.set(key, String(value));
      return `/api/cameras/preview?${params.toString()}`;
    },
    subscribeState: (listener) => {
      let socket: WebSocket | null = null;
      let closed = false;
      const connect = () => {
        socket = helmSocket();
        socket.onmessage = (event) => {
          try {
            const payload = JSON.parse(event.data) as { type?: string; state?: DaemonState };
            if (payload.state) listener({ ...payload.state, transport: "live" });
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
        void request<DaemonState>("/api/state")
          .then((state) => listener({ ...state, transport: "live" }))
          .catch(() => undefined);
      }, 1000);
      return () => {
        closed = true;
        window.clearInterval(poll);
        socket?.close();
      };
    },
    subscribeInspector: (listener) => {
      const socket = inspectorSocket();
      socket.onmessage = (message) => {
        const payload = JSON.parse(message.data) as InspectorEvent & { events?: InspectorEvent[] };
        if (payload.events) {
          listener({ type: "hello", ts: Date.now() / 1000, events: payload.events });
          return;
        }
        listener(payload);
      };
      return () => socket.close();
    },
  };
}

function browserTransport(): HelmTransport {
  const sim = getBrowserSim();
  const wrap = (state: DaemonState): DaemonState => ({ ...state, transport: "browser-sim" });
  const run = async (fn: () => DaemonState): Promise<DaemonState> => wrap(fn());
  return {
    kind: "browser-sim",
    state: async () => wrap(sim.snapshot()),
    arm: () => run(() => sim.arm()),
    disarm: () => run(() => sim.disarm()),
    estop: () => run(() => sim.estop()),
    clearEstop: () => run(() => sim.clearEstop()),
    steer: (direction) => run(() => sim.steer(direction)),
    heartbeat: () => run(() => sim.steerHeartbeat()),
    release: () => run(() => sim.steerRelease()),
    motor: (name) => run(() => sim.motorCommand(name)),
    powerPole: (payload) => run(() => sim.setPowerPole(payload)),
    override: (enabled) => run(() => sim.setSoftLockOverride(enabled)),
    environment: (payload) => run(() => sim.setEnvironment(payload)),
    remoteOverride: () => run(() => sim.simulateRemoteOverride()),
    linkLoss: (lost) => run(() => sim.simulateLinkLoss(lost)),
    getConfig: async () => sim.getConfig(),
    putConfig: async (payload) => sim.updateConfig(payload),
    recorder: async (enabled) => sim.recorderSet(enabled),
    inspector: async () => ({ events: sim.recentEvents() }),
    previewUrl: (query) => sim.previewUrl(query),
    subscribeState: (listener) => sim.subscribeState((state) => listener(wrap(state))),
    subscribeInspector: (listener) => sim.subscribeInspector(listener),
  };
}

function envStandalone(): boolean {
  return String(import.meta.env.VITE_STANDALONE_SIM || "").toLowerCase() === "true";
}

async function probeLiveBackend(): Promise<boolean> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 900);
  try {
    const response = await fetch("/api/health", { signal: controller.signal });
    if (!response.ok) return false;
    const body = (await response.json()) as { ok?: boolean };
    return Boolean(body.ok);
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

let resolved: Promise<HelmTransport> | null = null;
let current: HelmTransport | null = null;

export function getTransportKind(): TransportKind | null {
  return current?.kind ?? null;
}

export function resolveTransport(): Promise<HelmTransport> {
  if (!resolved) {
    resolved = (async () => {
      if (envStandalone() || !(await probeLiveBackend())) {
        current = browserTransport();
      } else {
        current = liveTransport();
      }
      return current;
    })();
  }
  return resolved;
}

export async function getTransport(): Promise<HelmTransport> {
  return resolveTransport();
}
