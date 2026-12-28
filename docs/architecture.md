# Fishing Mate architecture

Fishing Mate is the on-boat automation stack for Charles’s **1994 ActionCraft 1890 Flatsmaster**. Compute is a **Jetson Orin Nano 8GB (P3766)**. The boat carries a legacy Bluetooth Classic **Minn Kota Riptide i-Pilot** (SPP), a **Simrad GO XSE 9** on NMEA 2000, an older **Power-Pole PRO-4120-1** on the **port stern off the engine bracket**, and multiple **IP67 PoE cameras** on the poling platform.

This document is the agreed system architecture. Protocol bytes live in [`protocol.md`](protocol.md). Contributor safety rules live in [`../AGENTS.md`](../AGENTS.md).

## Goals

- Serve a responsive web app (Helm, 3D Sim & Inspector, Config) on the Jetson’s local boat Wi-Fi hotspot, with home Wi-Fi fallback at the dock. Helm is iPad-first for on-water touch use.
- Keep real-time motor commands on a direct, low-latency path to the Python FastAPI daemon.
- Use Signal K as the shared marine telemetry bus.
- Boot passive. Never move the boat until the operator explicitly arms control.
- Make every Mac-side workflow runnable without the boat (`sim` profile).

## Runtime topology

```
 Phone / tablet / Mac browser
        │  boat Wi-Fi hotspot (home Wi-Fi fallback)
        ▼
 React + Three.js web app  ──REST/WebSocket──►  FastAPI daemon
        │                                         │
        │                                         ├── i-Pilot SPP (mock | macOS serial | BlueZ RFCOMM)
        │                                         ├── Power-Pole state / interlock
        │                                         ├── sim physics (sim profile)
        │                                         └── flight recorder (MAC-scrubbed JSONL)
        │
        └── LiTime BLE monitor (separate process) ── occasional read-only 0x13 ──► Signal K electrical.batteries.bow.*
        │
        └── Signal K UI / gauges ◄── Signal K server ◄── daemon deltas
                                      ▲
                                      └── Simrad GO XSE 9 (NMEA 2000 → Signal K)
```

Two paths stay separate on purpose:

| Path | Transport | Traffic |
|------|-----------|---------|
| Control | REST + WebSocket to the daemon | Arm, E-Stop, steer hold + `0xFE`/`0xFF` heartbeats, speed, prop, Spot-Lock, AutoPilot, HSB |
| Telemetry | Signal K | Simrad NMEA 2000 in; i-Pilot, Power-Pole, pose, and vision alerts out |

The Helm UI may also read daemon `/api/state` for control-mode flags that are not marine telemetry.

## Docker Compose profiles

A single [`docker-compose.yml`](../docker-compose.yml) defines:

- **`sim`** — Mac development and debug: local Signal K (`signalk/signalk-server`), FastAPI daemon in mock/sim mode, and the web UI.
- **`boat`** — Jetson Orin Nano: BlueZ RFCOMM to the i-Pilot, SocketCAN / NMEA 2000 into Signal K, GPU and PoE cameras. Host networking is used so Bluetooth, CAN, and the hotspot stay reachable. Boat services use `restart: unless-stopped` so the stack returns when the starboard 12V switch powers the Jetson.

```bash
docker compose --profile sim up --build
```

On the Jetson, first-time setup, manual home/dock updates, and rollback are documented in [`jetson-deployment.md`](jetson-deployment.md):

```bash
scripts/deploy-jetson.sh
scripts/update-boat.sh
scripts/rollback-boat.sh
```

There is no automatic on-water update. `local-config/` stays gitignored and is never overwritten by those scripts.

## Daemon

The daemon lives in `src/fishing_mate/daemon/` and wraps `fishing_mate.ipilot`.

- Unconfigured installs default to `--mock`.
- Boot is always **passive / read-only telemetry**. Motor actuation is rejected until **Arm Control**.
- i-Pilot frames are never pipelined; the existing controller waits for each `0x02` ack.
- Link watchdog: **1.25 s** without a successful poll → release steer, drop to passive, auto-reconnect (~1.7 s) with handshake + `F3 00`.
- Steer is a deadman: the Helm sends press-and-hold heartbeats; missed heartbeats send `0xFF`. Leaving the screen, hiding the page, or blurring the window also sends release and stops the heartbeats.
- **Disarm** releases steer, then stops the prop (thrust 0) and confirms. **E-Stop** also turns Spot-Lock, Heading Lock, and High Speed off.
- On a real motor link, Helm pose comes from i-Pilot (heading, SOG, COG) and Signal K (position, depth, Power-Pole when published). Unsourced or stale readings are flagged and drawn hollow; they are never shown as live sim defaults.

### Safety invariants

