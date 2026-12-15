/**
 * The magnetic lasso's engine: intelligent scissors (Mortensen & Barrett's
 * live wire).
 *
 * Every pixel gets a cost that is low on an edge. The edges are computed
 * from all three Lab channels after a light blur, so a boundary between two
 * colours of the same lightness still counts and engraving hatch lines don't
 * shout over an object's outline. Each anchor starts a shortest-path search
 * that expands lazily: moving the pointer only grows the search until it
 * reaches the pointer, then reads the path back, so the wire keeps up.
 */
import type { Pixels } from './maskops';

type EdgeMap = {
  /** Edge strength 0–1 (gradient magnitude, normalised by the 98th percentile) */
  g: Float32Array;
  /** Unit gradient direction */
  ux: Float32Array;
  uy: Float32Array;
  /** Per-pixel cost of stepping onto it, before direction */
  cost: Float32Array;
};

const cache = new WeakMap<Pixels, EdgeMap>();

function blur3(src: Float32Array, w: number, h: number): Float32Array {
  // Separable [1 4 6 4 1] / 16, about σ = 1
  const k = [1 / 16, 4 / 16, 6 / 16, 4 / 16, 1 / 16];
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let d = -2; d <= 2; d++) v += k[d + 2] * src[y * w + Math.min(w - 1, Math.max(0, x + d))];
      tmp[y * w + x] = v;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let d = -2; d <= 2; d++) v += k[d + 2] * tmp[Math.min(h - 1, Math.max(0, y + d)) * w + x];
      out[y * w + x] = v;
    }
  return out;
}

export function edgeMap(px: Pixels): EdgeMap {
  const hit = cache.get(px);
  if (hit) return hit;
  const { w, h, lab } = px;
  const n = w * h;
  const ch = [0, 1, 2].map((c) => {
    const a = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = lab[i * 3 + c];
    return blur3(a, w, h);
  });
  const gx = new Float32Array(n), gy = new Float32Array(n), mag = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    const ym = Math.max(0, y - 1), yp = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const xm = Math.max(0, x - 1), xp = Math.min(w - 1, x + 1);
      // Sobel per channel; the direction follows whichever channel changes most
      let sx = 0, sy = 0, best = -1, m2 = 0;
      for (let c = 0; c < 3; c++) {
        const a = ch[c];
        const ax = a[ym * w + xp] + 2 * a[y * w + xp] + a[yp * w + xp] - a[ym * w + xm] - 2 * a[y * w + xm] - a[yp * w + xm];
        const ay = a[yp * w + xm] + 2 * a[yp * w + x] + a[yp * w + xp] - a[ym * w + xm] - 2 * a[ym * w + x] - a[ym * w + xp];
        const s = ax * ax + ay * ay;
        m2 += s;
        if (s > best) {
          best = s;
          sx = ax;
          sy = ay;
        }
      }
      const i = y * w + x;
      const m = Math.sqrt(m2);
      mag[i] = m;
      const l = Math.hypot(sx, sy) || 1;
      gx[i] = sx / l;
      gy[i] = sy / l;
    }
  }
  // Normalise by a high percentile, not the max: one inky blot shouldn't flatten every other edge
  const sample: number[] = [];
  const stride = Math.max(1, Math.floor(n / 50000));
  for (let i = 0; i < n; i += stride) sample.push(mag[i]);
  sample.sort((a, b) => a - b);
  const p98 = Math.max(1e-3, sample[Math.floor(sample.length * 0.98)]);
  const g = new Float32Array(n);
  for (let i = 0; i < n; i++) g[i] = Math.min(1, mag[i] / p98);
  // Ridge: a local maximum across the edge (non-maximum suppression), the edge's centre line
  const cost = new Float32Array(n);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const dx = Math.round(gx[i]), dy = Math.round(gy[i]);
      const xa = Math.min(w - 1, Math.max(0, x + dx)), ya = Math.min(h - 1, Math.max(0, y + dy));
      const xb = Math.min(w - 1, Math.max(0, x - dx)), yb = Math.min(h - 1, Math.max(0, y - dy));
      const ridge = mag[i] >= mag[ya * w + xa] && mag[i] >= mag[yb * w + xb] && g[i] > 0.08;
      const fG = 1 - g[i];
      // Squared so that strong edges are far cheaper than weak ones: the magnetism
      cost[i] = 0.02 + 0.55 * fG * fG + 0.3 * (ridge ? 0 : 1);
    }
  const out = { g, ux: gx, uy: gy, cost };
  cache.set(px, out);
  return out;
}

/** The strongest edge within r px of (x, y), favouring nearer ones. Stays put if there's no edge worth the name. */
export function snapToEdge(px: Pixels, x: number, y: number, r: number): [number, number] {
  const { g } = edgeMap(px);
  const { w, h } = px;
  const cx = Math.round(x), cy = Math.round(y);
  const R = Math.max(1, Math.round(r));
  let best = -1, bx = x, by = y;
  for (let yy = Math.max(0, cy - R); yy <= Math.min(h - 1, cy + R); yy++)
    for (let xx = Math.max(0, cx - R); xx <= Math.min(w - 1, cx + R); xx++) {
      const d2 = (xx - x) ** 2 + (yy - y) ** 2;
      if (d2 > R * R) continue;
      const s = g[yy * w + xx] * (1 - 0.45 * (d2 / (R * R)));
      if (s > best) {
        best = s;
        bx = xx;
        by = yy;
      }
    }
  return best > 0.18 ? [bx, by] : [x, y];
}

