import { useRef } from "react";
import { firstFigure, nextFigure, type FigureState } from "../status/figure";

/** A reading whose changed digits slide into place. The new value is always the only one on the screen. */
export default function Figure({ text }: { text: string }) {
  const figure = useRef<FigureState | null>(null);
  const now = performance.now();
  figure.current = figure.current ? nextFigure(figure.current, text, now) : firstFigure(text, now);
  const { cells } = figure.current;
  return (
    <span className="figure" role="text" aria-label={text}>
      {cells.map(({ char, slides, rising }, i) => (
        <span
          key={`${cells.length - i}.${slides}`}
          className={`digit ${slides === 0 ? "" : rising ? "rising" : "falling"}`}
          aria-hidden="true"
        >
          {char}
        </span>
      ))}
    </span>
  );
}
