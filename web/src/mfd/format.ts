/** Three-digit bearing. Rounds before wrapping, so 359.6 reads 000 and never 360. */
export function fmtDeg(value: number): string {
  const wrapped = ((Math.round(value) % 360) + 360) % 360;
  return `${String(wrapped).padStart(3, "0")}°`;
}

/** Hollow placeholder when a reading is unsourced or stale. */
export function fmtLiveDeg(value: number, live: boolean): string {
  return live ? fmtDeg(value) : "———°";
}

export function fmtLiveNumber(value: number, digits: number, live: boolean): string {
  return live ? value.toFixed(digits) : "—";
}

/** Same angle, but never more than half a turn from the last one, so a rotation never spins the long way round. */
export function nearestTurn(previous: number, next: number): number {
  const delta = ((((next - previous) % 360) + 540) % 360) - 180;
  return previous + delta;
}
