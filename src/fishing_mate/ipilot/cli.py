"""Interactive / command-line runner for the i-Pilot controller."""

from __future__ import annotations

import argparse
import sys
import threading
import time
from typing import TextIO

from fishing_mate.ipilot.controller import (
    ControllerConfig,
    ControllerError,
    IPilotController,
    ReadOnlyError,
)
from fishing_mate.ipilot.protocol import MotorStatus, SteerDirection
from fishing_mate.ipilot.transport import (
    MockTransport,
    SimulatedMotor,
    Transport,
    TransportError,
    default_transport,
)

HELP_TEXT = """
Commands (control sessions):
  left / l          steer left (hold until release or watchdog)
  right / r         steer right
  release / x       steer release
  pulse-left [s]    timed left pulse (default 0.4 s)
  pulse-right [s]   timed right pulse (default 0.4 s)
  speed-up / +      speed up one half-step
  speed-down / -    speed down one half-step
  prop / p          toggle prop
  spotlock / s      toggle Spot-Lock
  autopilot / a     toggle AutoPilot
  hsb / h           toggle High Speed Bypass
  status            print the latest snapshot
  help              show this help
  quit / q          release steering and exit

Read-only sessions stream telemetry and ignore control commands.
""".strip()


def format_status(status: MotorStatus) -> str:
    rec = status.record1
    steer = {
        SteerDirection.NONE: "none",
        SteerDirection.LEFT: "left",
        SteerDirection.RIGHT: "right",
    }.get(rec.steering, str(rec.steering))
    gps = (
        status.gps_utc.strftime("%Y-%m-%d %H:%M:%S UTC")
        if status.gps_utc is not None
        else "n/a"
    )
    stow = "stowed" if rec.stowed else "deployed" if rec.deployed else f"stow={rec.stow_state}"
    return (
        f"prop={'ON ' if rec.prop_on else 'OFF'}  "
        f"speed={rec.speed:4.1f}  "
        f"steer={steer:5s}  "
        f"spotlock={'ON ' if rec.spot_lock else 'OFF'}  "
        f"autopilot={'ON ' if rec.autopilot_on else 'OFF'}  "
        f"hsb={'ON ' if rec.high_speed_bypass else 'OFF'}  "
        f"hdg={rec.heading_deg:3d}  "
        f"cog={rec.cog_deg:6.2f}  "
        f"sog={rec.sog_mph:4.1f}  "
        f"{stow}  "
        f"gps={gps}"
    )


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="fishing-mate-ipilot",
        description=(
            "Minn Kota i-Pilot Bluetooth Classic SPP controller. "
            "Use --mock to exercise the stack without a boat."
        ),
    )
    parser.add_argument(
        "--mock",
        action="store_true",
        help="Use the in-memory SimulatedMotor (no Bluetooth hardware)",
    )
    parser.add_argument(
        "--read-only",
        action="store_true",
        help="Stream status telemetry only; block every control command",
    )
    parser.add_argument(
        "--device",
        help="macOS/POSIX serial device, e.g. /dev/cu.iPilot-SerialPort",
    )
    parser.add_argument(
        "--mac",
        help="Linux/Jetson motor Bluetooth address (placeholder AA:BB:CC:DD:EE:FF)",
    )
    parser.add_argument(
        "--channel",
        type=int,
        default=None,
        help="Linux RFCOMM channel (SDP lookup, then channel 1, if omitted)",
    )
    parser.add_argument(
        "--max-steer-hold",
        type=float,
        default=8.0,
        help="Seconds before a held steer is released by the watchdog (default: 8)",
    )
    parser.add_argument(
        "--yes",
        action="store_true",
        help="Skip the live-control confirmation prompt",
    )
    parser.add_argument(
        "--once",
        action="store_true",
        help="Connect, print one status snapshot, and exit",
    )
    return parser


def _confirm_live_control(stdin: TextIO, stdout: TextIO) -> bool:
    stdout.write(
        "Live motor control can steer the boat and toggle the prop.\n"
        "Keep the physical remote and kill switch in hand.\n"
        "Type CONTROL to enable commands, or press Enter for read-only: "
    )
    stdout.flush()
    answer = stdin.readline()
    return answer.strip() == "CONTROL"


def _make_transport(args: argparse.Namespace, motor: SimulatedMotor | None) -> Transport:
    if args.mock:
        return MockTransport(motor or SimulatedMotor())
    return default_transport(
        mock=False,
        device=args.device,
        mac=args.mac,
        channel=args.channel,
    )


