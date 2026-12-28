import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(join(root, "src/styles.css"), "utf8");
const tokens = readFileSync(join(root, "src/theme/tokens.css"), "utf8");
const helmControls = readFileSync(join(root, "src/mfd/HelmControls.tsx"), "utf8");
const poleControls = readFileSync(join(root, "src/mfd/PowerPoleControls.tsx"), "utf8");
const icons = readFileSync(join(root, "src/mfd/icons.tsx"), "utf8");
const helm = readFileSync(join(root, "src/views/Helm.tsx"), "utf8");
const masthead = readFileSync(join(root, "src/mfd/Masthead.tsx"), "utf8");
const statusStrip = readFileSync(join(root, "src/mfd/StatusStrip.tsx"), "utf8");
const batteryReadout = readFileSync(join(root, "src/mfd/BatteryReadout.tsx"), "utf8");
const batteryStatus = readFileSync(join(root, "src/status/battery.ts"), "utf8");
const sim = readFileSync(join(root, "src/views/SimInspector.tsx"), "utf8");
const floatingDock = readFileSync(join(root, "src/mfd/FloatingDock.tsx"), "utf8");

function px(name: string): number {
  const match = new RegExp(`--${name}:\\s*(\\d+)px`).exec(tokens);
  assert.ok(match, `tokens.css has no --${name}`);
  return Number(match[1]);
}

test("marine touch targets keep at least 56px primary and 48px secondary", () => {
  assert.ok(px("touch-primary") >= 56);
  assert.ok(px("touch-secondary") >= 48);
  assert.ok(px("touch-steer") >= 64);
  assert.ok(px("touch-gap") >= 12);
  assert.match(css, /min-height:\s*var\(--touch-primary\)/);
  assert.match(css, /min-height:\s*var\(--touch-secondary\)/);
  assert.match(css, /min-height:\s*var\(--touch-steer\)/);
});

test("no words are under 14px, which is the 20/40 line at arm's length", () => {
  const sizes = [...tokens.matchAll(/--t-[a-z]+:\s*(?:clamp\()?(\d+)px/g)].map(([, size]) => Number(size));
  assert.ok(sizes.length >= 8);
  assert.equal(Math.min(...sizes), 14);
  const set = [...css.matchAll(/font-size:\s*([^;}]+)/g)].map(([, value]) => value);
  for (const value of set) {
    for (const [, size] of value.matchAll(/([\d.]+)px/g)) assert.ok(Number(size) >= 14, `font-size: ${value}`);
    if (/\dem\b/.test(value)) assert.match(value, /^max\(.*var\(--t-min\)\)$/, `${value} has no floor`);
  }
});

