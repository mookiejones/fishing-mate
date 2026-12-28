/**
 * Decides which digits of a figure move when it changes.
 *
 * The new text is always the only text on the screen, from the first frame. A
 * changed digit slides into place to draw the eye, but only after a quiet
 * spell, so a heading that is swinging does not shimmer.
 */

export const SETTLED_MS = 800;

export interface FigureCell {
  char: string;
  /** Slides so far. A new count is a new element, so the movement starts over. */
  slides: number;
  /** Which way the last slide went. */
  rising: boolean;
}

export interface FigureState {
  text: string;
  /** When the text last changed. */
  at: number;
  cells: FigureCell[];
}

const numeric = (text: string) => Number.parseFloat(text.replace(/[^\d.-]/g, ""));

/** Bearings go up through north: 359 to 000 is a turn to starboard, not a fall. */
function isRising(from: number, to: number, bearing: boolean): boolean {
  if (!bearing) return to >= from;
  return ((((to - from) % 360) + 540) % 360) - 180 >= 0;
}

export function firstFigure(text: string, now: number): FigureState {
  return { text, at: now, cells: [...text].map((char) => ({ char, slides: 0, rising: true })) };
}

/** Places are matched from the right, so 9.9 to 10.0 lines up on the decimal point. */
export function nextFigure(previous: FigureState, text: string, now: number): FigureState {
  if (text === previous.text) return previous;
  const from = numeric(previous.text);
  const to = numeric(text);
  // A dash is a reading going away or coming back. That is news, not a change of value, so it just appears.
  const slides = now - previous.at >= SETTLED_MS && Number.isFinite(from) && Number.isFinite(to);
  const rising = isRising(from, to, text.endsWith("°"));
  const chars = [...text];
  const shift = previous.cells.length - chars.length;
  const cells = chars.map((char, i): FigureCell => {
    const old = previous.cells[i + shift] ?? { char: "", slides: 0, rising: true };
    return slides && old.char !== char ? { char, slides: old.slides + 1, rising } : { ...old, char };
  });
  return { text, at: now, cells };
}
