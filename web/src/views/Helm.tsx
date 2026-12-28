import { useRef, useState } from "react";
import Annunciator from "../mfd/Annunciator";
import BoatInstrument from "../mfd/BoatInstrument";
import HelmControls from "../mfd/HelmControls";
import PowerPoleControls from "../mfd/PowerPoleControls";
import SafetyBar, { useSafetyBarInset } from "../mfd/SafetyBar";
import { useRefusal, useStaleSeconds, useSteerHold } from "../status/hooks";
import type { Side } from "../status/steer";
import { useDaemon } from "../useDaemon";

export default function Helm() {
  const { state, error } = useDaemon();
  const safetyBar = useRef<HTMLDivElement>(null);
  const staleS = useStaleSeconds(state);
  const [refused, setRefused] = useRefusal();
  const [finger, setFinger] = useState<Side | null>(null);
  const hold = useSteerHold(state, finger);
  useSafetyBarInset(safetyBar, state !== null);

  if (!state) {
    return <div className="waiting">Connecting to Fishing Mate… {error}</div>;
  }

  const live = staleS === null;
  return (
    <div className={`helm ${live ? "" : "not-live"}`}>
      {/* One fixed cell: extra alerts take their room from the instrument, never from a control. */}
      <div className="watch">
        <Annunciator state={state} staleS={staleS} refused={refused ?? error} hold={hold} onError={setRefused} />
        <BoatInstrument state={state} live={live} motorLive={state.connected} />
      </div>
      <section className="board pole-board" aria-label="Power-Pole">
        <header className="board-head">
          <h2>Power-Pole</h2>
        </header>
        <PowerPoleControls state={state} onError={setRefused} />
      </section>
      <HelmControls state={state} onError={setRefused} onHeld={setFinger} title="Trolling Motor (i-Pilot)" />
      <SafetyBar state={state} barRef={safetyBar} onError={setRefused} />
    </div>
  );
}
