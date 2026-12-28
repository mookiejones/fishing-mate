import { useEffect, useState, type ReactNode } from "react";
import { DayIcon, NightIcon } from "../mfd/icons";
import SlidingPlate from "../mfd/SlidingPlate";
import {
  applyTheme,
  readThemeMode,
  resolveTheme,
  THEME_MODES,
  writeThemeMode,
  type Position,
  type ThemeMode,
} from "./theme";

const RECHECK_MS = 30_000;

const FACE: Record<ThemeMode, { label: string; content: ReactNode }> = {
  day: { label: "Day display", content: <DayIcon /> },
  night: { label: "Night display", content: <NightIcon /> },
  auto: { label: "Automatic day or night display", content: "Auto" },
};

/**
 * Three separate targets, not one cycling button: cycling would pass through
 * the white day display on the way to another mode at night.
 */
export default function ThemeSwitch({ position }: { position?: Position | null }) {
  const [mode, setMode] = useState<ThemeMode>(readThemeMode);
  const lat = position?.lat;
  const lon = position?.lon;

  useEffect(() => {
    const update = () => applyTheme(resolveTheme(mode, new Date(), { lat, lon }));
    update();
    if (mode !== "auto") return;
    const timer = window.setInterval(update, RECHECK_MS);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [mode, lat, lon]);

  const choose = (next: ThemeMode) => {
    writeThemeMode(next);
    setMode(next);
  };

  return (
    <div className="theme-switch" role="group" aria-label="Display theme">
      {THEME_MODES.map((id) => (
        <button
          key={id}
          type="button"
          className={`theme-btn theme-${id}`}
          aria-label={FACE[id].label}
          aria-pressed={mode === id}
          onClick={() => choose(id)}
        >
          {FACE[id].content}
        </button>
      ))}
      <SlidingPlate at={THEME_MODES.indexOf(mode)}>
        {THEME_MODES.map((id) => (
          <span key={id} className={`theme-btn theme-${id}`}>
            {FACE[id].content}
          </span>
        ))}
      </SlidingPlate>
    </div>
  );
}
