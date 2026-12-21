import type { DaemonState, InspectorEvent, LocalConfig } from "./types";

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

export const api = {
  state: () => request<DaemonState>("/api/state"),
  arm: () => request<DaemonState>("/api/arm", { method: "POST" }),
  disarm: () => request<DaemonState>("/api/disarm", { method: "POST" }),
  estop: () => request<DaemonState>("/api/estop", { method: "POST" }),
  clearEstop: () => request<DaemonState>("/api/estop/clear", { method: "POST" }),
  steer: (direction: string) =>
    request<DaemonState>("/api/steer", { method: "POST", body: JSON.stringify({ direction }) }),
  heartbeat: () => request<DaemonState>("/api/steer/heartbeat", { method: "POST" }),
  release: () => request<DaemonState>("/api/steer/release", { method: "POST" }),
  motor: (name: string) =>
    request<DaemonState>("/api/motor", { method: "POST", body: JSON.stringify({ name }) }),
  powerPole: (payload: { action?: string; angle_deg?: number }) =>
    request<DaemonState>("/api/powerpole", { method: "POST", body: JSON.stringify(payload) }),
  override: (enabled: boolean) =>
    request<DaemonState>("/api/interlock/override", {
      method: "POST",
      body: JSON.stringify({ enabled }),
    }),
  environment: (payload: Record<string, number>) =>
    request<DaemonState>("/api/sim/environment", { method: "POST", body: JSON.stringify(payload) }),
  remoteOverride: () => request<DaemonState>("/api/sim/remote-override", { method: "POST" }),
  linkLoss: (lost: boolean) =>
    request<DaemonState>("/api/sim/link-loss", { method: "POST", body: JSON.stringify({ lost }) }),
  getConfig: () => request<LocalConfig>("/api/config"),
  putConfig: (payload: Partial<LocalConfig>) =>
    request<LocalConfig>("/api/config", { method: "PUT", body: JSON.stringify(payload) }),
  recorder: (enabled: boolean) =>
    request<{ enabled: boolean; path: string | null }>("/api/recorder", {
      method: "POST",
      body: JSON.stringify({ enabled }),
    }),
  inspector: () => request<{ events: InspectorEvent[] }>("/api/inspector"),
};

export function helmSocket(): WebSocket {
  const proto = window.location.protocol === "https:" ? "wss" : "ws";
  return new WebSocket(`${proto}://${window.location.host}/ws/helm`);
}

export function inspectorSocket(): WebSocket {
  const proto = window.location.protocol === "https:" ? "wss" : "ws";
  return new WebSocket(`${proto}://${window.location.host}/ws/inspector`);
}
