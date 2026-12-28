import { memo, useRef, type CSSProperties, type ReactNode } from "react";
import { ipilotSteerTarget, powerPolePose } from "../scene/boat/kinematics";
import { readingClass, readingLive } from "../status/freshness";
import type { DaemonState } from "../types";
import { COCKPIT_AFT_S, COCKPIT_FWD_S, hatchPath, MOTOR_MOUNT, planPath, POLE_MOUNT } from "./boatPlan";
import Figure from "./Figure";
import { fmtLiveDeg, fmtLiveNumber, nearestTurn } from "./format";
import { CURRENT_GLYPH, FlowIcon, WIND_GLYPH } from "./icons";
import { useChanges } from "./motion";

/** SVG units per metre. The compass disc is 400 units across. */
const SCALE = 30;
/** The boat sits aft of center, so the motor's pull chevrons stay clear of a wind arrow dead ahead. */
const AFT = 13;
const HOLD_RING_M = 2.1;
const STOWED = 1;

const LEFT = 206;
const TOP = 212;
const WIDTH = 412;
const HEIGHT = 418;

/** Part of the drawing: left, top, width, and height, measured from the middle of the disc. */
type Box = readonly [x: number, y: number, width: number, height: number];
const DISC: Box = [-LEFT, -TOP, WIDTH, HEIGHT];

const pct = (value: number, of: number) => `${((value / of) * 100).toFixed(3)}%`;
/** Puts a layer over its part of the drawing, turning about a point that may be outside it. */
const place = ([x, y, width, height]: Box, [px, py]: readonly [number, number] = [0, 0]): CSSProperties => ({
  left: pct(x + LEFT, WIDTH),
  top: pct(y + TOP, HEIGHT),
  width: pct(width, WIDTH),
  height: pct(height, HEIGHT),
  transformOrigin: `${pct(px - x, width)} ${pct(py - y, height)}`,
});

const polar = (radius: number, deg: number) => {
  const rad = (deg * Math.PI) / 180;
  return `${(Math.sin(rad) * radius).toFixed(2)} ${(-Math.cos(rad) * radius).toFixed(2)}`;
};
const every = (step: number) => Array.from({ length: 360 / step }, (_, i) => i * step);

const RIM = 197;
const BAND = 187;
/** Star points and the ring they touch. Inside it is the boat; outside it are the wind and current arrows. */
const STAR = 121;

const band = (inner: number, outer: number, from: number, to: number) =>
  `M${polar(outer, from)}A${outer} ${outer} 0 0 1 ${polar(outer, to)}L${polar(inner, to)}A${inner} ${inner} 0 0 0 ${polar(inner, from)}Z`;

/** Every other 10 degrees inked, like the border of a chart, so the edges are the scale. */
const CHART_BORDER = every(20)
  .map((deg) => band(BAND, RIM, deg, deg + 10))
  .join("");
const TICKS = every(5)
  .map((deg) => `M${polar(BAND, deg)}L${polar(deg % 10 ? 182 : 179, deg)}`)
  .join("");
const RHUMBS = every(22.5)
  .map((deg) => `M${polar(20, deg)}L${polar(176, deg)}`)
  .join("");

/** One side of four star points: center, shoulder, tip. The two sides are inked differently, as on a printed rose. */
const starSide = (tip: number, shoulder: number, first: number, side: number) =>
  every(90)
    .map((deg) => `M0 0L${polar(shoulder, deg + first + side)}L${polar(tip, deg + first)}Z`)
    .join("");
const STAR_LIGHT = [starSide(82, 34, 45, -45), starSide(STAR, 34, 0, -45)];
const STAR_DARK = [starSide(82, 34, 45, 45), starSide(STAR, 34, 0, 45)];
const CARDINAL: Record<number, string> = { 0: "N", 90: "E", 180: "S", 270: "W" };

/** Everything round, so it can turn with the heading and still be one layer. */
const CompassCard = memo(function CompassCard() {
  return (
    <>
      <circle className="rose-water" r={RIM} />
      <circle className="rose-shallow" r={STAR} />
      <path className="rose-rhumbs" d={RHUMBS} />
      {STAR_LIGHT.map((light, i) => (
        <g key={light}>
          <path className="star-light" d={light} />
          <path className="star-dark" d={STAR_DARK[i]} />
        </g>
      ))}
      <path className="rose-border" d={CHART_BORDER} />
      <path className="rose-ticks" d={TICKS} />
      {every(30).map((deg) => {
        const cardinal = CARDINAL[deg];
        return (
          <text
            key={deg}
            className={cardinal ? "rose-cardinal" : "rose-degree"}
            transform={`rotate(${deg})`}
            y={cardinal ? -151 : -158}
            textAnchor="middle"
          >
            {cardinal ?? String(deg).padStart(3, "0")}
          </text>
        );
      })}
      <circle className="rose-edge" r={RIM} />
      <circle className="rose-edge" r={BAND} />
    </>
  );
});

