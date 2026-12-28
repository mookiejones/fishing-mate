import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(join(root, "src/styles.css"), "utf8");
const helmControls = readFileSync(join(root, "src/mfd/HelmControls.tsx"), "utf8");
const poleControls = readFileSync(join(root, "src/mfd/PowerPoleControls.tsx"), "utf8");
const icons = readFileSync(join(root, "src/mfd/icons.tsx"), "utf8");
const helm = readFileSync(join(root, "src/views/Helm.tsx"), "utf8");
const statusStrip = readFileSync(join(root, "src/mfd/StatusStrip.tsx"), "utf8");
const batteryReadout = readFileSync(join(root, "src/mfd/BatteryReadout.tsx"), "utf8");
const sim = readFileSync(join(root, "src/views/SimInspector.tsx"), "utf8");
const floatingDock = readFileSync(join(root, "src/mfd/FloatingDock.tsx"), "utf8");

test("marine touch targets keep primary 56px and secondary 48px", () => {
  assert.match(css, /--touch-primary:\s*56px/);
  assert.match(css, /--touch-secondary:\s*48px/);
  assert.match(css, /--touch-steer:\s*64px/);
  assert.match(css, /--touch-gap:\s*12px/);
  assert.match(css, /min-height:\s*var\(--touch-primary\)/);
  assert.match(css, /min-height:\s*var\(--touch-secondary\)/);
  assert.match(css, /min-height:\s*var\(--touch-steer\)/);
});

test("iPad Safari hold-to-steer protection and slider hit targets are present", () => {
  assert.match(css, /touch-action:\s*manipulation/);
  assert.match(css, /touch-action:\s*none/);
  assert.match(css, /-webkit-user-select:\s*none/);
  assert.match(css, /-webkit-touch-callout:\s*none/);
  assert.match(css, /height:\s*44px/);
  assert.match(css, /--touch-thumb:\s*32px/);
});

test("steer pads release on pointer cancel and lost capture", () => {
  assert.match(helmControls, /onPointerCancel=\{endHold\}/);
  assert.match(helmControls, /onLostPointerCapture=\{endHold\}/);
  assert.match(helmControls, /setPointerCapture/);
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
  assert.match(statusStrip, /BatteryReadout/);
  assert.match(batteryReadout, /BATT/);
  assert.match(batteryReadout, /SOC/);
  assert.match(batteryReadout, /DISCHARGE/);
  assert.match(batteryReadout, /password-protected/);
  assert.match(icons, /export function BatteryIcon/);
  assert.match(css, /\.battery-chip[\s\S]*min-height:\s*var\(--touch-secondary\)/);
  assert.match(css, /\.battery-close[\s\S]*min-height:\s*var\(--touch-secondary\)/);
  assert.match(css, /\.battery-chip[\s\S]*touch-action:\s*manipulation/);
  assert.match(css, /\.hud-top \.battery-chip[\s\S]*pointer-events:\s*auto/);
  assert.match(css, /\.hud-top[\s\S]*z-index:\s*9/);
});
