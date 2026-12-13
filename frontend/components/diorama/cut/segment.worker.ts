/// <reference lib="webworker" />
/**
 * Segment Anything (SlimSAM) in the browser via transformers.js.
 *
 * The heavy part, the image encoder, runs once per plate (~1–3 s); after that
 * every prompt (points, a box) is a ~50 ms decode, fast enough to preview the
 * object under the pointer. Weights download from the Hugging Face hub on
 * first use and are cached by the browser, so later sessions start offline.
 */
import { AutoProcessor, env, RawImage, SamModel, Tensor, type PreTrainedModel, type Processor } from '@huggingface/transformers';

env.allowLocalModels = false;

const MODEL = 'Xenova/slimsam-77-uniform';

type Embeds = Record<string, Tensor>;
type Inputs = { original_sizes: [number, number][]; reshaped_input_sizes: [number, number][] };

let model: PreTrainedModel | null = null;
let processor: Processor | null = null;
let loading: Promise<void> | null = null;
let device = 'wasm';
let current: { key: string; embeds: Embeds; inputs: Inputs } | null = null;
let encoding: Promise<void> | null = null;

const post = (msg: unknown, transfer: Transferable[] = []) => (self as DedicatedWorkerGlobalScope).postMessage(msg, transfer);

function progress(p: { status: string; progress?: number; file?: string }) {
  if (p.status === 'progress' && typeof p.progress === 'number') post({ type: 'progress', file: p.file, progress: p.progress });
}

async function ensureModel() {
  if (model) return;
  loading ??= (async () => {
    const hasGpu = typeof navigator !== 'undefined' && 'gpu' in navigator && !!(await (navigator as Navigator & { gpu: { requestAdapter(): Promise<unknown> } }).gpu.requestAdapter().catch(() => null));
    try {
      if (!hasGpu) throw new Error('no webgpu');
      model = await SamModel.from_pretrained(MODEL, { device: 'webgpu', dtype: 'fp32', progress_callback: progress });
      device = 'webgpu';
    } catch {
      model = await SamModel.from_pretrained(MODEL, { device: 'wasm', dtype: 'q8', progress_callback: progress });
      device = 'wasm';
    }
    processor = await AutoProcessor.from_pretrained(MODEL, {});
    post({ type: 'model-ready', device });
  })();
  await loading;
}

async function encode(key: string, bitmap: ImageBitmap) {
  await ensureModel();
  if (current?.key === key) return;
  const t0 = performance.now();
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0);
  const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  const image = new RawImage(data.data, bitmap.width, bitmap.height, 4).rgb();
  const inputs = (await processor!(image)) as Inputs & { pixel_values: Tensor };
  const embeds = (await (model as unknown as { get_image_embeddings(x: unknown): Promise<Embeds> }).get_image_embeddings(inputs)) as Embeds;
  current = { key, embeds, inputs: { original_sizes: inputs.original_sizes, reshaped_input_sizes: inputs.reshaped_input_sizes } };
  post({ type: 'encoded', key, ms: Math.round(performance.now() - t0), device });
}

type DecodeReq = { id: number; key: string; points: [number, number][]; labels: number[]; box?: [number, number, number, number] | null };

async function decode(req: DecodeReq) {
  if (encoding) await encoding;
  if (!current || current.key !== req.key) {
    post({ type: 'decoded', id: req.id, error: 'not-encoded' });
    return;
  }
  const { embeds, inputs } = current;
  const [oh, ow] = inputs.original_sizes[0];
  const [rh, rw] = inputs.reshaped_input_sizes[0];
  const sx = rw / ow, sy = rh / oh;
  const feeds: Record<string, Tensor> = { ...embeds };
  const pts = req.points.length ? req.points : req.box ? [[(req.box[0] + req.box[2]) / 2, (req.box[1] + req.box[3]) / 2] as [number, number]] : [];
  const labels = req.points.length ? req.labels : [1];
  if (pts.length) {
    feeds.input_points = new Tensor('float32', Float32Array.from(pts.flatMap(([x, y]) => [x * sx, y * sy])), [1, 1, pts.length, 2]);
    feeds.input_labels = new Tensor('int64', BigInt64Array.from(labels.map((l) => BigInt(l))), [1, 1, pts.length]);
  }
  if (req.box) {
    const [x0, y0, x1, y1] = req.box;
    feeds.input_boxes = new Tensor('float32', Float32Array.from([x0 * sx, y0 * sy, x1 * sx, y1 * sy]), [1, 1, 4]);
  }
  const out = (await (model as unknown as (x: unknown) => Promise<{ pred_masks: Tensor; iou_scores: Tensor }>)(feeds)) as {
    pred_masks: Tensor;
    iou_scores: Tensor;
  };
  const scores = out.iou_scores.data as Float32Array;
  // Logits, upscaled to the plate, so edges stay soft instead of stair-stepped
  const masks = (await (processor as unknown as { post_process_masks(...a: unknown[]): Promise<Tensor[]> }).post_process_masks(
    out.pred_masks,
    inputs.original_sizes,
    inputs.reshaped_input_sizes,
    { binarize: false },
  )) as Tensor[];
  const m = masks[0]; // [1, 3, H, W]
  const H = oh, W = ow, plane = H * W;
  // One point is ambiguous (a petal? the flower? the bouquet?): take the best-scored whole.
  // With more prompts the model is sure enough to trust its top pick.
  let best = 0;
  const n = scores.length;
  if (pts.length <= 1 && !req.box && n === 3) {
    // Bias gently toward the larger, more object-like candidates
    const bias = [0, 0.02, 0.04];
    for (let i = 1; i < n; i++) if (scores[i] + bias[i] > scores[best] + bias[best]) best = i;
  } else {
    for (let i = 1; i < n; i++) if (scores[i] > scores[best]) best = i;
  }
  const logits = (m.data as Float32Array).subarray(best * plane, (best + 1) * plane);
  const alpha = new Uint8Array(plane);
  for (let i = 0; i < plane; i++) {
    // Soft step over logits −2…2
    const v = (logits[i] + 2) / 4;
    alpha[i] = v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * v * (3 - 2 * v) * 255);
  }
  post({ type: 'decoded', id: req.id, key: req.key, w: W, h: H, alpha, score: scores[best] }, [alpha.buffer]);
}

self.onmessage = async (e: MessageEvent) => {
  const msg = e.data;
  try {
    if (msg.type === 'warm') await ensureModel();
    else if (msg.type === 'encode') {
      encoding = encode(msg.key, msg.bitmap);
      await encoding;
      encoding = null;
    } else if (msg.type === 'decode') await decode(msg);
  } catch (err) {
    encoding = null;
    post({ type: 'error', id: msg.id, error: err instanceof Error ? err.message : String(err) });
  }
};
