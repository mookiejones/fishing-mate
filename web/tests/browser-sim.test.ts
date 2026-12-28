import assert from "node:assert/strict";
import { test } from "node:test";
import { Cmd, SimulatedMotor } from "../src/sim/motor.ts";
import { PhysicsEngine } from "../src/sim/physics.ts";
import { BrowserSim, SafetyError } from "../src/sim/runtime.ts";
import { boatTelemetryDelta } from "../src/sim/signalk.ts";

function makeSim() {
  let t = 0;
  const sim = new BrowserSim({
    now: () => t,
    persistConfig: false,
    autoStart: false,
  });
  sim.start();
  return {
    sim,
    advance(seconds: number) {
      t += seconds;
    },
    now: () => t,
  };
}

test("passive boot rejects motor commands until Arm Control", () => {
  const { sim } = makeSim();
  const state = sim.snapshot();
  assert.equal(state.armed, false);
  assert.equal(state.mode, "passive");
  assert.throws(() => sim.steer("left"), (err: unknown) => err instanceof SafetyError);
  assert.throws(() => sim.motorCommand("prop"), /disarmed/);
  sim.arm();
  sim.motorCommand("speed-up");
  assert.equal(sim.motor.speed_half_steps, 1);
  sim.motorCommand("prop");
  assert.equal(sim.motor.prop_on, true);
});

test("E-Stop latches, idles the motor, and requires Clear E-Stop before re-arm", () => {
  const { sim } = makeSim();
  sim.arm();
  sim.motorCommand("prop");
  sim.motorCommand("autopilot");
  sim.motorCommand("hsb");
  sim.motorCommand("spot-lock");
  sim.steer("right");
  assert.equal(sim.motor.steering, 2);
  sim.estop();
  const state = sim.snapshot();
  assert.equal(state.armed, false);
  assert.equal(state.estop, true);
  assert.equal(sim.motor.steering, 0);
  assert.equal(sim.motor.prop_on, false);
  assert.equal(sim.motor.autopilot_on, false);
  assert.equal(sim.motor.high_speed_bypass, false);
  assert.equal(sim.motor.spot_lock, false);
  assert.throws(() => sim.arm(), /E-Stop/);
  sim.clearEstop();
  sim.arm();
  assert.equal(sim.armed, true);
});

test("Disarm releases steer and stops the prop", () => {
  const { sim } = makeSim();
  sim.arm();
  sim.motorCommand("prop");
  sim.steer("left");
  assert.equal(sim.motor.prop_on, true);
  sim.disarm();
  assert.equal(sim.armed, false);
  assert.equal(sim.motor.steering, 0);
  assert.equal(sim.motor.prop_on, false);
});

test("steer hold watchdog releases when heartbeats stop", () => {
  const ctx = makeSim();
  ctx.sim.arm();
  ctx.sim.steer("left");
  assert.equal(ctx.sim.motor.steering, 1);
  ctx.sim.steerHeartbeat();
  ctx.advance(0.2);
  ctx.sim.checkSafety();
  assert.equal(ctx.sim.motor.steering, 1);
  ctx.advance(0.5);
  ctx.sim.checkSafety();
  assert.equal(ctx.sim.motor.steering, 0);
  assert.equal(ctx.sim.snapshot().steer_hold, null);
});

test("Power-Pole travels through deploying to deployed and stowing to stowed", () => {
  const { sim } = makeSim();
  sim.physics.power_pole.travel_s = 0.4;
  sim.setPowerPole({ action: "deploy" });
  const seen = new Set<string>();
  for (let i = 0; i < 20; i += 1) {
    sim.tick(0.05);
    seen.add(sim.physics.power_pole.state);
  }
  assert.ok(seen.has("deploying"));
  assert.equal(sim.physics.power_pole.state, "deployed");
  assert.ok(sim.physics.power_pole.angle_deg >= 70);
  assert.equal(sim.snapshot().power_pole.interlock_active, true);
  sim.setPowerPole({ action: "stow" });
  const stowSeen = new Set<string>();
  for (let i = 0; i < 20; i += 1) {
    sim.tick(0.05);
    stowSeen.add(sim.physics.power_pole.state);
  }
  assert.ok(stowSeen.has("stowing"));
  assert.equal(sim.physics.power_pole.state, "stowed");
});

