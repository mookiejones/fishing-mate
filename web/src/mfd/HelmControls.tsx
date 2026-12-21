import { useRef, useState, type PointerEvent, type ReactNode } from "react";
import { api } from "../api";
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
  compact = false,
}: {
  state: DaemonState;
  onError: (message: string) => void;
  compact?: boolean;
}) {
  const holdTimer = useRef<number | null>(null);
  const holdGen = useRef(0);
  const [held, setHeld] = useState<"left" | "right" | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  const clearHoldTimer = () => {
    if (holdTimer.current) {
      window.clearInterval(holdTimer.current);
      holdTimer.current = null;
    }
  };

  const startHold = (direction: "left" | "right", event: PointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const gen = ++holdGen.current;
    setHeld(direction);
    void run(async () => {
      await api.steer(direction);
      if (holdGen.current !== gen) {
        await api.release();
        return;
      }
      clearHoldTimer();
      holdTimer.current = window.setInterval(() => {
        void api.heartbeat().catch(() => undefined);
      }, 180);
    });
  };

  const endHold = () => {
    holdGen.current += 1;
    setHeld(null);
    clearHoldTimer();
    void api.release().catch(() => undefined);
  };

  const steerPad = (direction: "left" | "right", label: string, icon: ReactNode) => (
    <button
      type="button"
      className={`btn hold steer-pad ${state.steer_hold === direction || held === direction ? "active held" : ""}`}
      disabled={!state.armed}
      onPointerDown={(event) => startHold(direction, event)}
      onPointerUp={endHold}
      onPointerCancel={endHold}
      onLostPointerCapture={endHold}
      onContextMenu={(event) => event.preventDefault()}
    >
      <ButtonFace icon={icon} label={label} />
    </button>
  );

  return (
    <div className={`controls ipilot-controls ${compact ? "compact" : ""}`}>
      <div className="row steer-row">
        {steerPad("left", "STEER LEFT", <SteerLeftIcon />)}
        {steerPad("right", "STEER RIGHT", <SteerRightIcon />)}
      </div>
      <div className="row speed-row">
        <button type="button" className="btn" disabled={!state.armed} onClick={() => run(() => api.motor("speed-down"))}>
          <ButtonFace icon={<SpeedDownIcon />} label="SPEED −" />
        </button>
        <div className="speed-readout num">{state.motor.speed.toFixed(1)}</div>
        <button type="button" className="btn" disabled={!state.armed} onClick={() => run(() => api.motor("speed-up"))}>
          <ButtonFace icon={<SpeedUpIcon />} label="SPEED +" />
        </button>
      </div>
      <div className="row mode-row">
        <button
          type="button"
          className={`btn ${state.motor.prop_on ? "engaged" : ""}`}
          disabled={!state.armed}
          onClick={() => run(() => api.motor("prop"))}
        >
          <ButtonFace icon={<PropIcon />} label="PROP" />
        </button>
        <button
          type="button"
          className={`btn ${state.motor.spot_lock ? "engaged" : ""}`}
          disabled={!state.armed}
          onClick={() => run(() => api.motor("spot-lock"))}
        >
          <ButtonFace icon={<SpotLockIcon />} label="SPOT-LOCK" />
        </button>
        <button
          type="button"
          className={`btn ${state.motor.autopilot_on ? "engaged" : ""}`}
          disabled={!state.armed}
          onClick={() => run(() => api.motor("autopilot"))}
        >
          <ButtonFace icon={<HeadingLockIcon />} label="HDG LOCK" />
        </button>
        <button
          type="button"
          className={`btn ${state.motor.high_speed_bypass ? "engaged" : ""}`}
          disabled={!state.armed}
          onClick={() => run(() => api.motor("hsb"))}
        >
          <ButtonFace icon={<HighSpeedIcon />} label="HIGH SPEED" />
        </button>
      </div>
    </div>
  );
}
