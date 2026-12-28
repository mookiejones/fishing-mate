import assert from "node:assert/strict";
import { test } from "node:test";
import { firstFigure, nextFigure, SETTLED_MS, type FigureState } from "../src/status/figure.ts";

const shown = (figure: FigureState) => figure.cells.map((cell) => cell.char).join("");
/** Which places moved between two figures, and which way. */
const moved = (before: FigureState, after: FigureState) => {
  const shift = before.cells.length - after.cells.length;
  return after.cells.map((cell, i) => (cell.slides > (before.cells[i + shift]?.slides ?? 0) ? (cell.rising ? "u" : "d") : ".")).join("");
};
const change = (from: string, to: string, quietMs = SETTLED_MS) => {
  const before = firstFigure(from, 0);
  const after = nextFigure(before, to, quietMs);
  return { shown: shown(after), moved: moved(before, after) };
};

test("the new value is always the whole figure at once", () => {
  for (const [from, to] of [["047°", "048°"], ["9.9", "10.0"], ["———°", "047°"], ["2.4", "—"], ["100", "7"]]) {
    for (const quiet of [0, SETTLED_MS]) assert.equal(change(from, to, quiet).shown, to);
  }
});

test("only the digits that changed move, in the direction of the change", () => {
  assert.equal(change("047°", "048°").moved, "..u.");
  assert.equal(change("1.5", "1.4").moved, "..d");
  assert.equal(change("9.9", "10.0").moved, "uu.u");
  assert.equal(change("-80.65012", "-80.65013").moved, "........d");
});

test("bearings go up through north", () => {
  assert.equal(change("359°", "000°").moved, "uuu.");
  assert.equal(change("000°", "359°").moved, "ddd.");
  assert.equal(change("0°", "90°").moved, "u..", "the zero is already in its place");
});

test("a figure that is already changing does not shimmer", () => {
  let figure = firstFigure("040°", 0);
  figure = nextFigure(figure, "041°", 1_000);
  const slides = figure.cells.map((cell) => cell.slides);
  for (let i = 0; i < 20; i++) figure = nextFigure(figure, `${String(42 + i).padStart(3, "0")}°`, 1_200 + i * 200);
  assert.deepEqual(figure.cells.map((cell) => cell.slides), slides);
  assert.equal(shown(figure), "061°");
});

test("a figure that just appeared, or a reading lost or found, does not move", () => {
  assert.equal(change("2.4", "2.5", SETTLED_MS - 1).moved, "...");
  assert.equal(change("2.4", "—").moved, ".");
  assert.equal(change("———°", "047°").moved, "....");
});

test("the same text is the same figure, so a re-render never replays a slide", () => {
  const figure = nextFigure(firstFigure("1.4", 0), "1.5", 5_000);
  assert.equal(nextFigure(figure, "1.5", 9_000), figure);
});
