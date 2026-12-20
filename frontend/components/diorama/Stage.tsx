'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { Compass, CornerDownRight, Pause, Play, Plus } from 'lucide-react';
import { cameraAt, cuePose, locate, pageAt, poseAt } from './anim';
import { findAsset, readImageFile } from './assets';
import { uid, type Asset, type CameraPose, type Hole, type Layer, type PaperSource, type Project } from './model';
import { holeBox, holeOutline } from './make';
import { atDistance, framePoint, placeAsset, placeCutout } from './place';
import { disk } from './persist';
import { selectedLayerIds, useStudio } from './store';
import { World, type Board, type Rect } from './world';
import HomeStage from './HomeStage';
import s from './diorama.module.css';

/* A frame counter overlays subscribe to, so only they re-render every frame. */
let frame = 0;
const frameListeners = new Set<() => void>();
const bump = () => {
  frame++;
  frameListeners.forEach((l) => l());
};
const useFrame = () =>
  useSyncExternalStore(
    (l) => {
      frameListeners.add(l);
      return () => frameListeners.delete(l);
    },
    () => frame,
    () => 0,
  );

/** The world the editor draws; other components ask it for snapshots and picks. */
export const stage: { world: World | null; screenRect: () => DOMRect | null; restT: () => number } = { world: null, screenRect: () => null, restT: () => useStudio.getState().time };

export function boardFor(st: { board: Board; project: Project }, rect: { w: number; h: number }): Board {
  if (st.board.zoom > 0) return st.board;
  const { w, h } = st.project.frame;
  return { zoom: Math.min((rect.w - 96) / w, (rect.h - 120) / h, 2), x: 0, y: -12 };
}

export const eyeOf = () => {
  const st = useStudio.getState();
  return st.fly ?? cameraAt(st.project, st.time);
};

/** M / "Screen here": adds a screen, and says plainly when it reframed one instead. */
export function markHere() {
  const st = useStudio.getState();
  const before = new Set(st.project.screens.map((x) => x.id));
  const cams = new Map(st.project.screens.map((x) => [x.id, x.camera]));
  const id = st.markScreenHere();
  const sc = useStudio.getState().project.screens.find((x) => x.id === id);
  if (!sc) return;
  if (!before.has(id)) toast.success(`Added ${sc.name} here`);
  else if (cams.get(id) !== sc.camera) toast.success(`Reframed ${sc.name}`, { action: { label: 'Undo', onClick: () => useStudio.getState().undo() } });
  else toast(`Already on ${sc.name}`);
}

