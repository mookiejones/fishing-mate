# Decision log

Dated record of design decisions, hardware choices, and requirements agreed in voice calls and chats with Charles. Per [`AGENTS.md`](../AGENTS.md), anything decided in conversation lands here (and in the relevant repo doc) so it does not live only in chat history. Newest entries first. Superseded entries stay, marked as superseded.

Camera model specs below are recorded as discussed. Re-check them against the current Reolink spec sheets before buying.

---

## 2026-12-28 — Second one-time Claude pass on the 2D / iPad UI: visual polish

- **Second one-time exception (approved by Charles, 28 December 2026):** Claude does this 2D UI polish only. Claude otherwise stays reserved for 3D scene and environment work, and later 2D UI work goes back to the default model. The rule in `AGENTS.md` is unchanged.
- **What Charles asked for:** "The layout looks basic. Make it a little more pretty with chips, animations, etc. I want it impressive, yet not overwhelming."
- **Scope:** Builds on the chart-and-sign design of 2026-12-27 and does not replace it. The design language, with the new parts, is in [`ui-design.md`](ui-design.md).
- **Status chips:** One row across the top of every screen shows control, link, GPS, depth, Power-Pole, Spot-Lock, Heading Lock, High Speed, and battery. It replaces the armed and link badges and the "Fishing Mate" title. The chips are for reading; only BATT can be pressed. A chip that is not live shows a dash, not its last value.
- **Motion:** If it keeps moving on the screen, it is moving on the boat. Anything else moves once, for half a second at most, because something changed. New values are there in full at once and never count up. E-STOP, alerts, and stale readings are held still, so an alarm no longer blinks when it appears (this replaces the three blinks of 2026-12-27). Reduce Motion turns all of it off. `web/tests/motion.test.ts` enforces this.
- **Depth:** The sheets lie on pale water, sign plates stand on a metal edge, and a pressed plate sinks. E-STOP does not sink. Night stays flat, black, and red only.
- **Smallest type:** No words on an iPad are under 14 px, which is the 20/40 line at arm's length.
- **Changing screens keeps the last state:** A new screen opens on the last state the page received instead of an empty page, so E-STOP is there at once. The age of that state still counts from when it arrived.
- **Unchanged:** Commands, steer heartbeats and watchdogs, which controls are enabled, alert wording and order, touch sizes, and the 3D scene in `web/src/scene/`.

## 2026-12-28 — Live Helm readings, Disarm stops the prop, E-Stop drops assists, steer hold releases on leave

- **Live telemetry is never a frozen sim default.** On a real (non-mock) motor link the daemon no longer leaves `state.boat` at the simulator's last or initial pose. Heading, SOG, and COG come from i-Pilot status. Position, depth, wind, current, and Power-Pole angle come from Signal K when those paths arrive. Anything unsourced or older than its stale window is marked `available`/`stale`/`live` with a timestamp. Helm and 3D Sim draw those readings hollow/dashed (`docs/ui-design.md`). Signal K publish omits unsourced live fields so a frozen default is not rebroadcast. Mock and browser-sim keep physics as the source and mark every reading live.
- **Disarm stops the prop.** Disarm still releases steering, then sends prop-off (thrust 0) and waits for the motor to confirm. Commands stay one-at-a-time with an ack before the next frame. Shutdown uses the same path.
- **E-Stop drops every assist.** After steer release, prop stop, and Spot-Lock off, E-Stop also turns Heading Lock and High Speed off and confirms each. The physical remote and kill switch remain the primary stop.
- **Steer hold ends when the screen leaves.** Helm and 3D Sim send release and stop heartbeats on pointer up/cancel/lost capture, unmount, route change, `visibilitychange`/`pagehide`, and window blur. The daemon steer heartbeat watchdog is unchanged.
- **Unchanged:** Passive boot, Arm Control, no pipelining, 1.25 s link watchdog and reconnect, Power-Pole interlock when a live pole angle is known, 8 s max steer hold.

## 2026-12-28 — LiTime reader is zero-touch with auto-discovery; Helm shows bow battery

