'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { AppWindow, Copy, Eye, EyeOff, Hand, Pause, Play, Plus, Redo2, RotateCcw, ScanEye, Scissors, Trash2, Undo2, X } from 'lucide-react';
import { AdjustSliders, PRESETS } from './Adjust';
import { EASES } from './anim';
import { buildPiece, sourceSize, thumbOf, usePlates } from './assets';
import { DialSlider, Folder } from './controls';
import { sampleOf } from './data';
import { INK_SWATCHES, newLayer, PAPER_SWATCHES, tidyAdjust, uid, type Adjust, type AdjustId, type Asset, type Idle, type InsideProp, type Layer, type Project, type ShapeId, type WindowKit, type WindowLayer, type WindowShape, type WindowTemplate } from './model';
import { useLook } from './look';
import { SHAPES, TEXT_DEFAULT } from './place';
import { pastedImages, uploadAsset } from './Stage';
import { useStudio } from './store';
import {
  bookFor,
  depthScale,
  easedEnter,
  hitTest,
  kitOf,
  newKit,
  newTemplate,
  renderWindows,
  SLOT_NAMES,
  viewInto,
  WINDOW_SHAPES,
  windowTemplates,
  type Placement,
  type Scene,
  type SlotView,
} from './windows';
import s from './diorama.module.css';
import w from './windows.module.css';

/**
 * Genre windows: make a scene for each kind of genre, see it through its
 * torn window, and step through it to full screen. The move in is worked out
 * for you (the camera pushes through the hole until it covers the frame);
 * drag layers while Inside is on to give them a move of their own.
 */

type Tab = 'templates' | 'genres';
type Pt = { x: number; y: number };

const IDLES: Idle[] = ['none', 'sway', 'float', 'breathe', 'drift', 'bob', 'flutter', 'flicker'];

/* --------------------------------------------------------------- editing -- */

const st = () => useStudio.getState();

function editKit(fn: (k: WindowKit) => WindowKit, tag?: string) {
  st().edit((p) => ({ ...p, windows: fn(p.windows ?? newKit()) }), tag);
}
function editTemplate(id: string, fn: (t: WindowTemplate) => WindowTemplate, tag?: string) {
  editKit((k) => ({ ...k, templates: k.templates.map((t) => (t.id === id ? fn(t) : t)) }), tag);
}
function editLayer(tid: string, lid: string, fn: (l: WindowLayer) => WindowLayer, tag?: string) {
  editTemplate(tid, (t) => ({ ...t, layers: t.layers.map((l) => (l.id === lid ? fn(l) : l)) }), tag);
}

/** Sets a value in the window, or inside (where matching the window drops the override) */
function setValue(l: WindowLayer, prop: InsideProp, v: number, inside: boolean): WindowLayer {
  if (!inside) return { ...l, [prop]: v };
  const next = { ...l.inside };
  if (Math.abs(v - l[prop]) < 1e-6) delete next[prop];
  else next[prop] = v;
  return { ...l, inside: Object.keys(next).length ? next : undefined };
}

/**
 * Adds a layer to a template `depth` behind the page, sized to `width` frame
 * px as seen through the window, or (cover) to fill the whole screen once
 * inside. Type reads at its own size. `assets`, new plates the layer shows,
 * join the book in the same edit, so one undo takes both away. Returns the
 * new layer's id.
 */
function addLayer(project: Project, template: WindowTemplate, slot: number, name: string, source: Layer['source'], depth: number, size: { width?: number; cover?: boolean }, extra: Partial<Layer> = {}, assets: Asset[] = []): string {
  const l = newLayer({ name, source, x: 0, y: 0, z: -depth, shadow: 1, ...extra }) as WindowLayer;
  const genre = template.genres[0] ?? template.name;
  if (assets.length) project = { ...project, assets: [...project.assets, ...assets] };
  const box = sourceSize(l, bookFor(project, genre, '34'));
  if (source.kind === 'text') l.scale = round(1 / depthScale(1, depth), 3);
  else if (size.cover) {
    const kIn = depthScale(viewInto(kitOf(project), slot, template, 1, project.frame.w, project.frame.h).kp, depth);
    l.scale = round(Math.max(project.frame.w / (box.w * kIn), project.frame.h / (box.h * kIn)) * 1.04, 3);
  } else l.scale = round((size.width ?? 160) / (box.w * depthScale(1, depth)), 3);
  st().edit((p) => {
    const k = p.windows ?? newKit();
    return {
      ...p,
      assets: assets.length ? [...p.assets, ...assets] : p.assets,
      windows: { ...k, templates: k.templates.map((t) => (t.id === template.id ? { ...t, layers: [...t.layers, l] } : t)) },
    };
  });
  return l.id;
}

/** A plate added whole: far back, filling the screen once you're inside */
const addPlate = (project: Project, template: WindowTemplate, slot: number, a: Asset, isNew = false) =>
  addLayer(project, template, slot, a.name, { kind: 'asset', id: a.id }, 1000, { cover: true }, {}, isNew ? [a] : []);

/** Opens the cutting table over the tool: on a plate, a piece to re-cut, or a layer to turn into its piece */
const openCut = (assetId: string, cutoutId: string | null = null, layerId?: string) => st().set('cut', { assetId, cutoutId, layerId });

const valueIn = (l: WindowLayer, prop: InsideProp, inside: boolean) => (inside ? (l.inside?.[prop] ?? l[prop]) : l[prop]);

const sameLook = (a: Adjust | undefined, b: Adjust | undefined) => JSON.stringify(tidyAdjust(a ?? {}) ?? {}) === JSON.stringify(tidyAdjust(b ?? {}) ?? {});

const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

/* ----------------------------------------------------------------- tween -- */

/** Linear progress through a step in, 0–1, played or scrubbed. The ease is applied when drawing. */
function useTween() {
  const [raw, setRaw] = useState(0);
  const [moving, setMoving] = useState(false);
  const now = useRef(0);
  const raf = useRef(0);
  const set = useCallback((v: number) => {
    cancelAnimationFrame(raf.current);
    raf.current = 0;
    now.current = v;
    setRaw(v);
    setMoving(false);
  }, []);
  const play = useCallback((to: number, seconds: number, done?: () => void) => {
    cancelAnimationFrame(raf.current);
    const from = now.current;
    const span = Math.abs(to - from) * seconds * 1000;
    const start = performance.now();
    setMoving(true);
    const tick = (t: number) => {
      const f = span > 0 ? Math.min(1, (t - start) / span) : 1;
      now.current = from + (to - from) * f;
      setRaw(now.current);
      if (f < 1) raf.current = requestAnimationFrame(tick);
      else {
        raf.current = 0;
        setMoving(false);
        done?.();
      }
    };
    raf.current = requestAnimationFrame(tick);
  }, []);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  return { raw, set, play, moving };
}

