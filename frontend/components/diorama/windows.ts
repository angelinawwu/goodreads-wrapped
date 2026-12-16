'use client';

import { ease, lerp, poseAt } from './anim';
import { buildPiece, pieceKey, type Piece } from './assets';
import { drawPaper, holeOutline } from './make';
import {
  newLayer,
  tidyAdjust,
  uid,
  type Adjust,
  type Hole,
  type HoleShape,
  type InsideProp,
  type Project,
  type ShapeId,
  type WindowEnter,
  type WindowKit,
  type WindowLayer,
  type WindowShape,
  type WindowSlot,
  type WindowTemplate,
} from './model';

/**
 * Genre windows: the Top genres screen is a page with three windows torn
 * through it, one per top genre. Each window shows a template, a little
 * diorama made for a kind of genre. Stepping into one pushes the camera
 * through its hole until the hole covers the frame and the scene behind it
 * is the whole screen.
 *
 * It's a small 2.5D world of its own, drawn on a 2D canvas: the page lies at
 * depth 0, a scene's layers stand behind it, and the camera starts one focal
 * length back, where the page is 1:1 with the frame. Pushing in scales each
 * thing by focal ÷ its distance, so the page races past and the scene opens
 * up more slowly behind it: parallax with no keys at all.
 */

type Pt = [number, number];
type Book = Pick<Project, 'cutouts' | 'assets' | 'sample'>;

export const WINDOW_SHAPES: { id: WindowShape; label: string; hole: HoleShape }[] = [
  { id: 'dome', label: 'Dome', hole: 'arch' },
  { id: 'oval', label: 'Oval', hole: 'circle' },
  { id: 'pane', label: 'Pane', hole: 'rect' },
];

export const SLOT_NAMES = ['Top', 'Middle', 'Bottom'];

export const DEFAULT_SLOTS: WindowSlot[] = [
  { x: 0.5, y: 0.225, w: 0.88, h: 0.2 },
  { x: 0.5, y: 0.5, w: 0.92, h: 0.22 },
  { x: 0.5, y: 0.775, w: 0.9, h: 0.19 },
];

export const ENTER_DEFAULT: WindowEnter = { duration: 1.2, ease: { id: 'in-out-cubic' }, zoom: 1.12, pan: { x: 0, y: 0 } };

export const PAGE_PAPER = '#cdbf9f';

export const newKit = (): WindowKit => ({ paper: PAGE_PAPER, slots: DEFAULT_SLOTS.map((s) => ({ ...s })), templates: [] });
export const kitOf = (p: Pick<Project, 'windows'>): WindowKit => p.windows ?? newKit();

/** The camera's focal length: one focal length back, the page is 1:1 with the frame */
export const FOCAL = 1000;

/** A paper piece of scenery */
export function sceneryLayer(name: string, shape: ShapeId, w: number, h: number, color: string, at: { x: number; y: number; z: number }): WindowLayer {
  return newLayer({ name, source: { kind: 'paper', w, h, color, shape, edge: 'deckle' }, ...at, shadow: 0.5, softness: 0.2 });
}

/** Starter colours: sky, far hills, near hills, cloud */
const STARTERS: [string, string, string, string][] = [
  ['#e9dfc7', '#8c9670', '#55613f', '#fffaf0'],
  ['#d9dfe0', '#8fa3b0', '#33476b', '#fffaf0'],
  ['#ead6c0', '#b07a55', '#7a2e2a', '#f4ecdc'],
  ['#e9dcc0', '#b4a27a', '#6b5a3a', '#fffaf0'],
];

/** A new template: a sky, far hills, a cloud and near hills, so the parallax shows straight away */
export function newTemplate(name: string, genres: string[], shape: WindowShape, look = 0): WindowTemplate {
  const [sky, far, near, cloud] = STARTERS[look % STARTERS.length];
  return {
    id: uid('w_'),
    name,
    genres,
    shape,
    backdrop: sky,
    layers: [
      sceneryLayer('Far hills', 'hill', 820, 320, far, { x: 0, y: -70, z: -900 }),
      sceneryLayer('Cloud', 'cloud', 260, 120, cloud, { x: -110, y: 110, z: -700 }),
      sceneryLayer('Near hills', 'hill', 620, 240, near, { x: 80, y: -120, z: -350 }),
    ],
    enter: structuredClone(ENTER_DEFAULT),
  };
}