export default function Stage() {
  const view = useStudio((st) => st.view);
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const orbitRef = useRef<HTMLDivElement>(null);
  const gizmoDrag = useRef(false);

  useEffect(() => {
    stage.screenRect = () => screenRef.current?.getBoundingClientRect() ?? null;
  });

  /* ---------------------------------------------------------- render loop */
  useEffect(() => {
    const canvas = canvasRef.current!, host = hostRef.current!;
    const world = new World(canvas);
    stage.world = world;
    let raf = 0;
    let last = performance.now();
    // In Present, idle loops (sway, float…) run on their own clock: wall time, always forward, so a tap that
    // cuts a rest short, a skip, a step back or a hold let go never jolts them. Editing, they follow the playhead.
    let idleClock = 0;
    // How long Present has been waiting on this screen for a tap
    let waited = 0;
    let synced: Project | null = null;
    let size = { w: 0, h: 0 };

    const onGizmo = (obj: { position: { x: number; y: number; z: number }; userData: Record<string, unknown> }, dragging: boolean) => {
      gizmoDrag.current = dragging;
      const target = obj.userData as { kind?: string; id?: string };
      const st = useStudio.getState();
      if (!dragging || !target.id) return;
      const { x, y, z } = obj.position;
      if (target.kind === 'layer') st.setLayerProps(target.id, { x, y, z }, `gizmo-${target.id}`);
      else if (target.kind === 'screen' && st.reframe === target.id) {
        const sc = st.project.screens.find((q) => q.id === target.id);
        if (sc) st.updateScreen(sc.id, { camera: { ...sc.camera, x, y, z } }, `gizmo-${sc.id}`);
      }
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      let st = useStudio.getState();
      if (st.playing) {
        const end = st.project.screens.length ? st.project.screens[st.project.screens.length - 1].t + st.project.screens[st.project.screens.length - 1].hold : 0;
        let t = st.time + dt * st.speed;
        if (t >= end) {
          if (st.loop && end > 0) t = 0;
          else {
            t = end;
            useStudio.setState({ playing: false });
          }
        }
        useStudio.setState({ time: t });
        st = useStudio.getState();
      }
      if (!st.present) idleClock = st.time;
      else idleClock += dt * st.speed;
      const idleT = idleClock;
      // A scroll's roll-away (cue.rest) runs on the time plus only this wait, so one rest never carries into the next screen
      if (!st.present || st.playing) waited = 0;
      else waited += dt * st.speed;
      const restT = st.time + waited;
      stage.restT = () => restT;
      const W = host.clientWidth, H = host.clientHeight;
      if (W !== size.w || H !== size.h) {
        size = { w: W, h: H };
        world.setSize(W, H, window.devicePixelRatio || 1);
      }
      if (st.project !== synced) {
        world.sync(st.project);
        synced = st.project;
      }
      const eye = st.fly ?? cameraAt(st.project, st.time);
      const sel = selectedLayerIds(st.selection);
      const hostBox = host.getBoundingClientRect();
      const rel = (el: HTMLElement | null): Rect | null => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left - hostBox.left, y: r.top - hostBox.top, w: r.width, h: r.height };
      };
      const sr = st.view !== '3d' ? rel(screenRef.current) : null;
      const or = st.view !== 'screen' ? rel(orbitRef.current) : null;
      // Numbers count up while the story plays; sitting still, they show as they land
      world.counting = st.playing || st.present;
      world.pose(st.time, eye, sel, true, idleT, restT);
      if (sr && sr.w > 0) {
        const board = boardFor(st, sr);
        world.aimScreen(eye, sr, board);
        world.render('screen', sr, H, { showHelpers: false, eye, gizmoOn: false });
        const turn = st.fly ? null : pageAt(st.project, st.time);
        if (turn) world.renderPageTurn(turn, sr, H, board, st.time, eye, sel, idleT);
        world.finish(sr, H);
      }
      if (or && or.w > 0 && orbitRef.current) {
        // A remounted 3D pane gets fresh controls; a drag the old ones were in the middle of is over
        if (world.attachOrbit(orbitRef.current, onGizmo)) gizmoDrag.current = false;
        world.aimOrbit(st.project);
        if (!gizmoDrag.current) {
          const target =
            st.selection.kind === 'layers' && st.selection.ids.length === 1
              ? ({ kind: 'layer', id: st.selection.ids[0] } as const)
              : st.selection.kind === 'screen' && st.reframe === st.selection.id
                ? ({ kind: 'screen', id: st.selection.id } as const)
                : null;
          world.attachGizmo(target, st.time);
        }
        // The orbit view doesn't fade what you've flown past: it's the whole world
        world.pose(st.time, eye, sel, false);
        world.render('orbit', or, H, { showHelpers: true, eye, gizmoOn: true });
        if (sr) world.pose(st.time, eye, sel, true);
      }
      bump();
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      world.dispose();
      stage.world = null;
    };
  }, []);

  /* -------------------------------------------------------------- drops */
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    const st = useStudio.getState();
    const rect = screenRef.current?.getBoundingClientRect();
    const inScreen = rect && e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
    const at = inScreen && rect ? framePoint(e.clientX, e.clientY, rect, boardFor(st, { w: rect.width, h: rect.height })) : undefined;
    const eye = eyeOf();
    const resting = st.restingScreen();
    const payload = e.dataTransfer.getData('application/x-diorama');
    if (payload) {
      const { kind, id } = JSON.parse(payload) as { kind: 'asset' | 'cutout'; id: string };
      if (kind === 'cutout') {
        const c = st.project.cutouts.find((x) => x.id === id);
        if (c) st.addLayer(placeCutout(st.project, c, eye, resting?.id ?? null, e.altKey ? undefined : at));
      } else {
        const a = findAsset(st.project, id);
        if (a) st.addLayer(placeAsset(st.project, a, eye, resting?.id ?? null, at));
      }
      return;
    }
    const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'));
    for (const file of files) await addUpload(file, at);
  };

  /* ------------------------------------------------------- 3D pane click */
  const orbitDown = useRef<{ x: number; y: number } | null>(null);
  const onOrbitUp = (e: React.PointerEvent) => {
    const d = orbitDown.current;
    orbitDown.current = null;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4 || gizmoDrag.current) return;
    const world = stage.world, el = orbitRef.current;
    if (!world || !el) return;
    const r = el.getBoundingClientRect();
    const ndc = { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -((e.clientY - r.top) / r.height) * 2 + 1 };
    const st = useStudio.getState();
    const locked = new Set(st.project.layers.filter((l) => l.locked).map((l) => l.id));
    const layer = world.pickLayer('orbit', ndc, locked);
    if (layer) {
      const cur = selectedLayerIds(st.selection);
      st.select({ kind: 'layers', ids: e.shiftKey ? (cur.includes(layer) ? cur.filter((x) => x !== layer) : [...cur, layer]) : [layer] });
      return;
    }
    const screen = world.pickScreen(ndc);
    if (screen) {
      st.select({ kind: 'screen', id: screen });
      if (e.detail >= 2) st.goToScreen(screen);
      return;
    }
    st.select({ kind: 'none' });
  };

  return (
    <div
      ref={hostRef}
      className={s.stage}
      data-view={view}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDrop={onDrop}
    >
      <canvas ref={canvasRef} className={s.stageCanvas} />
      {view !== '3d' && (
        <div ref={screenRef} className={s.pane} data-kind="screen">
          <ScreenPane paneRef={screenRef} />
        </div>
      )}
      {view !== 'screen' && (
        <div
          ref={orbitRef}
          className={s.pane}
          data-kind="orbit"
          onPointerDown={(e) => (orbitDown.current = { x: e.clientX, y: e.clientY })}
          onPointerUp={onOrbitUp}
          onDoubleClick={() => {
            const st = useStudio.getState();
            const id = selectedLayerIds(st.selection)[0];
            const l = st.project.layers.find((x) => x.id === id);
            if (l) stage.world?.focusOrbit(l);
          }}
        >
          <OrbitHud />
        </div>
      )}
    </div>
  );
}

/** An image file as one of the book's own plates (saved to designs/diorama when it can be), not yet added to the book. */
export async function uploadAsset(file: File): Promise<Asset> {
  const { dataUrl, w, h } = await readImageFile(file);
  const src = (await disk.upload(file)) ?? dataUrl;
  return { id: uid('u_'), kind: 'upload', name: file.name.replace(/\.[^.]+$/, ''), src, w, h };
}

const IMAGE_URL = /^(https?:\/\/\S+|data:image\/[a-z+]+;base64,\S+)$/i;

/** A pasted URL as an image file: straight from the site if it allows it, else through the dev server. */
async function fileFromUrl(url: string): Promise<File | null> {
  const tryFetch = async (u: string) => {
    const r = await fetch(u).catch(() => null);
    if (!r?.ok) return null;
    const blob = await r.blob();
    return blob.type.startsWith('image/') ? blob : null;
  };
  const blob = (await tryFetch(url)) ?? (url.startsWith('http') ? await tryFetch(`/api/diorama/upload?url=${encodeURIComponent(url)}`) : null);
  if (!blob) return null;
  const name = url.startsWith('data:') ? 'Pasted image' : decodeURIComponent(new URL(url).pathname.split('/').pop() || 'Pasted image');
  return new File([blob], name, { type: blob.type });
}