- **Zero-touch on the Jetson:** After `scripts/deploy-jetson.sh` or `scripts/update-boat.sh`, `fishing-mate-litime.service` starts in live mode (`FISHING_MATE_LITIME_MODE=live`). Charles does not run a scan/read CLI. The CLI stays an optional diagnostic.
- **Auto-discovery:** If no address is configured, the service scans for names matching `litime.name_pattern` (default `^(LT-|L-)`). One match wins. Several matches use `preferred_prefix` (default `L-36050BNN100-`) or else the strongest RSSI, and the choice is logged with a scrubbed address. The chosen name/address cache in gitignored `local-config/litime-device.json` and is reused until the device stays unreachable for `cache_unreachable_s` (default 600 s). Scans use the same i-Pilot activity gate as reads.
- **Dev/sim/CI stay mock** unless live is requested or the Jetson unit sets the live environment.
- **Helm readout:** Status strip shows SOC % and voltage. A ≥ 48 px chip opens a detail panel (current, power, Ah, cells, temperature, cycles, flags, discovery state, data age). Low SOC and alarms highlight. Browser sim / GitHub Pages feeds the same shape from `web/src/sim/runtime.ts` with 36V 12S drain under trolling-motor thrust.
- **Unchanged:** Read-only allowlist, occasional connect/read/disconnect, yield to i-Pilot, bow battery never powers the Jetson.

## 2026-12-28 — Read-only LiTime BLE monitor service

- **Separate process:** The bow-battery reader is `src/fishing_mate/litime/` plus systemd unit `fishing-mate-litime.service`. It is not loaded into the FastAPI i-Pilot daemon, so a BLE connect/read timeout cannot delay steer hold/release, the 1.25 s link watchdog, or reconnect.
- **bleak for GATT only:** i-Pilot SPP stays stdlib-first. Live LiTime reads use `bleak` because this link is Bluetooth LE GATT (`FFE0`/`FFE1`/`FFE2`), which the stdlib RFCOMM path does not cover. Parser, checksum, reassembly, and allowlist stay stdlib. Tests and `--mock` need no radio and no `bleak`.
- **Read-only allowlist:** Public builders accept only `0x13`, `0x16`, `0x43`, `0x10`, and `0x41`. Discharge/charge MOSFET, shutdown, heating, OTA, and password writes are rejected. The optional connection password is detected and reported, never written.
- **Yield hook:** `IPilotController.activity_snapshot()` and daemon `GET /api/ipilot/activity` expose steer-held, motor steering, queued/in-flight *control* traffic, and reconnecting. The poller defers on those flags. Regular 0.5 s status polls do not count as busy. The GET uses a short timeout and never takes the i-Pilot lock.
- **Cadence:** connect, one `0x13`, disconnect. Default interval 90 s, clamped to 60–120 s. No persistent connection and no 5 s polling.
- **HCI adapter:** `litime.adapter` defaults to onboard `hci0`. An optional USB dongle is selected by setting `hci1` (or the adapter that enumerates).
- **Deploy:** `scripts/deploy-jetson.sh`, `update-boat.sh`, and `rollback-boat.sh` install or restart the systemd unit and a host `.venv` with `fishing-mate[daemon,ble]`. Dry-run never writes the unit. Boat secrets stay in gitignored `local-config/`.
- **Unchanged:** Bow battery still powers only the trolling motor. Daemon still boots passive. Physical remote and kill switch remain the primary stop.

## 2026-12-27 — One-time Claude design pass on the 2D / iPad UI

