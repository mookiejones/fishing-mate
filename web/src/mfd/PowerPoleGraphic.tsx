import { memo, type ReactNode } from "react";
import { POLE_GEOMETRY, powerPolePose } from "../scene/boat/kinematics";
import type { PowerPoleState } from "../types";
import Figure from "./Figure";
import { DeployPoleIcon, StowPoleIcon } from "./icons";

/** Centimetres, water surface at y = 0, transom at x = 0, aft to the right. */
const LEFT = 92;
const TOP = 290;
const WIDTH = 186;
const HEIGHT = 405;
const VIEW_BOX = `${-LEFT} ${-TOP} ${WIDTH} ${HEIGHT}`;
const ARM = POLE_GEOMETRY.armLength * 100;
const PIVOT_Y = -32;
const UPPER_Y = PIVOT_Y - POLE_GEOMETRY.armSpacing * 100;
const BOTTOM_Y = 84;
/** Water and bottom run on to the edge of the board, however wide it is. */
const FAR = 1400;

const DEG = 180 / Math.PI;
const UP_DEG = POLE_GEOMETRY.stowedElevationRad * DEG;
const DOWN_DEG = POLE_GEOMETRY.deployedElevationRad * DEG;
const SCALE_R = 106;

/** Where a point of the drawing sits in its box, as a transform origin or a polygon corner. */
const at = (x: number, y: number) => `${(((x + LEFT) / WIDTH) * 100).toFixed(3)}% ${(((y + TOP) / HEIGHT) * 100).toFixed(3)}%`;
/** A point `radius` out from the lower pivot, `elevation` degrees above aft. */
const out = (radius: number, elevation: number) =>
  [Math.cos(elevation / DEG) * radius, PIVOT_Y - Math.sin(elevation / DEG) * radius] as const;
const draw = ([x, y]: readonly [number, number]) => `${x.toFixed(1)} ${y.toFixed(1)}`;
const arc = (radius: number, from: number, to: number) => `M${draw(out(radius, from))}A${radius} ${radius} 0 0 1 ${draw(out(radius, to))}`;

const LOWER_PIVOT = at(0, PIVOT_Y);
const UPPER_PIVOT = at(0, UPPER_Y);
const CARRIER = at(ARM, PIVOT_Y);
/** Shows the swept arc only between fully up and where it has got to. */
const SWEEP_WINDOW = `polygon(${[[0, PIVOT_Y] as const, out(200, UP_DEG), out(260, UP_DEG - 60), out(200, DOWN_DEG)].map(([x, y]) => at(x, y)).join(", ")})`;

const TICKS = [0, 15, 30, 45, 60, 75, 90]
  .map((deg) => {
    const elevation = UP_DEG + ((DOWN_DEG - UP_DEG) * deg) / 90;
    return `M${draw(out(SCALE_R + 7, elevation))}L${draw(out(SCALE_R + (deg % 45 ? 14 : 21), elevation))}`;
  })
  .join("");

const RIPPLES = `M-120 0${"q9-5 18 0t18 0".repeat(Math.ceil((FAR + 120) / 36))}`;
const SAND_LINE = `M-120 ${BOTTOM_Y}${"q26-6 52 0t52 0".repeat(Math.ceil((FAR + 120) / 104))}`;
/** Sand is stippled on a chart. */
const GRAINS = Array.from({ length: Math.ceil((FAR + 120) / 23) }, (_, i) => `M${-116 + i * 23} ${BOTTOM_Y + 11 + ((i * 7) % 5) * 4}h.1`).join("");

const PHASE_NOTE: Record<PowerPoleState, string> = {
  stowed: "Up and clear",
  deploying: "Going down",
  deployed: "In the bottom",
  stowing: "Coming up",
};

