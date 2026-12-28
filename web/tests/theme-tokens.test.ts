import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { HOME_WATERS, parseThemeMode, resolveTheme, sunAltitudeDeg, usablePosition } from "../src/theme/theme.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const tokens = read("src/theme/tokens.css").replace(/\/\*[\s\S]*?\*\//g, "");

type Rgb = [number, number, number];

function block(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(selector);
  assert.ok(start >= 0, `tokens.css has no ${selector}`);
  const body = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
}

const [srgb, p3] = tokens.split("@media (color-gamut: p3)");
const day = block(srgb, ':root[data-theme="day"]');
const night = block(srgb, ':root[data-theme="night"]');
const nightP3 = block(p3, ':root[data-theme="night"]');

function rgb(value: string): Rgb {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value);
  if (hex) return [1, 2, 3].map((i) => parseInt(hex[i], 16) / 255) as Rgb;
  const wide = /^color\(display-p3 ([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(value);
  assert.ok(wide, `unreadable color ${value}`);
  return [1, 2, 3].map((i) => Number(wide[i])) as Rgb;
}

function luminance(value: string): number {
  const [r, g, b] = rgb(value).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const ratio = (a: string, b: string, veil: number) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + veil) / (lo + veil);
};
const contrast = (a: string, b: string) => ratio(a, b, 0.05);

/**
 * What is left of that contrast on a 500 nit iPad in open shade on the water:
 * 20,000 lux off a 1.8% reflective screen adds about 115 nits everywhere.
 */
const inGlare = (a: string, b: string) => ratio(a, b, (20_000 * 0.018) / Math.PI / 500);

/** foreground, background, WCAG minimum, minimum left in glare */
const DAY_PAIRS: [string, string, number, number][] = [
  ["ink", "paper", 15, 5],
  ["ink", "water", 12, 4],
  ["ink", "shoal", 12, 4],
  ["ink-2", "paper", 7, 4],
  ["ink-2", "shoal", 7, 3.5],
  ["plate-ink", "plate", 15, 5],
  ["on-ink", "on", 4.5, 3],
  ["stop-ink", "stop", 4.5, 3],
  ["caution-ink", "caution", 8, 2.6],
  ["course", "water", 4.5, 2.8],
  // The SIM tag, which must never be missed.
  ["course-ink", "course", 4.5, 3],
  // Disabled controls: hollow, but still readable. Passive is how the boat boots.
  ["off-ink", "paper", 4.5, 3.5],
  ["off-ink", "shoal", 4.5, 3],
];

test("day pairs stay readable, including through sun glare", () => {
  for (const [fg, bg, wcag, glare] of DAY_PAIRS) {
    const plain = contrast(day[fg], day[bg]);
    const washed = inGlare(day[fg], day[bg]);
    assert.ok(plain >= wcag, `${fg} on ${bg}: ${plain.toFixed(2)} < ${wcag}`);
    assert.ok(washed >= glare, `${fg} on ${bg} in glare: ${washed.toFixed(2)} < ${glare}`);
  }
});

test("engaged, caution, and stop stay apart from an idle plate, and caution from stop, in glare", () => {
  for (const name of ["on", "stop", "caution"]) {
    assert.ok(inGlare(day[name], day.plate) >= 1.35, `${name} is too close to an idle plate`);
  }
  assert.ok(inGlare(day.caution, day.stop) >= 1.7, "a caution is too close to an alarm");
});

test("night lights only the red subpixel", () => {
  for (const [name, value] of Object.entries({ ...night, ...Object.fromEntries(Object.entries(nightP3).map(([k, v]) => [`p3 ${k}`, v])) })) {
    const [, g, b] = rgb(value);
    assert.equal(g + b, 0, `${name}: ${value} emits green or blue`);
  }
});

test("night text is readable and disabled text is dimmer, not gone", () => {
  for (const [fg, bg, wcag] of [
    ["ink", "paper", 5],
    ["ink", "water", 4.5],
    ["ink-2", "paper", 4.5],
    ["plate-ink", "plate", 4.5],
    ["on-ink", "on", 5],
    ["stop-ink", "stop", 5],
    ["caution-ink", "caution", 5],
    ["course-ink", "course", 5],
    ["off-ink", "paper", 3],
  ] as const) {
    const value = contrast(night[fg], night[bg]);
    assert.ok(value >= wcag, `${fg} on ${bg}: ${value.toFixed(2)} < ${wcag}`);
  }
  assert.ok(luminance(night["off-ink"]) < luminance(night.ink));
});

test("the drawing under a reading stays quieter than the reading", () => {
  for (const [name, theme] of Object.entries({ day, night })) {
    for (const [line, ground] of [
      ["water-line", "water"],
      ["water-line", "water-lite"],
      ["hair", "paper"],
      ["deck", "paper"],
      ["edge", "plate"],
    ] as const) {
      const drawn = contrast(theme[line], theme[ground]);
      const read = Math.min(contrast(theme.ink, theme.paper), contrast(theme["plate-ink"], theme.plate));
      assert.ok(drawn * 1.8 <= read, `${name}: ${line} on ${ground} is ${drawn.toFixed(2)} against ${read.toFixed(2)} for a reading`);
    }
  }
});

test("both themes define every color, and every lit night color has a P3 value", () => {
  const colors = (theme: Record<string, string>) => Object.keys(theme).filter((name) => name !== "gel").sort();
  assert.deepEqual(colors(night), colors(day));
  assert.deepEqual(Object.keys(nightP3).sort(), Object.keys(night).filter((name) => night[name] !== "#000000").sort());
});

test("components take color from tokens, so none can leak blue light at night", () => {
  const raw = /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|\b(?:white|black|gray|cyan|orange|green|blue)\s*[;}]/i;
  assert.doesNotMatch(read("src/styles.css").replace(/\/\*[\s\S]*?\*\//g, ""), raw);
  for (const dir of ["src/mfd", "src/views", "src/theme"]) {
    for (const file of readdirSync(join(root, dir)).filter((name) => name.endsWith(".tsx"))) {
      assert.doesNotMatch(read(`${dir}/${file}`), /(?:fill|stroke|color|background)\s*[=:]\s*["'{`]+\s*(?:#|rgb|hsl)/i, file);
    }
  }
});

test("theme choice survives junk and defaults to auto", () => {
  assert.equal(parseThemeMode("night"), "night");
  assert.equal(parseThemeMode("day"), "day");
  for (const junk of [null, undefined, "", "dark", "NIGHT"]) assert.equal(parseThemeMode(junk), "auto");
});

test("a chosen theme ignores the sun", () => {
  const noon = new Date("2026-12-27T17:20:00Z");
  const midnight = new Date("2026-12-27T05:20:00Z");
  assert.equal(resolveTheme("night", noon), "night");
  assert.equal(resolveTheme("day", midnight), "day");
});

test("auto turns red at the end of civil twilight in Cocoa Beach", () => {
  const at = (iso: string) => resolveTheme("auto", new Date(iso), { lat: 28.32, lon: -80.61 });
  // 27 Dec 2026: sunrise 07:13, sunset 17:33, civil twilight ends 17:59 EST.
  assert.equal(at("2026-12-27T17:20:00Z"), "day");
  assert.equal(at("2026-12-27T22:50:00Z"), "day", "17:50, sun down, still light");
  assert.equal(at("2026-12-27T23:08:00Z"), "night", "18:08");
  assert.equal(at("2026-12-27T11:35:00Z"), "night", "06:35");
  assert.equal(at("2026-12-27T11:58:00Z"), "day", "06:58, before sunrise");
  // 21 June 2026: civil twilight ends 20:49 EDT.
  assert.equal(at("2026-06-22T00:40:00Z"), "day");
  assert.equal(at("2026-06-22T00:58:00Z"), "night");
});

test("sun altitude matches known geometry", () => {
  assert.ok(sunAltitudeDeg(new Date("2026-03-20T12:07:00Z"), { lat: 0, lon: 0 }) > 89);
  const solstice = sunAltitudeDeg(new Date("2026-06-21T17:24:00Z"), { lat: 28.32, lon: -80.61 });
  assert.ok(Math.abs(solstice - (90 - 28.32 + 23.44)) < 0.3, `got ${solstice}`);
});

test("auto falls back to home waters without a usable position", () => {
  for (const bad of [null, undefined, {}, { lat: 0, lon: 0 }, { lat: Number.NaN, lon: 0 }, { lat: 120, lon: 10 }]) {
    assert.deepEqual(usablePosition(bad), HOME_WATERS);
  }
  assert.deepEqual(usablePosition({ lat: 27.76, lon: -82.63 }), { lat: 27.76, lon: -82.63 });
});
