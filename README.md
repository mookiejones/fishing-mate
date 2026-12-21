# Fishing Mate

Fishing Mate is inshore boat-automation software for a **1994 ActionCraft 1890 Flatsmaster**. The first target is a **legacy Bluetooth Minn Kota i-Pilot** trolling motor (**iPilot16**, firmware **1.35**). Compute lives on a **Jetson Orin Nano 8GB Developer Kit (P3766)** on the boat; **macOS** is the local development and test machine.

The motor speaks Bluetooth Classic Serial Port Profile (SPP). Protocol details live in [`docs/protocol.md`](docs/protocol.md). System architecture lives in [`docs/architecture.md`](docs/architecture.md). Dated design and hardware decisions live in [`docs/DECISIONS.md`](docs/DECISIONS.md). The optional future Thousand Islands / Banana River 3D roadmap lives in [`docs/3d-environment-thousand-islands.md`](docs/3d-environment-thousand-islands.md). The typed controller lives in `src/fishing_mate/ipilot/` and uses the Python 3.11+ standard library only. The FastAPI daemon, Signal K bridge, and Mac simulator live in `src/fishing_mate/daemon/`. The Helm / 3D sim / Config UI lives in `web/`.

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

## Hardware Wiring & Packaging

Compact marine layout for the 1994 ActionCraft 1890 Flatsmaster. All active electronics live in a lunchbox-sized dry enclosure at the **center console**. The poling platform carries cameras and passive cabling only. The bow trolling motor stays wireless.

```mermaid
flowchart TB
  subgraph platform ["Poling platform underside — cameras only, no active electronics"]
    DUO["Back-to-back 180° Reolink Duo 2V/3V domes<br/>360° coverage"]
    FWD["Optional forward Reolink RLC-820A<br/>long-range; white spotlights off"]
    SEAL["Unused 12V / reset pigtails:<br/>adhesive marine heat-shrink"]
  end

  CAT6["One outdoor Cat6 per camera<br/>down a single platform leg<br/>dielectric grease + waterproof RJ45 glands<br/>or slim IP67 junction box flush under the deck"]

  subgraph console ["Center console — compact dry enclosure, ~lunchbox-sized"]
    BATT["Fused 12V house battery feed<br/>no inverter"]
    POE["Compact 12V-input 4-port industrial PoE switch<br/>boosts 12V boat power to 48V 802.3af"]
    DCDC["Regulated 12V-to-19V or regulated 12V DC-DC<br/>holds Jetson up through outboard cranking"]
    JETSON["Jetson Orin Nano 8GB P3766<br/>Fishing Mate + Signal K"]
  end

  SIMRAD["Simrad GO XSE 9<br/>NMEA 2000 backbone"]
  MOTOR["Bow Minn Kota Riptide i-Pilot<br/>Bluetooth Classic SPP — no wires to the bow"]

  DUO --> CAT6
  FWD --> CAT6
  SEAL -.-> DUO
  CAT6 --> POE
  BATT --> POE
  BATT --> DCDC
  DCDC --> JETSON
  POE -->|"1 Ethernet uplink"| JETSON
  JETSON -->|"2-wire CAN_H / CAN_L<br/>no 120Ω terminator, no 12V bus wire"| SIMRAD
  JETSON -.->|"wireless SPP"| MOTOR
```

### Poling platform (underside)

- Mount up to **2–3 IP67 PoE cameras**: back-to-back 180° Reolink Duo 2V/3V domes for 360° coverage, plus an optional forward Reolink RLC-820A for long-range.
- Disable white spotlights. At night use **stealth 850 nm IR only** so the operator’s night vision is preserved.
- Run **one outdoor Cat6 cable per camera** down a single poling-platform leg. Keep active electronics off the platform.
- Seal unused 12V and reset pigtails with adhesive marine heat-shrink.
- Use dielectric grease plus waterproof RJ45 glands, or a slim IP67 junction box mounted flush under the deck.

### Center console (compact dry enclosure)

- **Fused 12V house battery feed.** No inverter.
- **Compact 12V-input 4-port industrial PoE switch** that boosts 12V boat power directly to 48V 802.3af PoE for the cameras, plus one Ethernet uplink to the Jetson.
- **Regulated 12V-to-19V (or regulated 12V) DC-DC converter** for the Jetson Orin Nano 8GB so outboard cranking does not brown-out reboot the computer.
- **Jetson Orin Nano 8GB** runs Fishing Mate and Signal K:
  - 1 Ethernet cable to the PoE switch
  - 2-wire `CAN_H` / `CAN_L` to the NMEA 2000 backbone / Simrad GO XSE 9 — no 120-ohm terminator and no 12V bus wire on that drop
  - Wireless Bluetooth Classic SPP to the bow Minn Kota Riptide i-Pilot — no wires to the bow

### Power budget

About **30–40 W** total (**~2.5–3.3 A at 12V**) for 2–3 cameras + Jetson + PoE switch.

Never store a personal Bluetooth MAC address in this repository. Pair the motor locally and keep the address in gitignored `local-config/` only.

## Repository layout

```
.
├── AGENTS.md
├── README.md
├── docker-compose.yml             # sim (Mac) and boat (Jetson) profiles
├── docs/
│   ├── protocol.md
│   ├── architecture.md
│   └── 3d-environment-thousand-islands.md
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
cd web && npm install && npm test && npm run build
```

Local (no Docker):

```bash
python3 -m fishing_mate.daemon --mock --no-signalk
# another terminal
cd web && npm run dev
```

Open `http://127.0.0.1:5173`. The daemon boots **passive**. Tap **Arm Control** before any motor command.

If the daemon is not running, the web app falls back to the in-browser simulator and shows a **BROWSER SIM** badge. The public standalone build is published at [https://mookiejones.github.io/fishing-mate/](https://mookiejones.github.io/fishing-mate/).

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
