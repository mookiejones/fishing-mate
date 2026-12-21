import { useEffect, useState } from "react";
import { api } from "../api";
import type { LocalConfig } from "../types";
export default function ConfigView() {
  const [config, setConfig] = useState<LocalConfig | null>(null);
  const [status, setStatus] = useState<string>("");
  const [previewTick, setPreviewTick] = useState(0);

  useEffect(() => {
    void api.getConfig().then(setConfig);
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setPreviewTick((value) => value + 1), 500);
    return () => window.clearInterval(id);
  }, []);

  if (!config) return <div className="panel">Loading config…</div>;

  const save = async () => {
    const saved = await api.putConfig(config);
    setConfig(saved);
    setStatus("Saved to untracked local-config/config.yaml");
  };

  const pole = config.power_pole;

  return (
    <div className="config-grid">
      <section className="panel form-grid">
        <h2>Motor connection</h2>
        <label>
          Mode
          <select value={config.mode} onChange={(event) => setConfig({ ...config, mode: event.target.value })}>
            <option value="mock">mock / sim (default)</option>
            <option value="device">macOS serial device</option>
            <option value="mac">Linux/Jetson Bluetooth MAC</option>
          </select>
        </label>
        <label>
          Serial device
          <input
            value={config.device ?? ""}
            placeholder="/dev/cu.iPilot-SerialPort"
            onChange={(event) => setConfig({ ...config, device: event.target.value || null })}
          />
        </label>
        <label>
          Motor MAC (stored only in local-config)
          <input
            value={config.mac ?? ""}
            placeholder={config.placeholder_mac || "AA:BB:CC:DD:EE:FF"}
            onChange={(event) => setConfig({ ...config, mac: event.target.value || null })}
          />
        </label>
        <h2>Signal K</h2>
        <label>
          Stream URL
          <input
            value={config.signalk.url}
            onChange={(event) =>
              setConfig({ ...config, signalk: { ...config.signalk, url: event.target.value } })
            }
          />
        </label>
        <a href={config.signalk.admin_url} target="_blank" rel="noreferrer">
          Open Signal K admin UI
        </a>
        <h2>Cameras</h2>
        {config.cameras.map((camera, index) => (
          <div key={camera.id} className="form-grid">
            <label>
              {camera.label} role
              <select
                value={camera.role}
                onChange={(event) => {
                  const cameras = config.cameras.map((item, i) =>
                    i === index ? { ...item, role: event.target.value } : item,
                  );
                  setConfig({ ...config, cameras });
                }}
              >
                <option value="port-environment">port-environment</option>
                <option value="bow">bow</option>
                <option value="stern">stern</option>
                <option value="poling-platform">poling-platform</option>
              </select>
            </label>
            <label>
              Stream URL
              <input
                value={camera.url}
                onChange={(event) => {
                  const cameras = config.cameras.map((item, i) =>
                    i === index ? { ...item, url: event.target.value } : item,
                  );
                  setConfig({ ...config, cameras });
                }}
              />
            </label>
          </div>
        ))}
        <button className="btn arm" onClick={() => void save()}>
          Save local config
        </button>
        {status && <div className="banner ok">{status}</div>}
      </section>
      <section className="panel form-grid">
        <h2>Power-Pole calibration</h2>
        <p>Repeatable pivot / ROI and stowed/deployed thresholds on the port-side environment camera.</p>
        <img
          className="calib-preview"
          alt="Power-Pole calibration preview"
          src={`/api/cameras/preview?role=port-environment&t=${previewTick}&pivot_x=${pole.pivot.x}&pivot_y=${pole.pivot.y}&roi_x=${pole.roi.x}&roi_y=${pole.roi.y}&roi_w=${pole.roi.w}&roi_h=${pole.roi.h}`}
        />
        <label>
          Pivot X {pole.pivot.x.toFixed(2)}
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={pole.pivot.x}
            onChange={(event) =>
              setConfig({
                ...config,
                power_pole: { ...pole, pivot: { ...pole.pivot, x: Number(event.target.value) } },
              })
            }
          />
        </label>
        <label>
          Pivot Y {pole.pivot.y.toFixed(2)}
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={pole.pivot.y}
            onChange={(event) =>
              setConfig({
                ...config,
                power_pole: { ...pole, pivot: { ...pole.pivot, y: Number(event.target.value) } },
              })
            }
          />
        </label>
        {(
          [
            ["ROI X", "x"],
            ["ROI Y", "y"],
            ["ROI W", "w"],
            ["ROI H", "h"],
          ] as const
        ).map(([label, key]) => (
          <label key={key}>
            {label} {pole.roi[key].toFixed(2)}
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={pole.roi[key]}
              onChange={(event) =>
                setConfig({
                  ...config,
                  power_pole: { ...pole, roi: { ...pole.roi, [key]: Number(event.target.value) } },
                })
              }
            />
          </label>
        ))}
        <label>
          Stowed max angle {pole.stowed_max_deg.toFixed(0)}°
          <input
            type="range"
            min={0}
            max={40}
            value={pole.stowed_max_deg}
            onChange={(event) =>
              setConfig({
                ...config,
                power_pole: { ...pole, stowed_max_deg: Number(event.target.value) },
              })
            }
          />
        </label>
        <label>
          Deployed min angle {pole.deployed_min_deg.toFixed(0)}°
          <input
            type="range"
            min={40}
            max={90}
            value={pole.deployed_min_deg}
            onChange={(event) =>
              setConfig({
                ...config,
                power_pole: { ...pole, deployed_min_deg: Number(event.target.value) },
              })
            }
          />
        </label>
        <button className="btn" onClick={() => void save()}>
          Save calibration
        </button>
      </section>
    </div>
  );
}