/**
 * The images on a paste: copied images, screenshots and image files, or a
 * copied image link (many sites copy an <img> as HTML, or just its address),
 * fetched. Null when there's no image on it at all, so the paste is left
 * alone (otherwise call preventDefault before awaiting); an empty list
 * when there was a link that couldn't be fetched.
 */
export function pastedImages(data: DataTransfer): Promise<File[]> | null {
  const files = [...data.files].filter((f) => f.type.startsWith('image/'));
  if (files.length) return Promise.resolve(files.map((f) => (f.name === 'image.png' ? new File([f], 'Pasted image', { type: f.type }) : f)));
  const html = data.getData('text/html');
  const src = html ? new DOMParser().parseFromString(html, 'text/html').querySelector('img')?.getAttribute('src') : null;
  const text = data.getData('text/plain').trim();
  const link = src ?? (IMAGE_URL.test(text) ? text : null);
  if (!link) return null;
  return (async () => {
    const id = toast.loading('Fetching the image…');
    const file = await fileFromUrl(link);
    toast.dismiss(id);
    if (file) return [file];
    toast.error('Couldn’t paste that image', { description: disk.writable ? 'The link didn’t lead to a PNG, JPEG, WebP or GIF.' : 'That site won’t share it. Copy the image itself instead of its link.' });
    return [];
  })();
}

export async function addUpload(file: File, at?: { x: number; y: number }) {
  const st = useStudio.getState();
  try {
    const asset = await uploadAsset(file);
    st.edit((p) => ({ ...p, assets: [...p.assets, asset] }));
    const eye = eyeOf();
    st.addLayer(placeAsset(useStudio.getState().project, asset, eye, st.restingScreen()?.id ?? null, at));
    toast.success(`Added ${asset.name}`);
  } catch (err) {
    toast.error(`Couldn't add ${file.name}`, { description: err instanceof Error ? err.message : undefined });
  }
}

/* ===================================================== the screen pane === */

type Drag =
  | { kind: 'pan'; x: number; y: number; board: Board }
  | { kind: 'move'; x: number; y: number; starts: { id: string; x: number; y: number; d: number }[]; moved: boolean; tag: string }
  | { kind: 'scale'; id: string; cx: number; cy: number; r0: number; scale: number }
  | { kind: 'rotate'; id: string; cx: number; cy: number; a0: number; rot: number }
  | { kind: 'fly'; x: number; y: number; cam: CameraPose }
  | { kind: 'portal'; id: string; x: number; y: number; cam: CameraPose; d: number }
  | { kind: 'portal-zoom'; id: string; cx: number; cy: number; r0: number; cam: CameraPose; d: number }
  /**
   * Moving a hole across its card, or (with `corner`, the signs of the grabbed corner) resizing it about its centre.
   * eu, ev: screen px per card fraction along u and v, at the start
   */
  | {
      kind: 'hole';
      layer: string;
      hole: string;
      x: number;
      y: number;
      start: { x: number; y: number; w: number; h: number };
      eu: { x: number; y: number };
      ev: { x: number; y: number };
      corner?: { x: number; y: number };
      tag: string;
    }
  /** Dragging a box across the screen to pick every layer it touches. `base` is what ⇧ keeps. Pane px. */
  | { kind: 'marquee'; x0: number; y0: number; x1: number; y1: number; base: string[]; moved: boolean; hit: string | null; cur: string[] }
  /** Scaling or turning several layers at once about the centre of their box. Each start is its pose and where its origin sat on the pane. */
  | {
      kind: 'group';
      mode: 'scale' | 'rotate';
      cx: number;
      cy: number;
      r0: number;
      a0: number;
      starts: { id: string; x: number; y: number; scale: number; rotation: number; d: number; px: number; py: number }[];
      tag: string;
    };

