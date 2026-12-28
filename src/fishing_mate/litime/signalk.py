"""Map decoded LiTime status onto Signal K ``electrical.batteries.bow.*``."""

from __future__ import annotations

from typing import Any

from fishing_mate.daemon.signalk import format_delta
from fishing_mate.litime.protocol import (
    BatteryStatus,
    amp_hours_to_joules,
    celsius_to_kelvin,
)

SOURCE_LABEL = "fishing-mate-litime"


def battery_values(
    status: BatteryStatus,
    *,
    nominal_voltage_v: float = 38.4,
    stale: bool = False,
) -> list[dict[str, Any]]:
    values: list[dict[str, Any]] = [
        {"path": "electrical.batteries.bow.voltage", "value": status.battery_voltage_v},
        {"path": "electrical.batteries.bow.current", "value": status.current_a},
        {
            "path": "electrical.batteries.bow.capacity.stateOfCharge",
            "value": max(0.0, min(1.0, status.soc_percent / 100.0)),
        },
        {
            "path": "electrical.batteries.bow.capacity.stateOfHealth",
            "value": max(0.0, min(1.0, status.soh_percent / 100.0)),
        },
        {
            "path": "electrical.batteries.bow.capacity.remaining",
            "value": amp_hours_to_joules(status.remaining_ah, nominal_voltage_v),
        },
        {
            "path": "electrical.batteries.bow.capacity.actual",
            "value": amp_hours_to_joules(status.full_ah, nominal_voltage_v),
        },
        {
            "path": "electrical.batteries.bow.capacity.nominal",
            "value": amp_hours_to_joules(status.nominal_ah, nominal_voltage_v),
        },
        {
            "path": "fishingMate.batteries.bow.capacity.remainingAh",
            "value": status.remaining_ah,
        },
        {
            "path": "fishingMate.batteries.bow.capacity.nominalAh",
            "value": status.nominal_ah,
        },
        {
            "path": "electrical.batteries.bow.capacity.dischargeCycles",
            "value": status.discharge_cycles,
        },
        {"path": "fishingMate.batteries.bow.frameLength", "value": status.frame_len},
        {"path": "fishingMate.batteries.bow.variant", "value": status.variant},
        {"path": "fishingMate.batteries.bow.stale", "value": stale},
        {
            "path": "electrical.batteries.bow.bms.dischargeEnabled",
            "value": status.discharge_enabled,
        },
        {
            "path": "electrical.batteries.bow.bms.protection",
            "value": list(status.protection_flags),
        },
        {"path": "electrical.batteries.bow.bms.fault", "value": status.fault_active},
    ]
    if status.cell_temperature_c is not None:
        values.append(
            {
                "path": "electrical.batteries.bow.temperature",
                "value": celsius_to_kelvin(status.cell_temperature_c),
            }
        )
    if status.mosfet_temperature_c is not None:
        values.append(
            {
                "path": "electrical.batteries.bow.temperature.mosfet",
                "value": celsius_to_kelvin(status.mosfet_temperature_c),
            }
        )
    for index, volts in enumerate(status.cell_voltages_v, start=1):
        if volts <= 0.0:
            continue
        values.append(
            {"path": f"electrical.batteries.bow.cells.{index}.voltage", "value": volts}
        )
    values.extend(_notification_values(status, stale=stale, unavailable=False))
    return values


def stale_values(*, unavailable: bool = False) -> list[dict[str, Any]]:
    state = "alarm" if unavailable else "warn"
    message = (
        "Bow LiTime battery data unavailable"
        if unavailable
        else "Bow LiTime battery data stale"
    )
    return [
        {"path": "fishingMate.batteries.bow.stale", "value": True},
        {"path": "fishingMate.batteries.bow.unavailable", "value": unavailable},
        {
            "path": "notifications.electrical.batteries.bow",
            "value": {"state": state, "method": ["visual"], "message": message},
        },
    ]


def _notification_values(
    status: BatteryStatus, *, stale: bool, unavailable: bool
) -> list[dict[str, Any]]:
    values: list[dict[str, Any]] = []
    if stale or unavailable:
        values.extend(stale_values(unavailable=unavailable))
    else:
        values.append({"path": "fishingMate.batteries.bow.unavailable", "value": False})
        values.append(
            {
                "path": "notifications.electrical.batteries.bow",
                "value": {"state": "normal", "method": [], "message": "Bow battery OK"},
            }
        )
    if status.protection_flags:
        values.append(
            {
                "path": "notifications.electrical.batteries.bow.protection",
                "value": {
                    "state": "alarm",
                    "method": ["visual"],
                    "message": "Protection: " + ", ".join(status.protection_flags),
                },
            }
        )
    if status.alarm_active:
        values.append(
            {
                "path": "notifications.electrical.batteries.bow.alarm",
                "value": {
                    "state": "warn",
                    "method": ["visual"],
                    "message": f"BMS alarm mask 0x{status.alarm_status:08x}",
                },
            }
        )
    if status.fault_active:
        values.append(
            {
                "path": "notifications.electrical.batteries.bow.fault",
                "value": {
                    "state": "alarm",
                    "method": ["visual"],
                    "message": f"BMS fault mask 0x{status.fault_status:08x}",
                },
            }
        )
    if not status.discharge_enabled:
        values.append(
            {
                "path": "notifications.electrical.batteries.bow.discharge",
                "value": {
                    "state": "alarm",
                    "method": ["visual"],
                    "message": "Discharge MOSFET reported disabled",
                },
            }
        )
    return values


def battery_delta(
    status: BatteryStatus,
    *,
    nominal_voltage_v: float = 38.4,
    stale: bool = False,
) -> dict[str, Any]:
    return format_delta(
        battery_values(status, nominal_voltage_v=nominal_voltage_v, stale=stale),
        source_label=SOURCE_LABEL,
    )


def stale_delta(*, unavailable: bool = False) -> dict[str, Any]:
    return format_delta(stale_values(unavailable=unavailable), source_label=SOURCE_LABEL)


def discovery_delta(state: str, *, name: str | None = None) -> dict[str, Any]:
    notify_state = {
        "searching": "alert",
        "found": "normal",
        "connected": "normal",
        "stale": "warn",
        "password-protected": "alarm",
    }.get(state, "alert")
    label = name or "bow battery"
    message = {
        "searching": "Searching for the bow LiTime battery",
        "found": f"Found {label}",
        "connected": f"Reading {label}",
        "stale": "Bow LiTime battery data stale",
        "password-protected": "Bow LiTime battery requires a connection password",
    }.get(state, state)
    return format_delta(
        [
            {"path": "fishingMate.batteries.bow.discovery.state", "value": state},
            {"path": "fishingMate.batteries.bow.discovery.name", "value": name},
            {
                "path": "notifications.electrical.batteries.bow.discovery",
                "value": {
                    "state": notify_state,
                    "method": ["visual"] if notify_state != "normal" else [],
                    "message": message,
                },
            },
        ],
        source_label=SOURCE_LABEL,
    )
