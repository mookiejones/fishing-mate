# Agent and contributor guide

Fishing Mate controls (eventually) a Minn Kota i-Pilot trolling motor on a boat. Treat every change as safety-critical once it can move the boat.

## Safety: marine / motor actuation

- **Separate read-only telemetry from motor commands.** Status decode, handshake, and polling live on a read-only path. Steer, prop, speed, Spot-Lock, AutoPilot, and HSB commands belong on a distinct, gated path.
- The current status script (`scripts/ipilot_status_test.py`) is **read-only**. Keep it that way unless a change is explicitly about actuation *and* the safeguards below are in place.
- Any prop or steering control requires:
  - **Explicit confirmation** before the first command of a session (no silent auto-start of the prop or heading changes).
  - A **deadman**: commands stop if the operator is not actively holding or confirming control.
  - A **watchdog**: if the control loop, Bluetooth link, or process stalls, the motor must return to a safe idle (prop off / no steer) without waiting on a human click.
- Always assume the **physical remote and kill switch** remain the primary stop. Software is never the only cutoff.
- Do not add “helpful” default actuation, background keep-alives that move the motor, or tests that send live motor commands.
- The FastAPI daemon **always boots passive**. Motor commands require an explicit Arm Control tap. E-Stop or physical-remote activity sends `0xFF` and drops back to passive.

## Protocol source of truth

[`docs/protocol.md`](docs/protocol.md) is the protocol reference: SPP UUID, `0x50` framing, handshake math, command map, and status bitfields. Prefer that document over memory, app UI labels, or older notes. If a capture or hardware test disagrees with the doc, update the doc in the same change and say what was verified.

System architecture (Helm, Signal K, sim/boat Compose profiles, cameras, safety invariants) lives in [`docs/architecture.md`](docs/architecture.md).

## Bluetooth transport

Keep the core Bluetooth SPP transport **stdlib-first in Python 3** so the same code runs on **macOS** and **Linux/Jetson**:

- Framing, handshake, and status decode: standard library only (`socket`, `hashlib`, `struct`, `termios`, `select`, …).
- macOS: paired serial device (`/dev/cu.*`).
- Linux/Jetson: `socket.AF_BLUETOOTH` RFCOMM.
- Avoid PyBluez or other native Bluetooth stacks in the core path unless there is a documented reason and a stdlib fallback.

## Secrets and artifacts

Never commit:

- Raw Bluetooth captures (`*.pklg`, `*.pcap`, `*.pcapng`, `*.btsnoop`, `sysdiagnose*`)
- Android APKs or decompiled trees (`*.apk`, `apk/`)
- Personal Bluetooth addresses, `.env` files, credentials, or API keys
- Jetson/ML build products (`*.engine`, `*.trt`, `*.onnx`)
- Boat-specific `local-config/` contents or flight-recorder JSONL

Use placeholders such as `AA:BB:CC:DD:EE:FF` in docs and examples. Pass real addresses on the command line or store them only in gitignored local config.

## Testing

Everything that can be checked off the boat **must** be checkable off the boat:

- Offline self-tests for handshake math, framing, and status decode (`python3 scripts/ipilot_status_test.py --self-test`).
- Mocked transport tests for session flow (challenge/response, frame groups, timeouts) with no radio and no motor.
- Daemon tests for passive boot, Arm Control, E-Stop, Power-Pole interlock, Signal K deltas, and local config.
- Do not require a paired i-Pilot, a Jetson, or a boat to land a protocol or parser change.
- Live hardware tests stay read-only until actuation safeguards exist, and they are never the only verification.

## VS Code debugging

Anything debuggable in this repository (services, daemons, scripts, web apps, tests) **must always** be set up for VS Code debugging in [`.vscode/launch.json`](.vscode/launch.json) and [`.vscode/tasks.json`](.vscode/tasks.json). When you add a new runnable part, add a launch configuration (and a task if it needs a preLaunch step) in the same change. Keep `.vscode/launch.json`, `.vscode/tasks.json`, `.vscode/extensions.json`, and `.vscode/settings.json` tracked; do not ignore those files.

## 3D scene work in Cursor

**Claude Sonnet** and **Claude Opus** are reserved strictly for 3D scene and 3D environment work (`web/src/scene/`, lagoon/world, boat remodel). Use the default model for all other work, including the 2D Helm / MFD UI, browser simulator, protocol, daemon, docs, and CI.

