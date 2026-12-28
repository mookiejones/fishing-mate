import { useRef, useState } from "react";
import { api } from "../api";
import Annunciator from "../mfd/Annunciator";
import Figure from "../mfd/Figure";
import FloatingDock, { readDockOpen, writeDockOpen } from "../mfd/FloatingDock";
import { fmtDeg } from "../mfd/format";
import { readingClass, readingLive, type ReadingName } from "../status/freshness";
import HelmControls from "../mfd/HelmControls";
import { leaveGhost } from "../mfd/motion";
import PowerPoleControls from "../mfd/PowerPoleControls";
import SafetyBar, { useSafetyBarInset } from "../mfd/SafetyBar";
import SlidingPlate from "../mfd/SlidingPlate";
import TouchSlider from "../mfd/TouchSlider";
import BoatScene, { type SceneLayers } from "../scene/BoatScene";
import { CAMERA_PRESETS, type CameraPresetId } from "../scene/CameraRig";
import type { PowerPoleVisualState } from "../scene/boat/kinematics";
import { useRefusal, useStaleSeconds, useSteerHold } from "../status/hooks";
import type { Side } from "../status/steer";
import type { DaemonState, InspectorEvent } from "../types";
import { useDaemon, useInspectorEvents } from "../useDaemon";

const CAMERAS = Object.keys(CAMERA_PRESETS) as CameraPresetId[];

const POLE_LABELS: Record<PowerPoleVisualState, string> = {
  stowed: "STOWED",
  transitioning: "TRANSIT",
  deployed: "DEPLOYED",
};

function Toggle({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`seg-btn ${on ? "active" : ""}`} aria-pressed={on} onClick={onClick}>
      {label}
    </button>
  );
}

/** One reading over the scene: digits when it is live, a dash when it is not. */
function HudReading({
  state,
  name,
  label,
  text,
  unit,
  className,
}: {
  state: DaemonState;
  name: ReadingName;
  label: string;
  text: string;
  unit?: string;
  className?: string;
}) {
  const live = readingLive(state, name);
  return (
    <div className={readingClass(state, name, className)}>
      <dt>{label}</dt>
      <dd>
        {live ? <Figure text={text} /> : "—"} {live && unit && <small>{unit}</small>}
      </dd>
    </div>
  );
}

function Log({ title, events, text }: { title: string; events: InspectorEvent[]; text: (event: InspectorEvent) => string }) {
  return (
    <section>
      <h2>{title}</h2>
      <div className="log">
        {events.map((event, index) => (
          <div key={`${event.ts}-${index}`} className={event.direction === "tx" ? "tx" : "rx"}>
            {event.direction} {text(event)}
          </div>
        ))}
      </div>
    </section>
  );
}

