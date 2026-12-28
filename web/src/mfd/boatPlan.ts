/**
 * Top-down plan of the ActionCraft 1890 in metres, bow toward -y, starboard +x.
 *
 * Copied from scene/boat/hullGeometry.ts because importing it would pull
 * three.js into the Helm bundle. tests/instrument.test.ts keeps them equal.
 */

export const LOA_M = 5.77;
export const BEAM_M = 2.44;
const HALF_LOA = LOA_M / 2;

/** Bow mount of the trolling motor and stern bracket of the Power-Pole. */
export const MOTOR_MOUNT = { x: -0.16, y: HALF_LOA - 0.955 * LOA_M };
export const POLE_MOUNT = { x: -0.72, y: HALF_LOA + 0.09 };

/** The cockpit runs between these stations, with a casting deck at each end. */
export const COCKPIT_AFT_S = 0.2;
export const COCKPIT_FWD_S = 0.56;

const stationY = (s: number) => HALF_LOA - s * LOA_M;

/** Flush hatches on the fore and aft decks: center, width, and depth. */
export const HATCHES = [
  { cx: 0, cz: stationY(0.86), w: 0.44, d: 0.42 },
  { cx: 0, cz: stationY(0.68), w: 0.9, d: 0.62 },
  { cx: -0.62, cz: stationY(0.66), w: 0.34, d: 0.5 },
  { cx: 0.62, cz: stationY(0.66), w: 0.34, d: 0.5 },
  { cx: -0.5, cz: stationY(0.1), w: 0.52, d: 0.42 },
  { cx: 0.5, cz: stationY(0.1), w: 0.52, d: 0.42 },
  { cx: 0, cz: stationY(0.05), w: 0.3, d: 0.22 },
];

/** Half-beam at station s: 0 = transom, 1 = stem. */
export function halfBeam(s: number): number {
  if (s <= 0.5) {
    const u = s / 0.5;
    return 0.98 + (BEAM_M / 2 - 0.98) * Math.sin((u * Math.PI) / 2);
  }
  const u = Math.min(1, (s - 0.5) / 0.5);
  return Math.max(0.012, (BEAM_M / 2) * Math.pow(Math.max(0, 1 - Math.pow(u, 2.3)), 0.6));
}

/** Outline between two stations, inset from the sheer, as an SVG path. */
export function planPath(scale: number, from = 0, to = 1, inset = 0, steps = 28): string {
  const side = Array.from({ length: steps + 1 }, (_, i) => {
    const s = from + ((to - from) * i) / steps;
    const x = Math.max(0, halfBeam(s) - inset) * scale;
    const y = (HALF_LOA - s * LOA_M) * scale;
    return [x, y] as const;
  });
  const points = [...side, ...side.slice().reverse().map(([x, y]) => [-x, y] as const)];
  return `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}Z`;
}

/** Seams of every hatch, as one SVG path. */
export function hatchPath(scale: number): string {
  const f = (metres: number) => (metres * scale).toFixed(1);
  return HATCHES.map(({ cx, cz, w, d }) => `M${f(cx - w / 2)} ${f(cz - d / 2)}h${f(w)}v${f(d)}h${f(-w)}z`).join("");
}
