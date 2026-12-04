import { uid, type Mark, type Screen, type Sheet } from './model';

/**
 * In-betweens: screens that sketch a moment in the motion between two key
 * screens. A screen marked `between` takes the nearest key screen above it
 * in the list as "before" and the nearest one below as "after", so
 * reordering the list rewires it with no bookkeeping.
 *
 * Sheets are matched across the two keys by name (duplicating a screen
 * keeps names, so that's usually free). A matched pair can be brought into
 * the in-between as it is before, as it is after, or blended part way:
 * numbers and colors are interpolated, everything else (texture, edge,
 * text, font) comes from whichever side is nearer.
 */

export type Neighbors = { before?: Screen; after?: Screen };
export type Pair = { before?: Sheet; after?: Sheet };
export type Side = 'before' | 'blend' | 'after';

export function neighborsOf(screens: Screen[], id: string): Neighbors {
  const i = screens.findIndex((s) => s.id === id);
  if (i < 0) return {};
  let before: Screen | undefined;
  let after: Screen | undefined;
  for (let j = i - 1; j >= 0 && !before; j--) if (!screens[j].between) before = screens[j];
  for (let j = i + 1; j < screens.length && !after; j++) if (!screens[j].between) after = screens[j];
  return { before, after };
}

/** Where a new in-between at index `at` should sit: halfway between the frames on either side of it. */
export function progressAt(screens: Screen[], at: number) {
  const lo = screens[at - 1]?.between?.t ?? 0;
  const hi = screens[at]?.between?.t ?? 1;
  return Math.round(((lo + hi) / 2) * 100) / 100;
}

/* ---------------------------------------------------------------- pairing -- */

/**
 * Matches two stacks by name, in order. The result is one stack, bottom →
 * top: the first's order, with anything only in the second slotted just
 * above whatever sat under it there.
 */
function pairBy<T extends { name: string }>(as: T[], bs: T[]): { a?: T; b?: T }[] {
  const used = new Set<T>();
  const out: { a?: T; b?: T }[] = as.map((a) => {
    const b = bs.find((x) => !used.has(x) && x.name === a.name);
    if (b) used.add(b);
    return { a, b };
  });
  bs.forEach((b, i) => {
    if (used.has(b)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const k = out.findIndex((p) => p.b === bs[j]);
      if (k >= 0) {
        at = k + 1;
        break;
      }
    }
    out.splice(at, 0, { b });
    used.add(b);
  });
  return out;
}

export function pairSheets(n: Neighbors): Pair[] {
  return pairBy(n.before?.sheets ?? [], n.after?.sheets ?? []).map(({ a, b }) => ({ before: a, after: b }));
}

/** Whether an in-between sheet was brought in from this pair. */
export const linkedTo = (s: Sheet, p: Pair) =>
  !!s.link && ((!!p.before && s.link.before === p.before.id) || (!!p.after && s.link.after === p.after.id));

/** The source sheets an in-between sheet was blended from, found by id, or by name if the id is gone. */
export function sourcesOf(s: Sheet, n: Neighbors): Pair {
  if (!s.link) return {};
  const find = (sc: Screen | undefined, id: string | null) => sc?.sheets.find((x) => x.id === id) ?? sc?.sheets.find((x) => x.name === s.name);
  return { before: find(n.before, s.link.before), after: find(n.after, s.link.after) };
}

/* --------------------------------------------------------------- blending -- */

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const round = (v: number) => Math.round(v * 100) / 100;
/** The short way round, so −170° to 170° turns 20°, not 340°. */
const lerpAngle = (a: number, b: number, t: number) => a + (((((b - a) % 360) + 540) % 360) - 180) * t;

function rgb(c: string): number[] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((x) => x + x).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

export function lerpColor(a: string, b: string, t: number) {
  const A = rgb(a);
  const B = rgb(b);
  if (!A || !B) return t < 0.5 ? a : b;
  return '#' + A.map((v, i) => Math.round(lerp(v, B[i], t)).toString(16).padStart(2, '0')).join('');
}

const SHEET_NUMS = ['x', 'y', 'w', 'h', 'grain', 'grainScale', 'thickness', 'opacity', 'blur', 'radius', 'rough', 'wave', 'fray'] as const;
const SHEET_OPTIONAL = ['shadow', 'lift', 'softness'] as const;
const MARK_NUMS = ['x', 'y', 'w', 'h', 'spread', 'border', 'size', 'tracking', 'leading', 'inkOpacity', 'depth'] as const;

/** Both sides: interpolate. One side: only kept when that side is the nearer one, so a word swaps rather than doubling up. */
function blendMark(a: Mark | undefined, b: Mark | undefined, t: number): Mark | null {
  const near = t < 0.5 ? a : b;
  if (!a || !b) return near ? { ...near } : null;
  const out: Mark = { ...near! };
  for (const k of MARK_NUMS) out[k] = round(lerp(a[k], b[k], t));
  out.rotation = round(lerpAngle(a.rotation, b.rotation, t));
  out.ink = lerpColor(a.ink, b.ink, t);
  return out;
}