- **One-time exception (approved by Charles):** Claude did this single visual design pass on the 2D UI in `web/`. The standing rule is unchanged: Claude stays reserved for 3D scene and environment work, and later 2D UI work goes back to the default model. The rule in `AGENTS.md` was left as it is.
- **Look:** Readouts look like a NOAA chart, and controls look like channel signs. This replaces the dark multi-function-display look of 2026-12-21. The design language, with its reasons and numbers, is in [`ui-design.md`](ui-design.md).
- **Themes:** Day is white, for full sun. Night is red only, to go with the IR-only policy. Auto is the default and follows the sun at the boat's position, not iPadOS dark mode, because a red screen cannot be read in full sun.
- **Layout:** On Helm the steer pads are in the bottom corners. E-STOP is bottom center on both Helm and 3D Sim. Alerts take space from the instrument and never move a control. `CLEAR E-STOP` moved from the bottom bar into the alert at the top, so a second hit on E-STOP cannot land on it.
- **Touch sizes raised:** Critical controls are at least 64 px tall (56 px in a short Safari window) and steer pads at least 96 px. The floors in `AGENTS.md` still apply.
- **Solid means live and confirmed:** A steer pad turns solid only when the motor reports that it is steering. New signs: `NO DATA` after 2 seconds without an update, `STEERING STOPPED` when the motor lets go under a held finger, `E-STOP NOT SENT`, and `MOTOR RUNNING` when control is disarmed with the prop still on.
- **Icons:** Original drawings replace the symbols that matched the Minn Kota remote and the Power-Pole keypad.
- **Type:** Overpass, bundled in the app, replaces Inter and JetBrains Mono.
- **Unchanged:** Commands, steer heartbeats and watchdogs, link-loss handling, the pole interlock, REST/WebSocket data flow, and the 3D scene in `web/src/scene/`.

## 2026-12-27 — Bow LiTime battery is 36V, trolling-motor-only; never feed the Jetson from it

- **Correction (confirmed by Charles):** The bow battery is a **LiTime 36V 50Ah LiFePO4** with a Bluetooth BMS, **not 12V**. Earlier notes that called it 12V 50Ah were wrong and are corrected.
- **Trolling-motor-only:** The **36V Minn Kota Riptide trolling motor is the only load** on this battery. Nothing else is connected to it.
- **Never power the Jetson from the bow battery:** The Jetson, cameras, and other electronics stay on the **stern 12V** system (starboard house feed → fused switch → 12V→19V DC-DC converter). A fully charged 36V (12S) LiFePO4 pack is above the converter's **9–40V** input limit, so the bow battery must never feed the Jetson or the converter.
- **Identification:** In the LiTime app the battery is named `36050BNN100-B02817`, which matches the app's second scan pattern, so it most likely advertises as `L-36050BNN100-B02817` (*unverified*). An app reading of 40.2 V, 0.0 A, 99% SOC, 49.5 Ah points to a 12-cell pack, so the 105-byte V1 reply is expected (*unverified*). Details: [`litime-battery-ble.md`](litime-battery-ble.md#charless-battery).
- **Occasional reads, not constant monitoring (Charles, 2026-12-27):** The battery does not need constant monitoring like the trolling motor. The battery poller does an **occasional connect, read once (`0x13`), and disconnect**, about every **60–120 s** (configurable). It does **not** hold a persistent connection or poll every 5 s.
- **Yield to the trolling motor:** The poller **skips or defers reads while the trolling motor is actively steering or i-Pilot traffic is busy**, and it **never delays or blocks i-Pilot commands**. The i-Pilot safety guardrails (steer hold/release watchdog, link-loss reconnect, no pipelining) are unaffected.
- **Separate USB Bluetooth dongle is optional (supersedes "recommended" below):** Start the battery reader on the **onboard radio**. Add a dongle (for example **RTL8761B**, Bluetooth 5, external antenna) only if testing shows i-Pilot dropouts or weak range to the bow.

## 2026-12-27 — LiTime bow battery over BLE (read-only), separate USB Bluetooth adapter recommended (dongle recommendation superseded: now optional, see the entry above)

