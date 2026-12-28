# Helm UI design

The design language for the 2D interface in `web/`: Helm, the panels around the 3D Sim, and Config.

It is used on an iPad at the helm of a 1994 ActionCraft 1890 flats boat: in full sun, with wet fingers and a moving hull, and at night when the only other light aboard is infrared. A Simrad GO X SE 9 next to it does the charting. This screen's job is the trolling motor, the Power-Pole, and knowing what both are doing.

The 3D scene in `web/src/scene/` has its own design. The 2D panels frame it.

## The idea

**Readouts look like the chart. Controls look like the signs.**

Both are made to be read outdoors, at a glance, by someone who is busy. They also look nothing alike, so a number is never mistaken for a button.

| What you read, from the NOAA chart | What you press, from the channel signs |
|---|---|
| White sheets with a chart's double border, lying on pale water | Black sign plates with an inset reflective line, standing off the boat on a metal edge |
| Two depths of blue for the compass disc, with a printed compass star | Shape carries meaning: steer pads point to their side, Stow points up, Deploy points down |
| The black-and-white chart border as the compass scale, and under the status chips | E-STOP is the only octagon |
| Magenta for course, after the magenta line on the Intracoastal Waterway | Sign colors: green is running, orange is caution, red is stop |
| Land buff for the Power-Pole board, the one control that touches bottom | Overpass, a typeface descended from US highway-sign lettering |

## Rules

1. **Solid is live. Hollow or dashed is not.** Disabled controls, frozen readings, a lost link, a steer press the motor has not confirmed, and a live-mode reading with no source (or a stale timestamp) are all drawn hollow. Nothing is faded, because faded text is the first thing to vanish in the sun.
2. **One octagon.** E-STOP is the only one, and red is only ever stop or alarm.
3. **Controls do not move, and nothing covers them.** Alerts take their space from the instrument. Clear E-Stop is at the top of the screen, so a second hit on E-STOP cannot land on it.
4. **If it keeps moving on the screen, it is moving on the boat.** Anything else moves once, for half a second at most, because something changed.
5. **Night has one ink.** Every state must still read in plain red, by fill, outline, or shape.
6. **Capitals act on the boat.** Commands and machine states are in capitals. Names and views are in title case.

## Layout

```
Landscape                                 Portrait
┌───────────────────────────────────┐     ┌───────────────────────┐
│ screens  status chips  batt  theme│     │ screens   batt   theme│
├─────────┬───────────────┬─────────┤     │ status chips          │
│ POWER-  │ mode, alerts  │ MOTOR   │     ├───────────────────────┤
│ POLE    │ HDG       SOG │ switches│     │ mode, alerts          │
│ stow    │     boat      │         │     │ HDG               SOG │
│ deploy  │    compass    │         │     │         boat          │
│ side    │ COG      wind │ speed   │     │        compass        │
│ view    │ depth current │ - 3.0 + │     │ COG, depth       wind │
├─────────┼──────┬────────┼─────────┤     ├───────────┬───────────┤
│ STEER   │ ARM  │ E-STOP │ STEER   │     │ POWER-POLE│ MOTOR     │
│ LEFT    │      │        │ RIGHT   │     ├─────┬─────┴─────┬─────┤
└─────────┴──────┴────────┴─────────┘     │STEER│ ARM  STOP │STEER│
                                          └─────┴───────────┴─────┘
```

In order of importance:

1. **E-STOP** is bottom center, always on screen, in the same place on Helm and 3D Sim.
2. **Steer pads** are the bottom corners on Helm, where thumbs rest on a held or mounted iPad. The corner also stops a finger from sliding past.
3. **Mode and alerts** are top center: one sign that says what the motor is doing, or why it cannot be commanded.
4. **Heading and speed** are the largest figures. **Depth** is the next largest, because this is a flats boat.
5. **Power-Pole** is on the port side because the pole is on the port stern. The view under the buttons is the boat seen from port. That view also separates Deploy Pole from Steer Left, so a missed steer press lands on a picture.
6. **Motor switches** are to starboard. Speed is at the bottom, nearest the thumb, because it is used most. High Speed is farthest.

The boat is drawn fixed, bow up, and the compass card turns around it. Left on the screen is always left on the boat.

