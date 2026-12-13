'use client';

/**
 * Talks to the SAM worker. One worker for the whole session; the plate it
 * last encoded stays warm, so hopping back to a plate is instant.
 */

export type SamStatus =
  | { state: 'idle' }
  | { state: 'downloading'; progress: number }
  | { state: 'encoding' }
  | { state: 'ready'; device: string }
  | { state: 'error'; error: string };

type Decoded = { alpha: Uint8Array; w: number; h: number; score: number };

let worker: Worker | null = null;
let status: SamStatus = { state: 'idle' };
const listeners = new Set<(s: SamStatus) => void>();
const pending = new Map<number, (d: Decoded | null) => void>();
let encodedKey: string | null = null;
let encodeWaiters: { key: string; resolve: () => void; reject: (e: Error) => void }[] = [];
let nextId = 1;
let device = 'wasm';
const fileProgress = new Map<string, number>();

function setStatus(s: SamStatus) {
  status = s;
  listeners.forEach((l) => l(s));
}

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./segment.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'progress') {
      fileProgress.set(m.file, m.progress);
      const vals = [...fileProgress.values()];
      setStatus({ state: 'downloading', progress: vals.reduce((a, b) => a + b, 0) / vals.length });
    } else if (m.type === 'model-ready') {
      device = m.device;
      setStatus({ state: 'encoding' });
    } else if (m.type === 'encoded') {
      encodedKey = m.key;
      device = m.device;
      setStatus({ state: 'ready', device: m.device });
      encodeWaiters.filter((w) => w.key === m.key).forEach((w) => w.resolve());
      encodeWaiters = encodeWaiters.filter((w) => w.key !== m.key);
    } else if (m.type === 'decoded') {
      const cb = pending.get(m.id);
      pending.delete(m.id);
      cb?.(m.error ? null : { alpha: m.alpha, w: m.w, h: m.h, score: m.score });
    } else if (m.type === 'error') {
      if (m.id && pending.has(m.id)) {
        pending.get(m.id)!(null);
        pending.delete(m.id);
      } else {
        setStatus({ state: 'error', error: m.error });
        encodeWaiters.forEach((w) => w.reject(new Error(m.error)));
        encodeWaiters = [];
      }
    }
  };
  worker.onerror = (e) => setStatus({ state: 'error', error: e.message || 'Segmentation worker failed to start' });
  return worker;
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
    if (encodedKey === key) return;
    const w = getWorker();
    if (status.state !== 'downloading') setStatus({ state: 'encoding' });
    const bitmap = await createImageBitmap(image);
    const done = new Promise<void>((resolve, reject) => encodeWaiters.push({ key, resolve, reject }));
    w.postMessage({ type: 'encode', key, bitmap }, [bitmap]);
    return done;
  },
  isReady(key: string) {
    return encodedKey === key && status.state === 'ready';
  },
  decode(key: string, points: [number, number][], labels: number[], box?: [number, number, number, number] | null): Promise<Decoded | null> {
    const id = nextId++;
    return new Promise((resolve) => {
      pending.set(id, resolve);
      getWorker().postMessage({ type: 'decode', id, key, points, labels, box: box ?? null });
    });
  },
  get device() {
    return device;
  },
};
