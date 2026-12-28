import { memo, useRef } from "react";
import { ipilotSteerTarget, powerPolePose } from "../scene/boat/kinematics";
import type { DaemonState } from "../types";
import { MOTOR_MOUNT, planPath, POLE_MOUNT } from "./boatPlan";
import { readingClass, readingLive } from "../status/freshness";
import { fmtLiveDeg, fmtLiveNumber, nearestTurn } from "./format";
import { CURRENT_GLYPH, FlowIcon, WIND_GLYPH } from "./icons";

/** SVG units per metre. The compass disc is 400 units across. */
const SCALE = 30;
/** The boat sits aft of center, so the motor's pull chevrons stay clear of a wind arrow dead ahead. */
const AFT = 13;
const HOLD_RING_M = 2.1;
const STOWED = 1;

const HULL = planPath(SCALE);
const DECK = planPath(SCALE, 0.02, 0.985, 0.13);
const COCKPIT = planPath(SCALE, 0.2, 0.56, 0.3);

const polar = (radius: number, deg: number) => {
  const rad = (deg * Math.PI) / 180;
  return `${(Math.sin(rad) * radius).toFixed(2)} ${(-Math.cos(rad) * radius).toFixed(2)}`;
};

const band = (inner: number, outer: number, from: number, to: number) =>
  `M${polar(outer, from)}A${outer} ${outer} 0 0 1 ${polar(outer, to)}L${polar(inner, to)}A${inner} ${inner} 0 0 0 ${polar(inner, from)}Z`;

/** Every other 10 degrees inked, like the border of a chart, so the edges are the scale. */
const CHART_BORDER = Array.from({ length: 18 }, (_, i) => band(187, 197, i * 20, i * 20 + 10)).join("");
const CARDINAL: Record<number, string> = { 0: "N", 90: "E", 180: "S", 270: "W" };

const CompassCard = memo(function CompassCard() {
  return (
    <>
      <path className="rose-border" d={CHART_BORDER} />
      {Array.from({ length: 12 }, (_, i) => i * 30).map((deg) => {
        const cardinal = CARDINAL[deg];
        return (
          <text
            key={deg}
            className={cardinal ? "rose-cardinal" : "rose-degree"}
            transform={`rotate(${deg})`}
            y={cardinal ? -157 : -161}
            textAnchor="middle"
          >
            {cardinal ?? String(deg).padStart(3, "0")}
          </text>
        );
      })}
    </>
  );
});

function useTurn(deg: number): number {
  const turn = useRef(deg);
  turn.current = nearestTurn(turn.current, deg);
  return turn.current;
}

function Flow({ className, turn, inward, glyph }: { className: string; turn: number; inward?: boolean; glyph: typeof WIND_GLYPH }) {
  return (
    <g className={`rose-turn ${className}`} style={{ transform: `rotate(${turn}deg)` }}>
      <g transform={`translate(0 -139) scale(1.2) ${inward ? "rotate(180)" : ""} translate(-12 -12)`}>
        <path d={glyph.solid} />
        <path className="flow-line" d={glyph.line} />
      </g>
    </g>
  );
}

function Motor({ state, live }: { state: DaemonState; live: boolean }) {
  const { motor } = state;
  const stowed = motor.stow_state === STOWED;
  const turnDeg = stowed ? 180 : (-ipilotSteerTarget(motor.steering) * 180) / Math.PI;
  const running = live && motor.prop_on && !stowed;
  const pulls = Math.max(1, Math.ceil(motor.speed / 3.4));
  return (
    <g transform={`translate(${MOTOR_MOUNT.x * SCALE} ${MOTOR_MOUNT.y * SCALE})`}>
      <g
        className={`plan-motor ${running ? "running" : ""} ${live ? "" : "unknown"} ${stowed ? "stowed" : ""}`}
        style={{ transform: `rotate(${turnDeg}deg)` }}
      >
        <path className="motor-body" d="M-7.5 10V-14a7.5 8 0 0 1 15 0V10a7.5 5 0 0 1-15 0z" />
        {running &&
          [0, 1, 2].slice(0, pulls).map((i) => (
            <path key={i} className={`pull pull-${i}`} d={`M-10 ${-25 - i * 9}L0 ${-34 - i * 9}L10 ${-25 - i * 9}`} />
          ))}
      </g>
    </g>
  );
}

function Pole({ state }: { state: DaemonState }) {
  const { angle_deg, state: phase } = state.power_pole;
  const reach = 8 + powerPolePose(angle_deg).carrier.z * SCALE * 1.35;
  return (
    <g className={`plan-pole ${phase}`} transform={`translate(${POLE_MOUNT.x * SCALE} ${POLE_MOUNT.y * SCALE})`}>
      <path className="pole-arm" d={`M0 0V${reach.toFixed(1)}`} />
      <rect className="pole-base" x="-6" y="-6" width="12" height="12" />
      {phase !== "stowed" && <circle className="pole-spike" cy={reach} r="8" />}
    </g>
  );
}