def run_cli(
    argv: list[str] | None = None,
    *,
    stdin: TextIO | None = None,
    stdout: TextIO | None = None,
    motor: SimulatedMotor | None = None,
) -> int:
    args = build_parser().parse_args(argv)
    stdin = stdin or sys.stdin
    stdout = stdout or sys.stdout

    read_only = bool(args.read_only)
    if not args.mock and not read_only and not args.yes:
        if stdin.isatty():
            if not _confirm_live_control(stdin, stdout):
                read_only = True
                stdout.write("Continuing in read-only mode.\n")
        else:
            stdout.write(
                "Live control requires --yes or an interactive CONTROL confirmation. "
                "Use --read-only for telemetry.\n"
            )
            return 2

    shared_motor = motor
    if args.mock and shared_motor is None:
        shared_motor = SimulatedMotor()

    def factory() -> Transport:
        return _make_transport(args, shared_motor)

    latest: list[MotorStatus] = []
    connection_notes: list[str] = []

    def on_status(status: MotorStatus) -> None:
        latest.clear()
        latest.append(status)

    def on_connection(connected: bool, reason: str) -> None:
        connection_notes.append(("connected" if connected else "disconnected") + f": {reason}")

    controller = IPilotController(
        factory,
        config=ControllerConfig(
            read_only=read_only,
            max_steer_hold_s=args.max_steer_hold,
        ),
        on_status=on_status,
        on_connection=on_connection,
    )

    try:
        stdout.write("Connecting...\n")
        stdout.flush()
        controller.connect()
        status = controller.wait_for_status(timeout=5.0)
    except (ControllerError, TransportError, OSError) as exc:
        stdout.write(f"Connect failed: {exc}\n")
        controller.disconnect()
        return 1

    version = controller.version
    if version is not None:
        stdout.write(
            f"Session ready. Controller FW {version.controller_firmware:.3f}, "
            f"remote FW {version.remote_firmware:.3f}.\n"
        )
    mode = "read-only" if read_only else "control"
    stdout.write(f"Mode: {mode}. Type help for commands, quit to exit.\n")
    stdout.write(format_status(status) + "\n")
    stdout.flush()

    if args.once:
        controller.disconnect()
        return 0

    stop_display = threading.Event()

    def display_loop() -> None:
        last_line = ""
        while not stop_display.is_set():
            snap = controller.latest_status()
            if snap is not None:
                line = format_status(snap)
                if line != last_line:
                    stdout.write(line + "\n")
                    stdout.flush()
                    last_line = line
            if connection_notes:
                note = connection_notes.pop(0)
                stdout.write(f"[{note}]\n")
                stdout.flush()
            time.sleep(0.2)

    printer = threading.Thread(target=display_loop, name="ipilot-cli-display", daemon=True)
    printer.start()

    try:
        while True:
            stdout.write("> ")
            stdout.flush()
            line = stdin.readline()
            if line == "":
                break
            if not _handle_command(controller, line.strip(), stdout, read_only):
                break
    except KeyboardInterrupt:
        stdout.write("\nInterrupted.\n")
    finally:
        stop_display.set()
        controller.disconnect()
        stdout.write("Disconnected.\n")
        stdout.flush()
    return 0


def _handle_command(
    controller: IPilotController,
    line: str,
    stdout: TextIO,
    read_only: bool,
) -> bool:
    if not line:
        return True
    parts = line.split()
    cmd = parts[0].lower()
    if cmd in {"quit", "q", "exit"}:
        return False
    if cmd in {"help", "?"}:
        stdout.write(HELP_TEXT + "\n")
        return True
    if cmd == "status":
        snap = controller.latest_status()
        stdout.write((format_status(snap) if snap else "no status yet") + "\n")
        return True
    if read_only:
        stdout.write("Read-only mode: control commands are blocked.\n")
        return True
    try:
        if cmd in {"left", "l"}:
            controller.steer_left()
        elif cmd in {"right", "r"}:
            controller.steer_right()
        elif cmd in {"release", "x", "stop"}:
            controller.steer_release()
        elif cmd in {"pulse-left", "pl"}:
            duration = float(parts[1]) if len(parts) > 1 else 0.4
            controller.steer_pulse("left", duration)
        elif cmd in {"pulse-right", "pr"}:
            duration = float(parts[1]) if len(parts) > 1 else 0.4
            controller.steer_pulse("right", duration)
        elif cmd in {"speed-up", "+", "up"}:
            controller.speed_up()
        elif cmd in {"speed-down", "-", "down"}:
            controller.speed_down()
        elif cmd in {"prop", "p"}:
            controller.toggle_prop()
        elif cmd in {"spotlock", "spot-lock", "s"}:
            controller.toggle_spot_lock()
        elif cmd in {"autopilot", "a"}:
            controller.toggle_autopilot()
        elif cmd in {"hsb", "h"}:
            controller.toggle_high_speed_bypass()
        elif cmd == "set-prop" and len(parts) == 2:
            controller.set_prop(parts[1].lower() in {"on", "1", "true"})
        elif cmd == "set-spotlock" and len(parts) == 2:
            controller.set_spot_lock(parts[1].lower() in {"on", "1", "true"})
        elif cmd == "set-autopilot" and len(parts) == 2:
            controller.set_autopilot(parts[1].lower() in {"on", "1", "true"})
        elif cmd == "set-hsb" and len(parts) == 2:
            controller.set_high_speed_bypass(parts[1].lower() in {"on", "1", "true"})
        else:
            stdout.write("Unknown command. Type help.\n")
            return True
        snap = controller.latest_status()
        if snap is not None:
            stdout.write(format_status(snap) + "\n")
    except (ControllerError, ReadOnlyError, ValueError) as exc:
        stdout.write(f"Command failed: {exc}\n")
    stdout.flush()
    return True


def main(argv: list[str] | None = None) -> None:
    raise SystemExit(run_cli(argv))


if __name__ == "__main__":
    main()
