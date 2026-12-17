/// <reference lib="webworker" />
/**
 * Segment Anything 2.1 in the browser via transformers.js.
 *
 * The heavy part, the image encoder, runs once per plate; after that every
 * prompt (points, a box) is a fast decode, quick enough to preview the object
 * under the pointer. Weights download from the Hugging Face hub on first use
 * and are cached by the browser, so later sessions start offline. No key.
 *
 * Besides single prompts it answers "objects in a region": a grid of point
 * prompts inside a dragged box or lasso, decoded as one batch, keeping every
 * confident mask that sits inside the region (like Photoshop's Object
 * Selection in rectangle/lasso mode).
 */
import { AutoProcessor, env, RawImage, Sam2Model, Tensor, type PreTrainedModel, type Processor } from '@huggingface/transformers';

env.allowLocalModels = false;

const MODEL = 'onnx-community/sam2.1-hiera-small-ONNX';
const LOW = 256; // side of the decoder's low-res masks
const ENCODE_SIDE = 1024; // the encoder's input side
const PREVIEW_SIDE = 1024; // longest side of a hover preview: plenty for a tint, cheap to send and draw

type Embeds = Record<string, Tensor>;
type Sizes = { ow: number; oh: number; rw: number; rh: number; pad: number };

let model: PreTrainedModel | null = null;
let processor: Processor | null = null;
let loading: Promise<void> | null = null;
let device = 'wasm';
let forceWasm = false;
/** The encoded plate: its embeddings, sizes, and its luminance (0–1) to guide edge refinement */
let current: { key: string; embeds: Embeds; sizes: Sizes; guide: Float32Array } | null = null;
let encoding: Promise<void> | null = null;

const post = (msg: unknown, transfer: Transferable[] = []) => (self as DedicatedWorkerGlobalScope).postMessage(msg, transfer);

function progress(p: { status: string; progress?: number; file?: string; loaded?: number; total?: number }) {
  if (p.status === 'progress' && typeof p.progress === 'number') post({ type: 'progress', file: p.file, progress: p.progress, total: p.total ?? 0 });
}

async function gpuAdapter() {
  if (forceWasm || typeof navigator === 'undefined' || !('gpu' in navigator)) return null;
  type Adapter = { features: Set<string>; info?: { architecture?: string; isFallbackAdapter?: boolean } };
  const gpu = (navigator as Navigator & { gpu: { requestAdapter(o?: unknown): Promise<Adapter | null> } }).gpu;
  const a = await gpu.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null);
  // A software adapter (SwiftShader) "works" but takes minutes per plate: the CPU path is far faster
  if (!a || a.info?.isFallbackAdapter || a.info?.architecture === 'swiftshader') return null;
  return a;
}

async function ensureModel() {
  if (model) return;
  loading ??= (async () => {
    const adapter = await gpuAdapter();
    try {
      if (!adapter) throw new Error('no webgpu');
      const f16 = adapter.features.has('shader-f16');
      model = await Sam2Model.from_pretrained(MODEL, {
        device: 'webgpu',
        dtype: { vision_encoder: f16 ? 'fp16' : 'fp32', prompt_encoder_mask_decoder: 'fp32' },
        progress_callback: progress,
      });
      device = 'webgpu';
    } catch {
      model = await Sam2Model.from_pretrained(MODEL, {
        device: 'wasm',
        dtype: { vision_encoder: 'q4', prompt_encoder_mask_decoder: 'fp32' },
        progress_callback: progress,
      });
      device = 'wasm';
    }
    processor = await AutoProcessor.from_pretrained(MODEL, {});
    post({ type: 'model-ready', device });
  })();
  await loading;
}

