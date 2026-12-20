'use client';

import { lerp } from './anim';
import { FULL_FRAME, sceneKitOf } from './archetypes';
import { sourceSize } from './assets';
import { coverBook, passes, sampleOf } from './data';
import { matchTemplate } from './match';
import { newLayer, uid, type EndCard, type EndKind, type EndKit, type EndLayout, type Layer, type Project, type WindowKit, type WindowLayer, type WindowTemplate } from './model';
import { TEXT_DEFAULT } from './place';
import { bookFor, depthScale, kitOf, pieceNow, renderWindows, valueAt, viewInto, type Placement } from './windows';

/**
 * End cards: the summaries at the end of the story, which the reader picks
 * from and saves, as Spotify Wrapped's are. Every reader gets three: a
 * classic one, one made for their archetype and one for their top genre.
 *
 * A card is two things drawn one over the other:
 *
 * - its scene: a full-frame diorama built exactly like an archetype scene
 *   (a window template with the whole frame for a window, seen at rest), so
 *   layers copied out of the archetype scenes and genre windows look on the
 *   card just as they did there;
 * - its layout: the words and books, which always sit in the same place on
 *   every card that uses it, whatever the scene behind them does.
 */

type Book = Pick<Project, 'cutouts' | 'assets' | 'sample'>;

export const KINDS: { id: EndKind; label: string; hint: string }[] = [
  { id: 'classic', label: 'Classic', hint: 'The same for every reader' },
  { id: 'archetype', label: 'Archetype', hint: 'Made for the reader’s archetype' },
  { id: 'genre', label: 'Top genre', hint: 'Made for the reader’s top genre' },
];

export const newEndKit = (): EndKit => ({ layouts: [], cards: [] });
export const endKitOf = (p: Pick<Project, 'ends'>): EndKit => p.ends ?? newEndKit();

const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

/* ---------------------------------------------------------------- layouts -- */

const text = (name: string, value: string, y: number, extra: Partial<WindowLayer['source'] & { kind: 'text' }> = {}, x = 0): WindowLayer =>
  newLayer({ name, source: { ...TEXT_DEFAULT, text: value, width: 0, ...extra }, x, y, z: 0, shadow: 0 });

const cover = (slot: string, n: number, x: number, y: number, rotation: number): WindowLayer =>
  newLayer({ name: `Favourite ${n}`, source: { kind: 'cover', slot }, x, y, z: 0, scale: 0.44, rotation, shadow: 1, softness: 0.2 });

/**
 * A first layout, after the book's Summary screen: three favourites fanned
 * across the top, then a paper band with the archetype and the year's numbers
 * on it, so the words read over any scene.
 */
export function newLayout(name = 'Summary'): EndLayout {
  return {
    id: uid('y_'),
    name,
    layers: [
      text('Year', 'My {year} in books', 352, { font: 'display', size: 22, italic: true, color: '#f4ecdc' }),
      cover('top1', 1, -104, 190, -7),
      cover('top3', 3, 104, 190, 7),
      cover('top2', 2, 0, 205, 0),
      newLayer({ name: 'Band', source: { kind: 'paper', w: 340, h: 330, color: '#f4ecdc', shape: 'rect', edge: 'deckle' }, x: 0, y: -200, z: 0, shadow: 1, softness: 0.2 }),
      text('You are', 'You are', -62, { size: 18, italic: true }),
      text('Archetype', '{archetype}', -100, { font: 'display', size: 38, weight: 700 }),
      text('Books', '{books} books · {pages} pages', -165, { size: 20 }),
      text('Top genre', 'Top genre: {genre1}', -200, { size: 20 }),
      text('Top author', 'Top author: {topAuthor}', -235, { size: 20 }),
      text('Line', '{summaryLine}', -290, { size: 16, italic: true, width: 290 }),
    ],
  };
}

/** A blank layout */
export const emptyLayout = (name = 'New layout'): EndLayout => ({ id: uid('y_'), name, layers: [] });

/* ------------------------------------------------------------------ cards -- */

const BACKDROPS: Record<EndKind, string> = { classic: '#2b2620', archetype: '#33476b', genre: '#e9dfc7' };

