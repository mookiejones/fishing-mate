import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { api } from "../api";
import { SteerHoldSession } from "../status/steerHold";
import { steeringSide, type Side } from "../status/steer";
import type { DaemonState } from "../types";
import {
  HeadingLockIcon,
  HighSpeedIcon,
  PropIcon,
  SpeedDownIcon,
  SpeedUpIcon,
  SpotLockIcon,
  SteerLeftIcon,
  SteerRightIcon,
} from "./icons";
import Plate from "./Plate";

const STOW_LABEL: Record<number, string> = { 1: "MOTOR STOWED", 3: "MOTOR DEPLOYED" };

function ButtonFace({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <>
      <span className="btn-icon">{icon}</span>
      <span className="btn-label">{label}</span>
    </>
  );
}

export default function HelmControls({
  state,
  onError,
  onHeld,
  title,
}: {
  state: DaemonState;
  onError: (message: string) => void;
  /** Tells the annunciator which pad has a finger on it. */
  onHeld: (side: Side | null) => void;
  /** Board heading on Helm. The 3D Sim dock has its own. */
  title?: string;
}) {
  const [held, setHeld] = useState<"left" | "right" | null>(null);
  const steering = steeringSide(state);
  const session = useRef<SteerHoldSession | null>(null);
  if (session.current === null) {
    session.current = new SteerHoldSession(
      {
        steer: (direction) => api.steer(direction),
        heartbeat: () => api.heartbeat(),
        release: () => api.release(),
      },
      (side) => {
        setHeld(side);
        onHeld(side);
      },
      onError,
    );
  }

  useEffect(() => {
    const hold = session.current;
    if (!hold) return;
    const unbind = hold.bindWindow(window);
    return () => {
      unbind();
      onHeld(null);
    };
  }, [onHeld]);

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  const startHold = (direction: "left" | "right", event: PointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    session.current?.start(direction);
  };

  const endHold = () => {
    session.current?.release();
  };

  const steerPad = (direction: "left" | "right", label: string, icon: ReactNode) => (
    <button
      type="button"
      className={`btn shaped hold steer-pad steer-${direction} ${state.steer_hold === direction || held === direction ? "active held" : ""} ${steering === direction ? "confirmed" : ""}`}
      disabled={!state.armed}
      onPointerDown={(event) => startHold(direction, event)}
      onPointerUp={endHold}
      onPointerCancel={endHold}
      onLostPointerCapture={endHold}
      onContextMenu={(event) => event.preventDefault()}
    >
      <Plate shape={direction} />
      <ButtonFace icon={icon} label={label} />
    </button>
  );

  const toggle = (label: string, icon: ReactNode, engaged: boolean, send: () => Promise<unknown>) => (
    <button
      type="button"
      className={`btn switch ${engaged ? "engaged" : ""}`}
      disabled={!state.armed}
      aria-pressed={engaged}
      onClick={() => run(send)}
    >
      <ButtonFace icon={icon} label={label} />
      <span className="switch-state" aria-hidden="true">
        {engaged ? "ON" : "OFF"}
      </span>
    </button>
  );

  return (
    <div className={`ipilot-controls ${title ? "" : "docked"} ${state.connected ? "" : "not-live"}`}>
      {steerPad("left", "STEER LEFT", <SteerLeftIcon />)}
      {steerPad("right", "STEER RIGHT", <SteerRightIcon />)}
      <section className="board motor-board" aria-label={title ?? "Motor switches"}>
        {title && (
          <header className="board-head">
            <h2>{title}</h2>
            <span className="board-note">{STOW_LABEL[state.motor.stow_state] ?? "MOTOR POSITION UNKNOWN"}</span>
          </header>
        )}
        <div className="switches">
          {toggle("HIGH SPEED", <HighSpeedIcon />, state.motor.high_speed_bypass, () => api.motor("hsb"))}
          {toggle("HDG LOCK", <HeadingLockIcon />, state.motor.autopilot_on, () => api.motor("autopilot"))}
          {toggle("SPOT-LOCK", <SpotLockIcon />, state.motor.spot_lock, () => api.motor("spot-lock"))}
          {toggle("PROP", <PropIcon />, state.motor.prop_on, () => api.motor("prop"))}
        </div>
        <div className="speed-row">
          <button type="button" className="btn speed-btn" disabled={!state.armed} onClick={() => run(() => api.motor("speed-down"))}>
            <ButtonFace icon={<SpeedDownIcon />} label="SPEED −" />
          </button>
          <div className={`speed-readout ${state.motor.prop_on ? "running" : ""}`}>
            <strong>{state.motor.speed.toFixed(1)}</strong>
            <span className="speed-scale" aria-hidden="true">
              <i style={{ width: `${Math.max(0, Math.min(100, state.motor.speed * 10))}%` }} />
            </span>
          </div>
          <button type="button" className="btn speed-btn" disabled={!state.armed} onClick={() => run(() => api.motor("speed-up"))}>
            <ButtonFace icon={<SpeedUpIcon />} label="SPEED +" />
          </button>
        </div>
      </section>
      {steering && <div className={`steer-edge steer-edge-${steering}`} aria-hidden="true" />}
    </div>
  );
}