**3D Sim** keeps the same sides: pole to port, motor to starboard, alerts top center, Arm and E-STOP bottom center. In portrait the panels sit below the scene, so they never cover the boat. A dragged panel stops short of the alerts and E-STOP, so its header can always be reached.

**Config** is forms and calibration, with no motor controls.

**Phones and short windows** get one scrolling column with Arm and E-STOP pinned at the bottom.

## Status chips

One row across the top, the same on every screen, so it is always clear who has control and what is live. Chips are for reading. Only BATT can be pressed.

| Chip | Says | Filled |
|---|---|---|
| CONTROL | ARMED, PASSIVE, or E-STOP | Green when armed, red when E-Stop is latched |
| LINK | OK, LOST, or NO DATA. The tag says where readings come from: SK for Signal K, SIM for a simulator | Red when the motor link or the data is lost |
| GPS | FIX | Never |
| DEPTH | The depth | Never |
| POLE | UP, DOWN, or its angle and an arrow while it travels | Orange whenever it is not up |
| SPOT, HDG, HIGH | ON or OFF for Spot-Lock, Heading Lock, and High Speed | Green when on |
| BATT | Percent and volts, BATT OLD when the reading is not recent, or what the reader is doing when there is none | Orange under 20% or without a recent reading, red under 10% or on a battery fault |

- An outlined chip needs no attention. A filled one is engaged or wrong.
- A chip that is not live is dashed and shows a `—`, not its last value. At this size a hollow figure is too easy to take for a solid one. BATT is larger, so with no data its icon and last percent stay, hollow.
- A chip's width is set by the longest thing it can say, so a new value never moves its neighbors.
- The dot in LINK beats when an update arrives, once a second at most. Nothing else drives it, so it cannot beat without one.

**BATT opens the battery panel** over the instrument, never over a control. The ring is the charge, in 5% segments, with marks at the 20% and 10% where the alerts start. When the reading is old, or the boat stops answering, the ring and every figure go hollow and the age keeps counting.

## Type

Overpass 600, 800, and 900, bundled in the app. Figures are all the same width, so numbers do not jitter as they change.

Angular height is for a capital letter on a full-size iPad at 65 cm, about arm's length. The 20/20 line on an eye chart is 5 arcminutes and the 20/40 line is 10, so no words on an iPad are smaller than the 20/40 line.

| Token | Size | Height | Used for |
|---|---|---|---|
| `--t-hero` | 50–84 px | 36–60′ | Heading and speed over ground |
| `--t-figure` | 44 px | 32′ | Pole angle, prop speed, charge in the battery ring |
| `--t-sign` | 30 px | 22′ | Steer pads, Arm, alert titles, depth (25–27 px in portrait) |
| `--t-label` | 22 px | 16′ | Switches, pole buttons, secondary readings, battery percent |
| `--t-name` | 20 px | 14′ | Panel names, navigation, readings in the battery panel |
| `--t-text` | 17 px | 12′ | Chip values, alert details, form fields |
| `--t-cap` | 15 px | 11′ | Labels for readings |
| `--t-min` | 14 px | 10′ | Chip captions, units, speed button captions, the protocol log |

## Color

Tokens are CSS variables in [`web/src/theme/tokens.css`](../web/src/theme/tokens.css). They are named by meaning, so night can replace a hue with a shape. Components never use a raw color.

| Token | Day | Night | Means |
|---|---|---|---|
| `--page`, `--shade` | `#dbe7eb`, `#9fb4bc` | `#000000` | The water the sheets lie on, and their shadows |
| `--paper` | `#ffffff` | `#000000` | Sheets |
| `--water`, `--water-lite` | `#cfeaf2`, `#e8f6fa` | `#170000`, `#0d0000` | Compass disc and its middle, water in the pole view |
| `--water-line` | `#8cc0d0` | `#480000` | What is printed on the disc: the star and the bearing lines |
| `--shoal` | `#f7edcf` | `#000000` | Power-Pole board |
| `--bottom`, `--grain` | `#cfae62`, `#9a7a34` | `#360000`, `#6a0000` | Sand in the pole view |
| `--deck` | `#e6ebe8` | `#1c0000` | Casting decks on the boat |
| `--ink`, `--ink-2` | `#07110e`, `#33413c` | `#ff0000`, `#ec0000` | Readings, their labels |
| `--plate`, `--plate-ink` | `#07110e`, `#ffffff` | `#360000`, `#ff0000` | Controls at rest |
| `--edge` | `#66756f` | `#1c0000` | The metal edge a plate stands on |
| `--on` | `#008542` | `#ff0000` | Running, engaged, steering |
| `--caution` | `#ff8c1a` | `#000000`, red outline | Know about this |
| `--stop` | `#c4121f` | `#ff0000` | Stop, alarm |
| `--course` | `#a80f68` | `#ff0000` | Course over ground, the SIM tag |
| `--off-ink`, `--off-line` | `#4d5a55`, `#6d7a75` | `#bc0000`, `#8a0000` | Disabled |