/**
 * One sheet at t between its two sources. `own` is the timing it keeps
 * (null follows the screen). Pass `keep` to re-blend a sheet already in the
 * in-between: it keeps its id, name, visibility and the ids of its cutouts,
 * so the selection survives a scrub.
 */
export function blendSheet(a: Sheet | undefined, b: Sheet | undefined, t: number, own: number | null, keep?: Sheet): Sheet {
  const src = (t < 0.5 ? a : b) ?? a ?? b;
  if (!src) throw new Error('blendSheet needs a source');
  const out: Sheet = { ...src };
  let marks: Mark[];
  if (a && b) {
    for (const k of SHEET_NUMS) out[k] = round(lerp(a[k], b[k], t));
    for (const k of SHEET_OPTIONAL) if (a[k] !== undefined || b[k] !== undefined) out[k] = round(lerp(a[k] ?? 1, b[k] ?? 1, t));
    out.rotation = round(lerpAngle(a.rotation, b.rotation, t));
    out.color = lerpColor(a.color, b.color, t);
    marks = pairBy(a.marks, b.marks).flatMap(({ a: ma, b: mb }) => blendMark(ma, mb, t) ?? []);
  } else {
    marks = src.marks.map((m) => ({ ...m }));
  }
  const taken = new Set<string>();
  marks = marks.map((m) => {
    const prev = keep?.marks.find((x) => !taken.has(x.id) && x.name === m.name);
    if (prev) taken.add(prev.id);
    return { ...m, id: prev?.id ?? uid('m') };
  });
  return {
    ...out,
    id: keep?.id ?? uid('s'),
    name: keep?.name ?? src.name,
    hidden: keep?.hidden ?? src.hidden,
    locked: keep?.locked ?? src.locked,
    marks,
    link: { before: a?.id ?? null, after: b?.id ?? null, t: own },
  };
}

const sideT = (side: Side, screenT: number) => (side === 'before' ? 0 : side === 'after' ? 1 : screenT);

/**
 * Brings pair k into the in-between, or re-sets it if it's already there.
 * Before and After pin the sheet to that end (a hold); Blend follows the
 * screen's progress. A new sheet goes just above the nearest sheet beneath
 * it that's already been brought in.
 */
export function placePair(screen: Screen, n: Neighbors, k: number, side: Side): { screen: Screen; id: string } {
  const pairs = pairSheets(n);
  const p = pairs[k];
  const T = screen.between?.t ?? 0.5;
  const t = sideT(side, T);
  const i = screen.sheets.findIndex((s) => linkedTo(s, p));
  const keep = i >= 0 ? screen.sheets[i] : undefined;
  const sheet = blendSheet(p.before, p.after, t, side === 'blend' ? null : t, keep);
  const sheets = [...screen.sheets];
  if (keep) sheets[i] = sheet;
  else {
    let at = 0;
    for (let j = k - 1; j >= 0; j--) {
      const below = sheets.findIndex((s) => linkedTo(s, pairs[j]));
      if (below >= 0) {
        at = below + 1;
        break;
      }
    }
    sheets.splice(at, 0, sheet);
  }
  return { screen: { ...screen, sheets }, id: sheet.id };
}

/** Re-blends every linked sheet from its sources as they are now. Hand edits to those sheets are replaced. */
export function reblend(screen: Screen, n: Neighbors, only?: (s: Sheet) => boolean): Screen {
  const T = screen.between?.t ?? 0.5;
  let changed = false;
  const sheets = screen.sheets.map((s) => {
    if (!s.link || (only && !only(s))) return s;
    const src = sourcesOf(s, n);
    if (!src.before && !src.after) return s;
    changed = true;
    return blendSheet(src.before, src.after, s.link.t ?? T, s.link.t, s);
  });
  return changed ? { ...screen, sheets } : screen;
}

/** Brings in every pair that isn't there yet, and re-blends the ones that are. */
export function blendAll(screen: Screen, n: Neighbors): Screen {
  let sc = reblend(screen, n);
  pairSheets(n).forEach((p, k) => {
    if (!sc.sheets.some((s) => linkedTo(s, p))) sc = placePair(sc, n, k, 'blend').screen;
  });
  return sc;
}

/** A new in-between for index `at` in the list, already blended from the key screens either side of it. */
export function makeBetween(screens: Screen[], at: number): Screen {
  const t = progressAt(screens, at);
  const draft: Screen = { id: uid('p'), name: 'In-between', width: 1080, height: 1920, background: '#1f1d1b', sheets: [], between: { t } };
  const list = [...screens];
  list.splice(at, 0, draft);
  const n = neighborsOf(list, draft.id);
  const base = n.before ?? n.after;
  if (!base) return draft;
  const bg = n.before && n.after ? lerpColor(n.before.background, n.after.background, t) : base.background;
  return blendAll({ ...draft, width: base.width, height: base.height, background: bg }, n);
}
