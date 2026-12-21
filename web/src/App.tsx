import { lazy, Suspense } from "react";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import Helm from "./views/Helm";
import ConfigView from "./views/Config";
import { useDaemon } from "./useDaemon";

const SimInspector = lazy(() => import("./views/SimInspector"));

export default function App() {
  const location = useLocation();
  const sim = location.pathname.startsWith("/sim");
  const { transport } = useDaemon();

  return (
    <div className={`app-shell ${sim ? "sim-mode" : ""}`}>
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">FM</span>
          <div>
            <strong>FISHING MATE</strong>
            <small>ACTIONCRAFT 1890 · I-PILOT</small>
          </div>
        </div>
        <nav className="top-nav">
          <NavLink to="/helm">Helm</NavLink>
          <NavLink to="/sim">3D Sim</NavLink>
          <NavLink to="/config">Config</NavLink>
        </nav>
        {transport === "browser-sim" && <span className="sim-badge">BROWSER SIM</span>}
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Navigate to="/helm" replace />} />
          <Route path="/helm" element={<Helm />} />
          <Route
            path="/sim"
            element={
              <Suspense fallback={<div className="panel">Loading 3D simulator…</div>}>
                <SimInspector />
              </Suspense>
            }
          />
          <Route path="/config" element={<ConfigView />} />
        </Routes>
      </main>
      <nav className="bottom-nav">
        <NavLink to="/helm">Helm</NavLink>
        <NavLink to="/sim">3D Sim</NavLink>
        <NavLink to="/config">Config</NavLink>
      </nav>
    </div>
  );
}
