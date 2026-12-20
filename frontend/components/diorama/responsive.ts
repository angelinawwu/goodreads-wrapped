import { pageSheetHidden, poseAt, wipedAt } from './anim';
import { sourceSize } from './assets';
import type { Layer, Project, Screen } from './model';

/**
 * The book on a phone of any shape: the story is designed on one 390 × 844 frame,
 * and played full screen on whatever the reader holds.
 *
 * The frame keeps the design's width and grows or shrinks in height to the
 * device's shape (a short phone crops at most `maxCrop` of the height, then the
 * width grows instead). Each layer is pinned to an edge of its own screen: as the
 * frame changes shape it keeps its distance from that edge, and grows by its
 * scale rule. Layers that touch on their screen form a group and move as one, so
 * a caption never drifts from its picture.
 *
 * Pins are worked out from where a layer sits as its screen's camera sees it
 * (autoPins), and can be overridden per layer in /devices (dev only), saved to
 * designs/responsive.json. Pure: the Studio still edits the book as designed.
 */

export type PinX = 'left' | 'center' | 'right' | 'relative';
export type PinY = 'top' | 'center' | 'bottom' | 'relative';
/**
 * How a group grows as the frame changes shape: with the frame (as designed),
 * with its width or its height, as much as it takes to fill it (cover) or to
 * fit inside it (contain).
 */
export type ScaleRule = 'frame' | 'width' | 'height' | 'cover' | 'contain';
export type Pin = { x: PinX; y: PinY; scale: ScaleRule };

export type Responsive = {
  version: 1;
  /** Plays the story full screen with these pins; off keeps the designed frame, letterboxed */
  enabled: boolean;
  /** The most of the design's height a short phone may crop before the width grows instead, 0–0.5 */
  maxCrop: number;
  /** Overrides by layer id; anything unset comes from autoPins */
  pins: Record<string, Partial<Pin>>;
  /** Layers that keep to themselves, even touching others or lying on a windows page (a caption pinned apart from its picture) */
  alone?: string[];
  /** Sets of layers that move as one group however far apart they sit (a pair of doors that must stay level) */
  together?: string[][];
};

export const DEFAULT_RESPONSIVE: Responsive = { version: 1, enabled: false, maxCrop: 0.16, pins: {} };

/* ---------------------------------------------------------------- devices -- */

export type Device = {
  id: string;
  label: string;
  /** The whole screen, CSS px */
  w: number;
  h: number;
  /** Safe-area insets when the page runs full screen (added to the Home Screen), CSS px */
  safe: { top: number; bottom: number };
  /** Screen corner radius, CSS px */
  radius: number;
  /** What sits in the top of the screen */
  cutout: 'none' | 'notch' | 'island' | 'hole';
  /** The page's viewport in the default browser with its bars showing (Safari, Chrome), CSS px */
  browser: { w: number; h: number; top: number };
};

/** Common phones (and one small tablet), sizes in CSS px. Browser viewports are typical, not exact. */
export const DEVICES: Device[] = [
  { id: 'se', label: 'iPhone SE', w: 375, h: 667, safe: { top: 20, bottom: 0 }, radius: 0, cutout: 'none', browser: { w: 375, h: 553, top: 20 } },
  { id: 'mini', label: 'iPhone 13 mini', w: 375, h: 812, safe: { top: 50, bottom: 34 }, radius: 44, cutout: 'notch', browser: { w: 375, h: 635, top: 50 } },
  { id: 'iphone', label: 'iPhone 16', w: 393, h: 852, safe: { top: 59, bottom: 34 }, radius: 55, cutout: 'island', browser: { w: 393, h: 659, top: 59 } },
  { id: 'promax', label: 'iPhone 16 Pro Max', w: 440, h: 956, safe: { top: 62, bottom: 34 }, radius: 62, cutout: 'island', browser: { w: 440, h: 760, top: 62 } },
  { id: 'pixel', label: 'Pixel 8', w: 412, h: 915, safe: { top: 24, bottom: 0 }, radius: 40, cutout: 'hole', browser: { w: 412, h: 815, top: 24 } },
  { id: 'galaxy', label: 'Galaxy S24', w: 360, h: 780, safe: { top: 24, bottom: 0 }, radius: 32, cutout: 'hole', browser: { w: 360, h: 680, top: 24 } },
  { id: 'fold', label: 'Galaxy Z Fold cover', w: 344, h: 882, safe: { top: 24, bottom: 0 }, radius: 24, cutout: 'hole', browser: { w: 344, h: 782, top: 24 } },
  { id: 'ipadmini', label: 'iPad mini', w: 744, h: 1133, safe: { top: 24, bottom: 20 }, radius: 21, cutout: 'none', browser: { w: 744, h: 1056, top: 24 } },
];

