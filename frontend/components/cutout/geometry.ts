import type { CustomShape, Mark, Screen, Selection, Sheet, SpanStyle } from './model';
import { shapeAt, type ShapeDef, type Tone } from './shapes';
import { fontCss } from './fonts';
import { lineRuns, type Run } from './spans';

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
  drops.clear();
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

const fontString = (m: Mark, s: SpanStyle) =>
  `${(s.italic ?? m.italic) ? 'italic ' : ''}${s.weight ?? m.weight} ${m.size * (s.scale ?? 1)}px ${family(s.font ?? m.font)}`;

const drops = new Map<string, number>();

/**
 * SVG text here is set on its central baseline, so a run in a bigger size or
 * another face would center on the line instead of sitting on it. This is
 * how far down to move a run so its alphabetic baseline meets the mark's.
 */
export function baselineShift(m: Mark, s: SpanStyle): number {
  if (typeof document === 'undefined') return 0;
  const key = [fontString(m, {}), fontString(m, s)].join('|');
  const hit = drops.get(key);
  if (hit !== undefined) return hit;
  measureCtx ??= document.createElement('canvas').getContext('2d');
  const ctx = measureCtx!;
  const drop = (font: string) => {
    ctx.font = font;
    const mt = ctx.measureText('x');
    return (mt.fontBoundingBoxAscent - mt.fontBoundingBoxDescent) / 2;
  };
  const shift = drop(fontString(m, {})) - drop(fontString(m, s));
  drops.set(key, shift);
  return shift;
}

export function markSize(m: Mark): { w: number; h: number } {
  if (m.type === 'shape') return { w: m.w, h: m.h };
  if (typeof document === 'undefined') return { w: m.size * m.text.length * 0.6, h: m.size };
  const key = [m.text, m.font, m.weight, m.italic, m.size, m.tracking, m.leading, JSON.stringify(m.spans ?? null)].join('|');
  const hit = measured.get(key);
  if (hit) return hit;
  measureCtx ??= document.createElement('canvas').getContext('2d');
  const ctx = measureCtx!;
  const lines = lineRuns(m);
  const lineW = (runs: Run[]) => {
    let w = 0;
    let last = 0;
    for (const r of runs) {
      const size = m.size * (r.style.scale ?? 1);
      ctx.font = fontString(m, r.style);
      // Tracking is in em, so it grows with each run's size; the last letter's trails off
      const track = (r.style.tracking ?? m.tracking) * size;
      w += ctx.measureText(r.text).width + track * r.text.length;
      if (r.text) last = track;
    }
    return w - last;
  };
  const w = Math.max(...lines.map(lineW), m.size * 0.3);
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

/** The point `s` px along a rounded rectangle's perimeter (clockwise from the top-left), with its inward normal. */
function onPerimeter(w: number, h: number, r: number, s: number) {
  const q = (Math.PI * r) / 2;
  // Top, top-right arc, right, bottom-right arc, bottom, bottom-left arc, left, top-left arc
  const runs: [number, (t: number) => [number, number, number, number]][] = [
    [w - 2 * r, (t) => [r + t, 0, 0, 1]],
    [q, (t) => arc(w - r, r, -Math.PI / 2 + t / r)],
    [h - 2 * r, (t) => [w, r + t, -1, 0]],
    [q, (t) => arc(w - r, h - r, t / r)],
    [w - 2 * r, (t) => [w - r - t, h, 0, -1]],
    [q, (t) => arc(r, h - r, Math.PI / 2 + t / r)],
    [h - 2 * r, (t) => [0, h - r - t, 1, 0]],
    [q, (t) => arc(r, r, Math.PI + t / r)],
  ];
  function arc(cx: number, cy: number, a: number): [number, number, number, number] {
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, -Math.cos(a), -Math.sin(a)];
  }
  for (const [len, at] of runs) {
    if (len > 0 && s <= len) return at(s);
    s -= len;
  }
  return runs[0][1](0);
}

/**
 * Walks the (rounded) rectangle's perimeter and pulls each point inward by a
 * wobbling amount: slow waves for the soft deckle of handmade paper, plus
 * per-step jitter for fibres and tears.
 */