/** Whether a convex-ish quad (pane px) and an axis-aligned box overlap: any corner inside the other, or any edges crossing. */
function quadTouchesBox(q: { x: number; y: number }[], b: { x0: number; y0: number; x1: number; y1: number }) {
  const inBox = (p: { x: number; y: number }) => p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1;
  if (q.some(inBox)) return true;
  const box = [
    { x: b.x0, y: b.y0 },
    { x: b.x1, y: b.y0 },
    { x: b.x1, y: b.y1 },
    { x: b.x0, y: b.y1 },
  ];
  if (box.some((p) => inQuad(q, p))) return true;
  const cross = (a: { x: number; y: number }, b2: { x: number; y: number }, c: { x: number; y: number }, d: { x: number; y: number }) => {
    const o = (p: { x: number; y: number }, r: { x: number; y: number }, t: { x: number; y: number }) => Math.sign((r.x - p.x) * (t.y - p.y) - (r.y - p.y) * (t.x - p.x));
    return o(a, b2, c) !== o(a, b2, d) && o(c, d, a) !== o(c, d, b2);
  };
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if (cross(q[i], q[(i + 1) % 4], box[j], box[(j + 1) % 4])) return true;
  return false;
}
/** Point in polygon, by crossings */
function inQuad(q: { x: number; y: number }[], p: { x: number; y: number }) {
  let inside = false;
  for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
    const a = q[i], b = q[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function ScreenPane({ paneRef }: { paneRef: React.RefObject<HTMLDivElement | null> }) {
  useFrame();
  const drag = useRef<Drag | null>(null);
  const spaceDown = useRef(false);
  const st = useStudio.getState();
  const el = paneRef.current;
  const rect = el ? { w: el.clientWidth, h: el.clientHeight } : { w: 0, h: 0 };
  const board = boardFor(st, rect);
  const { project } = st;
  const eye = st.fly ?? cameraAt(project, st.time);
  const F = project.focal;
  const frameRect = {
    x: rect.w / 2 + board.x - (project.frame.w * board.zoom) / 2,
    y: rect.h / 2 + board.y - (project.frame.h * board.zoom) / 2,
    w: project.frame.w * board.zoom,
    h: project.frame.h * board.zoom,
  };
  const world = stage.world;
  const pane: Rect = { x: 0, y: 0, w: rect.w, h: rect.h };
  const sel = selectedLayerIds(st.selection).filter((id) => project.layers.some((l) => l.id === id && !l.hidden) && (world?.shown(id) ?? true));
  const resting = st.restingScreen();
  const restIndex = resting ? project.screens.findIndex((x) => x.id === resting.id) : -1;
  const next = restIndex >= 0 ? project.screens[restIndex + 1] : null;

  useEffect(() => {
    const down = (e: KeyboardEvent) => e.code === 'Space' && (spaceDown.current = true);
    const up = (e: KeyboardEvent) => e.code === 'Space' && (spaceDown.current = false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  // Wheel: pinch/⌘ zooms the board, ⌥ pushes the selection deeper, ⇧ scrubs time, and when exploring it flies.
  // A plain scroll does nothing: a stray trackpad swipe shouldn't shift the frame. Pan with Space-drag.
  useEffect(() => {
    const node = paneRef.current;
    if (!node) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const st = useStudio.getState();
      const r = node.getBoundingClientRect();
      const b = boardFor(st, { w: r.width, h: r.height });
      if (st.fly && !e.ctrlKey && !e.metaKey) {
        const step = (e.deltaY + (e.shiftKey ? e.deltaX : 0)) * st.project.focal * 0.0016;
        useStudio.setState({ fly: { ...st.fly, z: st.fly.z - step, x: st.fly.x + (e.shiftKey ? 0 : e.deltaX * 0.6 / b.zoom) } });
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002));
        const zoom = Math.min(8, Math.max(0.05, b.zoom * k));
        const mx = e.clientX - r.left - r.width / 2, my = e.clientY - r.top - r.height / 2;
        useStudio.setState({ board: { zoom, x: mx - ((mx - b.x) * zoom) / b.zoom, y: my - ((my - b.y) * zoom) / b.zoom } });
        return;
      }
      if (e.altKey) {
        const ids = selectedLayerIds(st.selection);
        if (!ids.length) return;
        const eye = st.fly ?? cameraAt(st.project, st.time);
        for (const id of ids) {
          const l = st.project.layers.find((x) => x.id === id);
          if (!l || l.locked) continue;
          const p = poseAt(l, st.project.screens, st.time, false);
          const d = eye.z - p.z;
          st.setLayerProps(id, atDistance(l, st.project, eye, st.time, d * Math.exp(e.deltaY * 0.002), true), `depth-${id}`);
        }
        return;
      }
      if (e.shiftKey) {
        st.setTime(st.time + (e.deltaY || e.deltaX) * 0.004);
        return;
      }
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [paneRef]);

  const ndcOf = (e: { clientX: number; clientY: number }) => {
    const r = paneRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -((e.clientY - r.top) / r.height) * 2 + 1 };
  };

  const onDown = (e: React.PointerEvent) => {
    if (e.button === 2) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const st = useStudio.getState();
    if (spaceDown.current || e.button === 1) {
      drag.current = { kind: 'pan', x: e.clientX, y: e.clientY, board };
      return;
    }
    if (st.fly) {
      drag.current = { kind: 'fly', x: e.clientX, y: e.clientY, cam: st.fly };
      return;
    }
    if (st.playing) st.setPlaying(false);
    const locked = new Set(st.project.layers.filter((l) => l.locked).map((l) => l.id));
    const hit = world?.pickLayer('screen', ndcOf(e), locked) ?? null;
    const cur = selectedLayerIds(st.selection);
    let ids: string[];
    if (!hit || e.metaKey || e.ctrlKey) {
      // Empty space (or ⌘ anywhere, for a screen covered in plates) drags a box to pick what it touches.
      // A click without a drag deselects; double-click refits the frame. Moving the board takes Space-drag
      if (!hit && e.detail >= 2) {
        st.select({ kind: 'none' });
        useStudio.setState({ board: { zoom: 0, x: 0, y: 0 } });
        return;
      }
      const r = paneRef.current!.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      drag.current = { kind: 'marquee', x0: x, y0: y, x1: x, y1: y, base: e.shiftKey ? cur : [], moved: false, hit, cur };
      return;
    }
    if (e.shiftKey) ids = cur.includes(hit) ? cur.filter((x) => x !== hit) : [...cur, hit];
    else ids = cur.includes(hit) ? cur : [hit];
    st.select({ kind: 'layers', ids });
    if (e.detail >= 2) {
      const l = st.project.layers.find((x) => x.id === hit);
      if (l?.source.kind === 'text') {
        st.select({ kind: 'layers', ids: [l.id] });
        requestAnimationFrame(() => window.dispatchEvent(new CustomEvent('diorama:edit-text', { detail: l.id })));
        return;
      }
      if (l?.source.kind === 'cutout') {
        const c = st.project.cutouts.find((x) => x.id === (l.source as { id: string }).id);
        if (c) st.set('cut', { assetId: c.assetId, cutoutId: c.id, layerId: l.id });
      } else if (l?.source.kind === 'asset') st.set('cut', { assetId: l.source.id, cutoutId: null, layerId: l.id });
      return;
    }
    drag.current = {
      kind: 'move',
      x: e.clientX,
      y: e.clientY,
      moved: false,
      // One drag is one undo step, ⌥-drag's copy included, and never merges with the drag before it
      tag: `move-${uid()}`,
      starts: ids.flatMap((id) => {
        const l = st.project.layers.find((x) => x.id === id);
        if (!l) return [];
        const p = poseAt(l, st.project.screens, st.time, false);
        // How far off it's shown, which for text held on the frame isn't where its keys put it
        const shown = cuePose(st.project, l, p, st.time);
        return [{ id, x: p.x, y: p.y, d: Math.max(1, eye.z - shown.z) }];
      }),
    };
  };

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const st = useStudio.getState();
    const roll = (-eye.roll * Math.PI) / 180;
    const rot = (dx: number, dy: number) => ({ x: dx * Math.cos(roll) - dy * Math.sin(roll), y: dx * Math.sin(roll) + dy * Math.cos(roll) });
    if (d.kind === 'pan') {
      useStudio.setState({ board: { ...d.board, x: d.board.x + e.clientX - d.x, y: d.board.y + e.clientY - d.y } });
    } else if (d.kind === 'fly') {
      const v = rot((e.clientX - d.x) / board.zoom, (e.clientY - d.y) / board.zoom);
      useStudio.setState({ fly: { ...d.cam, x: d.cam.x - v.x, y: d.cam.y + v.y } });
    } else if (d.kind === 'move') {
      let dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) < 3) return;
      if (!d.moved && e.altKey) {
        // ⌥-drag drags out copies and leaves the originals where they were
        const unlocked = d.starts.filter((s0) => !st.project.layers.find((l) => l.id === s0.id)?.locked);
        const copies = st.duplicateLayers(
          unlocked.map((s0) => s0.id),
          { inPlace: true, tag: d.tag },
        );
        d.starts = unlocked.map((s0, i) => ({ ...s0, id: copies[i] }));
      }
      d.moved = true;
      if (e.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      for (const s0 of d.starts) {
        const v = rot((dx / board.zoom) * (s0.d / F), (dy / board.zoom) * (s0.d / F));
        st.setLayerProps(s0.id, { x: s0.x + v.x, y: s0.y - v.y }, d.tag);
      }
    } else if (d.kind === 'scale') {
      const r = paneRef.current!.getBoundingClientRect();
      const k = Math.hypot(e.clientX - r.left - d.cx, e.clientY - r.top - d.cy) / d.r0;
      st.setLayerProps(d.id, { scale: Math.max(0.01, d.scale * k) }, 'scale');
    } else if (d.kind === 'rotate') {
      const r = paneRef.current!.getBoundingClientRect();
      const a = Math.atan2(e.clientY - r.top - d.cy, e.clientX - r.left - d.cx);
      let deg = d.rot - ((a - d.a0) * 180) / Math.PI;
      if (e.shiftKey) deg = Math.round(deg / 15) * 15;
      st.setLayerProps(d.id, { rotation: deg }, 'rotate');
    } else if (d.kind === 'portal') {
      const v = rot(((e.clientX - d.x) / board.zoom) * (d.d / F), ((e.clientY - d.y) / board.zoom) * (d.d / F));
      st.updateScreen(d.id, { camera: { ...d.cam, x: d.cam.x + v.x, y: d.cam.y - v.y } }, 'portal');
    } else if (d.kind === 'hole') {
      // Solve the screen move for a move across the card, along its two edges
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      const det = d.eu.x * d.ev.y - d.eu.y * d.ev.x;
      if (Math.abs(det) < 1e-6) return;
      const du = (dx * d.ev.y - dy * d.ev.x) / det, dv = (d.eu.x * dy - d.eu.y * dx) / det;
      const l = st.project.layers.find((x) => x.id === d.layer);
      if (!l || l.source.kind !== 'paper') return;
      const src = l.source;
      const r3 = (v: number) => Math.round(v * 1000) / 1000;
      let patch: { x: number; y: number } | { w: number; h: number };
      if (d.corner) {
        // About its centre: the grabbed corner follows the pointer, the opposite one mirrors it. ⇧ keeps its proportions
        let w = Math.max(0.01, d.start.w + 2 * d.corner.x * du), h = Math.max(0.01, d.start.h + 2 * d.corner.y * dv);
        if (e.shiftKey) {
          const k = Math.max(w / d.start.w, h / d.start.h);
          w = d.start.w * k;
          h = d.start.h * k;
        }
        patch = { w: r3(w), h: r3(h) };
      } else patch = { x: r3(d.start.x + du), y: r3(d.start.y + dv) };
      const holes = (src.holes ?? []).map((h) => (h.id === d.hole ? { ...h, ...patch } : h));
      st.updateLayer(l.id, { source: { ...src, holes } }, d.tag);
    } else if (d.kind === 'marquee') {
      const r = paneRef.current!.getBoundingClientRect();
      d.x1 = e.clientX - r.left;
      d.y1 = e.clientY - r.top;
      if (!d.moved && Math.hypot(d.x1 - d.x0, d.y1 - d.y0) < 3) return;
      d.moved = true;
      const box = { x0: Math.min(d.x0, d.x1), y0: Math.min(d.y0, d.y1), x1: Math.max(d.x0, d.x1), y1: Math.max(d.y0, d.y1) };
      const picked = new Set(d.base);
      // Like ⌘A: resting on a screen, only that screen's layers, not the ones from other screens seen far off in depth
      const here = st.restingScreen();
      if (world) {
        for (const l of st.project.layers) {
          if (l.hidden || l.locked || !world.shown(l.id) || (here && l.screen !== here.id)) continue;
          const q = world.corners(l.id, pane);
          if (!q) continue;
          // A backdrop the whole box sits inside isn't picked: you were dragging across it, not around it
          const inside = [
            { x: box.x0, y: box.y0 },
            { x: box.x1, y: box.y0 },
            { x: box.x1, y: box.y1 },
            { x: box.x0, y: box.y1 },
          ].every((p) => inQuad(q, p));
          if (!inside && quadTouchesBox(q, box)) picked.add(l.id);
        }
      }
      const ids = [...picked];
      const now = selectedLayerIds(st.selection);
      if (ids.length !== now.length || ids.some((x) => !now.includes(x))) st.select(ids.length ? { kind: 'layers', ids } : { kind: 'none' });
    } else if (d.kind === 'group') {
      const r = paneRef.current!.getBoundingClientRect();
      const px = e.clientX - r.left - d.cx, py = e.clientY - r.top - d.cy;
      let k = 1, th = 0;
      if (d.mode === 'scale') k = Math.max(0.01, Math.hypot(px, py) / d.r0);
      else {
        th = Math.atan2(py, px) - d.a0;
        if (e.shiftKey) th = Math.round(th / (Math.PI / 12)) * (Math.PI / 12);
      }
      const c = Math.cos(th), sn = Math.sin(th);
      for (const s0 of d.starts) {
        // Where its origin should be on the pane, then that move at its own depth
        const ox = s0.px - d.cx, oy = s0.py - d.cy;
        const tx = d.cx + k * (ox * c - oy * sn), ty = d.cy + k * (ox * sn + oy * c);
        const v = rot(((tx - s0.px) / board.zoom) * (s0.d / F), ((ty - s0.py) / board.zoom) * (s0.d / F));
        st.setLayerProps(
          s0.id,
          d.mode === 'scale' ? { x: s0.x + v.x, y: s0.y - v.y, scale: Math.max(0.01, s0.scale * k) } : { x: s0.x + v.x, y: s0.y - v.y, rotation: s0.rotation - (th * 180) / Math.PI },
          d.tag,
        );
      }
    } else if (d.kind === 'portal-zoom') {
      const r = paneRef.current!.getBoundingClientRect();
      const k = Math.max(0.02, Math.hypot(e.clientX - r.left - d.cx, e.clientY - r.top - d.cy) / d.r0);
      // A bigger frame means a shallower dive; keep its centre where it is on screen
      const d1 = Math.max(F * 0.05, d.d / k);
      const ratio = d1 / d.d;
      st.updateScreen(
        d.id,
        { camera: { ...d.cam, z: eye.z - d1 + F, x: eye.x + (d.cam.x - eye.x) * ratio, y: eye.y + (d.cam.y - eye.y) * ratio } },
        'portal-zoom',
      );
    }
  };

  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind === 'marquee' && !d.moved) {
      const st = useStudio.getState();
      // ⌘-click on a layer, with no box dragged, adds it to the selection or takes it out
      if (d.hit) {
        const ids = d.cur.includes(d.hit) ? d.cur.filter((x) => x !== d.hit) : [...d.cur, d.hit];
        st.select(ids.length ? { kind: 'layers', ids } : { kind: 'none' });
      }
      // A click on empty space clears the selection (⇧ keeps it)
      else if (!d.base.length) st.select({ kind: 'none' });
    }
  };

  /** Scale (corner) or turn (knob) every selected, unlocked layer about the centre of their box. */
  const startGroup = (e: React.PointerEvent, mode: 'scale' | 'rotate', c: { x: number; y: number }) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const st = useStudio.getState();
    const r = paneRef.current!.getBoundingClientRect();
    const px = e.clientX - r.left - c.x, py = e.clientY - r.top - c.y;
    drag.current = {
      kind: 'group',
      mode,
      cx: c.x,
      cy: c.y,
      r0: Math.max(4, Math.hypot(px, py)),
      a0: Math.atan2(py, px),
      tag: `group-${uid()}`,
      starts: sel.flatMap((id) => {
        const l = st.project.layers.find((x) => x.id === id);
        if (!l || l.locked || !world) return [];
        const p = poseAt(l, st.project.screens, st.time, false);
        const o = world.project3({ x: p.x, y: p.y, z: p.z }, pane);
        if (o.behind) return [];
        return [{ id, x: p.x, y: p.y, scale: p.scale, rotation: p.rotation, d: Math.max(1, eye.z - p.z), px: o.x, py: o.y }];
      }),
    };
  };

  const startScale = (e: React.PointerEvent, id: string, c: { x: number; y: number }) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const st = useStudio.getState();
    const l = st.project.layers.find((x) => x.id === id);
    if (!l) return;
    const r = paneRef.current!.getBoundingClientRect();
    drag.current = { kind: 'scale', id, cx: c.x, cy: c.y, r0: Math.max(4, Math.hypot(e.clientX - r.left - c.x, e.clientY - r.top - c.y)), scale: poseAt(l, st.project.screens, st.time, false).scale };
  };
  const startRotate = (e: React.PointerEvent, id: string, c: { x: number; y: number }) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const st = useStudio.getState();
    const l = st.project.layers.find((x) => x.id === id);
    if (!l) return;
    const r = paneRef.current!.getBoundingClientRect();
    drag.current = { kind: 'rotate', id, cx: c.x, cy: c.y, a0: Math.atan2(e.clientY - r.top - c.y, e.clientX - r.left - c.x), rot: poseAt(l, st.project.screens, st.time, false).rotation };
  };

  // Next screen's frame, as seen from here: the doorway you'll dive into
  let portal: { pts: { x: number; y: number }[]; c: { x: number; y: number }; d: number } | null = null;
  const aiming = !!next && st.reframe === next.id;
  if (world && next && !st.fly && rect.w) {
    const nc = next.camera;
    const z = nc.z - F;
    const hw = project.frame.w / 2, hh = project.frame.h / 2;
    const cr = Math.cos((nc.roll * Math.PI) / 180), sr = Math.sin((nc.roll * Math.PI) / 180);
    const corner = (x: number, y: number) => world.project3({ x: nc.x + x * cr - y * sr, y: nc.y + x * sr + y * cr, z }, pane);
    const pts = [corner(-hw, hh), corner(hw, hh), corner(hw, -hh), corner(-hw, -hh)];
    const c = world.project3({ x: nc.x, y: nc.y, z }, pane);
    if (!pts.some((p) => p.behind) && !c.behind) portal = { pts, c, d: eye.z - z };
  }

  const empty = project.layers.length === 0;
  // Exploring from a screen that's unlocked for reframing: M re-captures it rather than adding one
  const flownFrom = st.fly ? locate(project.screens, st.time) : null;
  const reframing = flownFrom && 'rest' in flownFrom && flownFrom.rest?.id === st.reframe ? flownFrom.rest : null;

  return (
    <div className={s.paneInner} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} data-fly={!!st.fly}>
      <div className={s.frameMask} style={{ transform: `translate(${frameRect.x}px, ${frameRect.y}px)`, width: frameRect.w, height: frameRect.h }}>
        <span className={s.frameLabel}>
          {st.fly ? 'Exploring' : resting ? resting.name : 'In flight'}
          <span className={s.faint}> · {project.frame.w}×{project.frame.h}</span>
        </span>
      </div>
      <svg className={s.overlay} width={rect.w} height={rect.h}>
        {portal && (
          <g className={s.portal}>
            {/* The outline only shows. Aiming takes its label and corner, and only while that screen is unlocked in the inspector */}
            <polygon points={portal.pts.map((p) => `${p.x},${p.y}`).join(' ')} />
            {aiming && (
            <rect
              x={portal.pts[2].x - 5}
              y={portal.pts[2].y - 5}
              width={10}
              height={10}
              className={s.portalHandle}
              onPointerDown={(e) => {
                e.stopPropagation();
                (e.currentTarget as Element).setPointerCapture(e.pointerId);
                const p = portal!;
                drag.current = { kind: 'portal-zoom', id: next!.id, cx: p.c.x, cy: p.c.y, r0: Math.hypot(p.pts[2].x - p.c.x, p.pts[2].y - p.c.y), cam: next!.camera, d: p.d };
              }}
            />
            )}
            <text
              x={portal.pts[0].x + 6}
              y={portal.pts[0].y - 7}
              className={s.portalLabel}
              data-aiming={aiming}
              onPointerDown={(e) => {
                e.stopPropagation();
                (e.currentTarget as Element).setPointerCapture(e.pointerId);
                if (e.detail >= 2) {
                  useStudio.getState().goToScreen(next!.id);
                  return;
                }
                if (aiming) drag.current = { kind: 'portal', id: next!.id, x: e.clientX, y: e.clientY, cam: next!.camera, d: portal!.d };
              }}
            >
              Next · {next!.name}
            </text>
          </g>
        )}
        {!st.playing &&
          world &&
          sel.map((id) => {
            const pts = world.corners(id, pane);
            if (!pts) return null;
            const c = { x: (pts[0].x + pts[2].x) / 2, y: (pts[0].y + pts[2].y) / 2 };
            const top = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
            const len = Math.hypot(top.x - c.x, top.y - c.y) || 1;
            const knob = { x: top.x + ((top.x - c.x) / len) * 22, y: top.y + ((top.y - c.y) / len) * 22 };
            const layer = project.layers.find((l) => l.id === id) as Layer;
            return (
              <g key={id} className={s.handles} data-locked={layer?.locked}>
                <polygon points={pts.map((p) => `${p.x},${p.y}`).join(' ')} />
                {sel.length === 1 && !layer?.locked && (
                  <>
                    <line x1={top.x} y1={top.y} x2={knob.x} y2={knob.y} />
                    <circle cx={knob.x} cy={knob.y} r={5} className={s.knob} onPointerDown={(e) => startRotate(e, id, c)} />
                    {pts.map((p, i) => (
                      <rect key={i} x={p.x - 4.5} y={p.y - 4.5} width={9} height={9} className={s.corner} onPointerDown={(e) => startScale(e, id, c)} />
                    ))}
                  </>
                )}
              </g>
            );
          })}
        {!st.playing && world && sel.length > 1 && <GroupBox sel={sel} pane={pane} onScale={(e, c) => startGroup(e, 'scale', c)} onRotate={(e, c) => startGroup(e, 'rotate', c)} />}
        {!st.playing && world && sel.length === 1 && <HoleOutlines id={sel[0]} pane={pane} onGrab={(g) => (drag.current = g)} />}
        {drag.current?.kind === 'marquee' && drag.current.moved && (
          <rect
            x={Math.min(drag.current.x0, drag.current.x1)}
            y={Math.min(drag.current.y0, drag.current.y1)}
            width={Math.abs(drag.current.x1 - drag.current.x0)}
            height={Math.abs(drag.current.y1 - drag.current.y0)}
            fill="rgba(91, 157, 255, 0.08)"
            stroke="var(--ui-select)"
            strokeWidth={1}
            pointerEvents="none"
          />
        )}
      </svg>
      {project.home && <HomeStage fit={(r) => boardFor(useStudio.getState(), r)} />}
      {empty && !project.home && (
        <div className={s.emptyCard} style={{ transform: `translate(${frameRect.x}px, ${frameRect.y}px)`, width: frameRect.w, height: frameRect.h }}>
          <p className={s.emptyTitle}>Every story starts on a page.</p>
          <p className={s.faint}>Drag in a plate, or add text and shapes from the top bar.</p>
        </div>
      )}
      {st.fly && (
        <div className={s.flyBanner}>
          <kbd>M</kbd> {reframing ? `reframe ${reframing.name}` : 'new screen here'} <kbd>Esc</kbd> done
        </div>
      )}
      <StageBar />
    </div>
  );
}

