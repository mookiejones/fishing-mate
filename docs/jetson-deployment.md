# Jetson Orin Nano deployment

End-to-end bring-up, manual update, and rollback for Fishing Mate on the **Jetson Orin Nano 8GB Developer Kit (P3766)**. Compute lives in the starboard-stern dry box on the 1994 ActionCraft 1890 Flatsmaster. Hardware mounting and the 12V power split are in [`README.md` → Hardware Wiring & Packaging](../README.md#hardware-wiring--packaging). Dated decisions live in [`DECISIONS.md`](DECISIONS.md).

**Safety:** run updates and rollbacks only at home or the dock. There is no automatic on-water update. The FastAPI daemon always boots **passive**. Software is never the only motor cutoff — keep the physical i-Pilot remote and kill switch in hand.

Never commit personal Bluetooth MAC addresses, camera credentials, or `local-config/` contents. Docs and examples use `AA:BB:CC:DD:EE:FF`.

## What runs on the boat

A single [`docker-compose.yml`](../docker-compose.yml) defines two profiles:

| Profile | Where | Command |
|---------|--------|---------|
| `sim` | Mac development | `docker compose --profile sim up --build` |
| `boat` | Jetson Orin Nano | `docker compose --profile boat up -d --build` |

The `boat` services (`daemon-boat`, `signalk-boat`, `web-boat`) use host networking and **`restart: unless-stopped`**. When Charles flips the starboard 12V switch, Docker starts the last stack again. That restart is **not** an update: images and git stay where the last home/dock deploy left them.

The read-only LiTime bow-battery monitor runs as host systemd unit `fishing-mate-litime.service` (not inside the i-Pilot daemon). Deploy/update/rollback install or restart that unit. It uses the onboard Bluetooth adapter `hci0` unless `local-config/config.yaml` sets `litime.adapter`.

Boat-specific settings stay in gitignored `local-config/` (typically `local-config/config.yaml`, copied from [`config.example.yaml`](../config.example.yaml)). Rollback SHAs are stored in gitignored `local-config/boat-rollback-state`.

Helper scripts (all support `--help` and `--dry-run`):

| Script | Role |
|--------|------|
| [`scripts/deploy-jetson.sh`](../scripts/deploy-jetson.sh) | First-time setup: prerequisites, `local-config/`, last-known-good SHA, `boat` profile up |
| [`scripts/update-boat.sh`](../scripts/update-boat.sh) | Manual `main` pull, rebuild, health check. Refuses a dirty tree unless `--allow-dirty` |
| [`scripts/rollback-boat.sh`](../scripts/rollback-boat.sh) | Restore the saved SHA (or an explicit commit/tag), rebuild, health check |

Dry-run never writes `local-config/`, never pulls, and never starts containers, so the scripts can be exercised on a Mac or in CI without a Jetson.

## First-time setup (home, Wi-Fi or Ethernet)

Do this at home, not on the water.

### 1. Flash JetPack

1. Use a current NVIDIA JetPack / L4T image for **Jetson Orin Nano 8GB (P3766)**.
2. Complete the Ubuntu first-boot wizard. Create a local user. Enable SSH.
3. Update packages: `sudo apt update && sudo apt upgrade`.
4. Confirm architecture: `uname -m` should print `aarch64`.

### 2. Install Docker and Compose

JetPack usually ships a Docker engine. Confirm:

```bash
sudo apt install -y docker.io docker-compose-v2 curl git can-utils
sudo usermod -aG docker "$USER"
```

Log out and back in, then:

```bash
docker --version
docker compose version
docker info
```

The NVIDIA container toolkit is useful later for TensorRT / NVDEC camera work. The current `boat` Compose skeleton does not require GPU runtime flags to start Helm, the daemon, and Signal K.

### 3. Optional: SocketCAN / `can0` for NMEA 2000

NMEA 2000 is **250 kbit/s**. The Simrad GO XSE 9 drop is `CAN_H`, `CAN_L`, and `GND` only — leave NMEA 2000 12V `NET-S` disconnected. See the wiring section in the README.

On Orin Nano the native controller is `mttcan` (`can0` on the J17 CAN header). After the transceiver is wired:

```bash
sudo modprobe can
sudo modprobe can_raw
sudo modprobe mttcan
# Pinmux is board-specific; follow the NVIDIA Jetson CAN guide if can0 is missing.
sudo ip link set can0 up type can bitrate 250000
ip -details link show can0
```

`scripts/deploy-jetson.sh` reports `can0` when it exists and continues if it does not. First boot can succeed before the CAN HAT is mounted.

The bench RS485 CAN HAT (`MCP2515` + `SIT65HVD230DR`) is **non-isolated**. An isolated CAN transceiver is the recommended marine upgrade path (GitHub issue #7).

### 4. Clone the repo and create local config

```bash
git clone https://github.com/mookiejones/fishing-mate.git
cd fishing-mate
```

Copy the example only if `local-config/config.yaml` does not already exist. The deploy script does this automatically and **never overwrites** an existing `local-config/`:

```bash
mkdir -p local-config
cp -n config.example.yaml local-config/config.yaml
```

Edit `local-config/config.yaml` on the Jetson only:

- Keep `mode: mock` until read-only i-Pilot telemetry is proven.
- Put the paired motor address in `mac:` locally. Docs use `AA:BB:CC:DD:EE:FF`.
- Point camera URLs at the Reolink RTSP streams. Do not commit passwords.
- For the bow LiTime battery, set `litime.mode: live` and `litime.name` (expected `L-36050BNN100-B02817`) or `litime.address` after a local scan. Leave `litime.adapter: hci0` unless an optional USB Bluetooth dongle is installed.

`local-config/` is gitignored. `git pull` during updates does not replace it.

### 5. First deploy

```bash
scripts/deploy-jetson.sh --dry-run
scripts/deploy-jetson.sh
```

The live script:

1. Checks `git`, Docker, `docker compose`, and optional `can0`.
2. Creates `local-config/` from `config.example.yaml` only when missing.
3. Records the current commit as last-known-good in `local-config/boat-rollback-state`.
4. Runs `docker compose --profile boat up -d --build`.
5. Creates a host `.venv`, installs `fishing-mate[daemon,ble]`, and installs/enables `fishing-mate-litime.service` when `systemctl` and sudo are available.
6. Waits for daemon `/api/health`, the Helm UI on port 80, and Signal K on port 3000.

From a Mac on the same network:

- Helm: `http://<jetson-ip>/`
- Daemon health: `http://<jetson-ip>:8000/api/health`
- Signal K: `http://<jetson-ip>:3000/`

The daemon boots passive. Tap **Arm Control** only after read-only status looks right.

### 6. VS Code Remote-SSH

1. Install the **Remote - SSH** extension (`ms-vscode-remote.remote-ssh`).
2. Connect to the Jetson and open the cloned `fishing-mate` folder.
3. Use **Terminal → Run Task** for `jetson: deploy --dry-run`, `jetson: update --dry-run`, and `jetson: rollback --dry-run` before any live run.
4. Live tasks (`jetson: deploy`, `jetson: update`, `jetson: rollback`) call the same scripts.
5. For daemon debugging, prefer a Remote-SSH window on the Jetson. The tracked attach config **Attach: debugpy (Jetson Remote-SSH)** expects debugpy on `127.0.0.1:5678`. The production `boat` Compose command does **not** start debugpy; attach is for a deliberate debug session, not the underway stack.

Anything debuggable in this repo stays listed in [`.vscode/launch.json`](../.vscode/launch.json) and [`.vscode/tasks.json`](../.vscode/tasks.json).

## Normal manual updates (home or dock only)

SSH or VS Code Remote-SSH to the Jetson while the boat is at home or the dock, with a reliable network:

```bash
cd ~/fishing-mate
scripts/update-boat.sh --dry-run
scripts/update-boat.sh
```

`update-boat.sh`:

- Refuses to run if the working tree has uncommitted changes, unless `--allow-dirty` is passed.
- Saves the current commit SHA to `local-config/boat-rollback-state`.
- `git fetch origin main`, checks out `main`, and `git pull --ff-only origin main`.
- Rebuilds and restarts `--profile boat`.
- Reinstalls and restarts `fishing-mate-litime.service`.
- Verifies daemon, web, and Signal K health.
- Preserves every existing `local-config/` file.

**Do not** cron this script, add a systemd timer, or pull `main` while underway. Motor-control software stays on the last known-good home/dock deploy until Charles chooses to update.

If the update fails health checks, roll back (next section) before leaving the dock.

## One-command rollback

```bash
scripts/rollback-boat.sh --dry-run
scripts/rollback-boat.sh
```

With no argument, rollback restores `rollback_to` from `local-config/boat-rollback-state` (the SHA saved at the start of the last update, or the deploy SHA). To pin a specific commit or tag:

```bash
scripts/rollback-boat.sh 761fb23
scripts/rollback-boat.sh v0.2.0
```

Rollback checks out that commit (detached HEAD), rebuilds `--profile boat`, and verifies health. `local-config/` stays in place. After a rollback, resume tracking `main` only at home or the dock:

```bash
git checkout main
scripts/update-boat.sh
```

## Power-on behaviour

The starboard 12V fused switch feeds the dry box. When it turns on:

1. The Jetson boots.
2. Docker starts.
3. Compose brings back `daemon-boat`, `signalk-boat`, and `web-boat` because they use `restart: unless-stopped`.
4. systemd starts `fishing-mate-litime.service` if it was enabled at the last home/dock deploy.

No git pull runs at power-on. No motor command is sent at boot.

## Optional future: prebuilt ARM64 images (GHCR)

Today the Jetson builds images locally (`docker compose --profile boat up -d --build`). That is reliable and needs no registry credentials on the boat.

A later improvement is to publish **linux/arm64** images to GitHub Container Registry (`ghcr.io/mookiejones/fishing-mate-…`) from CI, then have `update-boat.sh` pull those tags instead of compiling on the Orin Nano. That would shorten dockside updates. It is **not** implemented yet: no GHCR workflow, no boat-side registry login, and no change to the manual home/dock update rule.

## LiTime bow battery live test (read-only)

Disconnect the phone LiTime app first. The BMS accepts one BLE central at a time. This path never sends motor commands and never writes battery MOSFET/shutdown/password frames.

```bash
cd ~/fishing-mate
.venv/bin/python -m fishing_mate.litime scan --live --show-address
# copy the advertised name (expected L-36050BNN100-B02817) into local-config/config.yaml
# set litime.mode: live
.venv/bin/python -m fishing_mate.litime read --live
sudo systemctl status fishing-mate-litime.service
```

`--show-address` prints the BLE address on the Jetson terminal only. Do not paste it into the repo. Full checklist: [`litime-battery-ble.md`](litime-battery-ble.md#8-live-test-checklist-charless-battery).

## Related docs

- [`README.md`](../README.md) — hardware wiring, packaging, Mac sim quickstart
- [`architecture.md`](architecture.md) — Helm, Signal K, Compose profiles, safety invariants
- [`DECISIONS.md`](DECISIONS.md) — dated hardware and deployment decisions
- [`../AGENTS.md`](../AGENTS.md) — contributor safety rules