1. Always boot passive. No silent prop start or heading change.
2. **Arm Control** is an explicit tap.
3. Physical remote activity **or** in-app **E-Stop** immediately sends `0xFF`, stops the prop, drops Spot-Lock / Heading Lock / High Speed, cancels steer-hold/automation, and drops to passive. Disarm releases steer and stops the prop.
4. **Power-Pole-down propulsion interlock**: warning banner; prop-on is refused unless the operator enables the optional soft-lock override.
5. Never pipeline i-Pilot `0x01` frames.
6. 1.25 s link-loss watchdog and auto-reconnect.
7. The physical i-Pilot remote and kill switch remain the primary stop.

## Simulator (`sim`)

The Mac stack includes a 2D-on-water physics engine:

- Wind and current drift
- Bow trolling-motor thrust and steering
- Heading, COG, SOG
- Spot-Lock holding
- Articulating port-side Power-Pole (`0°–90°`, `stowed` / `deploying` / `deployed`) with the propulsion interlock

The 3D view renders an 18'11" × 8'0" ActionCraft 1890 Flatsmaster in a stylized Banana River / Thousand Islands lagoon. It includes:

- The bow Riptide i-Pilot: stow/deploy, steer slew while held, and prop spin from live speed.
- The center console with a live Simrad screen.
- The poling platform with under-deck dome cameras, and the Suzuki 140.
- The port-stern Power-Pole.
- A custom water shader with a speed-driven wake.
- Heading/COG vectors and the Spot-Lock ring.
- Camera presets (`Chase`, `Top-Down`, `Bow / i-Pilot`, `Poling Platform Cam`) and toggleable HUD layers.

Change history lives in [`DECISIONS.md`](DECISIONS.md).

## Signal K

The daemon publishes deltas (UDP and optional WebSocket subscribe) for:

- `navigation.position`, `headingTrue`, `courseOverGroundTrue`, `speedOverGround`
- `environment.depth.belowTransducer`, wind, current
- `propulsion.trolling.*`, Spot-Lock / AutoPilot
- `fishingMate.powerPole.angle` / `state`
- `fishingMate.control.armed`
- `electrical.batteries.bow.*` from the separate read-only LiTime BLE monitor (voltage, current, SOC ratio, capacity in joules, temperature in kelvin, cells, protection notifications)

The inspector WebSocket streams two-way i-Pilot frames and Signal K deltas.

## Cameras and vision roadmap

Ingest is camera-agnostic **RTSP/H.264 PoE**, plus MP4/synthetic streams in `sim`.

- Role-based mapping for poling-platform cameras (`port-environment`, `bow`, `stern`, `poling-platform`).
- Repeatable Power-Pole calibration on the **port-side environment camera**: pivot, ROI, stowed/deployed angle thresholds. Recalibrate anytime from Config.
- **Power-Pole three-state model.** Detected angle and state map onto three modeled states, both in the 3D sim and for the interlock:
  - **Stowed**: fully up, at or below the stowed threshold.
  - **Transitioning**: mid-travel. Covers `deploying` / `stowing`, or any angle between the thresholds.
  - **Deployed**: fully down, at or above the deployed threshold.

  The 3D linkage interpolates smoothly through the transitioning range. Charles plans to capture **real reference photos of his boat's Power-Pole in each of the three positions on the water**. Those photos will be used to refine the 3D model (`web/src/scene/boat/kinematics.ts`) and to sanity-check the camera angle thresholds. See [`DECISIONS.md`](DECISIONS.md).
- Swappable TensorRT YOLO model:
  - **Stage 1 baseline:** boats, channel markers/buoys, docks/pilings, people/kayaks.
  - **Stage 2 Florida inshore:** crab traps, marine/no-wake/channel signs, fish/surface activity, dolphins, alligators, manatees.
- MAC-scrubbed JSONL flight recorder plus clip capture for Mac 3D replay and training data.

Vision inference is a later boat-profile milestone; the sim stack already records pose, protocol, and synthetic camera calibration.

## Local config and privacy

Boat-specific settings live only in gitignored `local-config/` (typically `local-config/config.yaml`):

- Motor mode (`mock` default), optional serial device, optional MAC
- Signal K URL and timeouts
- Camera streams and roles
- Power-Pole pivot/ROI and stowed/deployed thresholds

**Never commit** a personal Bluetooth MAC, camera credentials, or raw capture files. Docs and examples use `AA:BB:CC:DD:EE:FF`. Flight logs are MAC-scrubbed.

## Web app

`web/` is a React + TypeScript + Vite + Three.js (`@react-three/fiber`, `@react-three/drei`) app: a 2D interface around the existing 3D scene. Its design language, layout, states, and theme tokens are in [`ui-design.md`](ui-design.md).

