import type { ReactNode } from "react";
import { chipsOf, type Chip, type ChipId } from "../status/chips";
import type { TransportKind } from "../transport";
import type { DaemonState } from "../types";
import BatteryReadout from "./BatteryReadout";
import Figure from "./Figure";
import {
  AlarmIcon,
  DepthIcon,
  DeployPoleIcon,
  GpsIcon,
  HeadingLockIcon,
  HighSpeedIcon,
  LinkIcon,
  LockedIcon,
  PoleIcon,
  SpotLockIcon,
  StowPoleIcon,
  UnlockedIcon,
} from "./icons";
import { useBeat, useChanges } from "./motion";

const ICON: Record<Exclude<ChipId, "control">, ReactNode> = {
  link: <LinkIcon />,
  gps: <GpsIcon />,
  depth: <DepthIcon />,
  pole: <PoleIcon />,
  spot: <SpotLockIcon />,
  heading: <HeadingLockIcon />,
  high: <HighSpeedIcon />,
};

function chipIcon({ id, tone }: Chip): ReactNode {
  if (id !== "control") return ICON[id];
  if (tone === "alarm") return <AlarmIcon />;
  return tone === "on" ? <UnlockedIcon /> : <LockedIcon />;
}

function StatusChip({ chip, beat }: { chip: Chip; beat?: number }) {
  const on = chip.tone === "on";
  const switched = useChanges(on);
  return (
    <li className={`chip chip-${chip.id} tone-${chip.tone} ${chip.live ? "" : "hollow"}`}>
      {on && switched > 0 && <i key={switched} className="ping" />}
      <span className="chip-icon">{chipIcon(chip)}</span>
      <span className="chip-name">
        {chip.caption}
        {chip.tag && <b className={`chip-tag tag-${chip.tag.tone} ${chip.tag.live ? "" : "hollow"}`}>{chip.tag.text}</b>}
      </span>
      <strong className="chip-value">
        {beat != null && chip.tone === "quiet" && <i key={beat} className="pip" />}
        {chip.travel && <i className={`pole-travel travel-${chip.travel}`}>{chip.travel === "up" ? <StowPoleIcon /> : <DeployPoleIcon />}</i>}
        {/\d/.test(chip.value) ? <Figure text={chip.value} /> : chip.value}
        {chip.unit && chip.live && <small>{chip.unit}</small>}
      </strong>
    </li>
  );
}

/** Who has control, what is live, and what is engaged. The same row on every screen, in the masthead. */
export default function StatusStrip({
  state,
  transport,
  staleS,
}: {
  state: DaemonState;
  transport: TransportKind | null;
  staleS: number | null;
}) {
  const beat = useBeat(state);
  return (
    <div className={`status-strip ${staleS === null ? "" : "not-live"}`}>
      <ul className="chips" aria-label="Status">
        {chipsOf(state, { staleS, transport }).map((chip) => (
          <StatusChip key={chip.id} chip={chip} beat={chip.id === "link" ? beat : undefined} />
        ))}
      </ul>
      <BatteryReadout state={state} staleS={staleS} />
      {/* Future voice hook: push-to-talk / voice-status indicator belongs in this strip. */}
    </div>
  );
}
