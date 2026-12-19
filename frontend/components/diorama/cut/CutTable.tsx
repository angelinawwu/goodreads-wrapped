'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Brush,
  Eraser,
  Hand,
  Lasso,
  Redo2,
  Sparkles,
  Undo2,
  WandSparkles,
  X,
  Check,
  Plus,
  Scissors,
} from 'lucide-react';
import { decodeMask, encodeMask, findAssetAsync, loadImage, maskBounds, type Mask } from '../assets';
import { uid, type Asset, type Cutout, type Key, type Layer, type WindowKit } from '../model';
import { useStudio } from '../store';
import { DialSlider } from '../controls';
import s from '../diorama.module.css';
import * as M from './maskops';
import { sam, type SamStatus } from './segment';
import { edgeMap, pathLength, snapToEdge, Wire } from './livewire';

type Tool = 'smart' | 'wand' | 'lasso' | 'brush' | 'eraser' | 'hand';
type ViewMode = 'overlay' | 'piece' | 'plate';

const TOOLS: { id: Tool; label: string; key: string; icon: typeof Brush; hint: string }[] = [
  { id: 'smart', label: 'Object select', key: 'S', icon: Sparkles, hint: 'Hover to see the object under the pointer · click to take it · drag across several things to take every object inside the drag · ⇧-click refines the last object (⇧⌥ leaves a part out) · ⌥ cuts away' },
  { id: 'wand', label: 'Magic wand', key: 'W', icon: WandSparkles, hint: 'Click a colour · drag left/right while holding to loosen or tighten · ⌥ subtracts' },
  { id: 'lasso', label: 'Lasso', key: 'L', icon: Lasso, hint: 'Magnetic: click once, then trace round the edge (button up or down): the line clings to it and drops its own anchors · click to pin one · ⌫ takes the last back · double-click, ↵ or the start point closes. Off: drag freehand, or click point to point' },
  { id: 'brush', label: 'Brush back', key: 'B', icon: Brush, hint: 'Paint parts back in · [ ] size · X swaps with the eraser · ⌥ erases' },
  { id: 'eraser', label: 'Eraser', key: 'E', icon: Eraser, hint: 'Paint parts away · [ ] size · X swaps with the brush · edge-aware keeps to one colour' },
  { id: 'hand', label: 'Pan', key: 'H', icon: Hand, hint: 'Drag to pan · hold space anywhere · pinch or ⌘-scroll to zoom' },
];

const MODES: { id: M.Mode; label: string }[] = [
  { id: 'add', label: 'Add' },
  { id: 'subtract', label: 'Subtract' },
  { id: 'intersect', label: 'Intersect' },
  { id: 'replace', label: 'New' },
];

type ViewXf = { scale: number; x: number; y: number };