async function encode(key: string, bitmap: ImageBitmap) {
  await ensureModel();
  if (current?.key === key) {
    post({ type: 'encoded', key, ms: 0, device });
    return;
  }
  const t0 = performance.now();
  const ow = bitmap.width, oh = bitmap.height;
  const canvas = new OffscreenCanvas(ow, oh);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0);
  const data = ctx.getImageData(0, 0, ow, oh).data;
  // The model sees 1024² whatever the plate's size: shrink a big plate here, so the
  // processor doesn't drag a 15-megapixel photo through its own resize
  const f = Math.min(1, ENCODE_SIDE / Math.max(ow, oh));
  const sw = Math.max(1, Math.round(ow * f)), sh = Math.max(1, Math.round(oh * f));
  const small = new OffscreenCanvas(sw, sh);
  const sctx = small.getContext('2d')!;
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(bitmap, 0, 0, sw, sh);
  bitmap.close();
  const image = new RawImage(sctx.getImageData(0, 0, sw, sh).data, sw, sh, 4).rgb();
  const inputs = (await processor!(image)) as { pixel_values: Tensor; original_sizes: [number, number][]; reshaped_input_sizes: [number, number][] };
  const embeds = (await (model as unknown as { get_image_embeddings(x: unknown): Promise<Embeds> }).get_image_embeddings(inputs)) as Embeds;
  const [rh, rw] = inputs.reshaped_input_sizes[0];
  const pad = (inputs.pixel_values.dims as number[])[3] ?? 1024;
  const guide = new Float32Array(ow * oh);
  for (let i = 0, j = 0; i < guide.length; i++, j += 4) guide[i] = (0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2]) / 255;
  current = { key, embeds, sizes: { ow, oh, rw, rh, pad }, guide };
  post({ type: 'encoded', key, ms: Math.round(performance.now() - t0), device });
}

/* ------------------------------------------------------------------ decode -- */

type Out = { masks: Float32Array; scores: Float32Array; objects: Float32Array | null; n: number };

/** Runs the decoder. `points` is a batch of prompts, each a list of points. */
async function run(points: [number, number][][] | null, labels: number[][] | null, box: [number, number, number, number] | null): Promise<Out> {
  const { embeds, sizes } = current!;
  const sx = sizes.rw / sizes.ow, sy = sizes.rh / sizes.oh;
  const feeds: Record<string, Tensor> = { ...embeds };
  // This export ignores input_boxes; a box goes in as SAM's two corner points (labels 2 and 3)
  if (box) {
    const [x0, y0, x1, y1] = box;
    points = (points?.length ? points : [[]]).map((ps) => [...ps, [x0, y0], [x1, y1]]);
    labels = (labels?.length ? labels : [[]]).map((ls) => [...ls, 2, 3]);
  }
  if (points && points.length) {
    const B = points.length, P = points[0].length;
    feeds.input_points = new Tensor('float32', Float32Array.from(points.flatMap((ps) => ps.flatMap(([x, y]) => [x * sx, y * sy]))), [1, B, P, 2]);
    feeds.input_labels = new Tensor('int64', BigInt64Array.from(labels!.flatMap((ls) => ls.map((l) => BigInt(l)))), [1, B, P]);
  }
  const out = (await (model as unknown as (x: unknown) => Promise<{ pred_masks: Tensor; iou_scores: Tensor; object_score_logits?: Tensor }>)(feeds)) as {
    pred_masks: Tensor;
    iou_scores: Tensor;
    object_score_logits?: Tensor;
  };
  const dims = out.pred_masks.dims as number[]; // [1, B, 3, 256, 256]
  return {
    masks: out.pred_masks.data as Float32Array,
    scores: out.iou_scores.data as Float32Array,
    objects: (out.object_score_logits?.data as Float32Array) ?? null,
    n: dims[1] * dims[2],
  };
}

const PLANE = LOW * LOW;

/** Fraction of a low-res mask's area that stays the same when the threshold moves ±1 logit. */
function stability(m: Float32Array, off: number) {
  let hi = 0, lo = 0;
  for (let i = off; i < off + PLANE; i++) {
    const v = m[i];
    if (v > 1) hi++;
    if (v > -1) lo++;
  }
  return lo ? hi / lo : 0;
}

/** Low-res mask cells that fall on the plate (the rest of the 256² is padding). */
function lowExtent(s: Sizes) {
  const k = LOW / s.pad;
  return { lw: Math.min(LOW, Math.ceil(s.rw * k)), lh: Math.min(LOW, Math.ceil(s.rh * k)) };
}

/** Low-res cells per plate pixel, across and down. */
const cellsPerPx = (s: Sizes) => ({ kx: (s.rw / s.ow) * (LOW / s.pad), ky: (s.rh / s.oh) * (LOW / s.pad) });

/**
 * Bilinearly upsamples a low-res logit map onto a w×h window, starting at
 * (x0, y0), of a grid in which one pixel spans kx×ky low-res cells.
 */