- **How the battery is read:** The LiTime Android app (`com.litime.ble` 3.3.0) reads the LiTime 36V 50Ah bow battery (corrected from 12V on 2026-12-27; see the entry above) **directly over Bluetooth Low Energy**, not through the cloud. It uses GATT service `FFE0`, notifications on `FFE1`, writes on `FFE2`, no pairing, and status query `00 00 04 01 13 55 AA 17`. Protocol notes: [`litime-battery-ble.md`](litime-battery-ble.md). Not yet tested on Charles's battery.
- **Recommendation (proposed 2026-12-27; built 2026-12-28, see the entry above):** Add a **read-only** `bleak` poller on the Jetson that publishes `electrical.batteries.bow.*` to Signal K. It sends only the `0x13` status query (optionally `0x16`/`0x43` reads). It never sends discharge/charge MOSFET (`0x0A`–`0x0D`), shutdown (`0x60`), heating, or OTA commands, because turning discharge off would cut bow power, including the trolling motor.
- **Recommendation (proposed; superseded 2026-12-27, dongle now optional):** Put the battery BLE reader on its **own USB Bluetooth adapter** so BLE scans and connections do not share the radio with the safety-critical Minn Kota i-Pilot Bluetooth Classic SPP link (steer hold/release watchdog, link-loss reconnect, no pipelining). If one radio must be shared, poll slowly and verify i-Pilot latency and watchdog behavior first.
- **Privacy:** The battery Bluetooth address stays in gitignored `local-config/`. Docs use `AA:BB:CC:DD:EE:FF`. No APK, decompiled app code, or captures in the repo.

## 2026-12-22 — Jetson Orin Nano boat deploy, starboard-stern dry box, and home/dock updates

- **Compute:** On-boat compute is the **Jetson Orin Nano 8GB Developer Kit (P3766)**, chosen over a Raspberry Pi because the boat needs multi-camera **NVDEC** decode, **TensorRT YOLO** detection, and **local offline voice** commands. macOS stays the development and test machine.
- **Starboard stern mounting:** Active electronics live in an **RF-transparent IP67 ABS/polycarbonate dry box** mounted **high on the starboard bulkhead**, near the stern batteries and fuse block. That keeps the 12V run short and leaves a clear Bluetooth path to the bow i-Pilot. Cable entry is **bottom-entry IP68 glands with drip loops**. The box is gasketed against lead-acid off-gassing. This supersedes the 2026-12-21 center-console enclosure location.
- **Single 12V fused power feed:** One dedicated **5–10 A fused switch** off the starboard house feed enters the box and splits to a **12V→19V DC-DC converter** for the Jetson (~15–25 W) and a **12V-input 48V industrial PoE switch** for the two back-to-back Reolink Duo PoE cameras (~6–10 W each, white LEDs off / IR-only). Budget is about **2.5–3.5 A at 12V**. Each camera gets a single Cat6 up the poling platform.
- **Jetson + CAN HAT mounting and NMEA 2000 drop:** Mount the Jetson and CAN HAT on **standoffs on the IP67 box inner mounting plate**. Skip tight snap-on inner cases that block GPIO HAT clearance. One extra bottom gland / **M12 bulkhead** brings in the NMEA 2000 drop from the **Simrad GO X SE 9** backbone, wired **`CAN_H`, `CAN_L`, and `GND` only**. Leave NMEA 2000 12V **`NET-S` disconnected**. The bench RS485 CAN HAT (`MCP2515` + `SIT65HVD230DR`) is **non-isolated**; an isolated CAN transceiver is the recommended marine upgrade path.
- **Deployment and update policy:** Git + Docker Compose **`--profile boat`**, with `restart: unless-stopped` so the stack returns when the starboard 12V switch comes on. Updates are **manual at home or the dock** (`scripts/update-boat.sh`) over SSH or VS Code Remote-SSH. There is **no automatic update on the water**. Boat secrets stay in gitignored `local-config/`. One-command rollback is `scripts/rollback-boat.sh`. First-time setup is `scripts/deploy-jetson.sh`. Workflow: [`jetson-deployment.md`](jetson-deployment.md). Optional future speed-up: prebuilt ARM64 images on GHCR. Not implemented yet.
- **Unchanged:** Daemon still boots passive. Physical i-Pilot remote and kill switch remain the primary stop. No personal Bluetooth MAC addresses or credentials in the public repo.

## 2026-12-21 — Movable and hidable 3D Sim Drive / Power-Pole panels

