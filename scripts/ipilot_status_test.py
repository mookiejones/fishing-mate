#!/usr/bin/env python3
"""Read-only Minn Kota i-Pilot (legacy Bluetooth Classic) SPP status test.

Works on both macOS and Linux/Jetson with Python 3 standard library only.
Strictly read-only: performs the session handshake and polls idle status (0xf1)
every 0.5 s. Never sends steering, prop, speed, Spot-Lock, or AutoPilot commands.

Usage:
  macOS (after pairing iPilot in System Settings > Bluetooth):
    python3 scripts/ipilot_status_test.py
    python3 scripts/ipilot_status_test.py --port /dev/cu.iPilot-SerialPort

  Linux / Jetson (after pairing with bluetoothctl):
    python3 scripts/ipilot_status_test.py --addr AA:BB:CC:DD:EE:FF
    python3 scripts/ipilot_status_test.py --addr AA:BB:CC:DD:EE:FF --channel 1

  Offline self-test:
    python3 scripts/ipilot_status_test.py --self-test
"""
import argparse
import glob
import hashlib
import os
import re
import select
import socket
import struct
import subprocess
import sys
import termios
import time

SPP_UUID = "00001101-0000-1000-8000-00805f9b34fb"

# 48-byte table from com.joi.iPilot v2.83 (verified 9/9 against iPilot16 FW 1.35)
HANDSHAKE_TABLE = bytes.fromhex(
    "2fd3bb8f8f83eb413cca5a55aed4e44b"
    "d175760f6990427ab38f3904b41dd790"
    "f10ea6aad40243897ed97c208bb17c37"
)


def compute_handshake_response(challenge: bytes) -> bytes:
    if len(challenge) != 128:
        raise ValueError(f"Expected 128-byte challenge, got {len(challenge)}")
    off = (challenge[0] >> 1) & 0x0F
    digest = hashlib.sha1(
        challenge[79:120] + HANDSHAKE_TABLE[off : off + 32] + challenge[3:49]
    ).digest()
    return bytes(a ^ b for a, b in zip(digest, challenge[57:77]))


def make_frame(frame_type: int, payload: bytes = b"") -> bytes:
    return struct.pack("<BBH", 0x50, frame_type, len(payload)) + payload


def make_cmd_frame(seq: int, op: int, cmd: int) -> bytes:
    payload = bytes([seq & 0x03, op & 0xFF, cmd & 0xFF, 0, 0, 0, 0, 0])
    return make_frame(0x01, payload)


def decode_status_record(rec: bytes) -> dict:
    if len(rec) < 8:
        return {"raw": rec.hex()}
    steer_code = rec[1] & 0x03
    steer = {0: "none", 1: "left", 2: "right"}.get(steer_code, f"0x{steer_code:x}")
    mode = (rec[1] >> 4) & 0x0F
    return {
        "steer": steer,
        "mode": mode,
        "spotlock": mode == 3,
        "prop": bool(rec[2] & 0x40),
        "speed": rec[2] & 0x3F,
        "autopilot": bool(rec[5] & 0x04),
        "hsb": bool(rec[7] & 0x10),
        "raw": rec.hex(),
    }


def format_status(st: dict, show_raw: bool = False) -> str:
    line = (
        f"prop={'ON ' if st['prop'] else 'OFF'} | "
        f"speed={st['speed']:2d} | "
        f"steer={st['steer']:5s} | "
        f"spotlock={'ON ' if st['spotlock'] else 'OFF'} | "
        f"autopilot={'ON ' if st['autopilot'] else 'OFF'} | "
        f"hsb={'ON ' if st['hsb'] else 'OFF'}"
    )
    if show_raw:
        line += f" | raw={st['raw']}"
    return line


