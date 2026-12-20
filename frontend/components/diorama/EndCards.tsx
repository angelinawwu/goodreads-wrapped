'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround, AlignStartHorizontal, AlignStartVertical, AlignVerticalSpaceAround, ArrowDown, ArrowUp, Check, Copy, Download, Eye, EyeOff, FlipHorizontal2, FlipVertical2, Grid2x2, Lock, LockOpen, PanelsTopLeft, Plus, Redo2, RotateCcw, Scissors, Trash2, Undo2, X } from 'lucide-react';
import type { ArchetypeId } from '@/lib/wrapped/archetype';
import { AdjustSliders, PRESETS } from './Adjust';
import { ARCHETYPES, nameOfArchetype } from './archetypes';
import { buildPiece, thumbOf, usePlates } from './assets';
import { DialSlider, Folder } from './controls';
import { COVER_SLOTS, sampleOf } from './data';
import {
  alignShifts,
  bakeLayer,
  boundsOf,
  bakeScene,
  bookOf,
  cardImage,
  cardsFor,
  download,
  drawCard,
  emptyLayout,
  endKitOf,
  KINDS,
  newCard,
  newLayout,
  sceneSources,
  sizeLayer,
  usersOf,
  type AlignOp,
  type Rect,
} from './ends';
import { CoverFields, DataFields, SampleReader, ShapeFields, TextFields, type LayerPatch } from './MakeFields';
import { writeSample } from './mine';
import { INK_SWATCHES, newLayer, PAPER_SWATCHES, tidyAdjust, uid, type Adjust, type AdjustId, type Asset, type Cutout, type EndCard, type EndKind, type EndKit, type EndLayout, type Idle, type Layer, type Project, type ShapeId, type WindowLayer } from './model';
import { SHAPES, TEXT_DEFAULT } from './place';
import { pastedImages, uploadAsset } from './Stage';
import { useStudio } from './store';
import { corners, depthScale, hitTest, type Placement } from './windows';
import s from './diorama.module.css';
import w from './windows.module.css';
import e from './ends.module.css';

/**
 * End cards: design the summaries the reader picks from and saves at the end
 * (ends.ts). Cards hold a scene; layouts hold the words and books that sit in
 * the same place on every card using them. Scenes come from scratch, or copied
 * whole or a layer at a time from the archetype scenes and genre windows,
 * landing exactly where they were.
 */

type Tab = 'cards' | 'layouts' | 'reader';
type Pt = { x: number; y: number };
type Placed = { scene: Placement[]; layout: Placement[] };

const IDLES: Idle[] = ['none', 'sway', 'float', 'breathe', 'drift', 'bob', 'flutter', 'flicker'];
/** Frame px from the edge that the guides mark: keep the words inside */
const MARGIN = 24;
/** A layout layer dragged this near the middle snaps onto it, frame px */
const SNAP = 5;

const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

/* --------------------------------------------------------------- editing -- */

const st = () => useStudio.getState();

function editEnds(fn: (k: EndKit) => EndKit, tag?: string) {
  st().edit((p) => ({ ...p, ends: fn(endKitOf(p)) }), tag);
}
function editCard(id: string, fn: (c: EndCard) => EndCard, tag?: string) {
  editEnds((k) => ({ ...k, cards: k.cards.map((c) => (c.id === id ? fn(c) : c)) }), tag);
}
function editLayout(id: string, fn: (y: EndLayout) => EndLayout, tag?: string) {
  editEnds((k) => ({ ...k, layouts: k.layouts.map((y) => (y.id === id ? fn(y) : y)) }), tag);
}
/** Edits a layer wherever it lives, a card's scene or a layout (ids are never shared) */
function editLayer(lid: string, fn: (l: WindowLayer) => WindowLayer, tag?: string) {
  const map = <T extends { layers: WindowLayer[] }>(o: T): T => (o.layers.some((l) => l.id === lid) ? { ...o, layers: o.layers.map((l) => (l.id === lid ? fn(l) : l)) } : o);
  editEnds((k) => ({ ...k, cards: k.cards.map(map), layouts: k.layouts.map(map) }), tag);
}
/** Edits several layers, wherever each lives, in one undo step */
function editLayers(ids: string[], fn: (l: WindowLayer) => WindowLayer, tag?: string) {
  const set = new Set(ids);
  const map = <T extends { layers: WindowLayer[] }>(o: T): T => (o.layers.some((l) => set.has(l.id)) ? { ...o, layers: o.layers.map((l) => (set.has(l.id) ? fn(l) : l)) } : o);
  editEnds((k) => ({ ...k, cards: k.cards.map(map), layouts: k.layouts.map(map) }), tag);
}
function removeLayers(ids: string[]) {
  const set = new Set(ids);
  const drop = <T extends { layers: WindowLayer[] }>(o: T): T => (o.layers.some((l) => set.has(l.id)) ? { ...o, layers: o.layers.filter((l) => !set.has(l.id)) } : o);
  editEnds((k) => ({ ...k, cards: k.cards.map(drop), layouts: k.layouts.map(drop) }));
}
function removeLayer(lid: string) {
  const drop = <T extends { layers: WindowLayer[] }>(o: T): T => (o.layers.some((l) => l.id === lid) ? { ...o, layers: o.layers.filter((l) => l.id !== lid) } : o);
  editEnds((k) => ({ ...k, cards: k.cards.map(drop), layouts: k.layouts.map(drop) }));
}
/** A copy a step down and right, just above the original; returns its id */
function duplicateLayer(lid: string): string {
  const id = uid('l_');
  const dup = <T extends { layers: WindowLayer[] }>(o: T): T => {
    const i = o.layers.findIndex((l) => l.id === lid);
    if (i < 0) return o;
    const l = o.layers[i];
    const copy = { ...structuredClone(l), id, name: `${l.name} copy`, x: l.x + 16, y: l.y - 16 };
    return { ...o, layers: [...o.layers.slice(0, i + 1), copy, ...o.layers.slice(i + 1)] };
  };
  editEnds((k) => ({ ...k, cards: k.cards.map(dup), layouts: k.layouts.map(dup) }));
  return id;
}
/** Adds layers to a card's scene, and any new plates they show to the book, in one undo step */
function addToCard(cardId: string, layers: WindowLayer[], assets: Asset[] = []) {
  st().edit((p) => {
    const k = endKitOf(p);
    return { ...p, assets: assets.length ? [...p.assets, ...assets] : p.assets, ends: { ...k, cards: k.cards.map((c) => (c.id === cardId ? { ...c, layers: [...c.layers, ...layers] } : c)) } };
  });
}
function addToLayout(layoutId: string, layers: WindowLayer[]) {
  editLayout(layoutId, (y) => ({ ...y, layers: [...y.layers, ...layers] }));
}

/** A new scene layer `depth` back, sized to `width` frame px or to fill the card */
function sceneLayer(project: Project, card: EndCard, name: string, source: Layer['source'], depth: number, size: { width?: number; cover?: boolean }, extra: Partial<Layer> = {}, assets: Asset[] = []): WindowLayer {
  const l = newLayer({ name, source, z: -depth, shadow: 1, softness: 0.2, ...extra }) as WindowLayer;
  const book = assets.length ? { ...project, assets: [...project.assets, ...assets] } : project;
  l.scale = sizeLayer(l, bookOf(book, card), depth, project.frame, size);
  return l;
}

/* -------------------------------------------------------------- clipboard -- */

/** Copied layers travel through the system clipboard as text with this mark, so they paste into another tab too */
const CLIP_MARK = 'diorama-end-layers:';
/** Copied layers, where they came from, and the pieces and plates they show (for pasting into another book) */
type EndClip = { project: string; from: 'scene' | 'layout'; owner: string; layers: WindowLayer[]; cutouts: Cutout[]; assets: Asset[] };
/** Pastes so far of the clip on the clipboard into where it came from, so each lands a step further off */
let pastes = { text: '', n: 0 };

function clipOf(project: Project, layers: WindowLayer[], from: EndClip['from'], owner: string): EndClip {
  const cutIds = new Set(layers.flatMap((l) => (l.source.kind === 'cutout' ? [l.source.id] : [])));
  const cutouts = project.cutouts.filter((c) => cutIds.has(c.id));
  const assetIds = new Set([...cutouts.map((c) => c.assetId), ...layers.flatMap((l) => (l.source.kind === 'asset' ? [l.source.id] : []))]);
  return { project: project.id, from, owner, layers, cutouts, assets: project.assets.filter((a) => assetIds.has(a.id)) };
}

/**
 * Puts copied layers into a layout or a card's scene, as fresh layers, with
 * any pieces and plates this book lacks, in one undo step. A scene layer
 * pasted into a layout keeps its size and place on the card: it's brought
 * forward to the layout's plane. Returns the new layers' ids.
 */
function pasteInto(clip: EndClip, to: { where: 'scene' | 'layout'; id: string }, step: number): string[] {
  const layers = clip.layers.map((l): WindowLayer => {
    const k = to.where === 'layout' && clip.from === 'scene' ? depthScale(1, -l.z) : 1;
    return {
      ...structuredClone(l),
      id: uid('l_'),
      x: round(l.x * k + step, 1),
      y: round(l.y * k - step, 1),
      scale: round(l.scale * k, 4),
      ...(to.where === 'layout' ? { z: 0 } : {}),
    };
  });
  st().edit((p) => {
    const k = endKitOf(p);
    const cutouts = clip.cutouts.filter((c) => !p.cutouts.some((x) => x.id === c.id));
    const assets = clip.assets.filter((a) => !p.assets.some((x) => x.id === a.id));
    const into = <T extends { id: string; layers: WindowLayer[] }>(o: T): T => (o.id === to.id ? { ...o, layers: [...o.layers, ...layers] } : o);
    return {
      ...p,
      cutouts: cutouts.length ? [...p.cutouts, ...cutouts] : p.cutouts,
      assets: assets.length ? [...p.assets, ...assets] : p.assets,
      ends: to.where === 'layout' ? { ...k, layouts: k.layouts.map(into) } : { ...k, cards: k.cards.map(into) },
    };
  });
  return layers.map((l) => l.id);
}

const openCut = (assetId: string, cutoutId: string | null = null) => st().set('cut', { assetId, cutoutId });

const typingIn = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return el instanceof HTMLInputElement ? !['range', 'checkbox', 'color', 'button'].includes(el.type) : el?.tagName === 'TEXTAREA' || el?.tagName === 'SELECT' || !!el?.isContentEditable;
};