- **Why:** On iPad Pro portrait (`1032×1376`) the floating `POWER-POLE` and `TROLLING MOTOR (I-PILOT)` docks can cover the boat. Charles needs to shove them aside or hide them without leaving the 3D Sim.
- **Hide:** Each floating panel header has a ≥ 44×44 px hide (`×`) button. Hide stays synced with the existing bottom `DRIVE` and `POLE` toggles. Open/hidden state is stored in `localStorage` (`fishing-mate.sim.drive.open`, `fishing-mate.sim.pole.open`).
- **Drag:** Only the header bar is a drag handle, marked with a 6-dot grip. Pointer Events (`pointerdown` / `move` / `up` / `cancel`, `setPointerCapture`) and `touch-action: none` keep iPad Safari drags from orbiting the 3D canvas. Steer pads and sliders never start a panel drag.
- **Clamp and reset:** Panels stay inside the 3D viewport, accounting for HUD tools and the pinned Arm / E-Stop bar, and re-clamp on resize or orientation change. Custom positions persist in `localStorage`. Double-tap the header or tap the reset icon to snap a panel back to its default dock.
- **Unchanged:** Helm layout, iPad marine-touch sizes, separated Power-Pole controls, and the 3D Flatsmaster scene in `web/src/scene/`.

## 2026-12-21 — Minn Kota / Power-Pole button iconography (icons and dark look superseded 2026-12-27; the `HIGH SPEED` label stands)

- **Glanceable remote symbols:** Helm and 3D Sim Drive / Power-Pole buttons now carry custom inline SVG icons that match the familiar Minn Kota i-Pilot remote and Power-Pole keypad, so Charles can identify a control at a glance on an iPad on the water. Steer Left / Steer Right use directional steer arrows; Speed − / Speed + use minus and plus; Prop uses a 3-blade propeller; Spot-Lock uses a marine anchor; Heading Lock (`HDG LOCK`) uses a compass / N-arrow; High Speed Bypass uses the Minn Kota rabbit. Stow Pole uses an upward arrow with a retracted spike; Deploy Pole uses a downward arrow with a deployed spike.
- **Offline marine-instrument style:** Icons are inline SVG only — no icon CDN. Stroke weight is uniform, and every glyph uses `currentColor` so it lights with the button’s idle, engaged, held, and disabled states. The Simrad/Garmin obsidian MFD look, iPad marine-touch sizes (≥ 56 px primary, 64 px steer pads, ≥ 48 px secondary, 12 px gaps, Safari hold protection), and the separated Power-Pole panels stay in place. The 3D Flatsmaster scene in `web/src/scene/` is unchanged.
- **High Speed Bypass label:** The operator-facing button and i-Pilot cluster label is `HIGH SPEED` instead of cryptic `HSB`. Telemetry fields, REST/WebSocket commands (`hsb`), and protocol internals stay unchanged.

## 2026-12-21 — iPad marine-touch targets, Power-Pole / i-Pilot UI split, and planned voice commands (sizes raised and `CLEAR E-STOP` moved 2026-12-27)