function upsample(logits: Float32Array, off: number, kx: number, ky: number, x0: number, y0: number, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = Math.max(0, Math.min(LOW - 1, (y0 + y + 0.5) * ky - 0.5));
    const v0 = Math.floor(v), v1 = Math.min(LOW - 1, v0 + 1), fv = v - v0;
    for (let x = 0; x < w; x++) {
      const u = Math.max(0, Math.min(LOW - 1, (x0 + x + 0.5) * kx - 0.5));
      const u0 = Math.floor(u), u1 = Math.min(LOW - 1, u0 + 1), fu = u - u0;
      const a = logits[off + v0 * LOW + u0], b = logits[off + v0 * LOW + u1];
      const c = logits[off + v1 * LOW + u0], d = logits[off + v1 * LOW + u1];
      out[y * w + x] = (a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv;
    }
  }
  return out;
}

/**
 * The plate window the mask can reach: the low-res cells that are at all on
 * (logit above -3, where the soft probability starts), grown a cell for the
 * interpolation and `margin` plate px for the edge filter. Null when empty.
 */
function extentOf(logits: Float32Array, off: number, s: Sizes, margin: number, clip?: Uint8Array) {
  const { lw, lh } = lowExtent(s);
  let cx0 = LOW, cy0 = LOW, cx1 = -1, cy1 = -1;
  for (let cy = 0; cy < lh; cy++)
    for (let cx = 0; cx < lw; cx++) {
      const c = cy * LOW + cx;
      if (logits[off + c] <= -3 || (clip && !clip[c])) continue;
      if (cx < cx0) cx0 = cx;
      if (cx > cx1) cx1 = cx;
      if (cy < cy0) cy0 = cy;
      if (cy > cy1) cy1 = cy;
    }
  if (cx1 < 0) return null;
  const { kx, ky } = cellsPerPx(s);
  const x0 = Math.max(0, Math.floor((cx0 - 1) / kx) - margin), y0 = Math.max(0, Math.floor((cy0 - 1) / ky) - margin);
  const x1 = Math.min(s.ow, Math.ceil((cx1 + 2) / kx) + margin), y1 = Math.min(s.oh, Math.ceil((cy1 + 2) / ky) + margin);
  return x1 > x0 && y1 > y0 ? { x0, y0, w: x1 - x0, h: y1 - y0 } : null;
}

/** Mean over a (2r+1)² square, by running sums: O(n) whatever the radius. */
function boxMean(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc;
      acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  const n = (2 * r + 1) * (2 * r + 1);
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / n;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

/**
 * Guided filter (He, Sun & Tang): reshapes a soft mask so its edges follow
 * the edges in the guide image. SAM thinks at 256², so its boundary is a
 * smooth guess a few pixels either side of the drawn line; this pulls it
 * onto the line.
 */
function guided(I: Float32Array, p: Float32Array, w: number, h: number, r: number, eps: number): Float32Array {
  const n = I.length;
  const Ip = new Float32Array(n), II = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    Ip[i] = I[i] * p[i];
    II[i] = I[i] * I[i];
  }
  const mI = boxMean(I, w, h, r), mp = boxMean(p, w, h, r), mIp = boxMean(Ip, w, h, r), mII = boxMean(II, w, h, r);
  const a = Ip, b = II; // reuse buffers
  for (let i = 0; i < n; i++) {
    const cov = mIp[i] - mI[i] * mp[i];
    const v = mII[i] - mI[i] * mI[i];
    a[i] = cov / (v + eps);
    b[i] = mp[i] - a[i] * mI[i];
  }
  const ma = boxMean(a, w, h, r), mb = boxMean(b, w, h, r);
  const q = mI; // reuse
  for (let i = 0; i < n; i++) q[i] = ma[i] * I[i] + mb[i];
  return q;
}

/** Smoothstep to 0–255. */
const step =(t: number) => (t <= 0 ? 0 : t >= 1 ? 255 : Math.round(t * t * (3 - 2 * t) * 255));

/**
 * Low-res logits → alpha at the plate's resolution. With `refine`, the edge
 * is snapped to the plate's own lines and then tightened, so a cut follows
 * the drawing rather than SAM's rounded guess.
 *
 * Only the window round the object is worked: on a big plate the rest is
 * millions of pixels that are certainly off.
 */