/** Who a card stands for, in words */
function standsFor(card: EndCard, kit: EndKit) {
  if (card.kind === 'classic') return 'Every reader';
  const fb = kit.fallback?.[card.kind] === card.id ? (card.kind === 'archetype' ? 'Any other archetype' : 'Any other genre') : '';
  const own = card.kind === 'archetype' ? card.genres.map(nameOfArchetype).join(', ') : card.genres.join(', ');
  return [own, fb].filter(Boolean).join(' · ') || 'No one yet';
}

/* ------------------------------------------------------------- alignment -- */

/** What layers line up with: each other, the guides' margins, or the card's edges */
type AlignTo = 'selection' | 'margins' | 'card';

/** One layer has nothing to line up with but the margins or the card */
function alignTarget(to: AlignTo, boxes: Rect[], W: number, H: number): Rect {
  if (to === 'card') return { x0: 0, x1: W, y0: 0, y1: H };
  if (to === 'margins' || boxes.length < 2) return { x0: MARGIN, x1: W - MARGIN, y0: MARGIN, y1: H - MARGIN };
  return boundsOf(boxes);
}

/** Figma's: ⌥A ⌥H ⌥D across, ⌥W ⌥V ⌥S down; ⌥⇧H and ⌥⇧V space them out */
const ALIGN_KEYS: Record<string, AlignOp> = {
  KeyA: 'left',
  KeyH: 'center',
  KeyD: 'right',
  KeyW: 'top',
  KeyV: 'middle',
  KeyS: 'bottom',
  '⇧KeyH': 'spaceX',
  '⇧KeyV': 'spaceY',
};

const ALIGN_BUTTONS: { op: AlignOp; label: string; keys: string; Icon: typeof AlignStartVertical }[] = [
  { op: 'left', label: 'Align left', keys: '⌥A', Icon: AlignStartVertical },
  { op: 'center', label: 'Align centres across', keys: '⌥H', Icon: AlignCenterVertical },
  { op: 'right', label: 'Align right', keys: '⌥D', Icon: AlignEndVertical },
  { op: 'top', label: 'Align top', keys: '⌥W', Icon: AlignStartHorizontal },
  { op: 'middle', label: 'Align middles down', keys: '⌥V', Icon: AlignCenterHorizontal },
  { op: 'bottom', label: 'Align bottom', keys: '⌥S', Icon: AlignEndHorizontal },
];

function AlignPanel({ count, to, onTo, onAlign }: { count: number; to: AlignTo; onTo: (t: AlignTo) => void; onAlign: (op: AlignOp) => void }) {
  // With one layer, "selection" means the margins
  const shown: AlignTo = to === 'selection' && count < 2 ? 'margins' : to;
  return (
    <section className={s.section}>
      <h3 className={s.sectionTitle}>Align</h3>
      <div className={e.alignRow}>
        {ALIGN_BUTTONS.map(({ op, label, keys, Icon }) => (
          <button key={op} className={s.iconBtn} onClick={() => onAlign(op)} title={`${label} (${keys})`} aria-label={label}>
            <Icon size={15} />
          </button>
        ))}
        <span className={e.alignGap} />
        <button className={s.iconBtn} disabled={count < 3} onClick={() => onAlign('spaceX')} title="Space evenly across (⌥⇧H): the outermost stay put" aria-label="Space evenly across">
          <AlignHorizontalSpaceAround size={15} />
        </button>
        <button className={s.iconBtn} disabled={count < 3} onClick={() => onAlign('spaceY')} title="Space evenly down (⌥⇧V): the outermost stay put" aria-label="Space evenly down">
          <AlignVerticalSpaceAround size={15} />
        </button>
      </div>
      <div className={s.seg} role="radiogroup" aria-label="Align to">
        <button className={s.segItem} data-on={shown === 'selection'} disabled={count < 2} onClick={() => onTo('selection')} title="Line them up with each other">
          Each other
        </button>
        <button className={s.segItem} data-on={shown === 'margins'} onClick={() => onTo('margins')} title={`The guides' margins, ${MARGIN}px in from the edge`}>
          Margins
        </button>
        <button className={s.segItem} data-on={shown === 'card'} onClick={() => onTo('card')} title="The card's edges">
          Card
        </button>
      </div>
      {count < 2 && <p className={s.hint}>⇧-click more layers to line them up with each other.</p>}
    </section>
  );
}

/* ================================================================== tool */

