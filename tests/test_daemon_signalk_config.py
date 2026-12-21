"""Signal K delta formatting and untracked local config persistence."""

from __future__ import annotations

from pathlib import Path

from fishing_mate.daemon.config import default_config_dict, load_config, save_config
from fishing_mate.daemon.privacy import PLACEHOLDER_MAC, scrub_macs, scrub_value
from fishing_mate.daemon.runtime import Runtime
from fishing_mate.daemon.signalk import boat_telemetry_delta, format_delta


def test_format_delta_has_signalk_shape() -> None:
    delta = format_delta([{"path": "navigation.speedOverGround", "value": 1.2}])
    assert delta["context"] == "vessels.self"
    assert delta["updates"][0]["values"][0]["path"] == "navigation.speedOverGround"
    assert "timestamp" in delta["updates"][0]


def test_boat_telemetry_delta_maps_pose_motor_and_pole() -> None:
    state = {
        "armed": False,
        "boat": {
            "lat": 27.76,
            "lon": -82.63,
            "heading_deg": 90.0,
            "cog_deg": 95.0,
            "sog_mps": 0.4,
            "depth_m": 1.3,
        },
        "motor": {
            "prop_on": True,
            "speed": 2.5,
            "spot_lock": False,
            "autopilot_on": True,
            "heading_deg": 90.0,
        },
        "power_pole": {"angle_deg": 90.0, "state": "deployed"},
        "environment": {
            "wind_speed_mps": 3.0,
            "wind_from_deg": 45.0,
            "current_speed_mps": 0.2,
            "current_to_deg": 180.0,
        },
    }
    delta = boat_telemetry_delta(state)
    paths = {item["path"]: item["value"] for item in delta["updates"][0]["values"]}
    assert paths["propulsion.trolling.state"] == "started"
    assert paths["fishingMate.powerPole.state"] == "deployed"
    assert paths["navigation.position"]["latitude"] == 27.76
    assert paths["fishingMate.control.armed"] is False
    assert abs(paths["navigation.headingTrue"] - 1.5708) < 0.01


def test_local_config_defaults_to_mock_and_persists(tmp_path: Path) -> None:
    path = tmp_path / "config.yaml"
    config = load_config(path)
    assert config.mock is True
    assert config.data["mode"] == "mock"
    assert config.data["mac"] is None
    config.data["signalk"]["url"] = "ws://127.0.0.1:3000/signalk/v1/stream"
    config.data["power_pole"]["stowed_max_deg"] = 12.0
    config.data["cameras"][0]["url"] = "synthetic://port-environment"
    save_config(config)
    assert path.exists()
    loaded = load_config(path)
    assert loaded.data["power_pole"]["stowed_max_deg"] == 12.0
    assert loaded.data["signalk"]["url"].startswith("ws://")
    text = path.read_text(encoding="utf-8")
    assert "AA:BB:CC:DD:EE:FF" not in text or loaded.data.get("mac") in {None, ""}


def test_runtime_config_update_writes_untracked_file(tmp_path: Path) -> None:
    path = tmp_path / "config.yaml"
    config = load_config(path)
    rt = Runtime(config=config, mock=True, enable_signalk=False)
    rt.update_config(
        {
            "mode": "mock",
            "signalk": {"url": "ws://signalk.local:3000/signalk/v1/stream"},
            "power_pole": {
                "pivot": {"x": 0.3, "y": 0.7},
                "stowed_max_deg": 10.0,
                "deployed_min_deg": 75.0,
            },
        }
    )
    assert path.exists()
    reloaded = load_config(path)
    assert reloaded.data["signalk"]["url"] == "ws://signalk.local:3000/signalk/v1/stream"
    assert reloaded.data["power_pole"]["pivot"]["x"] == 0.3
    assert reloaded.data["power_pole"]["deployed_min_deg"] == 75.0


def test_mac_scrubbing_replaces_addresses() -> None:
    raw = "motor AA:BB:CC:DD:EE:FF and 11:22:33:44:55:66"
    scrubbed = scrub_macs(raw)
    assert "11:22:33:44:55:66" not in scrubbed
    assert scrubbed.count(PLACEHOLDER_MAC) == 2
    payload = scrub_value({"mac": "11:22:33:44:55:66", "password": "secret"})
    assert payload["mac"] == PLACEHOLDER_MAC
    assert payload["password"] == "***"


def test_default_config_has_camera_roles() -> None:
    data = default_config_dict()
    roles = {cam["role"] for cam in data["cameras"]}
    assert "port-environment" in roles
    assert "poling-platform" in roles
    assert data["timeouts"]["link_watchdog_s"] == 1.25
