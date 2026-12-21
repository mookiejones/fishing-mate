import assert from "node:assert/strict";
import { test } from "node:test";
import {
  POLE_GEOMETRY,
  ipilotPropRate,
  ipilotSteerTarget,
  powerPolePose,
  powerPoleVisualState,
  slewToward,
  smoothApproach,
} from "../src/scene/boat/kinematics.ts";

test("power-pole telemetry collapses to three modeled states", () => {
  assert.equal(powerPoleVisualState(0, "stowed"), "stowed");
  assert.equal(powerPoleVisualState(40, "deploying"), "transitioning");
  assert.equal(powerPoleVisualState(40, "stowing"), "transitioning");
  assert.equal(powerPoleVisualState(90, "deployed"), "deployed");
  assert.equal(powerPoleVisualState(10), "stowed");
  assert.equal(powerPoleVisualState(45), "transitioning");
  assert.equal(powerPoleVisualState(80), "deployed");
  assert.equal(powerPoleVisualState(20, null, { stowedMaxDeg: 25, deployedMinDeg: 60 }), "stowed");
});

test("stowed spike is clear of the water and deployed spike reaches the bottom", () => {
  const pivotY = 0.32;
  const up = powerPolePose(0);
  const down = powerPolePose(90);
  assert.ok(pivotY + up.spikeBottomY > 0.1, "stowed spike tip should sit above the waterline");
  assert.ok(pivotY + down.spikeBottomY < -0.9, "deployed spike should reach a ~1 m flats bottom");
  assert.ok(down.carrier.z > up.carrier.z, "deploying swings the carrier aft");
});

test("linkage moves monotonically through the transitioning range", () => {
  let prev = powerPolePose(0);
  for (let a = 5; a <= 90; a += 5) {
    const pose = powerPolePose(a);
    assert.ok(pose.spikeBottomY < prev.spikeBottomY, `spike should descend at ${a}°`);
    assert.ok(Math.abs(Math.hypot(pose.carrier.y, pose.carrier.z) - POLE_GEOMETRY.armLength) < 1e-9);
    prev = pose;
  }
  assert.deepEqual(powerPolePose(-20), powerPolePose(0));
  assert.deepEqual(powerPolePose(200), powerPolePose(90));
});

test("smoothing converges without overshoot", () => {
  let v = 0;
  for (let i = 0; i < 120; i += 1) {
    v = smoothApproach(v, 90, 1 / 60);
    assert.ok(v <= 90);
  }
  assert.ok(v > 89.9);
  assert.equal(slewToward(0, 1, 2, 0.25), 0.5);
  assert.equal(slewToward(0.9, 1, 2, 0.25), 1);
});

test("i-Pilot steer and prop visuals follow telemetry only", () => {
  assert.ok(ipilotSteerTarget(1) > 0);
  assert.ok(ipilotSteerTarget(2) < 0);
  assert.equal(ipilotSteerTarget(0), 0);
  assert.equal(ipilotPropRate(false, 10), 0);
  assert.ok(ipilotPropRate(true, 10) > ipilotPropRate(true, 1));
});
