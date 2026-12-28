import { useCallback, useEffect, useRef, useState } from "react";
import type { DaemonState } from "../types";
import { ESTOP_NOT_SENT } from "./annunciate";
import { followHold, type Side, type SteerHold } from "./steer";

/** The live transport pushes at about 5 Hz and polls at 1 Hz, so 2 s is several missed updates. */
export const STALE_AFTER_MS = 2000;
const TICK_MS = 500;
const REFUSED_FOR_MS = 12_000;

const stamp = () => ({ running: performance.now(), wall: Date.now() });

/** The page clock can stop while an iPad sleeps and the wall clock can be set back, so trust the longer one. */
const msSince = (then: ReturnType<typeof stamp>) => Math.max(performance.now() - then.running, Date.now() - then.wall);

/**
 * Seconds since `state` last changed, or null while it is fresh.
 *
 * The live transport retries silently, so without this a dead daemon leaves the
 * last readings on screen looking current. Display only.
 */
export function useStaleSeconds(state: unknown): number | null {
  const lastSeen = useRef(stamp());
  const [staleS, setStaleS] = useState<number | null>(null);

  useEffect(() => {
    lastSeen.current = stamp();
    setStaleS(null);
  }, [state]);

  useEffect(() => {
    let lastTick = stamp();
    const timer = window.setInterval(() => {
      const gap = msSince(lastTick);
      lastTick = stamp();
      // After a stall or a sleep, updates are queued behind this timer. Let them land before alarming.
      if (gap > 2 * TICK_MS) return;
      const age = msSince(lastSeen.current);
      setStaleS(age > STALE_AFTER_MS ? Math.floor(age / 1000) : null);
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