function roughRect(w: number, h: number, sh: Sheet) {
  const r = Math.max(0, Math.min(sh.radius, w / 2, h / 2));
  const rand = seeded(hash(sh.id) + sh.seed * 7919);
  const step = 4;
  const waves = Array.from({ length: 4 }, () => ({ f: (0.004 + rand() * 0.03) / sh.wave, p: rand() * 6.28, a: rand() }));
  const total = 2 * (w + h - 4 * r) + 2 * Math.PI * r;
  const n = Math.max(8, Math.round(total / step));
  let d = '';
  for (let i = 0; i < n; i++) {
    const s = (i / n) * total;
    const [x, y, nx, ny] = onPerimeter(w, h, r, s);
    const wave = waves.reduce((sum, v) => sum + Math.sin(s * v.f + v.p) * v.a, 0) / 2;
    const jag = (rand() - 0.5) * sh.fray * 2;
    const k = Math.max(0, sh.rough * (0.5 + 0.5 * wave + jag));
    d += `${d ? 'L' : 'M'}${(x + nx * k).toFixed(1)} ${(y + ny * k).toFixed(1)}`;
  }
  return d + 'Z';
}

function roundedRect(w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  return `M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`;
}

/** A path in a w×h box plus the transform that fits it there; `scale` is how much that transform enlarges it. */
export type Outline = { d: string; transform?: string; evenodd?: boolean; scale?: number; tones?: Tone[] };

export function fitShape(def: ShapeDef, w: number, h: number): Outline {
  const sx = w / def.vw;
  const sy = h / def.vh;
  return { d: def.d, transform: `scale(${sx} ${sy}) translate(${-(def.ox ?? 0)} ${-(def.oy ?? 0)})`, evenodd: def.evenodd, scale: Math.sqrt(sx * sy), tones: def.tones };
}

/** Places a shape mark's path on its sheet, given the sheet's center. */
export const shapeTransform = (m: Mark, def: ShapeDef, cx: number, cy: number) =>
  `translate(${cx + m.x} ${cy + m.y}) rotate(${m.rotation}) translate(${-m.w / 2} ${-m.h / 2}) scale(${m.w / def.vw} ${m.h / def.vh}) translate(${-(def.ox ?? 0)} ${-(def.oy ?? 0)})`;

const outlines = new Map<string, Outline>();

export function sheetOutline(s: Sheet, custom: CustomShape[]): Outline {
  if (s.outline) return fitShape(shapeAt(s.outline, custom, s.w, s.h), s.w, s.h);
  const key = [s.id, s.w, s.h, s.edge, s.radius, s.rough, s.wave, s.fray, s.seed].join('|');
  let o = outlines.get(key);
  if (!o) {
    const d = s.edge !== 'clean' && s.rough > 0 ? roughRect(s.w, s.h, s) : s.radius > 0 ? roundedRect(s.w, s.h, s.radius) : `M0 0H${s.w}V${s.h}H0Z`;
    o = { d };
    if (outlines.size > 400) outlines.clear();
    outlines.set(key, o);
  }
  return o;
}

/* ------------------------------------------------------------------------- */
/* Weight and border: a shape grown, shrunk or hollowed                      */
/* ------------------------------------------------------------------------- */

/*
 * Offsetting arbitrary paths exactly needs polygon booleans, so instead the
 * shape is rasterized, turned into a signed distance field, and the contour
 * at the wanted distance is traced back out with marching squares.
 */

const FAR = 1e20;

/** Felzenszwalb's 1D squared distance transform over g[off + i·stride]. */
function edt1d(g: Float32Array, off: number, stride: number, n: number, f: Float64Array, d: Float64Array, v: Int32Array, z: Float64Array) {
  for (let q = 0; q < n; q++) f[q] = g[off + q * stride];
  let k = 0;
  v[0] = 0;
  z[0] = -FAR;
  z[1] = FAR;
  for (let q = 1; q < n; q++) {
    let s: number;
    do {
      const r = v[k];
      s = (f[q] + q * q - (f[r] + r * r)) / (2 * q - 2 * r);
    } while (s <= z[k] && --k > -1);
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = FAR;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const r = v[k];
    d[q] = (q - r) * (q - r) + f[r];
  }
  for (let q = 0; q < n; q++) g[off + q * stride] = d[q];
}

