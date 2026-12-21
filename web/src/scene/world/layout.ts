// Stylized Thousand Islands (Banana River, Cocoa Beach) stage. Positions are
// world metres around the sim origin (x east, z = -north). This is a dressing
// layout, not charted geography; see docs/3d-environment-thousand-islands.md.

export interface Island {
  x: number;
  z: number;
  r: number;
  seed: number;
}

export const ISLANDS: Island[] = [
  { x: 46, z: 34, r: 14, seed: 1 },
  { x: -40, z: 44, r: 11, seed: 2 },
  { x: 72, z: -62, r: 17, seed: 3 },
  { x: -66, z: -64, r: 14, seed: 4 },
  { x: 8, z: 80, r: 20, seed: 5 },
  { x: -18, z: -86, r: 15, seed: 6 },
  { x: 118, z: 18, r: 22, seed: 7 },
  { x: -108, z: 14, r: 20, seed: 8 },
  { x: 34, z: -118, r: 18, seed: 9 },
  { x: -86, z: 92, r: 17, seed: 10 },
  { x: 98, z: 96, r: 16, seed: 11 },
  { x: 150, z: -72, r: 21, seed: 12 },
];

/** Dredged channel band (deeper water) running east-west north of the start. */
export const CHANNEL = { zMin: -34, zMax: -12, depthBonus: 1.6 };

export interface Marker {
  x: number;
  z: number;
  kind: "red" | "green";
  label: string;
}

// Red-right-returning: red triangles (even) on the south edge, green squares (odd) north.
export const MARKERS: Marker[] = [-70, -25, 20, 65, 110].flatMap((x, i) => [
  { x, z: CHANNEL.zMax + 1.5, kind: "red" as const, label: String(2 * (i + 1) + 10) },
  { x: x + 8, z: CHANNEL.zMin - 1.5, kind: "green" as const, label: String(2 * (i + 1) + 9) },
]);

export interface CrabBuoy {
  x: number;
  z: number;
  colors: [string, string];
}

export const CRAB_BUOYS: CrabBuoy[] = [
  { x: 14, z: 16, colors: ["#ff7a1a", "#ffffff"] },
  { x: 22, z: 21, colors: ["#ff7a1a", "#ffffff"] },
  { x: -18, z: 9, colors: ["#ffe14d", "#2a6bd1"] },
  { x: 30, z: -4, colors: ["#ffffff", "#2fae5a"] },
];

export const SUN_DIRECTION: [number, number, number] = [0.52, 0.62, 0.58];