/* --------------------------------------------------------------- matching -- */

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * The template for a genre: one that names it exactly, else one whose name
 * is part of it or holds it ("Historical fiction" finds "historical"), else
 * the fallback.
 */
export function matchTemplate(kit: WindowKit, genre: string): WindowTemplate | null {
  const g = norm(genre);
  if (!g) return null;
  const exact = kit.templates.find((t) => t.genres.some((x) => norm(x) === g));
  if (exact) return exact;
  const loose = kit.templates.find((t) => t.genres.some((x) => norm(x) && (g.includes(norm(x)) || norm(x).includes(g))));
  return loose ?? kit.templates.find((t) => t.id === kit.fallback) ?? null;
}

/* ------------------------------------------------------------------ holes -- */

export function holeFor(shape: WindowShape, slot: WindowSlot, index: number): Hole {
  const hole = WINDOW_SHAPES.find((s) => s.id === shape)?.hole ?? 'rect';
  // The id seeds the tear, so the same window always tears the same way
  return { id: `gw${index}-${shape}`, shape: hole, x: slot.x, y: slot.y, w: slot.w, h: slot.h, edge: 'torn' };
}

function inPoly(poly: Pt[], x: number, y: number) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const covers = new Map<string, number>();

/**
 * How much the page has to grow, about the hole's centre, before the hole
 * covers the whole frame: the smallest scale at which every point round the
 * frame's edge lies inside the torn gap.
 */
export function coverOf(hole: Hole, W: number, H: number): number {
  const key = `${hole.id}|${hole.shape}|${hole.x},${hole.y},${hole.w},${hole.h}|${W}x${H}`;
  const hit = covers.get(key);
  if (hit) return hit;
  const poly = holeOutline(hole, W, H);
  const cx = hole.x * W, cy = hole.y * H;
  const N = 24;
  const fits = (s: number) => {
    const hw = W / 2 / s, hh = H / 2 / s;
    for (let i = 0; i <= N; i++) {
      const f = i / N;
      const pts: Pt[] = [
        [cx - hw + 2 * hw * f, cy - hh],
        [cx - hw + 2 * hw * f, cy + hh],
        [cx - hw, cy - hh + 2 * hh * f],
        [cx + hw, cy - hh + 2 * hh * f],
      ];
      if (pts.some(([x, y]) => !inPoly(poly, x, y))) return false;
    }
    return true;
  };
  let lo = 1, hi = 80;
  if (!fits(lo)) {
    for (let i = 0; i < 28; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) hi = mid;
      else lo = mid;
    }
  } else hi = 1;
  const out = hi * 1.015;
  covers.set(key, out);
  return out;
}

/* ----------------------------------------------------------------- camera -- */

/** The camera: what page point is in the frame's middle, and how big the page is drawn */
export type View = { cx: number; cy: number; kp: number };

/**
 * The camera `u` (eased, 0–1) of the way into a window. Page scale grows
 * geometrically, so the push reads as a steady dive; the hole's place on the
 * screen slides straight to where it ends up, so it never swings out first.
 */
export function viewInto(kit: WindowKit, slotIndex: number, template: WindowTemplate, u: number, W: number, H: number): View {
  const slot = kit.slots[slotIndex];
  const hole = holeFor(template.shape, slot, slotIndex);
  const hx = slot.x * W, hy = slot.y * H;
  const kp1 = coverOf(hole, W, H) * Math.max(1, template.enter.zoom);
  const kp = Math.exp(u * Math.log(kp1));
  const cx1 = hx + template.enter.pan.x, cy1 = hy - template.enter.pan.y;
  const sx = lerp(hx, W / 2 + (hx - cx1) * kp1, u);
  const sy = lerp(hy, H / 2 + (hy - cy1) * kp1, u);
  return { cx: hx - (sx - W / 2) / kp, cy: hy - (sy - H / 2) / kp, kp };
}

/** How big something `depth` behind the page is drawn, from the camera that draws the page at kp */
export const depthScale = (kp: number, depth: number) => kp / (1 + (Math.max(0, depth) * kp) / FOCAL);