test("Power-Pole interlock blocks prop until soft-lock override", () => {
  const { sim } = makeSim();
  sim.physics.power_pole.angle_deg = 90;
  sim.physics.power_pole.target_deg = 90;
  sim.arm();
  assert.throws(() => sim.motorCommand("prop"), /interlock/);
  assert.equal(sim.motor.prop_on, false);
  sim.setSoftLockOverride(true);
  sim.motorCommand("prop");
  assert.equal(sim.motor.prop_on, true);
});

test("physics thrust, Spot-Lock hold, and Signal K delta stay consistent", () => {
  const engine = new PhysicsEngine();
  engine.environment.wind_speed_mps = 0;
  engine.environment.current_speed_mps = 0;
  const motor = {
    prop_on: true,
    speed_half_steps: 10,
    steering: 0,
    spot_lock: false,
    autopilot_on: false,
    autopilot_heading_deg: 0,
    high_speed_bypass: false,
  };
  for (let i = 0; i < 40; i += 1) engine.step(0.05, motor);
  assert.ok(engine.boat.sog_mps > 0.2);

  engine.environment.wind_speed_mps = 4;
  engine.environment.current_speed_mps = 0.4;
  const lock = { ...motor, spot_lock: true, speed_half_steps: 4 };
  engine.step(0.05, lock);
  const target = engine.boat.spot_lock_target;
  assert.ok(target);
  for (let i = 0; i < 80; i += 1) engine.step(0.05, lock);
  const dx = engine.boat.x_m - target![0];
  const dy = engine.boat.y_m - target![1];
  assert.ok(Math.hypot(dx, dy) < 4);

  const { sim } = makeSim();
  const delta = boatTelemetryDelta(sim.snapshot()) as { updates: Array<{ values: Array<{ path: string }> }> };
  const paths = delta.updates[0].values.map((item) => item.path);
  assert.ok(paths.includes("navigation.headingTrue"));
  assert.ok(paths.includes("fishingMate.powerPole.state"));
});

test("browser sim bow battery reports 36V LiFePO4 values and drains under thrust", () => {
  const { sim } = makeSim();
  const idle = sim.snapshot().battery;
  assert.ok(idle);
  assert.ok(idle.voltage > 39 && idle.voltage < 41);
  assert.ok(idle.percent > 90);
  assert.equal(idle.full_ah, 50);
  assert.equal(idle.discovery_state, "connected");
  assert.ok((idle.cell_min_v ?? 0) > 3.2);
  sim.arm();
  sim.motorCommand("prop");
  for (let i = 0; i < 8; i += 1) sim.motorCommand("speed-up");
  sim.tick(2);
  const loaded = sim.snapshot().battery;
  assert.ok(loaded);
  assert.ok((loaded.current ?? 0) < -1);
  assert.equal(loaded.discharging, true);
  assert.ok((loaded.power_w ?? 0) < 0);
  assert.ok((loaded.remaining_ah ?? 50) < (idle.remaining_ah ?? 0));
  assert.ok(loaded.voltage < idle.voltage);
});

test("prop speed stays within 0–10 and i-Pilot commands apply sequentially", () => {
  const motor = new SimulatedMotor();
  for (let i = 0; i < 25; i += 1) motor.apply(Cmd.SPEED_UP);
  assert.equal(motor.speed_half_steps, 20);
  assert.equal(motor.speed, 10);
  for (let i = 0; i < 25; i += 1) motor.apply(Cmd.SPEED_DOWN);
  assert.equal(motor.speed, 0);
  motor.apply(Cmd.AUTOPILOT_TOGGLE);
  assert.equal(motor.autopilot_on, true);
  motor.apply(Cmd.SPOT_LOCK_TOGGLE);
  assert.equal(motor.spot_lock, true);
});
