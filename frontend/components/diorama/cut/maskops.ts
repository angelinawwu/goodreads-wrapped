/**
 * Mask maths for the cutting table. Masks are Uint8 alpha at the plate's full
 * resolution (0 = left on the plate, 255 = part of the piece).
 */
import type { Mask } from '../assets';

export type Pixels = { rgba: Uint8ClampedArray; w: number; h: number; lab: Float32Array; grad?: Float32Array };

/* ------------------------------------------------------------------ colour -- */

const srgb = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  srgb[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
const fLab = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);

/** CIE Lab for every pixel, so tolerances match what the eye calls "the same colour". */
export function toLab(rgba: Uint8ClampedArray, w: number, h: number): Float32Array {
  const lab = new Float32Array(w * h * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    const r = srgb[rgba[i]], g = srgb[rgba[i + 1]], b = srgb[rgba[i + 2]];
    const x = fLab((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047);
    const y = fLab(r * 0.2126 + g * 0.7152 + b * 0.0722);
    const z = fLab((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
    lab[j] = 116 * y - 16;
    lab[j + 1] = 500 * (x - y);
    lab[j + 2] = 200 * (y - z);
  }
  return lab;
}

const dLab = (lab: Float32Array, i: number, L: number, A: number, B: number) => {
  const j = i * 3;
  const dl = lab[j] - L, da = lab[j + 1] - A, db = lab[j + 2] - B;
  return Math.sqrt(dl * dl + da * da + db * db);
};

/** Average Lab in a small disc, so a click on a speck of grain still samples the real colour. */
export function sampleLab(px: Pixels, x: number, y: number, r = 2): [number, number, number] {
  let L = 0, A = 0, B = 0, n = 0;
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) {
      const xx = Math.round(x + dx), yy = Math.round(y + dy);
      if (xx < 0 || yy < 0 || xx >= px.w || yy >= px.h) continue;
      const j = (yy * px.w + xx) * 3;
      L += px.lab[j];
      A += px.lab[j + 1];
      B += px.lab[j + 2];
      n++;
    }
  return n ? [L / n, A / n, B / n] : [0, 0, 0];
}

/* ------------------------------------------------------------- magic wand -- */

/**
 * Pixels within `tol` (ΔE) of the colour at (x, y). Contiguous fills from the
 * click; otherwise every matching pixel. Edges are softened by how close a
 * pixel is to the limit, so the result isn't jagged.
 */
export function wand(px: Pixels, x: number, y: number, tol: number, contiguous: boolean): Uint8Array {
  const { w, h, lab } = px;
  const out = new Uint8Array(w * h);
  const [L, A, B] = sampleLab(px, x, y, 1);
  const soft = Math.max(2, tol * 0.25);
  const val = (d: number) => (d <= tol ? 255 : d >= tol + soft ? 0 : Math.round(255 * (1 - (d - tol) / soft)));
  if (!contiguous) {
    for (let i = 0; i < w * h; i++) out[i] = val(dLab(lab, i, L, A, B));
    return out;
  }
  const sx = Math.round(x), sy = Math.round(y);
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return out;
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let top = 0;
  stack[top++] = sy * w + sx;
  seen[sy * w + sx] = 1;
  while (top) {
    const i = stack[--top];
    const d = dLab(lab, i, L, A, B);
    const v = val(d);
    out[i] = v;
    if (d > tol) continue; // the soft fringe doesn't spread further
    const xx = i % w, yy = (i / w) | 0;
    if (xx > 0 && !seen[i - 1]) {
      seen[i - 1] = 1;
      stack[top++] = i - 1;
    }
    if (xx < w - 1 && !seen[i + 1]) {
      seen[i + 1] = 1;
      stack[top++] = i + 1;
    }
    if (yy > 0 && !seen[i - w]) {
      seen[i - w] = 1;
      stack[top++] = i - w;
    }
    if (yy < h - 1 && !seen[i + w]) {
      seen[i + w] = 1;
      stack[top++] = i + w;
    }
  }
  return out;
}

/**
 * Everything that isn't the paper: floods in from the plate's edges through
 * paper-coloured pixels. Old plates are printed on cream stock, so this lifts
 * an illustration off its page in one go.
 */
export function knockOutPaper(px: Pixels, tol: number): Uint8Array {
  const { w, h, lab } = px;
  // The paper colour: the median of the outer ring
  const ring: number[] = [];
  for (let x = 0; x < w; x += 3) ring.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y += 3) ring.push(y * w, y * w + w - 1);
  const Ls = ring.map((i) => lab[i * 3]).sort((a, b) => a - b);
  const medL = Ls[Ls.length >> 1];
  let A = 0, B = 0, n = 0;
  for (const i of ring)
    if (Math.abs(lab[i * 3] - medL) < 4) {
      A += lab[i * 3 + 1];
      B += lab[i * 3 + 2];
      n++;
    }
  A /= n || 1;
  B /= n || 1;
  const bg = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let top = 0;
  for (const i of ring)
    if (!bg[i] && dLab(lab, i, medL, A, B) <= tol) {
      bg[i] = 1;
      stack[top++] = i;
    }
  while (top) {
    const i = stack[--top];
    const xx = i % w, yy = (i / w) | 0;
    const tryN = (j: number) => {
      if (!bg[j] && dLab(lab, j, medL, A, B) <= tol) {
        bg[j] = 1;
        stack[top++] = j;
      }
    };
    if (xx > 0) tryN(i - 1);
    if (xx < w - 1) tryN(i + 1);
    if (yy > 0) tryN(i - w);
    if (yy < h - 1) tryN(i + w);
  }
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = bg[i] ? 0 : 255;
  return feather(out, w, h, 1);
}

/** Only the ink: every pixel's opacity is how far it is from the paper colour. Turns an engraving into a transparent print. */
export function inkOnly(px: Pixels, tol: number, at?: [number, number]): Uint8Array {
  const [L, A, B] = at ? sampleLab(px, at[0], at[1], 3) : paperColor(px);
  const { w, h, lab } = px;
  const out = new Uint8Array(w * h);
  const ramp = Math.max(6, tol);
  for (let i = 0; i < out.length; i++) {
    const d = dLab(lab, i, L, A, B);
    const v = Math.min(1, Math.max(0, (d - tol * 0.4) / ramp));
    out[i] = Math.round(v * 255);
  }
  return out;
}

/** The paper: the average of the lightest tenth of the plate, where blank stock lives. */
export function paperColor(px: Pixels): [number, number, number] {
  const { lab, w, h } = px;
  const n = w * h;
  const step = Math.max(1, Math.floor(n / 60000));
  const Ls: number[] = [];
  for (let i = 0; i < n; i += step) Ls.push(lab[i * 3]);
  Ls.sort((a, b) => a - b);
  const cut = Ls[Math.floor(Ls.length * 0.9)];
  let L = 0, A = 0, B = 0, c = 0;
  for (let i = 0; i < n; i += step)
    if (lab[i * 3] >= cut) {
      L += lab[i * 3];
      A += lab[i * 3 + 1];
      B += lab[i * 3 + 2];
      c++;
    }
  return c ? [L / c, A / c, B / c] : [95, 0, 8];
}

/* ---------------------------------------------------------------- combine -- */

export type Mode = 'add' | 'subtract' | 'intersect' | 'replace';

export function combine(base: Uint8Array, op: Uint8Array, mode: Mode): Uint8Array {
  const out = new Uint8Array(base.length);
  for (let i = 0; i < base.length; i++) {
    const a = base[i], b = op[i];
    out[i] =
      mode === 'add' ? (a > b ? a : b) : mode === 'subtract' ? ((a * (255 - b)) / 255) | 0 : mode === 'intersect' ? (a < b ? a : b) : b;
  }
  return out;
}

export function invert(m: Uint8Array) {
  const out = new Uint8Array(m.length);
  for (let i = 0; i < m.length; i++) out[i] = 255 - m[i];
  return out;
}

/* --------------------------------------------------------------- refining -- */

/** Box blur ×3 ≈ gaussian. r in px. */
export function feather(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  if (r < 0.5) return m;
  const rad = Math.max(1, Math.round(r / 1.7));
  const a = Float32Array.from(m);
  const b = new Float32Array(m.length);
  for (let pass = 0; pass < 3; pass++) {
    // horizontal
    for (let y = 0; y < h; y++) {
      let acc = 0;
      const row = y * w;
      for (let x = -rad; x <= rad; x++) acc += a[row + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        b[row + x] = acc / (rad * 2 + 1);
        acc += a[row + Math.min(w - 1, x + rad + 1)] - a[row + Math.max(0, x - rad)];
      }
    }
    // vertical
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let y = -rad; y <= rad; y++) acc += b[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) {
        a[y * w + x] = acc / (rad * 2 + 1);
        acc += b[Math.min(h - 1, y + rad + 1) * w + x] - b[Math.max(0, y - rad) * w + x];
      }
    }
  }
  const out = new Uint8Array(m.length);
  for (let i = 0; i < out.length; i++) out[i] = Math.round(a[i]);
  return out;
}

