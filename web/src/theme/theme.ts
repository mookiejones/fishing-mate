/**
 * Day / night / auto theme selection.
 *
 * Auto follows the sun at the boat, not the iPad's light/dark setting: many
 * people keep iPadOS dark all day, and a red screen is unreadable in full sun.
 * Night starts at the end of civil twilight, when dark adaptation starts to
 * matter. Everything here is offline and dependency-free.
 */

export type ThemeMode = "day" | "night" | "auto";
export type Theme = "day" | "night";

export interface Position {
  lat: number;
  lon: number;
}

export const THEME_KEY = "fishing-mate.theme";
export const THEME_MODES: readonly ThemeMode[] = ["day", "night", "auto"];
export const CIVIL_TWILIGHT_DEG = -6;

/** Cocoa Beach, used until the boat reports a position. */
export const HOME_WATERS: Position = { lat: 28.32, lon: -80.61 };

const THEME_COLOR: Record<Theme, string> = { day: "#ffffff", night: "#000000" };

export function parseThemeMode(raw: string | null | undefined): ThemeMode {
  return THEME_MODES.includes(raw as ThemeMode) ? (raw as ThemeMode) : "auto";
}

/** Solar altitude in degrees, good to about 0.1 degree (Astronomical Almanac low-precision formula). */
export function sunAltitudeDeg(when: Date, { lat, lon }: Position): number {
  const rad = Math.PI / 180;
  const daysSinceJ2000 = when.getTime() / 86_400_000 - 10_957.5;
  const anomaly = (357.529 + 0.98560028 * daysSinceJ2000) * rad;
  const meanLongitude = 280.459 + 0.98564736 * daysSinceJ2000;
  const longitude = (meanLongitude + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * rad;
  const obliquity = (23.439 - 0.00000036 * daysSinceJ2000) * rad;
  const rightAscension = Math.atan2(Math.cos(obliquity) * Math.sin(longitude), Math.cos(longitude));
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(longitude));
  const siderealHours = 18.697374558 + 24.06570982441908 * daysSinceJ2000;
  const hourAngle = (siderealHours * 15 + lon) * rad - rightAscension;
  return (
    Math.asin(
      Math.sin(lat * rad) * Math.sin(declination) +
        Math.cos(lat * rad) * Math.cos(declination) * Math.cos(hourAngle),
    ) / rad
  );
}

export function usablePosition(position: Partial<Position> | null | undefined): Position {
  const lat = position?.lat;
  const lon = position?.lon;
  const valid =
    typeof lat === "number" &&
    typeof lon === "number" &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180 &&
    !(lat === 0 && lon === 0);
  return valid ? { lat, lon } : HOME_WATERS;
}

export function resolveTheme(mode: ThemeMode, when: Date, position?: Partial<Position> | null): Theme {
  if (mode !== "auto") return mode;
  return sunAltitudeDeg(when, usablePosition(position)) < CIVIL_TWILIGHT_DEG ? "night" : "day";
}

export function readThemeMode(): ThemeMode {
  try {
    return parseThemeMode(localStorage.getItem(THEME_KEY));
  } catch {
    return "auto";
  }
}

export function writeThemeMode(mode: ThemeMode): void {
  try {
    localStorage.setItem(THEME_KEY, mode);
  } catch {
    /* private mode / quota */
  }
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[theme]);
}