export default function SimInspector() {
  const { state } = useDaemon();
  const { events } = useInspectorEvents();
  const staleS = useStaleSeconds(state);
  const [preset, setPreset] = useState<CameraPresetId>("chase");
  const [hud, setHud] = useState(true);
  const [layers, setLayers] = useState<SceneLayers>({ vectors: true, wake: true, grid: false });
  const [poleVisual, setPoleVisual] = useState<PowerPoleVisualState>("stowed");
  const [dockOpen, setDockOpen] = useState(() => readDockOpen("drive"));
  const [poleOpen, setPoleOpen] = useState(() => readDockOpen("pole"));
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [refused, setRefused] = useRefusal();
  const [finger, setFinger] = useState<Side | null>(null);
  const hold = useSteerHold(state, finger);
  const stage = useRef<HTMLDivElement>(null);
  const safetyBar = useRef<HTMLDivElement>(null);
  useSafetyBarInset(safetyBar, state !== null);

  if (!state) return <div className="waiting">Loading simulator…</div>;

  const toggleLayer = (key: keyof SceneLayers) => setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  const fadeOut = (panel: string) => leaveGhost(stage.current?.querySelector<HTMLElement>(panel) ?? null);
  const setDriveOpen = (open: boolean) => {
    if (!open) fadeOut(".drive-dock");
    setDockOpen(open);
    writeDockOpen("drive", open);
  };
  const setPolePanelOpen = (open: boolean) => {
    if (!open) fadeOut(".pole-dock");
    setPoleOpen(open);
    writeDockOpen("pole", open);
  };
  const toggleInspector = () => {
    if (inspectorOpen) fadeOut(".inspector-dock");
    setInspectorOpen(!inspectorOpen);
  };

  return (
    <div className="sim">
      <div className="hud-tools">
        <div className="seg" role="group" aria-label="Camera view">
          {CAMERAS.map((id) => (
            <button key={id} type="button" className="seg-btn" aria-pressed={preset === id} onClick={() => setPreset(id)}>
              {CAMERA_PRESETS[id].label}
            </button>
          ))}
          <SlidingPlate at={CAMERAS.indexOf(preset)}>
            {CAMERAS.map((id) => (
              <span key={id} className="seg-btn">
                {CAMERA_PRESETS[id].label}
              </span>
            ))}
          </SlidingPlate>
        </div>
        <div className="seg" role="group" aria-label="Scene layers">
          <Toggle label="HUD" on={hud} onClick={() => setHud(!hud)} />
          <Toggle label="Vectors" on={layers.vectors} onClick={() => toggleLayer("vectors")} />
          <Toggle label="Wake" on={layers.wake} onClick={() => toggleLayer("wake")} />
          <Toggle label="Grid" on={layers.grid} onClick={() => toggleLayer("grid")} />
        </div>
        <div className="seg" role="group" aria-label="Panels">
          <Toggle label="Pole" on={poleOpen} onClick={() => setPolePanelOpen(!poleOpen)} />
          <Toggle label="Drive" on={dockOpen} onClick={() => setDriveOpen(!dockOpen)} />
          <Toggle label="Inspector" on={inspectorOpen} onClick={toggleInspector} />
        </div>
      </div>
      <div ref={stage} className={`sim-stage ${staleS === null ? "" : "not-live"}`}>
        <div className="scene-wrap">
          <BoatScene state={state} preset={preset} layers={layers} onPoleVisualState={setPoleVisual} />
        </div>
        <Annunciator state={state} staleS={staleS} refused={refused} hold={hold} onError={setRefused} />
        {hud && (
          <dl className="hud-top board">
            <HudReading state={state} name="heading" label="HDG" text={fmtDeg(state.boat.heading_deg)} className="hud-big" />
            <HudReading state={state} name="sog" label="SOG" text={state.boat.sog_mph.toFixed(1)} className="hud-big" />
            <HudReading state={state} name="cog" label="COG" text={fmtDeg(state.boat.cog_deg)} className="read-course" />
            <HudReading state={state} name="depth" label="DPT" text={state.boat.depth_m.toFixed(1)} unit="m" />
            <div className={state.connected ? "" : "not-live"}>
              <dt>PROP</dt>
              <dd>{state.motor.prop_on ? <Figure text={state.motor.speed.toFixed(1)} /> : "OFF"}</dd>
            </div>
            <div className={readingClass(state, "power_pole", `hud-pole pole-${poleVisual}`)}>
              <dt>POLE</dt>
              <dd>
                {readingLive(state, "power_pole")
                  ? `${POLE_LABELS[poleVisual]} ${state.power_pole.angle_deg.toFixed(0)}°`
                  : "—"}
              </dd>
            </div>
          </dl>
        )}
        {poleOpen && (
          <FloatingDock
            id="pole"
            className="pole-dock"
            ariaLabel="Power-Pole"
            title="Power-Pole"
            onHide={() => setPolePanelOpen(false)}
          >
            <PowerPoleControls state={state} onError={setRefused} showSlider />
          </FloatingDock>
        )}
        {dockOpen && (
          <FloatingDock
            id="drive"
            className="drive-dock"
            ariaLabel="Trolling motor drive"
            title="Trolling Motor (i-Pilot)"
            onHide={() => setDriveOpen(false)}
          >
            <HelmControls state={state} onError={setRefused} onHeld={setFinger} />
            <div className="dock-env">
              <h3>Sim conditions</h3>
              <TouchSlider
                label="Wind"
                shown={state.environment.wind_speed_mps.toFixed(1)}
                min={0}
                max={12}
                step={0.1}
                value={state.environment.wind_speed_mps}
                onChange={(wind_speed_mps) => void api.environment({ wind_speed_mps })}
              />
              <TouchSlider
                label="Current"
                shown={state.environment.current_speed_mps.toFixed(2)}
                min={0}
                max={2}
                step={0.05}
                value={state.environment.current_speed_mps}
                onChange={(current_speed_mps) => void api.environment({ current_speed_mps })}
              />
              <button type="button" className="btn secondary" onClick={() => void api.remoteOverride()}>
                <span className="btn-label">REMOTE OVERRIDE</span>
              </button>
              <button
                type="button"
                className="btn secondary"
                onClick={() => void api.linkLoss(!state.connected ? false : true)}
              >
                <span className="btn-label">{state.connected ? "LINK LOSS" : "RESTORE LINK"}</span>
              </button>
            </div>
          </FloatingDock>
        )}
        {inspectorOpen && (
          <aside className="inspector-dock board" aria-label="Protocol inspector">
            <Log
              title="i-Pilot frames"
              events={events.filter((event) => event.type === "ipilot").slice(-40)}
              text={(event) => `${event.decoded} ${event.hex}`}
            />
            <Log
              title="Signal K deltas"
              events={events.filter((event) => event.type === "signalk").slice(-20)}
              text={(event) => JSON.stringify(event.delta).slice(0, 180)}
            />
          </aside>
        )}
        <SafetyBar state={state} barRef={safetyBar} onError={setRefused} />
      </div>
    </div>
  );
}
