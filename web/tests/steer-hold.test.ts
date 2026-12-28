import assert from "node:assert/strict";
import { test } from "node:test";
import { SteerHoldSession, type SteerHoldIo } from "../src/status/steerHold.ts";
import { readingLive } from "../src/status/freshness.ts";
import type { DaemonState, ReadingFreshness } from "../src/types.ts";

function fakeIo() {
  const calls: string[] = [];
  let resolveSteer: (() => void) | undefined;
  const io: SteerHoldIo = {
    steer: async (direction) => {
      calls.push(`steer:${direction}`);
      await new Promise<void>((resolve) => {
        resolveSteer = resolve;
      });
    },
    heartbeat: async () => {
      calls.push("heartbeat");
    },
    release: async () => {
      calls.push("release");
    },
  };
  return {
    calls,
    io,
    finishSteer() {
      resolveSteer?.();
    },
  };
}

function fakeClock() {
  let next = 1;
  const timers = new Map<number, () => void>();
  return {
    timers,
    clock: {
      setInterval: (fn: () => void) => {
        const id = next++;
        timers.set(id, fn);
        return id;
      },
      clearInterval: (id: number) => {
        timers.delete(id);
      },
    },
    tick() {
      for (const fn of timers.values()) fn();
    },
  };
}

test("steer hold heartbeats until release, then stops", async () => {
  const fake = fakeIo();
  const clock = fakeClock();
  const held: Array<"left" | "right" | null> = [];
  const session = new SteerHoldSession(fake.io, (side) => held.push(side), () => undefined, clock.clock);
  session.start("left");
  fake.finishSteer();
  await Promise.resolve();
  await Promise.resolve();
  clock.tick();
  assert.deepEqual(fake.calls, ["steer:left", "heartbeat"]);
  session.release();
  clock.tick();
  assert.equal(fake.calls.at(-1), "release");
  assert.equal(clock.timers.size, 0);
  assert.equal(session.held, null);
});

test("release during an in-flight steer still sends release and never starts heartbeats", async () => {
  const fake = fakeIo();
  const clock = fakeClock();
  const session = new SteerHoldSession(fake.io, () => undefined, () => undefined, clock.clock);
  session.start("right");
  session.release();
  fake.finishSteer();
  await Promise.resolve();
  await Promise.resolve();
  assert.ok(fake.calls.includes("release"));
  assert.equal(clock.timers.size, 0);
  assert.ok(!fake.calls.includes("heartbeat"));
});

test("unmount, hide, pagehide, and blur all release a hold", async () => {
  const fake = fakeIo();
  const clock = fakeClock();
  const session = new SteerHoldSession(fake.io, () => undefined, () => undefined, clock.clock);
  const listeners = new Map<string, Set<() => void>>();
  const add = (type: string, listener: () => void) => {
    const set = listeners.get(type) ?? new Set();
    set.add(listener);
    listeners.set(type, set);
  };
  const remove = (type: string, listener: () => void) => {
    listeners.get(type)?.delete(listener);
  };
  const target = {
    addEventListener: add,
    removeEventListener: remove,
    document: {
      visibilityState: "visible",
      addEventListener: add,
      removeEventListener: remove,
    },
  };
  const unbind = session.bindWindow(target);
  session.start("left");
  fake.finishSteer();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(clock.timers.size, 1);

  target.document.visibilityState = "hidden";
  for (const listener of listeners.get("visibilitychange") ?? []) listener();
  assert.equal(session.held, null);
  assert.equal(clock.timers.size, 0);

  session.start("right");
  fake.finishSteer();
  await Promise.resolve();
  await Promise.resolve();
  for (const listener of listeners.get("pagehide") ?? []) listener();
  assert.equal(session.held, null);

  session.start("left");
  fake.finishSteer();
  await Promise.resolve();
  await Promise.resolve();
  for (const listener of listeners.get("blur") ?? []) listener();
  assert.equal(session.held, null);

  session.start("right");
  fake.finishSteer();
  await Promise.resolve();
  await Promise.resolve();
  unbind();
  assert.equal(session.held, null);
  assert.equal(clock.timers.size, 0);
  assert.ok(fake.calls.filter((call) => call === "release").length >= 4);
});

test("unsourced live readings are not treated as live", () => {
  const stale: ReadingFreshness = {
    available: false,
    stale: true,
    live: false,
    source: null,
    updated_at: null,
    age_s: null,
  };
  const live: ReadingFreshness = {
    available: true,
    stale: false,
    live: true,
    source: "ipilot",
    updated_at: 1,
    age_s: 0.2,
  };
  const state = {
    freshness: {
      heading: live,
      sog: live,
      cog: live,
      depth: stale,
      position: stale,
      power_pole: stale,
      wind: stale,
      current: stale,
    },
  } as DaemonState;
  assert.equal(readingLive(state, "heading"), true);
  assert.equal(readingLive(state, "depth"), false);
  assert.equal(readingLive(state, "power_pole"), false);
  assert.equal(readingLive({} as DaemonState, "heading"), true);
});