const HULL = planPath(SCALE);
const FORE_DECK = planPath(SCALE, COCKPIT_FWD_S, 0.985, 0.13);
const AFT_DECK = planPath(SCALE, 0.02, COCKPIT_AFT_S, 0.13);
const COCKPIT = planPath(SCALE, COCKPIT_AFT_S, COCKPIT_FWD_S, 0.26);
const HATCH_SEAMS = hatchPath(SCALE);

/** The ActionCraft from above: casting decks, cooler, console, poling platform, and outboard. */
const BoatPlan = memo(function BoatPlan() {
  return (
    <g transform={`translate(0 ${AFT})`}>
      <path className="plan-shade" d={HULL} transform="translate(5 6)" />
      <rect className="plan-solid" x="-8.5" y="86" width="17" height="24" rx="5" />
      <path className="plan-hull" d={HULL} />
      <path className="plan-deck" d={FORE_DECK} />
      <path className="plan-deck" d={AFT_DECK} />
      <path className="plan-line" d={COCKPIT} />
      <path className="plan-seam" d={HATCH_SEAMS} />
      <rect className="plan-fitting" x="-10.8" y="-10.8" width="21.6" height="12.6" rx="2" />
      <rect className="plan-solid" x="-11.1" y="6.3" width="22.2" height="18.6" rx="3.5" />
      <path className="plan-glass" d="M-7.5 10.2h15" />
      <circle className="plan-glass" cx="-2.4" cy="18.6" r="3.4" />
      <rect className="plan-fitting" x="-12.9" y="77.8" width="25.8" height="21.6" rx="1.5" />
      <path className="plan-line" d="M-12.9 83.2h25.8M-12.9 88.6h25.8M-12.9 94h25.8" />
    </g>
  );
});

/**
 * One layer of the instrument. Each is its own element, because an iPad moves
 * whole elements on the GPU but not shapes inside one drawing. It blends every
 * pixel of a layer, drawn on or not, so a layer is only as big as its drawing.
 */
