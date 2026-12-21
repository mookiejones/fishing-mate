import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(join(root, "src/styles.css"), "utf8");
const helmControls = readFileSync(join(root, "src/mfd/HelmControls.tsx"), "utf8");
const helm = readFileSync(join(root, "src/views/Helm.tsx"), "utf8");
const sim = readFileSync(join(root, "src/views/SimInspector.tsx"), "utf8");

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