function edt(g: Float32Array, w: number, h: number) {
  const n = Math.max(w, h);
  const f = new Float64Array(n);
  const d = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) edt1d(g, x, w, h, f, d, v, z);
  for (let y = 0; y < h; y++) edt1d(g, y * w, 1, w, f, d, v, z);
}

/** Distance from each grid cell to the shape's edge in px: negative inside. */
function signedDistance(def: ShapeDef, w: number, h: number, pad: number, step: number, gw: number, gh: number) {
  const canvas = document.createElement('canvas');
  canvas.width = gw;
  canvas.height = gh;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.setTransform(1 / step, 0, 0, 1 / step, pad / step, pad / step);
  ctx.scale(w / def.vw, h / def.vh);
  ctx.translate(-(def.ox ?? 0), -(def.oy ?? 0));
  ctx.fill(new Path2D(def.d), def.evenodd ? 'evenodd' : 'nonzero');
  const px = ctx.getImageData(0, 0, gw, gh).data;
  const toIn = new Float32Array(gw * gh);
  const toOut = new Float32Array(gw * gh);
  for (let i = 0; i < gw * gh; i++) {
    // Anti-aliased coverage places the edge inside a pixel, not just between pixels
    const a = px[i * 4 + 3] / 255;
    toIn[i] = a === 1 ? 0 : a === 0 ? FAR : Math.max(0, 0.5 - a) ** 2;
    toOut[i] = a === 1 ? FAR : a === 0 ? 0 : Math.max(0, a - 0.5) ** 2;
  }
  edt(toIn, gw, gh);
  edt(toOut, gw, gh);
  for (let i = 0; i < gw * gh; i++) toIn[i] = (Math.sqrt(toIn[i]) - Math.sqrt(toOut[i])) * step;
  return toIn;
}

/** Closed contours where field f crosses zero, in grid coordinates. */
function marchingSquares(f: Float32Array, gw: number, gh: number): Pt[][] {
  // Grid edges are keyed 2·cell (horizontal, to the right) and 2·cell + 1 (vertical, downward)
  const links = new Map<number, number[]>();
  const link = (a: number, b: number) => {
    (links.get(a) ?? links.set(a, []).get(a)!).push(b);
    (links.get(b) ?? links.set(b, []).get(b)!).push(a);
  };
  for (let j = 0; j < gh - 1; j++) {
    for (let i = 0; i < gw - 1; i++) {
      const k = j * gw + i;
      const a = f[k] < 0;
      const b = f[k + 1] < 0;
      const c = f[k + gw + 1] < 0;
      const d = f[k + gw] < 0;
      if (a === b && b === c && c === d) continue;
      const T = k * 2;
      const R = (k + 1) * 2 + 1;
      const B = (k + gw) * 2;
      const L = k * 2 + 1;
      if (a === c && b === d) {
        // Saddle: the center decides whether the two inside corners join up
        const center = f[k] + f[k + 1] + f[k + gw + 1] + f[k + gw] < 0;
        if (a !== center) {
          link(T, L);
          link(B, R);
        } else {
          link(T, R);
          link(L, B);
        }
        continue;
      }
      const crossed = [a !== b && T, b !== c && R, d !== c && B, a !== d && L].filter((e): e is number => e !== false);
      link(crossed[0], crossed[1]);
    }
  }
  const at = (e: number): Pt => {
    const k = e >> 1;
    const i = k % gw;
    const j = (k - i) / gw;
    const q = e & 1 ? k + gw : k + 1;
    const t = f[k] / (f[k] - f[q]);
    return e & 1 ? { x: i, y: j + t } : { x: i + t, y: j };
  };
  const seen = new Set<number>();
  const rings: Pt[][] = [];
  for (const start of links.keys()) {
    if (seen.has(start)) continue;
    const ring: Pt[] = [];
    let cur: number | undefined = start;
    while (cur !== undefined) {
      seen.add(cur);
      ring.push(at(cur));
      cur = links.get(cur)!.find((n) => !seen.has(n));
    }
    rings.push(ring);
  }
  return rings;
}

