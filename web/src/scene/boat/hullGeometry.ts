import * as THREE from "three";

// Boat-local frame: bow toward -Z, starboard +X, up +Y, waterline at y = 0.
// 1994 ActionCraft 1890 Flatsmaster: 18'11" LOA x 8'0" beam.
export const LOA_M = 5.77;
export const BEAM_M = 2.44;
export const HALF_LOA = LOA_M / 2;
const MAX_HALF_BEAM = BEAM_M / 2;

export const GUNWALE_W = 0.26;
export const COCKPIT_AFT_S = 0.2;
export const COCKPIT_FWD_S = 0.56;
export const COCKPIT_DEPTH = 0.32;

/** Station parameter s: 0 = transom, 1 = bow stem. */
export function stationZ(s: number): number {
  return HALF_LOA - s * LOA_M;
}

export function stationAtZ(z: number): number {
  return THREE.MathUtils.clamp((HALF_LOA - z) / LOA_M, 0, 1);
}

/** Planform half-beam at the sheer: wide flats stern, flared fine entry. */
export function halfBeam(s: number): number {
  if (s <= 0.5) {
    const u = s / 0.5;
    return 0.98 + (MAX_HALF_BEAM - 0.98) * Math.sin((u * Math.PI) / 2);
  }
  const u = Math.min(1, (s - 0.5) / 0.5);
  return Math.max(0.012, MAX_HALF_BEAM * Math.pow(Math.max(0, 1 - Math.pow(u, 2.3)), 0.6));
}

/** Sheerline: low aft freeboard sweeping up to the flared bow. */
export function sheerY(s: number): number {
  return 0.52 + 0.17 * Math.pow(s, 2.2);
}

/** Keel line: shallow flats draft aft, forefoot lifting into the stem. */
export function keelY(s: number): number {
  const u = Math.max(0, (s - 0.58) / 0.42);
  return -0.2 + 0.52 * u * u;
}

/** Modified-V deadrise, flatter aft for shallow running, sharper forward. */
function deadriseRad(s: number): number {
  const deg = s < 0.7 ? 9 + (s / 0.7) * 13 : 22 + ((s - 0.7) / 0.3) * 16;
  return THREE.MathUtils.degToRad(deg);
}

export function deckY(s: number): number {
  return sheerY(s) + 0.004;
}

export function cockpitFloorY(s: number): number {
  return sheerY(s) - COCKPIT_DEPTH;
}

/** Starboard half cross-section from keel to sheer (x >= 0). */
function sectionHalf(s: number): THREE.Vector2[] {
  const hb = halfBeam(s);
  const sy = sheerY(s);
  const ky = keelY(s);
  const cw = hb * 0.86;
  const tan = Math.tan(deadriseRad(s));
  const cy = Math.min(ky + cw * tan, sy - 0.1);
  const mid = new THREE.Vector2(cw * 0.5, ky + cw * 0.5 * tan * 0.86);
  const chineLip = new THREE.Vector2(cw + 0.03 * Math.min(1, hb), cy + 0.012);
  const topsideMid = new THREE.Vector2((cw + hb) / 2 + 0.018 * Math.min(1, hb), (cy + sy) / 2);
  return [new THREE.Vector2(0, ky), mid, new THREE.Vector2(cw, cy), chineLip, topsideMid, new THREE.Vector2(hb, sy)];
}