### Day: high contrast in the sun

A screen in daylight adds the light it reflects to everything it shows. The estimate here takes Apple's figures for an iPad Air (500 nits, 1.8% reflectance) in 20,000 lux of open shade, which puts about 115 nits over the whole picture. On a dark theme that turns black to gray and washes out colored text. A white background is already brighter than the reflection.

Contrast left in that light, before and after:

| | Indoors | In the sun |
|---|---|---|
| **Now** Readings on paper | 19.2 | **5.3** |
| **Now** Disabled controls | 7.2 | **3.8** |
| **Now** E-STOP lettering | 6.1 | **3.5** |
| **Now** Caution lettering | 8.2 | **2.7** |
| **Before** Readings | 15.5 | **4.6** |
| **Before** Cyan values | 9.0 | **3.0** |
| **Before** Amber warnings | 7.7 | **2.6** |
| **Before** Labels | 5.2 | **2.0** |
| **Before** Red fault text | 3.1 | **1.5** |

`web/tests/theme-tokens.test.ts` runs the same model and fails if a pair drops below its floor. It also keeps anything drawn under a reading, such as the compass star, fainter than the reading.

### Night: red only

Rod cells, which do the seeing in the dark, barely respond to deep red. So night uses the red subpixel and nothing else:

- No token has any green or blue in it, and a test enforces that. On iPads with a P3 display the reds use the P3 primary, because plain sRGB red still lights the green and blue subpixels slightly.
- The background is off, not dark gray, and nothing has a shadow. Only text, outlines, and live controls emit light.
- A red filter covers the 3D scene and the camera preview. The scene itself is not changed.
- The page starts black, so opening it at night does not flash white.

The theme cannot lower the backlight. Turn the iPad's brightness down as well.

### Choosing a theme

The switch at the top right has Day, Night, and Auto, and the choice is remembered. Auto is the default: it goes red when the sun is 6° below the horizon at the boat's position, the end of civil twilight. It works offline and falls back to Cocoa Beach until there is a position.

Auto ignores iPadOS dark mode on purpose. Many people leave that on all day, and a red screen cannot be read in full sun.

## Touch

Sizes in CSS pixels. On a full-size iPad 100 px is about 19 mm.

| Control | Landscape 1180×820 | Portrait 820×1180 | Minimum |
|---|---|---|---|
| Steer pads, Helm | 304 × 193 | 219 × 183 | 96 tall |
| Steer pads, 3D Sim | 133 × 96 | 192 × 96 | 96 tall |
| E-STOP, Helm | 284 × 193 | 178 × 183 | 64 |
| E-STOP, 3D Sim | 284 × 88 | 439 × 100 | 64 |
| Arm, Helm | 221 × 193 | 139 × 183 | 64 |
| Stow, Deploy, Helm | 278 × 82 | 177 × 98 | 64 |
| Motor switches, Helm | 278 × 81 | 177 × 84 | 64 |
| Speed − and + | 92 × 74 | 142 × 74 | 64 |
| Navigation, views, battery, theme | 48 tall | 48 tall | 48 |
| Sliders | 44 tall, 36 thumb | 44 tall, 36 thumb | 44 |

- Critical controls are at least 12 px apart, and boards 14 px.
- A pressed plate sinks 3 px. The touch target does not move with it, and E-STOP does not sink at all.
- In a short Safari window (under 720 px tall) switches can drop to 56 px, speed buttons to 58 px, and gaps to 10 px. Nothing critical goes below that.
- Steer pads release on lift, on a cancelled touch, when the browser takes the touch away, and when the screen unmounts, the route changes, the page hides, or the window blurs.
- Long presses cannot select text, zoom, or open a menu.

## States

