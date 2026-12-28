import type { DaemonState, ReadingFreshness } from "../types";

export type ReadingName =
  | "heading"
  | "sog"
  | "cog"
  | "depth"
  | "position"
  | "power_pole"
  | "wind"
  | "current";

const LIVE: ReadingFreshness = {
  available: true,
  stale: false,
  live: true,
  source: "sim",
  updated_at: 0,
  age_s: 0,
};

/** Missing freshness means an older snapshot: treat as live so mock/sim stay solid. */
export function readingOf(state: DaemonState, name: ReadingName): ReadingFreshness {
  return state.freshness?.[name] ?? LIVE;
}

export function readingLive(state: DaemonState, name: ReadingName): boolean {
  return readingOf(state, name).live;
}

export function readingClass(state: DaemonState, name: ReadingName, extra = ""): string {
  return `${extra} ${readingLive(state, name) ? "" : "reading-stale"}`.trim();
}

export function fmtLive(live: boolean, text: string, placeholder = "—"): string {
  return live ? text : placeholder;
}
