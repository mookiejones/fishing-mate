"""Minn Kota i-Pilot Bluetooth Classic SPP controller."""

from fishing_mate.ipilot.controller import (
    ControllerConfig,
    ControllerError,
    IPilotController,
    ReadOnlyError,
    StaleStatusError,
)
from fishing_mate.ipilot.protocol import (
    MotorStatus,
    StatusRecord1,
    StatusRecord2,
    VersionInfo,
    compute_handshake_response,
)
from fishing_mate.ipilot.transport import (
    LinuxRfcommTransport,
    MacSerialTransport,
    MockTransport,
    SimulatedMotor,
    Transport,
)

__all__ = [
    "ControllerConfig",
    "ControllerError",
    "IPilotController",
    "LinuxRfcommTransport",
    "MacSerialTransport",
    "MockTransport",
    "MotorStatus",
    "ReadOnlyError",
    "SimulatedMotor",
    "StaleStatusError",
    "StatusRecord1",
    "StatusRecord2",
    "Transport",
    "VersionInfo",
    "compute_handshake_response",
]
