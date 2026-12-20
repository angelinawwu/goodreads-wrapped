'use client';

import { FONTS, fontCss, fontVariables } from '../cutout/fonts';
import { coverBook, fillLines } from './data';
import type { CoverSource, Hole, HoleShape, PaperSource, ShapeId, TextSource } from './model';

/**
 * Pieces made in the studio rather than cut from a plate: paper in a shape
 * (with holes cut right through it), set type, and sample book covers. Each
 * draws onto a canvas a few times its size in world units, so it stays crisp
 * when the camera dives in close.
 */

/**
 * The longest a piece's canvas (and its texture) may be. 2048, or on a phone,
 * about as much as its screen ever shows of one: the story keeps a hundred
 * pieces on the GPU, and a phone's browser reloads the page once they pass
 * what it allows a tab. The Studio (/diorama) keeps 2048.
 */
export const MAX_EDGE = (() => {
  if (typeof window === 'undefined' || location.pathname.startsWith('/diorama')) return 2048;
  // The renderer draws at 2× at most (Player); a piece filling the screen's height needs a little less than that
  const long = Math.max(screen.width, screen.height) * Math.min(2, window.devicePixelRatio || 1) * 0.85;
  return Math.max(1024, Math.min(2048, Math.ceil(long / 128) * 128));
})();
/** Canvas px per world unit, capped so nothing passes MAX_EDGE */
export const resFor = (w: number, h: number, want: number) => Math.max(0.25, Math.min(want, MAX_EDGE / Math.max(w, h, 1)));

/* ------------------------------------------------------------------ noise -- */

function hashStr(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
const rand1 = (n: number, seed: number) => {
  const x = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
/** Smooth 1D value noise, −1…1 */
function noise1(x: number, seed: number) {
  const i = Math.floor(x), f = x - i;
  const u = f * f * (3 - 2 * f);
  return (rand1(i, seed) * (1 - u) + rand1(i + 1, seed) * u) * 2 - 1;
}

/* --------------------------------------------------------------- outlines -- */

type Pt = [number, number];

/** A shape's outline as points, clockwise on screen (y down), in a w × h box. */
export function outline(shape: ShapeId | HoleShape, w: number, h: number): Pt[] {
  const pts: Pt[] = [];
  const step = Math.max(1.5, Math.min(w, h) / 90);
  const line = (x0: number, y0: number, x1: number, y1: number) => {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / step));
    for (let i = 0; i < n; i++) pts.push([x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]);
  };
  const arc = (cx: number, cy: number, rx: number, ry: number, a0: number, a1: number) => {
    const n = Math.max(8, Math.ceil((Math.abs(a1 - a0) * Math.max(rx, ry)) / step));
    for (let i = 0; i < n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
    }
  };
  /** A top edge given as y(x), walked right to left, closed along the bottom */
  const topEdge = (y: (x: number) => number) => {
    line(0, h, w, h);
    line(w, h, w, y(w));
    const n = Math.max(16, Math.ceil(w / step));
    for (let i = n; i > 0; i--) pts.push([(w * i) / n, y((w * i) / n)]);
    line(0, y(0), 0, h);
  };
  const PI = Math.PI;
  switch (shape) {
    case 'rect':
      line(0, 0, w, 0);
      line(w, 0, w, h);
      line(w, h, 0, h);
      line(0, h, 0, 0);
      break;
    case 'rounded': {
      const r = Math.min(w, h) * 0.14;
      line(r, 0, w - r, 0);
      arc(w - r, r, r, r, -PI / 2, 0);
      line(w, r, w, h - r);
      arc(w - r, h - r, r, r, 0, PI / 2);
      line(w - r, h, r, h);
      arc(r, h - r, r, r, PI / 2, PI);
      line(0, h - r, 0, r);
      arc(r, r, r, r, PI, PI * 1.5);
      break;
    }
    case 'arch': {
      const ry = Math.min(w / 2, h);
      arc(w / 2, ry, w / 2, ry, PI, PI * 2);
      line(w, ry, w, h);
      line(w, h, 0, h);
      line(0, h, 0, ry);
      break;
    }
    case 'circle':
      arc(w / 2, h / 2, w / 2, h / 2, -PI / 2, PI * 1.5);
      break;
    case 'star': {
      // The lowest points sit cos 36° below the centre: fit the whole star to the box
      const low = Math.cos(PI / 5);
      const ry = h / (1 + low), cy = ry;
      const v: Pt[] = [];
      for (let i = 0; i < 10; i++) {
        const a = -PI / 2 + (i * PI) / 5;
        const r = i % 2 ? 0.42 : 1;
        v.push([w / 2 + Math.cos(a) * (w / 2) * r, cy + Math.sin(a) * ry * r]);
      }
      v.forEach((p, i) => line(p[0], p[1], v[(i + 1) % 10][0], v[(i + 1) % 10][1]));
      break;
    }
    case 'wave': {
      const n = Math.max(2, Math.round(w / Math.max(60, h * 1.4)));
      const amp = Math.min(h * 0.3, (w / n) * 0.22);
      topEdge((x) => amp * (0.5 - 0.5 * Math.cos((2 * PI * n * x) / w)));
      break;
    }
    case 'hill':
      topEdge((x) => h * 0.5 * (1 - Math.sin((PI * x) / w)));
      break;
    case 'cloud': {
      // Overlapping puffs, biggest in the middle, cut flat underneath: the notches between them make it a cloud
      const k = Math.max(3, Math.round(w / Math.max(30, h * 0.85)));
      const r = Array.from({ length: k }, (_, i) => h * 0.44 * (0.72 + 0.4 * Math.sin((PI * (i + 0.5)) / k)) * (i % 2 ? 0.9 : 1));
      const span = w - r[0] - r[k - 1];
      const puffs = r.map((ri, i) => ({ cx: r[0] + (span * i) / Math.max(1, k - 1), r: ri, cy: h - ri * 0.55 }));
      const raw = (x: number) => {
        let y = h;
        for (const p of puffs) {
          const dx = x - p.cx;
          if (Math.abs(dx) < p.r) y = Math.min(y, p.cy - Math.sqrt(p.r * p.r - dx * dx));
        }
        return y;
      };
      let top = h;
      for (let i = 0; i <= 120; i++) top = Math.min(top, raw((w * i) / 120));
      const k2 = h / Math.max(1, h - top);
      topEdge((x) => Math.max(0, h - (h - raw(x)) * k2));
      break;
    }
  }
  return pts;
}