function Sheet({ box, className = "", turn, children }: { box: Box; className?: string; turn?: number; children: ReactNode }) {
  return (
    <svg
      className={`sheet ${className}`}
      viewBox={box.join(" ")}
      style={turn == null ? place(box) : { ...place(box), transform: `rotate(${turn}deg)` }}
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

function useTurn(deg: number): number {
  const turn = useRef(deg);
  turn.current = nearestTurn(turn.current, deg);
  return turn.current;
}

function Flow({ className, turn, inward, glyph }: { className: string; turn: number; inward?: boolean; glyph: typeof WIND_GLYPH }) {
  return (
    <Sheet box={[-20, -160, 40, 40]} className={`turns ${className}`} turn={turn}>
      <g transform="translate(0 -140)">
        <circle className="flow-puck" r="17.5" />
        <g transform={`scale(1.12) ${inward ? "rotate(180)" : ""} translate(-12 -12)`}>
          <path className="flow-head" d={glyph.solid} />
          <path className="flow-line" d={glyph.line} />
        </g>
      </g>
    </Sheet>
  );
}

const MOUNT_X = MOTOR_MOUNT.x * SCALE;
const MOUNT_Y = MOTOR_MOUNT.y * SCALE + AFT;
/** The motor and up to three pull chevrons ahead of it, measured from the mount. */
const MOTOR: Box = [-14, -66, 28, 84];
const MOTOR_PLACE = place([MOUNT_X + MOTOR[0], MOUNT_Y + MOTOR[1], MOTOR[2], MOTOR[3]], [MOUNT_X, MOUNT_Y]);
const PULL_HEIGHT = 20;

function Motor({ state, live }: { state: DaemonState; live: boolean }) {
  const { motor } = state;
  const stowed = motor.stow_state === STOWED;
  const turnDeg = stowed ? 180 : (-ipilotSteerTarget(motor.steering) * 180) / Math.PI;
  const running = live && motor.prop_on && !stowed;
  const pulls = Math.min(3, Math.max(1, Math.ceil(motor.speed / 3.4)));
  return (
    <div
      className={`sheet turns plan-motor ${running ? "running" : ""} ${live ? "" : "unknown"} ${stowed ? "stowed" : ""}`}
      style={{ ...MOTOR_PLACE, transform: `rotate(${turnDeg}deg)` }}
    >
      <svg className="sheet" viewBox={MOTOR.join(" ")} aria-hidden="true" focusable="false">
        <path className="motor-body" d="M-7.5 10V-14a7.5 8 0 0 1 15 0V10a7.5 5 0 0 1-15 0z" />
      </svg>
      {running &&
        Array.from({ length: pulls }, (_, i) => (
          <svg
            key={i}
            className={`pull pull-${i + 1}`}
            viewBox={`-14 -14 28 ${PULL_HEIGHT}`}
            style={{ top: pct(-45 - i * 10 - MOTOR[1], MOTOR[3]), height: pct(PULL_HEIGHT, MOTOR[3]) }}
            aria-hidden="true"
            focusable="false"
          >
            <path d="M-10 2L0-7L10 2" />
          </svg>
        ))}
    </div>
  );
}

const POLE_X = POLE_MOUNT.x * SCALE;
const POLE_Y = POLE_MOUNT.y * SCALE + AFT;

function Pole({ state }: { state: DaemonState }) {
  const { angle_deg, state: phase } = state.power_pole;
  const reach = 8 + powerPolePose(angle_deg).carrier.z * SCALE * 1.35;
  return (
    <Sheet box={[POLE_X - 14, POLE_Y - 10, 28, 80]} className="plan-pole">
      <g transform={`translate(${POLE_X} ${POLE_Y})`}>
        {readingLive(state, "power_pole") && (
          <>
            <path className="pole-reach" d={`M0 0V${reach.toFixed(1)}`} />
            {phase !== "stowed" && <circle className="pole-foot" cy={reach} r="8" />}
          </>
        )}
        <rect className="pole-base" x="-6" y="-6" width="12" height="12" rx="1.5" />
      </g>
    </Sheet>
  );
}

const RING = HOLD_RING_M * SCALE;
const RING_SIZE = 2 * (RING + 12);
const RING_PLACE = place([-RING_SIZE / 2, AFT - RING_SIZE / 2, RING_SIZE, RING_SIZE]);

function SpotLockRing({ state }: { state: DaemonState }) {
  const { boat } = state;
  const target = boat.spot_lock_target;
  const rad = (boat.heading_deg * Math.PI) / 180;
  const east = target ? target.x_m - boat.x_m : 0;
  const north = target ? target.y_m - boat.y_m : 0;
  const right = east * Math.cos(rad) - north * Math.sin(rad);
  const ahead = east * Math.sin(rad) + north * Math.cos(rad);
  const limit = Math.min(1, 1.6 / (Math.hypot(right, ahead) || 1)) * SCALE;
  return (
    <div className="sheet turns" style={{ ...RING_PLACE, transform: `translate(${pct(right * limit, RING_SIZE)}, ${pct(-ahead * limit, RING_SIZE)})` }}>
      <svg className="sheet hold-ring" viewBox={`${-RING_SIZE / 2} ${-RING_SIZE / 2} ${RING_SIZE} ${RING_SIZE}`} aria-hidden="true" focusable="false">
        <circle className="hold-casing" r={RING} />
        <circle r={RING} />
        <path d={`M0 ${-RING - 9}v18M0 ${RING - 9}v18M${-RING - 9} 0h18M${RING - 9} 0h18`} />
      </svg>
    </div>
  );
}

/** A reading in digits that slide when it changes, or a dash when it is not live. */
function Reading({ text, live, unit }: { text: string; live: boolean; unit?: string }) {
  return (
    <dd>
      {live ? <Figure text={text} /> : text} {live && unit && <small>{unit}</small>}
    </dd>
  );
}

/**
 * The boat, seen from above, inside a heading-up compass card. One picture of
 * what the motor, the pole, the wind, and the water are doing to it.
 *
 * Course, wind, and current are drawn relative to the bow, so without a live
 * heading there is nowhere true to point them and they are left off.
 */
export default function BoatInstrument({ state, live, motorLive }: { state: DaemonState; live: boolean; motorLive: boolean }) {
  const { boat, environment, motor } = state;
  const headingLive = readingLive(state, "heading");
  const sogLive = readingLive(state, "sog");
  const cogLive = readingLive(state, "cog");
  const depthLive = readingLive(state, "depth");
  const positionLive = readingLive(state, "position");
  const windLive = readingLive(state, "wind");
  const currentLive = readingLive(state, "current");
  const heading = useTurn(boat.heading_deg);
  const cog = useTurn(boat.cog_deg - boat.heading_deg);
  const wind = useTurn(environment.wind_from_deg - boat.heading_deg);
  const current = useTurn(environment.current_to_deg - boat.heading_deg);
  const holds = useChanges(motor.spot_lock);
  const headingHeld = motor.autopilot_on && live && motorLive;

  return (
    <section className="instrument board" aria-label="Navigation">
      <div className="dial">
        <div
          className={`rose ${headingLive ? "" : "rose-blank"}`}
          role="img"
          aria-label={`Heading ${fmtLiveDeg(boat.heading_deg, headingLive)}, course ${fmtLiveDeg(boat.cog_deg, cogLive)}`}
        >
          {headingLive ? (
            <Sheet box={DISC} className="turns rose-card" turn={-heading}>
              <CompassCard />
            </Sheet>
          ) : (
            <Sheet box={DISC}>
              <circle className="rose-edge" r={RIM} />
            </Sheet>
          )}
          {headingLive && cogLive && (
            <Sheet box={[-16, -187, 32, 189]} className="turns rose-cog" turn={cog}>
              <path className="cog-line" d="M0 0V-160" />
              <path className="cog-head" d="M0-184l13 26-13-7-13 7z" />
            </Sheet>
          )}
          {headingLive && windLive && environment.wind_speed_mps >= 0.05 && <Flow className="rose-wind" turn={wind} inward glyph={WIND_GLYPH} />}
          {headingLive && currentLive && environment.current_speed_mps >= 0.005 && <Flow className="rose-current" turn={current} glyph={CURRENT_GLYPH} />}
          <Sheet box={[-42, -78, 90, 206]} className="rose-boat">
            <BoatPlan />
          </Sheet>
          <Pole state={state} />
          {motor.spot_lock && <SpotLockRing key={holds} state={state} />}
          <Motor state={state} live={live && motorLive} />
          <Sheet box={[-28, -214, 56, 40]} className={`rose-lubber ${headingHeld ? "locked" : ""}`}>
            {headingHeld && <path className="lubber-rails" d="M-23-207v29M23-207v29" />}
            <path className="lubber" d="M-15-211h30L0-184z" />
          </Sheet>
        </div>
        <div className={readingClass(state, "heading", "read-hero read-hdg")}>
          <span className="read-label">HDG</span>
          <strong>{headingLive ? <Figure text={fmtLiveDeg(boat.heading_deg, true)} /> : fmtLiveDeg(boat.heading_deg, false)}</strong>
        </div>
        <div className={readingClass(state, "sog", "read-hero read-sog")}>
          <span className="read-label">SOG MPH</span>
          <strong>{sogLive ? <Figure text={boat.sog_mph.toFixed(1)} /> : "—"}</strong>
        </div>
        <dl className="read-list read-left">
          <div className={readingClass(state, "cog", "read-course")}>
            <dt>COG</dt>
            <Reading text={fmtLiveDeg(boat.cog_deg, cogLive)} live={cogLive} />
          </div>
          <div className={readingClass(state, "depth", "read-depth")}>
            <dt>DEPTH</dt>
            <Reading text={fmtLiveNumber(boat.depth_m, 1, depthLive)} live={depthLive} unit="m" />
          </div>
          <div className={readingClass(state, "position", "read-fix")}>
            <dt>LAT</dt>
            <dd>{fmtLiveNumber(boat.lat, 5, positionLive)}</dd>
          </div>
        </dl>
        <dl className="read-list read-right">
          <div className={readingClass(state, "wind")}>
            <dt>
              <FlowIcon glyph={WIND_GLYPH} /> WIND
            </dt>
            <Reading text={fmtLiveNumber(environment.wind_speed_mps, 1, windLive)} live={windLive} unit="m/s" />
          </div>
          <div className={readingClass(state, "current")}>
            <dt>
              <FlowIcon glyph={CURRENT_GLYPH} /> CURRENT
            </dt>
            <Reading text={fmtLiveNumber(environment.current_speed_mps, 2, currentLive)} live={currentLive} unit="m/s" />
          </div>
          <div className={readingClass(state, "position", "read-fix")}>
            <dt>LON</dt>
            <dd>{fmtLiveNumber(boat.lon, 5, positionLive)}</dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