function StageBar() {
  const playing = useStudio((st) => st.playing);
  const fly = useStudio((st) => st.fly);
  const selection = useStudio((st) => st.selection);
  const ids = selectedLayerIds(selection);
  const st = useStudio.getState();
  return (
    <div className={s.stageBar} onPointerDown={(e) => e.stopPropagation()}>
      <button className={s.barBtn} onClick={() => st.setPlaying(!playing)} title="Play / pause (Space)">
        {playing ? <Pause size={14} /> : <Play size={14} />}
      </button>
      <span className={s.barSep} />
      <button className={s.barBtn} data-on={!!fly} onClick={() => useStudio.setState({ fly: fly ? null : eyeOf(), playing: false })} title="Explore: fly anywhere (F)">
        <Compass size={14} /> Explore
      </button>
      <button className={s.barBtn} onClick={markHere} title="Make this view a screen (M)">
        <Plus size={14} /> Screen here
      </button>
      <button
        className={s.barBtn}
        onClick={() => st.addScreenAfter(st.restingScreen()?.id ?? null, ids[0] ?? null)}
        title={ids.length ? 'Add the next screen, through the selected layer (N)' : 'Add the next screen, deeper in (N)'}
      >
        <CornerDownRight size={14} /> {ids.length ? 'Travel into selection' : 'Next screen'}
      </button>
    </div>
  );
}