function toAlpha(logits: Float32Array, off: number, s: Sizes, refine = false, clip?: Uint8Array): Uint8Array {
  const { ow, oh } = s;
  const alpha = new Uint8Array(ow * oh);
  const r = Math.max(2, Math.round((ow / LOW) * 1.25));
  const box = extentOf(logits, off, s, refine ? 3 * r + 2 : 2, clip);
  if (!box) return alpha;
  const { x0, y0, w, h } = box;
  const { kx, ky } = cellsPerPx(s);
  const L = upsample(logits, off, kx, ky, x0, y0, w, h);
  if (clip) {
    // Only what lies inside the drag (low-res cells, with a little slack)
    for (let y = 0; y < h; y++) {
      const row = Math.min(LOW - 1, Math.floor((y0 + y) * ky)) * LOW;
      for (let x = 0; x < w; x++) if (!clip[row + Math.min(LOW - 1, Math.floor((x0 + x) * kx))]) L[y * w + x] = -20;
    }
  }
  if (!refine || !current) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) alpha[(y0 + y) * ow + x0 + x] = step((L[y * w + x] + 0.75) / 1.5);
    return alpha;
  }
  // A soft probability, wide enough that the filter has room to move the edge
  const p = new Float32Array(w * h), g = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    g.set(current.guide.subarray((y0 + y) * ow + x0, (y0 + y) * ow + x0 + w), y * w);
    for (let x = 0; x < w; x++) p[y * w + x] = Math.min(1, Math.max(0, (L[y * w + x] + 3) / 6));
  }
  const q = guided(g, p, w, h, r, 0.0025);
  // Tighten: the filtered edge is a ramp; pull it to a crisp, antialiased step
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) alpha[(y0 + y) * ow + x0 + x] = step((q[y * w + x] - 0.5) / 0.3 + 0.5);
  return alpha;
}

/** A quick, coarse alpha for the hover tint: at most PREVIEW_SIDE on its long side, stretched over the plate when drawn. */
function previewAlpha(logits: Float32Array, off: number, s: Sizes) {
  const f = Math.min(1, PREVIEW_SIDE / Math.max(s.ow, s.oh));
  const w = Math.max(1, Math.round(s.ow * f)), h = Math.max(1, Math.round(s.oh * f));
  const { kx, ky } = cellsPerPx(s);
  const L = upsample(logits, off, (kx * s.ow) / w, (ky * s.oh) / h, 0, 0, w, h);
  const alpha = new Uint8Array(w * h);
  for (let i = 0; i < L.length; i++) alpha[i] = step((L[i] + 0.75) / 1.5);
  return { alpha, w, h };
}

function area(m: Float32Array, off: number) {
  let n = 0;
  for (let i = off; i < off + PLANE; i++) if (m[i] > 0) n++;
  return n;
}

/**
 * One point is ambiguous (a petal? the flower? the bouquet?). Of the three
 * candidates, take the most whole-object one the model still rates highly.
 */
function pickOne(o: Out, prompt: number, preferWhole: boolean) {
  let best = 0;
  const base = prompt * 3;
  for (let k = 1; k < 3; k++) if (o.scores[base + k] > o.scores[base + best]) best = k;
  if (!preferWhole) return base + best;
  let pick = best, pickArea = area(o.masks, (base + best) * PLANE);
  for (let k = 0; k < 3; k++) {
    if (k === best) continue;
    const a = area(o.masks, (base + k) * PLANE);
    if (a <= pickArea * 1.15 || a > PLANE * 0.3) continue; // not bigger, or most of the plate: the background
    // SAM often rates the part under the pointer (a mane) above the whole (the lion). A
    // bigger mask with a crisp, stable edge is a whole object, even if it scores lower.
    const st = stability(o.masks, (base + k) * PLANE);
    const close = o.scores[base + k] >= o.scores[base + best] - 0.1 && st > 0.75;
    const crisp = o.scores[base + k] >= 0.35 && st >= 0.85;
    if (close || crisp) {
      pick = k;
      pickArea = a;
    }
  }
  return base + pick;
}

type DecodeReq = { id: number; key: string; points: [number, number][]; labels: number[]; box?: [number, number, number, number] | null; preview?: boolean };

