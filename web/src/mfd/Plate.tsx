import { memo, useLayoutEffect, useRef, useState } from "react";
import { platePath, type PlateShape } from "./plateGeometry";

const EDGE_INSET = 1.5;
const LINE_INSET = 8;
/** How far the face stands off the boat. Same as --lift in tokens.css. */
const LIFT = 3;

/**
 * Shaped sign plate drawn behind a button's content. The button itself stays a
 * plain rectangle, so the whole cell is the touch target.
 */
function Plate({ shape }: { shape: PlateShape }) {
  const ref = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const host = ref.current?.parentElement;
    if (!host) return;
    const read = () => {
      const width = host.clientWidth;
      const height = host.clientHeight;
      setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  const { width } = size;
  const height = size.height - LIFT;
  const face = width > 0 && height > 0 ? platePath(shape, width, height, EDGE_INSET, 9) : null;
  return (
    <svg ref={ref} className="plate-svg" aria-hidden="true" focusable="false">
      {face && (
        <>
          <path className="plate-edge" d={face} transform={`translate(0 ${LIFT})`} />
          <path className="plate-face" d={face} />
          <path className="plate-inset" d={platePath(shape, width, height, LINE_INSET, 6)} />
        </>
      )}
    </svg>
  );
}

export default memo(Plate);