function finish(positions: number[], indices: number[], uvScale = 1.6): THREE.BufferGeometry {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const uvs: number[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    uvs.push(positions[i] * uvScale, positions[i + 2] * uvScale);
  }
  geom.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/** Hull shell (port sheer -> keel -> starboard sheer) plus a flat transom. */
export function buildHullGeometry(stations = 72): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  let ringSize = 0;
  for (let i = 0; i <= stations; i += 1) {
    const s = i / stations;
    const z = stationZ(s);
    const half = sectionHalf(s);
    const ring = [...half.slice(1).reverse().map((p) => new THREE.Vector2(-p.x, p.y)), ...half];
    ringSize = ring.length;
    for (const p of ring) positions.push(p.x, p.y, z);
  }
  for (let i = 0; i < stations; i += 1) {
    for (let j = 0; j < ringSize - 1; j += 1) {
      const a = i * ringSize + j;
      const b = a + 1;
      const c = a + ringSize;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  // Transom cap: fan from a centre point at s = 0.
  const centre = positions.length / 3;
  positions.push(0, (keelY(0) + sheerY(0)) / 2, HALF_LOA);
  for (let j = 0; j < ringSize - 1; j += 1) indices.push(centre, j + 1, j);
  return finish(positions, indices, 1);
}

type XFn = (s: number) => number;

function surface(s0: number, s1: number, steps: number, left: XFn, right: XFn, y: XFn, lanes: number, pos: number[], idx: number[]) {
  const base = pos.length / 3;
  for (let i = 0; i <= steps; i += 1) {
    const s = s0 + ((s1 - s0) * i) / steps;
    const z = stationZ(s);
    const l = left(s);
    const r = right(s);
    for (let k = 0; k <= lanes; k += 1) {
      pos.push(l + ((r - l) * k) / lanes, y(s), z);
    }
  }
  const row = lanes + 1;
  for (let i = 0; i < steps; i += 1) {
    for (let k = 0; k < lanes; k += 1) {
      const a = base + i * row + k;
      idx.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
    }
  }
}

function wallAlong(s0: number, s1: number, steps: number, x: XFn, bottom: XFn, top: XFn, pos: number[], idx: number[]) {
  const base = pos.length / 3;
  for (let i = 0; i <= steps; i += 1) {
    const s = s0 + ((s1 - s0) * i) / steps;
    const z = stationZ(s);
    pos.push(x(s), bottom(s), z, x(s), top(s), z);
  }
  for (let i = 0; i < steps; i += 1) {
    const a = base + i * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
}

function wallAcross(s: number, halfW: number, bottom: number, top: number, pos: number[], idx: number[]) {
  const z = stationZ(s);
  const base = pos.length / 3;
  pos.push(-halfW, bottom, z, halfW, bottom, z, -halfW, top, z, halfW, top, z);
  idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
}

const innerHalf = (s: number) => Math.max(0.05, halfBeam(s) - GUNWALE_W);

/** Raised fore and aft casting decks plus the wide flat gunwales (non-skid). */
export function buildDeckGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const neg = (s: number) => -halfBeam(s);
  surface(COCKPIT_FWD_S, 1, 40, neg, halfBeam, deckY, 10, pos, idx);
  surface(0, COCKPIT_AFT_S, 12, neg, halfBeam, deckY, 10, pos, idx);
  surface(COCKPIT_AFT_S, COCKPIT_FWD_S, 20, neg, (s) => -innerHalf(s), deckY, 2, pos, idx);
  surface(COCKPIT_AFT_S, COCKPIT_FWD_S, 20, innerHalf, halfBeam, deckY, 2, pos, idx);
  return finish(pos, idx);
}

/** Recessed cockpit sole. */
export function buildCockpitFloorGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  surface(COCKPIT_AFT_S, COCKPIT_FWD_S, 20, (s) => -innerHalf(s), innerHalf, cockpitFloorY, 8, pos, idx);
  return finish(pos, idx);
}

/** Cockpit liner walls and fore/aft bulkheads (smooth gelcoat). */
export function buildCockpitWallGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  wallAlong(COCKPIT_AFT_S, COCKPIT_FWD_S, 20, innerHalf, cockpitFloorY, deckY, pos, idx);
  wallAlong(COCKPIT_AFT_S, COCKPIT_FWD_S, 20, (s) => -innerHalf(s), cockpitFloorY, deckY, pos, idx);
  wallAcross(COCKPIT_AFT_S, innerHalf(COCKPIT_AFT_S), cockpitFloorY(COCKPIT_AFT_S), deckY(COCKPIT_AFT_S), pos, idx);
  wallAcross(COCKPIT_FWD_S, innerHalf(COCKPIT_FWD_S), cockpitFloorY(COCKPIT_FWD_S), deckY(COCKPIT_FWD_S), pos, idx);
  return finish(pos, idx);
}

