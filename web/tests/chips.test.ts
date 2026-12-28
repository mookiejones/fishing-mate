import assert from "node:assert/strict";
import { test } from "node:test";
import { BrowserSim } from "../src/sim/runtime.ts";
import { arrivedAt, markArrival, msSince } from "../src/status/arrival.ts";
import { chipsOf, type Chip, type ChipId, type ChipOptions } from "../src/status/chips.ts";
import type { ReadingName } from "../src/status/freshness.ts";
import type { DaemonState, ReadingFreshness } from "../src/types.ts";

const LIVE: ChipOptions = { staleS: null, transport: "live" };
const LOST: ReadingFreshness = { available: false, stale: true, live: false, source: null, updated_at: null, age_s: null };

/** An armed boat on a real motor link, underway on Heading Lock. */
function underway(): DaemonState {
  const sim = new BrowserSim({ now: () => 0, persistConfig: false, autoStart: false });
  sim.start();
  sim.arm();
  const state = sim.snapshot();
  return {
    ...state,
    mock: false,
    boat: { ...state.boat, depth_m: 1.42 },
    motor: { ...state.motor, autopilot_on: true, prop_on: true },
    signalk: { ...state.signalk, connected: true },
  };
}

const without = (state: DaemonState, ...names: ReadingName[]): DaemonState => ({
  ...state,
  freshness: { ...state.freshness!, ...Object.fromEntries(names.map((name) => [name, LOST])) },
});

const chip = (id: ChipId, state: DaemonState, options: ChipOptions = LIVE): Chip => {
  const found = chipsOf(state, options).find((item) => item.id === id);
  assert.ok(found, `no ${id} chip`);
  return found;
};

test("the chips are the same ones in the same order, whatever the boat is doing", () => {
  const order = ["control", "link", "gps", "depth", "pole", "spot", "heading", "high"];
  const state = underway();
  for (const variant of [state, { ...state, connected: false }, { ...state, estop: true, armed: false }, without(state, "position", "depth", "power_pole")]) {
    for (const staleS of [null, 7]) {
      assert.deepEqual(chipsOf(variant, { staleS, transport: "live" }).map((item) => item.id), order);
    }
  }
});

test("underway, only what is engaged is filled", () => {
  const chips = chipsOf(underway(), LIVE);
  assert.deepEqual(chips.filter((item) => item.tone !== "quiet").map((item) => item.id), ["control", "heading"]);
  assert.deepEqual(chips.map((item) => item.value), ["ARMED", "OK", "FIX", "1.4", "UP", "OFF", "ON", "OFF"]);
  assert.ok(chips.every((item) => item.live));
});

test("a reading with no source is a dash, never a last value or a color", () => {
  const state = without({ ...underway(), power_pole: { ...underway().power_pole, state: "deployed", angle_deg: 90 } }, "position", "depth", "power_pole");
  for (const id of ["gps", "depth", "pole"] as const) {
    assert.deepEqual({ ...chip(id, state), caption: "" }, { id, caption: "", live: false, value: "—", tone: "quiet" });
  }
  assert.equal(chip("control", state).live, true);
  assert.equal(chip("heading", state).value, "ON");
});

test("losing the motor link takes the motor lamps with it, and nothing else", () => {
  const state = { ...underway(), armed: false, connected: false };
  assert.deepEqual([chip("link", state).value, chip("link", state).tone, chip("link", state).live], ["LOST", "alarm", true]);
  for (const id of ["spot", "heading", "high"] as const) assert.deepEqual([chip(id, state).live, chip(id, state).tone], [false, "quiet"]);
  for (const id of ["gps", "depth", "pole"] as const) assert.equal(chip(id, state).live, true);
});

test("with no data, the only solid chips are the ones raising an alarm", () => {
  const options = { staleS: 4, transport: "live" } as const;
  const solid = (state: DaemonState) => chipsOf(state, options).filter((item) => item.live);
  assert.deepEqual(solid(underway()).map((item) => [item.id, item.value, item.tone]), [["link", "NO DATA", "alarm"]]);
  assert.equal(chip("link", underway(), options).tag?.live, false);
  const stopped = { ...underway(), armed: false, estop: true };
  assert.deepEqual(solid(stopped).map((item) => item.value), ["E-STOP", "NO DATA"]);
});

test("the pole chip says where the pole is, and which way it is going", () => {
  const at = (state: DaemonState["power_pole"]["state"], angle_deg: number) => {
    const boat = underway();
    const { value, tone, travel } = chip("pole", { ...boat, power_pole: { ...boat.power_pole, state, angle_deg } });
    return [value, tone, travel];
  };
  assert.deepEqual(at("stowed", 3), ["UP", "quiet", undefined]);
  assert.deepEqual(at("deploying", 47.6), ["48°", "caution", "down"]);
  assert.deepEqual(at("deployed", 90), ["DOWN", "caution", undefined]);
  assert.deepEqual(at("stowing", 47.6), ["48°", "caution", "up"]);
});

test("simulated readings are always tagged as a simulator", () => {
  const state = underway();
  assert.deepEqual(chip("link", state).tag, { text: "SK", tone: "quiet", live: true });
  assert.equal(chip("link", { ...state, signalk: { ...state.signalk, connected: false } }).tag?.live, false);
  assert.equal(chip("link", state, { staleS: null, transport: "browser-sim" }).tag?.text, "SIM");
  assert.equal(chip("link", { ...state, mock: true }).tag?.text, "SIM");
});

test("a screen that opens on an old state counts its age from when it arrived", (t) => {
  let running = 1_000;
  let wall = 1_000_000;
  t.mock.method(performance, "now", () => running);
  t.mock.method(Date, "now", () => wall);
  const state = {};
  markArrival(state);
  running += 5_000;
  wall += 5_000;
  assert.equal(msSince(arrivedAt(state)), 5_000);
  // The page clock stops while an iPad sleeps.
  wall += 60_000;
  assert.equal(msSince(arrivedAt(state)), 65_000);
  // The wall clock can be set back.
  wall -= 3_600_000;
  running += 1_000;
  assert.equal(msSince(arrivedAt(state)), 6_000);
  assert.equal(msSince(arrivedAt({})), 0, "a state nobody stamped is new");
  assert.equal(msSince(arrivedAt(null)), 0);
});
