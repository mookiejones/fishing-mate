import { useCallback, useEffect, useRef, useState } from "react";
import type { DaemonState } from "../types";
import { ESTOP_NOT_SENT } from "./annunciate";
import { arrivedAt, msSince, stamp } from "./arrival";
import { followHold, type Side, type SteerHold } from "./steer";

/** The live transport pushes at about 5 Hz and polls at 1 Hz, so 2 s is several missed updates. */
export const STALE_AFTER_MS = 2000;
const TICK_MS = 500;
const REFUSED_FOR_MS = 12_000;

const staleSeconds = (ageMs: number) => (ageMs > STALE_AFTER_MS ? Math.floor(ageMs / 1000) : null);

/**
 * Seconds since `state` arrived, or null while it is fresh.
 *
 * The live transport retries silently, so without this a dead daemon leaves the
 * last readings on screen looking current. Display only.
 */
export function useStaleSeconds(state: DaemonState | null): number | null {
  const lastSeen = useRef(arrivedAt(state));
  const [staleS, setStaleS] = useState<number | null>(() => staleSeconds(msSince(lastSeen.current)));

  useEffect(() => {
    lastSeen.current = arrivedAt(state);
    setStaleS(staleSeconds(msSince(lastSeen.current)));
  }, [state]);

  useEffect(() => {
    let lastTick = stamp();
    const timer = window.setInterval(() => {
      const gap = msSince(lastTick);
      lastTick = stamp();
      // After a stall or a sleep, updates are queued behind this timer. Let them land before alarming.
      if (gap > 2 * TICK_MS) return;
      setStaleS(staleSeconds(msSince(lastSeen.current)));
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  return staleS;
}

/** Remembers whether the press in progress ever steered, so a dropped hold can be told from a new one. */
export function useSteerHold(state: DaemonState | null, finger: Side | null): SteerHold | null {
  const hold = useRef<SteerHold | null>(null);
  hold.current = state ? followHold(hold.current, finger, state) : null;
  return hold.current;
}

/** A refused command is an event, not a state, so it clears itself after a while. A lost E-Stop stays. */
export function useRefusal(): [string | null, (message: string | null) => void] {
  const [refused, setRefused] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  const report = useCallback((message: string | null) => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = message && message !== ESTOP_NOT_SENT ? window.setTimeout(() => setRefused(null), REFUSED_FOR_MS) : null;
    setRefused(message);
  }, []);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  return [refused, report];
}
