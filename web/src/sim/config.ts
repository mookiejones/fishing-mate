/** Default local config matching `src/fishing_mate/daemon/config.py`. */

import type { CameraConfig, LocalConfig } from "../types.ts";

export const PLACEHOLDER_MAC = "AA:BB:CC:DD:EE:FF";
const STORAGE_KEY = "fishing-mate.browser-sim.config";

export const DEFAULT_CAMERAS: CameraConfig[] = [
  {
    id: "port-environment",
    role: "port-environment",
    label: "Port environment (Power-Pole)",
    url: "synthetic://port-environment",
    enabled: true,
  },
  {
    id: "bow",
    role: "bow",
    label: "Bow / trolling motor",
    url: "synthetic://bow",
    enabled: true,
  },
  {
    id: "stern",
    role: "stern",
    label: "Stern / engine",
    url: "synthetic://stern",
    enabled: true,
  },
  {
    id: "poling-platform",
    role: "poling-platform",
    label: "Poling platform",
    url: "synthetic://poling-platform",
    enabled: true,
  },
];

export function defaultConfig(): LocalConfig {
  return {
    mode: "mock",
    device: null,
    mac: null,
    channel: null,
    signalk: {
      url: "ws://127.0.0.1:3000/signalk/v1/stream",
      admin_url: "http://127.0.0.1:3000/admin/",
      udp_host: "127.0.0.1",
      udp_port: 8375,
      enabled: true,
    },
    timeouts: {
      poll_interval_s: 0.5,
      link_watchdog_s: 1.25,
      reconnect_wait_s: 1.7,
      steer_heartbeat_s: 0.45,
      max_steer_hold_s: 8,
    },
    cameras: DEFAULT_CAMERAS.map((camera) => ({ ...camera })),
    power_pole: {
      camera_role: "port-environment",
      pivot: { x: 0.22, y: 0.78 },
      roi: { x: 0.05, y: 0.35, w: 0.45, h: 0.55 },
      stowed_max_deg: 15,
      deployed_min_deg: 70,
      travel_s: 3,
    },
    recorder: { enabled: false, directory: "flight-logs" },
    configured: false,
    placeholder_mac: PLACEHOLDER_MAC,
  };
}

export function validateMac(mac: string | null | undefined): string | null {
  if (mac == null) return null;
  const cleaned = mac.trim();
  if (!cleaned || cleaned.toUpperCase() === PLACEHOLDER_MAC) return null;
  const parts = cleaned.split(":");
  if (parts.length !== 6 || parts.some((part) => part.length !== 2)) {
    throw new Error("MAC must look like AA:BB:CC:DD:EE:FF");
  }
  for (const part of parts) {
    if (Number.isNaN(Number.parseInt(part, 16))) {
      throw new Error("MAC must look like AA:BB:CC:DD:EE:FF");
    }
  }
  return cleaned.toUpperCase();
}

function canUseStorage(): boolean {
  try {
    return typeof localStorage !== "undefined";
  } catch {
    return false;
  }
}

export function loadBrowserConfig(): LocalConfig {
  const base = defaultConfig();
  if (!canUseStorage()) return base;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<LocalConfig>;
    return mergeConfig(base, parsed);
  } catch {
    return base;
  }
}

export function saveBrowserConfig(config: LocalConfig): void {
  if (!canUseStorage()) return;
  const payload = { ...config, mac: config.mac === PLACEHOLDER_MAC ? null : config.mac };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
}

export function mergeConfig(base: LocalConfig, patch: Partial<LocalConfig>): LocalConfig {
  return {
    ...base,
    ...patch,
    signalk: { ...base.signalk, ...(patch.signalk ?? {}) },
    timeouts: { ...base.timeouts, ...(patch.timeouts ?? {}) },
    cameras: patch.cameras ? patch.cameras.map((camera) => ({ ...camera })) : base.cameras,
    power_pole: {
      ...base.power_pole,
      ...(patch.power_pole ?? {}),
      pivot: { ...base.power_pole.pivot, ...(patch.power_pole?.pivot ?? {}) },
      roi: { ...base.power_pole.roi, ...(patch.power_pole?.roi ?? {}) },
    },
    recorder: { ...base.recorder, ...(patch.recorder ?? {}) },
    placeholder_mac: PLACEHOLDER_MAC,
  };
}