/** Roughens an outline along its normals: deckle is fine and even, torn is ragged and wandering. */
function roughen(pts: Pt[], edge: 'deckle' | 'torn', seed: number, scale: number): Pt[] {
  const n = pts.length;
  let along = 0;
  return pts.map((p, i) => {
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    const tx = b[0] - a[0], ty = b[1] - a[1];
    const len = Math.hypot(tx, ty) || 1;
    if (i > 0) along += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
    const d =
      edge === 'torn'
        ? (noise1(along / 38, seed) * 4.5 + noise1(along / 7, seed + 9) * 1.6 + noise1(along / 2.2, seed + 3) * 0.6) * scale
        : (noise1(along / 3.2, seed) * 1.1 + noise1(along / 1.3, seed + 5) * 0.45) * scale;
    return [p[0] + (ty / len) * d, p[1] - (tx / len) * d];
  });
}

function trace(ctx: CanvasRenderingContext2D, pts: Pt[], dx = 0, dy = 0) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x + dx, y + dy) : ctx.moveTo(x + dx, y + dy)));
  ctx.closePath();
}

/* ------------------------------------------------------------------ paper -- */

/** Faint fibres so plain paper doesn't read as a flat fill. Only touches pixels that are there. */
export function paperGrain(ctx: CanvasRenderingContext2D, w: number, h: number, seed = 7) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  let s = seed || 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const n = (rnd() - 0.5) * 10;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

export const holeBox = (hole: Hole, w: number, h: number) => ({ x: (hole.x - hole.w / 2) * w, y: (hole.y - hole.h / 2) * h, w: hole.w * w, h: hole.h * h });

/** How ragged a hole's tear is: torn noise is drawn for a hole about 120 units across, so bigger holes tear bigger. */
const tearScale = (w: number, h: number) => Math.min(3, Math.max(0.5, Math.min(w, h) / 120));

/** A hole's outline in card units, roughened like its edge, as drawn and as outlined on the screen. */
export function holeOutline(hole: Hole, w: number, h: number, stretched = true): Pt[] {
  const b = holeBox(hole, w, h);
  const pts = outline(hole.shape, b.w, b.h).map(([x, y]): Pt => [b.x + x, b.y + y]);
  const edge = hole.edge ?? 'clean';
  const out = edge === 'clean' ? pts : roughen(pts, edge, hashStr(hole.id) % 1000, edge === 'torn' ? tearScale(b.w, b.h) : 1);
  return stretched ? stretchHole(out, hole, w) : out;
}

