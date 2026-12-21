# Fishing Mate

Fishing Mate is inshore boat-automation software for a **1994 ActionCraft 1890 Flatsmaster**. The first target is a **legacy Bluetooth Minn Kota i-Pilot** trolling motor (**iPilot16**, firmware **1.35**). Compute lives on a **Jetson Orin Nano 8GB Developer Kit (P3766)** on the boat; **macOS** is the local development and test machine.

The motor speaks Bluetooth Classic Serial Port Profile (SPP). Protocol details live in [`docs/protocol.md`](docs/protocol.md). System architecture lives in [`docs/architecture.md`](docs/architecture.md). The typed controller lives in `src/fishing_mate/ipilot/` and uses the Python 3.11+ standard library only. The FastAPI daemon, Signal K bridge, and Mac simulator live in `src/fishing_mate/daemon/`. The Helm / 3D sim / Config UI lives in `web/`.

## Hardware

| Item | Role |
|------|------|
| ActionCraft 1890 Flatsmaster (1994) | Boat |
| Minn Kota i-Pilot (legacy Bluetooth, iPilot16 FW 1.35) | Trolling motor |
| Simrad GO XSE 9 | Chartplotter / NMEA 2000 |
| Power-Pole PRO-4120-1 | Port stern, off the engine bracket |
| IP67 PoE cameras | Poling platform |
| Jetson Orin Nano 8GB Developer Kit (P3766) | On-boat compute (Linux) |
| macOS | Local development and testing |

Pair the motor before any live test. Keep the **physical i-Pilot remote and kill switch** in hand before any actuation.

## Repository layout

```
.
├── AGENTS.md
├── README.md
├── docker-compose.yml             # sim (Mac) and boat (Jetson) profiles
├── docs/
│   ├── protocol.md
│   └── architecture.md
├── scripts/ipilot_status_test.py
├── src/fishing_mate/
│   ├── ipilot/                    # Protocol, transports, controller, CLI
│   └── daemon/                    # FastAPI, safety gate, sim physics, Signal K
├── web/                           # React + Three.js Helm / Sim / Config
├── tests/
├── .vscode/                       # Launch configs for daemon, tests, CLI, web
└── pyproject.toml
```

## Quickstart: Mac sim stack

```bash
python3 -m pip install -e ".[dev]"
python3 -m pytest
cd web && npm install && npm run build
```

Local (no Docker):

```bash
python3 -m fishing_mate.daemon --mock --no-signalk
# another terminal
cd web && npm run dev
```

Open `http://127.0.0.1:5173`. The daemon boots **passive**. Tap **Arm Control** before any motor command.

Docker:

```bash
docker compose --profile sim up --build
```

- Web UI: `http://127.0.0.1:8080`
- Daemon: `http://127.0.0.1:8000`
- Signal K admin: `http://127.0.0.1:3000`

Unconfigured daemon mode is `--mock`. Boat-specific settings belong in gitignored `local-config/config.yaml` (see [`config.example.yaml`](config.example.yaml)).

## VS Code debugging

Open the repo in VS Code and use **Run and Debug**. Tracked configs cover:

- FastAPI daemon in sim/mock mode
- pytest suite and current test file
- `fishing_mate.ipilot --mock`
- `web/` Vite dev server + Chrome debugger
- Compound daemon + frontend session
- debugpy attach for Docker/remote (`localhost:5678`)

Anything debuggable in this repository must stay represented in `.vscode/launch.json` and `.vscode/tasks.json`.

## Quickstart: mock controller CLI

```bash
python3 -m fishing_mate.ipilot --mock
python3 -m fishing_mate.ipilot --mock --once
```

## Quickstart: read-only telemetry

```bash
python3 -m fishing_mate.ipilot --mock --read-only
python3 -m fishing_mate.ipilot --device /dev/cu.iPilot-SerialPort --read-only
python3 -m fishing_mate.ipilot --mac AA:BB:CC:DD:EE:FF --read-only
python3 scripts/ipilot_status_test.py --self-test
```

## Live control

Live steer, prop, speed, Spot-Lock, AutoPilot, and HSB commands require an explicit confirmation (`CONTROL`) or `--yes` on the CLI, or **Arm Control** in the Helm UI. Steering is a hold: send `release` / lift the button when done. A configurable max steer-hold watchdog sends `0xFF` if a hold is left on. Disconnect, cancel, E-Stop, remote override, and link loss also release steering.

Firmware-update frames (`F3 11`, `0x06`, `F3 44`) are documented in the protocol spec and are never sent by the controller.

## Safety

Test **read-only status first**. Confirm the poller reports prop, speed, steer, Spot-Lock, AutoPilot, and HSB correctly before enabling control.

Software is never the only cutoff. See [`AGENTS.md`](AGENTS.md) and [`docs/architecture.md`](docs/architecture.md).

## Privacy

Never commit personal Bluetooth MAC addresses, camera credentials, `local-config/`, flight logs, or raw capture files.