test("the compass numbers stay at 14px as the card gets smaller", () => {
  const cardUnits = 418;
  const base = /\n\.rose-degree \{ font-size: (\d+)px/.exec(css);
  const short = /@container \(max-height: (\d+)px\) \{\s*\.rose-degree \{ font-size: (\d+)px/.exec(css);
  const narrow = /@container \(max-width: \d+px\) \{\s*\.rose \{[^}]*\}\s*\.rose-degree \{ font-size: (\d+)px/.exec(css);
  assert.ok(base && short && narrow);
  assert.ok((Number(base[1]) * (Number(short[1]) + 1)) / cardUnits >= 14);
  // An older iPad in Safari with its bars showing leaves a 279px card.
  for (const units of [short[2], narrow[1]]) assert.ok((Number(units) * 279) / cardUnits >= 14);
});

test("no layout squeezes the motor switches or pole buttons together", () => {
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selector]) => /\.(?:switches|switch|pole-row|pole-btn)\s*$/.test(selector.trim()));
  assert.ok(rules.length >= 8);
  for (const [, selector, body] of rules) {
    const where = selector.trim();
    if (/\.(?:switches|pole-row)$/.test(where)) {
      const gap = /(?:^|;|\s)gap:\s*(\d+)px/.exec(body);
      if (gap) assert.ok(Number(gap[1]) >= 10, `${where} gap ${gap[1]}px`);
    }
    for (const [, height] of body.matchAll(/(?:min-height|grid-auto-rows):\s*(?:minmax\()?(\d+)px/g)) {
      assert.ok(Number(height) >= 56, `${where} is ${height}px tall`);
    }
  }
});

test("iPad Safari hold-to-steer protection and slider hit targets are present", () => {
  assert.match(css, /touch-action:\s*manipulation/);
  assert.match(css, /touch-action:\s*none/);
  assert.match(css, /-webkit-user-select:\s*none/);
  assert.match(css, /-webkit-touch-callout:\s*none/);
  assert.match(css, /height:\s*44px/);
  assert.ok(px("touch-thumb") >= 32);
});

test("steer pads release on pointer cancel and lost capture", () => {
  assert.match(helmControls, /onPointerCancel=\{endHold\}/);
  assert.match(helmControls, /onLostPointerCapture=\{endHold\}/);
  assert.match(helmControls, /setPointerCapture/);
  assert.match(helmControls, /bindWindow/);
  assert.doesNotMatch(helmControls, /STOW POLE|DEPLOY POLE/);
});

test("Helm and 3D Sim keep Power-Pole controls separate from i-Pilot", () => {
  assert.match(helm, /Trolling Motor \(i-Pilot\)/);
  assert.match(helm, /Power-Pole/);
  assert.doesNotMatch(helm, /i-Pilot \/ Power-Pole/);
  assert.match(sim, /pole-dock/);
  assert.match(sim, /drive-dock/);
  assert.match(sim, /PowerPoleControls/);
});

test("i-Pilot and Power-Pole buttons use offline currentColor SVG icons", () => {
  assert.match(icons, /stroke="currentColor"/);
  assert.match(icons, /strokeWidth=\{STROKE\}/);
  assert.doesNotMatch(icons, /https?:\/\//);
  for (const name of [
    "SteerLeftIcon",
    "SteerRightIcon",
    "SpeedDownIcon",
    "SpeedUpIcon",
    "PropIcon",
    "SpotLockIcon",
    "HeadingLockIcon",
    "HighSpeedIcon",
    "StowPoleIcon",
    "DeployPoleIcon",
  ]) {
    assert.match(icons, new RegExp(`export function ${name}`));
  }
  assert.match(helmControls, /SteerLeftIcon/);
  assert.match(helmControls, /PropIcon/);
  assert.match(helmControls, /SpotLockIcon/);
  assert.match(helmControls, /HeadingLockIcon/);
  assert.match(helmControls, /HighSpeedIcon/);
  assert.match(helmControls, /HIGH SPEED/);
  assert.match(helmControls, /api\.motor\("hsb"\)/);
  assert.doesNotMatch(helmControls, />\s*HSB\s*</);
  assert.match(poleControls, /StowPoleIcon/);
  assert.match(poleControls, /DeployPoleIcon/);
  assert.match(css, /\.btn-icon/);
});

test("3D Sim Drive and Power-Pole docks hide, drag, clamp, and persist", () => {
  assert.match(sim, /FloatingDock/);
  assert.match(sim, /readDockOpen\("drive"\)/);
  assert.match(sim, /readDockOpen\("pole"\)/);
  assert.match(sim, /writeDockOpen\("drive"/);
  assert.match(sim, /writeDockOpen\("pole"/);
  assert.match(floatingDock, /fishing-mate\.sim\.\$\{id\}\.open/);
  assert.match(floatingDock, /fishing-mate\.sim\.\$\{id\}\.pos/);
  assert.match(floatingDock, /setPointerCapture/);
  assert.match(floatingDock, /onPointerCancel=\{endDrag\}/);
  assert.match(floatingDock, /onLostPointerCapture=\{endDrag\}/);
  assert.match(floatingDock, /clampDockPos/);
  assert.match(floatingDock, /orientationchange/);
  assert.match(floatingDock, /resetPosition/);
  assert.match(css, /\.dock-handle[\s\S]*touch-action:\s*none/);
  assert.match(css, /\.dock-icon-btn[\s\S]*min-width:\s*44px/);
  assert.match(css, /\.dock-icon-btn[\s\S]*min-height:\s*44px/);
  assert.match(icons, /export function GripIcon/);
  assert.match(icons, /export function HideIcon/);
});

test("bow battery chip is touch-sized and opens a detail readout", () => {
  assert.match(masthead, /StatusStrip/);
  assert.match(statusStrip, /BatteryReadout/);
  assert.match(batteryReadout, /BATT/);
  assert.match(batteryReadout, /SOC/);
  assert.match(batteryReadout, /batteryFlow/);
  assert.match(batteryStatus, /DISCHARGE/);
  assert.match(batteryReadout, /password-protected/);
  assert.match(icons, /export function BatteryIcon/);
  assert.match(css, /\.battery-chip[\s\S]*min-height:\s*var\(--touch-secondary\)/);
  assert.match(css, /\.battery-close[\s\S]*min-height:\s*var\(--touch-secondary\)/);
  assert.match(css, /\.battery-chip[\s\S]*touch-action:\s*manipulation/);
});

test("the masthead chip stays tappable above every panel, and overlays never take a touch", () => {
  const rule = (selector: string) => {
    const match = new RegExp(`(?:^|\\n)\\${selector} \\{([^}]*)\\}`).exec(css);
    assert.ok(match, `no ${selector} rule`);
    return match[1];
  };
  const z = (body: string) => Number(/z-index:\s*(\d+)/.exec(body)?.[1] ?? 0);
  const top = z(rule(".masthead"));
  assert.doesNotMatch(rule(".masthead"), /pointer-events:\s*none/);
  for (const selector of [".hud-top", ".floating-dock", ".annunciator", ".battery-panel"]) {
    assert.ok(z(rule(selector)) < top, `${selector} would cover the masthead`);
  }
  assert.ok(z(rule(".steer-edge")) > top);
  assert.match(rule(".steer-edge"), /pointer-events:\s*none/);
  assert.match(rule(".hud-top"), /pointer-events:\s*none/);
});

test("alerts share a cell with the instrument, so they never push a control", () => {
  assert.match(helm, /<div className="watch">\s*<Annunciator[\s\S]*?<BoatInstrument[\s\S]*?<\/div>/);
  assert.match(css, /\.instrument \{[^}]*flex:\s*1/);
  assert.match(css, /\.annunciator \{[^}]*flex:\s*none/);
});

test("a steer pad is solid only while the boat reports the hold", () => {
  assert.match(helmControls, /steering === direction \? "confirmed"/);
  assert.match(css, /\.steer-pad\.held \.plate-face[^}]*fill:\s*var\(--paper\)/);
  assert.match(css, /\.steer-pad\.confirmed \.plate-face[^}]*fill:\s*var\(--on\)/);
});