export function newCard(kind: EndKind, name: string, stands: string[] = [], layout?: string): EndCard {
  return {
    id: uid('e_'),
    name,
    kind,
    genres: kind === 'classic' ? [] : stands,
    shape: 'pane',
    backdrop: BACKDROPS[kind],
    layers: [],
    enter: { duration: 2.4, ease: { id: 'out-quart' }, zoom: 1, pan: { x: 0, y: 0 } },
    ...(layout ? { layout } : {}),
  };
}

/** The cards of one kind, as a window kit, so they match a reader as the scenes do */
const kindKit = (kit: EndKit, kind: EndKind): WindowKit => ({ paper: '', slots: [FULL_FRAME], templates: kit.cards.filter((c) => c.kind === kind), fallback: kit.fallback?.[kind] });

/** The card a reader gets of each kind: the first classic one, and those standing for their archetype and top genre */
export function cardsFor(kit: EndKit, sample: Record<string, string>): Record<EndKind, EndCard | null> {
  return {
    classic: kit.cards.find((c) => c.kind === 'classic') ?? null,
    archetype: (matchTemplate(kindKit(kit, 'archetype'), sample.archetypeId ?? '') as EndCard | null) ?? null,
    genre: (matchTemplate(kindKit(kit, 'genre'), sample.genre1 ?? '') as EndCard | null) ?? null,
  };
}

/** Cards using a layout */
export const usersOf = (kit: EndKit, layoutId: string) => kit.cards.filter((c) => c.layout === layoutId);

/* ---------------------------------------------------- copying from scenes -- */

/** Where a scene can be copied from: the archetype scenes, or the genre windows (seen once stepped inside the top one) */
export type SceneSource = { from: 'archetypes' | 'windows'; kit: WindowKit; template: WindowTemplate };

export function sceneSources(p: Pick<Project, 'archetypes' | 'windows'>): SceneSource[] {
  const a = sceneKitOf(p), w = kitOf(p);
  return [...a.templates.map((template) => ({ from: 'archetypes' as const, kit: a, template })), ...w.templates.map((template) => ({ from: 'windows' as const, kit: w, template }))];
}

/**
 * Where a scene's layer is drawn on the frame, u of the way in (0: as its
 * screen arrives or through the window, 1: at rest inside), worked out as
 * renderWindows draws it (idle loops aside).
 */
function framed(kit: WindowKit, slotIndex: number, t: WindowTemplate, l: WindowLayer, u: number, W: number, H: number) {
  const slot = kit.slots[slotIndex];
  const hx = slot.x * W, hy = slot.y * H;
  const view = u > 0 ? viewInto(kit, slotIndex, t, u, W, H) : { cx: W / 2, cy: H / 2, kp: 1 };
  const ref = kit.slots[0] ?? slot;
  const hsx = W / 2 + (hx - view.cx) * view.kp, hsy = H / 2 + (hy - view.cy) * view.kp;
  let ex = W / 2 - ref.x * W, ey = H / 2 - ref.y * H;
  if (u > 0) {
    const end = viewInto(kit, slotIndex, t, 1, W, H);
    ex = lerp(ex, (end.cx - hx) * end.kp, u);
    ey = lerp(ey, (end.cy - hy) * end.kp, u);
  }
  const k = depthScale(view.kp, -l.z);
  const pull = 1 - k / view.kp;
  return { x: hsx + ex * pull + valueAt(l, 'x', u) * k, y: hsy + ey * pull - valueAt(l, 'y', u) * k, k };
}

/**
 * A scene's layer as a card layer that looks just as it did there: same
 * depth, moved and sized so the card, seen whole and at rest, draws it where
 * the scene did `u` of the way in. Its own move inside is folded in.
 */
export function bakeLayer(src: SceneSource, l: WindowLayer, u: number, W: number, H: number): WindowLayer {
  const f = framed(src.kit, 0, src.template, l, u, W, H);
  const k0 = depthScale(1, -l.z);
  // Its move inside is folded into where it now stands
  const rest = structuredClone(l);
  delete rest.inside;
  return {
    ...rest,
    id: uid('l_'),
    x: round((f.x - W / 2) / k0, 1),
    y: round(-(f.y - H / 2) / k0, 1),
    scale: round((valueAt(l, 'scale', u) * f.k) / k0, 4),
    rotation: round(valueAt(l, 'rotation', u), 2),
    opacity: round(valueAt(l, 'opacity', u), 3),
  };
}

