import type { CustomShape, Mark, Screen, Selection, Sheet } from './model';
import { findShape, isHeavy, type ShapeDef } from './shapes';
import { fontCss } from './fonts';

export type Pt = { x: number; y: number };

const RAD = Math.PI / 180;

export function rotate(p: Pt, deg: number): Pt {
  const c = Math.cos(deg * RAD);
  const s = Math.sin(deg * RAD);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}

/** A rotated frame: where an item's center sits in its parent, and how it's turned. */
export type Frame = { x: number; y: number; rotation: number };

export const toLocal = (p: Pt, f: Frame) => rotate({ x: p.x - f.x, y: p.y - f.y }, -f.rotation);
export const toParent = (p: Pt, f: Frame) => {
  const r = rotate(p, f.rotation);
  return { x: r.x + f.x, y: r.y + f.y };
};

/** A mark's frame expressed in artboard space. */
export function markWorldFrame(sheet: Sheet, mark: Mark): Frame {
  const c = toParent(mark, sheet);
  return { x: c.x, y: c.y, rotation: sheet.rotation + mark.rotation };
}

/* ------------------------------------------------------------------------- */
/* Text measurement                                                          */
/* ------------------------------------------------------------------------- */

let measureCtx: CanvasRenderingContext2D | null = null;
const families = new Map<string, string>();
const measured = new Map<string, { w: number; h: number }>();
let fontRoot: Element | null = null;

/** Point measurement at the element that defines the font variables; clears stale sizes once fonts load. */
export function setFontRoot(el: Element | null) {
  fontRoot = el;
  families.clear();
  measured.clear();
}

function family(fontId: string) {
  const css = fontCss(fontId);
  let hit = families.get(css);
  if (!hit && fontRoot) {
    const name = /var\((--[\w-]+)\)/.exec(css)?.[1];
    hit = name ? getComputedStyle(fontRoot).getPropertyValue(name).trim() : css;
    if (hit) families.set(css, hit);
  }
  return hit || 'serif';
}

export function textLines(m: Mark) {
  return m.text.split('\n');
}

export function markSize(m: Mark): { w: number; h: number } {
  if (m.type === 'shape') return { w: m.w, h: m.h };
  if (typeof document === 'undefined') return { w: m.size * m.text.length * 0.6, h: m.size };
  const key = [m.text, m.font, m.weight, m.italic, m.size, m.tracking, m.leading].join('|');
  const hit = measured.get(key);
  if (hit) return hit;
  measureCtx ??= document.createElement('canvas').getContext('2d');
  const ctx = measureCtx!;
  ctx.font = `${m.italic ? 'italic ' : ''}${m.weight} ${m.size}px ${family(m.font)}`;
  const lines = textLines(m);
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width + m.tracking * m.size * Math.max(0, l.length - 1)), m.size * 0.3);
  const size = { w, h: lines.length * m.size * m.leading };
  measured.set(key, size);
  return size;
}

/* ------------------------------------------------------------------------- */
/* Sheet outlines                                                            */
/* ------------------------------------------------------------------------- */

const hash = (s: string) => s.split('').reduce((a, c) => (a * 33 + c.charCodeAt(0)) >>> 0, 5381);

function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/**
 * Walks the rectangle's perimeter and pulls each point inward by a wobbling
 * amount: low-frequency waves for the soft deckle of handmade paper, plus
 * sharp per-step jitter when the edge is torn.
 */
