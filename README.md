# Fishing Mate

Fishing Mate is inshore boat-automation software for a **1994 ActionCraft 1890 Flatsmaster**. The first target is a **legacy Bluetooth Minn Kota i-Pilot** trolling motor (**iPilot16**, firmware **1.35**). Compute lives on a **Jetson Orin Nano 8GB Developer Kit (P3766)** on the boat; **macOS** is the local development and test machine.

The motor speaks Bluetooth Classic Serial Port Profile (SPP). Protocol details live in [`docs/protocol.md`](docs/protocol.md). System architecture lives in [`docs/architecture.md`](docs/architecture.md). Dated design and hardware decisions live in [`docs/DECISIONS.md`](docs/DECISIONS.md). Jetson Orin Nano first-time setup, home/dock updates, and rollback live in [`docs/jetson-deployment.md`](docs/jetson-deployment.md). The optional future Thousand Islands / Banana River 3D roadmap lives in [`docs/3d-environment-thousand-islands.md`](docs/3d-environment-thousand-islands.md). The typed controller lives in `src/fishing_mate/ipilot/` and uses the Python 3.11+ standard library only. The FastAPI daemon, Signal K bridge, and Mac simulator live in `src/fishing_mate/daemon/`. The read-only LiTime bow-battery BLE monitor lives in `src/fishing_mate/litime/` (protocol notes: [`docs/litime-battery-ble.md`](docs/litime-battery-ble.md)). The Helm / 3D sim / Config UI lives in `web/`, and its design language in [`docs/ui-design.md`](docs/ui-design.md).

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

Compact marine layout for the 1994 ActionCraft 1890 Flatsmaster. All active electronics live in an RF-transparent IP67 dry box mounted **high on the starboard bulkhead near the stern batteries and fuse block**. The poling platform carries cameras and passive cabling only. The bow trolling motor stays wireless. First-time Jetson bring-up is in [`docs/jetson-deployment.md`](docs/jetson-deployment.md).

```mermaid
flowchart TB
  subgraph platform ["Poling platform underside — cameras only, no active electronics"]
    DUO["Back-to-back 180° Reolink Duo PoE domes<br/>360° coverage; white LEDs off / IR-only"]
    FWD["Optional forward Reolink RLC-820A<br/>long-range; white spotlights off"]
    SEAL["Unused 12V / reset pigtails:<br/>adhesive marine heat-shrink"]
  end

  CAT6["One outdoor Cat6 per camera<br/>up a single platform leg<br/>dielectric grease + waterproof RJ45 glands<br/>or slim IP67 junction box flush under the deck"]

  subgraph stern ["Starboard stern — RF-transparent IP67 ABS/polycarbonate dry box"]
    SW["Dedicated 5–10A fused switch<br/>starboard house 12V feed"]
    POE["12V-input 48V industrial PoE switch<br/>cameras ~6–10 W each"]
    DCDC["12V-to-19V DC-DC converter<br/>Jetson ~15–25 W"]
    JETSON["Jetson Orin Nano 8GB P3766 + CAN HAT<br/>standoffs on the inner mounting plate"]
  end

  SIMRAD["Simrad GO XSE 9<br/>NMEA 2000 backbone"]
  MOTOR["Bow Minn Kota Riptide i-Pilot<br/>Bluetooth Classic SPP — no wires to the bow"]

  DUO --> CAT6
  FWD --> CAT6
  SEAL -.-> DUO
  CAT6 --> POE
  SW --> POE
  SW --> DCDC
  DCDC --> JETSON
  POE -->|"1 Ethernet uplink"| JETSON
  JETSON -->|"CAN_H / CAN_L / GND only<br/>NET-S 12V left disconnected"| SIMRAD
  JETSON -.->|"wireless SPP"| MOTOR
```

### Poling platform (underside)

- Mount the two back-to-back 180° Reolink Duo PoE domes for 360° coverage. An optional forward Reolink RLC-820A remains a long-range candidate.
- Disable white spotlights. At night use **stealth 850 nm IR only** so the operator’s night vision is preserved.
- Run **one outdoor Cat6 cable per camera** up a single poling-platform leg to the starboard dry box. Keep active electronics off the platform.
- Seal unused 12V and reset pigtails with adhesive marine heat-shrink.
- Use dielectric grease plus waterproof RJ45 glands, or a slim IP67 junction box mounted flush under the deck.

### Starboard stern dry box

- **RF-transparent IP67 ABS/polycarbonate enclosure**, mounted high on the starboard bulkhead near the stern batteries and fuse block. Short 12V run; clear Bluetooth path to the bow i-Pilot.
- **Bottom-entry IP68 glands with drip loops.** Gasket the box against lead-acid off-gassing.
- **One dedicated 5–10 A fused switch** off the starboard house feed. No inverter. Inside the box the feed splits to:
  - **12V→19V DC-DC converter** for the Jetson Orin Nano (~15–25 W), sized to ride through outboard cranking.
  - **12V-input 48V industrial PoE switch** for the two Duo cameras (~6–10 W each), plus one Ethernet uplink to the Jetson.