/** What a device shows the page: full screen (with insets to keep clear of), or inside its browser */
export function viewportOf(d: Device, mode: 'browser' | 'full'): { w: number; h: number; safe: { top: number; bottom: number } } {
  return mode === 'full' ? { w: d.w, h: d.h, safe: d.safe } : { w: d.browser.w, h: d.browser.h, safe: { top: 0, bottom: 0 } };
}

/* ------------------------------------------------------------------ frame -- */

export type Fit = {
  /** CSS px per frame px */
  zoom: number;
  /** The frame the device shows, frame px */
  frame: { w: number; h: number };
};

/** The frame a w × h viewport shows of a design frame */
export function frameFor(design: { w: number; h: number }, view: { w: number; h: number }, maxCrop: number): Fit {
  let zoom = view.w / design.w;
  const least = design.h * (1 - Math.min(0.5, Math.max(0, maxCrop)));
  if (view.h / zoom < least) zoom = view.h / least;
  return { zoom, frame: { w: view.w / zoom, h: view.h / zoom } };
}

/* ------------------------------------------------------------- geometry -- */

/** A box in frame px from the frame's centre, y down */
export type Box = { x0: number; y0: number; x1: number; y1: number };

type Placed = { layer: Layer; screen: Screen; box: Box; depth: number; pivot: { x: number; y: number }; roll: number };

/** When a screen is looked at: partway into its rest, once things have settled */
const restOf = (s: Screen) => s.t + Math.min(s.hold, 1) * 0.5;

/**
 * Where a layer sits on its own screen (or, given `view`, on that one), as that
 * screen's camera sees it, in design frame px. Null when it's behind the camera
 * or on no screen.
 */
function place(project: Project, layer: Layer, view?: Screen): Placed | null {
  const screen = view ?? project.screens.find((s) => s.id === layer.screen);
  if (!screen || layer.hidden) return null;
  const F = project.focal;
  const cam = screen.camera;
  const p = poseAt(layer, project.screens, restOf(screen), false);
  if (view && p.opacity < 0.05) return null;
  const depth = cam.z - p.z;
  if (depth <= F * 0.02) return null;
  const k = F / depth;
  const roll = (cam.roll * Math.PI) / 180;
  // World to frame px: undo the camera's roll, flip y
  const toPx = (wx: number, wy: number) => {
    const dx = wx - cam.x, dy = wy - cam.y;
    const c = Math.cos(-roll), s = Math.sin(-roll);
    return { x: (dx * c - dy * s) * k, y: -(dx * s + dy * c) * k };
  };
  let size: { w: number; h: number };
  try {
    size = sourceSize(layer, project);
  } catch {
    size = { w: 0, h: 0 };
  }
  const w = size.w * p.scale, h = size.h * p.scale;
  // A layer's pivot is only where it tilts from: the world draws its paper centred on its position whatever the pivot
  const rot = (p.rotation * Math.PI) / 180;
  const corners = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([u, v]) => {
    const lx = u * w, ly = v * h;
    return toPx(p.x + lx * Math.cos(rot) - ly * Math.sin(rot), p.y + lx * Math.sin(rot) + ly * Math.cos(rot));
  });
  const xs = corners.map((c) => c.x), ys = corners.map((c) => c.y);
  const box = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  return { layer, screen, box, depth, pivot: toPx(p.x, p.y), roll };
}