/** A hole's outline drawn as wide as its stretch, from its left edge */
function stretchHole(pts: Pt[], hole: Hole, w: number): Pt[] {
  const k = hole.stretch ?? 1;
  if (k === 1) return pts;
  const left = (hole.x - hole.w / 2) * w;
  return pts.map(([x, y]): Pt => [left + (x - left) * k, y]);
}

/** Pushes each point of an outline out along its normal by d(arc length). Clockwise outlines grow. */
function pushOut(pts: Pt[], d: (along: number) => number): Pt[] {
  const n = pts.length;
  let along = 0;
  return pts.map((p, i) => {
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    const tx = b[0] - a[0], ty = b[1] - a[1];
    const len = Math.hypot(tx, ty) || 1;
    if (i > 0) along += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
    const k = d(along);
    return [p[0] + (ty / len) * k, p[1] - (tx / len) * k];
  });
}

/** #rrggbb mixed toward another colour by t */
function mixHex(a: string, b: string, t: number) {
  const ch = (hex: string, i: number) => parseInt(hex.replace('#', '').padEnd(6, '0').slice(i, i + 2), 16) || 0;
  const c = [0, 2, 4].map((i) => Math.round(ch(a, i) * (1 - t) + ch(b, i) * t));
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

/**
 * Tears a hole: the top skin of the paper rips further back than the rest, so
 * a band of paler core shows round the gap, wider in places, with loose
 * fibres reaching across it. Then the gap itself goes.
 */
function tearHole(ctx: CanvasRenderingContext2D, hole: Hole, src: PaperSource, R: number) {
  const b = holeBox(hole, src.w, src.h);
  const k = tearScale(b.w, b.h);
  const seed = hashStr(hole.id) % 1000;
  // Torn at the hole's own width, then stretched, so a stretching hole's rim holds still
  const torn = holeOutline(hole, src.w, src.h, false);
  const gap = stretchHole(torn, hole, src.w);
  // The skin tore back between 1 and 6 units (scaled), wandering along the edge
  const band = (along: number) => k * (1 + 2.6 * (0.5 + 0.5 * noise1(along / 26, seed + 41)) + 2.2 * Math.max(0, noise1(along / 9, seed + 17)));
  const rim = stretchHole(pushOut(torn, band), hole, src.w);
  ctx.globalCompositeOperation = 'source-atop';
  // A faint shadow where the skin lifts off the core
  ctx.save();
  ctx.strokeStyle = 'rgba(30, 20, 10, 0.22)';
  ctx.lineWidth = 0.9 * k;
  ctx.filter = `blur(${(0.6 * k * R).toFixed(2)}px)`;
  trace(ctx, pushOut(rim, () => 0.5 * k));
  ctx.stroke();
  ctx.restore();
  // The pale core
  ctx.fillStyle = mixHex(src.color, '#fffdf6', 0.55);
  trace(ctx, rim);
  ctx.fill();
  // Fibres: short pale hairs from the core out over the skin and in over the gap
  let s = seed + 1;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  ctx.strokeStyle = mixHex(src.color, '#ffffff', 0.7);
  ctx.lineCap = 'round';
  const every = Math.max(1, Math.round(gap.length / (40 + 30 * k)));
  for (let i = 0; i < gap.length; i += every) {
    const [x0, y0] = rim[i];
    const [gx, gy] = gap[i];
    const nx = x0 - gx, ny = y0 - gy;
    const len = Math.hypot(nx, ny) || 1;
    const out = (0.6 + rnd() * 2.4) * k;
    const bend = (rnd() - 0.5) * 1.4;
    ctx.globalAlpha = 0.35 + rnd() * 0.4;
    ctx.lineWidth = (0.25 + rnd() * 0.35) * Math.max(1, k * 0.7);
    ctx.beginPath();
    ctx.moveTo(gx - (nx / len) * k * 0.8, gy - (ny / len) * k * 0.8);
    ctx.lineTo(x0 + (nx / len) * out + (-ny / len) * bend * out, y0 + (ny / len) * out + (nx / len) * bend * out);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // The gap, with a few fibres left hanging into it
  ctx.globalCompositeOperation = 'destination-out';
  trace(ctx, gap);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.save();
  ctx.strokeStyle = 'rgba(30, 20, 10, 0.18)';
  ctx.lineWidth = 0.6;
  trace(ctx, gap);
  ctx.stroke();
  ctx.restore();
}

/** The page's own edges browned like the blank page's, so a torn sheet laid over it doesn't show. */
function agePage(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.globalCompositeOperation = 'source-atop';
  const reach = 70;
  const sides: [number, number, number, number, number, number, number, number][] = [
    [0, 0, 0, reach, 0, 0, w, reach],
    [0, h, 0, h - reach, 0, h - reach, w, reach],
    [0, 0, reach, 0, 0, 0, reach, h],
    [w, 0, w - reach, 0, w - reach, 0, reach, h],
  ];
  for (const [x0, y0, x1, y1, rx, ry, rw, rh] of sides) {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, 'rgba(120, 82, 34, 0.22)');
    g.addColorStop(1, 'rgba(120, 82, 34, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(rx, ry, rw, rh);
  }
  ctx.globalCompositeOperation = 'source-over';
}

/** A card in its shape, roughened at the edge if asked, with its holes cut (or torn) through and a hint of thickness round each. */
export function drawPaper(src: PaperSource, seedKey: string): HTMLCanvasElement {
  const R = resFor(src.w, src.h, src.shape && src.shape !== 'rect' ? 2 : 1.5);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(src.w * R));
  c.height = Math.max(1, Math.round(src.h * R));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.scale(R, R);
  const seed = hashStr(seedKey) % 1000;
  let pts = outline(src.shape ?? 'rect', src.w, src.h);
  const edge = src.edge ?? 'clean';
  // Roughening pushes points both ways: inset the card first so it stays inside its box
  if (edge !== 'clean') {
    const m = edge === 'torn' ? 7 : 2;
    const kx = (src.w - m * 2) / src.w, ky = (src.h - m * 2) / src.h;
    pts = roughen(
      pts.map(([x, y]) => [m + x * kx, m + y * ky]),
      edge,
      seed,
      1,
    );
  }
  ctx.fillStyle = src.color;
  trace(ctx, pts);
  ctx.fill();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (!src.bare) paperGrain(ctx, c.width, c.height, seed + 7);
  ctx.scale(R, R);
  if (src.page && !src.bare) agePage(ctx, src.w, src.h);
  for (const hole of src.holes ?? []) {
    const b = holeBox(hole, src.w, src.h);
    if (b.w < 1 || b.h < 1) continue;
    if (hole.edge === 'torn') {
      tearHole(ctx, hole, src, R);
      continue;
    }
    const hp = holeOutline(hole, src.w, src.h);
    ctx.globalCompositeOperation = 'destination-out';
    trace(ctx, hp);
    ctx.fill();
    // The cut's thickness: a soft dark rim on the paper side, heavier under the top edge where light can't reach
    ctx.globalCompositeOperation = 'source-atop';
    ctx.save();
    ctx.shadowColor = 'rgba(20, 14, 8, 0.45)';
    ctx.shadowBlur = 3 * R;
    ctx.shadowOffsetY = 1.2 * R;
    ctx.strokeStyle = 'rgba(20, 14, 8, 0.35)';
    ctx.lineWidth = 1.4;
    trace(ctx, hp);
    ctx.stroke();
    ctx.restore();
  }
  ctx.globalCompositeOperation = 'source-over';
  return c;
}

/* ------------------------------------------------------------------- type -- */

const families = new Map<string, string>();

/** A font id's real family list (the CSS variables only resolve inside the studio's tree). */
export function familyOf(id: string): string {
  const hit = families.get(id);
  if (hit) return hit;
  if (typeof document === 'undefined') return 'serif';
  const probe = document.createElement('span');
  probe.className = fontVariables;
  probe.style.cssText = `position:absolute;visibility:hidden;font-family:${fontCss(id)}`;
  document.body.appendChild(probe);
  const fam = getComputedStyle(probe).fontFamily || 'serif';
  probe.remove();
  families.set(id, fam);
  return fam;
}

const fontOf = (t: Pick<TextSource, 'font' | 'weight' | 'italic'>, size: number, font = t.font) =>
  `${t.italic ? 'italic ' : ''}${FONTS.find((f) => f.id === font)?.weights.includes(t.weight as never) ? t.weight : 400} ${size}px ${familyOf(font)}`;

/** A line's own type: the layer's, with whatever that paragraph sets for itself */
export const lineStyle = (t: TextSource, para: number): TextSource => {
  const own = t.lineStyles?.[para];
  return own ? { ...t, ...own } : t;
};

/**
 * Numbers set in Newsreader stand out a step heavier than the words round them
 * ("You gave it **2** stars"): the weight its figures take, or null to set them as the rest
 */
const figureWeight = (st: Pick<TextSource, 'font' | 'weight'>) => (st.font === 'serif' ? (st.weight >= 600 ? Math.min(800, st.weight + 100) : 600) : null);
/** A number: digits, with any separators inside it, and a trailing % */
const FIGURES = /(\d(?:[\d,.]*\d)?%?)/;

/** A line split into its words and its numbers, each with the font it's set in */
function runsOf(text: string, st: TextSource, size: number): { text: string; font: string }[] {
  const plain = fontOf(st, size);
  const fw = figureWeight(st);
  if (fw == null || !/\d/.test(text)) return [{ text, font: plain }];
  const heavy = fontOf({ ...st, weight: fw }, size);
  return text
    .split(FIGURES)
    .filter(Boolean)
    .map((part) => ({ text: part, font: FIGURES.test(part) && /^\d/.test(part) ? heavy : plain }));
}

/** Waits for the faces a text layer uses, so it's measured and drawn in them. */
export async function loadFaces(t: TextSource) {
  const styles = [t, ...(t.lineStyles ?? []).flatMap((ls) => (ls ? [{ ...t, ...ls }] : []))];
  const fonts = [fontOf(t, t.size), ...(t.lineStyles ?? []).flatMap((ls) => (ls ? [fontOf({ ...t, ...ls }, ls.size ?? t.size)] : []))];
  for (const st of styles) {
    const fw = figureWeight(st);
    if (fw != null) fonts.push(fontOf({ ...st, weight: fw }, st.size));
  }
  if (t.initial === 'illuminated') fonts.push(fontOf({ ...t, weight: 700, italic: false }, 40, 'cook'));
  await Promise.all(fonts.map((f) => document.fonts.load(f).catch(() => [])));
}

export type TextLayout = {
  w: number;
  h: number;
  lineH: number;
  /** From the top of a line's slot to its baseline */
  baseline: number;
  /** Each wrapped line, in its paragraph's type (font, size and baseline) */
  lines: { text: string; x: number; y: number; w: number; font: string; size: number; baseline: number; runs?: { text: string; font: string }[] }[];
  initial: { ch: string; x: number; y: number; w: number; h: number; size: number } | null;
};

let measurer: CanvasRenderingContext2D | null = null;
const measure = () => (measurer ??= document.createElement('canvas').getContext('2d')!);

/** The text, cut short with an ellipsis if it runs past `room` in the type set on ctx */
function ellipsize(ctx: CanvasRenderingContext2D, text: string, room: number, width = (x: string) => ctx.measureText(x).width) {
  if (width(text) <= room) return text;
  const chars = [...text];
  // The longest start that still fits with its ellipsis
  let lo = 0, hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (width(`${chars.slice(0, mid).join('').trimEnd()}…`) <= room) lo = mid;
    else hi = mid - 1;
  }
  return `${chars.slice(0, lo).join('').trimEnd()}…`;
}