/** Chamfer distance (px) from each pixel to the nearest pixel where `inside` is true. */
function distanceTo(inside: Uint8Array, w: number, h: number): Float32Array {
  const INF = 1e9;
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = inside[i] ? 0 : INF;
  const a = 1, b = Math.SQRT2;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + a);
      if (y > 0) {
        v = Math.min(v, d[i - w] + a);
        if (x > 0) v = Math.min(v, d[i - w - 1] + b);
        if (x < w - 1) v = Math.min(v, d[i - w + 1] + b);
      }
      d[i] = v;
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let v = d[i];
      if (x < w - 1) v = Math.min(v, d[i + 1] + a);
      if (y < h - 1) {
        v = Math.min(v, d[i + w] + a);
        if (x < w - 1) v = Math.min(v, d[i + w + 1] + b);
        if (x > 0) v = Math.min(v, d[i + w - 1] + b);
      }
      d[i] = v;
    }
  return d;
}

/** Grows (r > 0) or shrinks (r < 0) the piece by r px, with an antialiased edge. */
export function grow(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  if (Math.abs(r) < 0.5) return m;
  const inside = new Uint8Array(m.length);
  for (let i = 0; i < m.length; i++) inside[i] = m[i] >= 128 ? 1 : 0;
  const out = new Uint8Array(m.length);
  if (r > 0) {
    const d = distanceTo(inside, w, h);
    for (let i = 0; i < out.length; i++) out[i] = inside[i] ? Math.max(m[i], 255) : Math.round(255 * Math.min(1, Math.max(0, r + 0.5 - d[i])));
  } else {
    const outside = new Uint8Array(m.length);
    for (let i = 0; i < m.length; i++) outside[i] = inside[i] ? 0 : 1;
    const d = distanceTo(outside, w, h);
    for (let i = 0; i < out.length; i++) out[i] = !inside[i] ? 0 : Math.round(255 * Math.min(1, Math.max(0, d[i] + r + 0.5)));
  }
  return out;
}

