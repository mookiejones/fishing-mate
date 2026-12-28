# Helm UI design

The design language for the 2D interface in `web/`: Helm, the panels around the 3D Sim, and Config.

It is used on an iPad at the helm of a 1994 ActionCraft 1890 flats boat: in full sun, with wet fingers and a moving hull, and at night when the only other light aboard is infrared. A Simrad GO X SE 9 next to it does the charting. This screen's job is the trolling motor, the Power-Pole, and knowing what both are doing.

The 3D scene in `web/src/scene/` has its own design. The 2D panels frame it.

## The idea

**Readouts look like the chart. Controls look like the signs.**

Both are made to be read outdoors, at a glance, by someone who is busy. They also look nothing alike, so a number is never mistaken for a button.

| What you read, from the NOAA chart | What you press, from the channel signs |
|---|---|
| White paper and black ink | Black sign plates with an inset reflective line |
| Shallow-water blue for the compass disc | Shape carries meaning: steer pads point to their side, Stow points up, Deploy points down |
| The black-and-white chart border as the compass scale | E-STOP is the only octagon |
| Magenta for course, after the magenta line on the Intracoastal Waterway | Sign colors: green is running, orange is caution, red is stop |
| Land buff for the Power-Pole board, the one control that touches bottom | Overpass, a typeface descended from US highway-sign lettering |

## Rules

1. **Solid is live. Hollow or dashed is not.** Disabled controls, frozen readings, a lost link, a steer press the motor has not confirmed, and a live-mode reading with no source (or a stale timestamp) are all drawn hollow. Nothing is faded, because faded text is the first thing to vanish in the sun.
2. **One octagon.** E-STOP is the only one, and red is only ever stop or alarm.
3. **Controls do not move, and nothing covers them.** Alerts take their space from the instrument. Clear E-Stop is at the top of the screen, so a second hit on E-STOP cannot land on it.
4. **If it moves on the screen, it is moving on the boat.**
5. **Night has one ink.** Every state must still read in plain red, by fill, outline, or shape.
6. **Capitals act on the boat.** Commands and machine states are in capitals. Names and views are in title case.

## Second pass: the plan

Written on 28 December 2026, before the work. Charles: "the layout looks basic. Make it a little more pretty with chips, animations, etc. I want it impressive, yet not overwhelming."

The idea, the rules above, the layout, and the touch sizes stay. This pass is about finish and movement.

**What looks basic.** Every box has the same black outline, so nothing leads the eye. Status is two lines of small text, and GPS, depth, and the pole are not in it. The compass and the pole jump five times a second instead of turning. The battery panel is a table.

**What is not honest enough.** With no pole reading, the words say NO ANGLE while the picture shows a stowed pole in solid ink. With NO DATA, the compass card, the boat, and the course arrow stay solid. All of these should go hollow.

| Area | Plan |
|---|---|
| Chips | One row, in the same order on every screen: control, motor link, GPS, depth, Power-Pole, Spot-Lock, Heading Lock, High Speed, battery. A chip is quiet when there is nothing to know, filled when something is engaged or wrong, and dashed with a `—` when it is not live. |
| Depth | Boards are white chart sheets on pale water, with a chart's double border and a soft shadow. Plates have an edge and sink when pressed. |
| Compass | Degree ticks, a two-tone compass star, a magenta course line, and a better drawing of the boat. |
| Power-Pole | The arm swings against a degree scale, so the picture is the gauge. |
| Battery | A ring for the charge, with the 20% and 10% marks on it, and the other figures in groups. |
| Movement | The compass card, the needles, and the pole glide from one reading to the next. Switches, docks, panels, and screens each answer with one short movement. |
| Icons | New originals for the link, GPS, depth, Power-Pole, motor, and cameras, in the same cut-vinyl style. |

**Limits**

1. A new value is on the screen in the frame it arrives. Movement leads the eye to it. Figures never count up.
2. E-STOP, alarms, NO DATA, and stale markings never move, fade, or blink. The three blinks on a new alarm go.
3. Movement that repeats means the boat reports that movement.
4. Only `transform` and `opacity` are animated, all from one file, and a test holds it to that.
5. Reduce Motion turns all of it off.
6. No control moves or shrinks, and no command, watchdog, or steer-hold code changes.

