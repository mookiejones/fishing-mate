import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import Helm from "./views/Helm";
import SimInspector from "./views/SimInspector";
import ConfigView from "./views/Config";

export default function App() {
  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">FM</span>
          <div>
            <strong>Fishing Mate</strong>
            <small>ActionCraft 1890 · i-Pilot</small>
          </div>
        </div>
        <nav>
          <NavLink to="/helm">Helm</NavLink>
          <NavLink to="/sim">3D Sim & Inspector</NavLink>
          <NavLink to="/config">Config</NavLink>
        </nav>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Navigate to="/helm" replace />} />
          <Route path="/helm" element={<Helm />} />
          <Route path="/sim" element={<SimInspector />} />
          <Route path="/config" element={<ConfigView />} />
        </Routes>
      </main>
    </div>
  );
}