/** A whole scene for a card: its layers, backdrop and grade, as the scene looks `u` of the way in */
export function bakeScene(src: SceneSource, u: number, W: number, H: number): Pick<EndCard, 'layers' | 'backdrop' | 'grade'> {
  return {
    backdrop: src.template.backdrop,
    grade: src.template.grade ? { ...src.template.grade } : undefined,
    layers: src.template.layers.map((l) => bakeLayer(src, l, u, W, H)),
  };
}

/* ------------------------------------------------------------------- draw -- */

/** The book a card's text reads: a genre card's {genre} and {genrePct} are the reader's top genre */
export function bookOf(project: Book, card: EndCard): Book {
  if (card.kind !== 'genre') return project;
  const sample = sampleOf(project);
  return bookFor(project, sample.genre1 ?? '', sample.genre1Pct ?? '');
}

/**
 * The layout layers a card draws, in paint order: what this reader has
 * (no empty cover slots, "show when" passing), in the card's ink, each a
 * hair nearer than the last so they draw in their list's order.
 */
export function layoutLayers(kit: EndKit, card: EndCard, book: Book): WindowLayer[] {
  const layout = kit.layouts.find((y) => y.id === card.layout);
  if (!layout) return [];
  const sample = sampleOf(book);
  const n = layout.layers.length;
  return layout.layers.flatMap((l, i) => {
    if (l.hidden || card.hide?.includes(l.id) || !passes(l, sample)) return [];
    if (l.source.kind === 'cover' && !coverBook(l.source.slot, sample).title) return [];
    return [{ ...l, source: cardText(l.source, card), z: -(n - i) * 0.01 }];
  });
}

/** Names that can run long: on a card a genre stays on one line, cut with an ellipsis at the layer's width */
const ONE_LINE = /\{genre1?\}/;
/** An author's name may take two lines ("Naomi / Novik"), cut on the second if it runs past that */
const TWO_LINES = /\{(topAuthor|cardAuthor)\}/;

/** A layout layer's source as the card draws it: in the card's ink, long names kept short */
function cardText(src: WindowLayer['source'], card: EndCard): WindowLayer['source'] {
  if (src.kind !== 'text') return src;
  const fit = !src.width ? {} : TWO_LINES.test(src.text) ? { maxLines: 2 } : ONE_LINE.test(src.text) ? { oneLine: true } : {};
  return { ...src, ...(card.ink ? { color: card.ink } : {}), ...fit };
}

export type CardDraw = {
  /** Canvas px per frame px */
  px: number;
  /** Seconds, for idle loops */
  time: number;
  selected?: string | null;
  plain?: boolean;
  /** Leave the scene out: just the backdrop under the layout */
  noScene?: boolean;
  onReady?: () => void;
};

/** Colors used throughout the app, offered as simple textured paper end cards */
export const SIMPLE_PAPERS: { id: string; label: string; backdrop: string; ink: string }[] = [
  { id: 'dark', label: 'Dark paper', backdrop: '#1d1a16', ink: '#f4ecdc' },
  { id: 'plum', label: 'Deep plum', backdrop: '#2a1420', ink: '#f4ecdc' },
  { id: 'slate', label: 'Slate blue', backdrop: '#33476b', ink: '#f4ecdc' },
  { id: 'terracotta', label: 'Terracotta', backdrop: '#c8553d', ink: '#f4ecdc' },
  { id: 'parchment', label: 'Parchment', backdrop: '#efe5d0', ink: '#1d1a16' },
  { id: 'sand', label: 'Warm sand', backdrop: '#d8c7a3', ink: '#1d1a16' },
  { id: 'rose', label: 'Dusty rose', backdrop: '#e8b4b8', ink: '#1d1a16' },
  { id: 'mist', label: 'Mist blue', backdrop: '#b9c4c9', ink: '#1d1a16' },
];

export const isSimpleCard = (card: EndCard) => card.id.startsWith('__simple_paper__');

/** A quiet textured-paper end card reusing the book's layout with no cluttered scene */
export function makeSimpleCard(kit: EndKit, paper: (typeof SIMPLE_PAPERS)[number]): EndCard {
  return {
    id: `__simple_paper__:${paper.id}`,
    name: paper.label,
    kind: 'classic',
    genres: [],
    shape: 'pane',
    backdrop: paper.backdrop,
    layout: kit.layouts[0]?.id,
    layers: [],
    enter: { duration: 0.4, ease: { id: 'out-quart' }, zoom: 1, pan: { x: 0, y: 0 } },
  };
}