function OrbitHud() {
  useFrame();
  const st = useStudio.getState();
  const where = locate(st.project.screens, st.time);
  return (
    <div className={s.orbitHud}>
      <span>3D</span>
      <span className={s.faint}>{'rest' in where && where.rest ? where.rest.name : 'In flight'}</span>
    </div>
  );
}

/* ========================================================== group box === */

/** One box round everything selected: its corners scale them all, its knob turns them all, about its centre. */
function GroupBox({ sel, pane, onScale, onRotate }: { sel: string[]; pane: Rect; onScale: (e: React.PointerEvent, c: { x: number; y: number }) => void; onRotate: (e: React.PointerEvent, c: { x: number; y: number }) => void }) {
  const world = stage.world;
  const st = useStudio.getState();
  if (!world) return null;
  const pts = sel.flatMap((id) => world.corners(id, pane) ?? []);
  if (!pts.length) return null;
  // Nothing to move if every one is locked
  if (sel.every((id) => st.project.layers.find((l) => l.id === id)?.locked)) return null;
  const x0 = Math.min(...pts.map((p) => p.x)) - 6, x1 = Math.max(...pts.map((p) => p.x)) + 6;
  const y0 = Math.min(...pts.map((p) => p.y)) - 6, y1 = Math.max(...pts.map((p) => p.y)) + 6;
  const c = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  const knob = { x: c.x, y: y0 - 22 };
  return (
    <g className={s.handles}>
      <polygon points={`${x0},${y0} ${x1},${y0} ${x1},${y1} ${x0},${y1}`} strokeDasharray="5 3" />
      <line x1={c.x} y1={y0} x2={knob.x} y2={knob.y} />
      <circle cx={knob.x} cy={knob.y} r={5} className={s.knob} onPointerDown={(e) => onRotate(e, c)} />
      {[
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
      ].map(([x, y], i) => (
        <rect key={i} x={x - 4.5} y={y - 4.5} width={9} height={9} className={s.corner} style={{ cursor: i % 2 ? 'nesw-resize' : 'nwse-resize' }} onPointerDown={(e) => onScale(e, c)} />
      ))}
    </g>
  );
}

