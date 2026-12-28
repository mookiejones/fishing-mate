import assert from "node:assert/strict";
import { test } from "node:test";
import { BEAM_M, halfBeam, HATCHES, hatchPath, LOA_M, planPath } from "../src/mfd/boatPlan.ts";
import { RING_CORES, RING_DASHES, RING_R, ringArc, ringPoint } from "../src/mfd/chargeRing.ts";
import { fmtDeg, nearestTurn } from "../src/mfd/format.ts";
import { insetPolygon, platePath, platePoints, type PlateShape } from "../src/mfd/plateGeometry.ts";
import * as hull from "../src/scene/boat/hullGeometry.ts";

test("the Helm's boat plan is the same hull the 3D scene draws", () => {
  assert.equal(LOA_M, hull.LOA_M);
  assert.equal(BEAM_M, hull.BEAM_M);
  for (let s = 0; s <= 1; s += 0.01) assert.equal(halfBeam(s), hull.halfBeam(s), `station ${s.toFixed(2)}`);
  assert.match(planPath(30), /^M[\d. L-]+Z$/);
});

test("the Helm's deck hatches are the 3D scene's hatches", () => {
  assert.deepEqual(HATCHES, hull.HATCHES);
  assert.equal(hatchPath(30).split("M").length - 1, HATCHES.length);
  assert.doesNotMatch(hatchPath(30), /NaN|Infinity/);
});

test("bearings are three digits and never read 360", () => {
  assert.equal(fmtDeg(7.2), "007°");
  assert.equal(fmtDeg(359.6), "000°");
  assert.equal(fmtDeg(-0.4), "000°");
  assert.equal(fmtDeg(-90), "270°");
  assert.equal(fmtDeg(719.4), "359°");
});

test("the compass card takes the short way through north", () => {
  assert.equal(nearestTurn(350, 10), 370);
  assert.equal(nearestTurn(10, 350), -10);
  assert.equal(nearestTurn(730, 15), 735);
  let turn = 0;
  for (let heading = 0; heading <= 1080; heading += 7) turn = nearestTurn(turn, heading % 360);
  assert.ok(Math.abs(turn - 1078) < 1e-6, "three turns to starboard stay three turns");
});

const SIZES = [
  [304, 193],
  [134, 96],
  [390, 98],
  [64, 64],
] as const;

test("steer and pole plates point the way they move the boat", () => {
  for (const [w, h] of SIZES) {
    const tip = (shape: PlateShape, pick: (p: readonly [number, number]) => boolean) => platePoints(shape, w, h).filter(pick);
    assert.deepEqual(tip("left", ([x]) => x === 0), [[0, h / 2]]);
    assert.deepEqual(tip("right", ([x]) => x === w), [[w, h / 2]]);
    assert.deepEqual(tip("up", ([, y]) => y === 0), [[w / 2, 0]]);
    assert.deepEqual(tip("down", ([, y]) => y === h), [[w / 2, h]]);
  }
});

test("only E-Stop is an octagon, and a square one is regular", () => {
  const points = platePoints("octagon", 200, 200);
  assert.equal(points.length, 8);
  const sides = points.map(([x, y], i) => Math.hypot(points[(i + 1) % 8][0] - x, points[(i + 1) % 8][1] - y));
  for (const side of sides) assert.ok(Math.abs(side - sides[0]) < 1e-6);
  for (const shape of ["left", "right", "up", "down"] as const) assert.equal(platePoints(shape, 200, 200).length, 5);
});

test("the reflective line runs parallel inside the plate at any size", () => {
  for (const shape of ["left", "right", "up", "down", "octagon"] as const) {
    for (const [w, h] of SIZES) {
      const outer = platePoints(shape, w, h);
      const inner = insetPolygon(outer, 8);
      outer.forEach(([ax, ay], i) => {
        const [bx, by] = outer[(i + 1) % outer.length];
        const length = Math.hypot(bx - ax, by - ay);
        for (const j of [i, (i + 1) % inner.length]) {
          const [px, py] = inner[j];
          const distance = ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) / length;
          assert.ok(Math.abs(distance - 8) < 1e-6, `${shape} ${w}x${h} edge ${i}: ${distance}`);
        }
      });
      assert.doesNotMatch(platePath(shape, w, h, 8, 6), /NaN|Infinity/);
    }
  }
});

const near = (actual: number, expected: number, what: string) => assert.ok(Math.abs(actual - expected) < 0.02, `${what}: ${actual}, not ${expected}`);
const sum = (dashes: string) => dashes.split(" ").reduce((total, dash) => total + Number(dash), 0);

test("the battery ring starts at the top and runs clockwise, a percent at a time", () => {
  for (const [percent, x, y] of [[0, 0, -1], [25, 1, 0], [50, 0, 1], [75, -1, 0], [100, 0, -1]] as const) {
    const [px, py] = ringPoint(RING_R, percent);
    near(px, x * RING_R, `${percent}% across`);
    near(py, y * RING_R, `${percent}% down`);
  }
});

test("the ring is drawn to the charge, and a full one is not an empty one", () => {
  for (const percent of [1, 7, 20, 50, 78, 99.5, 100]) {
    // SVG drops an arc that ends where it starts, so each is drawn in two halves.
    const arcs = [...ringArc(RING_R, percent).matchAll(/A50 50 0 0 1 (-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]);
    assert.equal(arcs.length, 2);
    [percent / 2, percent].forEach((stop, i) => {
      const [x, y] = ringPoint(RING_R, stop);
      near(arcs[i][0], x, `${percent}% half ${i + 1} across`);
      near(arcs[i][1], y, `${percent}% half ${i + 1} down`);
    });
  }
});

test("a ring segment is 5%, and hollowing it leaves an even outline", () => {
  assert.equal(sum(RING_DASHES), 5);
  near(sum(RING_CORES.strokeDasharray), 5, "core repeat");
  const segment = Number(RING_DASHES.split(" ")[0]);
  const core = Number(RING_CORES.strokeDasharray.split(" ")[0]);
  const margin = -Number(RING_CORES.strokeDashoffset);
  near(margin * 2 + core, segment, "outline");
});
