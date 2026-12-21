import { useLayoutEffect, type RefObject } from "react";

type BarRef = RefObject<HTMLDivElement | null>;
import { api } from "../api";
import type { DaemonState } from "../types";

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

export default function SafetyBar({
  state,
  barRef,
  onError,
}: {
  state: DaemonState;
  barRef: BarRef;
  onError: (message: string) => void;
}) {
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
        className="btn arm"
        disabled={state.estop || !state.connected}
        onClick={() => run(() => (state.armed ? api.disarm() : api.arm()))}
      >
        {state.armed ? "DISARM" : "ARM CONTROL"}
      </button>
      <button type="button" className="btn estop" onClick={() => run(() => api.estop())}>
        E-STOP
      </button>
      {state.estop && (
        <button type="button" className="btn warn" onClick={() => run(() => api.clearEstop())}>
          CLEAR E-STOP
        </button>
      )}
    </div>
  );
}
