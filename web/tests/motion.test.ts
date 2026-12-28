import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const src = join(dirname(fileURLToPath(import.meta.url)), "../src");
const read = (path: string) => readFileSync(join(src, path), "utf8");
const readCss = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "");
const motion = readCss("motion.css");
const styles = readCss("styles.css");

interface Rule {
  /** The at-rule it sits in, if any. */
  at: string;
  selectors: string[];
  body: Record<string, string>;
}

/** Splits on commas that are not inside parentheses. */
const list = (text: string) => text.split(/,(?![^()]*\))/).map((part) => part.trim());

function rulesOf(css: string): Rule[] {
  const rules: Rule[] = [];
  const open: string[] = [];
  let text = "";
  for (const char of css) {
    if (char === "{") {
      open.push(text.trim());
      text = "";
    } else if (char === "}") {
      const head = open.pop();
      assert.ok(head, "unbalanced braces");
      const body = text.split(";").map((line) => line.trim()).filter(Boolean);
      if (body.length > 0) {
        rules.push({
          at: open.join(" "),
          selectors: list(head),
          body: Object.fromEntries(body.map((line) => [line.slice(0, line.indexOf(":")).trim(), line.slice(line.indexOf(":") + 1).trim()])),
        });
      }
      text = "";
    } else {
      text += char;
    }
  }
  assert.equal(open.length, 0, "unbalanced braces");
  return rules;
}

const moving = rulesOf(motion);
const keyframes = moving.filter((rule) => rule.at.startsWith("@keyframes"));
const plain = moving.filter((rule) => rule.at === "");
const HELD_STILL = [".estop-btn", ".alert", ".tone-alarm", ".hollow", ".reading-stale", ".not-live"];
const STOPPED = { animation: "none !important", transition: "none !important" };
const heldStill = plain.filter((rule) => rule.body.animation === STOPPED.animation);

/** Every animation in the file: who runs it, its name, seconds, and whether it repeats. */
const animations = plain
  .filter((rule) => rule.body.animation && !heldStill.includes(rule))
  .flatMap((rule) =>
    list(rule.body.animation).map((value) => {
      const time = /([\d.]+)(ms|s)\b/.exec(value);
      assert.ok(time, `no duration in ${value}`);
      return {
        selectors: rule.selectors,
        name: value.split(/\s+/)[0],
        seconds: Number(time[1]) / (time[2] === "ms" ? 1000 : 1),
        loops: /\binfinite\b/.test(value),
      };
    }),
  );

test("only transform and opacity ever move, so the GPU does the work", () => {
  assert.ok(keyframes.length >= 10 && animations.length >= 10, "the parser found nothing to check");
  for (const { at, body } of keyframes) {
    for (const property of Object.keys(body)) assert.match(property, /^(?:transform|opacity)$/, `${at} moves ${property}`);
  }
  for (const { selectors, body } of plain) {
    for (const value of list(body.transition ?? "")) assert.match(value, /^(?:$|none|transform\b|opacity\b)/, `${selectors} moves ${value}`);
    assert.match(body["will-change"] ?? "transform", /^transform$/);
  }
});

