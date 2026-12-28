import type { ReactNode } from "react";
import { api } from "../api";
import { annunciate, type Alert, type Mode } from "../status/annunciate";
import type { SteerHold } from "../status/steer";
import type { DaemonState } from "../types";
import {
  AlarmIcon,
  CautionIcon,
  HeadingLockIcon,
  LockedIcon,
  PropIcon,
  SpotLockIcon,
  SteerLeftIcon,
  SteerRightIcon,
  UnlockedIcon,
} from "./icons";
import { useChanges } from "./motion";

function modeIcon(mode: Mode): ReactNode {
  if (mode.id === "passive") return <LockedIcon />;
  if (mode.id === "steer-stopped") return <CautionIcon />;
  if (mode.id === "steer-left" || mode.id === "turning-left") return <SteerLeftIcon />;
  if (mode.id === "steer-right" || mode.id === "turning-right") return <SteerRightIcon />;
  if (mode.title === "SPOT-LOCK") return <SpotLockIcon />;
  if (mode.title === "HDG LOCK") return <HeadingLockIcon />;
  return mode.id === "running" ? <PropIcon /> : <UnlockedIcon />;
}

/**
 * One fixed place that says who has the motor and what is wrong. It shares a
 * cell with the instrument, so an alert cannot move or cover a control.
 */
export default function Annunciator({
  state,
  staleS,
  refused,
  hold,
  onError,
}: {
  state: DaemonState;
  staleS: number | null;
  refused: string | null;
  hold?: SteerHold | null;
  onError: (message: string | null) => void;
}) {
  const { main, side } = annunciate(state, { staleS, refused, hold });
  const modeChanges = useChanges(main.kind === "mode" ? main.mode.title : null);

  const clearEstop = async () => {
    try {
      await api.clearEstop();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  const alertBoard = (alert: Alert) => (
    <div key={alert.id} className={`alert alert-${alert.severity}`}>
      <span className="alert-icon">{alert.severity === "alarm" ? <AlarmIcon /> : <CautionIcon />}</span>
      <p>
        <strong>{alert.title}</strong>
        <span>{alert.detail}</span>
      </p>
      {alert.action === "clear-estop" && (
        <button type="button" className="btn clear-btn" onClick={() => void clearEstop()}>
          <span className="btn-label">CLEAR E-STOP</span>
        </button>
      )}
      {alert.action === "dismiss" && (
        <button type="button" className="btn dismiss-btn" onClick={() => onError(null)}>
          <span className="btn-label">OK</span>
        </button>
      )}
    </div>
  );

  return (
    <div className="annunciator" aria-live="polite">
      <div className="annunciator-main">
        {main.kind === "alert" ? (
          alertBoard(main.alert)
        ) : (
          <div className={`mode mode-${main.mode.id}`}>
            <span key={modeChanges} className={`alert-icon ${modeChanges > 0 ? "switched" : ""}`}>
              {modeIcon(main.mode)}
            </span>
            <p>
              <strong>{main.mode.title}</strong>
              <span>{main.mode.detail}</span>
            </p>
          </div>
        )}
      </div>
      {side.length > 0 && <div className="annunciator-side">{side.map(alertBoard)}</div>}
    </div>
  );
}