/* ----------------------------------------------------------------- layers -- */

/** A layer's value in the window (u = 0), inside (u = 1), or on the way */
export function valueAt(l: WindowLayer, prop: InsideProp, u: number): number {
  const a = l[prop];
  const b = l.inside?.[prop] ?? a;
  if (u <= 0 || a === b) return a;
  if (u >= 1) return b;
  // Sizes ease in ratio, so doubling reads evenly all the way
  if (prop === 'scale' && a > 0 && b > 0) return Math.exp(lerp(Math.log(a), Math.log(b), u));
  return lerp(a, b, u);
}

const ready = new Map<string, Piece>();
const pending = new Set<string>();

/** A layer's built piece if it's ready; otherwise starts building it and calls back once it is */
export function pieceNow(layer: WindowLayer, book: Book, onReady: () => void): Piece | null {
  const key = pieceKey(layer, book);
  const hit = ready.get(key);
  if (hit) return hit;
  if (!pending.has(key)) {
    pending.add(key);
    buildPiece(layer, book)
      .then((p) => {
        ready.set(key, p);
        onReady();
      })
      .catch(() => {})
      .finally(() => pending.delete(key));
  }
  return null;
}

/** The slot's genre, for {genre} and {genrePct} in a window's text */
export function bookFor(project: Book, genre: string, pct: string): Book {
  return { ...project, sample: { ...project.sample, genre, genrePct: pct } };
}

/* ----------------------------------------------------------------- colour -- */

/**
 * The studio's colour adjustments (world.ts, `adjust` in the layer shader),
 * done on the CPU: the windows are drawn on a 2D canvas, so each piece is
 * recoloured once per look and kept.
 */
export function adjustPixels(px: Uint8ClampedArray, look: Adjust) {
  const v = (k: keyof Adjust) => (look[k] ?? 0) / 100;
  const [bright, contrast, high] = [v('brightness'), v('contrast'), v('highlights')];
  const [shadows, sat, warm] = [v('shadows'), v('saturation'), v('warmth')];
  const [tint, hue, fade] = [v('tint'), ((look.hue ?? 0) * Math.PI) / 180, v('fade')];
  const gain = Math.pow(2, bright * 1.2);
  const k = 1 + contrast * (contrast > 0 ? 1.2 : 0.85);
  const ss = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  // Hue: a turn about the grey axis (Rodrigues), as a 3×3 matrix
  const ca = Math.cos(hue), sa = Math.sin(hue), q = (1 - ca) / 3, r = Math.sqrt(1 / 3) * sa;
  const m = [ca + q, q - r, q + r, q + r, ca + q, q - r, q - r, q + r, ca + q];
  const turn = Math.abs(hue) > 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    let R = (px[i] / 255) * gain, G = (px[i + 1] / 255) * gain, B = (px[i + 2] / 255) * gain;
    const l = 0.2126 * R + 0.7152 * G + 0.0722 * B;
    if (shadows) {
      const f = 1 + shadows * 0.9 * (1 - ss(0, 0.55, l));
      R *= f;
      G *= f;
      B *= f;
    }
    if (high) {
      const h = high * 0.45 * ss(0.45, 1, l);
      R += h * (high > 0 ? 1 - R : R);
      G += h * (high > 0 ? 1 - G : G);
      B += h * (high > 0 ? 1 - B : B);
    }
    R = (R - 0.5) * k + 0.5;
    G = (G - 0.5) * k + 0.5;
    B = (B - 0.5) * k + 0.5;
    if (sat) {
      const y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
      R = y + (R - y) * (1 + sat);
      G = y + (G - y) * (1 + sat);
      B = y + (B - y) * (1 + sat);
    }
    R += warm * 0.09 + tint * 0.05;
    G += warm * 0.02 - tint * 0.08;
    B += -warm * 0.1 + tint * 0.05;
    if (turn) {
      const r0 = R, g0 = G, b0 = B;
      R = m[0] * r0 + m[1] * g0 + m[2] * b0;
      G = m[3] * r0 + m[4] * g0 + m[5] * b0;
      B = m[6] * r0 + m[7] * g0 + m[8] * b0;
    }
    if (fade) {
      R = R * (1 - fade * 0.28) + fade * 0.16;
      G = G * (1 - fade * 0.28) + fade * 0.16;
      B = B * (1 - fade * 0.28) + fade * 0.16;
    }
    px[i] = Math.min(1, Math.max(0, R)) * 255;
    px[i + 1] = Math.min(1, Math.max(0, G)) * 255;
    px[i + 2] = Math.min(1, Math.max(0, B)) * 255;
  }
}

