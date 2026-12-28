import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, HashRouter } from "react-router-dom";
import "@fontsource/overpass/latin-600.css";
import "@fontsource/overpass/latin-800.css";
import "@fontsource/overpass/latin-900.css";
import App from "./App";
import { applyTheme, readThemeMode, resolveTheme } from "./theme/theme";
import "./theme/tokens.css";
import "./styles.css";
import "./motion.css";

applyTheme(resolveTheme(readThemeMode(), new Date()));

const standalone = String(import.meta.env.VITE_STANDALONE_SIM || "").toLowerCase() === "true";
const Router = standalone ? HashRouter : BrowserRouter;
const basename = standalone ? undefined : import.meta.env.BASE_URL.replace(/\/$/, "") || undefined;

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Router basename={basename}>
      <App />
    </Router>
  </React.StrictMode>,
);