function SpotLockRing({ state }: { state: DaemonState }) {
  if (!state.motor.spot_lock) return null;
  const { boat } = state;
  const target = boat.spot_lock_target;
  const rad = (boat.heading_deg * Math.PI) / 180;
  const east = target ? target.x_m - boat.x_m : 0;
  const north = target ? target.y_m - boat.y_m : 0;
  const right = east * Math.cos(rad) - north * Math.sin(rad);
  const ahead = east * Math.sin(rad) + north * Math.cos(rad);
  const limit = Math.min(1, 1.6 / (Math.hypot(right, ahead) || 1));
  const r = HOLD_RING_M * SCALE;
  return (
    <g className="plan-hold" transform={`translate(${(right * limit * SCALE).toFixed(1)} ${(-ahead * limit * SCALE).toFixed(1)})`}>
      <circle r={r} />
      <path d={`M0 ${-r - 9}v18M0 ${r - 9}v18M${-r - 9} 0h18M${r - 9} 0h18`} />
    </g>
  );
}

/**
 * The boat, seen from above, inside a heading-up compass card. One picture of
 * what the motor, the pole, the wind, and the water are doing to it.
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

  return (
    <section className="instrument" aria-label="Navigation">
      <div className={readingClass(state, "heading", "read-hero read-hdg")}>
        <span className="read-label">HDG</span>
        <strong>{fmtLiveDeg(boat.heading_deg, headingLive)}</strong>
      </div>
      <div className={readingClass(state, "sog", "read-hero read-sog")}>
        <span className="read-label">SOG MPH</span>
        <strong>{fmtLiveNumber(boat.sog_mph, 1, sogLive)}</strong>
      </div>
      <svg
        className={`rose ${headingLive ? "" : "reading-stale"}`}
        viewBox="-206 -212 412 418"
        role="img"
        aria-label={`Heading ${fmtLiveDeg(boat.heading_deg, headingLive)}, course ${fmtLiveDeg(boat.cog_deg, cogLive)}`}
      >
        <circle className="rose-water" r="197" />
        <g className="rose-turn" style={{ transform: `rotate(${-heading}deg)` }}>
          <CompassCard />
        </g>
        <circle className="rose-edge" r="197" />
        <circle className="rose-edge" r="187" />
        {windLive && environment.wind_speed_mps >= 0.05 && <Flow className="rose-wind" turn={wind} inward glyph={WIND_GLYPH} />}
        {currentLive && environment.current_speed_mps >= 0.005 && <Flow className="rose-current" turn={current} glyph={CURRENT_GLYPH} />}
        <g transform={`translate(0 ${AFT})`}>
          <path className="plan-hull" d={HULL} />
          <path className="plan-line" d={DECK} />
          <path className="plan-line" d={COCKPIT} />
          <rect className="plan-solid" x="-11" y="7" width="22" height="15" rx="3" />
          <rect className="plan-solid" x="-7" y="88" width="14" height="20" rx="4" />
          <rect className="plan-hull" x="-13" y="74" width="26" height="21" />
          <SpotLockRing state={state} />
          <Pole state={state} />
          <Motor state={state} live={live && motorLive} />
        </g>
        <g className="rose-turn rose-cog" style={{ transform: `rotate(${cog}deg)` }}>
          <path d="M0-184l13 26-13-7-13 7z" />
        </g>
        <path className={`rose-lubber ${motor.autopilot_on && live && motorLive ? "locked" : ""}`} d="M-15-211h30L0-184z" />
      </svg>
      <dl className="read-list read-left">
        <div className={readingClass(state, "cog", "read-course")}>
          <dt>COG</dt>
          <dd>{fmtLiveDeg(boat.cog_deg, cogLive)}</dd>
        </div>
        <div className={readingClass(state, "depth", "read-depth")}>
          <dt>DEPTH</dt>
          <dd>
            {fmtLiveNumber(boat.depth_m, 1, depthLive)} <small>m</small>
          </dd>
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
          <dd>
            {fmtLiveNumber(environment.wind_speed_mps, 1, windLive)} <small>m/s</small>
          </dd>
        </div>
        <div className={readingClass(state, "current")}>
          <dt>
            <FlowIcon glyph={CURRENT_GLYPH} /> CURRENT
          </dt>
          <dd>
            {fmtLiveNumber(environment.current_speed_mps, 2, currentLive)} <small>m/s</small>
          </dd>
        </div>
        <div className={readingClass(state, "position", "read-fix")}>
          <dt>LON</dt>
          <dd>{fmtLiveNumber(boat.lon, 5, positionLive)}</dd>
        </div>
      </dl>
    </section>
  );
}