function Sheet({ className = "", turn, about, children }: { className?: string; turn?: number; about?: string; children: ReactNode }) {
  return (
    <svg
      className={`sheet ${className}`}
      viewBox={VIEW_BOX}
      style={turn == null ? undefined : { transform: `rotate(${turn}deg)`, transformOrigin: about }}
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

const Scenery = memo(function Scenery() {
  return (
    <Sheet className="pole-scenery">
      <rect className="pole-water" x="-120" y="0" width={FAR} height={BOTTOM_Y + 6} />
      <path className="pole-bottom" d={`${SAND_LINE}V200H-120z`} />
      <path className="pole-grains" d={GRAINS} />
      <path className="pole-surface" d={RIPPLES} />
      <path className="pole-sand" d={SAND_LINE} />
      <path className="pole-hull" d="M-120-60-10-52-4 14-120 24z" />
      <path className="pole-stripe" d="M-120-46-9-39" />
      <path className="pole-track" d={arc(SCALE_R, UP_DEG, DOWN_DEG)} />
      <path className="pole-ticks" d={TICKS} />
    </Sheet>
  );
});

/** The arms are both the picture and the needle. The spike hangs from the lower arm and turns back by the same angle, so it stays plumb. */
function Linkage({ angle }: { angle: number }) {
  const elevation = powerPolePose(angle).armElevation * DEG;
  return (
    <>
      <div className="sheet pole-sweep" style={{ clipPath: SWEEP_WINDOW }}>
        <Sheet className="turns" turn={UP_DEG - elevation} about={LOWER_PIVOT}>
          <path className="sweep-edge" d={arc(SCALE_R, UP_DEG + (UP_DEG - DOWN_DEG), UP_DEG)} />
          <path className="sweep-fill" d={arc(SCALE_R, UP_DEG + (UP_DEG - DOWN_DEG), UP_DEG)} />
        </Sheet>
      </div>
      <Sheet className="turns" turn={-elevation} about={UPPER_PIVOT}>
        <rect className="pole-arm" x="-4" y={UPPER_Y - 4.5} width={ARM + 8} height="9" rx="4.5" />
      </Sheet>
      <div className="sheet turns" style={{ transform: `rotate(${-elevation}deg)`, transformOrigin: LOWER_PIVOT }}>
        <Sheet>
          <rect className="pole-arm" x="-4" y={PIVOT_Y - 4.5} width={ARM + 8} height="9" rx="4.5" />
        </Sheet>
        <Sheet className="turns" turn={elevation} about={CARRIER}>
          <path
            className="pole-spike"
            d={`M${ARM + 2.5} ${PIVOT_Y - POLE_GEOMETRY.spikeAbove * 100}h9V${PIVOT_Y + POLE_GEOMETRY.spikeBelow * 100 - 12}l-4.5 12-4.5-12z`}
          />
          <rect className="pole-carrier" x={ARM - 6} y={UPPER_Y - 7} width="20" height={PIVOT_Y - UPPER_Y + 14} rx="3" />
        </Sheet>
      </div>
    </>
  );
}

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
  const moving = live && (state === "deploying" || state === "stowing");

  return (
    <div className={`pole-graphic pole-${state} ${live ? "" : "reading-stale not-live"}`}>
      <div className="pole-rig" role="img" aria-label={live ? `Power-Pole ${state}, ${angle.toFixed(0)} degrees` : "Power-Pole angle unavailable"}>
        <Scenery />
        {live && <Linkage angle={angle} />}
        <Sheet>
          <path className="pole-bracket" d={`M-9 ${PIVOT_Y + 9}H6V${UPPER_Y - 9}H-9z`} />
        </Sheet>
      </div>
      <p className="pole-read">
        <strong className="pole-state">{live ? state.toUpperCase() : "NO ANGLE"}</strong>
        <span className="pole-angle">
          {moving && <i className={`pole-travel travel-${state === "stowing" ? "up" : "down"}`}>{state === "stowing" ? <StowPoleIcon /> : <DeployPoleIcon />}</i>}
          {live ? <Figure text={`${angle.toFixed(0)}°`} /> : "—"}
        </span>
        <span className="pole-note">{live ? PHASE_NOTE[state] : "Waiting for a live pole reading"}</span>
      </p>
    </div>
  );
}