async function decode(req: DecodeReq) {
  if (encoding) await encoding;
  if (!current || current.key !== req.key) {
    post({ type: 'decoded', id: req.id, error: 'not-encoded' });
    return;
  }
  const hasPts = req.points.length > 0;
  const o = await run(hasPts ? [req.points] : null, hasPts ? [req.labels] : null, req.box ?? null);
  const idx = pickOne(o, 0, hasPts && req.points.length === 1 && !req.box);
  // A hover preview comes back small (w×h below the plate's); a real decode at full size
  const { alpha, w, h } = req.preview
    ? previewAlpha(o.masks, idx * PLANE, current.sizes)
    : { alpha: toAlpha(o.masks, idx * PLANE, current.sizes, true), w: current.sizes.ow, h: current.sizes.oh };
  post({ type: 'decoded', id: req.id, key: req.key, w, h, alpha, score: o.scores[idx] }, [alpha.buffer]);
}

/* ---------------------------------------------------------- region search -- */

type RegionReq = { id: number; key: string; polygon: [number, number][] };

/** Rasterises a polygon (plate px) onto the low-res grid. */
function rasterRegion(poly: [number, number][], s: Sizes) {
  const k = { x: (s.rw / s.ow) * (LOW / s.pad), y: (s.rh / s.oh) * (LOW / s.pad) };
  const c = new OffscreenCanvas(LOW, LOW);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  poly.forEach(([x, y], i) => (i ? ctx.lineTo(x * k.x, y * k.y) : ctx.moveTo(x * k.x, y * k.y)));
  ctx.closePath();
  ctx.fill();
  const d = ctx.getImageData(0, 0, LOW, LOW).data;
  const inside = new Uint8Array(PLANE);
  for (let i = 0; i < PLANE; i++) inside[i] = d[i * 4 + 3] > 127 ? 1 : 0;
  return { inside, k };
}

/** Grows a binary low-res mask by r cells (square). */
function dilate(m: Uint8Array, r: number) {
  if (r < 1) return m;
  const tmp = new Uint8Array(PLANE), out = new Uint8Array(PLANE);
  for (let y = 0; y < LOW; y++)
    for (let x = 0; x < LOW; x++) {
      let v = 0;
      for (let d = -r; d <= r && !v; d++) {
        const xx = x + d;
        if (xx >= 0 && xx < LOW && m[y * LOW + xx]) v = 1;
      }
      tmp[y * LOW + x] = v;
    }
  for (let y = 0; y < LOW; y++)
    for (let x = 0; x < LOW; x++) {
      let v = 0;
      for (let d = -r; d <= r && !v; d++) {
        const yy = y + d;
        if (yy >= 0 && yy < LOW && tmp[yy * LOW + x]) v = 1;
      }
      out[y * LOW + x] = v;
    }
  return out;
}

const pointInPoly = (x: number, y: number, poly: [number, number][]) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

/**
 * Every object inside a dragged region. Seeds a grid of single-point prompts
 * in the region, decodes them as a batch, and keeps each confident, stable
 * mask that lies (almost) wholly inside the region. Their union is the
 * selection. Things that only pass through the region (the sky, the page)
 * spill well outside it, so they drop out.
 */
