/** Geometry of the battery ring: 100 units around, clockwise from the top, so a unit is a percent. */

export const RING_R = 50;
/** Twenty segments of 5%. The gap is taken from the end of each. */
export const RING_DASHES = "4.1 0.9";
/** The inside of each segment, for drawing them hollow. */
export const RING_CORES = { strokeDasharray: "2.8 2.2", strokeDashoffset: "-0.65" };

export function ringPoint(radius: number, percent: number): readonly [number, number] {
  const turn = (percent / 100) * 2 * Math.PI;
  return [Math.sin(turn) * radius, -Math.cos(turn) * radius];
}

/** An arc from the top to `percent`, for use with `pathLength={percent}`. */
export function ringArc(radius: number, percent: number): string {
  const f = (value: number) => value.toFixed(2);
  const half = Math.min(percent, 100) / 2;
  const [mx, my] = ringPoint(radius, half);
  const [ex, ey] = ringPoint(radius, half * 2);
  return `M0 ${f(-radius)}A${radius} ${radius} 0 0 1 ${f(mx)} ${f(my)}A${radius} ${radius} 0 0 1 ${f(ex)} ${f(ey)}`;
}