const COVER = 0.85;
/** Pieces closer than this (frame px) on the same screen are one group */
const TOUCH = 18;
/** How close to an edge, as a share of the frame, a group must reach to pin to it */
const EDGE_X = 0.16;
const EDGE_Y = 0.22;

/** How much of a layer must lie on a windows page to move with it */
const ON_PAGE = 0.8;

/** The share of box a's area that lies inside box b */
const insideShare = (a: Box, b: Box) => {
  const w = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)), h = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const area = (a.x1 - a.x0) * (a.y1 - a.y0);
  return area > 0 ? (w * h) / area : 0;
};

const overlaps = (a: Box, b: Box, gap: number) => a.x0 - gap < b.x1 && b.x0 - gap < a.x1 && a.y0 - gap < b.y1 && b.y0 - gap < a.y1;
const union = (bs: Box[]): Box => ({ x0: Math.min(...bs.map((b) => b.x0)), y0: Math.min(...bs.map((b) => b.y0)), x1: Math.max(...bs.map((b) => b.x1)), y1: Math.max(...bs.map((b) => b.y1)) });

export type Group = {
  id: string;
  screen: string;
  layers: string[];
  box: Box;
  /** The pin worked out from the design, and why */
  auto: Pin;
  why: string;
};

/** What the design suggests for a box on a w × h frame */
function suggest(box: Box, frame: { w: number; h: number }, full: boolean): { pin: Pin; why: string } {
  const A = frame.w / 2, B = frame.h / 2;
  const bw = box.x1 - box.x0, bh = box.y1 - box.y0;
  if (full || (bw >= frame.w * COVER && bh >= frame.h * COVER)) return { pin: { x: 'center', y: 'center', scale: 'cover' }, why: 'covers the frame' };
  const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
  if (box.x1 < -A || box.x0 > A || box.y1 < -B || box.y0 > B) return { pin: { x: 'center', y: 'center', scale: 'frame' }, why: 'off screen here' };
  let x: PinX = 'center', y: PinY = 'center';
  const why: string[] = [];
  if (bw < frame.w * COVER) {
    if (box.x0 < -A + frame.w * EDGE_X && cx < -A * 0.3) x = 'left';
    else if (box.x1 > A - frame.w * EDGE_X && cx > A * 0.3) x = 'right';
    if (x !== 'center') why.push(`near the ${x} edge`);
  }
  if (bh < frame.h * COVER) {
    if (box.y0 < -B + frame.h * EDGE_Y && cy < -B * 0.3) {
      y = 'top';
      why.push(box.y0 < -B ? 'hangs off the top' : 'near the top');
    } else if (box.y1 > B - frame.h * EDGE_Y && cy > B * 0.3) {
      y = 'bottom';
      why.push(box.y1 > B ? 'runs off the bottom' : 'near the bottom');
    }
  }
  // A band right across the frame grows with its width, so it still reaches both sides
  const scale: ScaleRule = bw >= frame.w * COVER ? 'width' : 'frame';
  if (scale === 'width') why.push('spans the width');
  return { pin: { x, y, scale }, why: why.join(', ') || 'in the middle' };
}

/**
 * The book's groups: on each screen, the layers that touch, each group pinned
 * where the design suggests. Full-frame layers (the page, the genre windows)
 * are groups of their own, covering the frame. `rules` can set a layer apart
 * (alone) or bind layers into one group (together).
 */
