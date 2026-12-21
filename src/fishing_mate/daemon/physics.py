"""2D-on-water physics for the ActionCraft 1890 Flatsmaster simulator."""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Literal

PowerPoleState = Literal["stowed", "deploying", "deployed", "stowing"]

# Approximate 1890 Flatsmaster: 18'9" LOA, ~7' beam, light flats hull.
BOAT_LENGTH_M = 5.72
BOAT_BEAM_M = 2.13
MASS_KG = 780.0
YAW_INERTIA = 920.0
MAX_THRUST_N = 420.0
LINEAR_DRAG = 180.0
YAW_DRAG = 240.0
STEER_YAW_TORQUE = 380.0
POLE_HOLD_GAIN = 6.5
SPOT_LOCK_GAIN = 1.8
SPOT_LOCK_DAMP = 2.4


def wrap_deg(angle: float) -> float:
    return angle % 360.0


def heading_to_xy(heading_deg: float) -> tuple[float, float]:
    """Return (east, north) unit vector for a compass heading (0 = north)."""
    rad = math.radians(heading_deg)
    return math.sin(rad), math.cos(rad)


def xy_to_heading(east: float, north: float) -> float:
    if abs(east) < 1e-9 and abs(north) < 1e-9:
        return 0.0
    return wrap_deg(math.degrees(math.atan2(east, north)))


def mps_to_mph(mps: float) -> float:
    return mps * 2.2369362920544


def mph_to_mps(mph: float) -> float:
    return mph / 2.2369362920544


@dataclass
class Environment:
    wind_speed_mps: float = 2.0
    wind_from_deg: float = 70.0
    current_speed_mps: float = 0.25
    current_to_deg: float = 190.0


@dataclass
class PowerPole:
    angle_deg: float = 0.0
    target_deg: float = 0.0
    travel_s: float = 3.0
    stowed_max_deg: float = 15.0
    deployed_min_deg: float = 70.0

    @property
    def state(self) -> PowerPoleState:
        if self.angle_deg <= self.stowed_max_deg and abs(self.target_deg - self.angle_deg) < 0.5:
            return "stowed"
        if self.angle_deg >= self.deployed_min_deg and abs(self.target_deg - self.angle_deg) < 0.5:
            return "deployed"
        if self.target_deg > self.angle_deg:
            return "deploying"
        if self.target_deg < self.angle_deg:
            return "stowing"
        if self.angle_deg >= self.deployed_min_deg:
            return "deployed"
        if self.angle_deg <= self.stowed_max_deg:
            return "stowed"
        return "deploying" if self.target_deg >= 45 else "stowing"

    @property
    def deployed(self) -> bool:
        return self.angle_deg >= self.deployed_min_deg

    @property
    def holding(self) -> bool:
        """Pole is in the water enough to pin the stern."""
        return self.angle_deg >= 55.0

    def set_target(self, angle_deg: float) -> None:
        self.target_deg = max(0.0, min(90.0, float(angle_deg)))

    def deploy(self) -> None:
        self.set_target(90.0)

    def stow(self) -> None:
        self.set_target(0.0)

    def step(self, dt: float) -> None:
        if dt <= 0:
            return
        span = 90.0
        rate = span / max(self.travel_s, 0.2)
        delta = self.target_deg - self.angle_deg
        step = rate * dt
        if abs(delta) <= step:
            self.angle_deg = self.target_deg
        else:
            self.angle_deg += math.copysign(step, delta)
        self.angle_deg = max(0.0, min(90.0, self.angle_deg))


@dataclass
class BoatState:
    x_m: float = 0.0
    y_m: float = 0.0
    heading_deg: float = 90.0
    vel_east_mps: float = 0.0
    vel_north_mps: float = 0.0
    yaw_rate_dps: float = 0.0
    origin_lat: float = 27.76
    origin_lon: float = -82.63
    depth_m: float = 1.4
    spot_lock_target: tuple[float, float] | None = None

    @property
    def sog_mps(self) -> float:
        return math.hypot(self.vel_east_mps, self.vel_north_mps)

    @property
    def sog_mph(self) -> float:
        return mps_to_mph(self.sog_mps)

    @property
    def cog_deg(self) -> float:
        if self.sog_mps < 0.05:
            return self.heading_deg
        return xy_to_heading(self.vel_east_mps, self.vel_north_mps)

    @property
    def lat(self) -> float:
        return self.origin_lat + (self.y_m / 111_320.0)

    @property
    def lon(self) -> float:
        cos_lat = math.cos(math.radians(self.origin_lat))
        meters_per_deg = 111_320.0 * max(cos_lat, 0.2)
        return self.origin_lon + (self.x_m / meters_per_deg)


@dataclass
class MotorForces:
    prop_on: bool = False
    speed_half_steps: int = 0
    steering: int = 0  # 0 none, 1 left, 2 right
    spot_lock: bool = False
    autopilot_on: bool = False
    autopilot_heading_deg: float = 0.0
    high_speed_bypass: bool = False