- **Jetson Orin Nano 8GB + CAN HAT** mount on standoffs on the box inner mounting plate. Skip tight snap-on inner cases that block GPIO HAT clearance.
- One extra bottom gland / **M12 bulkhead** brings in the NMEA 2000 drop from the Simrad GO X SE 9 backbone: **`CAN_H`, `CAN_L`, and `GND` only**. Leave NMEA 2000 12V **`NET-S` disconnected**. No 120-ohm terminator on that drop (the backbone already has terminators).
- Wireless Bluetooth Classic SPP to the bow Minn Kota Riptide i-Pilot — no wires to the bow.
- **Never power the Jetson or cameras from the bow battery.** The bow battery is a **LiTime 36V 50Ah** LiFePO4 that feeds **only** the 36V Minn Kota Riptide trolling motor. At full charge it is above the 9–40V input limit of the 12V→19V converter. All electronics stay on the stern 12V system.
- The bench RS485 CAN HAT (`MCP2515` + `SIT65HVD230DR`) is **non-isolated**. An isolated CAN transceiver is the recommended marine upgrade path.

### Power budget

About **2.5–3.5 A at 12V** for the Jetson, PoE switch, and two Duo cameras (white LEDs off).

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
│   ├── ui-design.md               # 2D UI design language, themes, touch sizes
│   ├── jetson-deployment.md
│   └── 3d-environment-thousand-islands.md
├── scripts/
│   ├── ipilot_status_test.py
│   ├── deploy-jetson.sh
│   ├── update-boat.sh
│   └── rollback-boat.sh
├── src/fishing_mate/
│   ├── ipilot/                    # Protocol, transports, controller, CLI
│   ├── litime/                    # Read-only LiTime BLE battery monitor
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

If the daemon is not running, the web app falls back to the in-browser simulator and tags the LINK chip at the top of the screen **SIM**. The public standalone build is published at [https://mookiejones.github.io/fishing-mate/](https://mookiejones.github.io/fishing-mate/).

Docker:

```bash
docker compose --profile sim up --build
```

- Web UI: `http://127.0.0.1:8080`
- Daemon: `http://127.0.0.1:8000`
- Signal K admin: `http://127.0.0.1:3000`

Unconfigured daemon mode is `--mock`. Boat-specific settings belong in gitignored `local-config/config.yaml` (see [`config.example.yaml`](config.example.yaml)).

## Quickstart: Jetson boat profile

On the Jetson, at home on Wi-Fi or Ethernet (never as an on-water auto-update):

```bash
scripts/deploy-jetson.sh --dry-run
scripts/deploy-jetson.sh
```

Later home/dock updates and rollback:

```bash
scripts/update-boat.sh
scripts/rollback-boat.sh
```

Full JetPack, Docker, CAN, `local-config/`, Remote-SSH, and health-check notes: [`docs/jetson-deployment.md`](docs/jetson-deployment.md). Boat Compose services use `restart: unless-stopped` so the stack returns when the starboard 12V switch comes on.

## VS Code debugging

Open the repo in VS Code and use **Run and Debug**. Tracked configs cover:

- FastAPI daemon in sim/mock mode
- pytest suite and current test file
- `fishing_mate.ipilot --mock`
- `fishing_mate.litime` mock scan / read / serve
- `web/` Vite dev server + Chrome debugger
- Compound daemon + frontend session
- debugpy attach for Docker/remote and Jetson Remote-SSH (`localhost:5678`)
- Jetson deploy / update / rollback scripts (`--help`, `--dry-run`, and live tasks)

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

## Quickstart: read-only LiTime battery

On the Jetson, deploy or update, then look at the battery data on Helm. The systemd unit auto-discovers the bow pack. No CLI step.

```bash
scripts/deploy-jetson.sh
```

Dev/sim mock (no radio):

```bash
python3 -m fishing_mate.litime read --mock
```

The reader sends only the allowlisted `0x13` status query. It never writes MOSFET, shutdown, heating, OTA, or password commands. Keep the phone LiTime app disconnected while the boat reader is live: the BMS accepts one BLE central at a time. The CLI is optional diagnostics only.

## Live control

Live steer, prop, speed, Spot-Lock, AutoPilot, and HSB commands require an explicit confirmation (`CONTROL`) or `--yes` on the CLI, or **Arm Control** in the Helm UI. Steering is a hold: send `release` / lift the button when done. A configurable max steer-hold watchdog sends `0xFF` if a hold is left on. Disconnect, cancel, E-Stop, remote override, and link loss also release steering.

Firmware-update frames (`F3 11`, `0x06`, `F3 44`) are documented in the protocol spec and are never sent by the controller.

## Safety

Test **read-only status first**. Confirm the poller reports prop, speed, steer, Spot-Lock, AutoPilot, and HSB correctly before enabling control.

Software is never the only cutoff. See [`AGENTS.md`](AGENTS.md) and [`docs/architecture.md`](docs/architecture.md).

## Privacy

Never commit personal Bluetooth MAC addresses, camera credentials, `local-config/`, flight logs, or raw capture files.
