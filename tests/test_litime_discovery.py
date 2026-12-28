"""Discovery and selection with fake scanners. No radio, no real MACs."""

from __future__ import annotations

from dataclasses import replace
from pathlib import Path

import pytest

from fishing_mate.daemon.config import load_config
from fishing_mate.daemon.privacy import PLACEHOLDER_MAC
from fishing_mate.daemon.runtime import Runtime
from fishing_mate.litime.activity import ActivityDecision
from fishing_mate.litime.config import settings_from_config
from fishing_mate.litime.discovery import (
    load_cached_device,
    name_matches,
    read_discovery_status,
    save_cached_device,
    select_device,
)
from fishing_mate.litime.poller import BatteryPoller
from fishing_mate.litime.transport import MockBatteryTransport, ScanResult, SimulatedBattery

# Documentation placeholder only. Tests never use a real boat address.
ADDR_A = PLACEHOLDER_MAC
ADDR_B = "AA:BB:CC:DD:EE:00"
ADDR_C = "AA:BB:CC:DD:EE:01"


def _scan(name: str, address: str, rssi: int, password: bool = False) -> ScanResult:
    return ScanResult(name=name, address=address, rssi=rssi, password_required=password)


def test_name_pattern_matches_l_and_lt_prefixes() -> None:
    assert name_matches("L-36050BNN100-B02817")
    assert name_matches("LT-12V100")
    assert name_matches("iPhone") is False
    assert name_matches("") is False


def test_select_only_match() -> None:
    choice = select_device(
        [
            _scan("iPhone", ADDR_B, -40),
            _scan("L-36050BNN100-B02817", ADDR_A, -70),
        ]
    )
    assert choice is not None
    assert choice.reason == "only-match"
    assert choice.name == "L-36050BNN100-B02817"
    assert choice.address == ADDR_A


def test_select_preferred_prefix_when_several_match() -> None:
    choice = select_device(
        [
            _scan("L-OTHERPACK01-A00001", ADDR_B, -30),
            _scan("L-36050BNN100-B02817", ADDR_A, -80),
        ],
        preferred_prefix="L-36050BNN100-",
    )
    assert choice is not None
    assert choice.reason == "preferred-prefix"
    assert choice.name.startswith("L-36050BNN100-")
    assert choice.match_count == 2


def test_select_strongest_rssi_without_preferred_hit() -> None:
    choice = select_device(
        [
            _scan("LT-WEAK", ADDR_B, -90),
            _scan("L-STRONG", ADDR_C, -40),
        ],
        preferred_prefix="L-36050BNN100-",
    )
    assert choice is not None
    assert choice.reason == "strongest-rssi"
    assert choice.name == "L-STRONG"
    assert choice.rssi == -40


def test_select_none_when_no_match() -> None:
    assert select_device([_scan("headphones", ADDR_B, -20)]) is None


def test_live_env_overrides_mock_default(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("FISHING_MATE_LITIME_MODE", "live")
    settings = settings_from_config(load_config(tmp_path / "config.yaml"))
    assert settings.mock is False
    forced = settings_from_config(load_config(tmp_path / "config.yaml"), mock=True)
    assert forced.mock is True


def test_poller_discovers_caches_and_reuses_without_rescan(tmp_path: Path) -> None:
    settings = replace(
        settings_from_config(load_config(tmp_path / "config.yaml"), mock=False),
        mock=False,
    )
    scans = {"n": 0}

    def scanner(_timeout: float) -> list[ScanResult]:
        scans["n"] += 1
        return [_scan("L-36050BNN100-B02817", ADDR_A, -55)]

    battery = SimulatedBattery()
    poller = BatteryPoller(
        settings,
        transport=MockBatteryTransport(battery),
        activity=lambda: ActivityDecision(False, "idle", True),
        scanner=scanner,
    )
    status = poller.cycle()
    assert status is not None
    assert scans["n"] == 1
    cached = load_cached_device(tmp_path)
    assert cached is not None
    assert cached["name"] == "L-36050BNN100-B02817"
    assert poller.state.discovery_state == "connected"
    status = poller.cycle()
    assert status is not None
    assert scans["n"] == 1
    public = read_discovery_status(tmp_path)
    assert public["state"] == "connected"
    assert public["address"] == PLACEHOLDER_MAC


def test_poller_rescans_after_cache_unreachable(tmp_path: Path) -> None:
    settings = replace(
        settings_from_config(load_config(tmp_path / "config.yaml"), mock=False),
        cache_unreachable_s=0.0,
        mock=False,
    )
    scans = {"n": 0}

    def scanner(_timeout: float) -> list[ScanResult]:
        scans["n"] += 1
        return [_scan("L-36050BNN100-B02817", ADDR_A, -55)]

    battery = SimulatedBattery()
    transport = MockBatteryTransport(battery)
    poller = BatteryPoller(
        settings,
        transport=transport,
        activity=lambda: ActivityDecision(False, "idle", True),
        scanner=scanner,
    )
    assert poller.cycle() is not None
    assert scans["n"] == 1
    battery.fail_next = True
    assert poller.cycle() is None
    # cache_unreachable_s=0 expires immediately after a miss
    battery.fail_next = False
    assert poller.cycle() is not None
    assert scans["n"] == 2


def test_discovery_scan_defers_while_ipilot_busy(tmp_path: Path) -> None:
    settings = replace(
        settings_from_config(load_config(tmp_path / "config.yaml"), mock=False),
        mock=False,
    )
    scans = {"n": 0}

    def scanner(_timeout: float) -> list[ScanResult]:
        scans["n"] += 1
        return [_scan("L-36050BNN100-B02817", ADDR_A, -55)]

    poller = BatteryPoller(
        settings,
        transport=MockBatteryTransport(SimulatedBattery()),
        activity=lambda: ActivityDecision(True, "steer-held", True),
        scanner=scanner,
    )
    assert poller.cycle() is None
    assert scans["n"] == 0


def test_password_protected_discovery_state(tmp_path: Path) -> None:
    settings = replace(
        settings_from_config(load_config(tmp_path / "config.yaml"), mock=False),
        mock=False,
    )

    def scanner(_timeout: float) -> list[ScanResult]:
        return [_scan("L-36050BNN100-B02817", ADDR_A, -55, password=True)]

    poller = BatteryPoller(
        settings,
        transport=MockBatteryTransport(SimulatedBattery(password_required=True)),
        activity=lambda: ActivityDecision(False, "idle", True),
        scanner=scanner,
    )
    assert poller.cycle() is None
    assert poller.state.discovery_state == "password-protected"
    public = read_discovery_status(tmp_path)
    assert public["state"] == "password-protected"
    assert public["password_required"] is True


def test_daemon_snapshot_includes_scrubbed_litime_state(tmp_path: Path) -> None:
    config = load_config(tmp_path / "config.yaml")
    save_cached_device(
        tmp_path,
        select_device([_scan("L-36050BNN100-B02817", ADDR_A, -60)]),  # type: ignore[arg-type]
    )
    from fishing_mate.litime.discovery import write_discovery_status

    write_discovery_status(
        tmp_path,
        {
            "state": "found",
            "name": "L-36050BNN100-B02817",
            "address": ADDR_A,
            "password_required": False,
        },
    )
    rt = Runtime(config=config, mock=True, enable_signalk=False)
    try:
        litime = rt.snapshot()["litime"]
        assert litime["state"] == "found"
        assert litime["name"] == "L-36050BNN100-B02817"
        assert litime["address"] == PLACEHOLDER_MAC
    finally:
        rt.stop()