/** Drops islands smaller than `minArea` px and fills holes smaller than `maxHole` px. */
export function clean(m: Uint8Array, w: number, h: number, minArea: number, maxHole: number): Uint8Array {
  const out = Uint8Array.from(m);
  const label = new Int32Array(w * h).fill(-1);
  const stack = new Int32Array(w * h);
  const pass = (wantInside: boolean, limit: number, fill: number) => {
    label.fill(-1);
    for (let s = 0; s < w * h; s++) {
      const isIn = out[s] >= 128;
      if (isIn !== wantInside || label[s] !== -1) continue;
      let top = 0;
      stack[top++] = s;
      label[s] = s;
      const members: number[] = [];
      let count = 0;
      let edge = false;
      while (top) {
        const i = stack[--top];
        if (++count <= limit) members.push(i);
        const x = i % w, y = (i / w) | 0;
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true;
        const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
        for (const j of nb)
          if (j >= 0 && label[j] === -1 && out[j] >= 128 === wantInside) {
            label[j] = s;
            stack[top++] = j;
          }
      }
      if (count <= limit && !(edge && !wantInside)) for (const i of members) out[i] = fill;
    }
  };
  if (minArea > 0) pass(true, minArea, 0);
  if (maxHole > 0) pass(false, maxHole, 255);
  return out;
}

/* ------------------------------------------------------------- live wire -- */