/** Ramer–Douglas–Peucker on an open polyline. */
function rdp(pts: Pt[], tol: number): Pt[] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    const a = pts[s];
    const dx = pts[e].x - a.x;
    const dy = pts[e].y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    let far = 0;
    let at = -1;
    for (let i = s + 1; i < e; i++) {
      const dist = Math.abs((pts[i].x - a.x) * dy - (pts[i].y - a.y) * dx) / len;
      if (dist > far) [far, at] = [dist, i];
    }
    if (far > tol) {
      keep[at] = 1;
      stack.push([s, at], [at, e]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

function simplifyRing(pts: Pt[], tol: number): Pt[] {
  let far = 0;
  for (let i = 1; i < pts.length; i++) if (Math.hypot(pts[i].x - pts[0].x, pts[i].y - pts[0].y) > Math.hypot(pts[far].x - pts[0].x, pts[far].y - pts[0].y)) far = i;
  const a = rdp(pts.slice(0, far + 1), tol);
  const b = rdp([...pts.slice(far), pts[0]], tol);
  return [...a, ...b.slice(1, -1)];
}

const reshaped = new Map<string, ShapeDef>();

/** The shape fitted to w×h with its edge moved by `spread` px and, if `border` is set, hollowed to a band that wide. */
function reshape(def: ShapeDef, w: number, h: number, spread: number, border: number): ShapeDef {
  const key = [def.id, def.d.length, w, h, spread, border].join('|');
  const hit = reshaped.get(key);
  if (hit) return hit;
  const pad = Math.max(0, spread) + 4;
  const step = Math.max(0.5, Math.sqrt(((w + pad * 2) * (h + pad * 2)) / 250000));
  const gw = Math.ceil((w + pad * 2) / step) + 1;
  const gh = Math.ceil((h + pad * 2) / step) + 1;
  const sd = signedDistance(def, w, h, pad, step, gw, gh);
  const inner = spread - border;
  for (let i = 0; i < sd.length; i++) sd[i] = border > 0 ? Math.max(sd[i] - spread, inner - sd[i]) : sd[i] - spread;
  const d = marchingSquares(sd, gw, gh)
    .map((r) => simplifyRing(r, 0.3 / step))
    .filter((r) => r.length > 2)
    .map((r) => ring(r.map((p) => ({ x: (p.x + 0.5) * step - pad, y: (p.y + 0.5) * step - pad }))))
    .join('');
  // Sheer parts keep their footprint; only the solid thread takes the weight and border
  const tones = def.tones?.map((t, i) => ({ d: reshape({ ...def, id: `${def.id}~${i}`, d: t.d, tones: undefined }, w, h, 0, 0).d, opacity: t.opacity }));
  const out: ShapeDef = { id: key, label: def.label, d, vw: w, vh: h, evenodd: true, tones };
  if (reshaped.size > 200) reshaped.clear();
  reshaped.set(key, out);
  return out;
}

/** The outline a shape mark is actually drawn and cut with, weight and border applied. */
export function markShape(m: Mark, custom: CustomShape[]): ShapeDef {
  const def = shapeAt(m.shape, custom, m.w, m.h);
  if (!(m.spread || m.border) || typeof document === 'undefined') return def;
  return reshape(def, m.w, m.h, m.spread, m.border);
}

/* ------------------------------------------------------------------------- */
/* Hit testing                                                               */
/* ------------------------------------------------------------------------- */

let hitCtx: CanvasRenderingContext2D | null = null;
const paths = new Map<string, Path2D>();

function pathOf(d: string) {
  let path = paths.get(d);
  if (!path) {
    // Stretched frames make a new path per size
    if (paths.size > 64) paths.clear();
    paths.set(d, (path = new Path2D(d)));
  }
  return path;
}

function inPath(def: ShapeDef, w: number, h: number, p: Pt) {
  hitCtx ??= document.createElement('canvas').getContext('2d');
  // p is relative to the box's center; map into the shape's own viewBox
  const x = ((p.x + w / 2) / w) * def.vw + (def.ox ?? 0);
  const y = ((p.y + h / 2) / h) * def.vh + (def.oy ?? 0);
  const rule = def.evenodd ? 'evenodd' : 'nonzero';
  // Sheer parts are still part of the shape, so they're grabbable too
  return [def.d, ...(def.tones ?? []).map((t) => t.d)].some((d) => hitCtx!.isPointInPath(pathOf(d), x, y, rule));
}

function inBox(p: Pt, w: number, h: number, pad = 0) {
  return Math.abs(p.x) <= w / 2 + pad && Math.abs(p.y) <= h / 2 + pad;
}

/** Is local point p (relative to the mark's center, unrotated) inside the mark? */
export function inMark(m: Mark, p: Pt, custom: CustomShape[], pad = 0) {
  const { w, h } = markSize(m);
  if (m.type === 'text' || pad) return inBox(p, w, h, pad);
  return inPath(markShape(m, custom), w, h, p);
}

function inSheet(s: Sheet, p: Pt, custom: CustomShape[]) {
  if (!inBox(p, s.w, s.h)) return false;
  return s.outline ? inPath(shapeAt(s.outline, custom, s.w, s.h), s.w, s.h, p) : true;
}

/**
 * Topmost thing under the pointer. A click inside a cut hole falls through
 * to the paper beneath, unless that sheet is focused (listed in `focus`), in
 * which case it picks the cutout itself so it can be moved.
 */
export function hitTest(screen: Screen, p: Pt, focus: string[], custom: CustomShape[]): Selection {
  for (let i = screen.sheets.length - 1; i >= 0; i--) {
    const s = screen.sheets[i];
    if (s.hidden) continue;
    const local = toLocal(p, s);
    const focused = focus.includes(s.id);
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
/* Frost mask: the sheet's outline with its shape cuts punched out           */
/* ------------------------------------------------------------------------- */

const ring = (pts: Pt[]) => 'M' + pts.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L') + 'Z';

const svgPath = (d: string, transform: string | undefined, evenodd: boolean | undefined, fill: string, opacity = 1) =>
  `<path d="${d}"${transform ? ` transform="${transform}"` : ''}${evenodd ? ' fill-rule="evenodd"' : ''} fill="${fill}"${opacity < 1 ? ` fill-opacity="${opacity}"` : ''}/>`;

/** A shape's sheer tones under its solid path, each at its own opacity. */
const svgShape = (def: { d: string; evenodd?: boolean; tones?: Tone[] }, transform: string | undefined, fill: string) =>
  (def.tones ?? []).map((t) => svgPath(t.d, transform, def.evenodd, fill, t.opacity)).join('') + svgPath(def.d, transform, def.evenodd, fill);

/**
 * An image for masking the frosted layer behind a translucent sheet: exactly
 * the paper, however detailed its outline, with shape cuts knocked out so
 * they stay sharp. Text cuts are left frosted, since the studio's fonts don't
 * load inside an image. Pass the artboard to get the mask placed on it, for
 * compositing the frost at export, rather than in the sheet's own box.
 */
export function frostMask(s: Sheet, custom: CustomShape[], artboard?: { width: number; height: number }): string {
  const o = sheetOutline(s, custom);
  const cuts = s.marks
    .filter((m) => !m.hidden && m.mode === 'cut' && m.type === 'shape')
    .map((m) => {
      const def = markShape(m, custom);
      return svgShape(def, shapeTransform(m, def, s.w / 2, s.h / 2), '#000');
    });
  const w = artboard?.width ?? s.w;
  const h = artboard?.height ?? s.h;
  const place = artboard ? ` transform="translate(${s.x - s.w / 2} ${s.y - s.h / 2}) rotate(${s.rotation} ${s.w / 2} ${s.h / 2})"` : '';
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><g${place}>` +
    `<mask id="paper" maskUnits="userSpaceOnUse" x="0" y="0" width="${s.w}" height="${s.h}">${svgShape(o, o.transform, '#fff')}${cuts.join('')}</mask>` +
    `<rect width="${s.w}" height="${s.h}" mask="url(#paper)"/></g></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export const frostRadius = (s: Sheet) => Math.round(s.blur * 24 * 10) / 10;