/** Lays out the text's lines (wrapped to width if set, each paragraph in its own type), its initial, and its size. */
export function layoutText(t: TextSource, sample: Record<string, string>): TextLayout {
  const ctx = measure();
  // Kept lines remember which typed line they were, for their own type
  const kept = fillLines(t.text, sample);
  const filled = kept.map((l) => l.text).join('\n');
  let active = t;
  const setType = (st: TextSource) => {
    active = st;
    ctx.font = fontOf(st, st.size);
    ctx.letterSpacing = `${(st.tracking / 1000) * st.size}px`;
  };
  /** A run of text's width in the type set now, its numbers in their own weight */
  const mw = (text: string) => {
    const runs = runsOf(text, active, active.size);
    if (runs.length === 1) return ctx.measureText(text).width;
    let w = 0;
    for (const r of runs) {
      ctx.font = r.font;
      w += ctx.measureText(r.text).width;
    }
    ctx.font = fontOf(active, active.size);
    return w;
  };
  setType(t);
  const lineH = t.size * t.leading;
  let body = filled;
  let initial: TextLayout['initial'] = null;
  const lead = filled.match(/^\s*(\S)/);
  const span = 2;
  if (t.initial !== 'none' && lead) {
    body = filled.replace(/^\s*\S/, '');
    const h = lineH * (span - 1) + t.size;
    const size = t.initial === 'illuminated' ? h * 0.74 : h * 1.06;
    ctx.save();
    ctx.font = t.initial === 'illuminated' ? fontOf({ ...t, weight: 700, italic: false }, size, 'cook') : fontOf(t, size);
    const w = t.initial === 'illuminated' ? h : ctx.measureText(lead[1]).width;
    ctx.restore();
    initial = { ch: lead[1], x: 0, y: 0, w, h, size };
  }
  const gap = initial ? t.size * 0.35 : 0;
  const indent = (i: number) => (initial && i < span ? initial.w + gap : 0);
  type Line = { text: string; w: number; st: TextSource; ascent: number; descent: number; space: number };
  const lines: Line[] = [];
  let space = 0;
  const push = (text: string, st: TextSource) => {
    const m = ctx.measureText(text || 'H');
    lines.push({ text, w: text ? mw(text) : 0, st, ascent: m.actualBoundingBoxAscent, descent: m.actualBoundingBoxDescent, space });
    space = 0;
  };
  /** How many lines a paragraph wraps to in the type set on ctx, or Infinity if a word won't fit at all */
  const wraps = (para: string) => {
    let n = 1, cur = '';
    for (const word of para.split(/(\s+)/).filter(Boolean)) {
      if (word.trim() && mw(word.trim()) > t.width) return Infinity;
      const next = cur + word;
      if (cur.trim() && mw(next.trimEnd()) > t.width) {
        n++;
        cur = word.trimStart();
      } else cur = next;
    }
    return n;
  };
  body.split('\n').forEach((para, p) => {
    const own = t.lineStyles?.[kept[p]?.line ?? p];
    let st = lineStyle(t, kept[p]?.line ?? p);
    if (lines.length && own?.space) space = own.space;
    setType(st);
    // A paragraph that fits itself: smaller until it wraps to its lines, a long name never past them
    if (own?.fit && t.width && para.trim()) {
      const floor = st.size * 0.4;
      while (st.size > floor && wraps(para) > own.fit) {
        st = { ...st, size: Math.round(st.size * 0.94 * 10) / 10 };
        setType(st);
      }
    }
    if (!t.width) return push(para, st);
    if (t.oneLine) return push(ellipsize(ctx, para.trim(), t.width - indent(lines.length), mw), st);
    const words = para.split(/(\s+)/).filter(Boolean);
    const max = t.maxLines && t.maxLines > 0 ? t.maxLines : Infinity;
    let cur = '';
    let made = 0;
    for (const [k, word] of words.entries()) {
      const next = cur + word;
      const room = t.width - indent(lines.length);
      if (cur.trim() && mw(next.trimEnd()) > room) {
        if (made === max - 1) {
          // The last line it may have: the rest of the paragraph on it, cut short
          cur = cur + words.slice(k).join('');
          break;
        }
        push(cur.trimEnd(), st);
        made++;
        cur = word.trimStart();
      } else cur = next;
    }
    push(max < Infinity ? ellipsize(ctx, cur.trim(), t.width - indent(lines.length), mw) : cur.trimEnd(), st);
  });
  const widest = Math.max(1, ...lines.map((l, i) => l.w + indent(i)), initial ? initial.w : 0);
  const W = t.width ? Math.max(t.width, initial ? initial.w : 0) : widest;
  // Each line's slot is its own type's height; the cap height sits centred in it
  const slot = (st: TextSource) => st.size * st.leading;
  const base = (st: TextSource) => (slot(st) + st.size * 0.7) / 2;
  // Then make room for whatever ink rises past the first line or hangs past the last (old-style figures, swashes)
  const first = lines[0], last = lines[lines.length - 1];
  // (In one type, as text without line styles is, that's the tallest and deepest ink of any line, as it always was)
  const over = Math.max(0, Math.ceil(Math.max(...lines.filter((l) => l.st === first.st).map((l) => l.ascent)) - base(first.st)));
  let y = over;
  const placed = lines.map((l, i) => {
    y += l.space;
    const left = indent(i);
    const room = W - left;
    const x = left + (t.align === 'center' ? (room - l.w) / 2 : t.align === 'right' ? room - l.w : 0);
    const runs = runsOf(l.text, l.st, l.st.size);
    const out = { text: l.text, w: l.w, x, y, font: fontOf(l.st, l.st.size), size: l.st.size, baseline: base(l.st), ...(runs.length > 1 ? { runs } : {}) };
    y += slot(l.st);
    return out;
  });
  const under = Math.max(0, Math.ceil(base(last.st) + Math.max(...lines.filter((l) => l.st === last.st).map((l) => l.descent)) - slot(last.st)));
  // Capped at so many lines: keep room for them all, so a short one hangs from the top like a full one
  const held = t.width && !t.oneLine && t.maxLines && t.maxLines > lines.length ? y + (t.maxLines - lines.length) * slot(last.st) : 0;
  const H = Math.max(y + under, held, initial ? initial.h + t.size * 0.2 : 0, lineH);
  return { w: Math.ceil(W), h: Math.ceil(H), lineH, baseline: base(t), initial: initial && { ...initial, y: initial.y + over }, lines: placed };
}