- **iPad / marine-touch standard:** Charles will operate Helm on an iPad on a moving flats boat (wet fingers, sunlight, rocking hull). Primary Helm and Drive controls are at least **56 px** tall with bold uppercase labels, tactile pressed/held feedback, and **10–12 px** gaps: `STEER LEFT` / `STEER RIGHT`, `SPEED −` / `SPEED +`, `PROP`, `SPOT-LOCK`, `HDG LOCK`, `HSB`, `STOW POLE`, `DEPLOY POLE`, `ARM CONTROL`, `E-STOP`, `CLEAR E-STOP`. Steer pads are extra-wide press-and-hold targets at least **60 px** tall (implemented at 64 px) with a cyan highlight while held. Secondary controls are at least **48 px** tall: top/bottom nav, camera presets, layer toggles, `REMOTE OVERRIDE`, `LINK LOSS`, and Config inputs/selects/buttons. Sliders keep a **≥ 44 px** hit area and a **32 px** cyan-ring thumb. Future 2D UI work must keep this standard.
- **iPad Safari hold-to-steer protection:** Interactive buttons use `touch-action: manipulation`, `-webkit-user-select: none`, `user-select: none`, and `-webkit-touch-callout: none`. Hold-to-steer pads and sliders use `touch-action: none`. Steer release runs on `pointerup`, `pointercancel`, and `lostpointercapture` so a touch cancel cannot leave steering stuck.
- **Power-Pole vs trolling-motor UI separation:** Power-Pole and Minn Kota i-Pilot are different machines. Helm now has a dedicated **POWER-POLE** panel (3-state graphic, status, `STOW POLE` / `DEPLOY POLE`) separate from the **TROLLING MOTOR (i-PILOT)** panel (steer, speed, prop, Spot-Lock, heading lock, HSB, i-Pilot telemetry). The 3D Sim uses a distinct floating Power-Pole dock so Deploy Pole cannot sit next to Prop / Spot-Lock / Steer. Soft-lock override stays with the Power-Pole controls because it exists only for the pole-down interlock.
- **Responsive Helm / Sim:** Layouts are checked for iPad landscape (`1180×820`), iPad portrait (`820×1180`), iPhone (`390×844`), and desktop. The phone Helm still measures the pinned Arm / E-Stop bar with `ResizeObserver`, including the extra `CLEAR E-STOP` row. The 3D Flatsmaster scene in `web/src/scene/` is unchanged.
- **Voice command integration (planned, not implemented):** Hands-free control while fighting a fish or poling the ActionCraft 1890 — for example “Spot-Lock”, “Drop/Deploy Power-Pole”, “Stow Power-Pole”, “Prop off”, “Speed 3”, “Heading lock”, “E-Stop”. Architecture is offline-first for the Thousand Islands: local speech-to-intent on the Jetson Orin Nano 8GB (openWakeWord or push-to-talk, local Whisper/Vosk, wind/water VAD), with audio from the iPad Helm mic over Web Audio/WebSocket or a Bluetooth marine headset/fob. Commands use a closed-vocabulary intent grammar mapped onto the existing daemon command bus — never free-form LLM motor commands. Every voice command goes through the same safety gate: `E-STOP` / `STOP` / `PROP OFF` / `SPOT-LOCK` execute immediately; actuation (`Deploy/Stow Power-Pole`, `Speed N`, `Steer`) requires Helm `ARMED`, obeys the Power-Pole interlock, respects the steer hold/release watchdog, and never pipelines frames. Brief TTS plus an iPad Helm toast confirm what executed. Future Helm UI hooks: push-to-talk and a voice-status indicator in the top status strip. Live mic/STT is out of scope for this pass.

## 2026-12-21 — Marine-MFD UI and standalone GitHub Pages simulator (2D look and instruments superseded 2026-12-27; the simulator stands)

- **2D UI:** Helm, 3D Sim HUD, Config, and navigation use a marine multi-function display language inspired by Simrad NSX / Garmin GPSMAP / Raymarine Axiom: matte obsidian surfaces, 1 px hairline borders, Inter + JetBrains Mono bundled locally, and `tabular-nums` on every numeric readout. Crimson is reserved for E-Stop and faults; amber for warnings, Power-Pole travel, and passive/disarmed states; cyan/teal for live telemetry and engaged modes.
- **Instruments:** Helm shows an SVG compass rose with heading and COG bugs, an SOG arc, an i-Pilot steer/prop/Spot-Lock/heading-lock/stow cluster, a 3-state Power-Pole graphic, and a compact link / Signal K / battery strip. The 3D canvas is full-bleed with floating HUD overlays and a docked drive panel. The existing Flatsmaster boat, water, and lagoon in `web/src/scene/` are unchanged.
- **Standalone simulator:** `web/src/sim/` ports the daemon physics, mock i-Pilot, Power-Pole travel, Signal K deltas, config, and safety gate (passive boot, Arm Control, E-Stop latch, steer heartbeat/max-hold watchdog, Power-Pole interlock, no pipelined control frames). GitHub Pages builds with `VITE_STANDALONE_SIM=true` and `VITE_BASE_PATH=/fishing-mate/`. If the FastAPI daemon is unreachable, the web app falls back to the same browser engine and shows a `BROWSER SIM` badge. Live REST/WebSocket transport is unchanged for Mac sim and Jetson boat runs.
- **Offline assets:** Fonts and UI assets ship inside `web/`; the Pages build does not load CDN fonts, scripts, or images.
- **Model use:** Claude Sonnet / Claude Opus stay reserved for 3D scene and environment work. Default models are used for UI, simulator, docs, and CI.