| State | Day | Night |
|---|---|---|
| Ready to press | Black plate, white line | Dark red plate, red line |
| Pressed | Colors swap under the finger and the plate sinks | Colors swap |
| Running or engaged | Solid green, with ON in a reversed block | Solid red, with ON in a reversed block |
| Disabled | Dashed outline, dark gray label | Dashed outline, dim red label |
| Running, but not controllable from here | Dashed outline, ON stays solid | Same |
| Steer asked for | Pad hollow with a green outline, "Waiting for the motor" | Hollow, red outline |
| Steering, confirmed by the motor | Pad solid green, chevrons marching, a bar down that edge of the screen | Same in solid red |
| Motor let go while the finger is down | Pad hollow again, orange STEERING STOPPED sign | Hollow, outlined sign |
| Pole moving | State and chip in orange, with an arrow in the direction of travel. The scale fills behind the arm | State and chip outlined |
| Low battery, under 20% | Orange chip, orange segments in the ring, and an orange alert | Outlined |
| Nearly empty, under 10% | Red chip and a red alert | Solid red |
| No data for 2 seconds | Red NO DATA sign. Every reading, chip, and state is hollow, the compass and the boat are outlines, and all motion stops | Same |
| Live reading unsourced or stale | Its figure and its chip are dashed, with a `—` in place of a made-up number | Same |
| No live heading | The disc is an empty dashed ring, with no course, wind, or current arrow, because they are drawn from the bow | Same |
| No live pole angle | NO ANGLE, and no pole in the picture | Same |
| Link lost | Red LINK LOST sign, motor controls dashed, E-STOP still solid | Same |
| E-Stop latched | Red sign with Clear E-Stop in it | Solid red |

The pad follows the motor's own report, not the finger. The finger is what the boat was asked to do. The motor's report is what it is doing.

## Alerts

There is one sign for the mode, with a row under it for each alert.

- Three alerts replace the mode, because each means this screen cannot command the motor: **NO DATA**, then **E-STOP LATCHED**, then **LINK LOST**.
- The others sit under it: E-STOP NOT SENT, NOT DONE (a refused command), BATTERY FAULT, battery percent, HAND REMOTE, MOTOR RUNNING, POLE DOWN.
- The title says what happened. The line after it says what to do, and points to the hand remote when this screen cannot help.
- A warning from the daemon that the UI does not recognize is still shown, in the daemon's words.

The logic is in [`web/src/status/`](../web/src/status) and only decides what is shown. Whether a control is enabled, and what it sends, did not change with this design.

## Motion

Movement does two jobs. It shows what the boat is doing, and it draws the eye to what just changed.

| Repeats | While the boat reports |
|---|---|
| Prop blades, and the chevrons ahead of the motor | The prop is on |
| Steer chevrons, on the pad and the mode sign | The motor is steering |
| Arrow by the pole's state | The pole is traveling |

| Glides, over about one update | When |
|---|---|
| Compass card, course, wind and current arrows, the motor, the pole, the speed bar | A new reading arrives |

| Moves once | When | Seconds |
|---|---|---|
| Changed digits slide into place | A steady figure changes. One that is already changing just updates | 0.18 |
| ON and OFF, and the symbol on the mode sign | The state changes | 0.2 |
| A ring leaves a switch, a chip, or Arm | The boat confirms it is on | 0.48 |
| The Spot-Lock ring closes in | Spot-Lock starts | 0.32 |
| The dot in LINK beats | An update arrives | 0.42 |
| The plate slides to the chosen screen, view, or theme | It is chosen | 0.22 |
| The battery panel, a dock, or a new screen's readouts settle | They open | 0.2 |
| A closing panel drops away | It closes. This is a dead copy: the real panel is already gone, so a steer pad in it has already let go | 0.15 |

1. **A new value is there in full from the frame it arrives.** Figures never count up, and nothing fades in.
2. **E-STOP, alerts, and anything hollow are held still,** with everything inside them.
3. **Nothing strobes.** No loop is shorter than 0.8 seconds.
4. **Only `transform` and `opacity` move,** so the iPad's GPU does the work and nothing is redrawn.
5. **A layer is only as big as what is drawn on it.** The GPU blends every pixel of a layer, drawn on or not.
6. With Reduce Motion turned on in iPadOS, nothing moves.

All of it is in [`web/src/motion.css`](../web/src/motion.css). `web/tests/motion.test.ts` checks the first four rules and Reduce Motion, and fails if movement is added anywhere else.