/** Edge strength per pixel (Sobel on luminance), 0–1. */
export function gradient(px: Pixels): Float32Array {
  if (px.grad) return px.grad;
  const { w, h, lab } = px;
  const g = new Float32Array(w * h);
  let max = 1e-6;
  const L = (x: number, y: number) => lab[(Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 3];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const gx = L(x + 1, y - 1) + 2 * L(x + 1, y) + L(x + 1, y + 1) - L(x - 1, y - 1) - 2 * L(x - 1, y) - L(x - 1, y + 1);
      const gy = L(x - 1, y + 1) + 2 * L(x, y + 1) + L(x + 1, y + 1) - L(x - 1, y - 1) - 2 * L(x, y - 1) - L(x + 1, y - 1);
      const v = Math.hypot(gx, gy);
      g[y * w + x] = v;
      if (v > max) max = v;
    }
  for (let i = 0; i < g.length; i++) g[i] = Math.min(1, g[i] / (max * 0.5));
  px.grad = g;
  return g;
}

/**
 * Cheapest path between two points that hugs strong edges (intelligent
 * scissors). Searches only a window around the two points, so it keeps up
 * with the pointer.
 */
export function liveWire(px: Pixels, from: [number, number], to: [number, number]): [number, number][] {
  const g = gradient(px);
  const { w, h } = px;
  const fx = Math.round(from[0]), fy = Math.round(from[1]), tx = Math.round(to[0]), ty = Math.round(to[1]);
  const span = Math.max(Math.abs(tx - fx), Math.abs(ty - fy));
  if (span > 420 || span < 2) return [from, to];
  const pad = 24 + span * 0.25;
  const x0 = Math.max(0, Math.floor(Math.min(fx, tx) - pad)), x1 = Math.min(w - 1, Math.ceil(Math.max(fx, tx) + pad));
  const y0 = Math.max(0, Math.floor(Math.min(fy, ty) - pad)), y1 = Math.min(h - 1, Math.ceil(Math.max(fy, ty) + pad));
  const W = x1 - x0 + 1, H = y1 - y0 + 1;
  const N = W * H;
  const dist = new Float32Array(N).fill(Infinity);
  const prev = new Int32Array(N).fill(-1);
  const done = new Uint8Array(N);
  // Binary heap of node indices keyed by dist
  const heap = new Int32Array(N * 4);
  let size = 0;
  const push = (n: number) => {
    let i = size++;
    heap[i] = n;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (dist[heap[p]] <= dist[heap[i]]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    heap[0] = heap[--size];
    let i = 0;
    for (;;) {
      const l = i * 2 + 1, r = l + 1;
      let m = i;
      if (l < size && dist[heap[l]] < dist[heap[m]]) m = l;
      if (r < size && dist[heap[r]] < dist[heap[m]]) m = r;
      if (m === i) break;
      [heap[m], heap[i]] = [heap[i], heap[m]];
      i = m;
    }
    return top;
  };
  const start = (fy - y0) * W + (fx - x0), goal = (ty - y0) * W + (tx - x0);
  dist[start] = 0;
  push(start);
  while (size && size < heap.length - 8) {
    const n = pop();
    if (done[n]) continue;
    done[n] = 1;
    if (n === goal) break;
    const x = n % W, y = (n / W) | 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const m = yy * W + xx;
        if (done[m]) continue;
        const edge = g[(yy + y0) * w + (xx + x0)];
        const step = (dx && dy ? Math.SQRT2 : 1) * (0.08 + Math.pow(1 - edge, 2));
        const nd = dist[n] + step;
        if (nd < dist[m]) {
          dist[m] = nd;
          prev[m] = n;
          push(m);
        }
      }
  }
  if (prev[goal] === -1 && goal !== start) return [from, to];
  const path: [number, number][] = [];
  for (let n = goal; n !== -1; n = prev[n]) path.push([(n % W) + x0, ((n / W) | 0) + y0]);
  path.reverse();
  // Thin it out: every 3rd point is plenty for a polygon
  return path.filter((_, i) => i % 3 === 0 || i === path.length - 1);
}

/** Fills a polygon (asset px) into a fresh mask, antialiased. */
export function polygon(points: [number, number][], w: number, h: number): Uint8Array {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fill();
  const d = ctx.getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3];
  return out;
}

export const emptyMask = (w: number, h: number): Mask => ({ data: new Uint8Array(w * h), w, h });
