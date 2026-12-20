'use client';

import { useEffect, useState } from 'react';
import type { Asset, Cutout, Layer, Project, TextSource } from './model';
import { countables, countLine, sampleOf } from './data';
import { bookCover, coverKey } from './covers';
import { COVER_SIZE, drawPaper, drawText, layoutText, loadFaces, MAX_EDGE, resFor, TEXT_PAD, withThread, type TextLayout } from './make';
import { blankParchment, drawParchment, inkParchment, scrollBox } from './parchment';
import WEB_IMAGES from './webImages.json';

/* ----------------------------------------------------------------- plates -- */

type ManifestItem = { id: string; n: number; w: number; h: number };
let platesPromise: Promise<Asset[]> | null = null;

export function loadPlates(): Promise<Asset[]> {
  platesPromise ??= fetch('/diorama/plates/manifest.json')
    .then((r) => r.json() as Promise<ManifestItem[]>)
    .then((items) =>
      items.map((it) => ({ id: it.id, kind: 'plate' as const, name: `Plate ${it.n}`, src: `/diorama/plates/${it.n}.webp`, w: it.w, h: it.h })),
    )
    .catch(() => []);
  return platesPromise;
}

export const thumbOf = (a: Asset) => (a.kind === 'plate' ? a.src.replace('/plates/', '/plates/thumbs/') : a.src);

export function usePlates() {
  const [plates, setPlates] = useState<Asset[]>([]);
  useEffect(() => {
    let live = true;
    loadPlates().then((p) => live && setPlates(p));
    return () => {
      live = false;
    };
  }, []);
  return plates;
}

let plateIndex: Map<string, Asset> | null = null;
loadPlates().then((p) => (plateIndex = new Map(p.map((a) => [a.id, a]))));

export function findAsset(project: Pick<Project, 'assets'>, id: string): Asset | null {
  return project.assets.find((a) => a.id === id) ?? plateIndex?.get(id) ?? null;
}

export async function findAssetAsync(project: Pick<Project, 'assets'>, id: string): Promise<Asset | null> {
  const own = project.assets.find((a) => a.id === id);
  if (own) return own;
  const plates = await loadPlates();
  return plates.find((p) => p.id === id) ?? null;
}

/* ----------------------------------------------------------------- images -- */

const images = new Map<string, Promise<HTMLImageElement>>();

/**
 * The story and home page load the books' pictures as web copies, shrunk to
 * what's ever drawn of them (scripts/web-images.mjs); the Studio (/diorama)
 * keeps the originals, since cutting needs every pixel. Code drawing a part
 * of a picture scales by its natural size over the asset's, so either works.
 */
const webSrc = (src: string) =>
  typeof location !== 'undefined' && !location.pathname.startsWith('/diorama') ? ((WEB_IMAGES as Record<string, string>)[src] ?? src) : src;

export function loadImage(original: string): Promise<HTMLImageElement> {
  const src = webSrc(original);
  let p = images.get(src);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Couldn't load ${src}`));
      img.src = src;
    });
    images.set(src, p);
    p.catch(() => images.delete(src));
  }
  return p;
}

export function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/* ------------------------------------------------------------------ masks -- */

export type Mask = { data: Uint8Array; w: number; h: number };

