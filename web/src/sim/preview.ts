/** Synthetic Power-Pole camera preview, matching the daemon SVG. */

import type { LocalConfig } from "../types.ts";

export function cameraPreviewSvg(
  config: LocalConfig,
  angleDeg: number,
  overlay?: {
    pivot_x?: number;
    pivot_y?: number;
    roi_x?: number;
    roi_y?: number;
    roi_w?: number;
    roi_h?: number;
  },
): string {
  const pole = config.power_pole;
  const pivotX = overlay?.pivot_x ?? pole.pivot.x;
  const pivotY = overlay?.pivot_y ?? pole.pivot.y;
  const roiX = overlay?.roi_x ?? pole.roi.x;
  const roiY = overlay?.roi_y ?? pole.roi.y;
  const roiW = overlay?.roi_w ?? pole.roi.w;
  const roiH = overlay?.roi_h ?? pole.roi.h;
  const width = 640;
  const height = 360;
  const px = pivotX * width;
  const py = pivotY * height;
  const rad = ((180 - angleDeg) * Math.PI) / 180;
  const length = 210;
  const ex = px + length * Math.cos(rad);
  const ey = py + length * Math.sin(rad);
  const rx = roiX * width;
  const ry = roiY * height;
  const rw = roiW * width;
  const rh = roiH * height;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#7fb3d5"/>
      <stop offset="55%" stop-color="#d6eaf8"/>
      <stop offset="56%" stop-color="#1a6b7a"/>
      <stop offset="100%" stop-color="#0e3d4a"/>
    </linearGradient>
  </defs>
  <rect width="100%" height="100%" fill="url(#sky)"/>
  <rect x="0" y="250" width="280" height="110" fill="#c8b48a"/>
  <rect x="40" y="210" width="180" height="50" fill="#2c3e50"/>
  <text x="16" y="28" fill="#102030" font-size="16" font-family="sans-serif">Port environment (synthetic)</text>
  <rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" fill="none" stroke="#f4d03f" stroke-width="2" stroke-dasharray="6 4"/>
  <circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="7" fill="#e74c3c"/>
  <line x1="${px.toFixed(1)}" y1="${py.toFixed(1)}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}" stroke="#1c2833" stroke-width="8" stroke-linecap="round"/>
  <text x="16" y="348" fill="#ecf0f1" font-size="14" font-family="sans-serif">Power-Pole ${angleDeg.toFixed(0)}°</text>
</svg>`;
}

export function cameraPreviewDataUrl(
  config: LocalConfig,
  angleDeg: number,
  overlay?: Parameters<typeof cameraPreviewSvg>[2],
): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(cameraPreviewSvg(config, angleDeg, overlay))}`;
}
