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

export const newKit = (): WindowKit => ({ paper: PAGE_PAPER, slots: DEFAULT_SLOTS.map((s) => ({ ...s })), templates: [], fullShadow: true });
export const kitOf = (p: Pick<Project, 'windows'>): WindowKit => p.windows ?? newKit();

/** The camera's focal length: one focal length back, the page is 1:1 with the frame */
export const FOCAL = 1000;

/** A paper piece of scenery */
export function sceneryLayer(name: string, shape: ShapeId, w: number, h: number, color: string, at: { x: number; y: number; z: number }): WindowLayer {
  return newLayer({ name, source: { kind: 'paper', w, h, color, shape, edge: 'deckle' }, ...at, shadow: 1, softness: 0.2 });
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

export { matchTemplate, windowTemplates } from './match';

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
export function viewInto(kit: WindowKit, slotIndex: number, template: WindowTemplate, u: number, W: number, H: number, shape: WindowShape = template.shape, endKp?: number): View {
  const slot = kit.slots[slotIndex];
  const hole = holeFor(shape, slot, slotIndex);
  const hx = slot.x * W, hy = slot.y * H;
  const kp1 = endKp ?? coverOf(hole, W, H) * Math.max(1, template.enter.zoom);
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

/** Whether the windows draw from this piece (built or on its way), so its canvas must be kept */
export const windowsUse = (key: string) => ready.has(key) || pending.has(key);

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

/** A piece in its colour (its own, then the scene's grade), made at most one or two a frame */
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
  /** The share of W its windows were laid out across, centred (a sheet widened for a wider frame). Unset is all of it. */
  inner?: number;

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
  /** What a missing template is called in its stand-in, "window" unless said */
  noun?: string;
  /**
   * Where the eye has swung to, in frame px: each scene turns about its
   * middle depth, nearer layers shifting against it and further ones with
   * it, as if the diorama were tilted in your hands
   */
  look?: { x: number; y: number };
  /** Every hole torn as this shape, whatever its template says (the genre bars are all panes) */
  shape?: WindowShape;
  /**
   * How many times as wide each hole is drawn, from its left edge (the genre
   * bars jostling before they settle). The scenes stay where their settled
   * holes put them, so a bar uncovers more or less of its scene.
   */
  stretch?: number[];
  /**
   * The page scale the active scene ends up seen at, when it isn't this
   * page's own: the genre bars zoom out of the top genre's scene as it looked
   * through its window, so their bar pushes in far enough to cover the frame
   * while the scene inside grows only as far as the window's did. Its page
   * shadow fades out as the camera goes in, since the window's never showed.
   */
  insideKp?: number;
  /**
   * Light the scene through its hole (on unless said). The story's 3D world
   * lays its own light across the whole frame over this canvas, so it draws
   * with this off: one light, the same on every screen.
   */
  light?: boolean;
  /**
   * For the story's 3D world, which surfaces the page with the same paper as
   * the blank page a wipe leaves: the page is drawn bare (its colour, torn
   * edges and cuts, no grain or aging), and once more on its own into this
   * context, so the world knows where the page is.
   */
  pageTo?: CanvasRenderingContext2D;
  /**
   * Drawn over what the canvas already holds: no clearing, no paper and no
   * backdrop, only the layers (an end card's layout over its scene)
   */
  over?: boolean;
  /** Told the camera the page was drawn from, so the world's paper moves with it */
  onView?: (view: View) => void;
  onReady: () => void;
};

/** How far the nearest and furthest layers swing, as shares of the eye's own swing (opposite ways) */
const LOOK_FRONT = 1;
const LOOK_BACK = 0.45;
/** How much of the tilt shows through a window, before stepping in */
const LOOK_WINDOW = 0.35;

const pages = new Map<string, { page: HTMLCanvasElement; shadow: HTMLCanvasElement }>();

/** The page with its windows torn through, and the shadow it casts into them (baked once, scaled with it) */
function pageCanvas(kit: WindowKit, holes: Hole[], W: number, H: number, bare = false) {
  const key = `${kit.paper}|${bare}|${W}x${H}|${JSON.stringify(holes)}`;
  let c = pages.get(key);
  if (!c) {
    if (pages.size > 16) pages.clear();
    const page = drawPaper({ kind: 'paper', w: W, h: H, color: kit.paper, page: true, holes, ...(bare ? { bare: true as const } : {}) }, 'genre-windows');
    const shadow = document.createElement('canvas');
    shadow.width = page.width;
    shadow.height = page.height;
    const R = page.width / W;
    const sx = shadow.getContext('2d')!;
    // Drawn off the canvas, so only its shadow lands on it
    const off = page.width + 64;
    // A wide, soft falloff, then the page's own hard, dark edge over it
    sx.shadowColor = 'rgba(10, 6, 14, 0.5)';
    sx.shadowBlur = 18 * R;
    sx.shadowOffsetX = 6 * R + off;
    sx.shadowOffsetY = 10 * R;
    sx.drawImage(page, -off, 0);
    sx.shadowColor = 'rgba(8, 5, 12, 0.85)';
    sx.shadowBlur = 2.5 * R;
    sx.shadowOffsetX = 5 * R + off;
    sx.shadowOffsetY = 8 * R;
    sx.drawImage(page, -off, 0);
    c = { page, shadow };
    pages.set(key, c);
  }
  return c;
}

type Lit = { x: number; y: number; rot: number; s: number; w: number; h: number; /** How much the scene has grown as the camera stepped in */ k: number; px: number; W: number; alpha: number; shadow: number; gap: number; dim: number };

/**
 * Draws a layer as cut paper standing in a lit box: light from the top left
 * throws a hard, dark shadow down and right onto what's behind, as far as the
 * layer stands off it, over a soft contact shadow; catches the layer's top
 * left edges in a thin bright rim; and dims it the further back it stands.
 *
 * Each tint is the image drawn off the canvas so only its shadow lands
 * (shadow offsets and blur ignore the transform, so they stay in screen
 * space however the piece is turned).
 */
function lightLayer(ctx: CanvasRenderingContext2D, img: CanvasImageSource, o: Lit) {
  const { x, y, rot, s, w, h, k, px } = o;
  const far = o.W + Math.hypot(w, h) * s + 200;
  const tint = (color: string, dx: number, dy: number, blur: number) => {
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = blur * px;
    ctx.shadowOffsetX = (far + dx) * px;
    ctx.shadowOffsetY = dy * px;
    ctx.translate(x - far, y);
    ctx.rotate(rot);
    ctx.scale(s, s);
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    ctx.restore();
  };
  ctx.save();
  ctx.globalAlpha = o.alpha;
  const on = Math.min(1, o.shadow * 2);
  if (o.shadow > 0) {
    // Frame px: further off the layer behind throws it further
    const off = Math.min(40, 14 + Math.max(0, o.gap) * 0.06) * k * (0.3 + o.shadow * 0.7);
    // A wide, dark falloff under a long, near-black, nearly hard cast
    tint(`rgba(6, 3, 12, ${0.65 * on})`, off * 0.45, off * 0.8, off * 1.2);
    tint(`rgba(3, 2, 8, ${Math.min(0.97, 0.5 + o.shadow * 0.47)})`, off * 0.55, off, Math.max(0.6, off * 0.07));
    const rim = Math.min(2, 0.9 * k);
    tint(`rgba(255, 250, 238, ${0.5 * on})`, -rim * 0.7, -rim, 0);
  }
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(s, s);
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  ctx.restore();
  if (o.dim > 0.005) {
    ctx.save();
    ctx.globalAlpha = o.alpha;
    tint(`rgba(12, 8, 22, ${o.dim})`, 0, 0, 0);
    ctx.restore();
  }
}

/** Grows an outline about a point, so a scene's clip reaches under the torn rim */
const grow = (pts: Pt[], cx: number, cy: number, by: number): Pt[] => pts.map(([x, y]) => [cx + (x - cx) * by, cy + (y - cy) * by]);

/** A kit's windows on a sheet widened around them: each keeps its place and size, the sheet's middle `inner` share of the width */
export const spreadKit = (kit: WindowKit, inner = 1): WindowKit =>
  inner >= 1 || inner <= 0 ? kit : { ...kit, slots: kit.slots.map((s) => ({ ...s, x: 0.5 + (s.x - 0.5) * inner, w: s.w * inner })) };

export function renderWindows(ctx: CanvasRenderingContext2D, scene: Scene): Placement[] {
  const { W, H, px } = scene;
  const kit = spreadKit(scene.kit, scene.inner);
  const placements: Placement[] = [];
  lookBudget = 2;
  const active = scene.active != null ? scene.slots[scene.active] : null;
  const entering = active?.template && scene.u > 0 ? active.template : null;
  const view: View = entering ? viewInto(kit, scene.active!, entering, scene.u, W, H, scene.shape ?? entering.shape) : { cx: W / 2, cy: H / 2, kp: 1 };
  // The camera the active window's scene is seen by: the page's own, unless it ends up at another page's scale
  const insideKp = scene.insideKp;
  const inside: View = entering && insideKp ? viewInto(kit, scene.active!, entering, scene.u, W, H, scene.shape ?? entering.shape, insideKp) : view;
  /*
   * On a sheet widened for a wide frame, stepping in also grows the whole picture
   * about its middle, to as many times larger as the sheet is wider: inside, the
   * scene's own framing spans the width (scaled by width, its depth untouched;
   * a closer camera would grow the far layers less and show past their edges).
   */
  const flat = entering && scene.inner && scene.inner < 1 ? 1 + (1 / scene.inner - 1) * scene.u : 1;
  const ox = (px * W * (1 - flat)) / 2, oy = (px * H * (1 - flat)) / 2;
  const toFrame = (x: number, y: number, k: number): Pt => [W / 2 + (x - view.cx) * k, H / 2 + (y - view.cy) * k];
  scene.onView?.(view);
  const pageTo = scene.pageTo;
  if (pageTo) {
    pageTo.setTransform(px * flat, 0, 0, px * flat, ox, oy);
    pageTo.clearRect(0, 0, W, H);
  }

  ctx.setTransform(px * flat, 0, 0, px * flat, ox, oy);
  if (!scene.over) {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = kit.paper;
    ctx.fillRect(0, 0, W, H);
  }

  const holes: Hole[] = [];
  scene.slots.forEach((sv, i) => {
    const slot = kit.slots[i];
    if (!sv || !slot) return;
    const stretch = scene.stretch?.[i];
    const hole = { ...holeFor(scene.shape ?? sv.template?.shape ?? 'pane', slot, i), ...(stretch && stretch !== 1 ? { stretch } : {}) };
    holes.push(hole);
    const hx = slot.x * W, hy = slot.y * H;
    const u = scene.active === i ? scene.u : 0;
    /*
     * Where this window's scene vanishes to. One camera for the whole page
     * would pull each scene toward the frame's middle by its depth: down in
     * the top window, up in the bottom one, so a template would sit
     * differently in each. Instead every window sees its scene as the top
     * one does: its vanishing point sits the same distance from the hole.
     *
     * Entering, that distance is eased to the true camera's in screen px,
     * in step with the hole's own straight slide, so each layer travels one
     * way into place. (Easing it in page units let the zoom blow it up
     * mid-way, and every layer dipped before rising to fill the frame.)
     * A layer `d` behind the page sits off the hole by its own offset times
     * k, plus that distance times (1 − k / kp), which is how far perspective
     * pulls it toward the vanishing point; at u = 1 this is the real camera.
     */
    const ref = kit.slots[0] ?? slot;
    const cam = scene.active === i ? inside : view;
    const hsx = W / 2 + (hx - cam.cx) * cam.kp, hsy = H / 2 + (hy - cam.cy) * cam.kp;
    let ex = W / 2 - ref.x * W, ey = H / 2 - ref.y * H;
    if (u > 0 && sv.template) {
      const end = viewInto(kit, i, sv.template, 1, W, H, scene.shape ?? sv.template.shape, insideKp);
      ex = lerp(ex, (end.cx - hx) * end.kp, u);
      ey = lerp(ey, (end.cy - hy) * end.kp, u);
    }
    const toLayer = (x: number, y: number, k: number): Pt => {
      const pull = 1 - k / cam.kp;
      return [hsx + ex * pull + (x - hx) * k, hsy + ey * pull + (y - hy) * k];
    };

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
    // Colour is the same in the window and inside: only the camera and the layers' own moves change
    const grade = t && !scene.plain ? t.grade : undefined;
    ctx.fillStyle = adjustColor(t?.backdrop ?? '#2b2620', grade);
    if (!scene.over) ctx.fill();
    if (!t) {
      // No template stands for this genre yet
      const [fx, fy] = toFrame(hx, hy, view.kp);
      ctx.fillStyle = 'rgba(244, 236, 220, 0.75)';
      ctx.font = `italic ${16 * view.kp}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(sv.genre ? `No ${scene.noun ?? 'window'} for “${sv.genre}”` : 'No genre', fx, fy);
      ctx.restore();
      return;
    }
    // Far to near
    const layers = t.layers.filter((l) => !l.hidden).sort((a, b) => a.z - b.z);
    const zBack = layers.length ? layers[0].z : 0, zFront = layers.length ? layers[layers.length - 1].z : 0;
    /*
     * Looking around turns the scene about a pivot between its nearest and
     * furthest layers: that depth holds still, nearer layers swing one way
     * and further ones the other. The page is the frame and stays put.
     *
     * The swing is measured across the scene's own depth, so a scene whose
     * layers stand close together tilts as much as a deep one, the front
     * always moving LOOK_FRONT of the eye's swing and the back LOOK_BACK the
     * other way (the pivot sits toward the back, so a full-bleed backdrop
     * barely shifts). Through a window it's a hint; inside, the full effect.
     */
    const strength = lerp(LOOK_WINDOW, 1, u);
    const lx = (scene.look?.x ?? 0) * strength, ly = (scene.look?.y ?? 0) * strength;
    const pullOf = (z: number) => 1 - depthScale(cam.kp, -z) / cam.kp;
    const pFront = pullOf(zFront), span = pullOf(zBack) - pFront;
    const swingOf = (z: number) => (span > 1e-6 ? -LOOK_FRONT + ((pullOf(z) - pFront) / span) * (LOOK_FRONT + LOOK_BACK) : 0);
    for (const [j, l] of layers.entries()) {
      const piece = pieceNow(l, sv.book, scene.onReady);
      if (!piece) continue;
      const pose = poseAt(
        { ...l, x: valueAt(l, 'x', u), y: valueAt(l, 'y', u), scale: valueAt(l, 'scale', u), rotation: valueAt(l, 'rotation', u), opacity: valueAt(l, 'opacity', u), tracks: {} },
        [],
        scene.time,
      );
      if (pose.opacity <= 0.001) continue;
      const k = depthScale(cam.kp, -l.z);
      const [x0, y0] = toLayer(hx + pose.x, hy - pose.y, k);
      const swing = swingOf(l.z);
      const x = x0 + lx * swing, y = y0 + ly * swing;
      const rot = (-pose.rotation * Math.PI) / 180;
      const s = k * pose.scale;
      const { w, h } = piece.size;
      const img = scene.plain ? piece.canvas : inLook(piece, l.id, l.adjust, grade);
      // How far this layer stands off the one behind it (or the backdrop)
      const gap = l.z - (j > 0 ? layers[j - 1].z : zBack - 160);
      // Light falls off toward the back of the box
      const dim = zFront > zBack ? (0.2 * (zFront - l.z)) / (zFront - zBack) : 0;
      // Scaled as the scene grows when stepping in
      const shadow = l.shadow;
      const grow = k / depthScale(1, -l.z);
      lightLayer(ctx, img, { x, y, rot, s, w, h, k: grow, px: px * flat, W, alpha: Math.min(1, pose.opacity), shadow, gap, dim });
      placements.push({ layer: l.id, slot: i, x, y, k, scale: pose.scale, rot, w, h, piece, solid: l.source.kind === 'text' });
    }
    if (scene.light === false) {
      ctx.restore();
      return;
    }
    // Light comes in through the hole from the top left and fades toward the far corner
    // Over what of the hole is on the frame, so it still reads once stepped inside
    const [hcx, hcy] = toFrame(hx, hy, view.kp);
    const hl = Math.max(0, hcx - (slot.w * W * view.kp) / 2), hr = Math.min(W, hcx + (slot.w * W * view.kp) / 2);
    const ht = Math.max(0, hcy - (slot.h * H * view.kp) / 2), hb = Math.min(H, hcy + (slot.h * H * view.kp) / 2);
    const cx = (hl + hr) / 2, cy = (ht + hb) / 2, hw = hr - hl, hh = hb - ht;
    const r = Math.hypot(hw, hh);
    const fall = ctx.createRadialGradient(cx - hw * 0.3, cy - hh * 0.5, 0, cx - hw * 0.3, cy - hh * 0.5, r);
    fall.addColorStop(0, '#ffffff');
    fall.addColorStop(0.45, 'rgb(236, 232, 236)');
    fall.addColorStop(1, 'rgb(128, 120, 134)');
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = fall;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
  });

  if (scene.page !== false && holes.length) {
    const { page, shadow } = pageCanvas(kit, holes, W, H, !!pageTo);
    const [x0, y0] = toFrame(0, 0, view.kp);
    // The page stands off the scenes behind it: its shadow falls into each hole from the top left
    ctx.globalAlpha = scene.insideKp ? 1 - scene.u : 1;
    ctx.drawImage(shadow, x0, y0, W * view.kp, H * view.kp);
    ctx.globalAlpha = 1;
    ctx.drawImage(page, x0, y0, W * view.kp, H * view.kp);
    pageTo?.drawImage(page, x0, y0, W * view.kp, H * view.kp);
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
