/**
 * Outlines for the shaped control plates, in the button's own pixels so the
 * inset reflective line stays parallel to the edge at any size.
 */

export type PlateShape = "left" | "right" | "up" | "down" | "octagon";
export type Point = readonly [number, number];

/** Corner cut that makes a square octagon regular: 1 - 1/sqrt(2). */
const OCTAGON_CUT = 1 - Math.SQRT1_2;

/** Convex outline, clockwise on screen (y down). */
export function platePoints(shape: PlateShape, width: number, height: number): Point[] {
  const w = width;
  const h = height;
  if (shape === "octagon") {
    const c = Math.min(w, h) * OCTAGON_CUT;
    return [
      [c, 0],
      [w - c, 0],
      [w, c],
      [w, h - c],
      [w - c, h],
      [c, h],
      [0, h - c],
      [0, c],
    ];
  }
  if (shape === "up" || shape === "down") {
    const tip = Math.min(h * 0.3, w * 0.16);
    const up: Point[] = [
      [w / 2, 0],
      [w, tip],
      [w, h],
      [0, h],
      [0, tip],
    ];
    return shape === "up" ? up : up.map(([x, y]) => [w - x, h - y] as const);
  }
  const tip = Math.min(w * 0.24, h * 0.42);
  const right: Point[] = [
    [0, 0],
    [w - tip, 0],
    [w, h / 2],
    [w - tip, h],
    [0, h],
  ];
  return shape === "right" ? right : right.map(([x, y]) => [w - x, h - y] as const);
}

/** Parallel inset of a convex clockwise polygon. */
export function insetPolygon(points: Point[], distance: number): Point[] {
  const lines = points.map((a, i) => {
    const b = points[(i + 1) % points.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy) || 1;
    return {
      x: a[0] - (dy / length) * distance,
      y: a[1] + (dx / length) * distance,
      dx: dx / length,
      dy: dy / length,
    };
  });
  return lines.map((next, i) => {
    const prev = lines[(i + lines.length - 1) % lines.length];
    const cross = prev.dx * next.dy - prev.dy * next.dx;
    const t = ((next.x - prev.x) * next.dy - (next.y - prev.y) * next.dx) / (cross || 1);
    return [prev.x + prev.dx * t, prev.y + prev.dy * t] as const;
  });
}

/** SVG path with each corner eased over `radius` px. */
export function roundedPath(points: Point[], radius: number): string {
  const n = points.length;
  const f = (value: number) => value.toFixed(1);
  const toward = (from: Point, to: Point): Point => {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    const d = Math.min(radius, length / 2);
    return [from[0] + ((to[0] - from[0]) / length) * d, from[1] + ((to[1] - from[1]) / length) * d];
  };
  const parts = points.map((corner, i) => {
    const start = toward(corner, points[(i + n - 1) % n]);
    const end = toward(corner, points[(i + 1) % n]);
    return `${i === 0 ? "M" : "L"}${f(start[0])} ${f(start[1])}Q${f(corner[0])} ${f(corner[1])} ${f(end[0])} ${f(end[1])}`;
  });
  return `${parts.join("")}Z`;
}

export function platePath(shape: PlateShape, width: number, height: number, inset: number, radius: number): string {
  return roundedPath(insetPolygon(platePoints(shape, width, height), inset), radius);
}