export function groupsOf(project: Project, rules?: Pick<Responsive, 'alone' | 'together'>): Group[] {
  const placed = project.layers.map((l) => place(project, l)).filter((p): p is Placed => !!p);
  const alone = new Set(rules?.alone ?? []);
  const together = (rules?.together ?? []).filter((set) => set.length > 1);
  const bound = new Set(together.flat());
  const groups: Group[] = [];
  for (const screen of project.screens) {
    const on = placed.filter((p) => p.screen.id === screen.id);
    const chosen = (p: Placed) => alone.has(p.layer.id) || bound.has(p.layer.id);
    const full = (p: Placed) =>
      !chosen(p) &&
      (p.layer.source.kind === 'windows' || (p.box.x1 - p.box.x0 >= project.frame.w * COVER && p.box.y1 - p.box.y0 >= project.frame.h * COVER));
    // Type laid over a windows page is part of its layout (the genre names under their windows): it goes where the page goes
    const pages = on.filter((p) => p.layer.source.kind === 'windows' && full(p));
    const pageOf = (p: Placed) => (full(p) || chosen(p) ? undefined : pages.find((pg) => insideShare(p.box, pg.box) >= ON_PAGE));
    const loose = on.filter((p) => !full(p) && !pageOf(p));
    // Union-find over pieces that touch (a layer set alone touches nothing), then the sets bound together
    const parent = loose.map((_, i) => i);
    const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
    const solo = (p: Placed) => alone.has(p.layer.id);
    for (let i = 0; i < loose.length; i++)
      for (let j = i + 1; j < loose.length; j++)
        if (!solo(loose[i]) && !solo(loose[j]) && overlaps(loose[i].box, loose[j].box, TOUCH)) parent[root(i)] = root(j);
    for (const set of together) {
      const at = set.map((id) => loose.findIndex((p) => p.layer.id === id)).filter((i) => i >= 0);
      for (const i of at.slice(1)) parent[root(i)] = root(at[0]);
    }
    const sets = new Map<number, Placed[]>();
    loose.forEach((p, i) => sets.set(root(i), [...(sets.get(root(i)) ?? []), p]));
    const add = (members: Placed[], isFull: boolean) => {
      const box = isFull ? members[0].box : union(members.map((m) => m.box));
      const { pin, why } = suggest(box, project.frame, isFull);
      groups.push({ id: members[0].layer.id, screen: screen.id, layers: members.map((m) => m.layer.id), box, auto: pin, why });
    };
    for (const p of on.filter(full)) add([p, ...on.filter((q) => pageOf(q) === p)], true);
    for (const members of sets.values()) add(members, false);
  }
  return groups;
}

/** A group's pin: its auto pin, with any member's override on top */
export function pinOf(group: Group, rules: Responsive): Pin {
  const o = group.layers.map((id) => rules.pins[id]).find((p) => p && Object.keys(p).length);
  return { ...group.auto, ...o };
}

/* -------------------------------------------------------------------- fit -- */

const growth = (rule: ScaleRule, design: { w: number; h: number }, frame: { w: number; h: number }) => {
  const sw = frame.w / design.w, sh = frame.h / design.h;
  return { frame: 1, width: sw, height: sh, cover: Math.max(sw, sh), contain: Math.min(sw, sh) }[rule];
};

/** Where a group's anchor goes, on one axis: its pinned edge keeps its distance from the frame's */
function anchor(pin: PinX | PinY, lo: number, hi: number, half: number, newHalf: number): { from: number; to: number } {
  switch (pin) {
    case 'left':
    case 'top':
      return { from: lo, to: lo - (newHalf - half) };
    case 'right':
    case 'bottom':
      return { from: hi, to: hi + (newHalf - half) };
    case 'relative': {
      const mid = (lo + hi) / 2;
      return { from: mid, to: (mid * newHalf) / half };
    }
    default: {
      const mid = (lo + hi) / 2;
      return { from: mid, to: mid };
    }
  }
}

export type Fitted = {
  project: Project;
  fit: Fit;
  groups: Group[];
  /** Each group's box, laid out, in frame px from the fitted frame's centre */
  boxes: Map<string, Box>;
  /** Each layer's box on its own screen, laid out, likewise */
  layerBoxes: Map<string, Box>;
};