/** A colour through a layer's look and then the scene's grade */
export function adjustColor(hex: string, ...looks: (Adjust | undefined)[]) {
  const n = parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16) || 0;
  const px = new Uint8ClampedArray([(n >> 16) & 255, (n >> 8) & 255, n & 255, 255]);
  for (const l of looks) if (tidyAdjust(l ?? {})) adjustPixels(px, l!);
  return `rgb(${px[0]}, ${px[1]}, ${px[2]})`;
}

/** Largest edge a recoloured piece is kept at: plenty on screen, and quick enough to redo while a slider moves */
const LOOK_EDGE = 1400;
const looked = new Map<string, HTMLCanvasElement>();
/** Each layer's last recoloured piece, shown while its new look waits its turn */
const lastLook = new Map<string, HTMLCanvasElement>();
let lookBudget = 0;

/** A piece in a look (its own colour, then the grade), made at most one or two a frame */
function inLook(piece: Piece, id: string, look: Adjust | undefined, grade: Adjust | undefined): HTMLCanvasElement {
  const a = tidyAdjust(look ?? {}), g = tidyAdjust(grade ?? {});
  if (!a && !g) return piece.canvas;
  const key = `${piece.key}|${JSON.stringify(a ?? {})}|${JSON.stringify(g ?? {})}`;
  const hit = looked.get(key);
  if (hit) return hit;
  if (lookBudget <= 0) return lastLook.get(id) ?? piece.canvas;
  lookBudget--;
  const s = Math.min(1, LOOK_EDGE / Math.max(piece.canvas.width, piece.canvas.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(piece.canvas.width * s));
  c.height = Math.max(1, Math.round(piece.canvas.height * s));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(piece.canvas, 0, 0, c.width, c.height);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  if (a) adjustPixels(img.data, a);
  if (g) adjustPixels(img.data, g);
  ctx.putImageData(img, 0, 0);
  if (looked.size > 60) looked.clear();
  looked.set(key, c);
  lastLook.set(id, c);
  return c;
}

/** A layer's look in the window (u = 0) or inside (u = 1) */
export const lookOf = (l: WindowLayer, inside: boolean) => (inside ? (l.insideLook ?? l.adjust) : l.adjust);
export const gradeOf = (t: WindowTemplate, inside: boolean) => (inside ? (t.insideGrade ?? t.grade) : t.grade);

/* ------------------------------------------------------------------- draw -- */

/** What one window shows */
export type SlotView = { template: WindowTemplate | null; genre: string; book: Book };

/** Where a layer was drawn, for picking and dragging it */
export type Placement = {
  layer: string;
  slot: number;
  /** Centre on the frame */
  x: number;
  y: number;
  /** Frame px per world unit at its depth (its own scale not included) */
  k: number;
  scale: number;
  /** Radians, as drawn (clockwise on the frame) */
  rot: number;
  w: number;
  h: number;
  piece: Piece;
  /** Picked anywhere in its box (type, which is mostly gaps between letters) */
  solid: boolean;
};

export type Scene = {
  W: number;
  H: number;
  kit: WindowKit;
  /** One per slot; a slot left out has no window */
  slots: (SlotView | null)[];
  /** The window being entered, and how far (eased, 0–1) */
  active: number | null;
  u: number;
  /** Seconds, for idle loops */
  time: number;
  /** Canvas px per frame px */
  px: number;
  selected?: string | null;
  /** Draw the page and its shadow (off to see the whole of a scene) */
  page?: boolean;
  /** Leave every colour adjustment off, to compare */
  plain?: boolean;
  onReady: () => void;
};

const pages = new Map<string, { page: HTMLCanvasElement; shadow: HTMLCanvasElement }>();

/** The page with its windows torn through, and the shadow it casts into them (baked once, scaled with it) */
function pageCanvas(kit: WindowKit, holes: Hole[], W: number, H: number) {
  const key = `${kit.paper}|${W}x${H}|${JSON.stringify(holes)}`;
  let c = pages.get(key);
  if (!c) {
    if (pages.size > 16) pages.clear();
    const page = drawPaper({ kind: 'paper', w: W, h: H, color: kit.paper, page: true, holes }, 'genre-windows');
    const shadow = document.createElement('canvas');
    shadow.width = page.width;
    shadow.height = page.height;
    const R = page.width / W;
    const sx = shadow.getContext('2d')!;
    // Drawn off the canvas, so only its shadow lands on it
    const off = page.width + 64;
    sx.shadowColor = 'rgba(28, 18, 8, 0.55)';
    sx.shadowBlur = 8 * R;
    sx.shadowOffsetX = 3 * R + off;
    sx.shadowOffsetY = 5 * R;
    sx.drawImage(page, -off, 0);
    c = { page, shadow };
    pages.set(key, c);
  }
  return c;
}

/** Grows an outline about a point, so a scene's clip reaches under the torn rim */
const grow = (pts: Pt[], cx: number, cy: number, by: number): Pt[] => pts.map(([x, y]) => [cx + (x - cx) * by, cy + (y - cy) * by]);

export function renderWindows(ctx: CanvasRenderingContext2D, scene: Scene): Placement[] {
  const { W, H, kit, px } = scene;
  const placements: Placement[] = [];
  lookBudget = 2;
  const active = scene.active != null ? scene.slots[scene.active] : null;
  const view: View = active?.template && scene.u > 0 ? viewInto(kit, scene.active!, active.template, scene.u, W, H) : { cx: W / 2, cy: H / 2, kp: 1 };
  const toFrame = (x: number, y: number, k: number): Pt => [W / 2 + (x - view.cx) * k, H / 2 + (y - view.cy) * k];

  ctx.setTransform(px, 0, 0, px, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = kit.paper;
  ctx.fillRect(0, 0, W, H);

  const holes: Hole[] = [];
  scene.slots.forEach((sv, i) => {
    const slot = kit.slots[i];
    if (!sv || !slot) return;
    const hole = holeFor(sv.template?.shape ?? 'pane', slot, i);
    holes.push(hole);
    const hx = slot.x * W, hy = slot.y * H;
    const u = scene.active === i ? scene.u : 0;

    ctx.save();
    const clip = grow(holeOutline(hole, W, H), hx, hy, 1 + 10 / Math.min(slot.w * W, slot.h * H));
    ctx.beginPath();
    clip.forEach(([x, y], j) => {
      const [fx, fy] = toFrame(x, y, view.kp);
      if (j) ctx.lineTo(fx, fy);
      else ctx.moveTo(fx, fy);
    });
    ctx.closePath();
    if (scene.page !== false) ctx.clip();
    const t = sv.template;
    // Out of the window's look and into the inside one as you step in
    const grades = t && !scene.plain ? ([gradeOf(t, false), gradeOf(t, true)] as const) : ([undefined, undefined] as const);
    const backdrop = t?.backdrop ?? '#2b2620';
    ctx.fillStyle = u >= 1 ? adjustColor(backdrop, grades[1]) : adjustColor(backdrop, grades[0]);
    ctx.fill();
    if (u > 0 && u < 1 && JSON.stringify(grades[0] ?? {}) !== JSON.stringify(grades[1] ?? {})) {
      ctx.globalAlpha = u;
      ctx.fillStyle = adjustColor(backdrop, grades[1]);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    if (!t) {
      // No template stands for this genre yet
      const [fx, fy] = toFrame(hx, hy, view.kp);
      ctx.fillStyle = 'rgba(244, 236, 220, 0.75)';
      ctx.font = `italic ${16 * view.kp}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(sv.genre ? `No window for “${sv.genre}”` : 'No genre', fx, fy);
      ctx.restore();
      return;
    }
    // Far to near
    const layers = t.layers.filter((l) => !l.hidden).sort((a, b) => a.z - b.z);
    for (const l of layers) {
      const piece = pieceNow(l, sv.book, scene.onReady);
      if (!piece) continue;
      const pose = poseAt(
        { ...l, x: valueAt(l, 'x', u), y: valueAt(l, 'y', u), scale: valueAt(l, 'scale', u), rotation: valueAt(l, 'rotation', u), opacity: valueAt(l, 'opacity', u), tracks: {} },
        [],
        scene.time,
      );
      if (pose.opacity <= 0.001) continue;
      const k = depthScale(view.kp, -l.z);
      const [x, y] = toFrame(hx + pose.x, hy - pose.y, k);
      const rot = (-pose.rotation * Math.PI) / 180;
      const s = k * pose.scale;
      const { w, h } = piece.size;
      ctx.save();
      ctx.globalAlpha = Math.min(1, pose.opacity);
      if (l.shadow > 0) {
        // Cut paper standing a little off what's behind: a short, fairly hard shadow
        ctx.shadowColor = `rgba(24, 16, 8, ${0.6 * l.shadow})`;
        ctx.shadowBlur = Math.min(24, 3 * k * px);
        ctx.shadowOffsetX = 2 * k * px;
        ctx.shadowOffsetY = 3 * k * px;
      }
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.scale(s, s);
      const out = scene.plain ? piece.canvas : inLook(piece, `${l.id}:0`, lookOf(l, false), grades[0]);
      ctx.drawImage(out, -w / 2, -h / 2, w, h);
      if (u > 0 && !scene.plain) {
        const into = inLook(piece, `${l.id}:1`, lookOf(l, true), grades[1]);
        // The inside look fades in over the window's
        if (into !== out) {
          ctx.shadowColor = 'transparent';
          ctx.globalAlpha = Math.min(1, pose.opacity) * Math.min(1, u);
          ctx.drawImage(into, -w / 2, -h / 2, w, h);
        }
      }
      ctx.restore();
      placements.push({ layer: l.id, slot: i, x, y, k, scale: pose.scale, rot, w, h, piece, solid: l.source.kind === 'text' });
    }
    ctx.restore();
  });

  if (scene.page !== false && holes.length) {
    const { page, shadow } = pageCanvas(kit, holes, W, H);
    const [x0, y0] = toFrame(0, 0, view.kp);
    // The page stands off the scenes behind it: its shadow falls into each hole from the top left
    ctx.drawImage(shadow, x0, y0, W * view.kp, H * view.kp);
    ctx.drawImage(page, x0, y0, W * view.kp, H * view.kp);
  }

  const sel = placements.find((p) => p.layer === scene.selected);
  if (sel) {
    ctx.save();
    ctx.strokeStyle = '#5b9dff';
    ctx.lineWidth = 1.25;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    corners(sel).forEach(([x, y], j) => (j ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }
  return placements;
}

/** A placement's corners on the frame */
export function corners(p: Placement): Pt[] {
  const s = p.k * p.scale;
  const c = Math.cos(p.rot), n = Math.sin(p.rot);
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as Pt[]).map(([a, b]) => {
    const lx = (a * p.w * s) / 2, ly = (b * p.h * s) / 2;
    return [p.x + lx * c - ly * n, p.y + lx * n + ly * c];
  });
}

/** The topmost layer drawn at a point on the frame, by its actual paper (not its box) */
export function hitTest(placements: Placement[], x: number, y: number): Placement | null {
  for (let i = placements.length - 1; i >= 0; i--) {
    const p = placements[i];
    const s = p.k * p.scale;
    const dx = x - p.x, dy = y - p.y;
    const c = Math.cos(-p.rot), n = Math.sin(-p.rot);
    const lx = (dx * c - dy * n) / s, ly = (dx * n + dy * c) / s;
    const fx = lx / p.w + 0.5, fy = ly / p.h + 0.5;
    if (fx < 0 || fy < 0 || fx >= 1 || fy >= 1) continue;
    if (p.solid) return p;
    const a = p.piece.alpha;
    if (a.data[Math.floor(fy * a.h) * a.w + Math.floor(fx * a.w)] > 24) return p;
  }
  return null;
}

/** Progress through the enter, eased */
export const easedEnter = (t: WindowTemplate | null | undefined, raw: number) => (t ? ease(t.enter.ease, Math.min(1, Math.max(0, raw))) : raw);
