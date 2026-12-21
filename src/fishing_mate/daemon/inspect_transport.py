"""Transport wrapper that streams two-way i-Pilot frames to the inspector."""

from __future__ import annotations

from fishing_mate.daemon.inspector import InspectorBus
from fishing_mate.ipilot.protocol import FrameDecoder, FrameType, parse_command_payload
from fishing_mate.ipilot.transport import Transport


def _describe_frame(frame_type: int, payload: bytes) -> str:
    if frame_type == FrameType.COMMAND and len(payload) == 8:
        seq, op, cmd = parse_command_payload(payload)
        return f"CMD seq={seq} op=0x{op:02X} cmd=0x{cmd:02X}"
    if frame_type == FrameType.END_OF_MESSAGE and payload:
        return f"ACK seq=0x{payload[0]:02X}"
    if frame_type == FrameType.STATUS:
        return f"STATUS {len(payload)}B"
    if frame_type == FrameType.HANDSHAKE:
        return f"HANDSHAKE {len(payload)}B"
    if frame_type == FrameType.VERSION:
        return f"VERSION {len(payload)}B"
    return f"type=0x{frame_type:02X} {len(payload)}B"


class InspectingTransport:
    """Delegate to an inner transport while decoding frames for the UI."""

    def __init__(self, inner: Transport, bus: InspectorBus) -> None:
        self._inner = inner
        self._bus = bus
        self._tx = FrameDecoder()
        self._rx = FrameDecoder()

    def open(self) -> None:
        self._tx.reset()
        self._rx.reset()
        self._inner.open()
        self._bus.emit("ipilot", direction="link", decoded="open", hex="")

    def send(self, data: bytes) -> None:
        self._emit_bytes("tx", data, self._tx)
        self._inner.send(data)

    def recv_exact(self, n: int, timeout: float) -> bytes:
        data = self._inner.recv_exact(n, timeout)
        self._emit_bytes("rx", data, self._rx)
        return data

    def close(self) -> None:
        try:
            self._inner.close()
        finally:
            self._bus.emit("ipilot", direction="link", decoded="close", hex="")

    @property
    def connected(self) -> bool:
        return self._inner.connected

    def _emit_bytes(self, direction: str, data: bytes, decoder: FrameDecoder) -> None:
        try:
            frames = decoder.feed(data)
        except Exception:
            self._bus.emit(
                "ipilot",
                direction=direction,
                decoded="decode-error",
                hex=data.hex(),
            )
            return
        if not frames:
            self._bus.emit(
                "ipilot",
                direction=direction,
                decoded="partial",
                hex=data.hex(),
            )
            return
        for frame in frames:
            raw = bytes([0x50, frame.type, len(frame.payload) & 0xFF, (len(frame.payload) >> 8) & 0xFF]) + frame.payload
            self._bus.emit(
                "ipilot",
                direction=direction,
                frame_type=frame.type,
                decoded=_describe_frame(frame.type, frame.payload),
                hex=raw.hex(),
            )