/* ================================================================ holes === */

/**
 * The holes of a selected card, outlined on the screen so they can be dragged
 * into place. The card is a flat plane, so its corners map each hole across it.
 */
function HoleOutlines({ id, pane, onGrab }: { id: string; pane: Rect; onGrab: (d: Drag) => void }) {
  const st = useStudio.getState();
  const layer = st.project.layers.find((l) => l.id === id);
  const world = stage.world;
  if (!layer || layer.source.kind !== 'paper' || !layer.source.holes?.length || layer.locked || !world) return null;
  const pts = world.corners(id, pane);
  if (!pts) return null;
  const src: PaperSource = layer.source;
  const thread = layer.thread ?? 0;
  const H = src.h + thread;
  // Card (u, v) in 0–1, v down, to the pane: bilinear across the projected corners (TL, TR, BR, BL)
  const at = (u: number, v: number) => {
    const vv = (thread + v * src.h) / H;
    const [a, b, c, d] = pts;
    return {
      x: a.x * (1 - u) * (1 - vv) + b.x * u * (1 - vv) + c.x * u * vv + d.x * (1 - u) * vv,
      y: a.y * (1 - u) * (1 - vv) + b.y * u * (1 - vv) + c.y * u * vv + d.y * (1 - u) * vv,
    };
  };
  const grab = (e: React.PointerEvent, h: Hole, corner?: { x: number; y: number }) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const o = at(h.x, h.y), u1 = at(h.x + 0.01, h.y), v1 = at(h.x, h.y + 0.01);
    onGrab({
      kind: 'hole',
      layer: id,
      hole: h.id,
      x: e.clientX,
      y: e.clientY,
      start: { x: h.x, y: h.y, w: h.w, h: h.h },
      eu: { x: (u1.x - o.x) * 100, y: (u1.y - o.y) * 100 },
      ev: { x: (v1.x - o.x) * 100, y: (v1.y - o.y) * 100 },
      corner,
      tag: `hole-${uid()}`,
    });
  };
  return (
    <g className={s.holes}>
      {(src.holes ?? []).map((h) => {
        const ring = holeOutline(h, src.w, src.h);
        const step = Math.max(1, Math.floor(ring.length / 96));
        const poly = ring
          .filter((_, i) => i % step === 0)
          .map(([x, y]) => at(x / src.w, y / src.h))
          .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
          .join(' ');
        const b = holeBox(h, src.w, src.h);
        // Its corners resize it about its centre
        const corners = [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].map(([sx, sy]) => ({ sx, sy, p: at((b.x + ((sx + 1) / 2) * b.w) / src.w, (b.y + ((sy + 1) / 2) * b.h) / src.h) }));
        return (
          <g key={h.id}>
            <polygon points={poly} onPointerDown={(e) => grab(e, h)} />
            {corners.map(({ sx, sy, p }) => (
              <rect
                key={`${sx}${sy}`}
                x={p.x - 3.5}
                y={p.y - 3.5}
                width={7}
                height={7}
                className={s.corner}
                style={{ cursor: sx === sy ? 'nwse-resize' : 'nesw-resize' }}
                onPointerDown={(e) => grab(e, h, { x: sx, y: sy })}
              />
            ))}
          </g>
        );
      })}
    </g>
  );
}