export default function CutTable() {
  const target = useStudio((st) => st.cut);
  const project = useStudio((st) => st.project);
  const edit = useStudio((st) => st.edit);
  const close = () => useStudio.getState().set('cut', null);

  const [asset, setAsset] = useState<Asset | null>(null);
  const [tool, setTool] = useState<Tool>('smart');
  const [mode, setMode] = useState<M.Mode>('add');
  const [view, setView] = useState<ViewMode>('overlay');
  const [brush, setBrush] = useState({ size: 40, hardness: 0.7, edgeAware: false, tol: 14 });
  const [wandOpts, setWandOpts] = useState({ tol: 16, contiguous: true });
  const [lassoOpts, setLassoOpts] = useState({ magnetic: true, width: 14, frequency: 60 });
  const [objShape, setObjShape] = useState<'box' | 'lasso'>('box');
  const [busy, setBusy] = useState<string | null>(null);
  const [paperTol, setPaperTol] = useState(10);
  const [name, setName] = useState('');
  const [cutoutId, setCutoutId] = useState<string | null>(target?.cutoutId ?? null);
  const [samStatus, setSamStatus] = useState<SamStatus>(sam.status);
  const [ready, setReady] = useState(false);
  const [, force] = useState(0);
  const rerender = () => force((n) => n + 1);

  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const pxRef = useRef<M.Pixels | null>(null);
  /** The plate's own alpha, when it has see-through parts: nothing there can be part of a piece */
  const plateAlphaRef = useRef<Uint8Array | null>(null);
  const maskRef = useRef<Mask | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const pieceRef = useRef<HTMLCanvasElement | null>(null);
  const previewRef = useRef<HTMLCanvasElement | null>(null);
  /** A small hover preview is painted here first, then stretched over the plate */
  const previewTintRef = useRef<HTMLCanvasElement | null>(null);
  const historyRef = useRef<{ past: Uint8Array[]; future: Uint8Array[] }>({ past: [], future: [] });
  const xfRef = useRef<ViewXf>({ scale: 1, x: 0, y: 0 });
  const dirtyRef = useRef(false);
  const pointerRef = useRef<{ x: number; y: number; inside: boolean }>({ x: 0, y: 0, inside: false });
  const spaceRef = useRef(false);
  const altRef = useRef(false);
  /** An open smart-select prompt: points/box, and the mask it builds on */
  const sessionRef = useRef<{ base: Uint8Array; points: [number, number][]; labels: number[]; box: [number, number, number, number] | null; mode: M.Mode } | null>(null);
  /**
   * A lasso in progress: the path laid so far, which points of it are anchors,
   * and the live stretch from the last anchor to the pointer. Magnetic lassos
   * carry the wire (shortest-path search) from their last anchor.
   */
  const lassoRef = useRef<{ points: [number, number][]; anchors: number[]; live: [number, number][]; wire: Wire | null } | null>(null);
  /** Object select's freeform region while dragging in lasso shape */
  const regionPathRef = useRef<[number, number][] | null>(null);
  const raf = useRef(0);

  const key = asset?.id ?? '';

  /* --------------------------------------------------------------- loading */

  useEffect(() => sam.subscribe(setSamStatus), []);

  useEffect(() => {
    if (!target) return;
    let live = true;
    setReady(false);
    (async () => {
      const a = await findAssetAsync(project, target.assetId);
      if (!a || !live) return;
      setAsset(a);
      const img = await loadImage(a.src);
      if (!live) return;
      imgRef.current = img;
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0);
      const rgba = ctx.getImageData(0, 0, c.width, c.height).data;
      plateAlphaRef.current = plateAlpha(rgba);
      // Lab is only for the wand and the edge-aware eraser, and on a big plate it's
      // hundreds of MB and a second or two: work it out the first time one asks
      let lab: Float32Array | null = null;
      pxRef.current = {
        rgba,
        w: c.width,
        h: c.height,
        get lab() {
          return (lab ??= M.toLab(rgba, c.width, c.height));
        },
      };
      const existing = target.cutoutId ? project.cutouts.find((x) => x.id === target.cutoutId) : null;
      maskRef.current = existing ? await decodeMask(existing, c.width, c.height) : M.emptyMask(c.width, c.height);
      setName(existing?.name ?? `${a.name} · piece ${project.cutouts.filter((x) => x.assetId === a.id).length + 1}`);
      setCutoutId(existing?.id ?? null);
      historyRef.current = { past: [], future: [] };
      overlayRef.current = document.createElement('canvas');
      pieceRef.current = document.createElement('canvas');
      previewRef.current = document.createElement('canvas');
      for (const cv of [overlayRef.current, pieceRef.current, previewRef.current]) {
        cv.width = c.width;
        cv.height = c.height;
      }
      refreshMask();
      fit();
      setReady(true);
      // Start the model on this plate straight away: by the time you've looked, it's ready
      sam.encode(a.id, img).catch((e) => toast.error(`Smart select unavailable: ${e.message}`));
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.assetId, target?.cutoutId]);

  /* ------------------------------------------------------------- rendering */

  /** Rebuilds the overlay and piece previews from the mask (optionally just a rectangle of it). */
  const refreshMask = useCallback((rect?: { x: number; y: number; w: number; h: number }) => {
    const mask = maskRef.current, px = pxRef.current, ov = overlayRef.current, pc = pieceRef.current;
    if (!mask || !px || !ov || !pc) return;
    const r = rect
      ? { x: Math.max(0, Math.floor(rect.x)), y: Math.max(0, Math.floor(rect.y)), w: 0, h: 0 }
      : { x: 0, y: 0, w: mask.w, h: mask.h };
    if (rect) {
      r.w = Math.min(mask.w - r.x, Math.ceil(rect.w) + 2);
      r.h = Math.min(mask.h - r.y, Math.ceil(rect.h) + 2);
      if (r.w <= 0 || r.h <= 0) return;
    }
    const octx = ov.getContext('2d')!;
    const pctx = pc.getContext('2d')!;
    const o = octx.createImageData(r.w, r.h);
    const p = pctx.createImageData(r.w, r.h);
    const clear = plateAlphaRef.current;
    for (let y = 0; y < r.h; y++) {
      for (let x = 0; x < r.w; x++) {
        const i = (y + r.y) * mask.w + (x + r.x);
        const pa = clear ? clear[i] : 255;
        const a = Math.min(mask.data[i], pa);
        const j = (y * r.w + x) * 4;
        // Overlay: the plate left behind goes dim and warm, the piece stays bright (and where the plate is see-through, there's nothing to dim)
        o.data[j] = 24;
        o.data[j + 1] = 14;
        o.data[j + 2] = 10;
        o.data[j + 3] = Math.round((255 - a) * 0.68 * (pa / 255));
        const k = i * 4;
        p.data[j] = px.rgba[k];
        p.data[j + 1] = px.rgba[k + 1];
        p.data[j + 2] = px.rgba[k + 2];
        p.data[j + 3] = a;
      }
    }
    octx.putImageData(o, r.x, r.y);
    pctx.putImageData(p, r.x, r.y);
    dirtyRef.current = true;
    draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Tints the plate with an alpha map. It may be smaller than the plate (a hover preview): it's stretched over it. */
  const setPreview = (alpha: Uint8Array | null, color = [255, 196, 120], strength = 0.42, w = maskRef.current?.w ?? 0, h = maskRef.current?.h ?? 0) => {
    const pv = previewRef.current, mask = maskRef.current;
    if (!pv || !mask) return;
    const ctx = pv.getContext('2d')!;
    ctx.clearRect(0, 0, pv.width, pv.height);
    if (!alpha) {
      draw();
      return;
    }
    const small = w !== pv.width || h !== pv.height;
    const tint = small ? (previewTintRef.current ??= document.createElement('canvas')) : pv;
    if (small && (tint.width !== w || tint.height !== h)) {
      tint.width = w;
      tint.height = h;
    }
    const tctx = tint.getContext('2d')!;
    const img = tctx.createImageData(w, h);
    for (let i = 0; i < alpha.length; i++) {
      const j = i * 4;
      img.data[j] = color[0];
      img.data[j + 1] = color[1];
      img.data[j + 2] = color[2];
      img.data[j + 3] = Math.round(alpha[i] * strength);
    }
    tctx.putImageData(img, 0, 0);
    if (small) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(tint, 0, 0, pv.width, pv.height);
    }
    draw();
  };

  const draw = useCallback(() => {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const cv = canvasRef.current, img = imgRef.current, vp = viewportRef.current;
      if (!cv || !img || !vp) return;
      const dpr = window.devicePixelRatio || 1;
      const W = vp.clientWidth, H = vp.clientHeight;
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
        cv.width = Math.round(W * dpr);
        cv.height = Math.round(H * dpr);
      }
      const ctx = cv.getContext('2d')!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const { scale, x, y } = xfRef.current;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      ctx.imageSmoothingEnabled = scale < 2;
      const viewMode = viewRef.current;
      if (viewMode === 'piece') {
        // Cutting mat under the piece so its edge reads
        ctx.fillStyle = '#e9e2d3';
        ctx.fillRect(0, 0, img.width, img.height);
        ctx.shadowColor = 'rgba(40,24,10,0.35)';
        ctx.shadowBlur = 0;
        ctx.shadowOffsetX = 3 / scale;
        ctx.shadowOffsetY = 4 / scale;
        if (pieceRef.current) ctx.drawImage(pieceRef.current, 0, 0);
        ctx.shadowColor = 'transparent';
      } else {
        ctx.drawImage(img, 0, 0);
        if (viewMode === 'overlay' && overlayRef.current) ctx.drawImage(overlayRef.current, 0, 0);
      }
      if (previewRef.current) ctx.drawImage(previewRef.current, 0, 0);
      // Lasso in progress
      const lasso = lassoRef.current;
      if (lasso && (lasso.points.length || lasso.live.length)) {
        // Dark under light, so the line reads on any plate
        const trace = (pts: [number, number][]) => {
          ctx.beginPath();
          pts.forEach(([px, py], i) => (i ? ctx.lineTo(px + 0.5, py + 0.5) : ctx.moveTo(px + 0.5, py + 0.5)));
        };
        ctx.lineJoin = 'round';
        trace(lasso.points);
        ctx.lineWidth = 3 / scale;
        ctx.strokeStyle = 'rgba(20,12,6,0.55)';
        ctx.stroke();
        ctx.lineWidth = 1.5 / scale;
        ctx.strokeStyle = '#ffd6a0';
        ctx.stroke();
        if (lasso.live.length) {
          trace(lasso.live);
          ctx.lineWidth = 3 / scale;
          ctx.strokeStyle = 'rgba(20,12,6,0.55)';
          ctx.stroke();
          ctx.lineWidth = 1.5 / scale;
          ctx.strokeStyle = '#7fd4a8';
          ctx.setLineDash([4 / scale, 3 / scale]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        for (const ai of lasso.anchors) {
          const p = lasso.points[ai];
          if (!p) continue;
          const r = (ai === 0 ? 4 : 2.5) / scale;
          ctx.fillStyle = '#141312';
          ctx.fillRect(p[0] + 0.5 - r - 1 / scale, p[1] + 0.5 - r - 1 / scale, 2 * r + 2 / scale, 2 * r + 2 / scale);
          ctx.fillStyle = ai === 0 ? '#7fd4a8' : '#ffd6a0';
          ctx.fillRect(p[0] + 0.5 - r, p[1] + 0.5 - r, 2 * r, 2 * r);
        }
      }
      // Object select's freeform region
      const region = regionPathRef.current;
      if (region && region.length > 1) {
        ctx.beginPath();
        region.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
        ctx.closePath();
        ctx.fillStyle = 'rgba(255,214,160,0.08)';
        ctx.fill();
        ctx.lineWidth = 1.5 / scale;
        ctx.setLineDash([4 / scale, 3 / scale]);
        ctx.strokeStyle = '#ffd6a0';
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // Smart-select prompts
      const sess = sessionRef.current;
      if (sess && toolRef.current === 'smart') {
        sess.points.forEach(([px, py], i) => {
          ctx.beginPath();
          ctx.arc(px, py, 5 / scale, 0, Math.PI * 2);
          ctx.fillStyle = sess.labels[i] ? '#7fd4a8' : '#f07a6a';
          ctx.fill();
          ctx.lineWidth = 1.5 / scale;
          ctx.strokeStyle = '#141312';
          ctx.stroke();
        });
        if (sess.box) {
          const [x0, y0, x1, y1] = sess.box;
          ctx.lineWidth = 1.5 / scale;
          ctx.strokeStyle = '#7fd4a8';
          ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
        }
      }
      const drag = boxDragRef.current;
      if (drag) {
        ctx.fillStyle = 'rgba(255,214,160,0.08)';
        ctx.fillRect(drag.x0, drag.y0, drag.x1 - drag.x0, drag.y1 - drag.y0);
        ctx.lineWidth = 1.5 / scale;
        ctx.setLineDash([4 / scale, 3 / scale]);
        ctx.strokeStyle = '#ffd6a0';
        ctx.strokeRect(drag.x0, drag.y0, drag.x1 - drag.x0, drag.y1 - drag.y0);
        ctx.setLineDash([]);
      }
      ctx.restore();
      // Brush cursor
      const t = toolRef.current;
      const pt = pointerRef.current;
      if (t === 'lasso' && lassoOptsRef.current.magnetic && pt.inside && !spaceRef.current) {
        // The magnetic lasso's reach: edges inside this ring pull the line
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, lassoOptsRef.current.width, 0, Math.PI * 2);
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if ((t === 'brush' || t === 'eraser') && pt.inside && !spaceRef.current) {
        const r = (brushRef.current.size / 2) * scale;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(1, r - 1), 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.stroke();
        if (brushRef.current.hardness < 0.95) {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, r * brushRef.current.hardness, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(255,255,255,0.35)';
          ctx.stroke();
        }
      }
    });
  }, []);

  // Refs mirror state the draw loop and handlers read
  const toolRef = useRef(tool);
  const viewRef = useRef(view);
  const brushRef = useRef(brush);
  const modeRef = useRef(mode);
  const boxDragRef = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  useEffect(() => {
    toolRef.current = tool;
    viewRef.current = view;
    brushRef.current = brush;
    modeRef.current = mode;
    draw();
  }, [tool, view, brush, mode, draw]);

  // The lasso's edge map takes a moment on a big plate: build it as soon as the lasso is picked
  useEffect(() => {
    if (tool !== 'lasso' || !ready || !pxRef.current) return;
    const px = pxRef.current;
    const t = setTimeout(() => edgeMap(px), 30);
    return () => clearTimeout(t);
  }, [tool, ready]);

  const fit = useCallback(() => {
    const vp = viewportRef.current, img = imgRef.current;
    if (!vp || !img) return;
    const pad = 48;
    const scale = Math.min((vp.clientWidth - pad * 2) / img.width, (vp.clientHeight - pad * 2) / img.height);
    xfRef.current = { scale, x: (vp.clientWidth - img.width * scale) / 2, y: (vp.clientHeight - img.height * scale) / 2 };
    draw();
  }, [draw]);

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(vp);
    return () => ro.disconnect();
  }, [draw]);

  /* --------------------------------------------------------------- history */

  const snapshot = () => {
    const m = maskRef.current;
    if (!m) return;
    const h = historyRef.current;
    h.past.push(m.data.slice());
    if (h.past.length > 40) h.past.shift();
    h.future = [];
    rerender();
  };

  const setMask = (data: Uint8Array, record = true) => {
    const m = maskRef.current;
    if (!m) return;
    if (record) snapshot();
    m.data = data;
    refreshMask();
  };

  const undo = () => {
    const m = maskRef.current, h = historyRef.current;
    const prev = h.past.pop();
    if (!m || !prev) return;
    h.future.push(m.data);
    m.data = prev;
    sessionRef.current = null;
    refreshMask();
    rerender();
  };
  const redo = () => {
    const m = maskRef.current, h = historyRef.current;
    const next = h.future.pop();
    if (!m || !next) return;
    h.past.push(m.data);
    m.data = next;
    refreshMask();
    rerender();
  };

  /* ------------------------------------------------------------ coordinates */

  const toImage = (clientX: number, clientY: number): [number, number] => {
    const r = viewportRef.current!.getBoundingClientRect();
    const { scale, x, y } = xfRef.current;
    return [(clientX - r.left - x) / scale, (clientY - r.top - y) / scale];
  };

  const effectiveMode = (e: { altKey: boolean; shiftKey: boolean }): M.Mode => (e.altKey ? 'subtract' : modeRef.current);

  /* ---------------------------------------------------------- object select */

  const runSession = async () => {
    const sess = sessionRef.current, m = maskRef.current;
    if (!sess || !m || !key) return;
    const res = await sam.decode(key, sess.points, sess.labels, sess.box);
    if (!res || sessionRef.current !== sess) return;
    const prev = m.data;
    m.data = M.combine(sess.base, res.alpha, sess.mode);
    refreshChanged(prev, m.data);
  };

  /** Redraws only the part of the mask that changed: on a big plate a full redraw is ~100 MB of pixels. */
  const refreshChanged = (prev: Uint8Array, next: Uint8Array) => {
    const r = M.diffRect(prev, next, maskRef.current!.w);
    if (r) refreshMask(r);
  };

  const hover = async (ix: number, iy: number) => {
    if (!key || !sam.isReady(key) || busyRef.current) return;
    if (ix < 0 || iy < 0 || ix >= (maskRef.current?.w ?? 0) || iy >= (maskRef.current?.h ?? 0)) {
      sam.cancelHover();
      setPreview(null);
      return;
    }
    const res = await sam.hover(key, ix, iy);
    // Stale by the time it came back: the pointer left, a drag began, or the tool changed
    if (!res || toolRef.current !== 'smart' || downRef.current || !pointerRef.current.inside || busyRef.current) return;
    setPreview(res.alpha, altRef.current ? [240, 122, 106] : [255, 196, 120], 0.38, res.w, res.h);
  };

  /** Takes every object inside a dragged box or freeform region. */
  const takeRegion = async (polygon: [number, number][], md: M.Mode) => {
    const m = maskRef.current;
    if (!m || !key) return;
    sessionRef.current = null;
    busyRef.current = true;
    setBusy('Finding the objects in your drag…');
    setPreview(null);
    const base = m.data.slice();
    const res = await sam.region(key, polygon);
    busyRef.current = false;
    setBusy(null);
    if (!res) {
      toast('Nothing found there', { description: 'Drag a little wider round the things you want.' });
      return;
    }
    snapshot();
    const prev = m.data;
    m.data = M.combine(base, res.alpha, md);
    refreshChanged(prev, m.data);
    if (res.found === 0) toast('No separate objects found', { description: 'Took the closest thing to your drag instead. Click objects one at a time for more control.' });
    else toast(`${res.found} ${res.found === 1 ? 'object' : 'objects'} ${md === 'subtract' ? 'cut away' : 'selected'}`);
  };

  /* ---------------------------------------------------------------- lasso */

  /** Image px for a distance on screen */
  const imgPx = (screen: number) => screen / xfRef.current.scale;

  const wireFrom = (p: [number, number]) => {
    const px = pxRef.current!;
    const reach = Math.max(200, Math.min(480, imgPx(lassoOptsRef.current.frequency) * 3));
    return new Wire(px, p, reach);
  };

  const startLasso = (ix: number, iy: number) => {
    const px = pxRef.current;
    if (!px) return;
    const magnetic = lassoOptsRef.current.magnetic;
    const p = magnetic ? snapToEdge(px, ix, iy, imgPx(lassoOptsRef.current.width)) : ([ix, iy] as [number, number]);
    const start: [number, number] = magnetic ? [Math.round(p[0]), Math.round(p[1])] : p;
    lassoRef.current = { points: [start], anchors: [0], live: [], wire: magnetic ? wireFrom(start) : null };
  };

  /** Lays the live stretch down and drops an anchor at its end. */
  const pinLive = (upTo?: number) => {
    const l = lassoRef.current;
    if (!l || !l.live.length) return;
    const n = upTo ?? l.live.length - 1;
    l.points.push(...l.live.slice(1, n + 1));
    l.anchors.push(l.points.length - 1);
    const end = l.points[l.points.length - 1];
    l.live = [];
    if (l.wire) l.wire = wireFrom(end);
  };

  /** Magnetic tracking: the wire from the last anchor to the strongest edge near the pointer, anchoring itself as it goes. */
  const trackMagnetic = (ix: number, iy: number) => {
    const l = lassoRef.current, px = pxRef.current;
    if (!l || !l.wire || !px) return;
    const target = snapToEdge(px, ix, iy, imgPx(lassoOptsRef.current.width));
    // Left the anchor's search window: pin what we have and carry on from there
    if (!l.wire.contains(target[0], target[1]) && l.live.length > 1) pinLive();
    l.live = l.wire.pathTo(target[0], target[1]);
    // Path "cools" behind the pointer: once the live stretch is long, the part well behind it is settled, so pin it
    const freq = Math.max(8, imgPx(lassoOptsRef.current.frequency));
    for (let guard = 0; guard < 8 && pathLength(l.live) > freq; guard++) {
      let acc = 0, k = 0;
      for (k = 1; k < l.live.length; k++) {
        acc += Math.hypot(l.live[k][0] - l.live[k - 1][0], l.live[k][1] - l.live[k - 1][1]);
        if (acc >= freq * 0.6) break;
      }
      pinLive(Math.min(k, l.live.length - 1));
      l.live = l.wire!.pathTo(target[0], target[1]);
    }
  };

  /** ⌫: takes the last anchor (and the path to it) back. */
  const unpinLasso = () => {
    const l = lassoRef.current;
    if (!l) return;
    if (l.anchors.length <= 1) {
      lassoRef.current = null;
      draw();
      return;
    }
    l.anchors.pop();
    const keep = l.anchors[l.anchors.length - 1];
    l.points.length = keep + 1;
    l.live = [];
    if (l.wire) l.wire = wireFrom(l.points[keep]);
    const pt = pointerRef.current;
    if (pt.inside && l.wire) {
      const [ix, iy] = toImage(pt.x + viewportRef.current!.getBoundingClientRect().left, pt.y + viewportRef.current!.getBoundingClientRect().top);
      trackMagnetic(ix, iy);
    }
    draw();
  };

  const nearLassoStart = (ix: number, iy: number) => {
    const l = lassoRef.current;
    if (!l || l.points.length + l.live.length < 4) return false;
    const [sx, sy] = l.points[0];
    return Math.hypot(sx - ix, sy - iy) * xfRef.current.scale < 10;
  };

  /* ---------------------------------------------------------------- brush */

  const strokeRef = useRef<{ last: [number, number]; ref: [number, number, number] | null; erase: boolean } | null>(null);

  const stamp = (cx: number, cy: number) => {
    const m = maskRef.current, px = pxRef.current, st = strokeRef.current;
    if (!m || !px || !st) return null;
    const { size, hardness, edgeAware, tol } = brushRef.current;
    const r = size / 2;
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(m.w - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(m.h - 1, Math.ceil(cy + r));
    const inner = r * hardness;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d > r) continue;
        let a = d <= inner ? 1 : 1 - (d - inner) / Math.max(1e-3, r - inner);
        const i = y * m.w + x;
        if (edgeAware && st.ref) {
          const j = i * 3;
          const de = Math.hypot(px.lab[j] - st.ref[0], px.lab[j + 1] - st.ref[1], px.lab[j + 2] - st.ref[2]);
          a *= de <= tol ? 1 : Math.max(0, 1 - (de - tol) / 6);
        }
        if (a <= 0) continue;
        const v = m.data[i];
        m.data[i] = st.erase ? Math.round(v * (1 - a)) : Math.max(v, Math.round(a * 255));
      }
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  };

  const strokeTo = (x: number, y: number) => {
    const st = strokeRef.current;
    if (!st) return;
    const [lx, ly] = st.last;
    const dist = Math.hypot(x - lx, y - ly);
    const step = Math.max(1, brushRef.current.size * 0.2);
    const n = Math.max(1, Math.ceil(dist / step));
    let rect: { x: number; y: number; w: number; h: number } | null = null;
    for (let i = 1; i <= n; i++) {
      const r = stamp(lx + ((x - lx) * i) / n, ly + ((y - ly) * i) / n);
      if (r) rect = rect ? union(rect, r) : r;
    }
    st.last = [x, y];
    if (rect) refreshMask(rect);
  };

  /* -------------------------------------------------------------- pointer */

  const panRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const wandRef = useRef<{ x: number; y: number; cx: number; base: Uint8Array; mode: M.Mode; tol: number } | null>(null);
  const downRef = useRef<{ x: number; y: number; ix: number; iy: number; moved: boolean; shift: boolean; alt: boolean } | null>(null);
  const busyRef = useRef(false);

  const onPointerDown = (e: React.PointerEvent) => {
    if (!ready) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    const [ix, iy] = toImage(e.clientX, e.clientY);
    if (tool === 'hand' || spaceRef.current || e.button === 1) {
      panRef.current = { x: e.clientX, y: e.clientY, ox: xfRef.current.x, oy: xfRef.current.y };
      return;
    }
    downRef.current = { x: e.clientX, y: e.clientY, ix, iy, moved: false, shift: e.shiftKey, alt: e.altKey };
    const m = maskRef.current!, px = pxRef.current!;
    if (tool === 'brush' || tool === 'eraser') {
      snapshot();
      const erase = (tool === 'eraser') !== e.altKey;
      strokeRef.current = { last: [ix, iy], ref: brush.edgeAware ? M.sampleLab(px, ix, iy, 2) : null, erase };
      const r = stamp(ix, iy);
      if (r) refreshMask(r);
    } else if (tool === 'wand') {
      const md = effectiveMode(e);
      wandRef.current = { x: ix, y: iy, cx: e.clientX, base: m.data.slice(), mode: md, tol: wandOpts.tol };
      snapshot();
      m.data = M.combine(wandRef.current.base, M.wand(px, ix, iy, wandOpts.tol, wandOpts.contiguous), md);
      refreshMask();
    } else if (tool === 'lasso') {
      const l = lassoRef.current;
      if (!l) {
        startLasso(ix, iy);
      } else if (nearLassoStart(ix, iy)) {
        finishLasso(e);
      } else if (l.wire) {
        // Magnetic: a click pins the line where it is
        trackMagnetic(ix, iy);
        pinLive();
      } else {
        // Polygon: a straight side to here
        l.points.push([ix, iy]);
        l.anchors.push(l.points.length - 1);
        l.live = [];
      }
      draw();
    } else if (tool === 'smart') {
      boxDragRef.current = null;
      sam.cancelHover();
      setPreview(null);
      if (objShape === 'lasso') regionPathRef.current = [[ix, iy]];
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const vp = viewportRef.current!.getBoundingClientRect();
    pointerRef.current = { x: e.clientX - vp.left, y: e.clientY - vp.top, inside: true };
    altRef.current = e.altKey;
    const [ix, iy] = toImage(e.clientX, e.clientY);
    if (panRef.current) {
      const p = panRef.current;
      xfRef.current = { ...xfRef.current, x: p.ox + e.clientX - p.x, y: p.oy + e.clientY - p.y };
      draw();
      return;
    }
    const down = downRef.current;
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) down.moved = true;
    if (tool === 'brush' || tool === 'eraser') {
      if (strokeRef.current) strokeTo(ix, iy);
      else draw();
    } else if (tool === 'wand' && wandRef.current) {
      const w = wandRef.current;
      const tol = Math.max(1, Math.min(80, w.tol + (e.clientX - w.cx) * 0.15));
      setWandOpts((o) => ({ ...o, tol: Math.round(tol) }));
      cancelAnimationFrame(wandRaf.current);
      wandRaf.current = requestAnimationFrame(() => {
        const m = maskRef.current, px = pxRef.current;
        if (!m || !px || !wandRef.current) return;
        m.data = M.combine(w.base, M.wand(px, w.x, w.y, tol, wandOptsRef.current.contiguous), w.mode);
        refreshMask();
      });
    } else if (tool === 'lasso') {
      const l = lassoRef.current;
      if (l?.wire) {
        // Magnetic follows the pointer whether the button is down or not
        trackMagnetic(ix, iy);
      } else if (l && down?.moved) {
        // Freehand
        const last = l.points[l.points.length - 1];
        if (Math.hypot(last[0] - ix, last[1] - iy) > 1.5 / xfRef.current.scale) l.points.push([ix, iy]);
        l.live = [];
      } else if (l && !down) {
        l.live = [l.points[l.points.length - 1], [ix, iy]];
      }
      draw();
    } else if (tool === 'smart') {
      if (down && down.moved) {
        if (objShape === 'lasso' && regionPathRef.current) {
          const r = regionPathRef.current;
          const last = r[r.length - 1];
          if (Math.hypot(last[0] - ix, last[1] - iy) > 2 / xfRef.current.scale) r.push([ix, iy]);
        } else {
          boxDragRef.current = { x0: Math.min(down.ix, ix), y0: Math.min(down.iy, iy), x1: Math.max(down.ix, ix), y1: Math.max(down.iy, iy) };
        }
        draw();
      } else if (!down && !e.shiftKey) {
        hover(ix, iy);
      }
    }
  };

  const wandRaf = useRef(0);
  const wandOptsRef = useRef(wandOpts);
  const lassoOptsRef = useRef(lassoOpts);
  useEffect(() => {
    wandOptsRef.current = wandOpts;
    lassoOptsRef.current = lassoOpts;
  }, [wandOpts, lassoOpts]);

  const onPointerUp = async (e: React.PointerEvent) => {
    const down = downRef.current;
    downRef.current = null;
    if (panRef.current) {
      panRef.current = null;
      return;
    }
    const [ix, iy] = toImage(e.clientX, e.clientY);
    if (tool === 'brush' || tool === 'eraser') {
      strokeRef.current = null;
    } else if (tool === 'wand') {
      wandRef.current = null;
    } else if (tool === 'lasso' && lassoRef.current && down?.moved) {
      // Freehand closes when you let go; magnetic carries on unless you let go on the start
      if (!lassoRef.current.wire || nearLassoStart(ix, iy)) finishLasso(e);
    } else if (tool === 'smart' && down) {
      const m = maskRef.current;
      const box = boxDragRef.current, path = regionPathRef.current;
      boxDragRef.current = null;
      regionPathRef.current = null;
      draw();
      if (!m || busyRef.current) return;
      if (!sam.isReady(key)) {
        toast('Object select is still waking up', { description: sam.device === 'webgpu' ? 'The model loads once, then each plate takes a second or two.' : 'Running on the CPU here: each plate takes about ten seconds to read.' });
        return;
      }
      const md = effectiveMode({ altKey: down.alt, shiftKey: down.shift });
      if (down.moved && objShape === 'lasso' && path && path.length > 2) {
        await takeRegion(path, md);
      } else if (down.moved && box && box.x1 - box.x0 > 3 && box.y1 - box.y0 > 3) {
        await takeRegion(
          [
            [box.x0, box.y0],
            [box.x1, box.y0],
            [box.x1, box.y1],
            [box.x0, box.y1],
          ],
          md,
        );
      } else if (down.shift && sessionRef.current) {
        // Refine the object you just took: ⇧ adds a point to it, ⇧⌥ marks a part to leave out
        setPreview(null);
        sessionRef.current.points.push([ix, iy]);
        sessionRef.current.labels.push(down.alt ? 0 : 1);
        await runSession();
      } else {
        setPreview(null);
        snapshot();
        sessionRef.current = { base: m.data.slice(), points: [[ix, iy]], labels: [1], box: null, mode: md };
        await runSession();
      }
      draw();
    }
  };

  const finishLasso = (e?: { altKey: boolean; shiftKey: boolean }) => {
    const l = lassoRef.current, m = maskRef.current;
    lassoRef.current = null;
    if (!l || !m) {
      draw();
      return;
    }
    // Magnetic: the last stretch clings to the edge back to where you started
    let pts = [...l.points, ...l.live.slice(1)];
    if (l.wire && pts.length > 2) {
      const [sx, sy] = l.points[0];
      const end = pts[pts.length - 1];
      const back = new Wire(pxRef.current!, end, Math.max(200, Math.ceil(Math.hypot(end[0] - sx, end[1] - sy)) + 40));
      if (back.contains(sx, sy)) pts = [...pts, ...back.pathTo(sx, sy).slice(1)];
    }
    if (pts.length < 3) {
      draw();
      return;
    }
    snapshot();
    // Wire paths run through pixel centres
    const poly = M.polygon(l.wire ? pts.map(([x, y]) => [x + 0.5, y + 0.5] as [number, number]) : pts, m.w, m.h);
    m.data = M.combine(m.data, poly, e ? effectiveMode(e) : modeRef.current);
    refreshMask();
  };

  const onWheel = (e: React.WheelEvent) => {
    const vp = viewportRef.current!.getBoundingClientRect();
    const xf = xfRef.current;
    if (e.ctrlKey || e.metaKey) {
      const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0025));
      const scale = Math.min(16, Math.max(0.05, xf.scale * k));
      const mx = e.clientX - vp.left, my = e.clientY - vp.top;
      xfRef.current = { scale, x: mx - ((mx - xf.x) * scale) / xf.scale, y: my - ((my - xf.y) * scale) / xf.scale };
    } else {
      xfRef.current = { ...xf, x: xf.x - e.deltaX, y: xf.y - e.deltaY };
    }
    draw();
  };

  // Wheel needs to be non-passive to stop the page zooming
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const stop = (e: WheelEvent) => e.preventDefault();
    vp.addEventListener('wheel', stop, { passive: false });
    return () => vp.removeEventListener('wheel', stop);
  }, []);

  /* --------------------------------------------------------------- actions */

  const act = (fn: (m: Mask, px: M.Pixels) => Uint8Array) => {
    const m = maskRef.current, px = pxRef.current;
    if (!m || !px) return;
    sessionRef.current = null;
    setMask(fn(m, px));
  };

  const save = async (place: boolean) => {
    if (!maskRef.current || !asset) return;
    // Only what the plate actually shows: its see-through parts never join a piece, so its box hugs the art
    const m = withinPlate(maskRef.current, plateAlphaRef.current);
    const bbox = maskBounds(m, 2);
    if (!bbox) {
      toast('Nothing is cut yet', { description: 'Select part of the plate first: try Smart select, or Knock out paper.' });
      return;
    }
    const mask = encodeMask(m, bbox);
    const existing = cutoutId ? project.cutouts.find((c) => c.id === cutoutId) : null;
    const cutout: Cutout = existing
      ? { ...existing, name, bbox, mask, rev: existing.rev + 1 }
      : { id: uid('c_'), name, assetId: asset.id, bbox, mask, rev: 1, createdAt: Date.now() };
    const centre = (b: { x: number; y: number; w: number; h: number }) => [b.x + b.w / 2, b.y + b.h / 2];
    const [nx, ny] = centre(bbox);
    const recut = <L extends Layer>(l: L): L => {
      // Layers already showing this piece: the new cut's box may have moved
      if (existing && l.source.kind === 'cutout' && l.source.id === existing.id) {
        const [ox, oy] = centre(existing.bbox);
        return reanchor(l, nx - ox, ny - oy);
      }
      // The layer the table was opened from, still showing the whole plate: it becomes the piece
      if (l.id === target?.layerId && l.source.kind === 'asset' && l.source.id === asset.id) {
        const moved = reanchor(l, nx - m.w / 2, ny - m.h / 2);
        return { ...moved, source: { kind: 'cutout', id: cutout.id }, name: l.name === asset.name ? name : l.name };
      }
      return l;
    };
    const recutKit = (k: WindowKit | undefined) => k && { ...k, templates: k.templates.map((t) => ({ ...t, layers: t.layers.map(recut) })) };
    edit((p) => ({
      ...p,
      cutouts: existing ? p.cutouts.map((c) => (c.id === cutout.id ? cutout : c)) : [...p.cutouts, cutout],
      layers: p.layers.map(recut),
      // The genre windows' and archetype scenes' layers use the book's pieces too
      windows: recutKit(p.windows),
      archetypes: recutKit(p.archetypes),
    }));
    setCutoutId(cutout.id);
    historyRef.current.past = [];
    rerender();
    const kitLayers = (k: WindowKit | undefined) => k?.templates.flatMap((t) => t.layers) ?? [];
    const swapped =
      !!target?.layerId &&
      [...project.layers, ...kitLayers(project.windows), ...kitLayers(project.archetypes)].some((l) => l.id === target.layerId && l.source.kind === 'asset');
    toast.success(existing ? 'Piece updated' : 'Piece saved', {
      description: swapped ? 'The layer now shows the cut piece.' : existing ? 'Every layer using it has been re-cut.' : 'Find it under Library → Pieces.',
    });
    if (place) {
      window.dispatchEvent(new CustomEvent('diorama:place-cutout', { detail: { cutoutId: cutout.id } }));
      close();
    } else if (target?.layerId) {
      close();
    }
  };

  const newPiece = () => {
    if (historyRef.current.past.length && !window.confirm('Start a new piece? Unsaved changes to this one will be lost.')) return;
    const m = maskRef.current;
    if (!m || !asset) return;
    m.data = new Uint8Array(m.w * m.h);
    sessionRef.current = null;
    historyRef.current = { past: [], future: [] };
    setCutoutId(null);
    setName(`${asset.name} · piece ${project.cutouts.filter((x) => x.assetId === asset.id).length + 1}`);
    refreshMask();
  };

  const openPiece = async (c: Cutout) => {
    if (historyRef.current.past.length && !window.confirm('Open another piece? Unsaved changes to this one will be lost.')) return;
    const px = pxRef.current;
    if (!px) return;
    maskRef.current = await decodeMask(c, px.w, px.h);
    sessionRef.current = null;
    historyRef.current = { past: [], future: [] };
    setCutoutId(c.id);
    setName(c.name);
    refreshMask();
  };

  /* ------------------------------------------------------------- keyboard */

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select')) return;
      const mod = e.metaKey || e.ctrlKey;
      altRef.current = e.altKey;
      if (e.code === 'Space') {
        spaceRef.current = true;
        e.preventDefault();
        return;
      }
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        act((m) => new Uint8Array(m.w * m.h).fill(255));
        return;
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        act((m) => new Uint8Array(m.w * m.h));
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        act((m) => M.invert(m.data));
        return;
      }
      if (mod && e.key === 'Enter') {
        e.preventDefault();
        save(true);
        return;
      }
      if (mod && e.key === '0') {
        e.preventDefault();
        fit();
        return;
      }
      if (mod) return;
      if (e.key === 'Escape') {
        if (lassoRef.current) {
          lassoRef.current = null;
          draw();
        } else if (sessionRef.current) {
          sessionRef.current = null;
          draw();
        } else close();
        return;
      }
      if ((e.key === 'Backspace' || e.key === 'Delete') && lassoRef.current) {
        e.preventDefault();
        unpinLasso();
        return;
      }
      if (e.key === 'Enter') {
        if (lassoRef.current) finishLasso();
        else save(false);
        return;
      }
      const t = TOOLS.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
      if (t) {
        setTool(t.id);
        sessionRef.current = null;
        lassoRef.current = null;
        setPreview(null);
        return;
      }
      if (e.key === 'x') setTool((t) => (t === 'brush' ? 'eraser' : t === 'eraser' ? 'brush' : t));
      if (e.key === '[') setBrush((b) => ({ ...b, size: Math.max(2, Math.round(b.size / 1.2)) }));
      if (e.key === ']') setBrush((b) => ({ ...b, size: Math.min(600, Math.round(b.size * 1.2)) }));
      if (e.key === 'q') setView((v) => (v === 'overlay' ? 'piece' : v === 'piece' ? 'plate' : 'overlay'));
      if (e.key === 'f') fit();
    };
    const up = (e: KeyboardEvent) => {
      altRef.current = e.altKey;
      if (e.code === 'Space') spaceRef.current = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  });

  /* ------------------------------------------------------------------- UI */

  const pieces = useMemo(() => project.cutouts.filter((c) => c.assetId === asset?.id), [project.cutouts, asset?.id]);
  const coverage = useMemo(() => {
    const m = maskRef.current;
    if (!m) return 0;
    // Of what the plate shows: its see-through parts don't count either way
    const clear = plateAlphaRef.current;
    let n = 0, of = 0;
    for (let i = 0; i < m.data.length; i += 7) {
      if (clear && clear[i] <= 127) continue;
      of++;
      if (m.data[i] > 127) n++;
    }
    return of ? n / of : 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyRef.current.past.length, cutoutId, ready]);
  const hint = TOOLS.find((t) => t.id === tool)!.hint;
  const cursor = busy ? 'progress' : tool === 'hand' ? 'grab' : tool === 'brush' || tool === 'eraser' ? 'none' : 'crosshair';

  if (!target) return null;

  return (
    <div className={s.cut} role="dialog" aria-label="Cutting table">
      <header className={s.cutBar}>
        <Scissors size={15} className={s.cutMark} />
        <span className={s.cutTitle}>Cutting table</span>
        <span className={s.faint}>{asset?.name}</span>
        <input className={s.cutName} value={name} onChange={(e) => setName(e.target.value)} aria-label="Piece name" />
        <div className={s.spacer} />
        <div className={s.seg} role="radiogroup" aria-label="View">
          {(['overlay', 'piece', 'plate'] as ViewMode[]).map((v) => (
            <button key={v} className={s.segItem} data-on={view === v} onClick={() => setView(v)} title="Q cycles">
              {v === 'overlay' ? 'Overlay' : v === 'piece' ? 'Piece' : 'Plate'}
            </button>
          ))}
        </div>
        <button className={s.iconBtn} onClick={undo} disabled={!historyRef.current.past.length} title="Undo ⌘Z">
          <Undo2 size={15} />
        </button>
        <button className={s.iconBtn} onClick={redo} disabled={!historyRef.current.future.length} title="Redo ⇧⌘Z">
          <Redo2 size={15} />
        </button>
        <div className={s.divider} />
        <button className={s.btn} onClick={close} title="Esc">
          <X size={14} /> Close
        </button>
        <button className={s.btn} onClick={() => save(false)} title="↵">
          <Check size={14} /> {cutoutId ? 'Update piece' : 'Save piece'}
        </button>
        <button className={s.btnPrimary} onClick={() => save(true)} title="⌘↵">
          Save &amp; place
        </button>
      </header>

      <nav className={s.toolRail} aria-label="Cutting tools">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            className={s.tool}
            data-on={tool === t.id}
            onClick={() => {
              setTool(t.id);
              sessionRef.current = null;
              lassoRef.current = null;
              setPreview(null);
            }}
            title={`${t.label} (${t.key})`}
            aria-label={t.label}
          >
            <t.icon size={17} strokeWidth={1.7} />
            <kbd>{t.key}</kbd>
          </button>
        ))}
      </nav>

      <div
        ref={viewportRef}
        className={s.cutViewport}
        style={{ cursor: spaceRef.current ? 'grab' : cursor }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => {
          pointerRef.current.inside = false;
          sam.cancelHover();
          if (toolRef.current === 'smart') setPreview(null);
          draw();
        }}
        onDoubleClick={() => tool === 'lasso' && finishLasso()}
        onWheel={onWheel}
      >
        <canvas ref={canvasRef} className={s.cutCanvas} />
        {!ready && <div className={s.cutLoading}>Laying the plate on the table…</div>}
      </div>

      <aside className={s.cutPanel}>
        <section className={s.section}>
          <h3 className={s.sectionTitle}>{TOOLS.find((t) => t.id === tool)!.label}</h3>
          {(tool === 'smart' || tool === 'wand' || tool === 'lasso') && (
            <div className={s.seg} role="radiogroup" aria-label="Selection mode">
              {MODES.map((m) => (
                <button key={m.id} className={s.segItem} data-on={mode === m.id} onClick={() => setMode(m.id)}>
                  {m.label}
                </button>
              ))}
            </div>
          )}
          {tool === 'smart' && (
            <>
              <div className={s.seg} role="radiogroup" aria-label="Drag shape">
                <button className={s.segItem} data-on={objShape === 'box'} onClick={() => setObjShape('box')} title="Drag a rectangle round the objects">
                  Box
                </button>
                <button className={s.segItem} data-on={objShape === 'lasso'} onClick={() => setObjShape('lasso')} title="Draw loosely round the objects">
                  Lasso
                </button>
              </div>
              <SamBadge status={samStatus} busy={busy} />
            </>
          )}
          {tool === 'wand' && (
            <>
              <Slider label="Tolerance" value={wandOpts.tol} min={1} max={80} onChange={(v) => setWandOpts((o) => ({ ...o, tol: v }))} />
              <Toggle label="Contiguous" value={wandOpts.contiguous} onChange={(v) => setWandOpts((o) => ({ ...o, contiguous: v }))} />
            </>
          )}
          {tool === 'lasso' && (
            <>
              <Toggle label="Magnetic (clings to edges)" value={lassoOpts.magnetic} onChange={(v) => setLassoOpts((o) => ({ ...o, magnetic: v }))} />
              {lassoOpts.magnetic && (
                <>
                  <Slider label="Width" value={lassoOpts.width} min={4} max={40} unit="px" onChange={(v) => setLassoOpts((o) => ({ ...o, width: v }))} />
                  <Slider label="Anchor every" value={lassoOpts.frequency} min={20} max={200} unit="px" onChange={(v) => setLassoOpts((o) => ({ ...o, frequency: v }))} />
                </>
              )}
            </>
          )}
          {(tool === 'brush' || tool === 'eraser') && (
            <>
              <Slider label="Size" value={brush.size} min={2} max={600} onChange={(v) => setBrush((b) => ({ ...b, size: v }))} />
              <Slider label="Hardness" value={Math.round(brush.hardness * 100)} min={0} max={100} unit="%" onChange={(v) => setBrush((b) => ({ ...b, hardness: v / 100 }))} />
              <Toggle label="Edge-aware (one colour only)" value={brush.edgeAware} onChange={(v) => setBrush((b) => ({ ...b, edgeAware: v }))} />
              {brush.edgeAware && <Slider label="Colour range" value={brush.tol} min={2} max={60} onChange={(v) => setBrush((b) => ({ ...b, tol: v }))} />}
            </>
          )}
          <p className={s.hint}>{hint}</p>
        </section>

        <section className={s.section}>
          <h3 className={s.sectionTitle}>Quick cuts</h3>
          <div className={s.row}>
            <button className={s.btnWide} onClick={() => act((_, px) => M.knockOutPaper(px, paperTol))} title="Lift the illustration off its page">
              Knock out paper
            </button>
          </div>
          <Slider label="Paper range" value={paperTol} min={2} max={40} onChange={setPaperTol} />
          <div className={s.row}>
            <button
              className={s.btnWide}
              onClick={() => act((m, px) => (m.data.some((v) => v > 0) ? M.combine(m.data, M.inkOnly(px, paperTol), 'intersect') : M.inkOnly(px, paperTol)))}
              title="Keep only the printed ink: the paper turns see-through. Works inside the current selection, or the whole plate when nothing is selected."
            >
              Ink only
            </button>
          </div>
          <div className={s.grid3}>
            <button className={s.btn} onClick={() => act((m) => new Uint8Array(m.w * m.h).fill(255))} title="⌘A">
              All
            </button>
            <button className={s.btn} onClick={() => act((m) => new Uint8Array(m.w * m.h))} title="⌘D">
              None
            </button>
            <button className={s.btn} onClick={() => act((m) => M.invert(m.data))} title="⇧⌘I">
              Invert
            </button>
          </div>
        </section>

        <section className={s.section}>
          <h3 className={s.sectionTitle}>Refine edge</h3>
          <div className={s.grid3}>
            <button className={s.btn} onClick={() => act((m) => M.grow(m.data, m.w, m.h, -2))}>
              Shrink
            </button>
            <button className={s.btn} onClick={() => act((m) => M.grow(m.data, m.w, m.h, 2))}>
              Grow
            </button>
            <button className={s.btn} onClick={() => act((m) => M.feather(m.data, m.w, m.h, 2))}>
              Soften
            </button>
          </div>
          <div className={s.grid2}>
            <button className={s.btn} onClick={() => act((m) => M.clean(m.data, m.w, m.h, Math.round((m.w * m.h) / 4000), 0))} title="Drop stray islands">
              Remove specks
            </button>
            <button className={s.btn} onClick={() => act((m) => M.clean(m.data, m.w, m.h, 0, Math.round((m.w * m.h) / 300)))} title="Fill small holes inside the piece">
              Fill holes
            </button>
          </div>
          <div className={s.grid2}>
            <button className={s.btn} onClick={() => act((m) => M.grow(M.grow(m.data, m.w, m.h, 3), m.w, m.h, -3))} title="Close small gaps along the edge">
              Smooth
            </button>
            <button className={s.btn} onClick={() => act((m) => M.grow(m.data, m.w, m.h, 6))} title="A thicker margin, like scissors left round it">
              Scissor margin
            </button>
          </div>
        </section>

        <section className={s.section}>
          <h3 className={s.sectionTitle}>
            Pieces from this plate <span className={s.faint}>{Math.round(coverage * 100)}% selected</span>
          </h3>
          <div className={s.pieceStrip}>
            <button className={s.pieceNew} onClick={newPiece} title="Start a new piece">
              <Plus size={16} />
            </button>
            {pieces.map((c) => (
              <button key={c.id} className={s.pieceThumb} data-on={c.id === cutoutId} onClick={() => openPiece(c)} title={c.name}>
                <PieceThumb cutout={c} />
              </button>
            ))}
          </div>
        </section>
      </aside>
    </div>
  );
}

