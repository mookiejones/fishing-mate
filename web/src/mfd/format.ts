export function fmtDeg(value: number, digits = 0): string {
  const wrapped = ((value % 360) + 360) % 360;
  return `${wrapped.toFixed(digits).padStart(digits > 0 ? 5 : 3, "0")}°`;
}

export function fmtNum(value: number, digits = 1): string {
  return value.toFixed(digits);
}

export function poleTone(state: string, interlock: boolean): "ok" | "warn" | "fault" {
  if (interlock || state === "deployed") return "warn";
  if (state === "deploying" || state === "stowing" || state === "transitioning") return "warn";
  return "ok";
}

export function visualPoleState(state: string): "stowed" | "transitioning" | "deployed" {
  if (state === "stowed") return "stowed";
  if (state === "deployed") return "deployed";
  return "transitioning";
}
