import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import Masthead from "./mfd/Masthead";
import ConfigView from "./views/Config";
import Helm from "./views/Helm";

const SimInspector = lazy(() => import("./views/SimInspector"));

export default function App() {
  return (
    <div className="app-shell">
      <Masthead />
      <main>
        <Routes>
          <Route path="/" element={<Navigate to="/helm" replace />} />
          <Route path="/helm" element={<Helm />} />
          <Route
            path="/sim"
            element={
              <Suspense fallback={<div className="waiting">Loading 3D simulator…</div>}>
                <SimInspector />
              </Suspense>
            }
          />
          <Route path="/config" element={<ConfigView />} />
        </Routes>
      </main>
    </div>
  );
}