function union(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

function SamBadge({ status, busy }: { status: SamStatus; busy: string | null }) {
  const text = busy
    ? busy
    : status.state === 'downloading'
      ? `Downloading the selection model… ${Math.round(status.progress)}% (once only)`
      : status.state === 'encoding'
        ? sam.device === 'webgpu'
          ? 'Reading the plate…'
          : 'Reading the plate on the CPU (about ten seconds)…'
        : status.state === 'ready'
          ? `Ready · ${status.device === 'webgpu' ? 'GPU' : 'CPU'}`
          : status.state === 'error'
            ? `Unavailable: ${status.error}`
            : 'Waking up…';
  return (
    <div className={s.samBadge} data-state={busy ? 'encoding' : status.state}>
      <span className={s.samDot} />
      {text}
      {status.state === 'downloading' && <span className={s.samBar} style={{ transform: `scaleX(${status.progress / 100})` }} />}
    </div>
  );
}

/** A plate's alpha channel, or null when it's opaque all over (most plates), so callers can skip it. */
function plateAlpha(rgba: Uint8ClampedArray): Uint8Array | null {
  const a = new Uint8Array(rgba.length / 4);
  let clear = false;
  for (let i = 0; i < a.length; i++) {
    a[i] = rgba[i * 4 + 3];
    if (a[i] < 255) clear = true;
  }
  return clear ? a : null;
}

/** A mask kept to what the plate shows: no more of a pixel than the plate's own alpha. */
function withinPlate(m: Mask, alpha: Uint8Array | null): Mask {
  if (!alpha) return m;
  const data = new Uint8Array(m.data.length);
  for (let i = 0; i < data.length; i++) data[i] = Math.min(m.data[i], alpha[i]);
  return { data, w: m.w, h: m.h };
}

export function PieceThumb({ cutout }: { cutout: Cutout }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const project = useStudio((st) => st.project);
  useEffect(() => {
    let live = true;
    (async () => {
      const asset = await findAssetAsync(project, cutout.assetId);
      if (!asset) return;
      const [img, mask] = await Promise.all([loadImage(asset.src), loadImage(cutout.mask)]);
      const cv = ref.current;
      if (!cv || !live) return;
      const { bbox } = cutout;
      const k = Math.min(1, 160 / Math.max(bbox.w, bbox.h));
      cv.width = Math.max(1, Math.round(bbox.w * k));
      cv.height = Math.max(1, Math.round(bbox.h * k));
      const ctx = cv.getContext('2d')!;
      ctx.drawImage(mask, 0, 0, cv.width, cv.height);
      const d = ctx.getImageData(0, 0, cv.width, cv.height);
      for (let i = 0; i < d.data.length; i += 4) d.data[i + 3] = d.data[i];
      ctx.putImageData(d, 0, 0);
      ctx.globalCompositeOperation = 'source-in';
      ctx.drawImage(img, bbox.x, bbox.y, bbox.w, bbox.h, 0, 0, cv.width, cv.height);
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cutout.id, cutout.rev]);
  return <canvas ref={ref} className={s.pieceCanvas} />;
}

export function Slider({ label, value, min, max, step = 1, unit = '', onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void }) {
  return <DialSlider label={label} value={value} min={min} max={max} step={step} unit={unit} signed={false} onChange={onChange} />;
}

export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className={s.toggle}>
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      <span className={s.toggleTrack} aria-hidden />
      <span>{label}</span>
    </label>
  );
}

/**
 * Moves a layer so its art stays put when its piece's centre shifts by (dx, dy) source pixels,
 * e.g. a whole plate swapped for a piece cut from it. Keyframed x/y move by the same amount.
 */
function reanchor<L extends Layer & { inside?: { x?: number; y?: number } }>(l: L, dx: number, dy: number): L {
  if (!dx && !dy) return l;
  const a = (l.rotation * Math.PI) / 180;
  // Image y runs down, world y up
  const wx = (dx * Math.cos(a) + dy * Math.sin(a)) * l.scale;
  const wy = (dx * Math.sin(a) - dy * Math.cos(a)) * l.scale;
  const shift = (keys: Key[] | undefined, d: number) => keys?.map((k) => ({ ...k, v: k.v + d }));
  const tracks = { ...l.tracks };
  if (tracks.x) tracks.x = shift(tracks.x, wx);
  if (tracks.y) tracks.y = shift(tracks.y, wy);
  // A window layer's own spot once inside moves with it
  const inside = l.inside && { ...l.inside, ...(l.inside.x != null && { x: l.inside.x + wx }), ...(l.inside.y != null && { y: l.inside.y + wy }) };
  return { ...l, x: l.x + wx, y: l.y + wy, tracks, ...(inside && { inside }) };
}