/** Room round the type for its finish's light and shadow */
export const TEXT_PAD = 6;

/** Draws laid-out type. `pad` is world units of empty margin each side. */
export function drawText(t: TextSource, L: TextLayout, pad: number): HTMLCanvasElement {
  const W = L.w + pad * 2, H = L.h + pad * 2;
  const R = resFor(W, H, 3);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(W * R));
  c.height = Math.max(1, Math.round(H * R));
  const ctx = c.getContext('2d')!;
  ctx.scale(R, R);
  ctx.translate(pad, pad);
  ctx.textBaseline = 'alphabetic';

  if (L.initial) {
    const I = L.initial;
    if (t.initial === 'illuminated') {
      // A gilded box in the initial's colour, the letter in blackletter, and a vine in the corners
      ctx.fillStyle = t.initialColor;
      ctx.fillRect(I.x, I.y, I.w, I.h);
      ctx.strokeStyle = '#c99b3b';
      ctx.lineWidth = Math.max(1, I.w * 0.035);
      ctx.strokeRect(I.x + I.w * 0.06, I.y + I.h * 0.06, I.w * 0.88, I.h * 0.88);
      ctx.lineWidth = Math.max(0.6, I.w * 0.012);
      ctx.strokeRect(I.x + I.w * 0.11, I.y + I.h * 0.11, I.w * 0.78, I.h * 0.78);
      ctx.beginPath();
      for (const [cx, cy, sx, sy] of [
        [I.x + I.w * 0.11, I.y + I.h * 0.11, 1, 1],
        [I.x + I.w * 0.89, I.y + I.h * 0.89, -1, -1],
      ]) {
        ctx.moveTo(cx, cy + sy * I.h * 0.18);
        ctx.quadraticCurveTo(cx + sx * I.w * 0.02, cy + sy * I.h * 0.02, cx + sx * I.w * 0.18, cy);
        ctx.moveTo(cx + sx * I.w * 0.09, cy + sy * I.h * 0.05);
        ctx.arc(cx + sx * I.w * 0.07, cy + sy * I.h * 0.07, I.w * 0.025, 0, Math.PI * 2);
      }
      ctx.stroke();
      ctx.font = fontOf({ ...t, weight: 700, italic: false }, I.size, 'cook');
      ctx.letterSpacing = '0px';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f1dca0';
      ctx.fillText(I.ch, I.x + I.w / 2, I.y + I.h * 0.5 + I.size * 0.34);
      ctx.textAlign = 'left';
    } else {
      ctx.font = fontOf(t, I.size);
      ctx.letterSpacing = '0px';
      ctx.fillStyle = t.initialColor;
      ctx.fillText(I.ch, I.x, I.y + I.h);
    }
  }

  const pass = (color: string, dx: number, dy: number) => {
    ctx.fillStyle = color;
    for (const l of L.lines) {
      ctx.letterSpacing = `${(t.tracking / 1000) * l.size}px`;
      if (!l.runs) {
        ctx.font = l.font;
        ctx.fillText(l.text, l.x + dx, l.y + l.baseline + dy);
        continue;
      }
      // Words and numbers in their own weights, one after another
      let x = l.x + dx;
      for (const r of l.runs) {
        ctx.font = r.font;
        ctx.fillText(r.text, x, l.y + l.baseline + dy);
        x += ctx.measureText(r.text).width;
      }
    }
  };
  const k = Math.max(0.6, t.size / 40);
  if (t.finish === 'pressed') {
    // Pressed in: light catches the lower lip, the upper wall falls in shadow
    pass('rgba(255, 250, 240, 0.55)', 0, 1.1 * k);
    pass('rgba(0, 0, 0, 0.5)', 0, -0.9 * k);
  } else if (t.finish === 'raised') {
    pass('rgba(0, 0, 0, 0.42)', 0.4 * k, 1.3 * k);
    pass('rgba(255, 250, 240, 0.5)', 0, -0.8 * k);
  }
  pass(t.color, 0, 0);
  return c;
}