@dataclass
class PhysicsEngine:
    boat: BoatState = field(default_factory=BoatState)
    environment: Environment = field(default_factory=Environment)
    power_pole: PowerPole = field(default_factory=PowerPole)
    time_s: float = 0.0

    def reset(self) -> None:
        origin_lat = self.boat.origin_lat
        origin_lon = self.boat.origin_lon
        depth = self.boat.depth_m
        self.boat = BoatState(origin_lat=origin_lat, origin_lon=origin_lon, depth_m=depth)
        self.power_pole.angle_deg = 0.0
        self.power_pole.target_deg = 0.0
        self.time_s = 0.0

    def step(self, dt: float, motor: MotorForces) -> BoatState:
        if dt <= 0:
            return self.boat
        self.power_pole.step(dt)
        boat = self.boat

        if motor.spot_lock and boat.spot_lock_target is None:
            boat.spot_lock_target = (boat.x_m, boat.y_m)
        if not motor.spot_lock:
            boat.spot_lock_target = None

        east, north = heading_to_xy(boat.heading_deg)
        force_e = 0.0
        force_n = 0.0
        torque = 0.0

        thrust_scale = motor.speed_half_steps / 20.0
        if motor.high_speed_bypass:
            thrust_scale = min(1.0, thrust_scale + 0.15)
        if motor.prop_on and thrust_scale > 0 and not motor.spot_lock:
            thrust = MAX_THRUST_N * thrust_scale
            # Bow-mounted trolling motor pulls the boat along heading.
            force_e += thrust * east
            force_n += thrust * north

        if motor.steering == 1:
            torque -= STEER_YAW_TORQUE * (0.35 + thrust_scale)
        elif motor.steering == 2:
            torque += STEER_YAW_TORQUE * (0.35 + thrust_scale)

        if motor.autopilot_on and motor.prop_on and not motor.spot_lock:
            err = ((motor.autopilot_heading_deg - boat.heading_deg + 540) % 360) - 180
            torque += max(-STEER_YAW_TORQUE, min(STEER_YAW_TORQUE, err * 8.0))

        # Wind: force toward the downwind direction, scaled by beam.
        wind_to = wrap_deg(self.environment.wind_from_deg + 180.0)
        w_e, w_n = heading_to_xy(wind_to)
        wind_force = 0.55 * self.environment.wind_speed_mps * BOAT_BEAM_M * 8.0
        force_e += wind_force * w_e
        force_n += wind_force * w_n

        # Current adds a water-relative drift.
        c_e, c_n = heading_to_xy(self.environment.current_to_deg)
        boat.vel_east_mps += c_e * self.environment.current_speed_mps * 0.15 * dt
        boat.vel_north_mps += c_n * self.environment.current_speed_mps * 0.15 * dt

        if motor.spot_lock and boat.spot_lock_target is not None:
            tx, ty = boat.spot_lock_target
            force_e += (tx - boat.x_m) * SPOT_LOCK_GAIN * MASS_KG * 0.08
            force_n += (ty - boat.y_m) * SPOT_LOCK_GAIN * MASS_KG * 0.08
            force_e -= boat.vel_east_mps * SPOT_LOCK_DAMP * MASS_KG * 0.15
            force_n -= boat.vel_north_mps * SPOT_LOCK_DAMP * MASS_KG * 0.15

        if self.power_pole.holding:
            hold = POLE_HOLD_GAIN * (self.power_pole.angle_deg / 90.0)
            force_e -= boat.vel_east_mps * hold * MASS_KG * 0.2
            force_n -= boat.vel_north_mps * hold * MASS_KG * 0.2
            torque -= boat.yaw_rate_dps * hold * 18.0
            # Pin the stern: bleed residual speed quickly.
            boat.vel_east_mps *= max(0.0, 1.0 - 1.8 * dt)
            boat.vel_north_mps *= max(0.0, 1.0 - 1.8 * dt)

        force_e -= boat.vel_east_mps * LINEAR_DRAG
        force_n -= boat.vel_north_mps * LINEAR_DRAG
        torque -= boat.yaw_rate_dps * YAW_DRAG * 0.02

        boat.vel_east_mps += (force_e / MASS_KG) * dt
        boat.vel_north_mps += (force_n / MASS_KG) * dt
        boat.yaw_rate_dps += (torque / YAW_INERTIA) * dt * 40.0
        boat.yaw_rate_dps = max(-45.0, min(45.0, boat.yaw_rate_dps))

        boat.x_m += boat.vel_east_mps * dt
        boat.y_m += boat.vel_north_mps * dt
        boat.heading_deg = wrap_deg(boat.heading_deg + boat.yaw_rate_dps * dt)

        # Gentle depth variation for gauges.
        boat.depth_m = 1.2 + 0.35 * math.sin(self.time_s / 18.0) + 0.08 * math.sin(
            boat.x_m / 12.0
        )
        self.time_s += dt
        return boat

    def snapshot(self) -> dict[str, float | str | None | dict[str, float]]:
        boat = self.boat
        target = None
        if boat.spot_lock_target is not None:
            target = {"x_m": boat.spot_lock_target[0], "y_m": boat.spot_lock_target[1]}
        return {
            "x_m": boat.x_m,
            "y_m": boat.y_m,
            "heading_deg": boat.heading_deg,
            "cog_deg": boat.cog_deg,
            "sog_mps": boat.sog_mps,
            "sog_mph": boat.sog_mph,
            "depth_m": boat.depth_m,
            "lat": boat.lat,
            "lon": boat.lon,
            "yaw_rate_dps": boat.yaw_rate_dps,
            "spot_lock_target": target,
        }