/**
 * The book laid out for a w × h viewport: the frame the device shows, and every
 * group moved and grown by its pin. Each layer's keys move with it, so its motion
 * plays as designed from its new place.
 */
export function fitToDevice(project: Project, view: { w: number; h: number }, rules: Responsive, groups = groupsOf(project)): Fitted {
  const design = project.frame;
  const fit = frameFor(design, view, rules.maxCrop);
  const byId = new Map(project.layers.map((l) => [l.id, l]));
  const moves = new Map<string, { dx: number; dy: number; s: number }>();
  const boxes = new Map<string, Box>();
  const layerBoxes = new Map<string, Box>();
  for (const g of groups) {
    const pin = pinOf(g, rules);
    const s = growth(pin.scale, design, fit.frame);
    const ax = anchor(pin.x, g.box.x0, g.box.x1, design.w / 2, fit.frame.w / 2);
    const ay = anchor(pin.y, g.box.y0, g.box.y1, design.h / 2, fit.frame.h / 2);
    const at = (x: number, y: number) => ({ x: ax.to + (x - ax.from) * s, y: ay.to + (y - ay.from) * s });
    const a = at(g.box.x0, g.box.y0), b = at(g.box.x1, g.box.y1);
    boxes.set(g.id, { x0: a.x, y0: a.y, x1: b.x, y1: b.y });
    for (const id of g.layers) {
      const layer = byId.get(id);
      const p = layer && place(project, layer);
      if (!p) continue;
      const to = at(p.pivot.x, p.pivot.y);
      const a0 = at(p.box.x0, p.box.y0), a1 = at(p.box.x1, p.box.y1);
      layerBoxes.set(id, { x0: a0.x, y0: a0.y, x1: a1.x, y1: a1.y });
      // Frame px back to world units at the layer's depth, turned by the camera's roll
      const k = p.depth / project.focal;
      const px = (to.x - p.pivot.x) * k, py = -(to.y - p.pivot.y) * k;
      const c = Math.cos(p.roll), sn = Math.sin(p.roll);
      moves.set(id, { dx: px * c - py * sn, dy: px * sn + py * c, s });
    }
  }
  const sheets = stretchPages(project, groups, layerBoxes, moves, fit.frame);
  const layers = project.layers.map((l) => {
    const m = moves.get(l.id);
    const sheet = sheets.get(l.id);
    const moved = !!m && (Math.abs(m.dx) >= 0.01 || Math.abs(m.dy) >= 0.01 || Math.abs(m.s - 1) >= 1e-4);
    if (!moved && !sheet) return l;
    let out = l;
    if (moved && m) {
      const tracks = { ...l.tracks };
      if (tracks.x) tracks.x = tracks.x.map((k) => ({ ...k, v: k.v + m.dx }));
      if (tracks.y) tracks.y = tracks.y.map((k) => ({ ...k, v: k.v + m.dy }));
      if (tracks.scale) tracks.scale = tracks.scale.map((k) => ({ ...k, v: k.v * m.s }));
      out = { ...l, x: l.x + m.dx, y: l.y + m.dy, scale: l.scale * m.s, tracks };
    }
    if (sheet && out.source.kind === 'windows') out = { ...out, source: { ...out.source, w: sheet, content: out.source.content ?? out.source.w } };
    return out;
  });
  return { project: { ...project, frame: fit.frame, layers }, fit, groups, boxes, layerBoxes };
}

/**
 * Each screen's page reaches the sides of the frame. The lowest layer on a screen
 * (not type, not a book cover) that ran edge to edge as designed is its page: when
 * its pin leaves it short of an edge (scaled by height or to fit, on a frame wider
 * than the design), it's widened to reach. A windows page gets a wider sheet with
 * its windows where they were (returned: new sheet widths by layer id); anything
 * else grows about its pivot. Its box in `layerBoxes` stays where its content is.
 */
