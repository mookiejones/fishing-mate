import { useEffect, useState } from "react";
import { api } from "../api";
import type { LocalConfig } from "../types";
import { useDaemon } from "../useDaemon";

export default function ConfigView() {
  const { state } = useDaemon();
  const [config, setConfig] = useState<LocalConfig | null>(null);
  const [status, setStatus] = useState<string>("");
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

  if (!config) return <div className="panel">Loading config…</div>;

  const save = async () => {
    const saved = await api.putConfig(config);
    setConfig(saved);
    setStatus(
      saved.configured
        ? "Saved to this browser / local daemon config."
        : "Saved.",
    );
  };

  const pole = config.power_pole;

  return (
    <div className="config-page">
      <div className="config-grid">
        <section className="panel form-grid">
          <header className="panel-head">
            <h2>Motor connection</h2>
          </header>
          <table className="mfd-table">
            <tbody>
              <tr>
                <th>Mode</th>
                <td>
                  <select value={config.mode} onChange={(event) => setConfig({ ...config, mode: event.target.value })}>
                    <option value="mock">mock / sim (default)</option>
                    <option value="device">macOS serial device</option>
                    <option value="mac">Linux/Jetson Bluetooth MAC</option>
                  </select>
                </td>
              </tr>
              <tr>
                <th>Serial device</th>
                <td>
                  <input
                    value={config.device ?? ""}
                    placeholder="/dev/cu.iPilot-SerialPort"
                    onChange={(event) => setConfig({ ...config, device: event.target.value || null })}
                  />
                </td>
              </tr>
              <tr>
                <th>Motor MAC</th>
                <td>
                  <input
                    value={config.mac ?? ""}
                    placeholder={config.placeholder_mac || "AA:BB:CC:DD:EE:FF"}
                    onChange={(event) => setConfig({ ...config, mac: event.target.value || null })}
                  />
                </td>
              </tr>
            </tbody>
          </table>
          <header className="panel-head">
            <h2>Signal K</h2>
          </header>
          <table className="mfd-table">
            <tbody>
              <tr>
                <th>Stream URL</th>
                <td>
                  <input
                    value={config.signalk.url}
                    onChange={(event) =>
                      setConfig({ ...config, signalk: { ...config.signalk, url: event.target.value } })
                    }
                  />
                </td>
              </tr>
              <tr>
                <th>Admin</th>
                <td>
                  <a href={config.signalk.admin_url} target="_blank" rel="noreferrer">
                    Open Signal K admin UI
                  </a>
                </td>
              </tr>
            </tbody>
          </table>
          <header className="panel-head">
            <h2>Cameras</h2>
          </header>
          <table className="mfd-table">
            <thead>
              <tr>
                <th>Camera</th>
                <th>Role</th>
                <th>Stream</th>
              </tr>
            </thead>
            <tbody>
              {config.cameras.map((camera, index) => (
                <tr key={camera.id}>
                  <td>{camera.label}</td>
                  <td>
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
                  </td>
                  <td>
                    <input
                      value={camera.url}
                      onChange={(event) => {
                        const cameras = config.cameras.map((item, i) =>
                          i === index ? { ...item, url: event.target.value } : item,
                        );
                        setConfig({ ...config, cameras });
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" className="btn arm" onClick={() => void save()}>
            SAVE LOCAL CONFIG
          </button>
          {status && <div className="banner ok">{status}</div>}
        </section>
        <section className="panel form-grid">
          <header className="panel-head">
            <h2>Power-Pole calibration</h2>
          </header>
          <p className="muted">Pivot / ROI and stowed/deployed thresholds on the port-side environment camera.</p>
          {previewSrc && <img className="calib-preview" alt="Power-Pole calibration preview" src={previewSrc} />}
          {(
            [
              ["Pivot X", "pivot", "x"],
              ["Pivot Y", "pivot", "y"],
            ] as const
          ).map(([label, group, key]) => (
            <label key={`${group}-${key}`} className="touch-slider">
              {label} <span className="num">{pole[group][key].toFixed(2)}</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={pole[group][key]}
                onChange={(event) =>
                  setConfig({
                    ...config,
                    power_pole: {
                      ...pole,
                      [group]: { ...pole[group], [key]: Number(event.target.value) },
                    },
                  })
                }
              />
            </label>
          ))}
          {(
            [
              ["ROI X", "x"],
              ["ROI Y", "y"],
              ["ROI W", "w"],
              ["ROI H", "h"],
            ] as const
          ).map(([label, key]) => (
            <label key={key} className="touch-slider">
              {label} <span className="num">{pole.roi[key].toFixed(2)}</span>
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
          <label className="touch-slider">
            Stowed max angle <span className="num">{pole.stowed_max_deg.toFixed(0)}°</span>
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
          <label className="touch-slider">
            Deployed min angle <span className="num">{pole.deployed_min_deg.toFixed(0)}°</span>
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
          <button type="button" className="btn" onClick={() => void save()}>
            SAVE CALIBRATION
          </button>
        </section>
      </div>
    </div>
  );
}
