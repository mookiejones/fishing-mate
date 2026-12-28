"""Daemon runtime: passive boot, gated actuation, sim physics, Signal K."""

from __future__ import annotations

import math
import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

from fishing_mate.daemon.config import LocalConfig, load_config, save_config, validate_mac
from fishing_mate.daemon.flight_recorder import FlightRecorder
from fishing_mate.daemon.inspect_transport import InspectingTransport
from fishing_mate.daemon.inspector import InspectorBus
from fishing_mate.daemon.physics import MotorForces, PhysicsEngine
from fishing_mate.daemon.signalk import SignalKBridge, boat_telemetry_delta
from fishing_mate.daemon.telemetry import LiveTelemetry, mock_freshness
from fishing_mate.ipilot.controller import (
    ControllerConfig,
    ControllerError,
    IPilotController,
    ReadOnlyError,
    StaleStatusError,
)
from fishing_mate.ipilot.protocol import Cmd, MotorStatus, Op, SteerDirection
from fishing_mate.ipilot.transport import (
    MockTransport,
    SimulatedMotor,
    Transport,
    default_transport,
)

StateListener = Callable[[dict[str, Any]], None]


class SafetyError(RuntimeError):
    """Raised when a command is rejected by the safety gate."""


class Runtime:
    """Owns the motor session, safety state, simulator, and telemetry bridges."""

    def __init__(
        self,
        config: LocalConfig | None = None,
        *,
        mock: bool | None = None,
        enable_signalk: bool | None = None,
        physics_hz: float = 20.0,
        transport_factory: Callable[[], Transport] | None = None,
    ) -> None:
        self.config = config or load_config()
        if mock is None:
            mock = self.config.mock
        self.mock = bool(mock)
        self.physics_hz = physics_hz
        self.bus = InspectorBus()
        self.physics = PhysicsEngine()
        sim_cfg = self.config.data.get("sim") or {}
        self.physics.boat.origin_lat = float(sim_cfg.get("origin_lat") or 27.76)
        self.physics.boat.origin_lon = float(sim_cfg.get("origin_lon") or -82.63)
        self.physics.boat.depth_m = float(sim_cfg.get("depth_m") or 1.4)
        pole_cfg = self.config.data.get("power_pole") or {}
        self.physics.power_pole.stowed_max_deg = float(pole_cfg.get("stowed_max_deg") or 15.0)
        self.physics.power_pole.deployed_min_deg = float(pole_cfg.get("deployed_min_deg") or 70.0)
        self.physics.power_pole.travel_s = float(pole_cfg.get("travel_s") or 3.0)

        recorder_dir = Path(self.config.path.parent) / str(
            (self.config.data.get("recorder") or {}).get("directory") or "flight-logs"
        )
        self.recorder = FlightRecorder(recorder_dir)

        sk = self.config.data.get("signalk") or {}
        sk_enabled = bool(sk.get("enabled", True) if enable_signalk is None else enable_signalk)
        self.signalk = SignalKBridge(
            url=str(sk.get("url") or "ws://127.0.0.1:3000/signalk/v1/stream"),
            udp_host=str(sk.get("udp_host") or "127.0.0.1"),
            udp_port=int(sk.get("udp_port") or 8375),
            enabled=sk_enabled,
            on_delta=self._on_signalk_delta,
        )

        self.motor_sim: SimulatedMotor | None = SimulatedMotor() if self.mock else None
        self._injected_transport_factory = transport_factory
        self.live = LiveTelemetry()
        self.controller: IPilotController | None = None
        self.armed = False
        self.estop_latched = False
        self.remote_override = False
        self.soft_lock_override = bool(
            (self.config.data.get("interlock") or {}).get("soft_lock_override")
        )
        self.last_reason = "boot-passive"
        self._steer_dir: str | None = None
        self._last_heartbeat = 0.0
        self._own_steer_until = 0.0
        self._lock = threading.RLock()
        self._stop = threading.Event()
        self._physics_thread: threading.Thread | None = None
        self._watch_thread: threading.Thread | None = None
        self._state_listeners: list[StateListener] = []
        self._started = False

    # ------------------------------------------------------------------
    # Lifecycle
    # ------------------------------------------------------------------

    def start(self) -> None:
        with self._lock:
            if self._started:
                return
            self._stop.clear()
            self.armed = False
            self.estop_latched = False
            self.remote_override = False
            self.last_reason = "boot-passive"
        timeouts = self.config.data.get("timeouts") or {}
        controller_config = ControllerConfig(
            poll_interval_s=float(timeouts.get("poll_interval_s") or 0.5),
            link_watchdog_s=float(timeouts.get("link_watchdog_s") or 1.25),
            reconnect_wait_s=float(timeouts.get("reconnect_wait_s") or 1.7),
            max_steer_hold_s=float(timeouts.get("max_steer_hold_s") or 8.0),
            read_only=False,
            auto_reconnect=True,
        )
        self.controller = IPilotController(
            self._transport_factory,
            config=controller_config,
            on_status=self._on_motor_status,
            on_connection=self._on_connection,
        )
        self.controller.connect()
        self.controller.wait_for_status(timeout=4.0)
        self.signalk.start()
        if (self.config.data.get("recorder") or {}).get("enabled"):
            self.recorder.start()
        self._physics_thread = threading.Thread(
            target=self._physics_loop, name="sim-physics", daemon=True
        )
        self._watch_thread = threading.Thread(
            target=self._safety_loop, name="safety-watch", daemon=True
        )
        self._physics_thread.start()
        self._watch_thread.start()
        self._started = True
        self.bus.emit("event", name="boot", detail="passive/read-only telemetry")
        self.recorder.record({"type": "event", "name": "boot", "armed": False})

    def stop(self) -> None:
        self._stop.set()
        try:
            self.disarm("shutdown")
        except Exception:
            pass
        if self.controller is not None:
            try:
                self.controller.disconnect()
            except Exception:
                pass
        self.signalk.stop()
        self.recorder.stop()
        for thread in (self._physics_thread, self._watch_thread):
            if thread is not None and thread.is_alive():
                thread.join(timeout=1.5)
        self._started = False

    def subscribe_state(self, listener: StateListener) -> None:
        self._state_listeners.append(listener)

    def unsubscribe_state(self, listener: StateListener) -> None:
        if listener in self._state_listeners:
            self._state_listeners.remove(listener)

    # ------------------------------------------------------------------
    # Safety / control
    # ------------------------------------------------------------------

    def arm(self) -> dict[str, Any]:
        with self._lock:
            if self.estop_latched:
                raise SafetyError("E-Stop is latched; clear it before arming")
            if self.controller is None or not self.controller.connected:
                raise SafetyError("motor link is not connected")
            self.armed = True
            self.remote_override = False
            self.last_reason = "armed"
        self.bus.emit("event", name="arm")
        self.recorder.record({"type": "event", "name": "arm"})
        return self.snapshot()

    def disarm(self, reason: str = "disarm") -> dict[str, Any]:
        # Release steer first, then stop the prop and confirm. One command at a time.
        self._release_steer()
        self._stop_prop_confirmed()
        self._release_and_disarm(reason)
        return self.snapshot()

    def estop(self, reason: str = "estop") -> dict[str, Any]:
        with self._lock:
            self.estop_latched = True
        self._safe_idle()
        self._release_and_disarm(reason)
        self.bus.emit("event", name="estop", reason=reason)
        self.recorder.record({"type": "event", "name": "estop", "reason": reason})
        return self.snapshot()

    def clear_estop(self) -> dict[str, Any]:
        with self._lock:
            self.estop_latched = False
            self.last_reason = "estop-cleared"
        self.bus.emit("event", name="estop-cleared")
        return self.snapshot()

    def simulate_remote_override(self) -> dict[str, Any]:
        if self.motor_sim is not None:
            # Physical remote activity: motor reports steer without our hold.
            self.motor_sim.steering = 1
        with self._lock:
            self.remote_override = True
        self._release_and_disarm("remote-override")
        self.bus.emit("event", name="remote-override")
        return self.snapshot()

    def simulate_link_loss(self, lost: bool = True) -> dict[str, Any]:
        if self.motor_sim is None:
            raise SafetyError("link-loss injection is only available in mock/sim mode")
        self.motor_sim.drop_replies = bool(lost)
        if lost:
            # Drop the mock link immediately so the UI does not wait on poll timeouts.
            self.motor_sim.on_host_disconnect()
            self._release_and_disarm("link-loss")
        else:
            self.last_reason = "link-restored"
        self.bus.emit("event", name="link-loss", lost=lost)
        return self.snapshot()

    def steer(self, direction: str) -> dict[str, Any]:
        self._require_armed()
        controller = self._require_controller()
        direction = direction.lower()
        if direction in {"left", "l"}:
            controller.steer_left()
            held = "left"
        elif direction in {"right", "r"}:
            controller.steer_right()
            held = "right"
        else:
            raise SafetyError("direction must be left or right")
        with self._lock:
            self._steer_dir = held
            self._last_heartbeat = time.monotonic()
            self._own_steer_until = time.monotonic() + 1.0
        self.recorder.record({"type": "command", "name": "steer", "direction": held})
        return self.snapshot()

    def steer_heartbeat(self) -> dict[str, Any]:
        self._require_armed()
        with self._lock:
            if self._steer_dir is None:
                raise SafetyError("no steer hold is active")
            self._last_heartbeat = time.monotonic()
            self._own_steer_until = time.monotonic() + 1.0
        return self.snapshot()

    def steer_release(self) -> dict[str, Any]:
        controller = self.controller
        with self._lock:
            self._steer_dir = None
        if controller is not None and controller.connected and not controller.read_only:
            try:
                controller.steer_release()
            except (ControllerError, ReadOnlyError):
                pass
        return self.snapshot()

    def motor_command(self, name: str) -> dict[str, Any]:
        self._require_armed()
        controller = self._require_controller()
        cmd = name.lower().replace("_", "-")
        if cmd in {"speed-up", "speedup", "+"}:
            controller.speed_up()
        elif cmd in {"speed-down", "speeddown", "-"}:
            controller.speed_down()
        elif cmd in {"prop", "prop-toggle"}:
            self._guard_prop_enable()
            controller.toggle_prop()
        elif cmd in {"spot-lock", "spotlock", "spotlock-toggle"}:
            controller.toggle_spot_lock()
        elif cmd in {"autopilot", "autopilot-toggle"}:
            controller.toggle_autopilot()
        elif cmd in {"hsb", "high-speed-bypass"}:
            controller.toggle_high_speed_bypass()
        else:
            raise SafetyError(f"unknown motor command {name}")
        self.recorder.record({"type": "command", "name": cmd})
        return self.snapshot()

    def set_soft_lock_override(self, enabled: bool) -> dict[str, Any]:
        with self._lock:
            self.soft_lock_override = bool(enabled)
            self.config.data.setdefault("interlock", {})["soft_lock_override"] = bool(enabled)
        self.bus.emit("event", name="soft-lock-override", enabled=bool(enabled))
        return self.snapshot()

    def set_power_pole(self, *, angle_deg: float | None = None, action: str | None = None) -> dict[str, Any]:
        pole = self.physics.power_pole
        if action == "deploy":
            pole.deploy()
        elif action == "stow":
            pole.stow()
        elif angle_deg is not None:
            pole.set_target(angle_deg)
        else:
            raise SafetyError("provide action or angle_deg")
        self.recorder.record(
            {"type": "power-pole", "action": action, "angle_deg": pole.target_deg}
        )
        return self.snapshot()

    def set_environment(self, **kwargs: float) -> dict[str, Any]:
        env = self.physics.environment
        if "wind_speed_mps" in kwargs:
            env.wind_speed_mps = max(0.0, float(kwargs["wind_speed_mps"]))
        if "wind_from_deg" in kwargs:
            env.wind_from_deg = float(kwargs["wind_from_deg"]) % 360.0
        if "current_speed_mps" in kwargs:
            env.current_speed_mps = max(0.0, float(kwargs["current_speed_mps"]))
        if "current_to_deg" in kwargs:
            env.current_to_deg = float(kwargs["current_to_deg"]) % 360.0
        return self.snapshot()

    def update_config(self, patch: dict[str, Any]) -> dict[str, Any]:
        data = self.config.data
        if "mode" in patch:
            data["mode"] = patch["mode"]
        if "device" in patch:
            data["device"] = patch["device"] or None
        if "mac" in patch:
            data["mac"] = validate_mac(patch.get("mac"))
        if "channel" in patch:
            data["channel"] = patch["channel"]
        if "signalk" in patch and isinstance(patch["signalk"], dict):
            data.setdefault("signalk", {}).update(patch["signalk"])
        if "timeouts" in patch and isinstance(patch["timeouts"], dict):
            data.setdefault("timeouts", {}).update(patch["timeouts"])
        if "cameras" in patch:
            data["cameras"] = patch["cameras"]
        if "power_pole" in patch and isinstance(patch["power_pole"], dict):
            data.setdefault("power_pole", {}).update(patch["power_pole"])
            pole = data["power_pole"]
            self.physics.power_pole.stowed_max_deg = float(pole.get("stowed_max_deg") or 15.0)
            self.physics.power_pole.deployed_min_deg = float(pole.get("deployed_min_deg") or 70.0)
        if "recorder" in patch and isinstance(patch["recorder"], dict):
            data.setdefault("recorder", {}).update(patch["recorder"])
        save_config(self.config)
        self.bus.emit("event", name="config-saved")
        return self.config.public_dict()

    def recorder_set(self, enabled: bool) -> dict[str, Any]:
        if enabled:
            self.recorder.start()
        else:
            self.recorder.stop()
        self.config.data.setdefault("recorder", {})["enabled"] = bool(enabled)
        save_config(self.config)
        return self.recorder.status()

    # ------------------------------------------------------------------
    # Snapshots
    # ------------------------------------------------------------------

    def snapshot(self) -> dict[str, Any]:
        status = self.controller.latest_status() if self.controller else None
        motor = self._motor_dict(status)
        boat, environment, pole, freshness = self._telemetry_snapshot()
        interlock = bool(pole.get("interlock_active"))
        warnings: list[str] = []
        if not self.armed:
            warnings.append("Passive mode: tap Arm Control before any motor command.")
        if self.estop_latched:
            warnings.append("E-Stop latched. Clear E-Stop, then Arm Control.")
        if self.remote_override:
            warnings.append("Physical remote activity detected. Control dropped to passive.")
        if interlock:
            warnings.append(
                "Power-Pole is down: propulsion interlock active."
                + (" Soft-lock override is ON." if self.soft_lock_override else "")
            )
        if not self.mock and not pole.get("available"):
            warnings.append("Power-Pole angle unavailable.")
        if self.controller is not None and not self.controller.connected:
            warnings.append("i-Pilot link lost; watchdog is reconnecting.")
        connected = bool(self.controller and self.controller.connected)
        if self.mock and self.motor_sim is not None and not self.motor_sim.connected:
            connected = False
        return {
            "armed": self.armed,
            "mode": "estop" if self.estop_latched else ("armed" if self.armed else "passive"),
            "mock": self.mock,
            "connected": connected,
            "estop": self.estop_latched,
            "remote_override": self.remote_override,
            "reason": self.last_reason,
            "motor": motor,
            "boat": boat,
            "environment": environment,
            "power_pole": {
                **pole,
                "soft_lock_override": self.soft_lock_override,
            },
            "freshness": freshness,
            "warnings": warnings,
            "signalk": {
                "connected": self.signalk.connected,
                "url": self.signalk.url,
                "admin_url": (self.config.data.get("signalk") or {}).get("admin_url"),
                "last_error": self.signalk.last_error,
            },
            "recorder": self.recorder.status(),
            "steer_hold": self._steer_dir,
            "ipilot_activity": self.ipilot_activity(),
            "litime": self.litime_status(),
            "battery": self.battery_status(),
        }

    def litime_status(self) -> dict[str, Any]:
        """Discovery/read state written by the separate LiTime service."""
        from fishing_mate.litime.discovery import read_discovery_status

        return read_discovery_status(self.config.path.parent)

    def battery_status(self) -> dict[str, Any] | None:
        """Helm battery readout from the LiTime status file, if present."""
        litime = self.litime_status()
        battery = litime.get("battery")
        if not isinstance(battery, dict):
            return None
        payload = dict(battery)
        payload["discovery_state"] = litime.get("state")
        updated = litime.get("updated_at")
        if isinstance(updated, (int, float)):
            payload["age_s"] = max(0.0, time.time() - float(updated))
        payload["stale"] = bool(litime.get("stale") or litime.get("state") == "stale")
        payload["password_required"] = bool(litime.get("password_required"))
        return payload

    def ipilot_activity(self) -> dict[str, Any]:
        """Snapshot for the LiTime poller. Read-only; never waits on motor I/O."""
        controller = self.controller
        activity: dict[str, Any]
        if controller is None:
            activity = {
                "connected": False,
                "steer_held": False,
                "steering": 0,
                "control_busy": False,
                "reconnecting": False,
                "defer_battery_read": False,
                "reason": "no-controller",
            }
        else:
            activity = dict(controller.activity_snapshot())
        if self._steer_dir is not None:
            activity["steer_held"] = True
            activity["steer_hold"] = self._steer_dir
            activity["control_busy"] = True
            activity["defer_battery_read"] = True
            reason = str(activity.get("reason") or "idle")
            if "steer-held" not in reason:
                activity["reason"] = "steer-held" if reason == "idle" else f"{reason},steer-held"
        else:
            activity["steer_hold"] = None
        return activity

    def command_log(self) -> list[int]:
        if self.motor_sim is None:
            return []
        return [cmd for _seq, op, cmd in self.motor_sim.command_log if op == Op.CONTROL]

    # ------------------------------------------------------------------
    # Internals
    # ------------------------------------------------------------------

    def _transport_factory(self) -> Transport:
        if self._injected_transport_factory is not None:
            inner: Transport = self._injected_transport_factory()
        elif self.mock:
            assert self.motor_sim is not None
            inner = MockTransport(self.motor_sim)
        else:
            inner = default_transport(
                mock=False,
                device=self.config.data.get("device"),
                mac=self.config.data.get("mac"),
                channel=self.config.data.get("channel"),
            )
        return InspectingTransport(inner, self.bus)

    def _require_controller(self) -> IPilotController:
        if self.controller is None or not self.controller.connected:
            raise SafetyError("motor is not connected")
        return self.controller

    def _require_armed(self) -> None:
        if self.estop_latched:
            raise SafetyError("E-Stop is latched")
        if not self.armed:
            raise SafetyError("control is disarmed; tap Arm Control first")

    def _pole_interlock_active(self) -> bool:
        if self.mock:
            return bool(self.physics.power_pole.deployed)
        pole = self.live.pole_snapshot(
            stowed_max_deg=self.physics.power_pole.stowed_max_deg,
            deployed_min_deg=self.physics.power_pole.deployed_min_deg,
        )
        return bool(pole.get("interlock_active"))

    def _guard_prop_enable(self) -> None:
        status = self.controller.latest_status() if self.controller else None
        turning_on = status is None or not status.prop_on
        if turning_on and self._pole_interlock_active() and not self.soft_lock_override:
            raise SafetyError(
                "Power-Pole propulsion interlock: stow the pole or enable soft-lock override"
            )

    def _release_steer(self) -> None:
        controller = self.controller
        with self._lock:
            self._steer_dir = None
        if controller is not None and controller.connected and not controller.read_only:
            try:
                controller.steer_release()
            except (ControllerError, ReadOnlyError):
                pass

    def _stop_prop_confirmed(self) -> None:
        """Send prop-off (thrust 0) and wait until the motor reports the prop stopped."""
        self._confirm_motor_flag("prop", on=False)

    def _confirm_motor_flag(self, name: str, *, on: bool) -> None:
        controller = self.controller
        if controller is None or not controller.connected or controller.read_only:
            return
        setter = {
            "prop": controller.set_prop,
            "spot-lock": controller.set_spot_lock,
            "heading-lock": controller.set_autopilot,
            "high-speed": controller.set_high_speed_bypass,
        }[name]
        try:
            setter(on)
            return
        except StaleStatusError:
            pass
        except (ControllerError, ReadOnlyError):
            pass
        # Status was stale or the confirm failed: still try one sequenced toggle
        # from the last report, then poll once more. Never pipeline.
        try:
            status = controller.latest_status()
            current = {
                "prop": None if status is None else status.prop_on,
                "spot-lock": None if status is None else status.spot_lock,
                "heading-lock": None if status is None else status.autopilot_on,
                "high-speed": None if status is None else status.high_speed_bypass,
            }[name]
            if current is None or current != on:
                {
                    "prop": controller.toggle_prop,
                    "spot-lock": controller.toggle_spot_lock,
                    "heading-lock": controller.toggle_autopilot,
                    "high-speed": controller.toggle_high_speed_bypass,
                }[name]()
        except Exception:
            pass

    def _safe_idle(self) -> None:
        """Best-effort: release steer, stop the prop, and drop assist modes."""
        controller = self.controller
        if controller is None or not controller.connected:
            return
        try:
            controller.steer_release()
        except Exception:
            pass
        self._stop_prop_confirmed()
        self._confirm_motor_flag("spot-lock", on=False)
        self._confirm_motor_flag("heading-lock", on=False)
        self._confirm_motor_flag("high-speed", on=False)

    def _release_and_disarm(self, reason: str) -> None:
        with self._lock:
            self.armed = False
            self._steer_dir = None
            self.last_reason = reason
        self._release_steer()
        self.bus.emit("event", name="disarm", reason=reason)
        self.recorder.record({"type": "event", "name": "disarm", "reason": reason})

    def _on_motor_status(self, status: MotorStatus) -> None:
        # Detect physical-remote steering that we did not command.
        own = time.monotonic() < self._own_steer_until or self._steer_dir is not None
        if (
            self.armed
            and status.steering != SteerDirection.NONE
            and not own
            and not (self.controller and self.controller.steer_held)
        ):
            with self._lock:
                self.remote_override = True
            self._release_and_disarm("remote-override")
        if not self.mock:
            self.live.update_from_ipilot(status)
        self.recorder.record(
            {
                "type": "status",
                "heading_deg": status.heading_deg,
                "sog_mph": status.sog_mph,
                "prop_on": status.prop_on,
                "speed": status.speed,
            }
        )

    def _on_connection(self, connected: bool, reason: str) -> None:
        self.bus.emit("event", name="connection", connected=connected, reason=reason)
        if not connected:
            self._release_and_disarm("link-loss")

    def _on_signalk_delta(self, delta: dict[str, Any]) -> None:
        if not self.mock:
            self.live.ingest_signalk(delta)
        self.bus.emit("signalk", direction="rx", delta=delta)
        self.recorder.record({"type": "signalk", "direction": "rx", "delta": delta})

    def _physics_loop(self) -> None:
        dt = 1.0 / max(self.physics_hz, 1.0)
        last_pub = 0.0
        while not self._stop.is_set():
            motor = self._motor_forces()
            if self.mock:
                self.physics.step(dt, motor)
                self._sync_sim_motor()
            now = time.monotonic()
            if now - last_pub >= 0.2:
                state = self.snapshot()
                delta = boat_telemetry_delta(state)
                self.signalk.publish(delta)
                self.bus.emit("signalk", direction="tx", delta=delta)
                self.recorder.record({"type": "signalk", "direction": "tx", "delta": delta})
                for listener in list(self._state_listeners):
                    try:
                        listener(state)
                    except Exception:
                        pass
                last_pub = now
            time.sleep(dt)

    def _safety_loop(self) -> None:
        while not self._stop.is_set():
            heartbeat_s = float(
                (self.config.data.get("timeouts") or {}).get("steer_heartbeat_s") or 0.45
            )
            with self._lock:
                holding = self._steer_dir is not None
                last = self._last_heartbeat
            if holding and (time.monotonic() - last) > heartbeat_s:
                try:
                    self.steer_release()
                except Exception:
                    pass
                self.bus.emit("event", name="steer-deadman")
            time.sleep(0.05)

    def _motor_forces(self) -> MotorForces:
        status = self.controller.latest_status() if self.controller else None
        if status is None:
            return MotorForces()
        return MotorForces(
            prop_on=status.prop_on,
            speed_half_steps=status.speed_half_steps,
            steering=int(status.steering),
            spot_lock=status.spot_lock,
            autopilot_on=status.autopilot_on,
            autopilot_heading_deg=float(status.record1.autopilot_locked_heading_deg),
            high_speed_bypass=status.high_speed_bypass,
        )

    def _sync_sim_motor(self) -> None:
        motor = self.motor_sim
        if motor is None:
            return
        boat = self.physics.boat
        motor.heading_deg = int(round(boat.heading_deg)) % 360
        motor.cog_deg = boat.cog_deg
        motor.sog_tenths = int(max(0, min(255, round(boat.sog_mph * 10.0))))
        motor.gps_unix_time = int(time.time())

    def _telemetry_snapshot(
        self,
    ) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any], dict[str, dict[str, Any]]]:
        if self.mock:
            pole = self.physics.power_pole
            boat = dict(self.physics.snapshot())
            environment = {
                "wind_speed_mps": self.physics.environment.wind_speed_mps,
                "wind_from_deg": self.physics.environment.wind_from_deg,
                "current_speed_mps": self.physics.environment.current_speed_mps,
                "current_to_deg": self.physics.environment.current_to_deg,
            }
            pole_dict = {
                "angle_deg": pole.angle_deg,
                "target_deg": pole.target_deg,
                "state": pole.state,
                "interlock_active": pole.deployed,
                "available": True,
                "stale": False,
                "live": True,
                "source": "sim",
            }
            return boat, environment, pole_dict, mock_freshness()
        boat = self.live.boat_snapshot(
            origin_lat=self.physics.boat.origin_lat,
            origin_lon=self.physics.boat.origin_lon,
        )
        environment = self.live.environment_snapshot()
        pole_dict = self.live.pole_snapshot(
            stowed_max_deg=self.physics.power_pole.stowed_max_deg,
            deployed_min_deg=self.physics.power_pole.deployed_min_deg,
        )
        return boat, environment, pole_dict, self.live.freshness()

    def _motor_dict(self, status: MotorStatus | None) -> dict[str, Any]:
        if status is None:
            heading_sample = None if self.mock else self.live.sample("heading")
            heading = (
                int(self.physics.boat.heading_deg)
                if self.mock
                else int(heading_sample.value) if heading_sample is not None else 0
            )
            return {
                "prop_on": False,
                "speed": 0.0,
                "speed_half_steps": 0,
                "steering": 0,
                "spot_lock": False,
                "autopilot_on": False,
                "high_speed_bypass": False,
                "heading_deg": heading,
                "cog_deg": float(self.physics.boat.cog_deg) if self.mock else 0.0,
                "sog_mph": float(self.physics.boat.sog_mph) if self.mock else 0.0,
                "stow_state": 3,
                "gps_unix_time": int(time.time()),
            }
        rec = status.record1
        return {
            "prop_on": rec.prop_on,
            "speed": rec.speed,
            "speed_half_steps": rec.speed_half_steps,
            "steering": int(rec.steering),
            "spot_lock": rec.spot_lock,
            "autopilot_on": rec.autopilot_on,
            "high_speed_bypass": rec.high_speed_bypass,
            "heading_deg": rec.heading_deg,
            "cog_deg": rec.cog_deg,
            "sog_mph": rec.sog_mph,
            "stow_state": rec.stow_state,
            "gps_unix_time": status.gps_unix_time,
        }


