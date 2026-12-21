"""Simulator physics: drift, thrust, Spot-Lock, and Power-Pole hold."""

from __future__ import annotations

from fishing_mate.daemon.physics import MotorForces, PhysicsEngine


def test_prop_thrust_increases_sog() -> None:
    engine = PhysicsEngine()
    engine.environment.wind_speed_mps = 0.0
    engine.environment.current_speed_mps = 0.0
    motor = MotorForces(prop_on=True, speed_half_steps=10)
    for _ in range(40):
        engine.step(0.05, motor)
    assert engine.boat.sog_mps > 0.2


def test_spot_lock_holds_near_target() -> None:
    engine = PhysicsEngine()
    engine.environment.wind_speed_mps = 4.0
    engine.environment.current_speed_mps = 0.4
    motor = MotorForces(spot_lock=True, prop_on=True, speed_half_steps=4)
    engine.step(0.05, motor)
    target = engine.boat.spot_lock_target
    assert target is not None
    for _ in range(80):
        engine.step(0.05, motor)
    dx = engine.boat.x_m - target[0]
    dy = engine.boat.y_m - target[1]
    assert (dx * dx + dy * dy) ** 0.5 < 4.0


def test_power_pole_deploy_and_hold() -> None:
    engine = PhysicsEngine()
    engine.power_pole.travel_s = 0.4
    engine.power_pole.deploy()
    motor = MotorForces()
    for _ in range(20):
        engine.step(0.05, motor)
    assert engine.power_pole.angle_deg >= 70.0
    assert engine.power_pole.state == "deployed"
    engine.boat.vel_east_mps = 1.5
    for _ in range(30):
        engine.step(0.05, motor)
    assert engine.boat.sog_mps < 0.6
