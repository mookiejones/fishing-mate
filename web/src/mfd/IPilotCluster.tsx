import type { MotorState } from "../types";

export default function IPilotCluster({ motor }: { motor: MotorState }) {
  const steer = motor.steering === 1 ? "LEFT" : motor.steering === 2 ? "RIGHT" : "HOLD";
  const stow = motor.stow_state === 1 ? "STOWED" : motor.stow_state === 3 ? "DEPLOYED" : "UNKNOWN";
  return (
    <div className="ipilot-cluster">
      <div className="cluster-cell">
        <span className="label">STEER</span>
        <strong className={`num ${motor.steering ? "live" : ""}`}>{steer}</strong>
      </div>
      <div className="cluster-cell">
        <span className="label">PROP</span>
        <strong className={`num ${motor.prop_on ? "live" : ""}`}>{motor.prop_on ? motor.speed.toFixed(1) : "OFF"}</strong>
      </div>
      <div className="cluster-cell">
        <span className="label">SPOT-LOCK</span>
        <strong className={`num ${motor.spot_lock ? "live" : ""}`}>{motor.spot_lock ? "ENGAGED" : "OFF"}</strong>
      </div>
      <div className="cluster-cell">
        <span className="label">HDG LOCK</span>
        <strong className={`num ${motor.autopilot_on ? "live" : ""}`}>{motor.autopilot_on ? "ON" : "OFF"}</strong>
      </div>
      <div className="cluster-cell">
        <span className="label">I-PILOT</span>
        <strong className="num">{stow}</strong>
      </div>
      <div className="cluster-cell">
        <span className="label">HIGH SPEED</span>
        <strong className={`num ${motor.high_speed_bypass ? "live" : ""}`}>{motor.high_speed_bypass ? "ON" : "OFF"}</strong>
      </div>
    </div>
  );
}