/**
 * Shortest paths from one anchor, inside a window around it. The search is
 * lazy: `pathTo` grows it only as far as the pointer needs.
 */
export class Wire {
  readonly seed: [number, number];
  private x0: number;
  private y0: number;
  private W: number;
  private H: number;
  private dist: Float32Array;
  private prev: Int32Array;
  private done: Uint8Array;
  private heapNode: Int32Array;
  private heapKey: Float32Array;
  private size = 0;
  private em: EdgeMap;
  private iw: number;

  constructor(px: Pixels, seed: [number, number], reach = 360) {
    // Whole pixels: a fractional window would make fractional (undefined) array indices
    const radius = Math.max(8, Math.round(reach));
    this.em = edgeMap(px);
    this.iw = px.w;
    const sx = Math.min(px.w - 1, Math.max(0, Math.round(seed[0])));
    const sy = Math.min(px.h - 1, Math.max(0, Math.round(seed[1])));
    this.seed = [sx, sy];
    this.x0 = Math.max(0, sx - radius);
    this.y0 = Math.max(0, sy - radius);
    this.W = Math.min(px.w - 1, sx + radius) - this.x0 + 1;
    this.H = Math.min(px.h - 1, sy + radius) - this.y0 + 1;
    const N = this.W * this.H;
    this.dist = new Float32Array(N).fill(Infinity);
    this.prev = new Int32Array(N).fill(-1);
    this.done = new Uint8Array(N);
    this.heapNode = new Int32Array(Math.max(1024, N));
    this.heapKey = new Float32Array(this.heapNode.length);
    const s = (sy - this.y0) * this.W + (sx - this.x0);
    this.dist[s] = 0;
    this.push(s, 0);
  }

  /** Whether a point lies inside this anchor's search window. */
  contains(x: number, y: number) {
    return x >= this.x0 && y >= this.y0 && x < this.x0 + this.W && y < this.y0 + this.H;
  }

  private push(n: number, k: number) {
    if (this.size >= this.heapNode.length) {
      const nn = new Int32Array(this.heapNode.length * 2);
      nn.set(this.heapNode);
      const nk = new Float32Array(nn.length);
      nk.set(this.heapKey);
      this.heapNode = nn;
      this.heapKey = nk;
    }
    const hn = this.heapNode, hk = this.heapKey;
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hk[p] <= k) break;
      hn[i] = hn[p];
      hk[i] = hk[p];
      i = p;
    }
    hn[i] = n;
    hk[i] = k;
  }

  private pop(): number {
    const hn = this.heapNode, hk = this.heapKey;
    const top = hn[0];
    const n = hn[--this.size], k = hk[this.size];
    let i = 0;
    for (;;) {
      const l = 2 * i + 1;
      if (l >= this.size) break;
      const r = l + 1;
      const c = r < this.size && hk[r] < hk[l] ? r : l;
      if (hk[c] >= k) break;
      hn[i] = hn[c];
      hk[i] = hk[c];
      i = c;
    }
    hn[i] = n;
    hk[i] = k;
    return top;
  }

  /** Grows the search until `goal` is settled (or everything is). */
  private expand(goal: number) {
    const { W, H, x0, y0, dist, prev, done, iw } = this;
    const { cost, ux, uy } = this.em;
    while (!done[goal] && this.size) {
      const n = this.pop();
      if (done[n]) continue;
      done[n] = 1;
      const x = n % W, y = (n / W) | 0;
      const pi = (y + y0) * iw + (x + x0);
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const xx = x + dx;
          if (xx < 0 || xx >= W) continue;
          const m = yy * W + xx;
          if (done[m]) continue;
          const qi = (yy + y0) * iw + (xx + x0);
          const len = dx && dy ? Math.SQRT2 : 1;
          // Direction: stepping along an edge (perpendicular to its gradient) is cheap, cutting across it isn't
          const lx = dx / len, ly = dy / len;
          const along = 1 - 0.5 * (Math.abs(ux[pi] * lx + uy[pi] * ly) + Math.abs(ux[qi] * lx + uy[qi] * ly));
          const step = len * (cost[qi] + 0.13 * (1 - along));
          const nd = dist[n] + step;
          if (nd < dist[m]) {
            dist[m] = nd;
            prev[m] = n;
            this.push(m, nd);
          }
        }
      }
    }
  }

  /** The cheapest path from the anchor to (x, y), clamped into the window. */
  pathTo(x: number, y: number): [number, number][] {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return [this.seed];
    const tx = Math.min(this.x0 + this.W - 1, Math.max(this.x0, Math.round(x)));
    const ty = Math.min(this.y0 + this.H - 1, Math.max(this.y0, Math.round(y)));
    const goal = (ty - this.y0) * this.W + (tx - this.x0);
    this.expand(goal);
    const path: [number, number][] = [];
    const N = this.W * this.H;
    for (let n = goal; n !== -1 && path.length <= N; n = this.prev[n]) path.push([(n % this.W) + this.x0, ((n / this.W) | 0) + this.y0]);
    path.reverse();
    return path;
  }
}

/** Arc length of a pixel path. */
export function pathLength(p: [number, number][]) {
  let s = 0;
  for (let i = 1; i < p.length; i++) s += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  return s;
}