/* ----------------------------------------------------------------- covers -- */

export const COVER_SIZE = { w: 200, h: 300 };
const COVER_INKS = ['#7a2e2a', '#33476b', '#5a6b3a', '#2b2620', '#8a5a3b', '#3d5a5a', '#6b3a5a', '#b4893a', '#d8c7a3'];

/** A plausible cover for a slot's sample book: cloth colour, a layout picked by title, a spine and a little wear. */
export async function drawCover(src: CoverSource, sample: Record<string, string>): Promise<HTMLCanvasElement> {
  const { w: W, h: H } = COVER_SIZE;
  const R = 3;
  const book = coverBook(src.slot, sample);
  const h = hashStr(book.title || src.slot);
  const cloth = COVER_INKS[h % COVER_INKS.length];
  const light = cloth === '#d8c7a3' || cloth === '#b4893a';
  const ink = light ? '#221d17' : '#f1e6cf';
  const serif = familyOf('display'), body = familyOf('serif');
  await Promise.all([document.fonts.load(`600 20px ${serif}`), document.fonts.load(`italic 400 12px ${body}`)]).catch(() => {});

  const c = document.createElement('canvas');
  c.width = W * R;
  c.height = H * R;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.scale(R, R);
  ctx.beginPath();
  ctx.roundRect(0, 0, W, H, [2, 5, 5, 2]);
  ctx.fillStyle = cloth;
  ctx.fill();

  const wrap = (text: string, font: string, max: number) => {
    ctx.font = font;
    const out: string[] = [];
    let cur = '';
    for (const word of text.split(/\s+/)) {
      const next = cur ? `${cur} ${word}` : word;
      if (cur && ctx.measureText(next).width > max) {
        out.push(cur);
        cur = word;
      } else cur = next;
    }
    if (cur) out.push(cur);
    return out;
  };
  // Shrinks the title until it fits in four lines
  let size = 24, lines: string[] = [];
  for (; size > 11; size -= 1) {
    lines = wrap(book.title || 'Untitled', `600 ${size}px ${serif}`, W - 44);
    if (lines.length <= 4) break;
  }
  const variant = (h >> 4) % 3;
  ctx.textAlign = 'center';
  const title = (top: number, color: string) => {
    ctx.font = `600 ${size}px ${serif}`;
    ctx.fillStyle = color;
    lines.forEach((l, i) => ctx.fillText(l, W / 2 + 4, top + i * size * 1.12));
  };
  if (variant === 0) {
    // A paper label across the upper third
    ctx.fillStyle = light ? '#2b2620' : '#efe5d0';
    ctx.fillRect(16, 46, W - 24, 34 + lines.length * size * 1.12);
    title(46 + 26 + size * 0.2, light ? '#efe5d0' : '#221d17');
  } else if (variant === 1) {
    // Double rules, title in the middle
    ctx.strokeStyle = ink;
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(20, 14, W - 30, H - 28);
    ctx.lineWidth = 0.6;
    ctx.strokeRect(25, 19, W - 40, H - 38);
    ctx.globalAlpha = 1;
    title(H / 2 - (lines.length * size * 1.12) / 2 + size * 0.8, ink);
  } else {
    // A medallion
    ctx.strokeStyle = ink;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(W / 2 + 4, H * 0.66, 32, 0, Math.PI * 2);
    ctx.moveTo(W / 2 + 4 + 24, H * 0.66);
    ctx.arc(W / 2 + 4, H * 0.66, 24, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    title(52, ink);
  }
  ctx.font = `italic 400 12px ${body}`;
  ctx.fillStyle = ink;
  ctx.globalAlpha = 0.85;
  ctx.fillText(book.author, W / 2 + 4, H - 26);
  ctx.globalAlpha = 1;
  // The spine's hinge, and light across the boards
  const spine = ctx.createLinearGradient(0, 0, 16, 0);
  spine.addColorStop(0, 'rgba(0,0,0,0.38)');
  spine.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = spine;
  ctx.fillRect(0, 0, 16, H);
  ctx.fillStyle = 'rgba(255,255,255,0.09)';
  ctx.fillRect(13, 0, 1, H);
  const sheen = ctx.createLinearGradient(0, 0, W, H);
  sheen.addColorStop(0, 'rgba(255,255,255,0.07)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  paperGrain(ctx, c.width, c.height, h % 997);
  return c;
}

/* ------------------------------------------------------------------ thread -- */

/** Hangs a canvas from a thread `len` world units long, drawn up from its top centre. `R` is canvas px per world unit. */
export function withThread(piece: HTMLCanvasElement, len: number, R: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const add = Math.round(len * R);
  c.width = piece.width;
  c.height = piece.height + add;
  const ctx = c.getContext('2d')!;
  const x = piece.width / 2;
  ctx.strokeStyle = 'rgba(43, 38, 32, 0.85)';
  ctx.lineWidth = Math.max(1, 1.3 * R);
  ctx.beginPath();
  ctx.moveTo(x, 0);
  // A thread is never quite straight
  ctx.quadraticCurveTo(x + 1.5 * R, add * 0.5, x, add + 4 * R);
  ctx.stroke();
  ctx.drawImage(piece, 0, add);
  ctx.fillStyle = 'rgba(43, 38, 32, 0.9)';
  ctx.beginPath();
  ctx.arc(x, add + 3 * R, 1.8 * R, 0, Math.PI * 2);
  ctx.fill();
  return c;
}
