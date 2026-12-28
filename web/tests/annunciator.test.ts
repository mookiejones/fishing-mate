import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BrowserSim } from "../src/sim/runtime.ts";
import { alertsOf, annunciate, ESTOP_NOT_SENT, modeOf } from "../src/status/annunciate.ts";
import { batteryAge, batteryTone } from "../src/status/battery.ts";
import { followHold, steeringSide, type SteerHold } from "../src/status/steer.ts";
import type { BatteryState, DaemonState } from "../src/types.ts";

const repo = join(dirname(fileURLToPath(import.meta.url)), "../..");

function makeSim() {
  let t = 0;
  const sim = new BrowserSim({ now: () => t, persistConfig: false, autoStart: false });
  sim.start();
  return sim;
}

const ids = (state: DaemonState, options = {}) => alertsOf(state, options).map((alert) => alert.id);
const withBattery = (patch: Partial<BatteryState>): DaemonState => {
  const state = makeSim().snapshot();
  return { ...state, battery: { ...(state.battery as BatteryState), ...patch } };
};

test("mode follows what the boat reports, not what was pressed", () => {
  const sim = makeSim();
  assert.equal(modeOf(sim.snapshot()).id, "passive");
  sim.arm();
  assert.equal(modeOf(sim.snapshot()).id, "ready");
  sim.motorCommand("speed-up");
  sim.motorCommand("prop");
  assert.equal(modeOf(sim.snapshot()).title, "PROP ON");
  sim.steer("left");
  assert.equal(modeOf(sim.snapshot()).id, "steer-left");
  sim.steerRelease();
  assert.equal(modeOf(sim.snapshot()).id, "running");
  sim.motorCommand("autopilot");
  assert.equal(modeOf(sim.snapshot()).title, "HDG LOCK");
});

test("a hold shows as steering only while the motor reports turning that way", () => {
  const sim = makeSim();
  sim.arm();
  const idle = sim.snapshot();
  const boat = (steer_hold: string | null, steering: number): DaemonState => ({ ...idle, steer_hold, motor: { ...idle.motor, steering } });
  const press = (steps: [finger: "left" | "right" | null, state: DaemonState][]) =>
    steps.reduce<SteerHold | null>((hold, [finger, state]) => followHold(hold, finger, state), null);

  assert.equal(steeringSide(boat("left", 1)), "left");
  assert.equal(steeringSide(boat("left", 0)), null);
  assert.equal(steeringSide(boat("left", 2)), null);
  assert.equal(steeringSide(boat(null, 1)), null);

  assert.deepEqual(press([["left", boat(null, 0)]]), { side: "left", phase: "asked" });
  assert.deepEqual(press([["left", boat(null, 0)], ["left", boat("left", 1)]]), { side: "left", phase: "steering" });

  // Live daemon at the maximum hold: the motor stops, but heartbeats keep the hold.
  const limit = press([["left", boat("left", 1)], ["left", boat("left", 0)]]);
  assert.deepEqual(limit, { side: "left", phase: "stopped" });
  assert.equal(modeOf(boat("left", 0), limit).id, "steer-stopped");
  assert.match(modeOf(boat("left", 0), limit).detail, /press steer left again/i);

  // Deadman, or the browser sim at its limit: the boat drops the hold under the finger.
  assert.deepEqual(press([["right", boat("right", 2)], ["right", boat(null, 0)]]), { side: "right", phase: "stopped" });

  assert.equal(press([["left", boat("left", 1)], [null, boat(null, 0)]]), null);
  assert.deepEqual(press([["left", boat("left", 1)], ["right", boat("left", 1)]]), { side: "right", phase: "asked" });
});

test("steering nobody on this screen is holding says so", () => {
  const sim = makeSim();
  sim.arm();
  const state = sim.snapshot();
  const mode = modeOf({ ...state, motor: { ...state.motor, steering: 2 }, steer_hold: null });
  assert.equal(mode.id, "turning-right");
  assert.match(mode.detail, /not held/i);
});

test("losing the motor replaces the mode instead of sitting beside it", () => {
  const sim = makeSim();
  sim.arm();
  sim.motorCommand("speed-up");
  sim.motorCommand("prop");
  const healthy = sim.snapshot();

  const frozen = annunciate(healthy, { staleS: 6 });
  assert.equal(frozen.main.kind === "alert" && frozen.main.alert.id, "no-data");

  sim.simulateLinkLoss(true);
  const lost = annunciate(sim.snapshot());
  assert.ok(lost.main.kind === "alert");
  assert.equal(lost.main.alert.id, "link");
  assert.equal(lost.main.alert.severity, "alarm");
  assert.match(lost.main.alert.detail, /hand remote/i);
});