/** Closed sheer loop for the dark rub rail (port side, stem, starboard, transom). */
export function rubRailCurve(): THREE.CatmullRomCurve3 {
  const pts: THREE.Vector3[] = [];
  const n = 36;
  for (let i = 0; i <= n; i += 1) {
    const s = 0.02 + (0.975 * i) / n;
    pts.push(new THREE.Vector3(halfBeam(s) + 0.012, sheerY(s) - 0.015, stationZ(s)));
  }
  pts.push(new THREE.Vector3(0, sheerY(1) - 0.02, stationZ(1) - 0.01));
  for (let i = n; i >= 0; i -= 1) {
    const s = 0.02 + (0.975 * i) / n;
    pts.push(new THREE.Vector3(-halfBeam(s) - 0.012, sheerY(s) - 0.015, stationZ(s)));
  }
  pts.push(new THREE.Vector3(-halfBeam(0) + 0.05, sheerY(0) - 0.015, HALF_LOA + 0.012));
  pts.push(new THREE.Vector3(halfBeam(0) - 0.05, sheerY(0) - 0.015, HALF_LOA + 0.012));
  return new THREE.CatmullRomCurve3(pts, true, "centripetal");
}

/** Thin pinstripe just under the rub rail, open at the transom. */
export function pinstripeCurve(side: 1 | -1): THREE.CatmullRomCurve3 {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 30; i += 1) {
    const s = 0.01 + (0.95 * i) / 30;
    const sec = sectionHalf(s);
    const p = sec[sec.length - 1].clone().lerp(sec[sec.length - 2], 0.28);
    pts.push(new THREE.Vector3(side * (p.x + 0.004), p.y, stationZ(s)));
  }
  return new THREE.CatmullRomCurve3(pts);
}

/** Outward point on the hull side used to place the hull decal. */
export function hullSidePoint(s: number, side: 1 | -1, t = 0.4): THREE.Vector3 {
  const sec = sectionHalf(s);
  const p = sec[sec.length - 1].clone().lerp(sec[sec.length - 2], t);
  return new THREE.Vector3(side * (p.x + 0.006), p.y, stationZ(s));
}

export interface HatchRect {
  cx: number;
  cz: number;
  w: number;
  d: number;
}

export const HATCHES: HatchRect[] = [
  // Foredeck: anchor locker, two side boxes, large centre box.
  { cx: 0, cz: stationZ(0.86), w: 0.44, d: 0.42 },
  { cx: 0, cz: stationZ(0.68), w: 0.9, d: 0.62 },
  { cx: -0.62, cz: stationZ(0.66), w: 0.34, d: 0.5 },
  { cx: 0.62, cz: stationZ(0.66), w: 0.34, d: 0.5 },
  // Aft deck: livewell pair and battery / bilge hatches.
  { cx: -0.5, cz: stationZ(0.1), w: 0.52, d: 0.42 },
  { cx: 0.5, cz: stationZ(0.1), w: 0.52, d: 0.42 },
  { cx: 0, cz: stationZ(0.05), w: 0.3, d: 0.22 },
];

/** Line-segment outlines for flush hatch seams. */
export function buildHatchSeamGeometry(): THREE.BufferGeometry {
  const pts: number[] = [];
  for (const h of HATCHES) {
    const y = deckY(stationAtZ(h.cz)) + 0.004;
    const x0 = h.cx - h.w / 2;
    const x1 = h.cx + h.w / 2;
    const z0 = h.cz - h.d / 2;
    const z1 = h.cz + h.d / 2;
    pts.push(x0, y, z0, x1, y, z0, x1, y, z0, x1, y, z1, x1, y, z1, x0, y, z1, x0, y, z1, x0, y, z0);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  return geom;
}