let paperGrain: HTMLCanvasElement | null = null;
let darkGrain: HTMLCanvasElement | null = null;

/**
 * Grain for a dark paper: noise round middle grey, laid on with soft light, so
 * it brings out fibres both ways without lifting the paper toward grey.
 */
function getDarkGrain() {
  if (darkGrain || typeof document === 'undefined') return darkGrain;
  const n = 256;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(n, n);
  let seed = 7331;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < n * n; i++) {
    const v = 128 + Math.round((rnd() + rnd() - 1) * 70);
    const o = i * 4;
    img.data[o] = img.data[o + 1] = img.data[o + 2] = v;
    img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return (darkGrain = c);
}

function getPaperGrain() {
  if (paperGrain || typeof document === 'undefined') return paperGrain;
  const n = 256;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(n, n);
  let seed = 1337;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < n * n; i++) {
    const v = 228 + Math.round((rnd() - 0.5) * 34);
    const o = i * 4;
    img.data[o] = img.data[o + 1] = img.data[o + 2] = v;
    img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // Subtle laid horizontal paper fibres
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  for (let y = 0; y < n; y += 6) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(n, y + 0.5);
    ctx.stroke();
  }
  return (paperGrain = c);
}

function drawPaperFinish(ctx: CanvasRenderingContext2D, W: number, H: number, px: number, dark: boolean) {
  ctx.save();
  ctx.scale(px, px);
  const grain = dark ? getDarkGrain() : getPaperGrain();
  if (grain) {
    const pat = ctx.createPattern(grain, 'repeat');
    if (pat) {
      ctx.globalCompositeOperation = dark ? 'soft-light' : 'multiply';
      ctx.globalAlpha = dark ? 0.5 : 0.4;
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, W, H);
      // And the same grain three times as coarse, fainter: the paper's mottle
      ctx.save();
      ctx.scale(3, 3);
      ctx.globalAlpha = dark ? 0.3 : 0.18;
      ctx.fillRect(0, 0, W / 3, H / 3);
      ctx.restore();
    }
  }
  // Gentle vignette around edges like handled book paper
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  const g = ctx.createRadialGradient(W * 0.45, H * 0.38, Math.min(W, H) * 0.18, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, dark ? 'rgba(0,0,0,0.34)' : 'rgba(54,38,20,0.16)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

function isDarkHex(hex: string) {
  const h = hex.replace('#', '');
  if (h.length !== 6) return false;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 130;
}

/** Draws a card, scene then layout; returns where each was drawn, the layout's on top */
export function drawCard(ctx: CanvasRenderingContext2D, project: Project, card: EndCard, o: CardDraw): { scene: Placement[]; layout: Placement[] } {
  const W = project.frame.w, H = project.frame.h;
  const book = bookOf(project, card);
  const kit: WindowKit = { paper: card.backdrop, slots: [FULL_FRAME], templates: [card] };
  const base = { W, H, kit, active: null, u: 0, time: o.time, px: o.px, selected: o.selected, page: false, plain: o.plain, noun: 'card', onReady: o.onReady ?? (() => {}) };
  const sceneCard = o.noScene ? { ...card, layers: [] } : card;
  const scene = renderWindows(ctx, { ...base, slots: [{ template: sceneCard, genre: card.name, book }] });
  if (isSimpleCard(card)) drawPaperFinish(ctx, W, H, o.px, isDarkHex(card.backdrop));
  const over = layoutLayers(endKitOf(project), card, book);
  const layout = over.length ? renderWindows(ctx, { ...base, over: true, light: false, slots: [{ template: { ...card, layers: over, grade: undefined }, genre: card.name, book }] }) : [];
  return { scene, layout };
}

/* ----------------------------------------------------------------- export -- */

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Waits (up to `ms`) until every piece a card draws is built */
async function piecesReady(project: Project, card: EndCard, ms = 12000) {
  const book = bookOf(project, card);
  const all = [...card.layers.filter((l) => !l.hidden), ...layoutLayers(endKitOf(project), card, book)];
  const built = Promise.all(all.map((l) => new Promise<void>((res) => (pieceNow(l, book, res) ? res() : undefined))));
  await Promise.race([built, sleep(ms)]);
}

/**
 * The card as a PNG, `scale` times the frame (3: a phone's full resolution),
 * still: idle loops at their start. Drawn a few times over, since recoloured
 * pieces are made only a couple at a time.
 */
export async function cardImage(project: Project, card: EndCard, scale = 3): Promise<Blob> {
  await piecesReady(project, card);
  const c = document.createElement('canvas');
  c.width = Math.round(project.frame.w * scale);
  c.height = Math.round(project.frame.h * scale);
  const ctx = c.getContext('2d')!;
  const passes = 2 + Math.ceil(card.layers.length / 2);
  for (let i = 0; i < passes; i++) drawCard(ctx, project, card, { px: scale, time: 0 });
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not draw the card'))), 'image/png'));
}

export function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ------------------------------------------------------------ adding layers -- */

/**
 * Sizes a new scene layer standing `depth` back: `width` frame px across, or
 * (cover) filling the frame. Type reads at its own size.
 */
export function sizeLayer(l: Layer, book: Book, depth: number, frame: { w: number; h: number }, size: { width?: number; cover?: boolean }): number {
  const k = depthScale(1, depth);
  if (l.source.kind === 'text') return round(1 / k, 3);
  const box = sourceSize(l, book);
  if (size.cover) return round(Math.max(frame.w / (box.w * k), frame.h / (box.h * k)) * 1.04, 3);
  return round((size.width ?? 160) / (box.w * k), 3);
}

/* -------------------------------------------------------------- alignment -- */

/** Edges and middles to line up on, and even spacing across or down */
export type AlignOp = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'spaceX' | 'spaceY';

/** A box on the frame, frame px */
export type Rect = { x0: number; x1: number; y0: number; y1: number };

export const boundsOf = (boxes: Rect[]): Rect => ({
  x0: Math.min(...boxes.map((b) => b.x0)),
  x1: Math.max(...boxes.map((b) => b.x1)),
  y0: Math.min(...boxes.map((b) => b.y0)),
  y1: Math.max(...boxes.map((b) => b.y1)),
});

/**
 * How far to move each box, frame px (y down), to line it up with `to` (the
 * selection's bounds, the margins or the card), or to space the boxes evenly:
 * the outermost stay put and the gaps between the rest come out equal.
 */
export function alignShifts(boxes: Rect[], op: AlignOp, to: Rect): { dx: number; dy: number }[] {
  if (op === 'spaceX' || op === 'spaceY') return spaceOut(boxes, op === 'spaceX' ? 'x' : 'y');
  return boxes.map((b) => {
    switch (op) {
      case 'left':
        return { dx: to.x0 - b.x0, dy: 0 };
      case 'center':
        return { dx: (to.x0 + to.x1) / 2 - (b.x0 + b.x1) / 2, dy: 0 };
      case 'right':
        return { dx: to.x1 - b.x1, dy: 0 };
      case 'top':
        return { dx: 0, dy: to.y0 - b.y0 };
      case 'middle':
        return { dx: 0, dy: (to.y0 + to.y1) / 2 - (b.y0 + b.y1) / 2 };
      default:
        return { dx: 0, dy: to.y1 - b.y1 };
    }
  });
}

function spaceOut(boxes: Rect[], axis: 'x' | 'y') {
  const out = boxes.map(() => ({ dx: 0, dy: 0 }));
  if (boxes.length < 3) return out;
  const lo = (b: Rect) => (axis === 'x' ? b.x0 : b.y0);
  const hi = (b: Rect) => (axis === 'x' ? b.x1 : b.y1);
  const order = boxes.map((_, i) => i).sort((a, c) => lo(boxes[a]) + hi(boxes[a]) - (lo(boxes[c]) + hi(boxes[c])));
  const first = boxes[order[0]], last = boxes[order[order.length - 1]];
  const sizes = order.reduce((sum, i) => sum + hi(boxes[i]) - lo(boxes[i]), 0);
  const gap = (hi(last) - lo(first) - sizes) / (boxes.length - 1);
  let at = lo(first);
  for (const i of order) {
    const d = at - lo(boxes[i]);
    out[i] = axis === 'x' ? { dx: d, dy: 0 } : { dx: 0, dy: d };
    at += hi(boxes[i]) - lo(boxes[i]) + gap;
  }
  return out;
}
