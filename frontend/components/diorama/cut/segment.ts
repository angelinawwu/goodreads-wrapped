'use client';

/**
 * Talks to the SAM worker. One worker for the whole session; the plate it
 * last encoded stays warm, so hopping back to a plate is instant.
 *
 * WebGPU is tried first. Some GPUs and drivers accept the model and then
 * never finish running it, so the first encode has a watchdog: if it stalls,
 * the worker is replaced by one that runs on the CPU (WASM) instead.
 */

export type SamStatus =
  | { state: 'idle' }
  | { state: 'downloading'; progress: number }
  | { state: 'encoding'; since: number }
  | { state: 'ready'; device: string }
  | { state: 'error'; error: string };

type Decoded = { alpha: Uint8Array; w: number; h: number; score: number };
export type RegionResult = { alpha: Uint8Array; w: number; h: number; found: number };

/** How long a WebGPU encode may take before we give up on the GPU. */
const GPU_WATCHDOG_MS = 25_000;

let worker: Worker | null = null;
let forceWasm = false;
let status: SamStatus = { state: 'idle' };
const listeners = new Set<(s: SamStatus) => void>();
const pending = new Map<number, (d: unknown) => void>();
let encodedKey: string | null = null;
let lastImage: { key: string; image: HTMLImageElement | HTMLCanvasElement } | null = null;
let encodeWaiters: { key: string; resolve: () => void; reject: (e: Error) => void }[] = [];
let watchdog: ReturnType<typeof setTimeout> | null = null;
let nextId = 1;
let device = 'wasm';
const fileProgress = new Map<string, { p: number; total: number }>();

function setStatus(s: SamStatus) {
  status = s;
  listeners.forEach((l) => l(s));
}

function clearWatchdog() {
  if (watchdog) clearTimeout(watchdog);
  watchdog = null;
}

/** Throws the GPU worker away and starts again on the CPU, re-encoding the plate in hand. */
function fallBackToCpu() {
  clearWatchdog();
  worker?.terminate();
  worker = null;
  forceWasm = true;
  encodedKey = null;
  fileProgress.clear();
  pending.forEach((cb) => cb(null));
  pending.clear();
  const img = lastImage;
  const waiters = encodeWaiters;
  encodeWaiters = [];
  if (img) {
    sam
      .encode(img.key, img.image)
      .then(() => waiters.forEach((w) => w.key === img.key && w.resolve()))
      .catch((e) => waiters.forEach((w) => w.reject(e)));
  }
}

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./segment.worker.ts', import.meta.url), { type: 'module' });
  worker.postMessage({ type: 'config', forceWasm });
  worker.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'progress') {
      fileProgress.set(m.file, { p: m.progress, total: m.total || 1 });
      // Weight by file size so the big encoder dominates the bar
      let sum = 0, tot = 0;
      for (const { p, total } of fileProgress.values()) {
        sum += p * total;
        tot += total;
      }
      setStatus({ state: 'downloading', progress: tot ? sum / tot : 0 });
    } else if (m.type === 'model-ready') {
      device = m.device;
      setStatus({ state: 'encoding', since: Date.now() });
      // The download is done; from here a GPU that never answers is stuck, not slow
      if (device === 'webgpu' && encodeWaiters.length && !watchdog) watchdog = setTimeout(fallBackToCpu, GPU_WATCHDOG_MS);
    } else if (m.type === 'encoded') {
      clearWatchdog();
      encodedKey = m.key;
      device = m.device;
      setStatus({ state: 'ready', device: m.device });
      encodeWaiters.filter((w) => w.key === m.key).forEach((w) => w.resolve());
      encodeWaiters = encodeWaiters.filter((w) => w.key !== m.key);
    } else if (m.type === 'decoded' || m.type === 'region') {
      const cb = pending.get(m.id);
      pending.delete(m.id);
      cb?.(m.error ? null : m);
    } else if (m.type === 'error') {
      if (m.id && pending.has(m.id)) {
        pending.get(m.id)!(null);
        pending.delete(m.id);
      } else if (device === 'webgpu' && !forceWasm) {
        // The GPU path failed outright: try the CPU before telling anyone
        fallBackToCpu();
      } else {
        clearWatchdog();
        setStatus({ state: 'error', error: m.error });
        encodeWaiters.forEach((w) => w.reject(new Error(m.error)));
        encodeWaiters = [];
      }
    }
  };
  worker.onerror = (e) => setStatus({ state: 'error', error: e.message || 'Segmentation worker failed to start' });
  return worker;
}

function request<T>(msg: Record<string, unknown>): Promise<T | null> {
  const id = nextId++;
  return new Promise((resolve) => {
    pending.set(id, resolve as (d: unknown) => void);
    getWorker().postMessage({ ...msg, id });
  });
}

/** Hover requests: at most one in flight, and only the newest waiting one survives. */
let hoverBusy = false;
let hoverNext: { key: string; x: number; y: number; resolve: (d: Decoded | null) => void } | null = null;
function pumpHover() {
  if (hoverBusy || !hoverNext) return;
  const job = hoverNext;
  hoverNext = null;
  hoverBusy = true;
  request<Decoded>({ type: 'decode', key: job.key, points: [[job.x, job.y]], labels: [1], box: null, preview: true }).then((d) => {
    hoverBusy = false;
    job.resolve(d);
    pumpHover();
  });
}

export const sam = {
  get status() {
    return status;
  },
  subscribe(fn: (s: SamStatus) => void) {
    listeners.add(fn);
    return () => void listeners.delete(fn);
  },
  /** Start downloading the model before it's needed. */
  warm() {
    getWorker().postMessage({ type: 'warm' });
  },
  async encode(key: string, image: HTMLImageElement | HTMLCanvasElement) {
    lastImage = { key, image };
    if (encodedKey === key) return;
    const w = getWorker();
    if (status.state !== 'downloading') setStatus({ state: 'encoding', since: Date.now() });
    if (device === 'webgpu' && !forceWasm && !watchdog) watchdog = setTimeout(fallBackToCpu, GPU_WATCHDOG_MS);
    const bitmap = await createImageBitmap(image);
    const done = new Promise<void>((resolve, reject) => encodeWaiters.push({ key, resolve, reject }));
    w.postMessage({ type: 'encode', key, bitmap }, [bitmap]);
    return done;
  },
  isReady(key: string) {
    return encodedKey === key && status.state === 'ready';
  },
  decode(key: string, points: [number, number][], labels: number[], box?: [number, number, number, number] | null) {
    return request<Decoded>({ type: 'decode', key, points, labels, box: box ?? null });
  },
  /** The object under a point, for the hover preview. Superseded calls resolve to null. */
  hover(key: string, x: number, y: number): Promise<Decoded | null> {
    hoverNext?.resolve(null);
    return new Promise((resolve) => {
      hoverNext = { key, x, y, resolve };
      pumpHover();
    });
  },
  cancelHover() {
    hoverNext?.resolve(null);
    hoverNext = null;
  },
  /** Every object inside a polygon (a dragged box is a 4-point polygon). */
  region(key: string, polygon: [number, number][]) {
    return request<RegionResult>({ type: 'region', key, polygon });
  },
  get device() {
    return device;
  },
};
