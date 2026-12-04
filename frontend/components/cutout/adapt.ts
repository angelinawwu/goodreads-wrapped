import type { Mark, Screen, Sheet } from './model';

/**
 * Lays a screen out again at another size, so one design reads on every device.
 *
 * Two rules, applied all the way down:
 * - Backdrops stretch. A sheet that covers (nearly) the whole artboard, or a
 *   shape mark that covers (nearly) its whole sheet, such as a frame, keeps
 *   its distance from each edge and fills the new shape.
 * - Everything else is one rigid composition. It scales by the factor that
 *   fits the design inside the new frame, around the frame's center, so
 *   overlaps, tucks and alignments between pieces survive.
 *
 * Distances and sizes measured in px (edge insets, type size, corner radius,
 * edge roughness) scale with that factor too.
 */

/** How much of its parent an item must cover, on both axes, to count as a backdrop. */
const COVER = 0.85;
/** Backdrops sit square; a tilted sheet is a piece of the collage. */
const SQUARE = 2;

const covers = (w: number, h: number, rotation: number, pw: number, ph: number) =>
  Math.abs(rotation) <= SQUARE && w >= pw * COVER && h >= ph * COVER;

/** Keeps a centered rect's distance from each edge of its parent, scaled by k, as the parent changes size. */
function stretch(c: number, size: number, from: number, to: number, k: number) {
  const before = c - size / 2 + from / 2;
  const after = from / 2 - (c + size / 2);
  const next = Math.max(1, to - (before + after) * k);
  return { c: -to / 2 + before * k + next / 2, size: next };
}

const scaleMark = (m: Mark, k: number): Mark => ({
  ...m,
  x: m.x * k,
  y: m.y * k,
  w: m.w * k,
  h: m.h * k,
  size: m.size * k,
  spread: m.spread * k,
  border: m.border * k,
});

function adaptSheet(s: Sheet, W0: number, H0: number, W: number, H: number, k: number): Sheet {
  const px = { radius: s.radius * k, rough: s.rough * k };
  if (!covers(s.w, s.h, s.rotation, W0, H0)) {
    return {
      ...s,
      ...px,
      x: W / 2 + (s.x - W0 / 2) * k,
      y: H / 2 + (s.y - H0 / 2) * k,
      w: s.w * k,
      h: s.h * k,
      marks: s.marks.map((m) => scaleMark(m, k)),
    };
  }
  const sx = stretch(s.x - W0 / 2, s.w, W0, W, k);
  const sy = stretch(s.y - H0 / 2, s.h, H0, H, k);
  return {
    ...s,
    ...px,
    x: W / 2 + sx.c,
    y: H / 2 + sy.c,
    w: sx.size,
    h: sy.size,
    marks: s.marks.map((m) => {
      if (m.type !== 'shape' || !covers(m.w, m.h, m.rotation, s.w, s.h)) return scaleMark(m, k);
      const mx = stretch(m.x, m.w, s.w, sx.size, k);
      const my = stretch(m.y, m.h, s.h, sy.size, k);
      return { ...scaleMark(m, k), x: mx.c, y: my.c, w: mx.size, h: my.size };
    }),
  };
}

/** The screen as it would lay out on a W × H device. The design size returns it unchanged. */
export function adaptScreen(screen: Screen, W: number, H: number): Screen {
  const { width: W0, height: H0 } = screen;
  if (W === W0 && H === H0) return screen;
  const k = Math.min(W / W0, H / H0);
  return { ...screen, width: W, height: H, sheets: screen.sheets.map((s) => adaptSheet(s, W0, H0, W, H, k)) };
}
