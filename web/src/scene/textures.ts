import * as THREE from "three";

// Procedural canvas textures: the scene must render fully offline (no CDN
// fonts, HDRs, or image fetches on the boat's local network).

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  const ctx = el.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  return [el, ctx];
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const seededRandom = mulberry32;

let nonSkid: THREE.CanvasTexture | null = null;

/** Diamond-pebble non-skid bump pattern for casting decks and gunwales. */
export function nonSkidTexture(): THREE.CanvasTexture {
  if (nonSkid) return nonSkid;
  const [el, ctx] = canvas(256, 256);
  const rand = mulberry32(7);
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i += 1) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 0.8 + rand() * 1.6;
    const v = 150 + Math.floor(rand() * 90);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  nonSkid = new THREE.CanvasTexture(el);
  nonSkid.wrapS = THREE.RepeatWrapping;
  nonSkid.wrapT = THREE.RepeatWrapping;
  nonSkid.colorSpace = THREE.NoColorSpace;
  return nonSkid;
}

/** Text decal on a transparent background. */
export function textDecal(
  text: string,
  opts: { width?: number; height?: number; color?: string; font?: string; italic?: boolean; stroke?: string } = {},
): THREE.CanvasTexture {
  const w = opts.width ?? 512;
  const h = opts.height ?? 128;
  const [el, ctx] = canvas(w, h);
  ctx.clearRect(0, 0, w, h);
  ctx.font = `${opts.italic ? "italic " : ""}${opts.font ?? `800 ${Math.floor(h * 0.62)}px "Avenir Next", "Segoe UI", sans-serif`}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (opts.stroke) {
    ctx.lineWidth = h * 0.06;
    ctx.strokeStyle = opts.stroke;
    ctx.strokeText(text, w / 2, h / 2);
  }
  ctx.fillStyle = opts.color ?? "#1d2a33";
  ctx.fillText(text, w / 2, h / 2);
  const tex = new THREE.CanvasTexture(el);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** USCG lateral dayboard: red triangle (even) or green square (odd). */
export function dayboardTexture(kind: "red" | "green", label: string): THREE.CanvasTexture {
  const [el, ctx] = canvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  const fill = kind === "red" ? "#c8202b" : "#127a3e";
  const border = kind === "red" ? "#ff5a5f" : "#3ddc84";
  ctx.beginPath();
  if (kind === "red") {
    ctx.moveTo(128, 10);
    ctx.lineTo(246, 236);
    ctx.lineTo(10, 236);
  } else {
    ctx.rect(14, 14, 228, 228);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 14;
  ctx.strokeStyle = border;
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 ${kind === "red" ? 78 : 96}px "Avenir Next", "Segoe UI", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, 128, kind === "red" ? 160 : 132);
  const tex = new THREE.CanvasTexture(el);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface MfdReadout {
  headingDeg: number;
  sogMph: number;
  depthM: number;
  propOn: boolean;
  speed: number;
  spotLock: boolean;
  poleState: string;
}

/** Simrad GO XSE 9 style split chart / sonar page drawn into a canvas. */
export function drawMfd(ctx: CanvasRenderingContext2D, w: number, h: number, r: MfdReadout, t: number) {
  ctx.fillStyle = "#06121c";
  ctx.fillRect(0, 0, w, h);
  const chartW = w * 0.62;
  // Chart pane.
  ctx.fillStyle = "#9fd7e8";
  ctx.fillRect(0, 22, chartW, h - 22);
  ctx.fillStyle = "#cfe9b0";
  const blobs: [number, number, number][] = [
    [0.15, 0.3, 0.12], [0.45, 0.75, 0.16], [0.82, 0.25, 0.1], [0.7, 0.62, 0.07], [0.25, 0.85, 0.09],
  ];
  for (const [bx, by, br] of blobs) {
    ctx.beginPath();
    ctx.ellipse(bx * chartW, 22 + by * (h - 22), br * chartW, br * (h - 22) * 0.7, 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = "#4a8fb5";
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(0, 22 + (h - 22) * 0.5);
  ctx.lineTo(chartW, 22 + (h - 22) * 0.45);
  ctx.stroke();
  ctx.setLineDash([]);
  const cx = chartW / 2;
  const cy = 22 + (h - 22) / 2;
  const hdg = (r.headingDeg * Math.PI) / 180;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(hdg);
  ctx.strokeStyle = "#e0262f";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, -10);
  ctx.lineTo(0, -60);
  ctx.stroke();
  ctx.fillStyle = "#111";
  ctx.beginPath();
  ctx.moveTo(0, -14);
  ctx.lineTo(8, 10);
  ctx.lineTo(-8, 10);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  // Sonar pane: scrolling bottom return.
  ctx.fillStyle = "#081a5c";
  ctx.fillRect(chartW + 2, 22, w - chartW - 2, h - 22);
  const sonarW = w - chartW - 2;
  for (let i = 0; i < sonarW; i += 2) {
    const phase = (i + t * 30) * 0.05;
    const bottom = 22 + (h - 22) * (0.55 + 0.08 * Math.sin(phase) + 0.03 * Math.sin(phase * 3.1));
    const grad = ctx.createLinearGradient(0, bottom - 6, 0, h);
    grad.addColorStop(0, "#ffe14d");
    grad.addColorStop(0.15, "#ff6a00");
    grad.addColorStop(0.5, "#8a1a00");
    grad.addColorStop(1, "#2a0a00");
    ctx.fillStyle = grad;
    ctx.fillRect(chartW + 2 + i, bottom, 2, h - bottom);
  }
  // Data bar.
  ctx.fillStyle = "#0c1c2a";
  ctx.fillRect(0, 0, w, 22);
  ctx.fillStyle = "#e8f1f8";
  ctx.font = '700 15px "Avenir Next", "Segoe UI", sans-serif';
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(`HDG ${r.headingDeg.toFixed(0).padStart(3, "0")}°`, 8, 11);
  ctx.fillText(`SOG ${r.sogMph.toFixed(1)}`, 96, 11);
  ctx.fillText(`DPT ${(r.depthM * 3.28084).toFixed(1)} ft`, 178, 11);
  ctx.textAlign = "right";
  ctx.fillStyle = r.spotLock ? "#3ddc97" : r.propOn ? "#ffd166" : "#93a9bb";
  ctx.fillText(r.spotLock ? "SPOT-LOCK" : r.propOn ? `PROP ${r.speed.toFixed(1)}` : "PROP OFF", w - 8, 11);
  ctx.fillStyle = "#e8f1f8";
  ctx.font = '800 30px "Avenir Next", "Segoe UI", sans-serif';
  ctx.textAlign = "left";
  ctx.fillText(`${(r.depthM * 3.28084).toFixed(1)}`, chartW + 10, 46);
  ctx.font = '600 12px "Avenir Next", "Segoe UI", sans-serif';
  ctx.fillText(`POLE ${r.poleState.toUpperCase()}`, chartW + 10, 70);
}

export function mfdCanvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  return canvas(512, 304);
}
