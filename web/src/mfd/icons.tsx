import type { ReactNode, SVGProps } from "react";

/**
 * Original glyphs, drawn like cut vinyl on a road sign: heavy, square-ended,
 * readable as silhouettes. No manufacturer's remote or keypad symbols.
 * Grammar and meanings: docs/ui-design.md.
 */
const STROKE = 2.6;

function Icon({ children, ...props }: SVGProps<SVGSVGElement> & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth={STROKE}
      strokeLinecap="butt"
      strokeLinejoin="miter"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

const SOLID = { fill: "currentColor", stroke: "none" } as const;

/**
 * Road-curve chevrons. They march toward the edge only while steering is held.
 * Each is its own picture, stacked in one place, because iPads only animate
 * whole elements on the GPU.
 */
function Chevrons({ paths }: { paths: readonly string[] }) {
  return (
    <>
      {paths.map((d, i) => (
        <Icon key={d} viewBox="0 0 40 24" className={`chev chev-${i + 1}`} {...SOLID}>
          <path d={d} />
        </Icon>
      ))}
    </>
  );
}

/** Numbered from the outside in: the outer one lights last. */
const CHEVRONS_LEFT = ["M11 1 2 12l9 11h5L7 12l9-11z", "M22.5 1 13.5 12l9 11h5l-9-11 9-11z", "M34 1 25 12l9 11h5l-9-11 9-11z"];
const CHEVRONS_RIGHT = ["M29 1l9 11-9 11h-5l9-11-9-11z", "M17.5 1l9 11-9 11h-5l9-11-9-11z", "M6 1l9 11-9 11H1l9-11L1 1z"];

export function SteerLeftIcon() {
  return <Chevrons paths={CHEVRONS_LEFT} />;
}

export function SteerRightIcon() {
  return <Chevrons paths={CHEVRONS_RIGHT} />;
}

export function SpeedDownIcon() {
  return (
    <Icon {...SOLID}>
      <path d="M3 9.8h18v4.4H3z" />
    </Icon>
  );
}

export function SpeedUpIcon() {
  return (
    <Icon {...SOLID}>
      <path d="M9.8 3h4.4v6.8H21v4.4h-6.8V21H9.8v-6.8H3V9.8h6.8z" />
    </Icon>
  );
}

export function PropIcon() {
  return (
    <Icon className="prop-blades" {...SOLID}>
      {[0, 120, 240].map((turn) => (
        <path key={turn} transform={`rotate(${turn} 12 12)`} d="M10.4 9.2C7.6 6.6 8 2.4 11.4.8c3.6 1.2 4.8 5 2.9 8.1z" />
      ))}
      <circle cx="12" cy="12" r="2.5" />
    </Icon>
  );
}

/** Position held inside a ring: the same ring the boat plan draws around the locked spot. */
export function SpotLockIcon() {
  return (
    <Icon>
      <circle cx="12" cy="12" r="7.2" />
      <path d="M12 .6v5M12 18.4v5M.6 12h5M18.4 12h5" />
      <circle cx="12" cy="12" r="2.8" {...SOLID} />
    </Icon>
  );
}

/** Running straight between two rails. */
export function HeadingLockIcon() {
  return (
    <Icon {...SOLID}>
      <path d="M12 1.5 17.6 9.5h-3.5v13H9.9v-13H6.4z" />
      <path d="M1.5 4h3v16h-3zM19.5 4h3v16h-3z" />
    </Icon>
  );
}

/** Gauge pegged at full. */
export function HighSpeedIcon() {
  return (
    <Icon>
      <path d="M2.6 19.5a9.7 9.7 0 0 1 15-10.7" />
      <path d="M18.3 9.3a9.7 9.7 0 0 1 3.1 10.2" strokeWidth="4.6" />
      <path d="M10.8 19.3 17.6 11.8" strokeWidth="3" />
      <circle cx="11" cy="19" r="2.7" {...SOLID} />
    </Icon>
  );
}

/** Up and clear of the bottom. */
export function StowPoleIcon() {
  return (
    <Icon {...SOLID}>
      <path d="M12 1 19 9.5h-4.8V17H9.8V9.5H5z" />
      <path d="M2 20h20v3H2z" />
    </Icon>
  );
}

/** Down and through the bottom. */
export function DeployPoleIcon() {
  return (
    <Icon {...SOLID}>
      <path d="M9.8 1h4.4v13.5H19L12 23l-7-8.5h4.8z" />
      <path d="M1 9.5h6.3v3H1zM16.7 9.5H23v3h-6.3z" />
    </Icon>
  );
}

export function GripIcon() {
  return (
    <Icon {...SOLID}>
      {[6, 12, 18].map((y) => (
        <g key={y}>
          <circle cx="8.5" cy={y} r="1.9" />
          <circle cx="15.5" cy={y} r="1.9" />
        </g>
      ))}
    </Icon>
  );
}

export function HideIcon() {
  return (
    <Icon strokeWidth={3}>
      <path d="M5.5 5.5l13 13M18.5 5.5l-13 13" />
    </Icon>
  );
}

export function ResetDockIcon() {
  return (
    <Icon>
      <path d="M6.2 8.2A7.2 7.2 0 1 1 5 14" />
      <path d="M5.6 2.8v6h6" />
    </Icon>
  );
}

/**
 * Fill tracks state of charge, so the level reads without the number. It is
 * solid while the reading is current, and an outline once it is only the last one.
 */
export function BatteryIcon({ percent, live = true }: { percent?: number | null; live?: boolean }) {
  const level = percent == null ? 0 : (25.6 * Math.max(0, Math.min(100, percent))) / 100;
  return (
    <Icon viewBox="0 0 38 22" strokeWidth={2.4}>
      <rect x="1.2" y="1.2" width="31.6" height="19.6" rx="2.5" />
      <path d="M34.5 7h2.5v8h-2.5z" {...SOLID} />
      {percent == null ? (
        <path d="M11 11h12" strokeDasharray="3 1.5" />
      ) : live ? (
        <rect x="4.2" y="4.2" width={Math.max(1.5, level)} height="13.6" {...SOLID} />
      ) : (
        <rect x="5.1" y="5.1" width={Math.max(0.6, level - 1.8)} height="11.8" strokeWidth={1.8} strokeDasharray="2.8 1.7" />
      )}
    </Icon>
  );
}

export function DayIcon() {
  return (
    <Icon>
      <circle cx="12" cy="12" r="4.6" {...SOLID} />
      <path d="M12 .8v4M12 19.2v4M.8 12h4M19.2 12h4M4.1 4.1l2.8 2.8M17.1 17.1l2.8 2.8M19.9 4.1l-2.8 2.8M6.9 17.1l-2.8 2.8" />
    </Icon>
  );
}

export function NightIcon() {
  return (
    <Icon {...SOLID}>
      <path d="M21.5 15.2A10 10 0 1 1 9.6 2.3a8 8 0 0 0 11.9 12.9z" />
    </Icon>
  );
}

/** Triangle: act now. */
export function AlarmIcon() {
  return (
    <Icon {...SOLID}>
      <path fillRule="evenodd" d="M12 1.2 23.6 22H.4zM10.5 8.6l.5 6.6h2l.5-6.6zM10.6 16.9v2.7h2.8v-2.7z" />
    </Icon>
  );
}

/** Diamond, the danger symbol on USCG information boards: know about this. */
export function CautionIcon() {
  return (
    <Icon {...SOLID}>
      <path fillRule="evenodd" d="M12 .5 23.5 12 12 23.5.5 12zM10.5 6l.5 7.2h2l.5-7.2zM10.6 14.9v2.7h2.8v-2.7z" />
    </Icon>
  );
}

export function LockedIcon() {
  return (
    <Icon>
      <path d="M7 11V7.5a5 5 0 0 1 10 0V11" />
      <path d="M3.5 10.5h17v12h-17z" {...SOLID} />
    </Icon>
  );
}

export function UnlockedIcon() {
  return (
    <Icon>
      <path d="M7 11V6.3a5 5 0 0 1 9.7-1.7" />
      <path d="M3.5 10.5h17v12h-17z" {...SOLID} />
    </Icon>
  );
}

/** Feathered arrow, flying the way the wind blows. Points up. */
export const WIND_GLYPH = {
  solid: "M12 .5 18 10H6z",
  line: "M12 9v14.5M12 22.5l7.5-3.3M12 17.6l5.8-2.5",
};

/** Arrow on a ripple, pointing the way the water sets. Points up. */
export const CURRENT_GLYPH = {
  solid: "M12 .5 18 10H6z",
  line: "M12 9c0 2.5-4.5 2.8-4.5 5s9 2.5 9 4.9S12 21.5 12 24",
};

export function FlowIcon({ glyph }: { glyph: { solid: string; line: string } }) {
  return (
    <Icon>
      <path d={glyph.solid} {...SOLID} />
      <path d={glyph.line} />
    </Icon>
  );
}

/** Two links of anchor chain: what joins this screen to the motor. */
export function LinkIcon() {
  return (
    <Icon>
      <g transform="rotate(-45 12 12)">
        <path d="M9.8 7.2H5.6a4.8 4.8 0 0 0 0 9.6h4.2M14.2 7.2h4.2a4.8 4.8 0 0 1 0 9.6h-4.2M7 12h10" />
      </g>
    </Icon>
  );
}

/** A satellite, with its signal coming down. */
export function GpsIcon() {
  return (
    <Icon>
      <g transform="translate(14.2 9.4) rotate(45)">
        <path d="M-3.2-3.4h6.4v7h-6.4zM-11.4-3.2h6.2v6.4h-6.2zM5.2-3.2h6.2v6.4H5.2z" {...SOLID} />
        <path d="M-6 0H6" strokeWidth="1.8" />
      </g>
      <path d="M1.4 13.6a9 9 0 0 0 9 9M1.4 18.4a4.2 4.2 0 0 0 4.2 4.2" strokeWidth="2.2" />
    </Icon>
  );
}

/** A lead line: the weight that was swung overboard to find the depth. */
export function DepthIcon() {
  return (
    <Icon>
      <path d="M1.5 3.2h7M15.5 3.2h7" />
      <path d="M12 .8v10" strokeWidth="2.2" />
      <path d="M9.6 9.8h4.8l1.8 8.4H7.8z" {...SOLID} />
      <path d="M1.5 21.8h21" />
    </Icon>
  );
}

/** The pole on its two arms, off the transom. */
export function PoleIcon() {
  return (
    <Icon>
      <path d="M18.4 1v22" strokeWidth="3" />
      <path d="M5 17.6 18.4 11M5 12 18.4 5.4" strokeWidth="2.2" />
      <path d="M1.5 8.6h4.6v12.6H1.5z" {...SOLID} />
    </Icon>
  );
}

/** A bow-mount motor from the side: head, shaft, lower unit, prop. */
export function MotorIcon() {
  return (
    <Icon>
      <path d="M3.4 3.4A2.6 2.6 0 0 1 6 .8h9.6v5.6H3.4z" {...SOLID} />
      <path d="M10.6 5.6v9" strokeWidth="3" />
      <path d="M1 17.2c1.6-2.6 3.8-3.6 6.6-3.6h9.6l1.8 1.8v3.6l-1.8 1.8H7.6C4.8 20.8 2.6 19.8 1 17.2z" {...SOLID} />
      <path d="M21 11v12.4" strokeWidth="2.8" />
      <path d="M18 17.2h3" strokeWidth="2.2" />
    </Icon>
  );
}

/** A mast sending in both directions. */
export function SignalIcon() {
  return (
    <Icon>
      <circle cx="12" cy="8" r="2.7" {...SOLID} />
      <path d="M12 9v14" />
      <path d="M6.8 13.2a7.3 7.3 0 0 1 0-10.4M17.2 2.8a7.3 7.3 0 0 1 0 10.4" />
    </Icon>
  );
}

export function CameraIcon() {
  return (
    <Icon {...SOLID}>
      <path fillRule="evenodd" d="M1 6h5.4l2-3h7.2l2 3H23v15H1zM12 8.6a4.8 4.8 0 1 0 0 9.6 4.8 4.8 0 0 0 0-9.6z" />
      <circle cx="12" cy="13.4" r="2.3" />
    </Icon>
  );
}

/** Two sliders: calibration. */
export function TuneIcon() {
  return (
    <Icon>
      <path d="M1.5 7h21M1.5 17h21" />
      <path d="M13.6 2.6H18v8.8h-4.4zM6 12.6h4.4v8.8H6z" {...SOLID} />
    </Icon>
  );
}

export function CheckIcon() {
  return (
    <Icon strokeWidth={3.6}>
      <path d="M2.6 12.8 9 19.2 21.6 5.4" />
    </Icon>
  );
}

export function ChevronIcon() {
  return (
    <Icon strokeWidth={3.6}>
      <path d="M3.4 7.6 12 16.2l8.6-8.6" />
    </Icon>
  );
}
