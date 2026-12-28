/**
 * When each state object reached this page.
 *
 * A screen that has just been opened starts from the last state another part of
 * the page received. Its age has to count from when it arrived, not from when
 * the screen opened, or old readings would look fresh for two more seconds.
 */

export interface Stamp {
  running: number;
  wall: number;
}

export const stamp = (): Stamp => ({ running: performance.now(), wall: Date.now() });

/** The page clock can stop while an iPad sleeps and the wall clock can be set back, so trust the longer one. */
export const msSince = (then: Stamp): number => Math.max(performance.now() - then.running, Date.now() - then.wall);

const arrivals = new WeakMap<object, Stamp>();

export function markArrival(state: object): void {
  arrivals.set(state, stamp());
}

export function arrivedAt(state: object | null): Stamp {
  return (state && arrivals.get(state)) ?? stamp();
}