## 2026-12-21 — 3D sim visual upgrade (ActionCraft 1890 Flatsmaster)

- **Visual model dimensions:** The 3D boat is modeled at **18'11" LOA × 8'0" beam** (5.77 m × 2.44 m), per Charles and the multi-angle reference photos. It has a modified-V flats hull, flared bow, rising sheerline, dark rub rail, wide non-skid gunwales, raised fore and aft casting decks with flush hatch seams, a recessed cockpit, a full-width aft bench, and a low-profile center console. The console carries a stainless grab rail, a smoked windscreen, a helm wheel, a throttle, and a live Simrad GO XSE 9 screen.
- **Open item: physics constants.** `src/fishing_mate/daemon/physics.py` still uses `BOAT_LENGTH_M = 5.72` / `BOAT_BEAM_M = 2.13` (18'9" × ~7'). These were left unchanged in this pass so sim behaviour and tests do not shift. Reconcile them with the 8'0" beam in a dedicated physics change.
- **Bow i-Pilot visualization:** The bow carries a white saltwater Minn Kota Riptide i-Pilot. The daemon only reports steering as a direction (`0` none, `1` left, `2` right), and the sim only yaws the boat while steer is held. So the 3D head slews to a ±40° deflection while steer is held and recentres on release. Prop spin follows live `prop_on` and speed. Stow/deploy follows `stow_state`.
- **Stern layout:** The stern has a tubular aluminum poling platform over the transom (4 angled legs, non-skid top, side step). Dual back-to-back dome cameras hang under its deck. A Suzuki 140 is centred on the transom beneath the platform. The PRO-4120-1 Power-Pole sits on the port engine bracket, outboard of the platform's aft port leg so the spike clears the platform in every position.
- **Environment:** The sim stage is a stylized Banana River / Thousand Islands lagoon. It has a custom water shader (turquoise-to-emerald shallows, visible sand and seagrass, ripples, sun glitter, wake and prop wash tied to speed), low-poly mangrove islands, USCG red-triangle and green-square dayboards, and crab-trap buoys. Everything renders offline: no CDN fonts, HDRs, or image downloads, because the boat network may have no internet.
- **Camera presets:** `Chase`, `Top-Down` (north-up), `Bow / i-Pilot`, `Poling Platform Cam`. The camera stays attached to the boat frame, so orbit adjustments persist while the boat moves. The HUD, vectors, wake, and grid layers can each be toggled.
- **Mobile Helm:** The pinned `ARM CONTROL` / `E-STOP` bar reserves bottom scroll padding equal to its live measured height. This includes the extra `Clear E-Stop` row when E-Stop is latched, so the bar never covers the lower gauges.

## 2026-12-21 — Power-Pole three-state 3D modeling and boat reference photos

- **Hardware:** Power-Pole **PRO-4120-1**, port stern, mounted off the engine bracket.
- **Three modeled states**, driven by live Power-Pole angle and state telemetry:
  - **Stowed** — fully up. Arms folded vertical, fiberglass spike standing tall above the transom.
  - **Transitioning** — mid-travel. Covers the daemon's `deploying` and `stowing` states, or any angle between the stowed and deployed thresholds. The rendered angle is smoothly interpolated between telemetry samples, so the dual-arm parallelogram linkage, hydraulic ram, and vertical spike move continuously.
  - **Deployed** — fully down. Arms swung aft and down, spike driven into the bottom.