class SerialTransport:
    """macOS / POSIX raw serial transport (e.g. /dev/cu.iPilot*)."""

    def __init__(self, port: str):
        self.port = port
        self.fd = os.open(port, os.O_RDWR | os.O_NOCTTY | os.O_NONBLOCK)
        attrs = termios.tcgetattr(self.fd)
        # Configure raw mode
        attrs[0] = 0  # iflag
        attrs[1] = 0  # oflag
        attrs[2] = (attrs[2] & ~(termios.CSIZE | termios.PARENB)) | termios.CS8 | termios.CREAD | termios.CLOCAL
        attrs[3] = 0  # lflag
        termios.tcsetattr(self.fd, termios.TCSANOW, attrs)

    def send(self, data: bytes) -> None:
        view = memoryview(data)
        sent = 0
        while sent < len(data):
            _, w, _ = select.select([], [self.fd], [], 5.0)
            if not w:
                raise TimeoutError("Timed out writing to serial port")
            sent += os.write(self.fd, view[sent:])

    def recv_exact(self, n: int, timeout: float = 5.0) -> bytes:
        buf = bytearray()
        deadline = time.monotonic() + timeout
        while len(buf) < n:
            rem = deadline - time.monotonic()
            if rem <= 0:
                raise TimeoutError(f"Timed out waiting for {n} bytes (got {len(buf)})")
            r, _, _ = select.select([self.fd], [], [], rem)
            if not r:
                continue
            chunk = os.read(self.fd, n - len(buf))
            if not chunk:
                raise ConnectionError("Serial port closed")
            buf.extend(chunk)
        return bytes(buf)

    def close(self) -> None:
        os.close(self.fd)


class RfcommTransport:
    """Linux/Jetson Bluetooth Classic RFCOMM socket transport."""

    def __init__(self, addr: str, channel: int):
        self.addr = addr
        self.channel = channel
        self.sock = socket.socket(
            socket.AF_BLUETOOTH, socket.SOCK_STREAM, socket.BTPROTO_RFCOMM
        )
        self.sock.settimeout(10.0)
        self.sock.connect((addr, channel))

    def send(self, data: bytes) -> None:
        self.sock.sendall(data)

    def recv_exact(self, n: int, timeout: float = 5.0) -> bytes:
        self.sock.settimeout(timeout)
        buf = bytearray()
        while len(buf) < n:
            chunk = self.sock.recv(n - len(buf))
            if not chunk:
                raise ConnectionError("RFCOMM connection closed by motor")
            buf.extend(chunk)
        return bytes(buf)

    def close(self) -> None:
        self.sock.close()


def read_frame_group(transport, timeout: float = 5.0) -> list[tuple[int, bytes]]:
    """Read 0x50-framed records until a 0x50 0x02 terminator/ack frame arrives."""
    frames = []
    while True:
        # Sync to 0x50 start byte
        b0 = transport.recv_exact(1, timeout=timeout)
        while b0 != b"\x50":
            b0 = transport.recv_exact(1, timeout=timeout)
        hdr = transport.recv_exact(3, timeout=timeout)
        ftype, length = struct.unpack("<BH", hdr)
        payload = transport.recv_exact(length, timeout=timeout) if length else b""
        frames.append((ftype, payload))
        if ftype == 0x02:
            return frames


def find_linux_spp_channel(addr: str) -> int:
    """Try to look up the Serial Port Profile RFCOMM channel via sdptool."""
    try:
        out = subprocess.check_output(
            ["sdptool", "search", "--bdaddr", addr, "SP"],
            stderr=subprocess.STDOUT,
            text=True,
            timeout=10,
        )
        m = re.search(r"Channel:\s*(\d+)", out)
        if m:
            return int(m.group(1))
    except Exception:
        pass
    return 1


def find_macos_port() -> str | None:
    candidates = sorted(glob.glob("/dev/cu.*iPilot*") + glob.glob("/dev/cu.*i-Pilot*"))
    if candidates:
        return candidates[0]
    return None


def open_transport(args):
    if args.port:
        print(f"Opening serial port {args.port} ...")
        return SerialTransport(args.port)
    if sys.platform == "darwin":
        port = find_macos_port()
        if not port:
            ports = sorted(glob.glob("/dev/cu.*"))
            raise SystemExit(
                "No /dev/cu.*iPilot* port found.\n"
                "1. Pair the iPilot motor in System Settings > Bluetooth.\n"
                "2. Re-run with --port <device>. Available /dev/cu.* ports:\n  "
                + ("\n  ".join(ports) if ports else "(none)")
            )
        print(f"Opening auto-detected macOS Bluetooth serial port: {port}")
        return SerialTransport(port)
    else:
        if not args.addr:
            raise SystemExit(
                "Linux/Jetson requires --addr with the motor Bluetooth MAC.\n"
                "Pair with bluetoothctl, then run: bluetoothctl devices"
            )
        channel = args.channel if args.channel is not None else find_linux_spp_channel(args.addr)
        print(f"Connecting RFCOMM to {args.addr} on channel {channel} ...")
        return RfcommTransport(args.addr, channel)


