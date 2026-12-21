import { useEffect, useState } from "react";
import { api, inspectorSocket } from "../api";
import BoatScene from "../scene/BoatScene";
import type { InspectorEvent } from "../types";
import { useDaemon } from "../useDaemon";

export default function SimInspector() {
  const { state } = useDaemon();
  const [events, setEvents] = useState<InspectorEvent[]>([]);

  useEffect(() => {
    const socket = inspectorSocket();
    socket.onmessage = (message) => {
      const payload = JSON.parse(message.data) as InspectorEvent & { events?: InspectorEvent[] };
      if (payload.events) {
        setEvents(payload.events.slice(-80));
        return;
      }
      setEvents((prev) => [...prev.slice(-120), payload]);
    };
    return () => socket.close();
  }, []);

  if (!state) return <div className="panel">Loading simulator…</div>;

  const ipilot = events.filter((event) => event.type === "ipilot");
  const signalk = events.filter((event) => event.type === "signalk");

  return (
    <div className="sim-layout">
      {!state.connected && (
        <div className="banner danger">i-Pilot link lost; watchdog is reconnecting.</div>
      )}
      <div className="scene-wrap">
        <div className="scene-overlay">
          <span className="badge">HDG {state.boat.heading_deg.toFixed(0)}°</span>
          <span className="badge">COG {state.boat.cog_deg.toFixed(0)}°</span>
          <span className="badge">Pole {state.power_pole.angle_deg.toFixed(0)}°</span>
          <span className="badge">{state.connected ? "i-Pilot linked" : "LINK LOST"}</span>
        </div>
        <BoatScene state={state} />
      </div>
      <div>
        <section className="panel sliders">
          <h2>Environment & faults</h2>
          <label>
            Wind {state.environment.wind_speed_mps.toFixed(1)} m/s
            <input
              type="range"
              min={0}
              max={12}
              step={0.1}
              value={state.environment.wind_speed_mps}
              onChange={(event) => void api.environment({ wind_speed_mps: Number(event.target.value) })}
            />
          </label>
          <label>
            Current {state.environment.current_speed_mps.toFixed(2)} m/s
            <input
              type="range"
              min={0}
              max={2}
              step={0.05}
              value={state.environment.current_speed_mps}
              onChange={(event) => void api.environment({ current_speed_mps: Number(event.target.value) })}
            />
          </label>
          <label>
            Power-Pole {state.power_pole.angle_deg.toFixed(0)}°
            <input
              type="range"
              min={0}
              max={90}
              step={1}
              value={state.power_pole.target_deg}
              onChange={(event) => void api.powerPole({ angle_deg: Number(event.target.value) })}
            />
          </label>
          <div className="row">
            <button className="btn" onClick={() => void api.remoteOverride()}>
              Simulate remote override
            </button>
            <button className="btn" onClick={() => void api.linkLoss(true)}>
              Simulate link loss
            </button>
            <button className="btn" onClick={() => void api.linkLoss(false)}>
              Restore link
            </button>
          </div>
        </section>
        <div className="inspector" style={{ marginTop: 12 }}>
          <section className="panel">
            <h2>i-Pilot frames</h2>
            <div className="log">
              {ipilot.slice(-40).map((event, index) => (
                <div key={`${event.ts}-${index}`} className={event.direction === "tx" ? "tx" : "rx"}>
                  {event.direction} {event.decoded} {event.hex}
                </div>
              ))}
            </div>
          </section>
          <section className="panel">
            <h2>Signal K deltas</h2>
            <div className="log">
              {signalk.slice(-20).map((event, index) => (
                <div key={`${event.ts}-${index}`} className={event.direction === "tx" ? "tx" : "rx"}>
                  {event.direction} {JSON.stringify(event.delta).slice(0, 180)}
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
