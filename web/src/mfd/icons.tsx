import type { ReactNode, SVGProps } from "react";

const STROKE = 1.75;

function Icon({ children, ...props }: SVGProps<SVGSVGElement> & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth={STROKE}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

export function SteerLeftIcon() {
  return (
    <Icon>
      <path d="M19.2 12H6.2" />
      <path d="M11.2 6.4 5.4 12l5.8 5.6" />
      <path d="M18.6 7.2c-2.6.5-4.5 2-5.6 4" />
    </Icon>
  );
}

export function SteerRightIcon() {
  return (
    <Icon>
      <path d="M4.8 12h13" />
      <path d="M12.8 6.4 18.6 12l-5.8 5.6" />
      <path d="M5.4 7.2c2.6.5 4.5 2 5.6 4" />
    </Icon>
  );
}

export function SpeedDownIcon() {
  return (
    <Icon>
      <path d="M5.2 12h13.6" />
    </Icon>
  );
}

export function SpeedUpIcon() {
  return (
    <Icon>
      <path d="M5.2 12h13.6" />
      <path d="M12 5.2v13.6" />
    </Icon>
  );
}

export function PropIcon() {
  return (
    <Icon>
      <circle cx="12" cy="12" r="1.9" />
      <path d="M12 10.1c-1.4-2.2-1.1-5.2.2-6.8 1.7.7 3.1 3.1 2.4 5.8" />
      <path d="M13.7 13c2.5 1.1 4.4 3.3 4.8 5.1-1.8.7-4.6.2-6.2-1.8" />
      <path d="M10.3 13c-2.5 1.1-4.4 3.3-4.8 5.1 1.8.7 4.6.2 6.2-1.8" />
    </Icon>
  );
}

export function SpotLockIcon() {
  return (
    <Icon>
      <circle cx="12" cy="4.8" r="1.8" />
      <path d="M12 6.6v12.6" />
      <path d="M8 9.8h8" />
      <path d="M5.4 14.8c.4 3.1 3.1 5.2 6.6 5.2s6.2-2.1 6.6-5.2" />
      <path d="M5.4 14.8 3.8 17.4" />
      <path d="M18.6 14.8 20.2 17.4" />
    </Icon>
  );
}

export function HeadingLockIcon() {
  return (
    <Icon>
      <circle cx="12" cy="13" r="7.6" />
      <path d="M12 5.4v1.8" />
      <path d="M12 18.8v1.8" />
      <path d="M4.4 13h1.8" />
      <path d="M17.8 13h1.8" />
      <path d="M12 7.6 14.1 14.2 12 13.1 9.9 14.2 12 7.6Z" fill="currentColor" stroke="none" />
      <path d="M10.6 3.4h2.8" />
    </Icon>
  );
}

export function HighSpeedIcon() {
  return (
    <Icon>
      <path d="M9.1 9.6c-.2-2.8.4-6.1 1.6-7.2.7 1.6.6 4.6.1 7.1" />
      <path d="M12.2 9.4c.6-2.9 1.9-5.8 3.3-6.5.3 1.8-.4 4.8-1.6 6.9" />
      <path d="M8.1 13.1c.2-2.1 1.9-3.6 4.3-3.6 2.7 0 4.6 1.6 4.6 3.8 0 .7-.2 1.3-.5 1.9" />
      <path d="M7.6 14.6c.3 2.4 2.4 4.1 5.2 4.1 2.2 0 4-.9 4.8-2.4" />
      <path d="M16.8 16.6c1.5.1 2.8.9 3.4 2.1" />
      <path d="M8.4 18.6h2.2" />
      <circle cx="14.3" cy="12.5" r="0.6" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function StowPoleIcon() {
  return (
    <Icon>
      <path d="M8.2 19.4V8.8" />
      <path d="M6.4 10.6 8.2 8.6 10 10.6" />
      <path d="M8.2 19.4h3.2" />
      <path d="M14.6 19.2V7.4" />
      <path d="M13.2 7.4h2.8l-.5-3.2h-1.8z" />
      <path d="M13.4 19.2h2.4" />
    </Icon>
  );
}

export function DeployPoleIcon() {
  return (
    <Icon>
      <path d="M8.2 4.6v10.6" />
      <path d="M6.4 13.4 8.2 15.4 10 13.4" />
      <path d="M8.2 4.6h3.2" />
      <path d="M14.6 4.8v11.6" />
      <path d="M13.2 16.4h2.8l-.5 3.2h-1.8z" />
      <path d="M12.4 20.4h4.4" />
    </Icon>
  );
}

export function GripIcon() {
  return (
    <Icon>
      <circle cx="9" cy="7" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="15" cy="7" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="9" cy="12" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="15" cy="12" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="9" cy="17" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="15" cy="17" r="1.15" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function HideIcon() {
  return (
    <Icon>
      <path d="M7 7l10 10" />
      <path d="M17 7 7 17" />
    </Icon>
  );
}

export function BatteryIcon() {
  return (
    <Icon>
      <rect x="3.4" y="7.2" width="15.2" height="9.6" rx="1.4" />
      <path d="M18.6 10.2h1.8v3.6h-1.8" />
      <path d="M6.2 12h3.2" />
      <path d="M7.8 10.4v3.2" />
    </Icon>
  );
}

export function ResetDockIcon() {
  return (
    <Icon>
      <path d="M7.2 8.4A6.2 6.2 0 1 1 6.4 14" />
      <path d="M7.2 4.8v3.8H11" />
    </Icon>
  );
}
