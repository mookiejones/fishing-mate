import type { CSSProperties } from "react";

/** A 44px slider with its value above it and the track filled up to the thumb. */
export default function TouchSlider({
  label,
  shown,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  shown: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  const at = Math.max(0, Math.min(1, (value - min) / (max - min)));
  return (
    <label className="touch-slider">
      <span>
        {label} <b>{shown}</b>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ "--at": at } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}
