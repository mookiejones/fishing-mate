import { useRef } from "react";

/** What motion.css hangs its movement on. The rules for movement are in docs/ui-design.md. */

const BEAT_MS = 1000;
const GHOST_MS = 160;

/**
 * Counts changes since this screen opened. An element keyed on the count plays
 * its one-shot again; zero means nothing has changed, so opening a screen never
 * replays something that happened earlier.
 */
export function useChanges(value: unknown): number {
  const seen = useRef({ value, count: 0 });
  if (!Object.is(seen.current.value, value)) seen.current = { value, count: seen.current.count + 1 };
  return seen.current.count;
}

/** Ticks as updates arrive, at most once a second. It is driven by arrivals and nothing else, so it cannot tick without one. */
export function useBeat(update: object): number {
  const beat = useRef({ update, at: performance.now(), count: 0 });
  if (beat.current.update !== update) {
    const now = performance.now();
    beat.current =
      now - beat.current.at >= BEAT_MS ? { update, at: now, count: beat.current.count + 1 } : { ...beat.current, update };
  }
  return beat.current.count;
}

/**
 * Leaves a dead copy of a closing panel to fade out.
 *
 * The real panel is unmounted at once, not kept for the fade, because
 * unmounting is what lets go of a steer pad inside it.
 */
export function leaveGhost(panel: HTMLElement | null): void {
  const parent = panel?.parentElement;
  if (!panel || !parent) return;
  if (window.innerWidth < 700 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const { left, top, width, height } = panel.getBoundingClientRect();
  const ghost = panel.cloneNode(true) as HTMLElement;
  ghost.classList.add("ghost");
  ghost.inert = true;
  ghost.setAttribute("aria-hidden", "true");
  Object.assign(ghost.style, {
    position: "fixed",
    inset: "auto",
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    height: `${height}px`,
    maxHeight: "none",
    margin: "0",
  });
  parent.append(ghost);
  window.setTimeout(() => ghost.remove(), GHOST_MS);
}