async function region(req: RegionReq) {
  if (encoding) await encoding;
  if (!current || current.key !== req.key) {
    post({ type: 'region', id: req.id, error: 'not-encoded' });
    return;
  }
  const s = current.sizes;
  const poly = req.polygon;
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  const bx0 = Math.max(0, Math.min(...xs)), by0 = Math.max(0, Math.min(...ys));
  const bx1 = Math.min(s.ow, Math.max(...xs)), by1 = Math.min(s.oh, Math.max(...ys));
  const bw = bx1 - bx0, bh = by1 - by0;
  if (bw < 4 || bh < 4) {
    post({ type: 'region', id: req.id, error: 'too-small' });
    return;
  }
  const { inside } = rasterRegion(poly, s);
  const { lw, lh } = lowExtent(s);
  let regionArea = 0;
  for (let i = 0; i < PLANE; i++) regionArea += inside[i];
  // A little slack round the drag, so an object it just grazes still counts
  const lowSide = Math.max(bw * (s.rw / s.ow), bh * (s.rh / s.oh)) * (LOW / s.pad);
  const slack = dilate(inside, Math.max(1, Math.round(lowSide * 0.04)));

  // Grid of seeds along the longer side (coarser on the CPU, where each decode costs more), only those inside the region
  const along = device === 'webgpu' ? 9 : 6;
  const step = Math.max(bw, bh) / along;
  const nx = Math.max(2, Math.round(bw / step)), ny = Math.max(2, Math.round(bh / step));
  const seeds: [number, number][] = [];
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const x = bx0 + ((i + 0.5) * bw) / nx, y = by0 + ((j + 0.5) * bh) / ny;
      if (pointInPoly(x, y, poly)) seeds.push([x, y]);
    }

  // Union of the kept masks, as the max of their logits
  const union = new Float32Array(PLANE).fill(-20);
  let kept = 0;
  const consider = (o: Out, i: number, minScore: number, minStability = 0.8) => {
    const off = i * PLANE;
    const st = stability(o.masks, off);
    if (o.scores[i] < minScore) return;
    if (o.objects && o.objects[Math.floor(i / 3)] < 0) return;
    if (st < minStability) return;
    let a = 0, inA = 0;
    for (let y = 0; y < lh; y++)
      for (let x = 0; x < lw; x++) {
        const c = y * LOW + x;
        if (o.masks[off + c] > 0) {
          a++;
          if (slack[c]) inA++;
        }
      }
    if (a < Math.max(4, regionArea * 0.002)) return; // specks
    if (inA / a < 0.9) return; // spills out of the drag: background, not an object in it
    for (let c = 0; c < PLANE; c++) if (o.masks[off + c] > union[c]) union[c] = o.masks[off + c];
    kept++;
  };

  // The whole box as one prompt: usually the main thing you dragged round
  const bo = await run(null, null, [bx0, by0, bx1, by1]);
  for (let k = 0; k < 3; k++) consider(bo, k, 0.7);

  // Then each seed (the decoder takes one prompt per call). A seed that already
  // lands on something found adds nothing new, so it's skipped: most are.
  const ku = (s.rw / s.ow) * (LOW / s.pad), kv = (s.rh / s.oh) * (LOW / s.pad);
  for (const [x, y] of seeds) {
    const c = Math.min(LOW - 1, Math.floor(y * kv)) * LOW + Math.min(LOW - 1, Math.floor(x * ku));
    if (union[c] > 0) continue;
    const o = await run([[[x, y]]], [[1]], null);
    for (let k = 0; k < 3; k++) consider(o, k, 0.7);
  }

  // Nothing qualified: fall back to the best box answer, clipped to the region
  if (!kept) {
    let best = 0;
    for (let k = 1; k < 3; k++) if (bo.scores[k] > bo.scores[best]) best = k;
    for (let c = 0; c < PLANE; c++) union[c] = slack[c] ? bo.masks[best * PLANE + c] : -20;
  }
  const alpha = toAlpha(union, 0, s, true, slack);
  const found = kept ? countBlobs(union, Math.max(4, regionArea * 0.002)) : 0;
  post({ type: 'region', id: req.id, key: req.key, w: s.ow, h: s.oh, alpha, found }, [alpha.buffer]);
}

/** Separate pieces in a low-res logit map, ignoring specks: how many objects were found. */
function countBlobs(m: Float32Array, minArea: number) {
  const seen = new Uint8Array(PLANE);
  const stack = new Int32Array(PLANE);
  let n = 0;
  for (let s0 = 0; s0 < PLANE; s0++) {
    if (seen[s0] || m[s0] <= 0) continue;
    let top = 0, size = 0;
    stack[top++] = s0;
    seen[s0] = 1;
    while (top) {
      const i = stack[--top];
      size++;
      const x = i % LOW;
      for (const j of [x > 0 ? i - 1 : -1, x < LOW - 1 ? i + 1 : -1, i - LOW, i + LOW])
        if (j >= 0 && j < PLANE && !seen[j] && m[j] > 0) {
          seen[j] = 1;
          stack[top++] = j;
        }
    }
    if (size >= minArea) n++;
  }
  return n;
}

self.onmessage = async (e: MessageEvent) => {
  const msg = e.data;
  try {
    if (msg.type === 'config') forceWasm = !!msg.forceWasm;
    else if (msg.type === 'warm') await ensureModel();
    else if (msg.type === 'encode') {
      encoding = encode(msg.key, msg.bitmap);
      await encoding;
      encoding = null;
    } else if (msg.type === 'decode') await decode(msg);
    else if (msg.type === 'region') await region(msg);
  } catch (err) {
    encoding = null;
    post({ type: 'error', id: msg.id, kind: msg.type, error: err instanceof Error ? err.message : String(err) });
  }
};
