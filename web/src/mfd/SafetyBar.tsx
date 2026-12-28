import { useLayoutEffect, type RefObject } from "react";

type BarRef = RefObject<HTMLDivElement | null>;
import { api } from "../api";
import { ESTOP_NOT_SENT } from "../status/annunciate";
import type { DaemonState } from "../types";
import { useChanges } from "./motion";
import Plate from "./Plate";

export function useSafetyBarInset(bar: BarRef, mounted: boolean) {
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    const root = document.documentElement;
    const apply = () => {
      const pinned = window.getComputedStyle(el).position === "fixed";
      root.style.setProperty("--helm-safety-bar-h", pinned ? `${Math.ceil(el.getBoundingClientRect().height)}px` : "0px");
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(el);
    window.addEventListener("resize", apply);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", apply);
      root.style.removeProperty("--helm-safety-bar-h");
    };
  }, [bar, mounted]);
}

function controlState(state: DaemonState): string {
  if (state.estop) return "STOPPED";
  if (!state.connected) return "NO LINK";
  return state.armed ? "ARMED" : "PASSIVE";
}

/**
 * Arm and E-Stop, in the same place on Helm and 3D Sim. Clear E-Stop is in the
 * annunciator, so a second tap on E-Stop can never land on Clear or Arm.
 */
export default function SafetyBar({
  state,
  barRef,
  onError,
}: {
  state: DaemonState;
  barRef: BarRef;
  onError: (message: string) => void;
}) {
  const armedChanges = useChanges(state.armed);
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="helm-safety-bar" ref={barRef as RefObject<HTMLDivElement>}>
      <button
        type="button"
        className={`btn arm-btn ${state.armed ? "armed" : ""}`}
        disabled={state.estop || !state.connected}
        onClick={() => run(() => (state.armed ? api.disarm() : api.arm()))}
      >
        {state.armed && armedChanges > 0 && <i key={armedChanges} className="ping" />}
        <span className="arm-state" aria-hidden="true">
          {controlState(state)}
        </span>
        <span className="btn-label">{state.armed ? "DISARM" : "ARM CONTROL"}</span>
      </button>
      <button type="button" className="btn shaped estop-btn" onClick={() => void api.estop().catch(() => onError(ESTOP_NOT_SENT))}>
        <Plate shape="octagon" />
        <span className="btn-label">E-STOP</span>
      </button>
    </div>
  );
}