function roughRect(w: number, h: number, id: string, torn: boolean) {
  const rand = seeded(hash(id));
  const amp = torn ? 10 : 4;
  const step = torn ? 5 : 4;
  const waves = Array.from({ length: 4 }, () => ({ f: 0.004 + rand() * 0.03, p: rand() * 6.28, a: rand() }));
  const sides: [Pt, Pt, Pt][] = [
    [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: 0, y: 1 }],
    [{ x: w, y: 0 }, { x: w, y: h }, { x: -1, y: 0 }],
    [{ x: w, y: h }, { x: 0, y: h }, { x: 0, y: -1 }],
    [{ x: 0, y: h }, { x: 0, y: 0 }, { x: 1, y: 0 }],
  ];
  let d = '';
  let travelled = 0;
  for (const [a, b, inward] of sides) {
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(2, Math.round(len / step));
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const s = travelled + t * len;
      const wave = waves.reduce((sum, v) => sum + Math.sin(s * v.f + v.p) * v.a, 0) / 2;
      const jag = torn ? (rand() - 0.5) * 1.4 : (rand() - 0.5) * 0.5;
      const k = amp * (0.5 + 0.5 * wave + jag);
      const x = a.x + (b.x - a.x) * t + inward.x * Math.max(0, k);
      const y = a.y + (b.y - a.y) * t + inward.y * Math.max(0, k);
      d += `${d ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    travelled += len;
  }
  return d + 'Z';
}

function roundedRect(w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  return `M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`;
}

/** A path in a w×h box plus the transform that fits it there. */
export type Outline = { d: string; transform?: string; evenodd?: boolean };

export function fitShape(def: ShapeDef, w: number, h: number): Outline {
  const sx = w / def.vw;
  const sy = h / def.vh;
  return { d: def.d, transform: `scale(${sx} ${sy}) translate(${-(def.ox ?? 0)} ${-(def.oy ?? 0)})`, evenodd: def.evenodd };
}

const outlines = new Map<string, Outline>();

export function sheetOutline(s: Sheet, custom: CustomShape[]): Outline {
  if (s.outline) return fitShape(findShape(s.outline, custom), s.w, s.h);
  const key = [s.id, s.w, s.h, s.edge, s.radius].join('|');
  let o = outlines.get(key);
  if (!o) {
    const d =
      s.edge === 'rounded'
        ? roundedRect(s.w, s.h, s.radius)
        : s.edge === 'deckle' || s.edge === 'torn'
          ? roughRect(s.w, s.h, s.id, s.edge === 'torn')
          : `M0 0H${s.w}V${s.h}H0Z`;
    o = { d };
    if (outlines.size > 400) outlines.clear();
    outlines.set(key, o);
  }
  return o;
}

/* ------------------------------------------------------------------------- */
/* Hit testing                                                               */
/* ------------------------------------------------------------------------- */

let hitCtx: CanvasRenderingContext2D | null = null;
const paths = new Map<string, Path2D>();

function inPath(def: ShapeDef, w: number, h: number, p: Pt) {
  hitCtx ??= document.createElement('canvas').getContext('2d');
  let path = paths.get(def.d);
  if (!path) paths.set(def.d, (path = new Path2D(def.d)));
  // p is relative to the box's center; map into the shape's own viewBox
  const x = ((p.x + w / 2) / w) * def.vw + (def.ox ?? 0);
  const y = ((p.y + h / 2) / h) * def.vh + (def.oy ?? 0);
  return hitCtx!.isPointInPath(path, x, y, def.evenodd ? 'evenodd' : 'nonzero');
}

function inBox(p: Pt, w: number, h: number, pad = 0) {
  return Math.abs(p.x) <= w / 2 + pad && Math.abs(p.y) <= h / 2 + pad;
}

/** Is local point p (relative to the mark's center, unrotated) inside the mark? */
export function inMark(m: Mark, p: Pt, custom: CustomShape[], pad = 0) {
  const { w, h } = markSize(m);
  if (m.type === 'text' || pad) return inBox(p, w, h, pad);
  return inPath(findShape(m.shape, custom), w, h, p);
}

function inSheet(s: Sheet, p: Pt, custom: CustomShape[]) {
  if (!inBox(p, s.w, s.h)) return false;
  return s.outline ? inPath(findShape(s.outline, custom), s.w, s.h, p) : true;
}

/**
 * Topmost thing under the pointer. A click inside a cut hole falls through
 * to the paper beneath, unless that sheet is already selected, in which case
 * it picks the cutout itself so it can be moved.
 */
export function hitTest(screen: Screen, p: Pt, selection: Selection, custom: CustomShape[]): Selection {
  for (let i = screen.sheets.length - 1; i >= 0; i--) {
    const s = screen.sheets[i];
    if (s.hidden) continue;
    const local = toLocal(p, s);
    const focused = selection?.sheet === s.id;
    // Marks on the focused sheet are grabbable even where they hang off the paper
    if (focused) {
      for (let j = s.marks.length - 1; j >= 0; j--) {
        const m = s.marks[j];
        if (!m.hidden && inMark(m, toLocal(local, m), custom, m.type === 'text' ? 4 : 0)) return { sheet: s.id, mark: m.id };
      }
    }
    if (s.locked) continue;
    if (inSheet(s, local, custom) && !s.marks.some((m) => !m.hidden && m.mode === 'cut' && inMark(m, toLocal(local, m), custom))) {
      return { sheet: s.id };
    }
  }
  return null;
}

/* ------------------------------------------------------------------------- */
/* Frost clip: the sheet's outline with its shape cuts punched out           */
/* ------------------------------------------------------------------------- */

let sampler: SVGPathElement | null = null;
const polygons = new Map<string, Pt[][]>();

/** Flattens a path into polygons, one per absolute subpath. */
function samplePath(d: string): Pt[][] {
  const hit = polygons.get(d);
  if (hit) return hit;
  if (!sampler) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('style', 'position:absolute;width:0;height:0;visibility:hidden');
    sampler = document.createElementNS(ns, 'path');
    svg.appendChild(sampler);
    document.body.appendChild(svg);
  }
  const out = d
    .split(/(?=M)/)
    .filter((sub) => sub.trim())
    .map((sub) => {
      sampler!.setAttribute('d', sub);
      const len = sampler!.getTotalLength();
      const n = Math.max(12, Math.min(360, Math.round(len / 1.5)));
      return Array.from({ length: n }, (_, i) => {
        const p = sampler!.getPointAtLength((i / n) * len);
        return { x: p.x, y: p.y };
      });
    });
  polygons.set(d, out);
  return out;
}

const ring = (pts: Pt[]) => 'M' + pts.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L') + 'Z';

/** Places a shape's polygons into a w×h box whose top left is the origin. */
function fitted(def: ShapeDef, w: number, h: number) {
  return samplePath(def.d).map((poly) => poly.map((p) => ({ x: ((p.x - (def.ox ?? 0)) / def.vw) * w, y: ((p.y - (def.oy ?? 0)) / def.vh) * h })));
}

const traceableOutline = (s: Sheet, custom: CustomShape[]) => !!s.outline && !isHeavy(findShape(s.outline, custom));
/** A sheet's edge as path data in its own box; die-cuts too detailed to trace fall back to the rectangle. */
const plainOutline = (s: Sheet, custom: CustomShape[]) => (s.outline ? `M0 0H${s.w}V${s.h}H0Z` : sheetOutline(s, custom).d);

/** Shape cuts on a sheet as polygons, in the sheet's coordinates (origin top left). */
function cutRings(s: Sheet, custom: CustomShape[]): Pt[][] {
  return s.marks
    .filter((m) => !m.hidden && m.mode === 'cut' && m.type === 'shape' && !isHeavy(findShape(m.shape, custom)))
    .flatMap((m) =>
      fitted(findShape(m.shape, custom), m.w, m.h).map((poly) =>
        poly.map((p) => toParent({ x: p.x - m.w / 2, y: p.y - m.h / 2 }, { x: s.w / 2 + m.x, y: s.h / 2 + m.y, rotation: m.rotation })),
      ),
    );
}

/**
 * A CSS clip-path for the frosted layer behind a translucent sheet, in the
 * sheet's own coordinates. Shape cuts become even-odd holes so they stay
 * sharp; text cuts are left frosted (glyph outlines aren't available here).
 */
export function frostClip(s: Sheet, custom: CustomShape[]): string {
  const outline = traceableOutline(s, custom) ? fitted(findShape(s.outline!, custom), s.w, s.h).map(ring).join('') : plainOutline(s, custom);
  return `path(evenodd, '${outline}${cutRings(s, custom).map(ring).join('')}')`;
}

/** The same clip placed in artboard coordinates, for compositing the frost at export. */
export function frostClipOnArtboard(s: Sheet, custom: CustomShape[]): string {
  const outline = traceableOutline(s, custom) ? fitted(findShape(s.outline!, custom), s.w, s.h) : samplePath(plainOutline(s, custom));
  const place = (p: Pt) => toParent({ x: p.x - s.w / 2, y: p.y - s.h / 2 }, s);
  return `path(evenodd, '${[...outline, ...cutRings(s, custom)].map((poly) => ring(poly.map(place))).join('')}')`;
}

export const frostRadius = (s: Sheet) => Math.round(s.blur * 24 * 10) / 10;