- Telemetry angle `0°` = fully up and `90°` = fully down. The stowed and deployed thresholds come from Power-Pole calibration (defaults `15°` / `70°`).
- **Reference photos:** Charles will photograph his boat's Power-Pole on the water in all three positions (stowed, transitioning, deployed). The 3D linkage geometry (`web/src/scene/boat/kinematics.ts`, `POLE_GEOMETRY`) will then be refined to match. Do not commit raw photos that show personal identifiers, registration numbers, or dock/launch locations.
- **Angle detection:** The pole angle comes from the **port-side poling-platform environment camera**, using a repeatable calibration (pivot, ROI, stowed/deployed thresholds). The operator can recalibrate at any time from Config. See [`architecture.md`](architecture.md#cameras-and-vision-roadmap).

## 2026-12-21 — Night vision: IR-only policy

- **Disable all white LED spotlights and floodlights** on the Reolink cameras so Charles's night vision is preserved at the helm.
- At night, run strictly in **850 nm IR / low-light mode**.
- Navigate at night using **retroreflective USCG channel markers** plus shape (triangle vs square) and chart disambiguation against the Simrad.
- If extra range is needed, add an optional **external 850 nm IR illuminator**, never visible white light.

## 2026-12-21 — Camera shortlist, mounting, and IP67 / IK10 ratings

- **Long-range forward candidate (saved):** **Reolink RLC-820A**. 4 mm F/2.0 fixed lens, 4K 8 MP, **IP67**, 18 IR LEDs to ~100 ft, no white spotlight, flat front glass.
- **Under-poling-platform 360° candidates** (two units back-to-back, 180° each):
  - **Reolink Duo 2V PoE**: 4K 8 MP dual-lens dome, **IP67 / IK10**, `Ø5.4" × 3.9"`.
  - **Reolink Duo 3V PoE**: 16 MP dual-lens dome, **IP67 / IK10**, `Ø5.4" × 3.9"`.
  - **Reolink Duo 3 PoE**: 16 MP flat-lens bar, **IP67**, `7.7" × 4.1" × 2.2"` plus bracket.
- **Mounting:** Underneath the aft poling platform. **Open check:** confirm clearance with the Suzuki 140 at full tilt before finalizing the camera drop and bracket.

## 2026-12-21 — Polarized (CPL) filter research

- Consumer IP67 PoE cameras do not ship with built-in circular polarizers.
- An inexpensive add-on **CPL filter** works on **flat-glass** models (**RLC-820A**, **Duo 3** flat-lens bar) to cut water glare.
- Curved polycarbonate domes (**Duo 2V / Duo 3V**) do not cleanly accept standard CPL filters. Factor this in if glare reduction matters for a given camera position.

## 2026-12-21 — Poling-platform PoE wiring and packaging

- **Superseded 2026-12-22** for enclosure location, power feed, and CAN isolation status. See [2026-12-22 — Jetson Orin Nano boat deploy, starboard-stern dry box, and home/dock updates](#2026-12-22--jetson-orin-nano-boat-deploy-starboard-stern-dry-box-and-homedock-updates). The poling platform still carries cameras and passive Cat6 only.
- Original 2026-12-21 note: all active electronics lived in a compact dry enclosure at the **center console** (Jetson Orin Nano 8GB P3766, 12V-to-48V PoE, isolated CAN to the Simrad GO XSE 9). Outdoor Cat6 ran aft from the console to the poling platform.
- Current layout, power budget, and Mermaid diagram are in [`README.md` → Hardware Wiring & Packaging](../README.md#hardware-wiring--packaging).

## 2026-12-21 — Standing repo rules (recorded)

- **VS Code debugging:** Every debuggable component (daemon, scripts, web, tests) must have a `.vscode/launch.json` / `tasks.json` entry. Keep `.vscode/` tracked.
- **3D work in Cursor:** Prefer **Claude Sonnet** / **Claude Opus** for 3D scene and environment work.
- **Privacy:** Never commit personal Bluetooth MAC addresses, raw Bluetooth captures (`*.pklg`, `*.pcap*`, `*.btsnoop`, `sysdiagnose*`), APKs, or credentials. Use placeholders such as `AA:BB:CC:DD:EE:FF`.
- **Decision logging:** Decisions from voice calls and chats are written here and into the relevant docs (see [`AGENTS.md`](../AGENTS.md#decision-log)).