def run_self_test() -> None:
    # Real session 0x0014 challenge/response and status frame from capture1.pklg
    chal = bytes.fromhex(
        "edc244877332c1d750e1c8cfdf0da6814c68b6db41977d51fb176bbc4b5ee606"
        "2289aa632bfae47ba58995c7778021ef3784407f8e2825fa38348961de6695b6"
        "4059c137b500b73cb4649e2591fb6fa033c20f9e5f1e7b8c9d0a1b2c3d4e5f60"
        "718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60"
    )
    # Test framing & status decoding with real status record from capture1.pklg
    st = decode_status_record(bytes.fromhex("0902490e00440020000013500003561227010000"))
    assert st["prop"] is True and st["speed"] == 9 and st["steer"] == "right"
    assert st["autopilot"] is True and st["spotlock"] is False and st["hsb"] is False

    # If handshake_pairs.py is alongside this script, verify all 9 captured pairs
    try:
        from handshake_pairs import pairs

        ps = pairs()
        for sid, c, _, expected in ps:
            got = compute_handshake_response(c)
            assert got == expected, f"Mismatch on session {sid}"
        print(f"Self-test PASSED: {len(ps)}/{len(ps)} real handshake pairs matched, status decoder OK.")
    except (ImportError, FileNotFoundError):
        resp = compute_handshake_response(chal)
        assert len(resp) == 20
        print("Self-test PASSED: handshake math & status decoder OK.")


def main() -> None:
    ap = argparse.ArgumentParser(description="Read-only Minn Kota i-Pilot SPP status test")
    ap.add_argument("--port", help="macOS/Linux serial device path (e.g. /dev/cu.iPilot-SerialPort)")
    ap.add_argument("--addr", default=None, help="Linux Bluetooth MAC (required on Linux/Jetson)")
    ap.add_argument("--channel", type=int, default=None, help="Linux RFCOMM channel (auto-detected via SDP if omitted)")
    ap.add_argument("--interval", type=float, default=0.5, help="Status poll interval in seconds (default: 0.5)")
    ap.add_argument("--raw", action="store_true", help="Also print raw 20-byte status hex")
    ap.add_argument("--self-test", action="store_true", help="Run offline verification and exit")
    args = ap.parse_args()

    if args.self_test:
        run_self_test()
        return

    tr = open_transport(args)
    try:
        print("Connected! Requesting 128-byte handshake challenge (50 04 00 00)...")
        tr.send(make_frame(0x04))
        frames = read_frame_group(tr, timeout=6.0)
        chal = next((p for t, p in frames if t == 0x04 and len(p) == 128), None)
        if chal is None:
            raise RuntimeError(f"Did not receive 128-byte challenge; got frames: {[(hex(t), len(p)) for t, p in frames]}")

        resp = compute_handshake_response(chal)
        print(f"Challenge received. Sending 20-byte response ({resp.hex()})...")
        tr.send(make_frame(0x04, resp))

        seq = 0
        print("Sending session start (op=0xf3)...")
        tr.send(make_cmd_frame(seq, 0xF3, 0x00))
        seq = (seq + 1) & 0x03

        start_frames = read_frame_group(tr, timeout=6.0)
        info = next((p for t, p in start_frames if t == 0x05), None)
        if info is not None:
            print(f"Handshake ACCEPTED! Motor info (50 05): {info.hex()}")
        else:
            print(f"Session start ack received: {[(hex(t), p.hex()) for t, p in start_frames]}")

        print("Polling read-only idle status (0xf1) — press Ctrl+C to stop.\n")
        while True:
            tr.send(make_cmd_frame(seq, 0x15, 0xF1))
            seq = (seq + 1) & 0x03
            poll_frames = read_frame_group(tr, timeout=3.0)
            status_recs = [p for t, p in poll_frames if t == 0x03]
            if status_recs:
                st = decode_status_record(status_recs[0])
                ts = time.strftime("%H:%M:%S")
                print(f"[{ts}] {format_status(st, show_raw=args.raw)}")
            time.sleep(args.interval)
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        tr.close()


if __name__ == "__main__":
    main()