test("E-Stop carries its own Clear and reports a motor that did not stop", () => {
  const sim = makeSim();
  sim.arm();
  sim.motorCommand("speed-up");
  sim.motorCommand("prop");
  const running = sim.snapshot();
  sim.estop();
  const stopped = annunciate(sim.snapshot());
  assert.ok(stopped.main.kind === "alert");
  assert.equal(stopped.main.alert.action, "clear-estop");
  assert.match(stopped.main.alert.detail, /Clear E-Stop, then Arm Control/);

  const stuck = annunciate({ ...sim.snapshot(), motor: running.motor });
  assert.ok(stuck.main.kind === "alert");
  assert.match(stuck.main.alert.detail, /still reports prop 0\.5.*hand remote/i);
});

test("an E-Stop that did not reach the boat is an alarm until one does", () => {
  const sim = makeSim();
  sim.arm();
  const [alert] = alertsOf(sim.snapshot(), { refused: ESTOP_NOT_SENT });
  assert.equal(alert.title, "E-STOP NOT SENT");
  assert.equal(alert.severity, "alarm");
  assert.match(alert.detail, /kill switch/i);
  sim.estop();
  assert.ok(!ids(sim.snapshot(), { refused: ESTOP_NOT_SENT }).includes("estop-not-sent"));

  const [plain] = alertsOf(sim.snapshot(), { refused: "Load failed" }).filter((item) => item.title === "NOT DONE");
  assert.equal(plain.detail, "The boat did not answer.");
});

test("disarming stops the prop, and a prop left on while passive is still called out", () => {
  const sim = makeSim();
  sim.arm();
  sim.motorCommand("speed-up");
  sim.motorCommand("prop");
  assert.ok(!ids(sim.snapshot()).includes("running"));
  sim.disarm();
  const stopped = sim.snapshot();
  assert.equal(stopped.motor.prop_on, false);
  assert.ok(!ids(stopped).includes("running"));
  assert.equal(modeOf(stopped).id, "passive");

  sim.arm();
  sim.motorCommand("prop");
  sim.armed = false;
  const leftover = sim.snapshot();
  assert.equal(leftover.motor.prop_on, true);
  assert.ok(ids(leftover).includes("running"));
});

test("hand remote, pole interlock, and refusals sit beside the mode", () => {
  const sim = makeSim();
  sim.arm();
  sim.physics.power_pole.angle_deg = 90;
  sim.physics.power_pole.target_deg = 90;
  const down = annunciate(sim.snapshot(), { refused: "Power-Pole propulsion interlock" });
  assert.equal(down.main.kind, "mode");
  assert.deepEqual(down.side.map((alert) => alert.id), ["refused:Power-Pole propulsion interlock", "pole"]);
  assert.equal(down.side[0].action, "dismiss");

  sim.simulateRemoteOverride();
  assert.ok(ids(sim.snapshot()).includes("remote"));
});

test("every warning the daemon can send has its own sign, and an unknown one is still shown", () => {
  const source = readFileSync(join(repo, "src/fishing_mate/daemon/runtime.py"), "utf8");
  const warnings = [...source.matchAll(/warnings\.append\(\s*"([^"]+)"/g)].map((match) => match[1]);
  assert.ok(warnings.length >= 5, "daemon warnings not found");
  const state = makeSim().snapshot();
  for (const warning of warnings) {
    const alerts = alertsOf({ ...state, warnings: [warning] });
    assert.ok(!alerts.some((alert) => alert.id.startsWith("other:")), `no sign for "${warning}"`);
  }
  const unknown = alertsOf({ ...state, warnings: ["Bilge high water"] });
  assert.equal(unknown.at(-1)?.detail, "Bilge high water");
});

test("a nearly empty pack never looks merely low", () => {
  const tone = (patch: Partial<BatteryState>) => batteryTone(withBattery(patch).battery);
  assert.equal(tone({ percent: 60 }), "ok");
  assert.equal(tone({ percent: 19 }), "caution");
  assert.equal(tone({ percent: 6 }), "alarm");
  assert.equal(tone({ percent: 6, stale: true }), "alarm");
  assert.equal(tone({ percent: 60, stale: true }), "caution");
  assert.equal(tone({ percent: 60, protection: ["cell_under_voltage"] }), "alarm");
  assert.equal(batteryTone(null), "caution");
  assert.equal(batteryTone(null, "password-protected"), "alarm");
});

test("a battery reading keeps ageing while the boat is silent", () => {
  const { battery } = withBattery({ age_s: 42 });
  assert.equal(batteryAge(battery, null), 42);
  assert.equal(batteryAge(battery, 7), 49);
  assert.equal(batteryAge(withBattery({ age_s: undefined }).battery, 7), null);
  assert.equal(batteryAge(null, 7), null);
});

test("a low pack is annunciated on every screen, not only on the chip", () => {
  assert.deepEqual(ids(withBattery({ percent: 60 })), []);
  assert.deepEqual(ids(withBattery({ percent: 14 })), ["battery-low"]);
  const critical = alertsOf(withBattery({ percent: 6 }));
  assert.equal(critical[0].id, "battery-critical");
  assert.equal(critical[0].severity, "alarm");
  // A stale reading is not evidence of the present charge.
  assert.deepEqual(ids(withBattery({ percent: 6, stale: true })), []);
});
