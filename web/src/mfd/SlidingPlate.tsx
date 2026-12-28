import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

interface Box {
  x: number;
  width: number;
  span: number;
}

/**
 * The plate behind the chosen tab, view, or theme. Goes last inside a
 * positioned flex row of choices, and slides to the one numbered `at`.
 *
 * It carries its own copy of the choices and moves that copy back as it moves
 * forward, so every label is readable at every point of the slide.
 */
export default function SlidingPlate({ at, children }: { at: number; children: ReactNode }) {
  const mark = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<Box | null>(null);

  useLayoutEffect(() => {
    const row = mark.current?.parentElement;
    const chosen = row?.children[at];
    if (!row || !(chosen instanceof HTMLElement)) {
      setBox(null);
      return;
    }
    const read = () => {
      const next = { x: chosen.offsetLeft, width: chosen.offsetWidth, span: row.clientWidth };
      setBox((prev) => (prev && prev.x === next.x && prev.width === next.width && prev.span === next.span ? prev : next));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(row);
    observer.observe(chosen);
    return () => observer.disconnect();
  }, [at]);

  return (
    <span ref={mark} className="slide" aria-hidden="true">
      {box && (
        <span className="slide-plate" style={{ width: box.width, transform: `translateX(${box.x}px)` }}>
          <span className="slide-faces" style={{ width: box.span, transform: `translateX(${-box.x}px)` }}>
            {children}
          </span>
        </span>
      )}
    </span>
  );
}
