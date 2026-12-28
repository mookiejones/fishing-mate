import { useEffect, useState, type ReactNode } from "react";
import { api } from "../api";
import Annunciator from "../mfd/Annunciator";
import { CameraIcon, CheckIcon, MotorIcon, SignalIcon, TuneIcon } from "../mfd/icons";
import TouchSlider from "../mfd/TouchSlider";
import { annunciate } from "../status/annunciate";
import { useStaleSeconds } from "../status/hooks";
import type { LocalConfig } from "../types";
import { useDaemon } from "../useDaemon";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

function BoardHead({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <header className="board-head">
      <span className="head-icon">{icon}</span>
      <h2>{title}</h2>
      {children}
    </header>
  );
}

/** What a connection is doing right now, next to the settings for it. */
function LinkTag({ up, text }: { up: boolean; text: string }) {
  return <span className={`head-tag ${up ? "tone-on" : "hollow"}`}>{text}</span>;
}

export default function ConfigView() {
  const { state } = useDaemon();
  const staleS = useStaleSeconds(state);
  const [config, setConfig] = useState<LocalConfig | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [previewTick, setPreviewTick] = useState(0);
  const [previewSrc, setPreviewSrc] = useState<string>("");

  useEffect(() => {
    void api.getConfig().then(setConfig);
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setPreviewTick((value) => value + 1), 500);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!config) return;
    const pole = config.power_pole;
    void api
      .previewUrl({
        role: "port-environment",
        t: previewTick,
        pivot_x: pole.pivot.x,
        pivot_y: pole.pivot.y,
        roi_x: pole.roi.x,
        roi_y: pole.roi.y,
        roi_w: pole.roi.w,
        roi_h: pole.roi.h,
      })
      .then(setPreviewSrc);
  }, [config, previewTick, state?.power_pole.angle_deg]);

  if (!config) return <div className="waiting">Loading config…</div>;

  const save = async () => {
    try {
      const saved = await api.putConfig(config);
      setConfig(saved);
      setStatus({ ok: true, text: saved.configured ? "Saved to this browser / local daemon config." : "Saved." });
    } catch (err) {
      setStatus({ ok: false, text: `Not saved: ${err instanceof Error ? err.message : String(err)}` });
    }
  };

  const fresh = staleS === null;
  const pole = config.power_pole;
  const setPole = (patch: Partial<LocalConfig["power_pole"]>) => setConfig({ ...config, power_pole: { ...pole, ...patch } });
  const setCamera = (index: number, patch: Partial<LocalConfig["cameras"][number]>) =>
    setConfig({ ...config, cameras: config.cameras.map((item, i) => (i === index ? { ...item, ...patch } : item)) });
  const saved = status && (
    <p className={`banner ${status.ok ? "banner-ok" : "banner-alarm"}`} role="status">
      {status.ok && <CheckIcon />}
      {status.text}
    </p>
  );
  // Nothing on this screen drives the motor, so only problems are worth the space.
  const problems = state && (annunciate(state, { staleS }).main.kind === "alert" || annunciate(state, { staleS }).side.length > 0);

  return (
    <div className="config-page">
      {state && problems && <Annunciator state={state} staleS={staleS} refused={null} onError={() => undefined} />}
      <div className="config-grid">
        <div className="config-column">
          <section className="board">
            <BoardHead icon={<MotorIcon />} title="Motor connection">
              {state && <LinkTag up={fresh && state.connected} text={!fresh ? "NO DATA" : state.connected ? "LINK OK" : "LINK LOST"} />}
            </BoardHead>
            <Field label="Mode">
              <select value={config.mode} onChange={(event) => setConfig({ ...config, mode: event.target.value })}>
                <option value="mock">mock / sim (default)</option>
                <option value="device">macOS serial device</option>
                <option value="mac">Linux/Jetson Bluetooth MAC</option>
              </select>
            </Field>
            <Field label="Serial device">
              <input
                value={config.device ?? ""}
                placeholder="/dev/cu.iPilot-SerialPort"
                onChange={(event) => setConfig({ ...config, device: event.target.value || null })}
              />
            </Field>
            <Field label="Motor MAC">
              <input
                value={config.mac ?? ""}
                placeholder={config.placeholder_mac || "AA:BB:CC:DD:EE:FF"}
                onChange={(event) => setConfig({ ...config, mac: event.target.value || null })}
              />
            </Field>
          </section>
          <section className="board">
            <BoardHead icon={<SignalIcon />} title="Signal K">
              {state && <LinkTag up={fresh && state.signalk.connected} text={!fresh ? "NO DATA" : state.signalk.connected ? "STREAMING" : "OFF"} />}
              <a href={config.signalk.admin_url} target="_blank" rel="noreferrer">
                Open Signal K admin UI
              </a>
            </BoardHead>
            <Field label="Stream URL">
              <input
                value={config.signalk.url}
                onChange={(event) => setConfig({ ...config, signalk: { ...config.signalk, url: event.target.value } })}
              />
            </Field>
          </section>
          <section className="board">
            <BoardHead icon={<CameraIcon />} title="Cameras" />
            {config.cameras.map((camera, index) => (
              <div key={camera.id} className="camera-row">
                <strong>{camera.label}</strong>
                <select
                  aria-label={`${camera.label} role`}
                  value={camera.role}
                  onChange={(event) => setCamera(index, { role: event.target.value })}
                >
                  <option value="port-environment">port-environment</option>
                  <option value="bow">bow</option>
                  <option value="stern">stern</option>
                  <option value="poling-platform">poling-platform</option>
                </select>
                <input
                  aria-label={`${camera.label} stream`}
                  placeholder="Stream URL"
                  value={camera.url}
                  onChange={(event) => setCamera(index, { url: event.target.value })}
                />
              </div>
            ))}
            <button type="button" className="btn save-btn" onClick={() => void save()}>
              <span className="btn-label">Save local config</span>
            </button>
            {saved}
          </section>
        </div>
        <section className="board">
          <BoardHead icon={<TuneIcon />} title="Power-Pole calibration" />
          <p className="board-help">Pivot / ROI and stowed/deployed thresholds on the port-side environment camera.</p>
          <div className="calib-frame">
            {previewSrc && <img className="calib-preview" alt="Power-Pole calibration preview" src={previewSrc} />}
          </div>
          <div className="slider-grid">
            {(["x", "y"] as const).map((key) => (
              <TouchSlider
                key={`pivot-${key}`}
                label={`Pivot ${key.toUpperCase()}`}
                shown={pole.pivot[key].toFixed(2)}
                value={pole.pivot[key]}
                min={0}
                max={1}
                step={0.01}
                onChange={(value) => setPole({ pivot: { ...pole.pivot, [key]: value } })}
              />
            ))}
            {(["x", "y", "w", "h"] as const).map((key) => (
              <TouchSlider
                key={`roi-${key}`}
                label={`ROI ${key.toUpperCase()}`}
                shown={pole.roi[key].toFixed(2)}
                value={pole.roi[key]}
                min={0}
                max={1}
                step={0.01}
                onChange={(value) => setPole({ roi: { ...pole.roi, [key]: value } })}
              />
            ))}
            <TouchSlider
              label="Stowed max angle"
              shown={`${pole.stowed_max_deg.toFixed(0)}°`}
              value={pole.stowed_max_deg}
              min={0}
              max={40}
              onChange={(value) => setPole({ stowed_max_deg: value })}
            />
            <TouchSlider
              label="Deployed min angle"
              shown={`${pole.deployed_min_deg.toFixed(0)}°`}
              value={pole.deployed_min_deg}
              min={40}
              max={90}
              onChange={(value) => setPole({ deployed_min_deg: value })}
            />
          </div>
          <button type="button" className="btn save-btn" onClick={() => void save()}>
            <span className="btn-label">Save calibration</span>
          </button>
          {saved}
        </section>
      </div>
    </div>
  );
}
