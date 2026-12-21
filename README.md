# Fishing Mate

Fishing Mate is inshore boat-automation software for a **1994 ActionCraft 1890 Flatsmaster**. The first target is a **legacy Bluetooth Minn Kota i-Pilot** trolling motor (**iPilot16**, firmware **1.35**). Compute lives on a **Jetson Orin Nano 8GB Developer Kit** on the boat; **macOS** is the local development and test machine.

The motor speaks Bluetooth Classic Serial Port Profile (SPP). Protocol details live in [`docs/protocol.md`](docs/protocol.md). The typed controller lives in `src/fishing_mate/ipilot/` and uses the Python 3.11+ standard library only.

## Hardware

| Item | Role |
|------|------|
| ActionCraft 1890 Flatsmaster (1994) | Boat |
| Minn Kota i-Pilot (legacy Bluetooth, iPilot16 FW 1.35) | Trolling motor |
| Jetson Orin Nano 8GB Developer Kit | On-boat compute (Linux) |
| macOS | Local development and testing |

Pair the motor before any live test. Keep the **physical i-Pilot remote and kill switch** in hand before any actuation.

## Repository layout

```
.
├── AGENTS.md                      # Contributor and agent guidance (safety, protocol, tests)
├── README.md
├── docs/
│   └── protocol.md                # Minn Kota i-Pilot SPP protocol reference
├── scripts/
│   └── ipilot_status_test.py      # Read-only SPP handshake + status poll (stdlib only)
├── src/fishing_mate/
│   ├── __init__.py
│   └── ipilot/                    # Protocol, transports, controller, CLI
├── tests/                         # Offline pytest suite (mock motor, no radio)
└── pyproject.toml
```

## Quickstart: tests

```bash
python3 -m pip install -e ".[dev]"
python3 -m pytest
```

The suite covers framing, handshake vectors, status decode, and the controller against `MockTransport`. No motor, Jetson, or boat is required.

## Quickstart: mock controller

`--mock` runs the full handshake, poll loop, and command path against an in-memory motor simulator:

```bash
python3 -m fishing_mate.ipilot --mock
python3 -m fishing_mate.ipilot --mock --once
fishing-mate-ipilot --mock
```

Interactive mock commands include `left`, `right`, `release`, `speed-up`, `prop`, `spotlock`, `autopilot`, `hsb`, and `quit`. Type `help` at the prompt.

## Quickstart: read-only telemetry

`--read-only` performs the session handshake and streams status. Control commands are blocked.

### Mock

```bash
python3 -m fishing_mate.ipilot --mock --read-only
```

### macOS

1. Pair the iPilot motor in **System Settings → Bluetooth**.
2. Run:

```bash
python3 -m fishing_mate.ipilot --read-only
python3 -m fishing_mate.ipilot --device /dev/cu.iPilot-SerialPort --read-only
```

If `--device` is omitted, the CLI looks for `/dev/cu.*iPilot*` or `/dev/cu.*i-Pilot*`.

### Jetson / Linux

1. Pair and trust the motor (`bluetoothctl`).
2. Pass the motor Bluetooth address (placeholder shown here):

```bash
python3 -m fishing_mate.ipilot --mac AA:BB:CC:DD:EE:FF --read-only
python3 -m fishing_mate.ipilot --mac AA:BB:CC:DD:EE:FF --channel 1 --read-only
```

If `--channel` is omitted, the transport tries `sdptool` and falls back to channel 1.

The older read-only poller remains available:

```bash
python3 scripts/ipilot_status_test.py --self-test
```

## Live control

Live steer, prop, speed, Spot-Lock, AutoPilot, and HSB commands require an explicit confirmation (`CONTROL`) or `--yes`. Steering is a hold: send `release` when done. A configurable max steer-hold watchdog (`--max-steer-hold`) sends `0xFF` if a hold is left on. Disconnect, cancel, and link loss also release steering.

```bash
python3 -m fishing_mate.ipilot --device /dev/cu.iPilot-SerialPort
python3 -m fishing_mate.ipilot --mac AA:BB:CC:DD:EE:FF --yes
```

Firmware-update frames (`F3 11`, `0x06`, `F3 44`) are documented in the protocol spec and are never sent by the controller.

## Safety

Test **read-only status first**. Confirm the poller reports prop, speed, steer, Spot-Lock, AutoPilot, and HSB correctly before enabling control.

Software is never the only cutoff. See [`AGENTS.md`](AGENTS.md) for contributor rules on telemetry vs. motor commands.