## Layout

```
Landscape                                 Portrait
┌───────────────────────────────────┐     ┌───────────────────────┐
│ screens      control  link  batt  │     │ screens   status      │
├─────────┬───────────────┬─────────┤     ├───────────────────────┤
│ POWER-  │ mode, alerts  │ MOTOR   │     │ mode, alerts          │
│ POLE    │ HDG       SOG │ switches│     │ HDG               SOG │
│ stow    │     boat      │         │     │         boat          │
│ deploy  │    compass    │         │     │        compass        │
│ side    │ depth    wind │ speed   │     │ depth            wind │
│ view    │ COG   current │ - 3.0 + │     ├───────────┬───────────┤
├─────────┼──────┬────────┼─────────┤     │ POWER-POLE│ MOTOR     │
│ STEER   │ ARM  │ E-STOP │ STEER   │     ├─────┬─────┴─────┬─────┤
│ LEFT    │      │        │ RIGHT   │     │STEER│ ARM  STOP │STEER│
└─────────┴──────┴────────┴─────────┘     └─────┴───────────┴─────┘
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

## Type

Overpass 600, 800, and 900, bundled in the app. Figures are all the same width, so numbers do not jitter as they change.

Angular height is for a capital letter on a full-size iPad at 65 cm, about arm's length. The 20/20 line on an eye chart is 5 arcminutes and the 20/40 line is 10, so nothing on the screen is smaller than the 20/40 line.

| Token | Size | Height | Used for |
|---|---|---|---|
| `--t-hero` | 50–84 px | 36–60′ | Heading and speed over ground |
| `--t-figure` | 44 px | 32′ | Pole angle, prop speed, battery percent in its panel |
| `--t-sign` | 30 px | 22′ | Steer pads, Arm, alert titles, depth (25–27 px in portrait) |
| `--t-label` | 22 px | 16′ | Switches, pole buttons, secondary readings |
| `--t-name` | 20 px | 14′ | Panel names, navigation, control state |
| `--t-text` | 17 px | 12′ | Alert details, form fields |
| `--t-cap` | 15 px | 11′ | Labels for readings |
| `--t-min` | 14 px | 10′ | Speed button captions, the SIM badge, the protocol log |

## Color

Tokens are CSS variables in [`web/src/theme/tokens.css`](../web/src/theme/tokens.css). They are named by meaning, so night can replace a hue with a shape. Components never use a raw color.

| Token | Day | Night | Means |
|---|---|---|---|
| `--paper` | `#ffffff` | `#000000` | Background |
| `--water` | `#cfeaf2` | `#170000` | Compass disc, water in the pole view |
| `--shoal` | `#f7edcf` | `#000000` | Power-Pole board |
| `--bottom` | `#cfae62` | `#360000` | Bottom in the pole view |
| `--ink`, `--ink-2` | `#07110e`, `#33413c` | `#ff0000`, `#ec0000` | Readings, their labels |
| `--plate`, `--plate-ink` | `#07110e`, `#ffffff` | `#360000`, `#ff0000` | Controls at rest |
| `--on` | `#008542` | `#ff0000` | Running, engaged, steering |
| `--caution` | `#ff8c1a` | `#000000`, red outline | Know about this |
| `--stop` | `#c4121f` | `#ff0000` | Stop, alarm |
| `--course` | `#a80f68` | `#ff0000` | Course over ground, the SIM badge |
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

`web/tests/theme-tokens.test.ts` runs the same model and fails if a pair drops below its floor.

### Night: red only

Rod cells, which do the seeing in the dark, barely respond to deep red. So night uses the red subpixel and nothing else:

- No token has any green or blue in it, and a test enforces that. On iPads with a P3 display the reds use the P3 primary, because plain sRGB red still lights the green and blue subpixels slightly.
- The background is off, not dark gray. Only text, outlines, and live controls emit light.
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
- In a short Safari window (under 720 px tall) switches can drop to 56 px, speed buttons to 58 px, and gaps to 10 px. Nothing critical goes below that.
- Steer pads release on lift, on a cancelled touch, when the browser takes the touch away, and when the screen unmounts, the route changes, the page hides, or the window blurs.
- Long presses cannot select text, zoom, or open a menu.