## Icons

Original drawings in [`web/src/mfd/icons.tsx`](../web/src/mfd/icons.tsx), cut like vinyl on a sign: heavy, square-ended, and readable as silhouettes. None copies a symbol from a Minn Kota remote or a Power-Pole keypad, and every one sits next to its label.

| Icon | Drawing |
|---|---|
| Control | A padlock, open when armed |
| Link | Two links of anchor chain |
| GPS | A satellite, with its signal coming down |
| Depth | A lead line |
| Power-Pole | The pole on its two arms, off the transom |
| Steer | Three road-curve chevrons |
| Spot-Lock | A point held inside a ring. The boat plan draws the same ring when Spot-Lock is on. |
| Heading Lock | An arrow running straight between two rails |
| High Speed | A gauge pegged at full |
| Prop | Three blades |
| Stow Pole | An arrow up and off the bottom line |
| Deploy Pole | An arrow down through the bottom line |
| Alarm | Triangle: act now |
| Caution | Diamond, the danger symbol on USCG signs: know about this |
| Wind, current | A feathered arrow, and an arrow on a ripple |
| Config | A bow-mount motor, a mast sending both ways, a camera, two sliders |

## Setting up the iPad

- It needs iPadOS 16 or later.
- Add the page to the Home Screen. That hides Safari's bars and gives the layout its full height.
- Set Auto-Lock to Never.
- Turn off **Settings > Multitasking & Gestures > Swipe Finger from Corner**. Those swipes start on the steer pads and open a screenshot or a Quick Note.
- At night, iPadOS still draws its own clock and battery in white. **Settings > Accessibility > Display & Text Size > Color Filters** can tint the whole screen red.

## Changing it

| To change | Edit |
|---|---|
| A color, type size, or touch size | `web/src/theme/tokens.css` |
| When auto switches | `web/src/theme/theme.ts` |
| What an alert says, or its order | `web/src/status/annunciate.ts` |
| What a status chip says, or its color | `web/src/status/chips.ts` |
| Anything that moves | `web/src/motion.css` |
| A control's shape | `web/src/mfd/plateGeometry.ts` |
| Layout and states | `web/src/styles.css` |

The tests in `web/tests/` cover token contrast, the red-only rule, auto switching, alert wording and order, status chips, the rules for movement, sign shapes, touch and type sizes, steer release (including unmount, hide, and blur), and hollow unsourced readings. They run with `npm test`, or from the VS Code launch list.

When adding a control, ask:

1. Does it read hollow when it is disabled or its data is stale?
2. Does each state still read in one red ink?
3. Does anything else move when it appears?
4. Is it at least 64 px tall, or 48 px if it cannot act on the boat?
5. If part of it moves, does it hold still when its data is stale?

## Before and after

Each picture shows the 2026-12-27 design by day, then the current one by day and by night.

### Underway on heading lock

![Underway on heading lock: before, day, night](ui-design/helm-underway-landscape.webp)

### The same, in portrait

![The same, in portrait: before, day, night](ui-design/helm-underway-portrait.webp)

### Steer pad held, confirmed by the motor

![Steer pad held, confirmed by the motor: before, day, night](ui-design/helm-steering-held.webp)

### The boat computer stops answering

Everything the boat last said is hollow or dashed, and nothing moves.

![The boat computer stops answering: before, day, night](ui-design/helm-no-data.webp)

### Motor link lost

The Power-Pole does not use the motor link, so its board stays solid.

![Motor link lost: before, day, night](ui-design/helm-link-lost.webp)

### E-Stop latched

![E-Stop latched: before, day, night](ui-design/helm-estop.webp)

### Battery nearly empty

![Battery nearly empty: before, day, night](ui-design/helm-battery-critical.webp)

### Battery panel

![Battery panel: before, day, night](ui-design/battery-panel.webp)

### Power-Pole down, prop refused

![Power-Pole down, prop refused: before, day, night](ui-design/power-pole-down.webp)

### 3D Sim

![3D Sim: before, day, night](ui-design/3d-sim-landscape.webp)

### 3D Sim in portrait, steer pad held

![3D Sim in portrait, steer pad held: before, day, night](ui-design/3d-sim-portrait.webp)

### Config

![Config: before, day, night](ui-design/config.webp)
