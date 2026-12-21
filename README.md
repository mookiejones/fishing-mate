# Fishing Mate

Fishing Mate is inshore boat-automation software for a **1994 ActionCraft 1890 Flatsmaster**. The first target is a **legacy Bluetooth Minn Kota i-Pilot** trolling motor (**iPilot16**, firmware **1.35**). Compute lives on a **Jetson Orin Nano 8GB Developer Kit** on the boat; **macOS** is the local development and test machine.

This repository starts with protocol notes and a **read-only** Bluetooth Classic SPP status poller. Motor actuation is out of scope until safety controls exist.

## Hardware

| Item | Role |
|------|------|
| ActionCraft 1890 Flatsmaster (1994) | Boat |
| Minn Kota i-Pilot (legacy Bluetooth, iPilot16 FW 1.35) | Trolling motor |
| Jetson Orin Nano 8GB Developer Kit | On-boat compute (Linux) |
| macOS | Local development and testing |

The motor speaks Bluetooth Classic Serial Port Profile (SPP). Pair it before any live test. Protocol details live in [`docs/protocol.md`](docs/protocol.md).

## Repository layout

```
.
├── AGENTS.md                      # Contributor and agent guidance (safety, protocol, tests)
├── README.md
├── docs/
│   └── protocol.md                # Minn Kota i-Pilot SPP protocol reference
├── scripts/
│   └── ipilot_status_test.py      # Read-only SPP handshake + status poll (stdlib only)
├── src/fishing_mate/              # Python package scaffold
│   └── __init__.py
└── pyproject.toml
```

## Quickstart: read-only status test

The status script uses the Python 3 standard library only. It performs the session handshake and polls idle status (`0xf1`). It never sends steer, prop, speed, Spot-Lock, or AutoPilot commands.

Offline check (no motor required):

```bash
python3 scripts/ipilot_status_test.py --self-test
```

### macOS

1. Pair the iPilot motor in **System Settings → Bluetooth**.
2. Run:

```bash
python3 scripts/ipilot_status_test.py
python3 scripts/ipilot_status_test.py --port /dev/cu.iPilot-SerialPort
```

If `--port` is omitted, the script looks for `/dev/cu.*iPilot*` or `/dev/cu.*i-Pilot*`.

### Jetson / Linux

1. Pair and trust the motor (`bluetoothctl`).
2. Pass the motor Bluetooth MAC (from `bluetoothctl devices`):

```bash
python3 scripts/ipilot_status_test.py --addr AA:BB:CC:DD:EE:FF
python3 scripts/ipilot_status_test.py --addr AA:BB:CC:DD:EE:FF --channel 1
```

If `--channel` is omitted, the script tries `sdptool` and falls back to channel 1.

Press Ctrl+C to stop polling.

## Safety

Test **read-only status first**. Confirm the poller reports prop, speed, steer, Spot-Lock, AutoPilot, and HSB correctly before any command path is added.

Keep the **physical i-Pilot remote and kill switch** in hand and ready before any actuation work. Software must never be the only way to stop the motor.

See [`AGENTS.md`](AGENTS.md) for contributor rules on telemetry vs. motor commands.
