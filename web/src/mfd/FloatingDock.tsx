import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { GripIcon, HideIcon, ResetDockIcon } from "./icons";

export type DockId = "drive" | "pole";

interface DockPos {
  x: number;
  y: number;
}

interface PlacedDock extends DockPos {
  maxHeight?: number;
}

const OPEN_KEY = (id: DockId) => `fishing-mate.sim.${id}.open`;
const POS_KEY = (id: DockId) => `fishing-mate.sim.${id}.pos`;
const DRAG_THRESHOLD_PX = 6;
const DOUBLE_TAP_MS = 320;
const MARGIN_PX = 8;
/** Room for one more alert row, so it does not land on a dock parked under the annunciator. */
const ALERT_ROW_PX = 56;

export function readDockOpen(id: DockId, fallback = true): boolean {
  try {
    const raw = localStorage.getItem(OPEN_KEY(id));
    if (raw === null) return fallback;
    return raw === "1";
  } catch {
    return fallback;
  }
}

export function writeDockOpen(id: DockId, open: boolean) {
  try {
    localStorage.setItem(OPEN_KEY(id), open ? "1" : "0");
  } catch {
    /* private mode / quota */
  }
}

function readDockPos(id: DockId): DockPos | null {
  try {
    const raw = localStorage.getItem(POS_KEY(id));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DockPos;
    if (typeof parsed?.x === "number" && typeof parsed?.y === "number") return parsed;
  } catch {
    /* ignore corrupt storage */
  }
  return null;
}

function writeDockPos(id: DockId, pos: DockPos | null) {
  try {
    if (!pos) localStorage.removeItem(POS_KEY(id));
    else localStorage.setItem(POS_KEY(id), JSON.stringify({ x: pos.x, y: pos.y }));
  } catch {
    /* private mode / quota */
  }
}

/**
 * Keeps a moved dock inside the 3D viewport. Alerts, Arm, and E-Stop stack above
 * docks, so a dock in their column also stays between them, or its header would
 * end up underneath and it could not be dragged back.
 */
function clampDockPos(panel: HTMLElement, x: number, y: number): PlacedDock {
  const stage = panel.offsetParent as HTMLElement | null;
  if (!stage) return { x, y };
  const stageRect = stage.getBoundingClientRect();
  const panelRect = panel.getBoundingClientRect();
  const maxX = stageRect.width - panelRect.width - MARGIN_PX;
  const left = Math.min(Math.max(x, MARGIN_PX), Math.max(MARGIN_PX, maxX));

  const sharesColumn = (rect: DOMRect) =>
    rect.left - stageRect.left < left + panelRect.width && rect.right - stageRect.left > left;
  let ceiling = MARGIN_PX;
  let floor = stageRect.height - MARGIN_PX;
  const alerts = stage.querySelector(".annunciator-main")?.getBoundingClientRect();
  if (alerts && sharesColumn(alerts)) ceiling = alerts.bottom - stageRect.top + ALERT_ROW_PX + MARGIN_PX;
  const safety = stage.querySelector(".helm-safety-bar")?.getBoundingClientRect();
  if (safety && sharesColumn(safety)) floor = Math.min(floor, safety.top - stageRect.top - MARGIN_PX);

  const maxHeight = Math.max(0, floor - ceiling);
  const lowest = floor - Math.min(panelRect.height, maxHeight);
  return { x: left, y: Math.min(Math.max(y, ceiling), Math.max(ceiling, lowest)), maxHeight };
}

export default function FloatingDock({
  id,
  className,
  ariaLabel,
  title,
  onHide,
  children,
}: {
  id: DockId;
  className: string;
  ariaLabel: string;
  title: string;
  onHide: () => void;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const lastTapRef = useRef(0);
  const [pos, setPos] = useState<PlacedDock | null>(() => readDockPos(id));
  const [movedWidth, setMovedWidth] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);

  const applyClamp = useCallback(
    (next: DockPos | null) => {
      const panel = panelRef.current;
      if (!panel || !next) {
        setPos(next);
        return next;
      }
      const clamped = clampDockPos(panel, next.x, next.y);
      setPos(clamped);
      return clamped;
    },
    [],
  );

  const resetPosition = useCallback(() => {
    writeDockPos(id, null);
    setPos(null);
    setMovedWidth(null);
  }, [id]);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const reclamp = () => {
      setPos((current) => {
        if (!current) return current;
        const clamped = clampDockPos(panel, current.x, current.y);
        writeDockPos(id, clamped);
        return clamped;
      });
    };
    reclamp();
    window.addEventListener("resize", reclamp);
    window.addEventListener("orientationchange", reclamp);
    const observer = new ResizeObserver(reclamp);
    observer.observe(panel);
    if (panel.offsetParent instanceof HTMLElement) observer.observe(panel.offsetParent);
    return () => {
      window.removeEventListener("resize", reclamp);
      window.removeEventListener("orientationchange", reclamp);
      observer.disconnect();
    };
  }, [id]);

  const onHandlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest("button")) return;
    const panel = panelRef.current;
    const stage = panel?.offsetParent;
    if (!panel || !(stage instanceof HTMLElement)) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const panelRect = panel.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: panelRect.left - stageRect.left,
      originY: panelRect.top - stageRect.top,
      moved: false,
    };
    setMovedWidth(panelRect.width);
  };

  const onHandlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const panel = panelRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !panel) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
    drag.moved = true;
    setDragging(true);
    applyClamp({ x: drag.originX + dx, y: drag.originY + dy });
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    if (drag.moved) {
      const panel = panelRef.current;
      if (panel) {
        const stage = panel.offsetParent;
        if (stage instanceof HTMLElement) {
          const panelRect = panel.getBoundingClientRect();
          const stageRect = stage.getBoundingClientRect();
          const clamped = clampDockPos(panel, panelRect.left - stageRect.left, panelRect.top - stageRect.top);
          setPos(clamped);
          writeDockPos(id, clamped);
        }
      }
      return;
    }
    const now = Date.now();
    if (now - lastTapRef.current <= DOUBLE_TAP_MS) {
      lastTapRef.current = 0;
      resetPosition();
      return;
    }
    lastTapRef.current = now;
  };

  const movedStyle = pos
    ? {
        left: pos.x,
        top: pos.y,
        right: "auto" as const,
        bottom: "auto" as const,
        width: movedWidth ?? undefined,
        maxHeight: pos.maxHeight,
      }
    : undefined;

  return (
    <aside
      ref={panelRef}
      className={`${className} board floating-dock ${pos ? "dock-moved" : ""} ${dragging ? "dragging" : ""}`}
      aria-label={ariaLabel}
      style={movedStyle}
    >
      <div
        className="dock-handle"
        onPointerDown={onHandlePointerDown}
        onPointerMove={onHandlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onDoubleClick={(event) => {
          if ((event.target as HTMLElement).closest("button")) return;
          resetPosition();
        }}
      >
        <span className="dock-grip" aria-hidden="true">
          <GripIcon />
        </span>
        <h2>{title}</h2>
        <button
          type="button"
          className="dock-icon-btn"
          aria-label={`Reset ${title} position`}
          title="Reset position"
          onClick={resetPosition}
        >
          <ResetDockIcon />
        </button>
        <button
          type="button"
          className="dock-icon-btn dock-hide"
          aria-label={`Hide ${title}`}
          title="Hide panel"
          onClick={onHide}
        >
          <HideIcon />
        </button>
      </div>
      <div className="dock-body">{children}</div>
    </aside>
  );
}