function stretchPages(
  project: Project,
  groups: Group[],
  layerBoxes: Map<string, Box>,
  moves: Map<string, { dx: number; dy: number; s: number }>,
  frame: { w: number; h: number },
): Map<string, number> {
  const sheets = new Map<string, number>();
  const A = frame.w / 2, dA = project.frame.w / 2;
  const inGroup = new Set(groups.flatMap((g) => g.layers));
  for (const screen of project.screens) {
    const lowest = project.layers
      .filter((l) => l.screen === screen.id && inGroup.has(l.id) && l.source.kind !== 'text' && l.source.kind !== 'cover')
      .map((l) => place(project, l))
      .filter((p): p is Placed => !!p)
      .sort((a, b) => b.depth - a.depth)[0];
    if (!lowest || lowest.box.x0 > -dA + 2 || lowest.box.x1 < dA - 2) continue;
    const now = layerBoxes.get(lowest.layer.id);
    if (!now || (now.x0 <= -A + 0.5 && now.x1 >= A - 0.5)) continue;
    const layer = lowest.layer;
    if (layer.source.kind === 'windows') {
      // A wider sheet about its middle, far enough to reach both edges
      const mid = (now.x0 + now.x1) / 2, half = (now.x1 - now.x0) / 2;
      const need = Math.max(A - mid, A + mid) + 1;
      if (half > 0 && need > half) sheets.set(layer.id, layer.source.w * (need / half));
      continue;
    }
    // Anything else grows about its pivot until both edges are covered
    const m = moves.get(layer.id);
    if (!m) continue;
    const pivot = (now.x0 + now.x1) / 2 + ((lowest.pivot.x - (lowest.box.x0 + lowest.box.x1) / 2) * (now.x1 - now.x0)) / (lowest.box.x1 - lowest.box.x0 || 1);
    const left = pivot - now.x0, right = now.x1 - pivot;
    const e = Math.max(1, left > 0 ? (pivot + A + 1) / left : 1, right > 0 ? (A + 1 - pivot) / right : 1);
    if (e > 1) moves.set(layer.id, { ...m, s: m.s * e });
  }
  return sheets;
}

/* ----------------------------------------------------------------- report -- */

export type Issue = { group: string; screen: string; kind: 'clipped' | 'under-bar'; text: string };

/** Height of the progress bars' band below the safe area, CSS px */
const BAR_BAND = 22;

/**
 * What's off on a device: groups that sat inside the design's frame but are cut
 * off by this one, and type that runs under the progress bars.
 */
export function issuesFor(project: Project, fitted: Fitted, safeTop: number): Issue[] {
  const { fit, groups, layerBoxes } = fitted;
  const A = fit.frame.w / 2, B = fit.frame.h / 2;
  const dA = project.frame.w / 2, dB = project.frame.h / 2;
  const byId = new Map(project.layers.map((l) => [l.id, l]));
  const bar = -B + (Math.max(10, safeTop) + BAR_BAND) / fit.zoom;
  const out: Issue[] = [];
  for (const g of groups) {
    let clipped = false, under = false;
    for (const id of g.layers) {
      const layer = byId.get(id), now = layerBoxes.get(id), p = layer && place(project, layer);
      // The page a group covers is meant to run past the edges; what lies on it isn't
      if (!layer || !now || !p || (g.auto.scale === 'cover' && id === g.layers[0])) continue;
      const was = p.box;
      const inside = was.x0 >= -dA - 1 && was.x1 <= dA + 1 && was.y0 >= -dB - 1 && was.y1 <= dB + 1;
      if (inside && (now.x0 < -A - 1 || now.x1 > A + 1 || now.y0 < -B - 1 || now.y1 > B + 1)) clipped = true;
      if (layer.source.kind === 'text' && now.y0 < bar && now.y1 > -B) under = true;
    }
    if (clipped) out.push({ group: g.id, screen: g.screen, kind: 'clipped', text: 'cut off by the screen edge' });
    if (under) out.push({ group: g.id, screen: g.screen, kind: 'under-bar', text: 'type runs under the progress bar' });
  }
  return out;
}