test("all movement is in motion.css, where these rules can see it", () => {
  for (const { at, selectors, body } of rulesOf(styles)) {
    assert.doesNotMatch(at, /@keyframes/);
    for (const property of Object.keys(body)) assert.doesNotMatch(property, /^(?:animation|transition|will-change|scroll-behavior)/, `${selectors}`);
  }
  for (const dir of ["mfd", "views", "theme"]) {
    for (const file of readdirSync(join(src, dir)).filter((name) => name.endsWith(".tsx"))) {
      assert.doesNotMatch(read(`${dir}/${file}`), /\b(?:animation|transition)(?:[A-Z]\w*)?\s*[:=]|\.animate\(|<animate/, file);
    }
  }
});

test("every animation that is named exists, and every one that exists is used", () => {
  const defined = [...new Set(keyframes.map((rule) => rule.at.replace("@keyframes ", "")))].sort();
  assert.deepEqual([...new Set(animations.map((item) => item.name))].sort(), defined);
});

test("a new value is there in full from its first frame, never faded in", () => {
  for (const { name, loops } of animations) {
    if (loops) continue;
    for (const { selectors, body } of keyframes.filter((rule) => rule.at === `@keyframes ${name}`)) {
      if (selectors.some((step) => step === "from" || step === "0%")) assert.equal(Number(body.opacity ?? 1), 1, `${name} fades in`);
    }
  }
});

test("one-shots are over before the next reading could matter", () => {
  for (const { name, seconds, loops } of animations) if (!loops) assert.ok(seconds <= 0.5, `${name} takes ${seconds} s`);
});

test("a loop means the boat reports that movement, and none can strobe", () => {
  const loops = animations.filter((item) => item.loops);
  assert.deepEqual(loops.flatMap((item) => item.selectors).sort(), [
    ".mode-running .prop-blades",
    ".mode-steer-left .chev",
    ".mode-steer-right .chev",
    ".pull",
    ".steer-pad.confirmed .chev",
    ".switch.engaged .prop-blades",
    ".travel-down",
    ".travel-up",
  ]);
  // WCAG 2.3.1 allows three flashes a second.
  for (const { name, seconds } of loops) assert.ok(seconds >= 0.8, `${name} repeats every ${seconds} s`);
});

test("E-Stop, alarms, and anything not live are held still, with everything inside them", () => {
  assert.equal(heldStill.length, 1);
  const [rule] = heldStill;
  assert.deepEqual(rule.body, STOPPED);
  for (const name of HELD_STILL) {
    assert.ok(rule.selectors.includes(name), `${name} can move`);
    assert.ok(rule.selectors.includes(`${name} *`), `the contents of ${name} can move`);
    assert.match(styles, new RegExp(`\\${name}\\b`), `${name} is not a class any more`);
  }
  for (const { selectors } of plain.filter((other) => other !== rule)) {
    assert.doesNotMatch(selectors.join(), /estop|alert(?!-icon)|alarm|hollow|stale|not-live/, "safety state is only ever named to be stopped");
  }
});

test("a press sinks the plate and never the button, and E-Stop does not even do that", () => {
  const pressed = rulesOf(styles).filter((rule) => rule.body.transform && rule.selectors.some((selector) => /:active|\.held/.test(selector)));
  assert.ok(pressed.length > 0);
  for (const selector of pressed.flatMap((rule) => rule.selectors)) {
    assert.match(selector, /(?:::before|> \*)$/, `${selector} would move the touch target`);
    if (selector.includes(":active")) assert.match(selector, /:not\(\.estop-btn\)/, `${selector} would move E-Stop`);
  }
  const lift = /--lift:\s*(\d+)px/.exec(read("theme/tokens.css"));
  assert.equal(/const LIFT = (\d+);/.exec(read("mfd/Plate.tsx"))?.[1], lift?.[1], "shaped and square plates stand off by different amounts");
});

test("Reduce Motion turns all of it off", () => {
  const reduced = moving.filter((rule) => rule.at === "@media (prefers-reduced-motion: reduce)");
  const all = reduced.find((rule) => rule.selectors.includes("*"));
  assert.deepEqual(all?.selectors, ["*", "*::before", "*::after"]);
  assert.deepEqual(all?.body, STOPPED);
  assert.match(read("mfd/motion.ts"), /prefers-reduced-motion: reduce/, "a closing panel leaves a copy to fade");
});

test("rules for the lettering beside a reading cannot catch its digits", () => {
  // Figure draws every digit in a span, so a loose `span` selector could fill in a hollow, stale figure.
  for (const { selectors } of [...rulesOf(styles), ...moving]) {
    for (const selector of selectors) assert.doesNotMatch(selector, /[^>\s]\s+span\b/, selector);
  }
});
