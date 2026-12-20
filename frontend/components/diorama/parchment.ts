/**
 * Old parchment for text styled as a scroll: a mottled, foxed, browned sheet
 * with ragged edges, its two faces (the written front and the handled back),
 * and how it rolls up (see scrollShape in world.ts, which winds it).
 */

/* ------------------------------------------------------------------ noise -- */

/** Hash of an integer lattice point, 0…1 */
function hash2(x: number, y: number, seed: number) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth 2D value noise, 0…1 */
function noise2(x: number, y: number, seed: number) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Fractal noise, 0…1, `oct` octaves from wavelength `wl` (px) */
function fbm(x: number, y: number, wl: number, oct: number, seed: number) {
  let s = 0, amp = 0.5, norm = 0, f = 1 / wl;
  for (let i = 0; i < oct; i++) {
    s += noise2(x * f, y * f, seed + i * 17) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return s / norm;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/* ------------------------------------------------------------------ rolls -- */

/** How a sheet `w` wide rolls, in world units: the bare core it winds round, and how thick the parchment is */
export function scrollRoll(w: number) {
  const k = Math.min(2.4, Math.max(0.6, w / 320));
  return { core: 8 * k, thick: 2.2 * k };
}

/** Radius of a roll holding `len` of parchment */
export const rollRadius = (r: ReturnType<typeof scrollRoll>, len: number) => Math.sqrt(r.core * r.core + (Math.max(0, len) * r.thick) / Math.PI);

/** The sheet round laid-out type `w` × `h` at `size` px: its size and where the type sits on it */
export function scrollBox(size: number, w: number, h: number, pad?: { x: number; y: number }) {
  const mx = Math.max(size * 1.2, 22) * (pad?.x ?? 1);
  const my = Math.max(size * 1, 20) * (pad?.y ?? 1);
  return { w: w + mx * 2, h: h + my * 2, x: mx, y: my };
}

/* ------------------------------------------------------------------ sheet -- */

/**
 * How old paper has worn: every sheet's own colour times this, so a fresh
 * page colour reads as handled, tan paper rather than bright white. The
 * blank page's shader (aged in world.ts) wears its paper by the same amount.
 */
export const WORN = [0.88, 0.835, 0.765] as const;

/** The blank page's paper colour (newPage in model.ts), worn, as rgb */
const PAPER = [0xef * WORN[0], 0xe5 * WORN[1], 0xd0 * WORN[2]];

/** A small tile of fine grain, multiplied over the sheet at full resolution */
let grainTile: HTMLCanvasElement | null = null;
function grain() {
  if (grainTile) return grainTile;
  const n = 192;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(n, n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      // Tiling: wrap the lattice so the tile's edges meet
      const v = 0.55 * hash2(x, y, 3) + 0.45 * (noise2((x % n) / 3, (y % n) / 1.4, 9) * 0.6 + noise2(((x + 7) % n) / 1.2, y / 6, 11) * 0.4);
      const g = Math.round(240 + v * 15);
      const i = (y * n + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = g;
      img.data[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  return (grainTile = c);
}

/** Where the ragged sides fall, px in from each edge, along the sheet */
function edgeAt(along: number, side: number, seed: number, reach: number) {
  return reach * (0.35 + 0.5 * fbm(along, side * 91.7, 60, 3, seed + 40) + 0.25 * fbm(along, side * 13.3, 9, 2, seed + 50));
}

type Sheet = { front: HTMLCanvasElement; back: HTMLCanvasElement };

/**
 * The parchment `W` × `H` world units at `R` px a unit, its faces drawn
 * from one sheet so the back matches the front, mottled, browned toward
 * its edges, foxed and stained, its sides ragged. `ink` is the type
 * (drawn at the same size), laid into the front and faintly through the back.
 */
export function drawParchment(W: number, H: number, R: number, seedKey: string, ink: HTMLCanvasElement, inkAt: InkAt): Sheet {
  const front = blankParchment(W, H, R, seedKey);
  // The back: the same sheet, grimier from handling, the writing showing faintly through
  const back = document.createElement('canvas');
  back.width = front.width;
  back.height = front.height;
  const bctx = back.getContext('2d')!;
  bctx.drawImage(front, 0, 0);
  bctx.globalCompositeOperation = 'source-atop';
  bctx.fillStyle = 'rgba(122, 88, 44, 0.06)';
  bctx.fillRect(0, 0, back.width, back.height);
  bctx.globalAlpha = 0.07;
  bctx.filter = `blur(${1.2 * R}px)`;
  bctx.drawImage(ink, inkAt.x * R, inkAt.y * R, inkAt.w * R, inkAt.h * R);
  bctx.filter = 'none';
  bctx.globalAlpha = 1;
  bctx.globalCompositeOperation = 'source-over';
  inkParchment(front, back, R, ink, inkAt);
  return { front, back };
}

type InkAt = { x: number; y: number; w: number; h: number };

/** The bare sheet, before any ink: mottled, browned, foxed, ragged-edged (see drawParchment) */
export function blankParchment(W: number, H: number, R: number, seedKey: string): HTMLCanvasElement {
  let seed = 7;
  for (let i = 0; i < seedKey.length; i++) seed = (Math.imul(seed, 31) + seedKey.charCodeAt(i)) % 100003;
  const cw = Math.max(1, Math.round(W * R)), ch = Math.max(1, Math.round(H * R));

  // Colour and its blotches at a coarse scale, smoothed up: the sheet's tone needs no fine detail
  const L = Math.min(1.25, R);
  const lw = Math.max(2, Math.round(W * L)), lh = Math.max(2, Math.round(H * L));
  const low = document.createElement('canvas');
  low.width = lw;
  low.height = lh;
  const lctx = low.getContext('2d')!;
  const img = lctx.createImageData(lw, lh);
  const d = img.data;
  const reachX = Math.min(16, W * 0.04) * L;
  const rnd = (n: number) => hash2(n, 1, seed);
  // Foxing: a few faint spots, clustered toward the edges
  const fox = Array.from({ length: Math.round((lw * lh) / 9000) }, (_, i) => {
    const edgey = rnd(100 + i * 3) < 0.6;
    const ex = rnd(101 + i * 3);
    return { x: edgey ? (ex < 0.5 ? ex * 0.3 : 1 - (1 - ex) * 0.3) * lw : ex * lw, y: rnd(102 + i * 3) * lh, r: (0.5 + Math.pow(rnd(103 + i * 7), 3) * 4) * L };
  });
  // The top and bottom edges, ragged along the sheet's width
  const reachY = Math.min(16, H * 0.04) * L;
  const eT = Float32Array.from({ length: lw }, (_, x) => edgeAt(x / L, 2, seed, reachY / L) * L);
  const eB = Float32Array.from({ length: lw }, (_, x) => edgeAt(x / L, 3, seed, reachY / L) * L);
  for (let y = 0; y < lh; y++) {
    const eL = edgeAt(y / L, 0, seed, reachX / L) * L, eR = edgeAt(y / L, 1, seed, reachX / L) * L;
    for (let x = 0; x < lw; x++) {
      const i = (y * lw + x) * 4;
      // Distance in from the (ragged) edge, px at this scale
      const dx = Math.min(x - eL, lw - 1 - x - eR);
      const dy = Math.min(y - eT[x], lh - 1 - y - eB[x]);
      const de = Math.min(dx, dy);
      if (de < 0) {
        d[i + 3] = 0;
        continue;
      }
      // The blank page's paper (see aged in world.ts): its colour, a cloudy unevenness and long fibres, all gentle
      const wash = fbm(x, y, 70 * L, 5, seed);
      const streak = fbm(x * 0.35, y * 2.4, 22 * L, 3, seed + 9);
      const tone = 1 + (wash - 0.5) * 0.13 + (streak - 0.5) * 0.05;
      let r = PAPER[0] * tone, g = PAPER[1] * tone, b = PAPER[2] * tone;
      // Browner toward its edges, as the blank page is, blended where two edges meet so the corners don't mitre
      const jitter = (fbm(x, y, 33 * L, 3, seed + 21) - 0.5) * 40 * L;
      const reach = 70 * L;
      const edge = (1 - smooth(0, reach, dx + jitter) * smooth(0, reach, dy + jitter)) * 0.55;
      r *= 1 - edge * 0.14;
      g *= 1 - edge * 0.24;
      b *= 1 - edge * 0.4;
      // Just a hint of the cut edge
      const rim = 1 - smooth(0, 2.5 * L, dx) * smooth(0, 2.5 * L, dy);
      r *= 1 - rim * 0.08;
      g *= 1 - rim * 0.12;
      b *= 1 - rim * 0.18;
      for (const f of fox) {
        const fd = Math.hypot(x - f.x, y - f.y);
        if (fd > f.r * 2.4) continue;
        const k = Math.exp(-(fd * fd) / (f.r * f.r)) * 0.4;
        r *= 1 - k * 0.2;
        g *= 1 - k * 0.34;
        b *= 1 - k * 0.5;
      }
      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
      // A soft rim of a couple of px, so the ragged edge doesn't alias
      d[i + 3] = Math.round(255 * smooth(0, 1.2 * L, de));
    }
  }
  lctx.putImageData(img, 0, 0);

  const base = document.createElement('canvas');
  base.width = cw;
  base.height = ch;
  const ctx = base.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(low, 0, 0, cw, ch);
  // Fine grain, only where there's sheet
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = ctx.createPattern(grain(), 'repeat')!;
  ctx.fillRect(0, 0, cw, ch);
  // Multiplying an opaque tile fills the clear margin too: cut back to the sheet
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(low, 0, 0, cw, ch);
  ctx.globalCompositeOperation = 'source-over';
  return base;
}

/**
 * Lays the type into `front`, a blank sheet (blankParchment) the size of
 * `mask`, whose silhouette it keeps to: ink soaked a little into the fibres,
 * then laid on, thinned where the pen ran dry.
 */
export function inkParchment(front: HTMLCanvasElement, mask: HTMLCanvasElement, R: number, ink: HTMLCanvasElement, inkAt: InkAt) {
  const cw = front.width, ch = front.height;
  const ctx = front.getContext('2d')!;
  const inked = document.createElement('canvas');
  inked.width = cw;
  inked.height = ch;
  const ictx = inked.getContext('2d')!;
  ictx.drawImage(ink, inkAt.x * R, inkAt.y * R, inkAt.w * R, inkAt.h * R);
  ictx.globalCompositeOperation = 'destination-out';
  ictx.globalAlpha = 0.1;
  ictx.fillStyle = ictx.createPattern(grain(), 'repeat')!;
  ictx.fillRect(0, 0, cw, ch);
  const thin = ictx.createLinearGradient(0, 0, cw, ch * 0.4);
  thin.addColorStop(0, 'rgba(0,0,0,0)');
  thin.addColorStop(0.5, 'rgba(0,0,0,0.12)');
  thin.addColorStop(1, 'rgba(0,0,0,0.05)');
  ictx.globalAlpha = 1;
  ictx.fillStyle = thin;
  ictx.fillRect(0, 0, cw, ch);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.globalAlpha = 0.28;
  ctx.filter = `blur(${0.9 * R}px)`;
  ctx.drawImage(inked, 0, 0);
  ctx.filter = 'none';
  ctx.globalAlpha = 0.95;
  ctx.globalCompositeOperation = 'multiply';
  ctx.drawImage(inked, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(mask, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
}