/* ================================================================== tool */

export default function GenreWindows() {
  const project = useStudio((x) => x.project);
  const kit = kitOf(project);
  const sample = sampleOf(project);
  const [tab, setTab] = useState<Tab>('templates');
  const [tid, setTid] = useState<string | null>(kit.templates[0]?.id ?? null);
  const [lid, setLid] = useState<string | null>(null);
  const [slot, setSlot] = useState(0);
  const [xray, setXray] = useState(false);
  const [plain, setPlain] = useState(false);
  const [enterSlot, setEnterSlot] = useState(0);
  const tween = useTween();
  const { raw } = tween;

  const template = kit.templates.find((t) => t.id === tid) ?? kit.templates[0] ?? null;
  const layer = template?.layers.find((l) => l.id === lid) ?? null;
  const inside = raw >= 0.5;

  // The top genres, as the reader's data gives them
  const genres = [1, 2, 3].map((n) => ({ genre: sample[`genre${n}`] ?? '', pct: sample[`genre${n}Pct`] ?? '' }));
  const matched = windowTemplates(kit, genres.map((g) => g.genre));

  const pick = (id: string | null) => {
    setTid(id);
    setLid(null);
    tween.set(0);
  };
  const switchTab = (t: Tab) => {
    setTab(t);
    tween.set(0);
  };

  // Shadows used to start at 0 or ½; windows are lit as a diorama now, so bring every layer up to a full one, once
  useEffect(() => {
    const k = st().project.windows;
    if (!k || k.fullShadow) return;
    editKit((kit) => ({ ...kit, fullShadow: true, templates: kit.templates.map((t) => ({ ...t, layers: t.layers.map((l) => ({ ...l, shadow: 1 })) })) }));
  }, []);

  // Colour used to have a separate inside look; now there's one. Fold any left in the book into it, once
  useEffect(() => {
    type Old = { insideLook?: Adjust; insideGrade?: Adjust };
    const k = st().project.windows;
    if (!k?.templates.some((t) => (t as Old).insideGrade || t.layers.some((l) => (l as Old).insideLook))) return;
    editKit((kit) => ({
      ...kit,
      templates: kit.templates.map((t) => {
        const { insideGrade, ...rest } = t as WindowTemplate & Old;
        return {
          ...rest,
          // An inside look made where the window had none was the only look made: keep it
          grade: tidyAdjust(rest.grade ?? {}) ? rest.grade : tidyAdjust(insideGrade ?? {}),
          layers: rest.layers.map((l) => {
            const { insideLook, ...lr } = l as WindowLayer & Old;
            return { ...lr, adjust: tidyAdjust(lr.adjust ?? {}) ? lr.adjust : tidyAdjust(insideLook ?? {}) };
          }),
        };
      }),
    }));
  }, []);

  /* ----------------------------------------------------- the scene */
  const scene = useMemo<Omit<Scene, 'px' | 'time' | 'onReady'>>(() => {
    const W = project.frame.w, H = project.frame.h;
    if (tab === 'templates') {
      const slots: (SlotView | null)[] = kit.slots.map(() => null);
      if (template) slots[slot] = { template, genre: template.genres[0] ?? template.name, book: bookFor(project, template.genres[0] ?? template.name, genres[0].pct) };
      return { W, H, kit, slots, active: template ? slot : null, u: easedEnter(template, raw), selected: lid, page: !xray, plain };
    }
    const slots = kit.slots.map((_, i): SlotView | null => {
      const g = genres[i];
      if (!g?.genre.trim()) return null;
      return { template: matched[i], genre: g.genre, book: bookFor(project, g.genre, g.pct) };
    });
    const t = matched[enterSlot];
    return { W, H, kit, slots, active: raw > 0 && t ? enterSlot : null, u: easedEnter(t, raw), selected: null, page: true, plain };
    // genres and matched are rebuilt from project each render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, kit, tab, template, slot, raw, lid, xray, enterSlot, plain]);

  const duration = (tab === 'templates' ? template : matched[enterSlot])?.enter.duration ?? 1.2;
  const toggle = () => tween.play(raw >= 0.999 ? 0 : 1, duration);

  /* ----------------------------------------------- pointer on stage */
  // A press on the page that barely moves; one that moves looks around instead
  const onTap = (pt: Pt) => {
    if (tab === 'genres') {
      if (raw > 0) {
        tween.play(0, duration);
        return null;
      }
      const i = kit.slots.findIndex((sl, j) => scene.slots[j] && Math.abs(pt.x - sl.x * scene.W) < (sl.w * scene.W) / 2 && Math.abs(pt.y - sl.y * scene.H) < (sl.h * scene.H) / 2);
      if (i >= 0 && matched[i]) {
        setEnterSlot(i);
        tween.play(1, matched[i]!.enter.duration);
      }
    }
  };
  const onDown = (pt: Pt, placements: Placement[], e: React.PointerEvent): ((pt: Pt) => void) | null => {
    if (tab === 'genres' || !template) return null;
    const hit = hitTest(placements, pt.x, pt.y);
    if (!hit) {
      setLid(null);
      return null;
    }
    const l = template.layers.find((x) => x.id === hit.layer);
    if (!l) return null;
    setLid(l.id);
    if (l.locked) return null;
    // A drag edits whichever end it's nearer
    const atInside = raw >= 0.5;
    tween.set(atInside ? 1 : 0);
    const x0 = valueIn(l, 'x', atInside), y0 = valueIn(l, 'y', atInside);
    const tag = `wdrag-${l.id}-${atInside}-${e.timeStamp}`;
    return (p: Pt) => {
      const dx = (p.x - pt.x) / hit.k, dy = -(p.y - pt.y) / hit.k;
      editLayer(template.id, l.id, (cur) => setValue(setValue(cur, 'x', round(x0 + dx, 1), atInside), 'y', round(y0 + dy, 1), atInside), tag);
    };
  };

  // A piece saved with "Place" on the cutting table lands in this scene
  const placeRef = useRef<(cutoutId: string) => void>(() => {});
  useEffect(() => {
    placeRef.current = (cutoutId) => {
      // Read fresh: the piece was saved a moment ago, after this render
      const book = st().project;
      const c = book.cutouts.find((x) => x.id === cutoutId);
      const t = book.windows?.templates.find((x) => x.id === template?.id);
      if (!c || !t || tab !== 'templates') return;
      tween.set(0);
      setLid(addLayer(book, t, slot, c.name, { kind: 'cutout', id: c.id }, 250, { width: 140 }));
    };
  });
  useEffect(() => {
    const on = (e: Event) => placeRef.current((e as CustomEvent<{ cutoutId: string }>).detail.cutoutId);
    window.addEventListener('diorama:place-cutout', on);
    return () => window.removeEventListener('diorama:place-cutout', on);
  }, []);

  /* ------------------------------------------ dropped or pasted images */
  // They join the book's own plates (so they're in the Add menu to cut from) and go into the template whole, like a plate clicked there
  const imagesRef = useRef<(files: File[]) => Promise<void>>(async () => {});
  useEffect(() => {
    imagesRef.current = async (files) => {
      let last: string | null = null;
      for (const f of files) {
        let a: Asset;
        try {
          a = await uploadAsset(f);
        } catch (err) {
          toast.error(`Couldn't add ${f.name}`, { description: err instanceof Error ? err.message : undefined });
          continue;
        }
        // Read fresh: an upload takes a moment, and the book may have moved on
        const book = st().project;
        const t = book.windows?.templates.find((x) => x.id === template?.id);
        if (!t) {
          st().edit((p) => ({ ...p, assets: [...p.assets, a] }));
          toast.success(`Added ${a.name} to your plates`, { description: 'Make a template to put it in a window.' });
          continue;
        }
        last = addPlate(book, t, slot, a, true);
        toast.success(`Added ${a.name}`);
      }
      if (!last) return;
      if (tab !== 'templates') setTab('templates');
      // Stay on whichever view you pasted in: the window or inside
      setLid(last);
    };
  });
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t instanceof HTMLInputElement ? !['range', 'checkbox', 'color', 'button'].includes(t.type) : t?.tagName === 'TEXTAREA' || t?.tagName === 'SELECT' || !!t?.isContentEditable;
      if (st().cut || typing || !e.clipboardData) return;
      const images = pastedImages(e.clipboardData);
      if (!images) return;
      e.preventDefault();
      images.then((files) => imagesRef.current(files));
    };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  }, []);
  const [dropping, setDropping] = useState(false);
  const hasFiles = (e: React.DragEvent) => e.dataTransfer.types.includes('Files');

  /* -------------------------------------------------------- keys */
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keyRef.current = (e: KeyboardEvent) => {
      // The cutting table, open over the tool, has its own keys
      if (st().cut) return;
      const t = e.target as HTMLElement | null;
      const typing = t instanceof HTMLInputElement ? !['range', 'checkbox', 'color', 'button'].includes(t.type) : t?.tagName === 'TEXTAREA' || t?.tagName === 'SELECT';
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        if (typing) return;
        e.preventDefault();
        if (e.shiftKey) st().redo();
        else st().undo();
        return;
      }
      if (typing) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (lid) setLid(null);
        else st().set('windows', false);
      } else if ((e.key === 'Backspace' || e.key === 'Delete') && template && layer) {
        e.preventDefault();
        removeLayer(template, layer.id);
        setLid(null);
      } else if (mod && e.key.toLowerCase() === 'd' && template && layer) {
        e.preventDefault();
        setLid(duplicateLayer(template, layer));
      } else if (e.key === ' ') {
        e.preventDefault();
        toggle();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        if (!(template && layer)) return;
        e.preventDefault();
        const d = (e.shiftKey ? 10 : 1) * (e.key === 'ArrowRight' ? 1 : -1);
        editLayer(template.id, layer.id, (l) => setValue(l, 'x', valueIn(l, 'x', inside) + d, inside), `wnudge-${layer.id}`);
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        if (!(template && layer)) return;
        e.preventDefault();
        const d = (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
        editLayer(template.id, layer.id, (l) => setValue(l, 'y', valueIn(l, 'y', inside) + d, inside), `wnudge-${layer.id}`);
      }
    };
  });
  useEffect(() => {
    const down = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, []);

  return (
    <div
      className={w.root}
      role="dialog"
      aria-label="Genre windows"
      // Anywhere in the tool takes a dropped image, rather than the browser opening it
      onDragOver={(e) => {
        if (!hasFiles(e) || st().cut) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setDropping(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(e) => {
        setDropping(false);
        if (!hasFiles(e) || st().cut) return;
        e.preventDefault();
        const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'));
        if (files.length) imagesRef.current(files);
        else toast.error('Only images can go in a window', { description: 'Drop a PNG, JPEG, WebP or GIF.' });
      }}
    >
      <header className={w.bar}>
        <AppWindow size={15} />
        <span className={w.title}>Genre windows</span>
        <div className={s.seg}>
          <button className={s.segItem} data-on={tab === 'templates'} onClick={() => switchTab('templates')}>
            Templates
          </button>
          <button className={s.segItem} data-on={tab === 'genres'} onClick={() => switchTab('genres')}>
            Top genres
          </button>
        </div>
        <div className={s.spacer} />
        <button className={s.iconBtn} onClick={() => st().undo()} title="Undo (⌘Z)">
          <Undo2 size={14} />
        </button>
        <button className={s.iconBtn} onClick={() => st().redo()} title="Redo (⇧⌘Z)">
          <Redo2 size={14} />
        </button>
        <button className={s.btn} onClick={() => st().set('windows', false)} title="Back to the studio (Esc)">
          <X size={13} /> Done
        </button>
      </header>

      <aside className={w.left}>
        {tab === 'templates' ? (
          <>
            <TemplateList kit={kit} current={template?.id ?? null} onPick={pick} sample={sample} />
            {template && <LayerList template={template} current={lid} onPick={setLid} project={project} slot={slot} />}
          </>
        ) : (
          <GenreData genres={genres} matched={matched} kit={kit} onEdit={(id) => (switchTab('templates'), pick(id))} />
        )}
      </aside>

      <main className={w.center}>
        <WindowStage scene={scene} onDown={onDown} onTap={onTap} dropping={dropping} hint={tab === 'genres'} />
        <div className={w.transport}>
          <button className={`${s.btn} ${w.playBtn}`} onClick={toggle} disabled={tab === 'genres' && !matched[enterSlot]} title="Step in / out (Space)">
            {tween.moving ? <Pause size={13} /> : <Play size={13} />}
            {raw >= 0.999 ? 'Step out' : 'Step in'}
          </button>
          <div className={s.seg}>
            <button className={s.segItem} data-on={raw < 0.5} onClick={() => tween.set(0)} title="Edit the scene as it shows through the window">
              Window
            </button>
            <button className={s.segItem} data-on={raw >= 0.5} onClick={() => tween.set(1)} title="Edit the scene once you're inside: anything you move here gets its own move in">
              Inside
            </button>
          </div>
          <input
            className={w.scrub}
            type="range"
            min={0}
            max={1000}
            value={Math.round(raw * 1000)}
            onChange={(e) => tween.set(Number(e.target.value) / 1000)}
            aria-label="Scrub the step in"
          />
          <span className={`${s.mono} ${w.time}`}>
            {(raw * duration).toFixed(2)}s / {duration.toFixed(1)}s
          </span>
          <div className={s.divider} />
          {tab === 'templates' ? (
            <>
              <span className={s.label}>In the</span>
              <div className={s.seg}>
                {SLOT_NAMES.map((n, i) => (
                  <button key={n} className={s.segItem} data-on={slot === i} onClick={() => (setSlot(i), tween.set(0))} title={`Preview it as genre ${i + 1}, the ${n.toLowerCase()} window`}>
                    {n}
                  </button>
                ))}
              </div>
              <button className={s.iconBtn} data-on={xray} onClick={() => setXray((v) => !v)} title="See the whole scene, without the page over it">
                <ScanEye size={14} />
              </button>
            </>
          ) : (
            <>
              <span className={s.label}>Into the</span>
              <div className={s.seg}>
                {SLOT_NAMES.map((n, i) => (
                  <button key={n} className={s.segItem} data-on={enterSlot === i} disabled={!matched[i]} onClick={() => (setEnterSlot(i), tween.set(0))}>
                    {n}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </main>

      <aside className={w.right}>
        {tab === 'templates' ? (
          template ? (
            <>
              {layer && <LayerInspector template={template} layer={layer} inside={inside} onGone={() => setLid(null)} onDuplicate={(id) => setLid(id)} onCompare={setPlain} />}
              <TemplateInspector template={template} kit={kit} onGone={() => pick(null)} onCompare={setPlain} />
            </>
          ) : (
            <p className={`${s.hint} ${w.pad}`}>Make a template to start: each one is a scene for a kind of genre, seen through its own torn window.</p>
          )
        ) : (
          <PageInspector kit={kit} />
        )}
      </aside>
    </div>
  );
}

/* ================================================================= stage */

function WindowStage({
  scene,
  onDown,
  onTap,
  dropping,
  hint,
}: {
  scene: Omit<Scene, 'px' | 'time' | 'onReady'>;
  /** A press on a layer to drag it; null leaves the press to look around, or to tap */
  onDown: (pt: Pt, placements: Placement[], e: React.PointerEvent) => ((pt: Pt) => void) | null;
  onTap: (pt: Pt) => void;
  dropping: boolean;
  /** Show the viewer how to look around, where tilting the phone can't */
  hint: boolean;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const placements = useRef<Placement[]>([]);
  const latest = useRef(scene);
  const [fit, setFit] = useState(0);
  const { W, H } = scene;
  const look = useLook(W);
  const [looking, setLooking] = useState(false);
  const sample = look.sample;

  useEffect(() => {
    latest.current = scene;
  });

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setFit(Math.max(0.1, Math.min((r.width - 48) / W, (r.height - 40) / H)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [W, H]);

  // Drawn every frame, so idle loops keep moving
  useEffect(() => {
    const c = canvas.current;
    if (!c || !fit) return;
    const ctx = c.getContext('2d')!;
    let raf = 0;
    const draw = (now: number) => {
      const dpr = window.devicePixelRatio || 1;
      const px = fit * dpr;
      const bw = Math.round(W * px), bh = Math.round(H * px);
      if (c.width !== bw || c.height !== bh) {
        c.width = bw;
        c.height = bh;
      }
      placements.current = renderWindows(ctx, { ...latest.current, px, time: now / 1000, onReady: () => {}, look: sample(now) });
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [fit, W, H, sample]);

  const toFrame = (e: { clientX: number; clientY: number }): Pt => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const at = toFrame(e);
    const layerMove = onDown(at, placements.current, e);
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    // Off any layer, a drag looks around the scene and a press that stays put is a tap
    let far = false;
    const move =
      layerMove ??
      ((p: Pt) => {
        const dx = p.x - at.x, dy = p.y - at.y;
        if (!far && Math.hypot(dx, dy) * fit < 6) return;
        if (!far) setLooking(true);
        far = true;
        look.drag({ x: dx, y: dy });
      });
    const onMove = (ev: PointerEvent) => move(toFrame(ev));
    const onUp = (ev: PointerEvent) => {
      if (!layerMove) {
        look.release();
        setLooking(false);
        if (!far && ev.type === 'pointerup') onTap(at);
      }
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
  };

  return (
    <div className={w.stage} ref={wrap}>
      <div className={w.frame} style={{ width: W * fit, height: H * fit }}>
        <canvas ref={canvas} className={w.canvas} data-drop={dropping} data-look={hint} data-looking={looking} style={{ width: W * fit, height: H * fit }} onPointerDown={down} />
        {hint && look.mode === 'drag' && (
          <div className={w.lookHint} data-gone={!look.hinting} aria-hidden={!look.hinting}>
            <Hand size={13} className={w.lookHand} />
            Drag to tilt
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================ left: lists */

function TemplateList({ kit, current, onPick, sample }: { kit: WindowKit; current: string | null; onPick: (id: string | null) => void; sample: Record<string, string> }) {
  const add = () => {
    const shape = WINDOW_SHAPES[kit.templates.length % 3].id;
    const t = newTemplate('New genre', [], shape, kit.templates.length);
    editKit((k) => ({ ...k, templates: [...k.templates, t] }));
    onPick(t.id);
  };
  const starter = () => {
    const names = [1, 2, 3].map((n) => sample[`genre${n}`]).filter(Boolean);
    const made = names.map((g, i) => newTemplate(g, [g], WINDOW_SHAPES[i % 3].id, i));
    const other = newTemplate('Any other genre', [], 'pane', 3);
    editKit((k) => ({ ...k, templates: [...k.templates, ...made, other], fallback: k.fallback ?? other.id }));
    onPick(made[0]?.id ?? other.id);
  };
  return (
    <section className={s.section}>
      <h3 className={s.sectionTitle}>
        Templates
        <button className={s.iconBtn} onClick={add} title="New template">
          <Plus size={14} />
        </button>
      </h3>
      {!kit.templates.length && (
        <>
          <p className={s.hint}>One scene per kind of genre. Each shows through a torn window, then opens out to the whole screen when it&rsquo;s tapped.</p>
          <button className={s.btn} onClick={starter}>
            Start from the sample&rsquo;s genres
          </button>
        </>
      )}
      <div className={w.list}>
        {kit.templates.map((t) => (
          <button key={t.id} className={w.item} data-on={t.id === current} onClick={() => onPick(t.id)}>
            <ShapeGlyph shape={t.shape} color={t.backdrop} />
            <span className={w.itemText}>
              <span className={s.ellipsis}>{t.name}</span>
              <span className={`${s.faint} ${s.ellipsis}`}>{kit.fallback === t.id ? 'Any other genre' : t.genres.join(', ') || 'No genres yet'}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

function ShapeGlyph({ shape, color }: { shape: WindowShape; color: string }) {
  const d = shape === 'dome' ? 'M2 13 V8 A8 6 0 0 1 18 8 V13 Z' : shape === 'oval' ? 'M10 3 A8 5.5 0 1 1 9.99 3 Z' : 'M2 3 H18 V13 H2 Z';
  return (
    <svg className={w.glyph} viewBox="0 0 20 16" aria-hidden>
      <path d={d} fill={color} stroke="rgba(255,255,255,0.35)" strokeWidth="1" />
    </svg>
  );
}

function LayerList({ template, current, onPick, project, slot }: { template: WindowTemplate; current: string | null; onPick: (id: string) => void; project: Project; slot: number }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  // Front to back, as they stack
  const layers = [...template.layers].sort((a, b) => b.z - a.z);
  return (
    <section className={s.section}>
      <h3 className={s.sectionTitle}>
        Layers
        <span className={w.addWrap}>
          <button
            className={s.btn}
            onClick={(e) => {
              // Fixed to the button, so the panel's scrolling doesn't clip it
              const r = e.currentTarget.getBoundingClientRect();
              setMenu((m) => (m ? null : { x: r.left, y: r.bottom + 6 }));
            }}
            aria-expanded={!!menu}
          >
            <Plus size={13} /> Add
          </button>
          {menu && <AddMenu at={menu} template={template} project={project} slot={slot} onClose={() => setMenu(null)} onAdded={onPick} />}
        </span>
      </h3>
      <div className={w.list}>
        {layers.map((l) => (
          <div key={l.id} className={w.layerRow} data-on={l.id === current} data-hidden={l.hidden}>
            <button className={w.layerName} onClick={() => onPick(l.id)}>
              <span className={s.ellipsis}>{l.name}</span>
              {l.inside && <span className={w.moves} title="Has its own move once inside" />}
              <span className={`${s.mono} ${s.faint}`}>{Math.round(-l.z)}</span>
            </button>
            <button className={s.iconBtn} onClick={() => editLayer(template.id, l.id, (x) => ({ ...x, hidden: !x.hidden }))} title={l.hidden ? 'Show' : 'Hide'}>
              {l.hidden ? <EyeOff size={13} /> : <Eye size={13} />}
            </button>
          </div>
        ))}
      </div>
      {!!layers.length && <p className={s.hint}>Front to back. The number is how far behind the page it stands: the further back, the less it grows as you step in.</p>}
    </section>
  );
}

/* --------------------------------------------------------------- add menu */

function AddMenu({ at, template, project, slot, onClose, onAdded }: { at: { x: number; y: number }; template: WindowTemplate; project: Project; slot: number; onClose: () => void; onAdded: (id: string) => void }) {
  const plates = usePlates();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest?.(`.${w.addWrap}`)) onClose();
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [onClose]);

  /**
   * Adds a layer `depth` behind the page, sized to `width` frame px as seen
   * through the window, or (cover) to fill the whole screen once inside.
   */
  const add = (name: string, source: Layer['source'], depth: number, size: { width?: number; cover?: boolean }, extra: Partial<Layer> = {}) => {
    onAdded(addLayer(project, template, slot, name, source, depth, size, extra));
    onClose();
  };
  const cut = (assetId: string, cutoutId: string | null = null) => {
    onClose();
    openCut(assetId, cutoutId);
  };

  const scenery: ShapeId[] = ['hill', 'wave', 'cloud', 'star', 'arch', 'circle', 'rounded', 'rect'];
  const own = project.assets;
  return (
    <div className={w.menu} ref={ref} role="menu" style={{ top: at.y, left: at.x }}>
      <div className={w.menuGroup}>Scenery</div>
      <div className={w.chips}>
        {scenery.map((id) => {
          const def = SHAPES.find((x) => x.id === id)!;
          return (
            <button
              key={id}
              className={w.chip}
              onClick={() => add(def.label, { kind: 'paper', w: def.w, h: def.h, color: id === 'cloud' ? '#fffaf0' : id === 'wave' ? '#33476b' : id === 'star' ? '#c99b3b' : '#5a6b3a', shape: id, edge: 'deckle' }, 500, { width: id === 'hill' || id === 'wave' ? 380 : 120 }, { softness: 0.2 })}
            >
              {def.label}
            </button>
          );
        })}
      </div>
      <div className={w.menuGroup}>Type</div>
      <div className={w.chips}>
        <button className={w.chip} onClick={() => add('Genre', { ...TEXT_DEFAULT, text: '{genre}', size: 34, italic: true, width: 0 }, 120, { width: 200 })}>
          Genre name
        </button>
        <button className={w.chip} onClick={() => add('Share', { ...TEXT_DEFAULT, text: '{genrePct}% of your year', size: 22, width: 0 }, 120, { width: 160 })}>
          Share of the year
        </button>
        <button className={w.chip} onClick={() => add('Text', { ...TEXT_DEFAULT, text: 'Words', width: 0 }, 120, { width: 120 })}>
          Text
        </button>
      </div>
      {!!project.cutouts.length && (
        <>
          <div className={w.menuGroup}>Pieces</div>
          <div className={w.thumbs}>
            {project.cutouts.map((c) => (
              <div key={c.id} className={w.tile}>
                <button className={w.thumb} title={`${c.name}: click to add · ✂ to re-cut`} onClick={() => add(c.name, { kind: 'cutout', id: c.id }, 250, { width: 140 })}>
                  <PieceThumb project={project} layer={newLayer({ id: `thumb-${c.id}`, name: c.name, source: { kind: 'cutout', id: c.id } })} />
                </button>
                <button className={w.tileCut} onClick={() => cut(c.assetId, c.id)} title="Re-cut this piece">
                  <Scissors size={12} />
                </button>
              </div>
            ))}
          </div>
        </>
      )}
      <div className={w.menuGroup}>Plates · ✂ cuts a piece out, a click adds it whole to fill the screen once inside. Drop or paste (⌘V) your own images to add them</div>
      <div className={w.thumbs}>
        {[...own, ...plates].map((a: Asset) => (
          <div key={a.id} className={w.tile}>
            <button className={w.thumb} title={`${a.name}: click to add it whole · ✂ to cut a piece from it`} onClick={() => (onAdded(addPlate(project, template, slot, a)), onClose())} onDoubleClick={() => cut(a.id)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={thumbOf(a)} alt="" loading="lazy" />
            </button>
            <button className={w.tileCut} onClick={() => cut(a.id)} title="Cut a piece from this plate">
              <Scissors size={12} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function PieceThumb({ layer, project }: { layer: Layer; project: Project }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let live = true;
    buildPiece(layer, project)
      .then((p) => {
        const c = ref.current;
        if (!live || !c) return;
        const k = Math.min(c.width / p.canvas.width, c.height / p.canvas.height);
        const ctx = c.getContext('2d')!;
        ctx.clearRect(0, 0, c.width, c.height);
        ctx.drawImage(p.canvas, (c.width - p.canvas.width * k) / 2, (c.height - p.canvas.height * k) / 2, p.canvas.width * k, p.canvas.height * k);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
    // Rebuilt only when the piece itself changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layer.id]);
  return <canvas ref={ref} width={96} height={96} />;
}

/* ======================================================= left: top genres */

function GenreData({ genres, matched, kit, onEdit }: { genres: { genre: string; pct: string }[]; matched: (WindowTemplate | null)[]; kit: WindowKit; onEdit: (id: string) => void }) {
  const setSample = (key: string, v: string) => st().edit((p) => ({ ...p, sample: { ...p.sample, [key]: v } }), `wsample-${key}`);
  return (
    <section className={s.section}>
      <h3 className={s.sectionTitle}>Top genres</h3>
      <p className={s.hint}>The reader&rsquo;s top three, as the story will fill them in. Each finds the template that names it, else one for a kindred genre (horror finds the thriller&rsquo;s), else the one for any other genre. At least two of the three always show a scene made for a genre: if too few find their own, the lower windows borrow one nothing else is showing. Leave one blank to see fewer windows.</p>
      {genres.map((g, i) => (
        <div key={i} className={w.genre}>
          <div className={w.genreHead}>
            <span className={s.label}>
              {i + 1} · {SLOT_NAMES[i]}
            </span>
            {g.genre.trim() &&
              (matched[i] ? (
                <button className={w.match} onClick={() => onEdit(matched[i]!.id)} title="Edit this template">
                  <ShapeGlyph shape={matched[i]!.shape} color={matched[i]!.backdrop} /> {matched[i]!.name}
                </button>
              ) : (
                <span className={w.miss}>No template</span>
              ))}
          </div>
          <div className={w.genreInputs}>
            <input className={s.fieldInput} value={g.genre} placeholder="Genre" onChange={(e) => setSample(`genre${i + 1}`, e.target.value)} aria-label={`Genre ${i + 1}`} />
            <input className={`${s.fieldInput} ${w.pct}`} value={g.pct} placeholder="%" onChange={(e) => setSample(`genre${i + 1}Pct`, e.target.value)} aria-label={`Genre ${i + 1} share`} />
          </div>
        </div>
      ))}
      {!kit.templates.length && <p className={s.hint}>No templates yet: make some on the Templates tab.</p>}
    </section>
  );
}

/* ============================================================= inspectors */

function Swatches({ value, colors, onChange }: { value: string; colors: string[]; onChange: (c: string) => void }) {
  return (
    <div className={w.swatches}>
      {colors.map((c) => (
        <button key={c} className={w.swatch} style={{ background: c }} data-on={c.toLowerCase() === value.toLowerCase()} onClick={() => onChange(c)} aria-label={c} />
      ))}
      <input className={w.colorInput} type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Any colour" />
    </div>
  );
}

function LayerInspector({ template, layer, inside, onGone, onDuplicate, onCompare }: { template: WindowTemplate; layer: WindowLayer; inside: boolean; onGone: () => void; onDuplicate: (id: string) => void; onCompare: (on: boolean) => void }) {
  const cutouts = useStudio((x) => x.project.cutouts);
  const set = (prop: InsideProp, v: number) => editLayer(template.id, layer.id, (l) => setValue(l, prop, v, inside), `wprop-${layer.id}-${prop}-${inside}`);
  const patch = (p: Partial<WindowLayer>, tag?: string) => editLayer(template.id, layer.id, (l) => ({ ...l, ...p }), tag);
  const v = (prop: InsideProp) => valueIn(layer, prop, inside);
  const depth = -layer.z;
  const src = layer.source;
  const cutout = src.kind === 'cutout' ? cutouts.find((c) => c.id === src.id) : null;
  const plateId = cutout?.assetId ?? (src.kind === 'asset' ? src.id : null);

  /** Moves it nearer or further while it keeps its place and size through the window: only its parallax changes */
  const setDepth = (d: number) =>
    editLayer(
      template.id,
      layer.id,
      (l) => {
        const r = depthScale(1, -l.z) / depthScale(1, d);
        return { ...l, z: -d, x: round(l.x * r, 1), y: round(l.y * r, 1), scale: round(l.scale * r, 3), inside: l.inside?.scale ? { ...l.inside, scale: round(l.inside.scale * r, 3) } : l.inside };
      },
      `wdepth-${layer.id}`,
    );

  return (
    <section className={s.section}>
      <h3 className={s.sectionTitle}>
        <input className={s.nameInput} value={layer.name} onChange={(e) => patch({ name: e.target.value }, `wname-${layer.id}`)} aria-label="Layer name" />
        <span className={s.iconRow}>
          <button className={s.iconBtn} onClick={() => onDuplicate(duplicateLayer(template, layer))} title="Duplicate (⌘D)">
            <Copy size={13} />
          </button>
          <button className={s.iconBtn} onClick={() => (removeLayer(template, layer.id), onGone())} title="Delete (⌫)">
            <Trash2 size={13} />
          </button>
        </span>
      </h3>
      {plateId && (
        <button className={s.btnWide} onClick={() => openCut(plateId, cutout?.id ?? null, layer.id)}>
          <Scissors size={13} /> {cutout ? 'Edit the cut' : 'Cut a piece from it'}
        </button>
      )}
      <div className={w.state} data-inside={inside}>
        {inside ? 'Inside: changes here give it a move of its own as you step in' : 'In the window'}
      </div>
      <DialSlider label="X" value={v('x')} min={-600} max={600} step={1} reset={inside ? layer.x : 0} onChange={(x) => set('x', x)} />
      <DialSlider label="Y" value={v('y')} min={-600} max={600} step={1} reset={inside ? layer.y : 0} onChange={(x) => set('y', x)} />
      <DialSlider label="Scale" value={v('scale')} min={0.05} max={4} step={0.001} curve={3} unit="×" origin={0.05} reset={inside ? layer.scale : undefined} onChange={(x) => set('scale', x)} />
      <DialSlider label="Rotation" value={v('rotation')} min={-180} max={180} step={1} unit="°" reset={inside ? layer.rotation : 0} onChange={(x) => set('rotation', x)} />
      <DialSlider label="Opacity" value={v('opacity')} min={0} max={1} step={0.01} reset={inside ? layer.opacity : 1} onChange={(x) => set('opacity', x)} />
      {inside && layer.inside && (
        <button className={s.btnGhost} onClick={() => patch({ inside: undefined })}>
          Same as in the window
        </button>
      )}
      <DialSlider label="Depth" value={depth} min={0} max={2500} step={10} title="How far behind the page. It keeps its look through the window; only how much it grows as you step in changes" onChange={setDepth} />
      <DialSlider label="Shadow" value={layer.shadow} min={0} max={1} step={0.01} onChange={(x) => patch({ shadow: x }, `wshadow-${layer.id}`)} />
      <div className={s.row}>
        <span className={s.label}>Idle</span>
        <select className={s.select} value={layer.idle.type} onChange={(e) => patch({ idle: { ...layer.idle, type: e.target.value as Idle } })}>
          {IDLES.map((i) => (
            <option key={i} value={i}>
              {i === 'none' ? 'Still' : i[0].toUpperCase() + i.slice(1)}
            </option>
          ))}
        </select>
      </div>
      {layer.idle.type !== 'none' && (
        <>
          <DialSlider label="Amount" value={layer.idle.amount} min={0} max={1} step={0.01} onChange={(x) => patch({ idle: { ...layer.idle, amount: x } }, `widle-${layer.id}`)} />
          <DialSlider label="Period" value={layer.idle.period} min={0.5} max={12} step={0.1} unit="s" onChange={(x) => patch({ idle: { ...layer.idle, period: x } }, `widlep-${layer.id}`)} />
        </>
      )}
      <LookFolder
        title="Colour"
        values={layer.adjust ?? {}}
        onWrite={(fn, tag) => editLayer(template.id, layer.id, (l) => ({ ...l, adjust: tidyAdjust(fn(l.adjust ?? {})) }), tag && `${tag}-${layer.id}`)}
        onCompare={onCompare}
      />
      {src.kind === 'paper' && <Swatches value={src.color} colors={PAPER_SWATCHES} onChange={(c) => patch({ source: { ...src, color: c } }, `wcolor-${layer.id}`)} />}
      {src.kind === 'text' && (
        <>
          <input className={s.fieldInput} value={src.text} onChange={(e) => patch({ source: { ...src, text: e.target.value } }, `wtext-${layer.id}`)} aria-label="Text" />
          <p className={s.hint}>
            <code>{'{genre}'}</code> and <code>{'{genrePct}'}</code> become the window&rsquo;s genre and its share.
          </p>
          <Swatches value={src.color} colors={INK_SWATCHES} onChange={(c) => patch({ source: { ...src, color: c } }, `wcolor-${layer.id}`)} />
        </>
      )}
    </section>
  );
}

function TemplateInspector({ template, kit, onGone, onCompare }: { template: WindowTemplate; kit: WindowKit; onGone: () => void; onCompare: (on: boolean) => void }) {
  const patch = (p: Partial<WindowTemplate>, tag?: string) => editTemplate(template.id, (t) => ({ ...t, ...p }), tag);
  const enter = (p: Partial<WindowTemplate['enter']>, tag?: string) => editTemplate(template.id, (t) => ({ ...t, enter: { ...t.enter, ...p } }), tag);
  const fallback = kit.fallback === template.id;
  return (
    <>
      <section className={s.section}>
        <h3 className={s.sectionTitle}>
          Window
          <span className={s.iconRow}>
            <button className={s.iconBtn} onClick={() => duplicateTemplate(template)} title="Duplicate template">
              <Copy size={13} />
            </button>
            <button
              className={s.iconBtn}
              onClick={() => {
                editKit((k) => ({ ...k, templates: k.templates.filter((t) => t.id !== template.id), fallback: k.fallback === template.id ? undefined : k.fallback }));
                onGone();
              }}
              title="Delete template"
            >
              <Trash2 size={13} />
            </button>
          </span>
        </h3>
        <input className={s.fieldInput} value={template.name} onChange={(e) => patch({ name: e.target.value }, `wtname-${template.id}`)} aria-label="Template name" />
        <label className={s.label} htmlFor={`genres-${template.id}`}>
          Genres it stands for
        </label>
        <input
          key={`${template.id}-${template.genres.join(',')}`}
          id={`genres-${template.id}`}
          className={s.fieldInput}
          defaultValue={template.genres.join(', ')}
          placeholder="Fantasy, Sci-fi, Magical realism"
          onBlur={(e) => patch({ genres: e.target.value.split(',').map((g) => g.trim()).filter(Boolean) })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
        <label className={s.toggle}>
          <input type="checkbox" checked={fallback} onChange={(e) => editKit((k) => ({ ...k, fallback: e.target.checked ? template.id : undefined }))} />
          <span className={s.toggleTrack} />
          Use for any other genre
        </label>
        <span className={s.label}>Shape</span>
        <div className={s.seg}>
          {WINDOW_SHAPES.map((sh) => (
            <button key={sh.id} className={s.segItem} data-on={template.shape === sh.id} onClick={() => patch({ shape: sh.id })}>
              {sh.label}
            </button>
          ))}
        </div>
        <span className={s.label}>Backdrop</span>
        <Swatches value={template.backdrop} colors={['#e9dfc7', '#f4ecdc', '#d8c7a3', '#b9c4c9', '#33476b', '#2b2620', '#7a2e2a']} onChange={(c) => patch({ backdrop: c }, `wbg-${template.id}`)} />
        <LookFolder
          title="Colour grade"
          values={template.grade ?? {}}
          onWrite={(fn, tag) => editTemplate(template.id, (t) => ({ ...t, grade: tidyAdjust(fn(t.grade ?? {})) }), tag && `${tag}-grade-${template.id}`)}
          onCompare={onCompare}
        />
      </section>
      <section className={s.section}>
        <h3 className={s.sectionTitle}>Stepping in</h3>
        <p className={s.hint}>The camera pushes through the hole until it covers the screen. Things further back grow less, so the scene opens up behind the page.</p>
        <DialSlider label="Duration" value={template.enter.duration} min={0.3} max={3} step={0.05} unit="s" reset={1.2} onChange={(x) => enter({ duration: x }, `wdur-${template.id}`)} />
        <div className={s.row}>
          <span className={s.label}>Ease</span>
          <select className={s.select} value={template.enter.ease.id} onChange={(e) => enter({ ease: { id: e.target.value as WindowTemplate['enter']['ease']['id'] } })}>
            {EASES.filter((e) => e.id !== 'hold').map((e) => (
              <option key={e.id} value={e.id}>
                {e.label}
              </option>
            ))}
          </select>
        </div>
        <DialSlider label="Push past" value={template.enter.zoom} min={1} max={3} step={0.01} unit="×" origin={1} reset={1.12} title="How much further in than just covering the screen" onChange={(x) => enter({ zoom: x }, `wzoom-${template.id}`)} />
        <DialSlider label="End X" value={template.enter.pan.x} min={-200} max={200} step={1} reset={0} title="Where the camera comes to rest, from the window's centre" onChange={(x) => enter({ pan: { ...template.enter.pan, x } }, `wpan-${template.id}`)} />
        <DialSlider label="End Y" value={template.enter.pan.y} min={-200} max={200} step={1} reset={0} onChange={(y) => enter({ pan: { ...template.enter.pan, y } }, `wpan-${template.id}`)} />
      </section>
    </>
  );
}

/**
 * Colour adjustments, as in the studio's Colour folder: a preset to start
 * from, then the sliders. One look, the same in the window and inside.
 */
function LookFolder({ title, values, onWrite, onCompare }: { title: string; values: Adjust; onWrite: (fn: (a: Adjust) => Adjust, tag?: string) => void; onCompare: (on: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const touched = Object.values(values).some(Boolean);
  const preset = PRESETS.find((p) => sameLook(values, p.values));
  useEffect(() => () => onCompare(false), [onCompare]);
  return (
    <Folder
      title={title}
      summary={touched ? (preset?.label ?? 'Adjusted') : undefined}
      open={open}
      onToggle={() => setOpen((o) => !o)}
      actions={
        <>
          <button
            className={s.iconBtn}
            onPointerDown={() => onCompare(true)}
            onPointerUp={() => onCompare(false)}
            onPointerLeave={() => onCompare(false)}
            title="Hold to see it without any colour"
            aria-label="Hold to compare"
          >
            <Eye size={14} />
          </button>
          <button className={s.iconBtn} disabled={!touched} onClick={() => onWrite(() => ({}))} title="Reset" aria-label="Reset">
            <RotateCcw size={13} />
          </button>
        </>
      }
    >
      <p className={s.hint}>The same through the window and once you&rsquo;re inside.</p>
      <label className={s.dialSelect}>
        <span>Preset</span>
        <select className={s.select} value={preset?.id ?? ''} onChange={(e) => onWrite(() => ({ ...(PRESETS.find((x) => x.id === e.target.value)?.values ?? {}) }))}>
          <option value="">{touched ? 'Your own' : 'None'}</option>
          {PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <AdjustSliders values={values} onChange={(k: AdjustId, v: number) => onWrite((a) => ({ ...a, [k]: v }), `wlook-${k}`)} />
    </Folder>
  );
}

function PageInspector({ kit }: { kit: WindowKit }) {
  const slot = (i: number, p: Partial<WindowKit['slots'][number]>) => editKit((k) => ({ ...k, slots: k.slots.map((x, j) => (j === i ? { ...x, ...p } : x)) }), `wslot-${i}-${Object.keys(p)[0]}`);
  return (
    <>
      <section className={s.section}>
        <h3 className={s.sectionTitle}>Page</h3>
        <Swatches value={kit.paper} colors={['#cdbf9f', '#d8c7a3', '#e9dcc0', '#efe5d0', '#b7a98a', '#2b2620']} onChange={(c) => editKit((k) => ({ ...k, paper: c }), 'wpaper')} />
        <p className={s.hint}>Tap a window on the page to step into it, and tap again to step back out.</p>
      </section>
      {kit.slots.map((sl, i) => (
        <section key={i} className={s.section}>
          <h3 className={s.sectionTitle}>
            {SLOT_NAMES[i]} window <span className={s.faint}>genre {i + 1}</span>
          </h3>
          <DialSlider label="Height on page" value={round(sl.y * 100, 1)} min={5} max={95} step={0.5} unit="%" onChange={(v) => slot(i, { y: v / 100 })} />
          <DialSlider label="Width" value={round(sl.w * 100, 1)} min={20} max={100} step={0.5} unit="%" onChange={(v) => slot(i, { w: v / 100 })} />
          <DialSlider label="Height" value={round(sl.h * 100, 1)} min={5} max={45} step={0.5} unit="%" onChange={(v) => slot(i, { h: v / 100 })} />
        </section>
      ))}
    </>
  );
}

/* ---------------------------------------------------------------- helpers -- */

function removeLayer(template: WindowTemplate, id: string) {
  editTemplate(template.id, (t) => ({ ...t, layers: t.layers.filter((l) => l.id !== id) }));
}

function duplicateLayer(template: WindowTemplate, layer: WindowLayer): string {
  const copy = { ...structuredClone(layer), id: uid('l_'), name: `${layer.name} copy`, x: layer.x + 16, y: layer.y - 16 };
  editTemplate(template.id, (t) => ({ ...t, layers: [...t.layers, copy] }));
  return copy.id;
}

function duplicateTemplate(template: WindowTemplate) {
  const copy: WindowTemplate = { ...structuredClone(template), id: uid('w_'), name: `${template.name} copy`, layers: template.layers.map((l) => ({ ...structuredClone(l), id: uid('l_') })) };
  editKit((k) => ({ ...k, templates: [...k.templates, copy] }));
}