def camera_preview_svg(config: LocalConfig, angle_deg: float) -> str:
    """Synthetic port-environment camera frame with a Power-Pole overlay."""
    pole = config.data.get("power_pole") or {}
    pivot = pole.get("pivot") or {"x": 0.22, "y": 0.78}
    roi = pole.get("roi") or {"x": 0.05, "y": 0.35, "w": 0.45, "h": 0.55}
    width, height = 640, 360
    px = float(pivot.get("x", 0.22)) * width
    py = float(pivot.get("y", 0.78)) * height
    # 0 deg = stowed (up/along transom), 90 deg = deployed (down into water).
    rad = math.radians(180.0 - float(angle_deg))
    length = 210.0
    ex = px + length * math.cos(rad)
    ey = py + length * math.sin(rad)
    rx = float(roi.get("x", 0.05)) * width
    ry = float(roi.get("y", 0.35)) * height
    rw = float(roi.get("w", 0.45)) * width
    rh = float(roi.get("h", 0.55)) * height
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#7fb3d5"/>
      <stop offset="55%" stop-color="#d6eaf8"/>
      <stop offset="56%" stop-color="#1a6b7a"/>
      <stop offset="100%" stop-color="#0e3d4a"/>
    </linearGradient>
  </defs>
  <rect width="100%" height="100%" fill="url(#sky)"/>
  <rect x="0" y="250" width="280" height="110" fill="#c8b48a"/>
  <rect x="40" y="210" width="180" height="50" fill="#2c3e50"/>
  <text x="16" y="28" fill="#102030" font-size="16" font-family="sans-serif">Port environment (synthetic)</text>
  <rect x="{rx:.1f}" y="{ry:.1f}" width="{rw:.1f}" height="{rh:.1f}" fill="none" stroke="#f4d03f" stroke-width="2" stroke-dasharray="6 4"/>
  <circle cx="{px:.1f}" cy="{py:.1f}" r="7" fill="#e74c3c"/>
  <line x1="{px:.1f}" y1="{py:.1f}" x2="{ex:.1f}" y2="{ey:.1f}" stroke="#1c2833" stroke-width="8" stroke-linecap="round"/>
  <text x="16" y="348" fill="#ecf0f1" font-size="14" font-family="sans-serif">Power-Pole {angle_deg:.0f}°</text>
</svg>
"""
