"""CLI for a one-shot LiTime scan/read and the long-running monitor service."""

from __future__ import annotations

import argparse
import sys
from typing import TextIO

from fishing_mate.daemon.config import load_config
from fishing_mate.daemon.signalk import SignalKBridge
from fishing_mate.litime.config import settings_from_config
from fishing_mate.litime.poller import BatteryPoller, default_transport
from fishing_mate.litime.protocol import (
    BatteryStatus,
    FrameError,
    PasswordRequiredError,
    ReadOnlyError,
)
from fishing_mate.litime.transport import TransportError, redact_scan_line


def format_status(status: BatteryStatus) -> str:
    cells = " ".join(f"{v:.3f}" for v in status.live_cells_v)
    temps = " ".join(f"{t:.1f}" for t in status.temperatures_c if t != 0.0)
    protect = ",".join(status.protection_flags) if status.protection_flags else "none"
    return "\n".join(
        [
            f"frame_len={status.frame_len} variant={status.variant}",
            f"voltage={status.battery_voltage_v:.3f} V  output={status.output_voltage_v:.3f} V",
            f"current={status.current_a:.3f} A  soc={status.soc_percent:.0f}%  soh={status.soh_percent:.0f}%",
            f"remaining={status.remaining_ah:.2f} Ah  full={status.full_ah:.2f} Ah  nominal={status.nominal_ah:.2f} Ah",
            f"cells ({len(status.live_cells_v)} live): {cells}",
            f"temps_C: {temps or 'n/a'}",
            f"cycles={status.discharge_cycles}  discharge_enabled={status.discharge_enabled}",
            f"protection={protect}  alarm={status.alarm_active}  fault={status.fault_active}",
        ]
    )


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="fishing-mate-litime",
        description=(
            "Read-only LiTime bow battery BLE monitor. "
            "Sends only allowlisted status queries. Never writes MOSFET, "
            "shutdown, heating, OTA, or password commands."
        ),
    )
    parser.add_argument(
        "command",
        nargs="?",
        default="read",
        choices=("scan", "read", "serve"),
        help="scan advertisements, one-shot read, or run the poller service",
    )
    parser.add_argument("--mock", action="store_true", help="Use the simulated 36V pack")
    parser.add_argument("--live", action="store_true", help="Force a live BLE read")
    parser.add_argument("--config", help="Path to local-config/config.yaml")
    parser.add_argument("--name", help="BLE advertised name (overrides config)")
    parser.add_argument("--address", help="BLE address AA:BB:CC:DD:EE:FF (overrides config)")
    parser.add_argument("--adapter", help="HCI adapter, default hci0")
    parser.add_argument("--no-signalk", action="store_true", help="Do not publish Signal K")
    parser.add_argument(
        "--show-address",
        action="store_true",
        help="Print the live BLE address on this terminal (never written to the repo)",
    )
    return parser


def run_cli(
    argv: list[str] | None = None,
    *,
    stdout: TextIO | None = None,
    stderr: TextIO | None = None,
) -> int:
    args = build_parser().parse_args(argv)
    out = stdout or sys.stdout
    err = stderr or sys.stderr
    config = load_config() if not args.config else load_config(__import__("pathlib").Path(args.config))
    mock: bool | None
    if args.mock:
        mock = True
    elif args.live:
        mock = False
    else:
        mock = None
    settings = settings_from_config(config, mock=mock)
    if args.name:
        settings = _replace(settings, name=args.name)
    if args.address:
        settings = _replace(settings, address=args.address)
    if args.adapter:
        settings = _replace(settings, adapter=args.adapter)
    if args.no_signalk:
        settings = _replace(settings, signalk_enabled=False)

    transport = default_transport(settings)
    try:
        if args.command == "scan":
            return _scan(transport, out, show_address=args.show_address)
        if args.command == "read":
            return _read(settings, transport, out, err)
        return _serve(settings, transport, out, err)
    except (ReadOnlyError, PasswordRequiredError, TransportError, FrameError) as exc:
        err.write(f"{exc}\n")
        return 2
    finally:
        if args.command != "serve":
            transport.close()


def _scan(transport, out: TextIO, *, show_address: bool) -> int:
    results = transport.scan()
    if not results:
        out.write("no BLE advertisements found\n")
        return 1
    out.write(f"found {len(results)} advertisement(s)\n")
    for item in results:
        line = redact_scan_line(item)
        if show_address:
            line = line.replace("AA:BB:CC:DD:EE:FF", item.address)
        out.write(line + "\n")
    return 0


def _read(settings, transport, out: TextIO, err: TextIO) -> int:
    poller = BatteryPoller(settings, transport=transport, signalk=None)
    try:
        status = poller.read_once()
    except PasswordRequiredError as exc:
        err.write(f"{exc}\n")
        return 3
    out.write(format_status(status) + "\n")
    return 0


def _serve(settings, transport, out: TextIO, err: TextIO) -> int:
    del err
    signalk = None
    if settings.signalk_enabled:
        signalk = SignalKBridge(
            url="ws://127.0.0.1:3000/signalk/v1/stream",
            udp_host=settings.signalk_udp_host,
            udp_port=settings.signalk_udp_port,
            enabled=True,
        )
        signalk.start()
    poller = BatteryPoller(settings, transport=transport, signalk=signalk)
    mode = "mock" if settings.mock else "live"
    out.write(
        f"LiTime monitor starting ({mode}, interval={settings.poll_interval_s:.0f}s, "
        f"adapter={settings.adapter})\n"
    )
    out.flush()
    try:
        poller.run_forever()
    except KeyboardInterrupt:
        out.write("LiTime monitor stopped\n")
    finally:
        if signalk is not None:
            signalk.stop()
        transport.close()
    return 0


def _replace(settings, **changes):
    from dataclasses import replace

    if "address" in changes and changes["address"]:
        from fishing_mate.daemon.config import validate_mac

        changes["address"] = validate_mac(str(changes["address"]))
    return replace(settings, **changes)


def main(argv: list[str] | None = None) -> None:
    raise SystemExit(run_cli(argv))