/** Encodes the part of a full-size mask inside bbox as a grey PNG. */
export function encodeMask(mask: Mask, bbox: Cutout['bbox']): string {
  const c = makeCanvas(bbox.w, bbox.h);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(c.width, c.height);
  for (let y = 0; y < c.height; y++) {
    const row = (y + bbox.y) * mask.w + bbox.x;
    for (let x = 0; x < c.width; x++) {
      const v = mask.data[row + x];
      const o = (y * c.width + x) * 4;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = v;
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

/** Expands a cutout's stored mask back into a full-size mask for its asset. */
export async function decodeMask(cutout: Cutout, w: number, h: number): Promise<Mask> {
  const img = await loadImage(cutout.mask);
  const c = makeCanvas(img.width, img.height);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const src = ctx.getImageData(0, 0, c.width, c.height).data;
  const data = new Uint8Array(w * h);
  const { x: bx, y: by } = cutout.bbox;
  for (let y = 0; y < c.height; y++) {
    const yy = y + by;
    if (yy < 0 || yy >= h) continue;
    for (let x = 0; x < c.width; x++) {
      const xx = x + bx;
      if (xx < 0 || xx >= w) continue;
      data[yy * w + xx] = src[(y * c.width + x) * 4];
    }
  }
  return { data, w, h };
}

export function maskBounds(mask: Mask, pad = 2): Cutout['bbox'] | null {
  let x0 = mask.w, y0 = mask.h, x1 = -1, y1 = -1;
  const { data, w, h } = mask;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (data[row + x] > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  x0 = Math.max(0, x0 - pad);
  y0 = Math.max(0, y0 - pad);
  x1 = Math.min(w - 1, x1 + pad);
  y1 = Math.min(h - 1, y1 + pad);
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/* ------------------------------------------------------------ cut pieces -- */

/** A piece ready to draw: its image, its canvas size, its size in world units, and a small alpha map for hit testing. */
export type Piece = {
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
  size: { w: number; h: number };
  alpha: { data: Uint8ClampedArray; w: number; h: number };
  key: string;
  /** The sheet's other face, for a scroll: what shows where it's rolled over */
  back?: HTMLCanvasElement;
};

/** What the piece builder needs of a book */
type Book = Pick<Project, 'cutouts' | 'assets' | 'sample'>;

const pieces = new Map<string, Promise<Piece>>();

/** Draws `alphaSrc`'s alpha grown outward by r px, filled with colour. A cheap dilation: many offset copies. */
function drawBorder(ctx: CanvasRenderingContext2D, alphaSrc: CanvasImageSource, x: number, y: number, r: number, color: string) {
  if (r <= 0) return;
  const tmp = makeCanvas(ctx.canvas.width, ctx.canvas.height);
  const t = tmp.getContext('2d')!;
  const steps = Math.max(12, Math.min(48, Math.round(r * 2)));
  for (let ring = 1; ring <= 2; ring++) {
    const rr = (r * ring) / 2;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      t.drawImage(alphaSrc, x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
  }
  t.globalCompositeOperation = 'source-in';
  t.fillStyle = color;
  t.fillRect(0, 0, tmp.width, tmp.height);
  ctx.drawImage(tmp, 0, 0);
}

/**
 * Softens a piece's silhouette inward by about `r` px: the edge itself goes
 * fully clear and the piece comes up to full strength `r` px in. The alpha is
 * blurred (three box passes, close to a gaussian) and then stretched so only
 * its inner half is kept, so nothing grows past the original cut.
 */
function featherEdge(canvas: HTMLCanvasElement, r: number) {
  if (r < 0.5) return;
  const { width: w, height: h } = canvas;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const a = new Float32Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
  // Three box blurs of this radius span ~2r: the 50% line sits on the cut, so after stretching the fade runs r inward
  const box = Math.max(1, Math.round(r / 1.5));
  const tmp = new Float32Array(a.length);
  for (let pass = 0; pass < 3; pass++) {
    boxBlur(a, tmp, w, h, box, 1, w); // rows
    boxBlur(tmp, a, h, w, box, w, 1); // columns
  }
  for (let i = 0; i < a.length; i++) {
    const orig = d[i * 4 + 3];
    if (orig === 0) continue;
    const u = Math.min(1, Math.max(0, (a[i] / 255 - 0.5) * 2));
    // Eased both ends, so the fade has no line where it starts or where it reaches full strength
    const k = u * u * (3 - 2 * u);
    d[i * 4 + 3] = orig * k;
  }
  ctx.putImageData(img, 0, 0);
}

/** One box blur along a direction. `len` × `lines` samples; `step` walks a line, `stride` jumps between lines. Edges count as clear. */
function boxBlur(src: Float32Array, dst: Float32Array, len: number, lines: number, r: number, step: number, stride: number) {
  const n = r * 2 + 1;
  for (let line = 0; line < lines; line++) {
    const base = line * stride;
    let sum = 0;
    for (let i = 0; i <= r && i < len; i++) sum += src[base + i * step];
    for (let i = 0; i < len; i++) {
      dst[base + i * step] = sum / n;
      const add = i + r + 1, drop = i - r;
      if (add < len) sum += src[base + add * step];
      if (drop >= 0) sum -= src[base + drop * step];
    }
  }
}

function finish(canvas: HTMLCanvasElement, key: string, size: { w: number; h: number }, back?: HTMLCanvasElement): Piece {
  const s = Math.min(1, 192 / Math.max(canvas.width, canvas.height));
  const small = makeCanvas(canvas.width * s, canvas.height * s);
  const sctx = small.getContext('2d', { willReadFrequently: true })!;
  sctx.drawImage(canvas, 0, 0, small.width, small.height);
  const px = sctx.getImageData(0, 0, small.width, small.height).data;
  const alpha = new Uint8ClampedArray(small.width * small.height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = px[i * 4 + 3];
  return { canvas, w: canvas.width, h: canvas.height, size, alpha: { data: alpha, w: small.width, h: small.height }, key, ...(back ? { back } : {}) };
}

export function pieceKey(layer: Layer, project: Pick<Project, 'cutouts' | 'sample'>) {
  const key = unflippedKey(layer, project);
  // The windows are drawn live, unmirrored
  if (layer.source.kind === 'windows' || (!layer.flipX && !layer.flipY)) return key;
  return `${key}|m${layer.flipX ? 'x' : ''}${layer.flipY ? 'y' : ''}`;
}

function unflippedKey(layer: Layer, project: Pick<Project, 'cutouts' | 'sample'>) {
  const src = layer.source;
  const f = Math.round(Math.max(0, layer.feather ?? 0));
  const t = Math.round(Math.max(0, layer.thread ?? 0));
  const b = `${Math.round(layer.border)}|${layer.borderColor}|f${f}|t${t}`;
  if (src.kind === 'cutout') {
    const c = project.cutouts.find((x) => x.id === src.id);
    return `c:${src.id}:${c?.rev ?? 0}|${b}`;
  }
  if (src.kind === 'asset') return `a:${src.id}|${b}`;
  // Drawn live by the world, every frame
  if (src.kind === 'windows') return `w:${src.w}x${src.h}:${src.paper ?? ''}:${src.scene ?? ''}`;
  if (src.kind === 'text') {
    const sample = sampleOf(project);
    // Only the values this text uses, so editing the sample rebuilds just what shows it
    const used = [...src.text.matchAll(/\{(\w+)\}/g)].map((m) => sample[m[1]] ?? '');
    return `t:${JSON.stringify(src)}|${used.join('\u0001')}|${b}`;
  }
  if (src.kind === 'cover') return `v:${coverKey(src, project)}|${b}`;
  return `p:${src.w}x${src.h}:${src.color}:${src.shape ?? 'rect'}:${src.edge ?? 'clean'}:${src.page ? 'page:' : ''}${JSON.stringify(src.holes ?? [])}|f${f}|t${t}`;
}

/** Laid-out text, by piece key, so its size is known before (and after) its faces load */
const layouts = new Map<string, TextLayout>();

function textLayout(layer: Layer, project: Book): TextLayout | null {
  if (layer.source.kind !== 'text') return null;
  const key = pieceKey(layer, project);
  let L = layouts.get(key);
  if (!L) {
    L = layoutText(layer.source, sampleOf(project));
    layouts.set(key, L);
  }
  return L;
}

/** Margin round a piece, in its own units, for its die-cut border */
const padOf = (layer: Layer) => {
  const k = layer.source.kind;
  if (k === 'paper' || k === 'cover' || k === 'windows') return 0;
  return Math.ceil(Math.max(0, layer.border)) + (k === 'text' ? TEXT_PAD : 2);
};

export function buildPiece(layer: Layer, project: Book): Promise<Piece> {
  const key = pieceKey(layer, project);
  let p = pieces.get(key);
  if (p) return p;
  p = (async () => {
    const d = dress(layer, await buildBase(layer, project, key));
    return finish(d.canvas, key, d.size, d.back);
  })();
  pieces.set(key, p);
  p.catch(() => pieces.delete(key));
  return p;
}

/**
 * Lets go of every built piece and loaded picture this module keeps, so they
 * can be freed (the story, once its pieces are on the GPU). Anything asked for
 * again is built again.
 */
export function forgetPieces() {
  pieces.clear();
  images.clear();
}

type Base = { canvas: HTMLCanvasElement; size: { w: number; h: number }; back?: HTMLCanvasElement };

/** A piece's base mirrored as it's set, then hung from its thread */
function dress(layer: Layer, base: Base): Base {
  // Mirrored before the thread goes on, so it still hangs from the top
  if (layer.source.kind !== 'windows' && (layer.flipX || layer.flipY)) {
    base.canvas = mirror(base.canvas, !!layer.flipX, !!layer.flipY);
    if (base.back) base.back = mirror(base.back, !!layer.flipX, !!layer.flipY);
  }
  const len = Math.max(0, layer.thread ?? 0);
  if (len < 1) return base;
  const R = base.canvas.width / base.size.w;
  // A thread's back is never drawn (only scrolls have one, and they hang from none)
  return { canvas: withThread(base.canvas, len, R), size: { w: base.size.w, h: base.size.h + len } };
}

/* --------------------------------------------------------------- counting -- */

/**
 * Text with the reader's numbers part-way through counting up from 0, `k`
 * (0 → 1) of the way: laid out as the finished text is, each line set again
 * where its type sits so the plane it's drawn on never changes size or
 * re-wraps mid-count. Null when it has none to count, or isn't laid out yet.
 * `shown` is the text as it reads, to tell when it needs drawing again.
 */
export function countedText(layer: Layer, project: Book, k: number): { L: TextLayout; shown: string } | null {
  const src = layer.source;
  if (src.kind !== 'text') return null;
  const counts = countables(src.text, sampleOf(project));
  const L = counts.size ? layouts.get(pieceKey(layer, project)) : null;
  if (!L) return null;
  const ctx = measure();
  const lines = L.lines.map((l) => {
    const text = countLine(l.text, counts, k);
    if (text === l.text) return l;
    ctx.letterSpacing = `${(src.tracking / 1000) * l.size}px`;
    // Numbers set heavier are runs of their own: each counts in its own weight
    const runs = l.runs?.map((r) => ({ ...r, text: countLine(r.text, counts, k) }));
    const w = runs
      ? runs.reduce((sum, r) => {
          ctx.font = r.font;
          return sum + ctx.measureText(r.text).width;
        }, 0)
      : ((ctx.font = l.font), ctx.measureText(text).width);
    // Held where the finished line is aligned: centred on its middle, or to its side
    const x = l.x + (l.w - w) * (src.align === 'center' ? 0.5 : src.align === 'right' ? 1 : 0);
    return { ...l, text, w, x, ...(runs ? { runs } : {}) };
  });
  return { L: { ...L, lines }, shown: lines.map((l) => l.text).join('\n') };
}

/** Draws text laid out by countedText the size its finished piece is, to stand in for it while it counts. Its back stays the piece's. */
export function drawCounted(layer: Layer, L: TextLayout): HTMLCanvasElement {
  return dress(layer, textBase(layer, layer.source as TextSource, L, true)).canvas;
}

let measurer: CanvasRenderingContext2D | null = null;
const measure = () => (measurer ??= document.createElement('canvas').getContext('2d')!);

/** Blank sheets of the scrolls counting now, so each frame only lays its ink again. A few at a time. */
const blanks = new Map<string, HTMLCanvasElement>();

function blankFor(W: number, H: number, R: number, seedKey: string) {
  const key = `${seedKey}|${W}x${H}@${R}`;
  let b = blanks.get(key);
  if (!b) {
    b = blankParchment(W, H, R, seedKey);
    blanks.set(key, b);
    if (blanks.size > 3) blanks.delete(blanks.keys().next().value!);
  }
  return b;
}

/** A text layer's art from its layout. `counting` draws a scroll's front only, onto a kept blank sheet. */
function textBase(layer: Layer, src: TextSource, L: TextLayout, counting = false): Base {
  if (src.style === 'scroll') {
    // Written on parchment: the type is laid into the sheet, which is the whole piece (no border or feather)
    const box = scrollBox(src.size, L.w, L.h, src.scrollPad);
    const ink = drawText(src, L, 0);
    const R = resFor(box.w, box.h, 3);
    const at = { x: box.x, y: box.y, w: L.w, h: L.h };
    const size = { w: box.w, h: box.h };
    if (!counting) {
      const sheet = drawParchment(box.w, box.h, R, layer.id, ink, at);
      return { canvas: sheet.front, back: sheet.back, size };
    }
    const blank = blankFor(box.w, box.h, R, layer.id);
    const front = makeCanvas(blank.width, blank.height);
    front.getContext('2d')!.drawImage(blank, 0, 0);
    inkParchment(front, blank, R, ink, at);
    return { canvas: front, size };
  }
  const pad = padOf(layer);
  const art = drawText(src, L, pad);
  const R = art.width / (L.w + pad * 2);
  let c = art;
  const border = Math.max(0, layer.border);
  if (border > 0) {
    c = makeCanvas(art.width, art.height);
    const ctx = c.getContext('2d')!;
    drawBorder(ctx, art, 0, 0, border * R, layer.borderColor);
    ctx.drawImage(art, 0, 0);
  }
  featherEdge(c, (layer.feather ?? 0) * R);
  return { canvas: c, size: { w: L.w + pad * 2, h: L.h + pad * 2 } };
}

/** A mirrored copy of a canvas */
function mirror(src: HTMLCanvasElement, x: boolean, y: boolean): HTMLCanvasElement {
  const c = makeCanvas(src.width, src.height);
  const ctx = c.getContext('2d')!;
  ctx.translate(x ? c.width : 0, y ? c.height : 0);
  ctx.scale(x ? -1 : 1, y ? -1 : 1);
  ctx.drawImage(src, 0, 0);
  return c;
}

/** The piece without its thread: its canvas and its size in world units. */
async function buildBase(layer: Layer, project: Book, key: string): Promise<Base> {
  const src = layer.source;
  const border = Math.max(0, layer.border);
  if (src.kind === 'paper') {
    const c = drawPaper(src, layer.id);
    featherEdge(c, (layer.feather ?? 0) * (c.width / src.w));
    return { canvas: c, size: { w: src.w, h: src.h } };
  }
  if (src.kind === 'windows') {
    // The world draws the windows itself; this blank sheet only stands in for it elsewhere
    const c = makeCanvas(src.w, src.h);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = src.paper ?? '#cdbf9f';
    ctx.fillRect(0, 0, c.width, c.height);
    return { canvas: c, size: { w: src.w, h: src.h } };
  }
  if (src.kind === 'cover') {
    const c = await bookCover(src, project);
    featherEdge(c, (layer.feather ?? 0) * (c.width / COVER_SIZE.w));
    return { canvas: c, size: { ...COVER_SIZE } };
  }
  if (src.kind === 'text') {
    await loadFaces(src);
    // Measured again now its faces are in, so the size matches what's drawn
    const L = layoutText(src, sampleOf(project));
    layouts.set(key, L);
    return textBase(layer, src, L);
  }
  const pad = padOf(layer);
  if (src.kind === 'asset') {
    const asset = await findAssetAsync(project, src.id);
    if (!asset) throw new Error('Missing asset');
    const img = await loadImage(asset.src);
    const s = Math.min(1, MAX_EDGE / Math.max(img.width, img.height));
    const w = img.width * s, h = img.height * s;
    const c = makeCanvas(w + pad * 2 * s, h + pad * 2 * s);
    const ctx = c.getContext('2d')!;
    if (border > 0) {
      // Round the image's own silhouette, so a plate with see-through parts isn't backed by a card
      const art = makeCanvas(w, h);
      art.getContext('2d')!.drawImage(img, 0, 0, art.width, art.height);
      drawBorder(ctx, art, pad * s, pad * s, border * s, layer.borderColor);
    }
    ctx.drawImage(img, pad * s, pad * s, w, h);
    featherEdge(c, (layer.feather ?? 0) * s);
    return { canvas: c, size: { w: asset.w + pad * 2, h: asset.h + pad * 2 } };
  }
  const cutout = project.cutouts.find((x) => x.id === src.id);
  if (!cutout) throw new Error('Missing cutout');
  const asset = await findAssetAsync(project, cutout.assetId);
  if (!asset) throw new Error('Missing asset');
  const [img, maskImg] = await Promise.all([loadImage(asset.src), loadImage(cutout.mask)]);
  const { bbox } = cutout;
  const s = Math.min(1, MAX_EDGE / Math.max(bbox.w + pad * 2, bbox.h + pad * 2));
  const W = (bbox.w + pad * 2) * s, H = (bbox.h + pad * 2) * s;
  // Mask as alpha
  const alpha = makeCanvas(bbox.w * s, bbox.h * s);
  const actx = alpha.getContext('2d', { willReadFrequently: true })!;
  actx.drawImage(maskImg, 0, 0, alpha.width, alpha.height);
  const md = actx.getImageData(0, 0, alpha.width, alpha.height);
  for (let i = 0; i < md.data.length; i += 4) {
    md.data[i + 3] = md.data[i];
    md.data[i] = md.data[i + 1] = md.data[i + 2] = 255;
  }
  actx.putImageData(md, 0, 0);
  // The art, clipped by the mask
  const art = makeCanvas(alpha.width, alpha.height);
  const art2 = art.getContext('2d')!;
  // The image may be a web copy smaller than the asset: the cut's rectangle scales with it
  const k = img.width / asset.w;
  art2.drawImage(img, bbox.x * k, bbox.y * k, bbox.w * k, bbox.h * k, 0, 0, art.width, art.height);
  art2.globalCompositeOperation = 'destination-in';
  art2.drawImage(alpha, 0, 0);
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d')!;
  // Round what's drawn (the cut and the plate's own see-through parts), not the cut alone
  drawBorder(ctx, art, pad * s, pad * s, border * s, layer.borderColor);
  ctx.drawImage(art, pad * s, pad * s);
  featherEdge(c, (layer.feather ?? 0) * s);
  return { canvas: c, size: { w: bbox.w + pad * 2, h: bbox.h + pad * 2 } };
}

/** Size of a layer's piece in world units at scale 1, before it's built (from source data alone). */
export function sourceSize(layer: Layer, project: Book): { w: number; h: number } {
  const src = layer.source;
  const thread = Math.max(0, layer.thread ?? 0);
  const pad = padOf(layer) * 2;
  let w: number, h: number;
  if (src.kind === 'paper' || src.kind === 'windows') [w, h] = [src.w, src.h];
  else if (src.kind === 'cover') [w, h] = [COVER_SIZE.w, COVER_SIZE.h];
  else if (src.kind === 'text') {
    const L = textLayout(layer, project)!;
    if (src.style === 'scroll') {
      const box = scrollBox(src.size, L.w, L.h, src.scrollPad);
      [w, h] = [box.w, box.h];
    } else [w, h] = [L.w + pad, L.h + pad];
  } else if (src.kind === 'asset') {
    const a = findAsset(project, src.id);
    [w, h] = a ? [a.w + pad, a.h + pad] : [400, 400];
  } else {
    const c = project.cutouts.find((x) => x.id === src.id);
    [w, h] = c ? [c.bbox.w + pad, c.bbox.h + pad] : [200, 200];
  }
  return { w, h: h + thread };
}

/* ---------------------------------------------------------------- uploads -- */

export async function readImageFile(file: File): Promise<{ dataUrl: string; w: number; h: number }> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
  const img = await loadImage(dataUrl);
  return { dataUrl, w: img.width, h: img.height };
}
