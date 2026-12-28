import { NavLink } from "react-router-dom";
import { useStaleSeconds } from "../status/hooks";
import ThemeSwitch from "../theme/ThemeSwitch";
import { useDaemon } from "../useDaemon";
import StatusStrip from "./StatusStrip";

/** Navigation stays at the top on every device, away from the steer pads. */
export default function Masthead() {
  const { state, transport } = useDaemon();
  const staleS = useStaleSeconds(state);
  return (
    <header className="masthead">
      <nav aria-label="Screens">
        <NavLink to="/helm">Helm</NavLink>
        <NavLink to="/sim">3D Sim</NavLink>
        <NavLink to="/config">Config</NavLink>
      </nav>
      <strong className="brand">Fishing Mate</strong>
      {state && <StatusStrip state={state} transport={transport} staleS={staleS} />}
      <ThemeSwitch position={state?.boat} />
    </header>
  );
}
