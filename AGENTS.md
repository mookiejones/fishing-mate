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

## Protocol source of truth

[`docs/protocol.md`](docs/protocol.md) is the protocol reference: SPP UUID, `0x50` framing, handshake math, command map, and status bitfields. Prefer that document over memory, app UI labels, or older notes. If a capture or hardware test disagrees with the doc, update the doc in the same change and say what was verified.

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

Use placeholders such as `AA:BB:CC:DD:EE:FF` in docs and examples. Pass real addresses on the command line.

## Testing

Everything that can be checked off the boat **must** be checkable off the boat:

- Offline self-tests for handshake math, framing, and status decode (`python3 scripts/ipilot_status_test.py --self-test`).
- Mocked transport tests for session flow (challenge/response, frame groups, timeouts) with no radio and no motor.
- Do not require a paired i-Pilot, a Jetson, or a boat to land a protocol or parser change.
- Live hardware tests stay read-only until actuation safeguards exist, and they are never the only verification.

## Layout

- `docs/protocol.md` — protocol reference
- `scripts/ipilot_status_test.py` — read-only SPP status test
- `src/fishing_mate/ipilot/` — typed SPP protocol, transports, controller, and CLI
- `tests/` — offline pytest suite (mock motor, no radio)