/** A design-frame box on a fitted frame, as CSS px from the viewport's top left */
export function toViewport(box: Box, fit: Fit): { left: number; top: number; width: number; height: number } {
  return {
    left: (box.x0 + fit.frame.w / 2) * fit.zoom,
    top: (box.y0 + fit.frame.h / 2) * fit.zoom,
    width: (box.x1 - box.x0) * fit.zoom,
    height: (box.y1 - box.y0) * fit.zoom,
  };
}

/* ---------------------------------------------------------- keep in view -- */

/** Space kept clear at the top (the progress bars) and the bottom of the screen, CSS px past the safe area */
const CLEAR = { top: 44, bottom: 28 };

/**
 * Moves the given layers (a hold screen's "press and hold") back inside the
 * screen when their pins leave them cut off, or under the progress bars or a
 * home indicator: each is nudged up or down only as far as it takes. `insets`
 * are the screen's safe areas, CSS px.
 */
export function keepInView(fitted: Fitted, ids: Iterable<string>, insets: { top: number; bottom: number }): Fitted {
  const { fit, project } = fitted;
  const B = fit.frame.h / 2;
  const lo = -B + (insets.top + CLEAR.top) / fit.zoom;
  const hi = B - (Math.max(insets.bottom, 0) + CLEAR.bottom) / fit.zoom;
  const shifts = new Map<string, number>();
  for (const id of ids) {
    const box = fitted.layerBoxes.get(id);
    if (!box) continue;
    // Frame px, y down: up past the bottom line first, then down past the top one
    let dy = 0;
    if (box.y1 > hi) dy = hi - box.y1;
    if (box.y0 + dy < lo) dy = lo - box.y0;
    if (Math.abs(dy) >= 0.5) shifts.set(id, dy);
  }
  if (!shifts.size) return fitted;
  const layerBoxes = new Map(fitted.layerBoxes);
  const layers = project.layers.map((l) => {
    const dy = shifts.get(l.id);
    const p = dy == null ? null : place(project, l);
    if (dy == null || !p) return l;
    const box = layerBoxes.get(l.id)!;
    layerBoxes.set(l.id, { ...box, y0: box.y0 + dy, y1: box.y1 + dy });
    // Frame px back to world units at the layer's depth, turned by the camera's roll
    const k = p.depth / project.focal;
    const py = -dy * k;
    const mx = -py * Math.sin(p.roll), my = py * Math.cos(p.roll);
    const tracks = { ...l.tracks };
    if (tracks.x) tracks.x = tracks.x.map((key) => ({ ...key, v: key.v + mx }));
    if (tracks.y) tracks.y = tracks.y.map((key) => ({ ...key, v: key.v + my }));
    return { ...l, x: l.x + mx, y: l.y + my, tracks };
  });
  return { ...fitted, project: { ...project, layers }, layerBoxes };
}

/* ------------------------------------------------------------ text on top -- */

/** How much nearer the camera than whatever it overlapped text is brought, as a share of that layer's depth */
const AHEAD = 0.03;
/** How much of a text block another layer must cover, as a share of its box, to count as over it */
const OVER = 0.02;
/** Pieces bigger than this many frames, or nearer than this share of the text's depth, are passing the camera, not over the text */
const HUGE = 1.5;
const CLOSEST = 0.45;

/**
 * Type that tells the reader something is never under another layer: once the
 * book is laid out for a screen, a piece that ends up over a text layer (on the
 * text's own screen, as its camera sees it) would hide it, so the text is drawn
 * nearer the camera than it. It's moved along its line of sight and grown to
 * match, so on its own screen it reads exactly where and as big as it was.
 */