export default function EndCards() {
  const project = useStudio((x) => x.project);
  const kit = endKitOf(project);
  const sample = sampleOf(project);
  const [tab, setTab] = useState<Tab>('cards');
  const [cid, setCid] = useState<string | null>(kit.cards[0]?.id ?? null);
  const [yid, setYid] = useState<string | null>(kit.layouts[0]?.id ?? null);
  /** The selected layers, the last picked last: it's the one the inspector shows */
  const [sel, setSel] = useState<string[]>([]);
  const lid = sel[sel.length - 1] ?? null;
  const setLid = (id: string | null) => setSel(id ? [id] : []);
  /** A click picks one layer; ⇧- or ⌘-click adds it to the selection or takes it out */
  const pick = (id: string, add?: boolean) => (add ? setSel((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id])) : setLid(id));
  const [alignTo, setAlignTo] = useState<AlignTo>('selection');
  /** Where the stage last drew each layer, for lining them up */
  const placedRef = useRef<Placed>({ scene: [], layout: [] });
  /** The card a layout is previewed over, on the Layouts tab */
  const [under, setUnder] = useState<string | null>(null);
  const [guides, setGuides] = useState(true);
  const [plain, setPlain] = useState(false);
  const blank = useMemo(() => ({ ...newCard('classic', 'Plain'), backdrop: '#2b2620' }), []);

  const card = kit.cards.find((c) => c.id === cid) ?? kit.cards[0] ?? null;
  const editingLayout = kit.layouts.find((y) => y.id === yid) ?? kit.layouts[0] ?? null;
  // What the stage shows: the card, or (Layouts) the layout over a card of your choosing
  const shown: EndCard | null =
    tab === 'layouts' ? (editingLayout ? { ...(kit.cards.find((c) => c.id === under) ?? blank), layout: editingLayout.id, hide: [] } : null) : card;
  const layout = shown ? (kit.layouts.find((y) => y.id === shown.layout) ?? null) : null;
  const layoutIds = new Set(layout?.layers.map((l) => l.id) ?? []);
  const sceneLayer_ = card?.layers.find((l) => l.id === lid) ?? null;
  const layoutLayer = layout?.layers.find((l) => l.id === lid) ?? null;
  const layer = tab === 'layouts' ? layoutLayer : (layoutLayer ?? sceneLayer_);
  const pool = tab === 'layouts' ? (layout?.layers ?? []) : [...(card?.layers ?? []), ...(layout?.layers ?? [])];
  const selected = sel.flatMap((id) => pool.filter((l) => l.id === id));

  /** Lines the selected layers up (or one, with the margins or the card), as the stage last drew them */
  const align = (op: AlignOp) => {
    const W = project.frame.w, H = project.frame.h;
    const drawn = [...placedRef.current.scene, ...placedRef.current.layout];
    const boxes = selected.filter((l) => !l.locked).flatMap((l) => {
      const p = drawn.find((q) => q.layer === l.id);
      if (!p) return [];
      const c = corners(p);
      return [{ id: l.id, k: p.k, x0: Math.min(...c.map((v) => v[0])), x1: Math.max(...c.map((v) => v[0])), y0: Math.min(...c.map((v) => v[1])), y1: Math.max(...c.map((v) => v[1])) }];
    });
    if (!boxes.length) return;
    const to = alignTarget(alignTo, boxes, W, H);
    const shifts = alignShifts(boxes, op, to);
    const by = new Map(boxes.map((b, i) => [b.id, { k: b.k, ...shifts[i] }]));
    editLayers(
      boxes.map((b) => b.id),
      (l) => {
        const m = by.get(l.id)!;
        return { ...l, x: round(l.x + m.dx / m.k, 1), y: round(l.y - m.dy / m.k, 1) };
      },
    );
  };

  const pickCard = (id: string | null) => {
    setCid(id);
    setLid(null);
  };
  const switchTab = (t: Tab) => {
    setTab(t);
    setLid(null);
  };
  const editCardFromPick = (id: string) => {
    setTab('cards');
    pickCard(id);
  };

  /* ----------------------------------------------- pointer on stage */
  const onDown = (pt: Pt, placed: Placed, ev: React.PointerEvent): ((p: Pt) => void) | null => {
    if (!shown) return null;
    const pool = tab === 'layouts' ? placed.layout : [...placed.scene, ...placed.layout];
    const hit = hitTest(pool, pt.x, pt.y);
    if (!hit) {
      setLid(null);
      return null;
    }
    const inLayout = layoutIds.has(hit.layer);
    const l = inLayout ? layout!.layers.find((x) => x.id === hit.layer) : shown.layers.find((x) => x.id === hit.layer);
    if (!l) return null;
    if (ev.shiftKey || ev.metaKey) {
      pick(l.id, true);
      return null;
    }
    // A press on one of several selected drags them all; anywhere else picks just that one
    const group = sel.length > 1 && sel.includes(l.id) ? selected : [l];
    if (group.length === 1) setLid(l.id);
    const moving = group.filter((x) => !x.locked);
    if (!moving.length) return null;
    // Frame px per world unit at each one's depth (a layout's layers stand at the card)
    const start = new Map(moving.map((x) => [x.id, { x: x.x, y: x.y, k: x.id === l.id ? hit.k : depthScale(1, -x.z) }]));
    const tag = `edrag-${l.id}-${ev.timeStamp}`;
    return (p: Pt) => {
      let dx = p.x - pt.x;
      const dy = p.y - pt.y;
      // One of the words lines up on the middle
      if (moving.length === 1 && inLayout && guides && Math.abs((start.get(l.id)!.x * hit.k) + dx) < SNAP) dx = -start.get(l.id)!.x * hit.k;
      editLayers(
        moving.map((x) => x.id),
        (c) => {
          const o = start.get(c.id)!;
          return { ...c, x: round(o.x + dx / o.k, 1), y: round(o.y - dy / o.k, 1) };
        },
        tag,
      );
    };
  };
  const onDouble = (pt: Pt, placed: Placed) => {
    const hit = hitTest(tab === 'layouts' ? placed.layout : [...placed.scene, ...placed.layout], pt.x, pt.y);
    if (!hit) return;
    setLid(hit.layer);
    // The text editor opens on the next render; then it takes the focus
    requestAnimationFrame(() => window.dispatchEvent(new CustomEvent('diorama:edit-text', { detail: hit.layer })));
  };

  /* --------------------------- pieces from the table, dropped images */
  const placeRef = useRef<(cutoutId: string) => void>(() => {});
  useEffect(() => {
    placeRef.current = (cutoutId) => {
      // Read fresh: the piece was saved a moment ago
      const book = st().project;
      const c = book.cutouts.find((x) => x.id === cutoutId);
      const target = endKitOf(book).cards.find((x) => x.id === card?.id);
      if (!c || !target || tab !== 'cards') return;
      const l = sceneLayer(book, target, c.name, { kind: 'cutout', id: c.id }, 250, { width: 140 });
      addToCard(target.id, [l]);
      setLid(l.id);
    };
  });
  useEffect(() => {
    const on = (ev: Event) => placeRef.current((ev as CustomEvent<{ cutoutId: string }>).detail.cutoutId);
    window.addEventListener('diorama:place-cutout', on);
    return () => window.removeEventListener('diorama:place-cutout', on);
  }, []);

  const imagesRef = useRef<(files: File[]) => Promise<void>>(async () => {});
  useEffect(() => {
    imagesRef.current = async (files) => {
      for (const f of files) {
        let a: Asset;
        try {
          a = await uploadAsset(f);
        } catch (err) {
          toast.error(`Couldn't add ${f.name}`, { description: err instanceof Error ? err.message : undefined });
          continue;
        }
        const book = st().project;
        const target = endKitOf(book).cards.find((x) => x.id === card?.id);
        if (!target) {
          st().edit((p) => ({ ...p, assets: [...p.assets, a] }));
          toast.success(`Added ${a.name} to your plates`, { description: 'Make a card to put it on.' });
          continue;
        }
        const l = sceneLayer(book, target, a.name, { kind: 'asset', id: a.id }, 1000, { cover: true }, {}, [a]);
        addToCard(target.id, [l], [a]);
        setTab('cards');
        setLid(l.id);
        toast.success(`Added ${a.name}`);
      }
    };
  });
  /* ------------------------------------- copy, cut and paste layers */
  const clipRef = useRef<{ copy: (ev: ClipboardEvent, cut: boolean) => void; paste: (text: string) => void }>({ copy: () => {}, paste: () => {} });
  useEffect(() => {
    clipRef.current = {
      copy(ev, cut) {
        if (!layer || !ev.clipboardData || window.getSelection()?.toString()) return;
        const from = layoutIds.has(layer.id) ? 'layout' : 'scene';
        const owner = from === 'layout' ? layout?.id : card?.id;
        if (!owner) return;
        // The selected layers from the same place as the last one picked, in their stacking order
        const from_ = (from === 'layout' ? layout?.layers : card?.layers) ?? [];
        const layers = from_.filter((l) => sel.includes(l.id));
        ev.preventDefault();
        ev.clipboardData.setData('text/plain', CLIP_MARK + JSON.stringify(clipOf(project, layers, from, owner)));
        // A cut pasted back where it was lands there; a copy lands a step off
        pastes = { text: '', n: cut ? -1 : 0 };
        if (cut) {
          removeLayers(layers.filter((l) => !l.locked).map((l) => l.id));
          setLid(null);
        }
      },
      paste(text) {
        let clip: EndClip;
        try {
          clip = JSON.parse(text.slice(CLIP_MARK.length));
        } catch {
          clip = null as unknown as EndClip;
        }
        if (!Array.isArray(clip?.layers)) {
          toast.error('Couldn’t paste those layers');
          return;
        }
        // Into the layout being edited; on a card, a layout's layer goes into the card's layout and anything else into its scene
        const to =
          tab === 'layouts'
            ? editingLayout && { where: 'layout' as const, id: editingLayout.id }
            : tab === 'cards' && card
              ? clip.from === 'layout' && layout
                ? { where: 'layout' as const, id: layout.id }
                : { where: 'scene' as const, id: card.id }
              : null;
        if (!to) {
          toast(tab === 'reader' ? 'Open a card or a layout to paste into' : 'Make one to paste into first');
          return;
        }
        // Right on top of the original is invisible: each paste back where it came from steps down and to the right
        if (pastes.text !== text) pastes = { text, n: pastes.text ? 0 : pastes.n };
        pastes.n++;
        const home = clip.project === project.id && clip.from === to.where && clip.owner === to.id;
        setSel(pasteInto(clip, to, home ? 16 * pastes.n : 0));
      },
    };
  });
  useEffect(() => {
    const copy = (ev: ClipboardEvent) => !st().cut && !typingIn(ev.target) && clipRef.current.copy(ev, false);
    const cut = (ev: ClipboardEvent) => !st().cut && !typingIn(ev.target) && clipRef.current.copy(ev, true);
    window.addEventListener('copy', copy);
    window.addEventListener('cut', cut);
    return () => {
      window.removeEventListener('copy', copy);
      window.removeEventListener('cut', cut);
    };
  }, []);
  useEffect(() => {
    const paste = (ev: ClipboardEvent) => {
      if (st().cut || typingIn(ev.target) || !ev.clipboardData) return;
      const plain = ev.clipboardData.getData('text/plain');
      if (plain.startsWith(CLIP_MARK)) {
        ev.preventDefault();
        clipRef.current.paste(plain);
        return;
      }
      const images = pastedImages(ev.clipboardData);
      if (!images) return;
      ev.preventDefault();
      images.then((files) => imagesRef.current(files));
    };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  }, []);
  const [dropping, setDropping] = useState(false);
  const hasFiles = (ev: React.DragEvent) => ev.dataTransfer.types.includes('Files');

  /* -------------------------------------------------------- keys */
  const keyRef = useRef<(ev: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keyRef.current = (ev) => {
      if (st().cut) return;
      const typing = typingIn(ev.target);
      const mod = ev.metaKey || ev.ctrlKey;
      if (mod && ev.key.toLowerCase() === 'z') {
        if (typing) return;
        ev.preventDefault();
        if (ev.shiftKey) st().redo();
        else st().undo();
        return;
      }
      if (typing) return;
      // ⌥ and a letter lines the selection up, as in Figma (by key position, since ⌥ changes the letter)
      const op = ev.altKey && !mod && selected.length ? ALIGN_KEYS[(ev.shiftKey ? '⇧' : '') + ev.code] : undefined;
      if (op) {
        ev.preventDefault();
        align(op);
        return;
      }
      if (ev.key === 'Escape') {
        ev.preventDefault();
        if (sel.length) setLid(null);
        else st().set('windows', false);
      } else if ((ev.key === 'Backspace' || ev.key === 'Delete') && selected.length) {
        ev.preventDefault();
        removeLayers(selected.map((l) => l.id));
        setLid(null);
      } else if (mod && ev.key.toLowerCase() === 'd' && selected.length) {
        ev.preventDefault();
        setSel(selected.map((l) => duplicateLayer(l.id)));
      } else if (ev.key.startsWith('Arrow') && selected.length) {
        ev.preventDefault();
        const d = ev.shiftKey ? 10 : 1;
        const [dx, dy] = ev.key === 'ArrowLeft' ? [-d, 0] : ev.key === 'ArrowRight' ? [d, 0] : ev.key === 'ArrowUp' ? [0, d] : [0, -d];
        editLayers(
          selected.filter((l) => !l.locked).map((l) => l.id),
          (l) => ({ ...l, x: l.x + dx, y: l.y + dy }),
          `enudge-${sel.join()}`,
        );
      } else if (ev.key.toLowerCase() === 'g' && !mod) {
        setGuides((g) => !g);
      }
    };
  });
  useEffect(() => {
    const down = (ev: KeyboardEvent) => keyRef.current(ev);
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, []);

  return (
    <div
      className={w.root}
      role="dialog"
      aria-label="End cards"
      onDragOver={(ev) => {
        if (!hasFiles(ev) || st().cut) return;
        ev.preventDefault();
        ev.dataTransfer.dropEffect = 'copy';
        setDropping(true);
      }}
      onDragLeave={(ev) => {
        if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(ev) => {
        setDropping(false);
        if (!hasFiles(ev) || st().cut) return;
        ev.preventDefault();
        const files = [...ev.dataTransfer.files].filter((f) => f.type.startsWith('image/'));
        if (files.length) imagesRef.current(files);
      }}
    >
      <header className={w.bar}>
        <PanelsTopLeft size={15} />
        <span className={w.title}>End cards</span>
        <div className={s.seg}>
          <button className={s.segItem} data-on={tab === 'cards'} onClick={() => switchTab('cards')}>
            Cards
          </button>
          <button className={s.segItem} data-on={tab === 'layouts'} onClick={() => switchTab('layouts')}>
            Layouts
          </button>
          <button className={s.segItem} data-on={tab === 'reader'} onClick={() => switchTab('reader')}>
            Reader&rsquo;s pick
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
        {tab === 'cards' && (
          <>
            <CardList kit={kit} project={project} current={card?.id ?? null} onPick={pickCard} />
            {card && <CardLayers card={card} layout={layout} selected={sel} onPick={pick} project={project} />}
          </>
        )}
        {tab === 'layouts' && (
          <>
            <LayoutList kit={kit} current={editingLayout?.id ?? null} onPick={(id) => (setYid(id), setLid(null))} />
            {editingLayout && <LayoutLayers layout={editingLayout} selected={sel} onPick={pick} />}
          </>
        )}
        {tab === 'reader' && <ReaderData kit={kit} sample={sample} />}
      </aside>

      <main className={w.center}>
        {tab === 'reader' ? (
          <Picker project={project} kit={kit} onEdit={editCardFromPick} />
        ) : (
          <>
            {shown ? (
              <CardStage project={project} card={shown} selected={sel} placedRef={placedRef} guides={guides} zones={tab === 'cards' && guides} plain={plain} noScene={tab === 'layouts' && !under} dropping={dropping} onDown={onDown} onDouble={onDouble} />
            ) : (
              <div className={w.stage}>
                <p className={s.hint}>{tab === 'cards' ? 'No cards yet: start some on the left.' : 'No layouts yet: start one on the left.'}</p>
              </div>
            )}
            <div className={w.transport}>
              <button className={s.iconBtn} data-on={guides} aria-pressed={guides} onClick={() => setGuides((g) => !g)} title="Guides (G): the margins, the middle, and where the layout's words go. Words dragged near the middle snap onto it">
                <Grid2x2 size={14} />
              </button>
              {tab === 'layouts' && (
                <>
                  <span className={s.label}>Over</span>
                  <select className={s.select} value={under ?? ''} onChange={(ev) => setUnder(ev.target.value || null)} aria-label="The card to see the layout over">
                    <option value="">Nothing (a plain backdrop)</option>
                    {KINDS.map((k) => (
                      <optgroup key={k.id} label={k.label}>
                        {kit.cards
                          .filter((c) => c.kind === k.id)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                      </optgroup>
                    ))}
                  </select>
                </>
              )}
              {tab === 'cards' && card && (
                <span className={s.faint}>
                  {layout ? `Layout: ${layout.name}. Its words sit in the same place on every card using it.` : 'No layout on this card yet: pick one on the right.'}
                </span>
              )}
              <div className={s.spacer} />
              {shown && (
                <button className={s.btn} onClick={() => saveCards(project, [shown])} title="Save this card as an image, at a phone's full resolution">
                  <Download size={13} /> Save image
                </button>
              )}
            </div>
          </>
        )}
      </main>

      <aside className={w.right}>
        {tab === 'reader' ? (
          <section className={s.section}>
            <h3 className={s.sectionTitle}>The reader&rsquo;s pick</h3>
            <p className={s.hint}>At the end of the story the reader gets three cards: the classic one, the one for their archetype and the one for their top genre. They tick the ones they want and save them.</p>
            <p className={s.hint}>Change the reader on the left to see which cards someone else would get. A card that says &ldquo;no card&rdquo; needs one made for it, or one set to stand in for any other.</p>
          </section>
        ) : selected.length > 1 ? (
          <>
            <AlignPanel count={selected.length} to={alignTo} onTo={setAlignTo} onAlign={align} />
            <section className={s.section}>
              <h3 className={s.sectionTitle}>
                {selected.length} layers
                <span className={s.iconRow}>
                  <button className={s.iconBtn} onClick={() => setSel(selected.map((l) => duplicateLayer(l.id)))} title="Duplicate them (⌘D)">
                    <Copy size={13} />
                  </button>
                  <button className={s.iconBtn} onClick={() => (removeLayers(selected.map((l) => l.id)), setLid(null))} title="Delete them (⌫)">
                    <Trash2 size={13} />
                  </button>
                </span>
              </h3>
              <p className={s.hint}>{selected.map((l) => l.name).join(', ')}</p>
              <p className={s.hint}>Drag any of them to move them all; arrows nudge them, ⌘C copies them. ⇧-click one to take it out.</p>
            </section>
          </>
        ) : layer ? (
          <>
            <AlignPanel count={1} to={alignTo} onTo={setAlignTo} onAlign={align} />
            <LayerInspector layer={layer} inLayout={layoutIds.has(layer.id)} layout={layout} kit={kit} card={tab === 'cards' ? card : null} onGone={() => setLid(null)} onPick={setLid} onCompare={setPlain} />
          </>
        ) : tab === 'cards' ? (
          card ? (
            <CardInspector card={card} kit={kit} onGone={() => pickCard(null)} onCompare={setPlain} />
          ) : (
            <p className={`${s.hint} ${w.pad}`}>Make a card to start. Each is a full-screen scene with a layout of words and books over it.</p>
          )
        ) : editingLayout ? (
          <LayoutInspector layout={editingLayout} kit={kit} onGone={() => setYid(null)} />
        ) : (
          <p className={`${s.hint} ${w.pad}`}>A layout is where the words and books go, whatever is behind them. Every card using it puts them in the same place.</p>
        )}
      </aside>
    </div>
  );
}

/** Saves cards as PNGs, one file each */
async function saveCards(project: Project, cards: EndCard[]) {
  const id = toast.loading(cards.length > 1 ? `Drawing ${cards.length} cards…` : 'Drawing the card…');
  try {
    for (const c of cards) download(await cardImage(project, c), `${c.name.replace(/[^\w\- ]+/g, '').trim() || 'card'}.png`);
    toast.success(cards.length > 1 ? `Saved ${cards.length} cards` : 'Saved the card', { id });
  } catch (err) {
    toast.error('Couldn’t save it', { id, description: err instanceof Error ? err.message : undefined });
  }
}

/* ================================================================= stage */

function CardStage({
  project,
  card,
  selected,
  placedRef,
  guides,
  zones,
  plain,
  noScene,
  dropping,
  onDown,
  onDouble,
}: {
  project: Project;
  card: EndCard;
  selected: string[];
  /** Told where each layer was drawn, every frame */
  placedRef: React.RefObject<Placed>;
  guides: boolean;
  /** Outline where the layout's layers are, so the scene can be dressed round them */
  zones: boolean;
  plain: boolean;
  noScene: boolean;
  dropping: boolean;
  onDown: (pt: Pt, placed: Placed, e: React.PointerEvent) => ((pt: Pt) => void) | null;
  onDouble: (pt: Pt, placed: Placed) => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const placed = useRef<Placed>({ scene: [], layout: [] });
  const latest = useRef({ project, card, selected, guides, zones, plain, noScene });
  const [fit, setFit] = useState(0);
  const W = project.frame.w, H = project.frame.h;

  useEffect(() => {
    latest.current = { project, card, selected, guides, zones, plain, noScene };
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
      const px = fit * (window.devicePixelRatio || 1);
      const bw = Math.round(W * px), bh = Math.round(H * px);
      if (c.width !== bw || c.height !== bh) {
        c.width = bw;
        c.height = bh;
      }
      const o = latest.current;
      placed.current = drawCard(ctx, o.project, o.card, { px, time: now / 1000, plain: o.plain, noScene: o.noScene });
      placedRef.current = placed.current;
      if (o.guides) drawGuides(ctx, px, W, H, o.zones ? placed.current.layout : []);
      drawSelection(ctx, px, [...placed.current.scene, ...placed.current.layout].filter((q) => o.selected.includes(q.layer)));
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [fit, W, H, placedRef]);

  const toFrame = (ev: { clientX: number; clientY: number }): Pt => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: ((ev.clientX - r.left) / r.width) * W, y: ((ev.clientY - r.top) / r.height) * H };
  };

  const down = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    if (ev.button !== 0) return;
    const at = toFrame(ev);
    const move = onDown(at, placed.current, ev);
    if (!move) return;
    const el = ev.currentTarget;
    el.setPointerCapture(ev.pointerId);
    const onMove = (p: PointerEvent) => move(toFrame(p));
    const onUp = () => {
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
        <canvas ref={canvas} className={w.canvas} data-drop={dropping} style={{ width: W * fit, height: H * fit }} onPointerDown={down} onDoubleClick={(ev) => onDouble(toFrame(ev), placed.current)} />
      </div>
    </div>
  );
}

/** The margins and the middle, and a box round each of the layout's layers. Only ever on the stage, never in a saved card. */
function drawGuides(ctx: CanvasRenderingContext2D, px: number, W: number, H: number, zones: Placement[]) {
  ctx.save();
  ctx.setTransform(px, 0, 0, px, 0, 0);
  ctx.lineWidth = 1 / px;
  ctx.strokeStyle = 'rgba(120, 190, 255, 0.55)';
  ctx.setLineDash([3, 4]);
  ctx.strokeRect(MARGIN, MARGIN, W - MARGIN * 2, H - MARGIN * 2);
  ctx.beginPath();
  ctx.moveTo(W / 2, 0);
  ctx.lineTo(W / 2, H);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 196, 90, 0.8)';
  ctx.fillStyle = 'rgba(255, 196, 90, 0.07)';
  ctx.setLineDash([5, 3]);
  for (const p of zones) {
    ctx.beginPath();
    corners(p).forEach(([x, y], j) => (j ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/** A dashed outline round each selected layer, and round them all when there are several */
function drawSelection(ctx: CanvasRenderingContext2D, px: number, picked: Placement[]) {
  if (!picked.length) return;
  ctx.save();
  ctx.setTransform(px, 0, 0, px, 0, 0);
  ctx.strokeStyle = '#5b9dff';
  ctx.lineWidth = 1.25;
  ctx.setLineDash([4, 3]);
  const all = picked.map(corners);
  for (const c of all) {
    ctx.beginPath();
    c.forEach(([x, y], j) => (j ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.stroke();
  }
  if (picked.length > 1) {
    const b = boundsOf(all.map((c) => ({ x0: Math.min(...c.map((v) => v[0])), x1: Math.max(...c.map((v) => v[0])), y0: Math.min(...c.map((v) => v[1])), y1: Math.max(...c.map((v) => v[1])) })));
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    ctx.strokeStyle = 'rgba(91, 157, 255, 0.7)';
    ctx.strokeRect(b.x0 - 4, b.y0 - 4, b.x1 - b.x0 + 8, b.y1 - b.y0 + 8);
  }
  ctx.restore();
}

/** A card, live and small */
function CardThumb({ project, card, width }: { project: Project; card: EndCard; width: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const latest = useRef({ project, card });
  useEffect(() => {
    latest.current = { project, card };
  });
  const W = project.frame.w, H = project.frame.h;
  const k = width / W;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    let raf = 0;
    const draw = (now: number) => {
      const px = k * (window.devicePixelRatio || 1);
      const bw = Math.round(W * px), bh = Math.round(H * px);
      if (c.width !== bw || c.height !== bh) {
        c.width = bw;
        c.height = bh;
      }
      drawCard(ctx, latest.current.project, latest.current.card, { px, time: now / 1000 });
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [k, W, H]);
  return <canvas ref={ref} className={e.thumbCanvas} style={{ width, height: H * k }} />;
}

/* ============================================================ left: cards */

function Glyph({ color }: { color: string }) {
  return (
    <svg className={w.glyph} viewBox="0 0 20 16" aria-hidden>
      <rect x="5" y="1" width="10" height="14" rx="1.5" fill={color} stroke="rgba(255,255,255,0.35)" strokeWidth="1" />
    </svg>
  );
}

function CardList({ kit, project, current, onPick }: { kit: EndKit; project: Project; current: string | null; onPick: (id: string | null) => void }) {
  const W = project.frame.w, H = project.frame.h;
  /** New cards take the first layout, so their words are where every other card's are; starts one if there's none */
  const ensureLayout = (k: EndKit): [EndKit, string] => {
    if (k.layouts[0]) return [k, k.layouts[0].id];
    const y = newLayout();
    return [{ ...k, layouts: [y] }, y.id];
  };
  const add = (kind: EndKind) => {
    const name = kind === 'classic' ? 'Classic' : kind === 'archetype' ? 'New archetype card' : 'New genre card';
    const made = newCard(kind, name);
    editEnds((k) => {
      const [k2, y] = ensureLayout(k);
      return { ...k2, cards: [...k2.cards, { ...made, layout: y }] };
    });
    onPick(made.id);
  };
  /** A card per scene of a kind not yet covered, each a copy of its scene at rest */
  const fromScenes = (kind: 'archetype' | 'genre') => {
    const sources = sceneSources(project).filter((x) => x.from === (kind === 'archetype' ? 'archetypes' : 'windows'));
    const taken = new Set(kit.cards.filter((c) => c.kind === kind).flatMap((c) => c.genres.map((g) => g.toLowerCase())));
    const todo = sources.filter((x) => !x.template.genres.length || !x.template.genres.some((g) => taken.has(g.toLowerCase())));
    if (!sources.length) {
      toast(kind === 'archetype' ? 'No archetype scenes yet' : 'No genre windows yet', { description: kind === 'archetype' ? 'Make them in Archetypes, then start a card from each.' : 'Make them in Windows, then start a card from each.' });
      return;
    }
    if (!todo.length) {
      toast(kind === 'archetype' ? 'Every archetype scene has a card already' : 'Every genre window has a card already');
      return;
    }
    const made = todo.map((x) => ({ ...newCard(kind, x.template.name, [...x.template.genres]), ...bakeScene(x, 1, W, H) }));
    // The scene standing in for any other stands in here too
    const fb = made[todo.findIndex((x) => x.kit.fallback === x.template.id)];
    editEnds((k) => {
      const [k2, y] = ensureLayout(k);
      const fallback = fb && !k2.fallback?.[kind] ? { ...k2.fallback, [kind]: fb.id } : k2.fallback;
      return { ...k2, cards: [...k2.cards, ...made.map((c) => ({ ...c, layout: y }))], fallback };
    });
    onPick(made[0].id);
    toast.success(`Made ${todo.length} card${todo.length === 1 ? '' : 's'}`, { description: 'Each is a copy of its scene at rest, with your layout over it.' });
  };
  return (
    <section className={s.section}>
      <h3 className={s.sectionTitle}>Cards</h3>
      {!kit.cards.length && <p className={s.hint}>Each reader gets a classic card, one for their archetype and one for their top genre. Start the archetype and genre cards from their scenes to keep every piece exactly where it was.</p>}
      {KINDS.map((k) => {
        const cards = kit.cards.filter((c) => c.kind === k.id);
        return (
          <div key={k.id} className={e.group}>
            <div className={e.groupHead}>
              <span className={s.label} title={k.hint}>
                {k.label} <span className={s.faint}>{cards.length || ''}</span>
              </span>
              <span className={s.iconRow}>
                {k.id !== 'classic' && (
                  <button className={w.chip} onClick={() => fromScenes(k.id as 'archetype' | 'genre')} title={k.id === 'archetype' ? 'A card for each archetype scene, copied from it at rest' : 'A card for each genre window, copied from its scene once stepped inside'}>
                    + From {k.id === 'archetype' ? 'scenes' : 'windows'}
                  </button>
                )}
                <button className={s.iconBtn} onClick={() => add(k.id)} title={`New ${k.label.toLowerCase()} card`}>
                  <Plus size={14} />
                </button>
              </span>
            </div>
            <div className={w.list}>
              {cards.map((c) => (
                <button key={c.id} className={w.item} data-on={c.id === current} onClick={() => onPick(c.id)}>
                  <Glyph color={c.backdrop} />
                  <span className={w.itemText}>
                    <span className={s.ellipsis}>{c.name}</span>
                    <span className={`${s.faint} ${s.ellipsis}`}>
                      {[standsFor(c, kit), kit.layouts.find((y) => y.id === c.layout)?.name ?? 'No layout'].join(' · ')}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}

function LayerRow({ l, on, hidden, onPick, onEye, faint, children }: { l: WindowLayer; on: boolean; hidden: boolean; onPick: (add: boolean) => void; onEye: () => void; faint?: string; children?: React.ReactNode }) {
  return (
    <div className={w.layerRow} data-on={on} data-hidden={hidden}>
      <button className={w.layerName} onClick={(ev) => onPick(ev.shiftKey || ev.metaKey)} title="⇧-click to pick several">
        <span className={s.ellipsis}>{l.name}</span>
        {faint && <span className={`${s.mono} ${s.faint}`}>{faint}</span>}
      </button>
      {children}
      <button className={s.iconBtn} onClick={onEye} title={hidden ? 'Show' : 'Hide'}>
        {hidden ? <EyeOff size={13} /> : <Eye size={13} />}
      </button>
    </div>
  );
}

function CardLayers({ card, layout, selected, onPick, project }: { card: EndCard; layout: EndLayout | null; selected: string[]; onPick: (id: string, add?: boolean) => void; project: Project }) {
  const [menu, setMenu] = useState<MenuPlace | null>(null);
  const [copying, setCopying] = useState(false);
  // Front to back, as they stack
  const layers = [...card.layers].sort((a, b) => b.z - a.z);
  const hide = (id: string) =>
    editCard(card.id, (c) => {
      const next = c.hide?.includes(id) ? c.hide.filter((x) => x !== id) : [...(c.hide ?? []), id];
      return { ...c, hide: next.length ? next : undefined };
    });
  return (
    <>
      {layout && (
        <section className={s.section}>
          <h3 className={s.sectionTitle}>
            Layout <span className={s.faint}>{layout.name}</span>
          </h3>
          <div className={w.list}>
            {[...layout.layers].reverse().map((l) => (
              <LayerRow key={l.id} l={l} on={selected.includes(l.id)} hidden={l.hidden || !!card.hide?.includes(l.id)} onPick={(add) => onPick(l.id, add)} onEye={() => hide(l.id)} />
            ))}
          </div>
          <p className={s.hint}>Always on top, and in the same place on every card using this layout. The eye leaves one out of this card only.</p>
        </section>
      )}
      <section className={s.section}>
        <h3 className={s.sectionTitle}>
          Scene
          <span className={w.addWrap}>
            <button className={s.btn} data-on={copying} onClick={() => setCopying((c) => !c)} title="Copy layers from the archetype scenes and genre windows, exactly where they were">
              <Copy size={13} /> Copy from
            </button>
            <button
              className={s.btn}
              onClick={(ev) => {
                const r = ev.currentTarget.getBoundingClientRect();
                setMenu((m) => (m ? null : placeMenu(r)));
              }}
              aria-expanded={!!menu}
            >
              <Plus size={13} /> Add
            </button>
            {menu && <AddMenu at={menu} card={card} project={project} onClose={() => setMenu(null)} onAdded={onPick} />}
          </span>
        </h3>
        {copying && <CopyFrom project={project} card={card} onAdded={onPick} />}
        <div className={w.list}>
          {layers.map((l) => (
            <LayerRow key={l.id} l={l} on={selected.includes(l.id)} hidden={l.hidden} faint={String(Math.round(-l.z))} onPick={(add) => onPick(l.id, add)} onEye={() => editLayer(l.id, (x) => ({ ...x, hidden: !x.hidden }))} />
          ))}
        </div>
        {!!layers.length && <p className={s.hint}>Front to back. The number is how far back it stands.</p>}
        {!layers.length && <p className={s.hint}>Empty. Copy a scene in, add scenery and pieces, or drop or paste (⌘V) an image.</p>}
      </section>
    </>
  );
}

/* --------------------------------------------------------------- copy from */

function CopyFrom({ project, card, onAdded }: { project: Project; card: EndCard; onAdded: (id: string) => void }) {
  const sources = sceneSources(project);
  // Start on the scene this card was made for, if there is one
  const own = sources.find((x) => x.template.genres.some((g) => card.genres.includes(g)) && x.from === (card.kind === 'genre' ? 'windows' : 'archetypes'));
  const [sid, setSid] = useState<string>(own?.template.id ?? sources[0]?.template.id ?? '');
  const [atRest, setAtRest] = useState(true);
  const src = sources.find((x) => x.template.id === sid) ?? null;
  const W = project.frame.w, H = project.frame.h;
  // The genre windows are copied as seen once stepped inside; the archetype scenes at rest or as they start
  const u = !src || src.from === 'windows' || atRest ? 1 : 0;
  if (!sources.length) return <p className={s.hint}>No archetype scenes or genre windows to copy from yet.</p>;

  const copyAll = () => {
    if (!src) return;
    editCard(card.id, (c) => ({ ...c, ...bakeScene(src, u, W, H) }));
    toast.success(`Copied ${src.template.name}`, { description: 'Its backdrop, colour grade and every layer, replacing this card’s scene. ⌘Z puts it back.' });
  };
  const copyOne = (l: WindowLayer) => {
    if (!src) return;
    const baked = bakeLayer(src, l, u, W, H);
    addToCard(card.id, [baked]);
    onAdded(baked.id);
  };
  return (
    <div className={e.copy}>
      <select className={s.select} value={sid} onChange={(ev) => setSid(ev.target.value)} aria-label="The scene to copy from">
        {(['archetypes', 'windows'] as const).map((from) => (
          <optgroup key={from} label={from === 'archetypes' ? 'Archetype scenes' : 'Genre windows'}>
            {sources
              .filter((x) => x.from === from)
              .map((x) => (
                <option key={x.template.id} value={x.template.id}>
                  {x.template.name}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
      {src?.from === 'archetypes' && (
        <div className={s.seg}>
          <button className={s.segItem} data-on={atRest} onClick={() => setAtRest(true)} title="Where each layer comes to rest, as in the editor's End">
            At rest
          </button>
          <button className={s.segItem} data-on={!atRest} onClick={() => setAtRest(false)} title="As the scene starts, the moment its screen arrives">
            At the start
          </button>
        </div>
      )}
      {src && (
        <>
          <button className={s.btnWide} onClick={copyAll} title="Replace this card's scene with this one: backdrop, colour grade and every layer">
            Copy the whole scene
          </button>
          <div className={e.copyList}>
            {[...src.template.layers]
              .sort((a, b) => b.z - a.z)
              .map((l) => (
                <button key={l.id} className={e.copyRow} onClick={() => copyOne(l)} title="Copy this layer onto the card, exactly where it is in the scene">
                  <span className={e.copyThumb}>
                    <PieceThumb project={project} layer={l} />
                  </span>
                  <span className={s.ellipsis}>{l.name}</span>
                  <Plus size={13} />
                </button>
              ))}
          </div>
          <p className={s.hint}>{src.from === 'windows' ? 'As seen once stepped inside the top window.' : atRest ? 'Where each layer comes to rest.' : 'As the scene starts.'} One layer keeps its own colour; the scene&rsquo;s grade comes with the whole scene.</p>
        </>
      )}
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
  return <canvas ref={ref} width={64} height={64} />;
}

/* --------------------------------------------------------------- add menu */

type MenuPlace = { x: number; top?: number; bottom?: number; maxHeight: number; up: boolean };
const MENU_W = 320;
const MENU_H = 520;

/** Opens below the button, or above it when there's more room there */
function placeMenu(r: DOMRect): MenuPlace {
  const vw = window.innerWidth, vh = window.innerHeight;
  const want = Math.min(MENU_H, vh * 0.7);
  const below = vh - r.bottom - 14, above = r.top - 14;
  const up = below < want && above > below;
  const x = Math.max(8, Math.min(r.left, vw - MENU_W - 8));
  return up ? { x, bottom: vh - r.top + 6, maxHeight: Math.min(want, above), up } : { x, top: r.bottom + 6, maxHeight: Math.min(want, below), up };
}

function useCloseOutside(ref: React.RefObject<HTMLElement | null>, onClose: () => void) {
  useEffect(() => {
    const close = (ev: PointerEvent) => {
      if (!ref.current?.contains(ev.target as Node) && !(ev.target as HTMLElement).closest?.(`.${w.addWrap}`)) onClose();
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [ref, onClose]);
}

function AddMenu({ at, card, project, onClose, onAdded }: { at: MenuPlace; card: EndCard; project: Project; onClose: () => void; onAdded: (id: string) => void }) {
  const plates = usePlates();
  const ref = useRef<HTMLDivElement>(null);
  useCloseOutside(ref, onClose);
  const add = (name: string, source: Layer['source'], depth: number, size: { width?: number; cover?: boolean }, extra: Partial<Layer> = {}, assets: Asset[] = []) => {
    const l = sceneLayer(project, card, name, source, depth, size, extra, assets);
    addToCard(card.id, [l], assets);
    onAdded(l.id);
    onClose();
  };
  const cut = (assetId: string, cutoutId: string | null = null) => {
    onClose();
    openCut(assetId, cutoutId);
  };
  const scenery: ShapeId[] = ['hill', 'wave', 'cloud', 'star', 'arch', 'circle', 'rounded', 'rect'];
  return (
    <div className={w.menu} ref={ref} role="menu" data-up={at.up} style={{ top: at.top, bottom: at.bottom, left: at.x, maxHeight: at.maxHeight }}>
      <div className={w.menuGroup}>Scenery</div>
      <div className={w.chips}>
        {scenery.map((id) => {
          const def = SHAPES.find((x) => x.id === id)!;
          const color = id === 'cloud' ? '#fffaf0' : id === 'wave' ? '#33476b' : id === 'star' ? '#c99b3b' : '#5a6b3a';
          return (
            <button key={id} className={w.chip} onClick={() => add(def.label, { kind: 'paper', w: def.w, h: def.h, color, shape: id, edge: 'deckle' }, 500, { width: id === 'hill' || id === 'wave' ? 380 : 120 })}>
              {def.label}
            </button>
          );
        })}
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
      <div className={w.menuGroup}>Plates · a click adds it whole to fill the card, ✂ cuts a piece from it (it lands on this card)</div>
      <div className={w.thumbs}>
        {[...project.assets, ...plates].map((a: Asset) => (
          <div key={a.id} className={w.tile}>
            <button className={w.thumb} title={`${a.name}: click to add it whole · ✂ to cut a piece from it`} onClick={() => add(a.name, { kind: 'asset', id: a.id }, 1000, { cover: true }, {}, project.assets.some((x) => x.id === a.id) ? [] : [a])}>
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

/* ========================================================== left: layouts */

function LayoutList({ kit, current, onPick }: { kit: EndKit; current: string | null; onPick: (id: string | null) => void }) {
  const add = (y: EndLayout) => {
    editEnds((k) => ({ ...k, layouts: [...k.layouts, y] }));
    onPick(y.id);
  };
  return (
    <section className={s.section}>
      <h3 className={s.sectionTitle}>
        Layouts
        <button className={s.iconBtn} onClick={() => add(emptyLayout())} title="New, empty layout">
          <Plus size={14} />
        </button>
      </h3>
      {!kit.layouts.length && (
        <>
          <p className={s.hint}>Where the words and books go, whatever is behind them. Start from the Summary screen&rsquo;s: three favourites, then the archetype and the year&rsquo;s numbers on a paper band.</p>
          <button className={s.btn} onClick={() => add(newLayout())}>
            Start the Summary layout
          </button>
        </>
      )}
      <div className={w.list}>
        {kit.layouts.map((y) => (
          <button key={y.id} className={w.item} data-on={y.id === current} onClick={() => onPick(y.id)}>
            <PanelsTopLeft size={14} />
            <span className={w.itemText}>
              <span className={s.ellipsis}>{y.name}</span>
              <span className={`${s.faint} ${s.ellipsis}`}>
                {y.layers.length} layer{y.layers.length === 1 ? '' : 's'} · on {usersOf(kit, y.id).length} card{usersOf(kit, y.id).length === 1 ? '' : 's'}
              </span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

function LayoutLayers({ layout, selected, onPick }: { layout: EndLayout; selected: string[]; onPick: (id: string, add?: boolean) => void }) {
  const [menu, setMenu] = useState<MenuPlace | null>(null);
  /** Moves a layer up (nearer the top of the list, drawn later) or down */
  const move = (id: string, by: number) =>
    editLayout(layout.id, (y) => {
      const i = y.layers.findIndex((l) => l.id === id), j = i + by;
      if (i < 0 || j < 0 || j >= y.layers.length) return y;
      const layers = [...y.layers];
      [layers[i], layers[j]] = [layers[j], layers[i]];
      return { ...y, layers };
    });
  const list = [...layout.layers].reverse();
  return (
    <section className={s.section}>
      <h3 className={s.sectionTitle}>
        Layers
        <span className={w.addWrap}>
          <button
            className={s.btn}
            onClick={(ev) => {
              const r = ev.currentTarget.getBoundingClientRect();
              setMenu((m) => (m ? null : placeMenu(r)));
            }}
            aria-expanded={!!menu}
          >
            <Plus size={13} /> Add
          </button>
          {menu && <LayoutAddMenu at={menu} layout={layout} onClose={() => setMenu(null)} onAdded={onPick} />}
        </span>
      </h3>
      <div className={w.list}>
        {list.map((l, i) => (
          <LayerRow key={l.id} l={l} on={selected.includes(l.id)} hidden={l.hidden} onPick={(add) => onPick(l.id, add)} onEye={() => editLayer(l.id, (x) => ({ ...x, hidden: !x.hidden }))}>
            <button className={s.iconBtn} disabled={i === 0} onClick={() => move(l.id, 1)} title="Bring forward">
              <ArrowUp size={13} />
            </button>
            <button className={s.iconBtn} disabled={i === list.length - 1} onClick={() => move(l.id, -1)} title="Send back">
              <ArrowDown size={13} />
            </button>
          </LayerRow>
        ))}
      </div>
      {!!list.length && <p className={s.hint}>Top of the list is drawn on top. Hidden here, a layer is gone from every card.</p>}
    </section>
  );
}

/** The type the story fills, ready to place */
const TYPE_PRESETS: { label: string; text: string; size: number; font?: string; weight?: number; italic?: boolean; width?: number }[] = [
  { label: 'Archetype', text: '{archetype}', size: 38, font: 'display', weight: 700 },
  { label: 'Archetype subtitle', text: '{archetypeLine}', size: 17, italic: true, width: 300 },
  { label: 'Books & pages', text: '{books} books · {pages} pages', size: 20 },
  { label: 'Top genre', text: 'Top genre: {genre1}', size: 20 },
  { label: 'Top author', text: 'Top author: {topAuthor}', size: 20 },
  { label: 'Average rating', text: '{avgRating} stars on average', size: 20 },
  { label: 'Summary line', text: '{summaryLine}', size: 16, italic: true, width: 290 },
  { label: 'Year', text: 'My {year} in books', size: 22, font: 'display', italic: true },
  { label: 'Text', text: 'Words', size: 24 },
];

function LayoutAddMenu({ at, layout, onClose, onAdded }: { at: MenuPlace; layout: EndLayout; onClose: () => void; onAdded: (id: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useCloseOutside(ref, onClose);
  const add = (layers: WindowLayer[]) => {
    addToLayout(layout.id, layers);
    onAdded(layers[layers.length - 1].id);
    onClose();
  };
  const cover = (slot: string, x = 0, rotation = 0) =>
    newLayer({ name: COVER_SLOTS.find((c) => c.id === slot)?.label ?? slot, source: { kind: 'cover', slot }, x, y: 190, z: 0, scale: 0.44, rotation, shadow: 1, softness: 0.2 }) as WindowLayer;
  return (
    <div className={w.menu} ref={ref} role="menu" data-up={at.up} style={{ top: at.top, bottom: at.bottom, left: at.x, maxHeight: at.maxHeight }}>
      <div className={w.menuGroup}>Type · filled with the reader&rsquo;s data</div>
      <div className={w.chips}>
        {TYPE_PRESETS.map((t) => (
          <button key={t.label} className={w.chip} onClick={() => add([newLayer({ name: t.label, source: { ...TEXT_DEFAULT, text: t.text, size: t.size, font: t.font ?? TEXT_DEFAULT.font, weight: t.weight ?? 400, italic: !!t.italic, width: t.width ?? 0 }, z: 0, shadow: 0 }) as WindowLayer])}>
            {t.label}
          </button>
        ))}
      </div>
      <div className={w.menuGroup}>Books</div>
      <div className={w.chips}>
        <button className={w.chip} onClick={() => add([cover('top1', -104, -7), cover('top3', 104, 7), cover('top2', 0, 0)])}>
          Top 3, fanned
        </button>
        <button className={w.chip} onClick={() => add([1, 2, 3, 4, 5].map((n, i) => ({ ...cover(`top${n}`, (i - 2) * 70), scale: 0.3 })))}>
          Top 5, in a row
        </button>
        {COVER_SLOTS.map((c) => (
          <button key={c.id} className={w.chip} onClick={() => add([cover(c.id)])}>
            {c.label}
          </button>
        ))}
      </div>
      <div className={w.menuGroup}>Paper, to set the words on</div>
      <div className={w.chips}>
        <button className={w.chip} onClick={() => add([newLayer({ name: 'Band', source: { kind: 'paper', w: 340, h: 300, color: '#f4ecdc', shape: 'rect', edge: 'deckle' }, y: -200, z: 0, shadow: 1, softness: 0.2 }) as WindowLayer])}>
          Band
        </button>
        <button className={w.chip} onClick={() => add([newLayer({ name: 'Label', source: { kind: 'paper', w: 260, h: 70, color: '#f4ecdc', shape: 'rounded', edge: 'clean' }, z: 0, shadow: 1, softness: 0.2 }) as WindowLayer])}>
          Label
        </button>
        <button className={w.chip} onClick={() => add([newLayer({ name: 'Torn strip', source: { kind: 'paper', w: 390, h: 120, color: '#f4ecdc', shape: 'rect', edge: 'torn' }, y: -330, z: 0, shadow: 1, softness: 0.2 }) as WindowLayer])}>
          Torn strip
        </button>
        <button className={w.chip} onClick={() => add([newLayer({ name: 'Seal', source: { kind: 'paper', w: 110, h: 110, color: '#7a2e2a', shape: 'circle', edge: 'deckle' }, y: 40, z: 0, shadow: 1, softness: 0.2 }) as WindowLayer])}>
          Seal
        </button>
      </div>
    </div>
  );
}

/* ======================================================= left: the reader */

function ReaderData({ kit, sample }: { kit: EndKit; sample: Record<string, string> }) {
  const set = (key: string, v: string) => writeSample({ [key]: v }, `esample-${key}`);
  const picks = cardsFor(kit, sample);
  return (
    <>
      <section className={s.section}>
        <h3 className={s.sectionTitle}>The reader</h3>
        <label className={s.label} htmlFor="end-archetype">
          Archetype
        </label>
        <select id="end-archetype" className={s.select} value={sample.archetypeId ?? ''} onChange={(ev) => writeSample({ archetypeId: ev.target.value, archetype: nameOfArchetype(ev.target.value as ArchetypeId) }, 'esample-archetype')}>
          {ARCHETYPES.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <label className={s.label} htmlFor="end-genre">
          Top genre
        </label>
        <div className={w.genreInputs}>
          <input id="end-genre" className={s.fieldInput} value={sample.genre1 ?? ''} placeholder="Genre" onChange={(ev) => set('genre1', ev.target.value)} />
          <input className={`${s.fieldInput} ${w.pct}`} value={sample.genre1Pct ?? ''} placeholder="%" onChange={(ev) => set('genre1Pct', ev.target.value)} aria-label="Top genre share" />
        </div>
        <p className={s.hint}>
          They get {[picks.classic?.name, picks.archetype?.name, picks.genre?.name].filter(Boolean).join(', ') || 'no cards yet'}.
        </p>
      </section>
      <SampleReader />
    </>
  );
}

/* ================================================== centre: the reader's pick */

function Picker({ project, kit, onEdit }: { project: Project; kit: EndKit; onEdit: (id: string) => void }) {
  const sample = sampleOf(project);
  const picks = cardsFor(kit, sample);
  const [off, setOff] = useState<Set<EndKind>>(new Set());
  const ready = KINDS.filter((k) => picks[k.id] && !off.has(k.id));
  const label = (k: EndKind) => (k === 'classic' ? 'Classic' : k === 'archetype' ? nameOfArchetype(sample.archetypeId ?? '') : sample.genre1 || 'Top genre');
  return (
    <div className={e.picker}>
      <div className={e.pickerHead}>
        <h2 className={e.pickerTitle}>Pick the ones to keep</h2>
        <p className={s.faint}>As the reader sees the end: tap a card to leave it out.</p>
      </div>
      <div className={e.pickRow}>
        {KINDS.map((k) => {
          const c = picks[k.id];
          const on = !!c && !off.has(k.id);
          return (
            <div key={k.id} className={e.pickCol}>
              <button
                className={e.pick}
                data-on={on}
                disabled={!c}
                aria-pressed={on}
                onClick={() =>
                  setOff((o) => {
                    const n = new Set(o);
                    if (n.has(k.id)) n.delete(k.id);
                    else n.add(k.id);
                    return n;
                  })
                }
              >
                {c ? <CardThumb project={project} card={c} width={200} /> : <span className={e.pickEmpty}>No card for {label(k.id)}</span>}
                {c && (
                  <span className={e.pickCheck} data-on={on} aria-hidden>
                    <Check size={14} />
                  </span>
                )}
              </button>
              <div className={e.pickLabel}>
                <span>{label(k.id)}</span>
                {c && (
                  <button className={s.btnGhost} onClick={() => onEdit(c.id)}>
                    Edit {c.name}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <button className={`${s.btn} ${e.save}`} disabled={!ready.length} onClick={() => saveCards(project, ready.map((k) => picks[k.id]!))}>
        <Download size={13} /> Save {ready.length || ''} image{ready.length === 1 ? '' : 's'}
      </button>
    </div>
  );
}

/* ============================================================= inspectors */

const sameLook = (a: Adjust | undefined, b: Adjust | undefined) => JSON.stringify(tidyAdjust(a ?? {}) ?? {}) === JSON.stringify(tidyAdjust(b ?? {}) ?? {});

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
          <button className={s.iconBtn} onPointerDown={() => onCompare(true)} onPointerUp={() => onCompare(false)} onPointerLeave={() => onCompare(false)} title="Hold to see it without any colour" aria-label="Hold to compare">
            <Eye size={14} />
          </button>
          <button className={s.iconBtn} disabled={!touched} onClick={() => onWrite(() => ({}))} title="Reset" aria-label="Reset">
            <RotateCcw size={13} />
          </button>
        </>
      }
    >
      <label className={s.dialSelect}>
        <span>Preset</span>
        <select className={s.select} value={preset?.id ?? ''} onChange={(ev) => onWrite(() => ({ ...(PRESETS.find((x) => x.id === ev.target.value)?.values ?? {}) }))}>
          <option value="">{touched ? 'Your own' : 'None'}</option>
          {PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <AdjustSliders values={values} onChange={(k: AdjustId, v: number) => onWrite((a) => ({ ...a, [k]: v }), `elook-${k}`)} />
    </Folder>
  );
}

function Swatches({ value, colors, onChange }: { value: string; colors: string[]; onChange: (c: string) => void }) {
  return (
    <div className={w.swatches}>
      {colors.map((c) => (
        <button key={c} className={w.swatch} style={{ background: c }} data-on={c.toLowerCase() === value.toLowerCase()} onClick={() => onChange(c)} aria-label={c} />
      ))}
      <input className={w.colorInput} type="color" value={value} onChange={(ev) => onChange(ev.target.value)} aria-label="Any colour" />
    </div>
  );
}

function LayerInspector({
  layer,
  inLayout,
  layout,
  kit,
  card,
  onGone,
  onPick,
  onCompare,
}: {
  layer: WindowLayer;
  inLayout: boolean;
  layout: EndLayout | null;
  kit: EndKit;
  /** The card it's being edited on (the Cards tab) */
  card: EndCard | null;
  onGone: () => void;
  onPick: (id: string) => void;
  onCompare: (on: boolean) => void;
}) {
  const patch: LayerPatch = (p, tag) => editLayer(layer.id, (l) => ({ ...l, ...p }), tag);
  const set = (k: 'x' | 'y' | 'scale' | 'rotation' | 'opacity', v: number) => patch({ [k]: v }, `eprop-${layer.id}-${k}`);
  const depth = -layer.z;
  const src = layer.source;
  const cutouts = useStudio((x) => x.project.cutouts);
  const cutout = src.kind === 'cutout' ? cutouts.find((c) => c.id === src.id) : null;
  const plateId = cutout?.assetId ?? (src.kind === 'asset' ? src.id : null);
  const users = layout ? usersOf(kit, layout.id).length : 0;
  /** Nearer or further, keeping its place and size on the card: only how it's lit changes */
  const setDepth = (d: number) =>
    editLayer(
      layer.id,
      (l) => {
        const r = depthScale(1, -l.z) / depthScale(1, d);
        return { ...l, z: -d, x: round(l.x * r, 1), y: round(l.y * r, 1), scale: round(l.scale * r, 3) };
      },
      `edepth-${layer.id}`,
    );
  return (
    <>
      <section className={s.section}>
        <h3 className={s.sectionTitle}>
          <input className={s.nameInput} value={layer.name} onChange={(ev) => patch({ name: ev.target.value }, `ename-${layer.id}`)} aria-label="Layer name" />
          <span className={s.iconRow}>
            <button className={s.iconBtn} data-on={!!layer.flipX} aria-pressed={!!layer.flipX} onClick={() => patch({ flipX: layer.flipX ? undefined : true })} title="Flip horizontally">
              <FlipHorizontal2 size={13} />
            </button>
            <button className={s.iconBtn} data-on={!!layer.flipY} aria-pressed={!!layer.flipY} onClick={() => patch({ flipY: layer.flipY ? undefined : true })} title="Flip vertically">
              <FlipVertical2 size={13} />
            </button>
            <button className={s.iconBtn} data-on={!!layer.locked} aria-pressed={!!layer.locked} onClick={() => patch({ locked: !layer.locked })} title={layer.locked ? 'Unlock: drag it on the stage again' : 'Lock: clicks still pick it, drags leave it be'}>
              {layer.locked ? <Lock size={13} /> : <LockOpen size={13} />}
            </button>
            <button className={s.iconBtn} onClick={() => onPick(duplicateLayer(layer.id))} title="Duplicate (⌘D). ⌘C and ⌘V copy it to another layout or card">
              <Copy size={13} />
            </button>
            <button className={s.iconBtn} onClick={() => (removeLayer(layer.id), onGone())} title="Delete (⌫)">
              <Trash2 size={13} />
            </button>
          </span>
        </h3>
        {inLayout && layout && (
          <div className={w.state} data-inside>
            In the layout &ldquo;{layout.name}&rdquo;: it moves on every card using it ({users}).
            {card && (
              <>
                {' '}
                <button className={s.btnGhost} onClick={() => editCard(card.id, (c) => ({ ...c, hide: [...(c.hide ?? []), layer.id] }))}>
                  Leave out of this card
                </button>
              </>
            )}
          </div>
        )}
        {plateId && !inLayout && (
          <button className={s.btnWide} onClick={() => openCut(plateId, cutout?.id ?? null)} title="The new piece lands on this card">
            <Scissors size={13} /> {cutout ? 'Re-cut the piece' : 'Cut a piece from it'}
          </button>
        )}
        <DialSlider label="X" value={layer.x} min={-600} max={600} step={1} reset={0} onChange={(v) => set('x', v)} />
        <DialSlider label="Y" value={layer.y} min={-600} max={600} step={1} reset={0} onChange={(v) => set('y', v)} />
        <DialSlider label="Scale" value={layer.scale} min={0.05} max={4} step={0.001} curve={3} unit="×" origin={0.05} onChange={(v) => set('scale', v)} />
        <DialSlider label="Rotation" value={layer.rotation} min={-180} max={180} step={1} unit="°" reset={0} onChange={(v) => set('rotation', v)} />
        <DialSlider label="Opacity" value={layer.opacity} min={0} max={1} step={0.01} reset={1} onChange={(v) => set('opacity', v)} />
        {!inLayout && <DialSlider label="Depth" value={depth} min={0} max={2500} step={10} title="How far back it stands. It keeps its place and size on the card; only how it's lit changes" onChange={setDepth} />}
        <DialSlider label="Shadow" value={layer.shadow} min={0} max={1} step={0.01} onChange={(v) => patch({ shadow: v }, `eshadow-${layer.id}`)} />
        {src.kind !== 'paper' && src.kind !== 'cover' && (
          <>
            <DialSlider label="Die-cut margin" value={layer.border} min={0} max={60} step={1} reset={0} onChange={(v) => patch({ border: v }, `eborder-${layer.id}`)} />
            {layer.border > 0 && <Swatches value={layer.borderColor} colors={PAPER_SWATCHES} onChange={(c) => patch({ borderColor: c }, `ebc-${layer.id}`)} />}
          </>
        )}
        {!inLayout && (
          <>
            <DialSlider label="Soft edge" value={layer.feather ?? 0} min={0} max={240} step={1} reset={0} onChange={(v) => patch({ feather: v || undefined }, `efeather-${layer.id}`)} />
            <div className={s.row}>
              <span className={s.label}>Idle</span>
              <select className={s.select} value={layer.idle.type} onChange={(ev) => patch({ idle: { ...layer.idle, type: ev.target.value as Idle } })}>
                {IDLES.map((i) => (
                  <option key={i} value={i}>
                    {i === 'none' ? 'Still' : i[0].toUpperCase() + i.slice(1)}
                  </option>
                ))}
              </select>
            </div>
            {layer.idle.type !== 'none' && (
              <>
                <DialSlider label="Amount" value={layer.idle.amount} min={0} max={1} step={0.01} onChange={(v) => patch({ idle: { ...layer.idle, amount: v } }, `eidle-${layer.id}`)} />
                <DialSlider label="Period" value={layer.idle.period} min={0.5} max={12} step={0.1} unit="s" onChange={(v) => patch({ idle: { ...layer.idle, period: v } }, `eidlep-${layer.id}`)} />
              </>
            )}
            <p className={s.hint}>Idle loops move in the story; a saved image is still.</p>
          </>
        )}
        <LookFolder title="Colour" values={layer.adjust ?? {}} onWrite={(fn, tag) => editLayer(layer.id, (l) => ({ ...l, adjust: tidyAdjust(fn(l.adjust ?? {})) }), tag && `${tag}-${layer.id}`)} onCompare={onCompare} />
      </section>
      {src.kind === 'text' && <TextFields layer={layer} onPatch={patch} />}
      {src.kind === 'paper' && <ShapeFields layer={layer} onPatch={patch} />}
      {src.kind === 'cover' && <CoverFields layer={layer} onPatch={patch} />}
      {inLayout && <DataFields layer={layer} onPatch={patch} />}
      {inLayout && card?.ink && src.kind === 'text' && <p className={`${s.hint} ${w.pad}`}>This card prints every word in its own ink, over the colour set here.</p>}
    </>
  );
}

function CardInspector({ card, kit, onGone, onCompare }: { card: EndCard; kit: EndKit; onGone: () => void; onCompare: (on: boolean) => void }) {
  const patch = (p: Partial<EndCard>, tag?: string) => editCard(card.id, (c) => ({ ...c, ...p }), tag);
  const fallback = card.kind !== 'classic' && kit.fallback?.[card.kind] === card.id;
  const setFallback = (on: boolean) => editEnds((k) => ({ ...k, fallback: { ...k.fallback, [card.kind]: on ? card.id : undefined } }));
  const duplicate = () => editEnds((k) => ({ ...k, cards: [...k.cards, { ...structuredClone(card), id: uid('e_'), name: `${card.name} copy`, layers: card.layers.map((l) => ({ ...structuredClone(l), id: uid('l_') })) }] }));
  return (
    <section className={s.section}>
      <h3 className={s.sectionTitle}>
        Card
        <span className={s.iconRow}>
          <button className={s.iconBtn} onClick={duplicate} title="Duplicate card">
            <Copy size={13} />
          </button>
          <button
            className={s.iconBtn}
            onClick={() => {
              editEnds((k) => ({ ...k, cards: k.cards.filter((c) => c.id !== card.id), fallback: k.fallback && Object.fromEntries(Object.entries(k.fallback).filter(([, v]) => v !== card.id)) }));
              onGone();
            }}
            title="Delete card"
          >
            <Trash2 size={13} />
          </button>
        </span>
      </h3>
      <input className={s.fieldInput} value={card.name} onChange={(ev) => patch({ name: ev.target.value }, `ename-${card.id}`)} aria-label="Card name" />
      <span className={s.label}>For</span>
      <div className={s.seg}>
        {KINDS.map((k) => (
          <button key={k.id} className={s.segItem} data-on={card.kind === k.id} onClick={() => patch({ kind: k.id, genres: [] })} title={k.hint}>
            {k.label}
          </button>
        ))}
      </div>
      {card.kind === 'archetype' && (
        <select className={s.select} value={card.genres[0] ?? ''} onChange={(ev) => patch({ genres: ev.target.value ? [ev.target.value] : [] })} aria-label="Archetype it stands for">
          <option value="">No archetype</option>
          {ARCHETYPES.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
              {kit.cards.some((c) => c.id !== card.id && c.kind === 'archetype' && c.genres.includes(a.id)) ? ' (has a card)' : ''}
            </option>
          ))}
        </select>
      )}
      {card.kind === 'genre' && (
        <input
          key={`${card.id}-${card.genres.join(',')}`}
          className={s.fieldInput}
          defaultValue={card.genres.join(', ')}
          placeholder="Fantasy, Romantasy"
          aria-label="Genres it stands for"
          onBlur={(ev) => patch({ genres: ev.target.value.split(',').map((g) => g.trim()).filter(Boolean) })}
          onKeyDown={(ev) => ev.key === 'Enter' && (ev.target as HTMLInputElement).blur()}
        />
      )}
      {card.kind !== 'classic' && (
        <label className={s.toggle}>
          <input type="checkbox" checked={fallback} onChange={(ev) => setFallback(ev.target.checked)} />
          <span className={s.toggleTrack} />
          {card.kind === 'archetype' ? 'Use for any archetype without a card' : 'Use for any genre without a card'}
        </label>
      )}
      {card.kind === 'classic' && kit.cards.find((c) => c.kind === 'classic')?.id !== card.id && <p className={s.hint}>Readers get the first classic card. Delete or retype the ones above it to use this one.</p>}

      <span className={s.label}>Layout</span>
      <select className={s.select} value={card.layout ?? ''} onChange={(ev) => patch({ layout: ev.target.value || undefined })} aria-label="Layout">
        <option value="">None</option>
        {kit.layouts.map((y) => (
          <option key={y.id} value={y.id}>
            {y.name}
          </option>
        ))}
      </select>
      <span className={s.label}>Ink</span>
      <div className={s.row}>
        <Swatches value={card.ink ?? '#1d1a16'} colors={INK_SWATCHES} onChange={(c) => patch({ ink: c }, `eink-${card.id}`)} />
      </div>
      {card.ink ? (
        <button className={s.btnGhost} onClick={() => patch({ ink: undefined })}>
          Use the layout&rsquo;s own colours
        </button>
      ) : (
        <p className={s.hint}>Pick one to print all the layout&rsquo;s words in it on this card, say over a dark scene.</p>
      )}
      <span className={s.label}>Backdrop</span>
      <Swatches value={card.backdrop} colors={['#e9dfc7', '#f4ecdc', '#d8c7a3', '#b9c4c9', '#33476b', '#2b2620', '#7a2e2a']} onChange={(c) => patch({ backdrop: c }, `ebg-${card.id}`)} />
      <LookFolder title="Colour grade" values={card.grade ?? {}} onWrite={(fn, tag) => editCard(card.id, (c) => ({ ...c, grade: tidyAdjust(fn(c.grade ?? {})) }), tag && `${tag}-grade-${card.id}`)} onCompare={onCompare} />
      <p className={s.hint}>The grade colours the scene only, never the layout over it.</p>
    </section>
  );
}

function LayoutInspector({ layout, kit, onGone }: { layout: EndLayout; kit: EndKit; onGone: () => void }) {
  const users = usersOf(kit, layout.id);
  const others = kit.cards.filter((c) => c.layout !== layout.id);
  return (
    <section className={s.section}>
      <h3 className={s.sectionTitle}>
        Layout
        <span className={s.iconRow}>
          <button
            className={s.iconBtn}
            onClick={() => editEnds((k) => ({ ...k, layouts: [...k.layouts, { ...structuredClone(layout), id: uid('y_'), name: `${layout.name} copy`, layers: layout.layers.map((l) => ({ ...structuredClone(l), id: uid('l_') })) }] }))}
            title="Duplicate layout"
          >
            <Copy size={13} />
          </button>
          <button
            className={s.iconBtn}
            onClick={() => {
              editEnds((k) => ({ ...k, layouts: k.layouts.filter((y) => y.id !== layout.id), cards: k.cards.map((c) => (c.layout === layout.id ? { ...c, layout: undefined } : c)) }));
              onGone();
            }}
            title="Delete layout (its cards are left with none)"
          >
            <Trash2 size={13} />
          </button>
        </span>
      </h3>
      <input className={s.fieldInput} value={layout.name} onChange={(ev) => editLayout(layout.id, (y) => ({ ...y, name: ev.target.value }), `ylname-${layout.id}`)} aria-label="Layout name" />
      <p className={s.hint}>
        On {users.length} card{users.length === 1 ? '' : 's'}
        {users.length ? `: ${users.map((c) => c.name).join(', ')}` : ''}.
      </p>
      {!!others.length && (
        <button className={s.btnWide} onClick={() => editEnds((k) => ({ ...k, cards: k.cards.map((c) => ({ ...c, layout: layout.id })) }))}>
          Use on every card ({others.length} more)
        </button>
      )}
      <p className={s.hint}>Positions are frame px from the middle of the card, so they&rsquo;re the same on every one. Use Over, below the stage, to check the words against each card&rsquo;s scene.</p>
    </section>
  );
}
