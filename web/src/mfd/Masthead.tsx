import { NavLink, useLocation } from "react-router-dom";
import { useStaleSeconds } from "../status/hooks";
import ThemeSwitch from "../theme/ThemeSwitch";
import { useDaemon } from "../useDaemon";
import SlidingPlate from "./SlidingPlate";
import StatusStrip from "./StatusStrip";

const SCREENS = [
  { to: "/helm", label: "Helm" },
  { to: "/sim", label: "3D Sim" },
  { to: "/config", label: "Config" },
];

function ScreenTabs() {
  const { pathname } = useLocation();
  return (
    <nav className="tabs" aria-label="Screens">
      {SCREENS.map(({ to, label }) => (
        <NavLink key={to} to={to} className="tab">
          {label}
        </NavLink>
      ))}
      <SlidingPlate at={SCREENS.findIndex(({ to }) => pathname.startsWith(to))}>
        {SCREENS.map(({ to, label }) => (
          <span key={to} className="tab">
            {label}
          </span>
        ))}
      </SlidingPlate>
    </nav>
  );
}

/** Navigation stays at the top on every device, away from the steer pads. */
export default function Masthead() {
  const { state, transport } = useDaemon();
  const staleS = useStaleSeconds(state);
  return (
    <header className="masthead">
      <ScreenTabs />
      {state && <StatusStrip state={state} transport={transport} staleS={staleS} />}
      <ThemeSwitch position={state?.boat} />
    </header>
  );
}