export function textOnTop(fitted: Fitted): Fitted {
  const { project } = fitted;
  const F = project.focal;
  const others = project.layers.filter((l) => l.source.kind !== 'text' && !l.hidden);
  const moves = new Map<string, number>();
  const frameArea = project.frame.w * project.frame.h;
  for (const screen of project.screens) {
    // What a page wipe has cleared before this screen isn't drawn over it
    const wiped = wipedAt(project, restOf(screen)).layers;
    const seen = others
      .filter((l) => !wiped.has(l.id) && !pageSheetHidden(project, l, restOf(screen)))
      .map((l) => place(project, l, screen))
      .filter((p): p is Placed => !!p);
    for (const t of project.layers) {
      if (t.screen !== screen.id || t.source.kind !== 'text') continue;
      const p = place(project, t);
      if (!p) continue;
      const area = (p.box.x1 - p.box.x0) * (p.box.y1 - p.box.y0);
      let nearest = p.depth;
      for (const o of seen) {
        // A piece sweeping past the lens is a blur of mostly empty margin, not something laid over the words
        const big = (o.box.x1 - o.box.x0) * (o.box.y1 - o.box.y0) > frameArea * HUGE;
        if (o.depth < nearest && o.depth > p.depth * CLOSEST && !big && area > 0 && insideShare(p.box, o.box) >= OVER) nearest = o.depth;
      }
      if (nearest < p.depth) moves.set(t.id, Math.max(F * 0.05, nearest * (1 - AHEAD)) / p.depth);
    }
  }
  if (!moves.size) return fitted;
  const layers = project.layers.map((l) => {
    const r = moves.get(l.id);
    const cam = project.screens.find((s) => s.id === l.screen)?.camera;
    if (r == null || !cam) return l;
    // Scaled about the camera: nearer by r, and r times the size, so it projects just as before
    const dz = (cam.z - l.z) * (1 - r);
    const tracks = { ...l.tracks };
    if (tracks.x) tracks.x = tracks.x.map((k) => ({ ...k, v: cam.x + (k.v - cam.x) * r }));
    if (tracks.y) tracks.y = tracks.y.map((k) => ({ ...k, v: cam.y + (k.v - cam.y) * r }));
    if (tracks.z) tracks.z = tracks.z.map((k) => ({ ...k, v: k.v + dz }));
    if (tracks.scale) tracks.scale = tracks.scale.map((k) => ({ ...k, v: k.v * r }));
    return { ...l, x: cam.x + (l.x - cam.x) * r, y: cam.y + (l.y - cam.y) * r, z: l.z + dz, scale: l.scale * r, tracks };
  });
  return { ...fitted, project: { ...project, layers } };
}

/* ------------------------------------------------------------ align tops -- */

/**
 * Text layers that open their screens at one height, top-aligned with the first:
 * each keeps its top where the first one's is, however many lines the reader's
 * words run to (a text layer is drawn centred on its position, so a longer line
 * would otherwise grow up as well as down). Measures type: call it once the
 * layers' faces have loaded.
 */
export function alignTops(project: Project, ids: string[]): Project {
  const byId = new Map(project.layers.map((l) => [l.id, l]));
  const first = byId.get(ids[0]);
  const lead = first && place(project, first);
  if (!lead) return project;
  const shifts = new Map<string, number>();
  for (const id of ids.slice(1)) {
    const l = byId.get(id);
    const p = l && place(project, l);
    if (!p) continue;
    // Frame px (y down) to world units at its depth, y up
    const dy = -(lead.box.y0 - p.box.y0) * (p.depth / project.focal);
    if (Math.abs(dy) >= 0.05) shifts.set(id, dy);
  }
  if (!shifts.size) return project;
  const layers = project.layers.map((l) => {
    const dy = shifts.get(l.id);
    if (dy == null) return l;
    return { ...l, y: l.y + dy, tracks: l.tracks.y ? { ...l.tracks, y: l.tracks.y.map((k) => ({ ...k, v: k.v + dy })) } : l.tracks };
  });
  return { ...project, layers };
}