- **Status chips** — one row in the masthead on every screen: who has control, the motor link and where readings come from, GPS, depth, the Power-Pole, Spot-Lock, Heading Lock, High Speed, and the bow battery. A chip whose reading is not live is dashed. The BATT chip shows bow LiTime SOC and voltage; tap it for current, Ah, cells, temperature, cycles, flags, and discovery state.
- **Helm** — Arm Control, E-Stop, press-and-hold steer, speed, and the Prop, Spot-Lock, Heading Lock, and High Speed switches. One instrument combines the compass, the boat, the bow motor, course, wind, and current, with heading, speed, and depth as figures. One sign above it shows the motor's mode, or the reason it cannot be commanded, with other alerts listed under it. Clear E-Stop is in that sign, away from Arm and E-Stop. Power-Pole has its own board (Stow, Deploy, and a side view), separate from the Trolling Motor (i-Pilot) board. On a phone the Arm / E-Stop bar stays pinned and measured so it never covers controls.
- **3D Sim & Inspector** — the boat scene, framed by a telemetry panel, view and layer switches, an i-Pilot drive panel, a separate Power-Pole panel, and a protocol inspector. The panels reuse the Helm controls. Both can be hidden from the header or the `Drive` / `Pole` switches, and dragged by the header grip; positions and visibility persist in `localStorage`. In iPad portrait they sit below the scene. Optional future roadmap for a Banana River / Thousand Islands 3D world off Ramp Road, Cocoa Beach: [`3d-environment-thousand-islands.md`](3d-environment-thousand-islands.md).
- **Config** — motor connection, Signal K URL + admin link, camera roles, and Power-Pole calibration, with 48 px touch targets and finger-sized sliders.

The Day, Night, and Auto themes are CSS variables in `web/src/theme/tokens.css`. `web/src/status/` turns daemon state into what the screen says. It is display only: it never enables a control or sends a command. If state stops arriving for 2 seconds, the screen says NO DATA and draws the last readings hollow. A live-mode reading that is unsourced or stale is drawn hollow on its own, even while other readings stay live. Everything that moves in the 2D UI is in `web/src/motion.css`: it moves only `transform` and `opacity`, repeats only while the boat reports that movement, holds E-Stop, alerts, and stale readings still, and stops altogether with Reduce Motion.

iPad Safari hold-to-steer protection (`touch-action`, no text selection/callout, pointer-cancel release, unmount/hide/blur release) is required on Helm. See [`DECISIONS.md`](DECISIONS.md).

Two transports share the same UI:

| Transport | When | Path |
|-----------|------|------|
| Live daemon | Local Vite/dev, Docker sim, Jetson boat | REST `/api/*` + WebSocket `/ws/helm` and `/ws/inspector` |
| Browser sim | `VITE_STANDALONE_SIM=true`, or no daemon reachable | In-browser engine in `web/src/sim/` |

The GitHub Pages build (`https://mookiejones.github.io/fishing-mate/`) is the standalone browser simulator: Helm, 3D Sim, Config, physics, i-Pilot mock, Power-Pole travel, Signal K deltas, and the same Arm / E-Stop / steer-watchdog safety gate, with no backend. Fonts are bundled locally so the UI works offline on the boat network and on Pages.

## Voice command integration (planned)

Hands-free control is planned for fighting a fish or poling the ActionCraft 1890: “Spot-Lock”, “Drop/Deploy Power-Pole”, “Stow Power-Pole”, “Prop off”, “Speed 3”, “Heading lock”, “E-Stop”. This is architecture only; live mic/STT is not implemented yet.

- **Offline-first:** Thousand Islands use cannot depend on cell service. Speech-to-intent runs locally on the Jetson Orin Nano 8GB (openWakeWord or push-to-talk, local Whisper or Vosk, wind/water VAD). Audio comes from the iPad Helm mic over Web Audio/WebSocket or a Bluetooth marine headset/fob.
- **Closed vocabulary:** A strict intent grammar maps onto the existing daemon command bus. Free-form LLM output never becomes a motor command.
- **Same safety gate:** Voice uses the identical daemon path as Helm taps. `E-STOP` / `STOP` / `PROP OFF` / `SPOT-LOCK` always execute immediately. Actuation (`Deploy/Stow Power-Pole`, `Speed N`, `Steer`) requires Helm `ARMED`, obeys the Power-Pole interlock, respects the steer hold/release watchdog, and never pipelines i-Pilot frames.
- **Confirmation:** Brief spoken TTS plus a visual toast on the iPad Helm report what executed.
- **Helm hooks:** Future UI work can add push-to-talk and a voice-status indicator in the top status strip without changing the safety gate.

## VS Code debugging

Anything debuggable in this repository (services, daemons, scripts, web apps, tests) must stay launchable from VS Code. Tracked configs:

- [`.vscode/launch.json`](../.vscode/launch.json)
- [`.vscode/tasks.json`](../.vscode/tasks.json)
- [`.vscode/extensions.json`](../.vscode/extensions.json)
- [`.vscode/settings.json`](../.vscode/settings.json)

Launch targets include the mock daemon, pytest (suite and current file), i-Pilot CLI `--mock`, the Vite app with a browser debugger, a compound daemon+web session, debugpy attach for Docker/remote and Jetson Remote-SSH, and the Jetson deploy / update / rollback scripts (`--help` and `--dry-run`).
