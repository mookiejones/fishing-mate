import { powerPolePose } from "../scene/boat/kinematics";
import type { PowerPoleState } from "../types";
import { DeployPoleIcon, StowPoleIcon } from "./icons";

/** Centimetres, water surface at y = 0, transom at x = 0, aft to the right. */
const PIVOT_Y = -32;
const ARM_GAP = 16;
const BOTTOM_Y = 84;
/** Water and bottom run on to the edge of the board, however wide it is. */
const FAR = 1400;

const PHASE_NOTE: Record<PowerPoleState, string> = {
  stowed: "Up and clear",
  deploying: "Going down",
  deployed: "In the bottom",
  stowing: "Coming up",
};

export default function PowerPoleGraphic({
  angleDeg,
  state,
  live = true,
}: {
  angleDeg: number;
  state: PowerPoleState;
  live?: boolean;
}) {
  const angle = Math.max(0, Math.min(90, angleDeg));
  const pose = powerPolePose(angle);
  const tipX = pose.carrier.z * 100;
  const tipY = PIVOT_Y - pose.carrier.y * 100;
  const moving = live && (state === "deploying" || state === "stowing");

  return (
    <div className={`pole-graphic pole-${state} ${live ? "" : "reading-stale not-live"}`}>
      <svg viewBox="-92 -290 186 405" preserveAspectRatio="xMinYMax meet" role="img" aria-label={live ? `Power-Pole ${state}, ${angle.toFixed(0)} degrees` : "Power-Pole angle unavailable"}>
        <rect className="pole-water" x="-120" y="0" width={FAR} height={BOTTOM_Y} />
        <rect className="pole-bottom" x="-120" y={BOTTOM_Y} width={FAR} height="80" />
        <path className="pole-surface" d={`M-120 0H${FAR}M-120 ${BOTTOM_Y}H${FAR}`} />
        <path className="pole-hull" d="M-120-60-10-52-4 14-120 24z" />
        <path className="pole-spikeline" d={`M${(tipX + 7).toFixed(1)} ${(PIVOT_Y - pose.spikeTopY * 100).toFixed(1)}V${(PIVOT_Y - pose.spikeBottomY * 100).toFixed(1)}`} />
        <path className="pole-arms" d={`M0 ${PIVOT_Y}L${tipX.toFixed(1)} ${tipY.toFixed(1)}M0 ${PIVOT_Y - ARM_GAP}L${tipX.toFixed(1)} ${(tipY - ARM_GAP).toFixed(1)}`} />
        <path className="pole-bracket" d={`M-9 ${PIVOT_Y + 9}H6V${PIVOT_Y - ARM_GAP - 9}H-9z`} />
      </svg>
      <p className="pole-read">
        <strong className="pole-state">{live ? state.toUpperCase() : "NO ANGLE"}</strong>
        <span className="pole-angle">
          {live ? `${angle.toFixed(0)}°` : "—"}
          {moving && <i className="pole-travel">{state === "stowing" ? <StowPoleIcon /> : <DeployPoleIcon />}</i>}
        </span>
        <span className="pole-note">{live ? PHASE_NOTE[state] : "Waiting for a live pole reading"}</span>
      </p>
    </div>
  );
}
