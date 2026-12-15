'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { Compass, CornerDownRight, Pause, Play, Plus } from 'lucide-react';
import { cameraAt, locate, pageAt, poseAt } from './anim';
import { findAsset, readImageFile } from './assets';
import { uid, type CameraPose, type Hole, type Layer, type PaperSource, type Project } from './model';
import { holeBox, outline } from './make';
import { atDistance, framePoint, placeAsset, placeCutout } from './place';
import { disk } from './persist';
import { selectedLayerIds, useStudio } from './store';
import { World, type Board, type Rect } from './world';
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
export const stage: { world: World | null; screenRect: () => DOMRect | null } = { world: null, screenRect: () => null };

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
    // Present keeps idle loops (sway, float…) going while it rests on a screen: they run on the time plus however long it has rested
    let rested = 0;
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
      if (!st.present) rested = 0;
      else if (!st.playing) rested += dt * st.speed;
      const idleT = st.time + rested;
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
      world.pose(st.time, eye, sel, true, idleT);
      if (sr && sr.w > 0) {
        const board = boardFor(st, sr);
        world.aimScreen(eye, sr, board);
        world.render('screen', sr, H, { showHelpers: false, eye, gizmoOn: false });
        const turn = st.fly ? null : pageAt(st.project, st.time);
        if (turn) world.renderPageTurn(turn, sr, H, board, st.time, eye, sel, idleT);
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

export async function addUpload(file: File, at?: { x: number; y: number }) {
  const st = useStudio.getState();
  try {
    const { dataUrl, w, h } = await readImageFile(file);
    const src = (await disk.upload(file)) ?? dataUrl;
    const asset = { id: uid('u_'), kind: 'upload' as const, name: file.name.replace(/\.[^.]+$/, ''), src, w, h };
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
  /** Moving a hole across its card: screen px per card fraction along u and v, at the start */
  | { kind: 'hole'; layer: string; hole: string; x: number; y: number; start: { x: number; y: number }; eu: { x: number; y: number }; ev: { x: number; y: number }; tag: string };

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
    if (!hit) {
      // Empty space only deselects; double-click refits the frame. Moving the board takes Space-drag
      st.select({ kind: 'none' });
      if (e.detail >= 2) useStudio.setState({ board: { zoom: 0, x: 0, y: 0 } });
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
        return [{ id, x: p.x, y: p.y, d: Math.max(1, eye.z - p.z) }];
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
      const holes = (src.holes ?? []).map((h) => (h.id === d.hole ? { ...h, x: Math.round((d.start.x + du) * 1000) / 1000, y: Math.round((d.start.y + dv) * 1000) / 1000 } : h));
      st.updateLayer(l.id, { source: { ...src, holes } }, d.tag);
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
    drag.current = null;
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
        {!st.playing && world && sel.length === 1 && <HoleOutlines id={sel[0]} pane={pane} onGrab={(g) => (drag.current = g)} />}
      </svg>
      {empty && (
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
  const grab = (e: React.PointerEvent, h: Hole) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const o = at(h.x, h.y), u1 = at(h.x + 0.01, h.y), v1 = at(h.x, h.y + 0.01);
    onGrab({
      kind: 'hole',
      layer: id,
      hole: h.id,
      x: e.clientX,
      y: e.clientY,
      start: { x: h.x, y: h.y },
      eu: { x: (u1.x - o.x) * 100, y: (u1.y - o.y) * 100 },
      ev: { x: (v1.x - o.x) * 100, y: (v1.y - o.y) * 100 },
      tag: `hole-${uid()}`,
    });
  };
  return (
    <g className={s.holes}>
      {(src.holes ?? []).map((h) => {
        const b = holeBox(h, src.w, src.h);
        const ring = outline(h.shape, b.w, b.h);
        const step = Math.max(1, Math.floor(ring.length / 64));
        const poly = ring
          .filter((_, i) => i % step === 0)
          .map(([x, y]) => at((b.x + x) / src.w, (b.y + y) / src.h))
          .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
          .join(' ');
        return <polygon key={h.id} points={poly} onPointerDown={(e) => grab(e, h)} />;
      })}
    </g>
  );
}