## iPad / marine-touch UI

Helm is used on an iPad on a moving flats boat. Follow the design language in [`docs/ui-design.md`](docs/ui-design.md), take colors, type sizes, and touch sizes from `web/src/theme/tokens.css`, and keep these 2D control rules:

- **Primary** Helm and Drive controls (`STEER LEFT` / `STEER RIGHT`, `SPEED −` / `SPEED +`, `PROP`, `SPOT-LOCK`, `HDG LOCK`, `HIGH SPEED`, `STOW POLE`, `DEPLOY POLE`, `ARM CONTROL`, `E-STOP`, `CLEAR E-STOP`) stay at least **56 px** tall, with bold uppercase labels, pressed/held feedback, and **10–12 px** gaps.
- **Control icons:** i-Pilot and Power-Pole buttons use original offline inline SVG symbols (`currentColor`). Do not copy symbols from a manufacturer's remote or keypad. Keep the icons with the labels; do not load an icon CDN.
- **Steer pads** stay extra-wide press-and-hold targets, at least **60 px** tall, with a clear highlight while held.
- **Secondary** controls (nav, camera presets, layer toggles, `REMOTE OVERRIDE`, `LINK LOSS`, Config inputs/selects/buttons) stay at least **48 px** tall.
- Sliders keep a **≥ 44 px** hit area and a **≥ 28–32 px** thumb.
- Apply `touch-action: manipulation` on buttons (`touch-action: none` on steer pads and sliders), plus `-webkit-user-select: none`, `user-select: none`, and `-webkit-touch-callout: none`, so iPad Safari hold-to-steer cannot select text, show the magnifier, double-tap zoom, or open a context menu.
- Steer hold must release on `pointerup`, `pointercancel`, and `lostpointercapture`, and also on unmount, route change, `visibilitychange`/`pagehide`, and window blur.
- Keep **Power-Pole** controls in their own panel/dock, separate from **Trolling Motor (i-Pilot)** controls, on Helm and 3D Sim.
- **3D Sim floating docks:** The Drive and Power-Pole panels stay hidable from a ≥ 44×44 px header button (synced with the `DRIVE` / `POLE` toggles) and draggable only by the header grip. Clamp them inside the 3D viewport and persist visibility/position in `localStorage`.

Do not shrink these targets to recover density. Details live in [`docs/ui-design.md`](docs/ui-design.md) and [`docs/DECISIONS.md`](docs/DECISIONS.md).

## Decision log

Design decisions, hardware choices, and requirements established in voice calls or chats **must** be written into [`docs/DECISIONS.md`](docs/DECISIONS.md) (dated, newest first) and into any relevant repo doc (`docs/architecture.md`, `README.md`, `docs/protocol.md`, …) in the same change that acts on them. Nothing should live only in conversation history. If a later decision supersedes an earlier one, mark the old entry superseded rather than deleting it.

## Layout

- `docs/DECISIONS.md` — dated decision log (voice/chat decisions, hardware choices, requirements)
- `docs/protocol.md` — protocol reference
- `docs/architecture.md` — system architecture
- `docs/ui-design.md` — 2D UI design language, themes, states, and touch sizes
- `docs/3d-environment-thousand-islands.md` — optional future Thousand Islands / Banana River 3D roadmap
- `scripts/ipilot_status_test.py` — read-only SPP status test
- `scripts/deploy-jetson.sh` / `update-boat.sh` / `rollback-boat.sh` — Jetson boat-profile deploy, manual home/dock update, and rollback (`--help`, `--dry-run`)
- `docs/jetson-deployment.md` — Jetson Orin Nano first-time setup, update, and rollback
- `src/fishing_mate/ipilot/` — typed SPP protocol, transports, controller, and CLI
- `src/fishing_mate/litime/` — read-only LiTime BLE battery monitor, CLI, and Signal K publisher
- `src/fishing_mate/daemon/` — FastAPI daemon, sim physics, Signal K bridge
- `web/` — React/Three.js Helm, 3D Sim & Inspector, Config
- `web/src/sim/` — in-browser simulator engine used by GitHub Pages and offline fallback
- `tests/` — offline pytest suite (mock motor, no radio)
- `.vscode/` — editor launch/tasks for daemon, tests, CLI, and web