## States

| State | Day | Night |
|---|---|---|
| Ready to press | Black plate, white line | Dark red plate, red line |
| Pressed | Colors swap under the finger | Same |
| Running or engaged | Solid green, with ON in a reversed block | Solid red, with ON in a reversed block |
| Disabled | Dashed outline, dark gray label | Dashed outline, dim red label |
| Running, but not controllable from here | Dashed outline, ON stays solid | Same |
| Steer asked for | Pad hollow with a green outline, "Waiting for the motor" | Hollow, red outline |
| Steering, confirmed by the motor | Pad solid green, chevrons marching, a bar down that edge of the screen | Same in solid red |
| Motor let go while the finger is down | Pad hollow again, orange STEERING STOPPED sign | Hollow, outlined sign |
| Pole moving | State in orange, with an arrow in the direction of travel | State outlined |
| Low battery, under 20% | Orange chip and an orange alert | Outlined |
| Nearly empty, under 10% | Red chip and a red alert | Solid red |
| No data for 2 seconds | Red NO DATA sign, every reading and state hollow, all motion stopped | Same |
| Live reading unsourced or stale | That figure hollow/dashed, `—` in place of a made-up number | Same |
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

| What moves | When |
|---|---|
| Steer chevrons, on the pad and the mode sign | The motor reports steering |
| Prop blades and the thrust marks at the bow | The prop is on |
| Compass card and the motor on the boat plan | Heading and steering change |
| Pole arrow | The pole is traveling |
| A new alarm blinks 3 times, then holds | Once, when it appears |

Nothing else animates: no transitions between screens, no fades, no hover effects. All motion stops with NO DATA, and with Reduce Motion turned on in iPadOS.

## Icons

Original drawings in [`web/src/mfd/icons.tsx`](../web/src/mfd/icons.tsx), cut like vinyl on a sign: heavy, square-ended, and readable as silhouettes. None copies a symbol from a Minn Kota remote or a Power-Pole keypad, and every one sits next to its label.

| Icon | Drawing |
|---|---|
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
| A control's shape | `web/src/mfd/plateGeometry.ts` |
| Layout and states | `web/src/styles.css` |

The tests in `web/tests/` cover token contrast, the red-only rule, auto switching, alert wording and order, sign shapes, touch sizes, steer release (including unmount, hide, and blur), and hollow unsourced readings. They run with `npm test`, or from the VS Code launch list.

When adding a control, ask:

1. Does it read hollow when it is disabled or its data is stale?
2. Does each state still read in one red ink?
3. Does anything else move when it appears?
4. Is it at least 64 px tall, or 48 px if it cannot act on the boat?

## Before and after

Each picture is the old screen, then day, then night.

### Underway on heading lock

![Underway on heading lock: before, day, night](ui-design/helm-underway-landscape.webp)

### The same, in portrait

![The same, in portrait: before, day, night](ui-design/helm-underway-portrait.webp)

### Steer pad held, confirmed by the motor

![Steer pad held, confirmed by the motor: before, day, night](ui-design/helm-steering-held.webp)

### The boat computer stops answering

The old screen still says LINK OK and shows the last values as if they were live.

![The boat computer stops answering: before, day, night](ui-design/helm-no-data.webp)

### Motor link lost

The Power-Pole does not use the motor link, so its board stays solid.

![Motor link lost: before, day, night](ui-design/helm-link-lost.webp)

### E-Stop latched

![E-Stop latched: before, day, night](ui-design/helm-estop.webp)

### Battery nearly empty

![Battery nearly empty: before, day, night](ui-design/helm-battery-critical.webp)

### Power-Pole down, prop refused

![Power-Pole down, prop refused: before, day, night](ui-design/power-pole-down.webp)

### 3D Sim

![3D Sim: before, day, night](ui-design/3d-sim-landscape.webp)

### 3D Sim in portrait, steer pad held

![3D Sim in portrait, steer pad held: before, day, night](ui-design/3d-sim-portrait.webp)

### Config

![Config: before, day, night](ui-design/config.webp)
