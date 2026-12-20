import { ADJUSTMENTS, ANIMATABLE, clampAdjust, PROP_DEFAULT, EASE_TRAVEL, newPage, type PageCurl, type Adjust, type AdjustId, type CameraPose, type Easing, type EaseId, type Key, type Layer, type LookKey, type Project, type Prop, type Screen } from './model';

/* ----------------------------------------------------------------- easing -- */

export const EASES: { id: EaseId; label: string; bezier?: [number, number, number, number] }[] = [
  { id: 'in-out-cubic', label: 'In-out cubic', bezier: [0.645, 0.045, 0.355, 1] },
  { id: 'in-out-quart', label: 'In-out quart', bezier: [0.77, 0, 0.175, 1] },
  { id: 'in-out-quint', label: 'In-out quint', bezier: [0.86, 0, 0.07, 1] },
  { id: 'in-out-expo', label: 'In-out expo', bezier: [1, 0, 0, 1] },
  { id: 'in-out-quad', label: 'In-out quad', bezier: [0.455, 0.03, 0.515, 0.955] },
  { id: 'out-quart', label: 'Out quart', bezier: [0.165, 0.84, 0.44, 1] },
  { id: 'out-quint', label: 'Out quint', bezier: [0.23, 1, 0.32, 1] },
  { id: 'out-expo', label: 'Out expo', bezier: [0.19, 1, 0.22, 1] },
  { id: 'out-cubic', label: 'Out cubic', bezier: [0.215, 0.61, 0.355, 1] },
  { id: 'out-quad', label: 'Out quad', bezier: [0.25, 0.46, 0.45, 0.94] },
  /** Overshoots the target a little (about 9%), then settles back smoothly. A curve like any other, so its handles can be dragged. */
  { id: 'bounce', label: 'Bounce', bezier: [0.34, 1.52, 0.64, 1] },
  { id: 'ease', label: 'Ease', bezier: [0.25, 0.1, 0.25, 1] },
  { id: 'linear', label: 'Linear', bezier: [0, 0, 1, 1] },
  { id: 'hold', label: 'Hold (step)' },
];

export function bezierOf(e: Easing): [number, number, number, number] | null {
  if (e.id === 'custom') return e.bezier ?? [0.25, 0.1, 0.25, 1];
  return EASES.find((x) => x.id === e.id)?.bezier ?? null;
}

const bezierCache = new Map<string, (x: number) => number>();

/** Solves a CSS cubic-bezier for y at a given x (Newton, then bisection). */
function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const key = `${x1},${y1},${x2},${y2}`;
  const hit = bezierCache.get(key);
  if (hit) return hit;
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  const f = (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = sx(t) - x;
      if (Math.abs(err) < 1e-6) return sy(t);
      const d = dx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    let lo = 0, hi = 1;
    t = x;
    for (let i = 0; i < 30; i++) {
      const v = sx(t);
      if (Math.abs(v - x) < 1e-6) break;
      if (v < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return sy(t);
  };
  bezierCache.set(key, f);
  return f;
}

export function ease(e: Easing, t: number): number {
  if (e.id === 'hold') return t < 1 ? 0 : 1;
  // Unresolved "match the travel" (no screens to hand): the travel's own default
  if (e.id === 'travel') return ease(EASE_TRAVEL, t);
  const b = bezierOf(e);
  if (!b) return t;
  return cubicBezier(b[0], b[1], b[2], b[3])(Math.min(1, Math.max(0, t)));
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/* ----------------------------------------------------------------- camera -- */

type P3 = { x: number; y: number; z: number };
const lerp3 = (a: P3, b: P3, s: number): P3 => ({ x: lerp(a.x, b.x, s), y: lerp(a.y, b.y, s), z: lerp(a.z, b.z, s) });

/** Centripetal Catmull-Rom between p1 and p2, so tight corners don't overshoot or loop. */
function catmull(p0: P3, p1: P3, p2: P3, p3: P3, s: number): P3 {
  const d = (a: P3, b: P3) => Math.pow(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z), 0.5) || 1e-4;
  const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
  const t = lerp(t1, t2, s);
  const mix = (a: P3, b: P3, ta: number, tb: number): P3 => {
    const k = (t - ta) / (tb - ta || 1e-4);
    return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), z: lerp(a.z, b.z, k) };
  };
  const a1 = mix(p0, p1, t0, t1), a2 = mix(p1, p2, t1, t2), a3 = mix(p2, p3, t2, t3);
  const b1 = mix(a1, a2, t0, t2), b2 = mix(a2, a3, t1, t3);
  return mix(b1, b2, t1, t2);
}

const extend = (a: P3, b: P3): P3 => ({ x: 2 * a.x - b.x, y: 2 * a.y - b.y, z: 2 * a.z - b.z });

export type Segment = { from: Screen; to: Screen; index: number; start: number; end: number };

/** Where the playhead is: resting on a screen, or travelling between two. */
export function locate(screens: Screen[], t: number): { rest: Screen; index: number } | { seg: Segment } {
  if (!screens.length) return { rest: null as unknown as Screen, index: -1 };
  for (let i = 0; i < screens.length; i++) {
    const s = screens[i];
    if (t < s.t) {
      if (i === 0) return { rest: s, index: 0 };
      const from = screens[i - 1];
      return { seg: { from, to: s, index: i - 1, start: from.t + from.hold, end: s.t } };
    }
    if (t <= s.t + s.hold) return { rest: s, index: i };
  }
  return { rest: screens[screens.length - 1], index: screens.length - 1 };
}

/** Raw progress 0–1 through a segment, before the travel's easing. */
function segmentPose(screens: Screen[], seg: Segment, u: number, focal: number): CameraPose {
  const i = seg.index;
  const a = seg.from.camera, b = seg.to.camera;
  const p1 = a, p2 = b;
  const p0 = i > 0 ? screens[i - 1].camera : extend(p1, p2);
  const p3 = i + 2 < screens.length ? screens[i + 2].camera : extend(p2, p1);
  const travel = seg.to.travel;
  const e = ease(travel.ease, u);
  let pos: P3;
  // The plane you land facing on the next screen
  const target = b.z - focal;
  const d0 = a.z - target, d1 = focal;
  if (travel.mode === 'page') {
    // The camera is already waiting on the page underneath; the curl hides the cut
    return { ...b };
  }
  if (travel.mode === 'turn' || travel.mode === 'window') {
    // The scenery moves, not the camera: a straight ease, so equal framings stay perfectly still
    pos = { x: lerp(a.x, b.x, e), y: lerp(a.y, b.y, e), z: lerp(a.z, b.z, e) };
  } else if (travel.mode === 'zoom' && d0 > 1 && Math.abs(d0 - d1) > 1) {
    const dist = Math.pow(d0, 1 - e) * Math.pow(d1, e);
    const p = (d0 - dist) / (d0 - d1);
    const c = travel.straight ? lerp3(a, b, p) : catmull(p0, p1, p2, p3, p);
    pos = { x: c.x, y: c.y, z: target + dist };
  } else {
    pos = travel.straight ? lerp3(a, b, e) : catmull(p0, p1, p2, p3, e);
  }
  const twist = travel.twist * Math.sin(Math.PI * e);
  return { ...pos, roll: lerp(a.roll, b.roll, e) + twist };
}

export function cameraAt(project: Pick<Project, 'screens' | 'focal'>, t: number): CameraPose {
  const screens = project.screens;
  if (!screens.length) return { x: 0, y: 0, z: 0, roll: 0 };
  const where = locate(screens, t);
  if ('rest' in where) return { ...where.rest.camera };
  const { seg } = where;
  const u = (t - seg.start) / Math.max(1e-4, seg.end - seg.start);
  return segmentPose(screens, seg, clamp(u, 0, 1), project.focal);
}

/** A page turn in progress: the screen it leaves, when that was, and how far it has turned (0–1, eased). */
export type PageTurn = { from: Screen; to: Screen; start: number; e: number; curl: PageCurl };

export function pageAt(project: Pick<Project, 'screens'>, t: number): PageTurn | null {
  const where = locate(project.screens, t);
  if (!('seg' in where) || where.seg.to.travel.mode !== 'page') return null;
  const { seg } = where;
  const u = clamp((t - seg.start) / Math.max(1e-4, seg.end - seg.start), 0, 1);
  return { from: seg.from, to: seg.to, start: seg.start, e: clamp(ease(seg.to.travel.ease, u), 0, 1), curl: seg.to.travel.page ?? newPage() };
}

/**
 * What the page wipes have cleared by time t: every layer from a screen
 * before a wiping page turn that has started (layers on no screen count as
 * before), and the blank paper left behind, if any. Drawing only: nothing is
 * removed from the book.
 */
export function wipedAt(project: Pick<Project, 'screens' | 'layers'>, t: number): { layers: Set<string>; paper: string | null } {
  const screens = project.screens;
  let cut = -1;
  let paper: string | null = null;
  for (let i = 1; i < screens.length; i++) {
    const to = screens[i];
    if (to.travel.mode !== 'page') continue;
    const curl = to.travel.page ?? newPage();
    if (!curl.wipe) continue;
    const from = screens[i - 1];
    // Strictly after: the leaving page is drawn at the very moment it starts to turn
    if (t > from.t + from.hold) {
      cut = i;
      paper = curl.paper;
    }
  }
  const layers = new Set<string>();
  if (cut < 0) return { layers, paper };
  for (const l of project.layers) {
    // Text lasting past the turn is on the far side of it
    if (lastScreenIndex(l, screens) < cut) layers.add(l.id);
  }
  return { layers, paper };
}

/**
 * Whether a page sheet (a paper layer with `page`, or the genre windows) is still waiting for its
 * page turn at time t. It is drawn under the turning page, so it appears only
 * once the turn to its screen has started: before that it would hang in view
 * wherever the next screen's camera is. Strictly after, like wipedAt, so the
 * leaving page is drawn without it.
 */
export function pageSheetHidden(project: Pick<Project, 'screens'>, layer: Layer, t: number) {
  const sheet = layer.source.kind === 'windows' || (layer.source.kind === 'paper' && layer.source.page);
  if (!sheet || !layer.screen) return false;
  const screens = project.screens;
  const i = screens.findIndex((x) => x.id === layer.screen);
  if (i <= 0) return false;
  const from = screens[i - 1];
  return t <= from.t + from.hold;
}

/**
 * How far a genre windows page has stepped through its top genre's window
 * at time t, eased, 0–1: across the travel to the screen after its own, when
 * that travel is a window, and all the way in from then on.
 */
export function windowEnterAt(project: Pick<Project, 'screens'>, layer: Layer, t: number) {
  if (layer.source.kind !== 'windows' || layer.source.scene || !layer.screen) return 0;
  const screens = project.screens;
  const i = screens.findIndex((x) => x.id === layer.screen);
  const from = screens[i], to = screens[i + 1];
  if (!from || to?.travel.mode !== 'window') return 0;
  const start = from.t + from.hold;
  if (t <= start) return 0;
  if (t >= to.t) return 1;
  return clamp(ease(to.travel.ease, (t - start) / Math.max(1e-4, to.t - start)), 0, 1);
}

/** Samples of the whole camera path, for drawing it. */
export function samplePath(project: Pick<Project, 'screens' | 'focal'>, step = 1 / 30) {
  const out: { t: number; pose: CameraPose }[] = [];
  const screens = project.screens;
  if (!screens.length) return out;
  const end = screens[screens.length - 1].t + screens[screens.length - 1].hold;
  for (let t = 0; t <= end + 1e-6; t += step) out.push({ t, pose: cameraAt(project, t) });
  return out;
}

/* ----------------------------------------------------------------- layers -- */

export type Pose = Pick<Layer, Prop>;

type Point = { t: number; v: number; ease: Easing; id?: string };

/** Anything placed on the timeline the way keys are: at a time, or held across a screen's rest. */
type Timed = { id: string; t?: number; screen?: string; ease: Easing };

/**
 * The easing of the screen travel a stretch of the timeline plays during:
 * the travel its middle falls in, or else the nearest one.
 */
export function travelEaseAt(screens: Screen[], a: number, b: number): Easing {
  const m = (a + b) / 2;
  let best = EASE_TRAVEL, gap = Infinity;
  for (let i = 1; i < screens.length; i++) {
    const lo = screens[i - 1].t + screens[i - 1].hold, hi = screens[i].t;
    const d = m < lo ? lo - m : m > hi ? m - hi : 0;
    if (d < gap) {
      gap = d;
      best = screens[i].travel.ease;
    }
  }
  return best;
}

/** Seconds a key under a page turn takes to cut over: next to nothing, but keeps the track's points in order */
const PAGE_KEY_CUT = 1e-3;

/** When the page turn a key spans (from a to b) starts to turn, if the span is exactly one page-turn travel. */
function pageTurnOver(screens: Screen[], a: number, b: number): number | null {
  for (let i = 1; i < screens.length; i++) {
    if (screens[i].travel.mode !== 'page') continue;
    const lo = screens[i - 1].t + screens[i - 1].hold, hi = screens[i].t;
    if (Math.abs(a - lo) < 1e-4 && Math.abs(b - hi) < 1e-4) return lo;
  }
  return null;
}

/** A track's keys as plain timed points; a screen key holds across its rest. */
export function keyPoints<K extends Timed>(keys: K[], screens: Screen[], value: (k: K) => number = (k) => (k as unknown as Key).v): Point[] {
  const pts: Point[] = [];
  for (const k of keys) {
    const v = value(k);
    if (k.screen) {
      const s = screens.find((x) => x.id === k.screen);
      if (!s) continue;
      pts.push({ t: s.t, v, ease: k.ease, id: k.id });
      if (s.hold > 0) pts.push({ t: s.t + s.hold, v, ease: { id: 'linear' } });
    } else if (k.t != null) {
      pts.push({ t: k.t, v, ease: k.ease, id: k.id });
    }
  }
  pts.sort((a, b) => a.t - b.t);
  // A key that matches the travel takes the curve of the travel it plays during
  const cuts: Point[] = [];
  for (let i = 0; i < pts.length; i++) {
    if (pts[i].ease.id !== 'travel') continue;
    const from = i > 0 ? pts[i - 1].t : pts[i].t;
    const turn = i > 0 ? pageTurnOver(screens, from, pts[i].t) : null;
    if (turn != null) {
      // Under a page turn it cuts as the page starts to turn, like the camera: the curl hides the cut
      cuts.push({ t: Math.min(pts[i].t, turn + PAGE_KEY_CUT), v: pts[i].v, ease: { id: 'linear' } });
      pts[i] = { ...pts[i], ease: { id: 'linear' } };
      continue;
    }
    pts[i] = { ...pts[i], ease: travelEaseAt(screens, from, pts[i].t) };
  }
  if (cuts.length) {
    pts.push(...cuts);
    pts.sort((a, b) => a.t - b.t);
  }
  return pts;
}

/** The curve a key actually eases in with: its own, or the travel's when it matches it. */
export function keyEase<K extends Timed>(keys: K[], screens: Screen[], id: string): Easing {
  const k = keys.find((x) => x.id === id);
  if (!k || k.ease.id !== 'travel') return k?.ease ?? EASE_TRAVEL;
  return keyPoints(keys, screens, () => 0).find((p) => p.id === id)?.ease ?? EASE_TRAVEL;
}

export function keyTime(k: Pick<Timed, 't' | 'screen'>, screens: Screen[]) {
  if (k.screen) return screens.find((s) => s.id === k.screen)?.t ?? 0;
  return k.t ?? 0;
}

function sampleTrack(pts: Point[], t: number, fallback: number) {
  if (!pts.length) return fallback;
  if (t <= pts[0].t) return pts[0].v;
  const last = pts[pts.length - 1];
  if (t >= last.t) return last.v;
  for (let i = 1; i < pts.length; i++) {
    if (t <= pts[i].t) {
      const a = pts[i - 1], b = pts[i];
      const u = (t - a.t) / Math.max(1e-5, b.t - a.t);
      return lerp(a.v, b.v, ease(b.ease, u));
    }
  }
  return last.v;
}

export const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
};

/** The layer's pose at time t: base values, overridden by keys, plus its idle loop (which runs on `idleT`, t unless told otherwise). */
export function poseAt(layer: Layer, screens: Screen[], t: number, idle = true, idleT = t): Pose {
  const pose = {} as Pose;
  for (const p of ANIMATABLE) {
    const keys = layer.tracks[p];
    const base = layer[p] ?? PROP_DEFAULT[p] ?? 0;
    pose[p] = keys?.length ? sampleTrack(keyPoints(keys, screens), t, base) : base;
  }
  const { type, amount, period } = layer.idle;
  if (idle && type !== 'none' && amount > 0) {
    const ph = hash(layer.id) * Math.PI * 2;
    const w = (Math.PI * 2 * idleT) / Math.max(0.3, period) + ph;
    const s = Math.sin(w);
    switch (type) {
      case 'sway':
        pose.rotation += amount * 6 * s;
        break;
      case 'float':
        pose.y += amount * 14 * s;
        break;
      case 'breathe':
        pose.scale *= 1 + amount * 0.04 * s;
        break;
      case 'flutter':
        pose.tiltY += amount * 22 * (0.7 * s + 0.3 * Math.sin(w * 2.3 + 1));
        pose.rotation += amount * 2 * Math.sin(w * 1.7);
        break;
      case 'drift':
        pose.x += amount * 22 * s;
        pose.y += amount * 9 * Math.cos(w * 0.8);
        break;
      case 'bob':
        // Riding a swell: up and down, rocking a quarter-beat behind
        pose.y += amount * 12 * s;
        pose.rotation += amount * 5 * Math.cos(w);
        break;
      case 'flicker': {
        // Mostly dark, with the odd double flash. At full amount it's lightning; a little is a guttering candle
        const beat = idleT / Math.max(0.3, period);
        const slot = Math.floor(beat * 3);
        const u = beat * 3 - slot;
        const strike = hash(`${layer.id}:${slot}`) > 0.62;
        const flash = strike ? Math.max(Math.exp(-u * 18), u > 0.22 ? 0.8 * Math.exp(-(u - 0.22) * 14) : 0) : 0;
        pose.opacity *= 1 - amount * (1 - flash);
        break;
      }
    }
  }
  return pose;
}

/**
 * A pose as it's shown: the layer's own pose, swung by every turn it takes
 * part in. Before a turn its incoming layers wait swung back; after it, its
 * outgoing ones stay swung away. Kept out of poseAt so editing values never
 * bake a swing into keys.
 */
export function turnPose(project: Pick<Project, 'screens' | 'focal' | 'frame'>, layer: Layer, pose: Pose, t: number): Pose {
  const screens = project.screens;
  let out = pose;
  for (let i = 1; i < screens.length; i++) {
    const to = screens[i];
    const turn = to.travel.mode === 'turn' ? to.travel.turn : undefined;
    if (!turn) continue;
    const leaving = turn.out.includes(layer.id);
    if (!leaving && !turn.in.includes(layer.id)) continue;
    const from = screens[i - 1];
    const start = from.t + from.hold;
    const u = clamp((t - start) / Math.max(1e-4, to.t - start), 0, 1);
    const e = ease(to.travel.ease, u);
    // Clockwise on screen is negative roll (y is up)
    const deg = leaving ? -turn.swing * e : turn.swing * (1 - e);
    if (!deg) continue;
    const cam = from.camera;
    const d = cam.z - out.z;
    if (d <= 0) continue;
    // The pivot on the screen, then where it lands at this layer's depth
    const ox = (turn.pivot.x - 0.5) * project.frame.w;
    const oy = (0.5 - turn.pivot.y) * project.frame.h;
    const r = (cam.roll * Math.PI) / 180;
    const k = d / project.focal;
    const px = cam.x + (ox * Math.cos(r) - oy * Math.sin(r)) * k;
    const py = cam.y + (ox * Math.sin(r) + oy * Math.cos(r)) * k;
    const a = (deg * Math.PI) / 180;
    const dx = out.x - px, dy = out.y - py;
    out = { ...out, x: px + dx * Math.cos(a) - dy * Math.sin(a), y: py + dx * Math.sin(a) + dy * Math.cos(a), rotation: out.rotation + deg };
  }
  return out;
}

/** Timing of a text layer's own entrance and exit around its screens (see cueOf). */
export const CUE = {
  /** Seconds it comes in over, ending as the camera arrives (shorter if the travel is) */
  rise: 0.48,
  /** Seconds it fades out over once the camera leaves */
  gone: 0.22,
  /** How far below its place a rise starts, in frame px */
  lift: 18,
};

/**
 * Timing of text styled as a scroll (see unfurlAt): seconds it unfurls
 * over coming in (shorter if the travel is), and rolls back up over going.
 * One that rolls away (cue.rest) starts restAfter seconds after the camera
 * arrives, rolls shut over `roll`, then lies down over `settle`, coming to
 * rest `foot` frame px above the bottom edge.
 */
export const SCROLL_CUE = { enter: 0.82, exit: 0.38, restAfter: 3, roll: 0.48, settle: 0.42, foot: 46 };

/**
 * Scrolls a reader has tapped open again from rest in Present, by layer id:
 * the moment (performance.now()) they tapped. Their roll-away plays back the
 * other way from there. Cleared whenever the story moves on.
 */
export const reopened = new Map<string, number>();

/**
 * The screens text shows on, as indexes into `screens`: the one it was made
 * on and the span after it. It comes in as the camera arrives at the first
 * and goes as the camera leaves the last. Null when it isn't bound to its
 * screens: switched off (screenOnly false), not text, or on no screen.
 */
export function cueOf(layer: Layer, screens: Screen[]): { first: number; last: number } | null {
  if (layer.source.kind !== 'text' || layer.screenOnly === false || !layer.screen) return null;
  const first = screens.findIndex((s) => s.id === layer.screen);
  if (first < 0) return null;
  const span = Math.max(1, Math.round(layer.span ?? 1));
  return { first, last: Math.min(screens.length - 1, first + span - 1) };
}

/** Index of the last screen a layer belongs to: the end of its span for text, else its own screen. -1 for none. */
export function lastScreenIndex(layer: Layer, screens: Screen[]) {
  const c = cueOf(layer, screens);
  if (c) return c.last;
  return layer.screen ? screens.findIndex((s) => s.id === layer.screen) : -1;
}

/**
 * The reader's numbers in text count up from 0 as it comes in: from `lead`
 * seconds before the camera arrives (or as it starts coming in, if that's
 * later) to `after` seconds past it, never past the screen's rest, so it has
 * landed by the time the story waits for a tap.
 */
export const COUNT = { lead: 0.5, after: 0.7 };
const COUNT_EASE: Easing = { id: 'out-quart' };

/** How far text's numbers have counted up at time t, 0 → 1 (eased). Null when it isn't bound to its screens. */
export function countAt(project: Pick<Project, 'screens'>, layer: Layer, t: number): number | null {
  const screens = project.screens;
  const c = cueOf(layer, screens);
  if (!c) return null;
  const s = screens[c.first], prev = screens[c.first - 1];
  let start = s.t;
  if (prev && layer.cue?.enter !== 'cut') {
    const enterDur = layer.cue?.enterDur ?? (isScroll(layer) ? SCROLL_CUE.enter : CUE.rise);
    start = s.t - Math.min(COUNT.lead, Math.max(0, enterDur), s.t - (prev.t + prev.hold));
  }
  const end = s.t + Math.min(COUNT.after, Math.max(0, s.hold));
  if (end - start < 1e-3) return 1;
  return ease(COUNT_EASE, clamp((t - start) / (end - start), 0, 1));
}

/**
 * Carries a pose framed by one camera over to another, so it sits in the
 * same place on the frame at the same distance: what holds text still on
 * the frame while the camera travels on.
 */
function reframe(pose: Pose, from: CameraPose, to: CameraPose): Pose {
  const roll = to.roll - from.roll;
  const a = (roll * Math.PI) / 180;
  const dx = pose.x - from.x, dy = pose.y - from.y;
  return {
    ...pose,
    x: to.x + dx * Math.cos(a) - dy * Math.sin(a),
    y: to.y + dx * Math.sin(a) + dy * Math.cos(a),
    z: to.z - (from.z - pose.z),
    rotation: pose.rotation + roll,
  };
}

const RISE: Easing = { id: 'out-quint' };
const FADE: Easing = { id: 'out-cubic' };
/** Unrolling slows as it lays flat; rolling back up gathers pace, then settles shut */
const UNFURL: Easing = { id: 'out-quart' };
const REFURL: Easing = { id: 'in-out-cubic' };
const SETTLE: Easing = { id: 'in-out-cubic' };

const isScroll = (layer: Layer) => layer.source.kind === 'text' && layer.source.style === 'scroll';
const span01 = (u: number, a: number, b: number) => clamp((u - a) / (b - a), 0, 1);

/**
 * How far through its entrance (0 → 1) and its exit (0 → 1) text bound to
 * its screens is at time t, and how it comes in. Null when it isn't bound.
 */
function cueProgress(project: Pick<Project, 'screens'>, layer: Layer, t: number) {
  const screens = project.screens;
  const c = cueOf(layer, screens);
  if (!c) return null;
  const s = screens[c.first], e = screens[c.last];
  const prev = screens[c.first - 1], next = screens[c.last + 1];
  const scroll = isScroll(layer);
  const enter = layer.cue?.enter ?? 'rise', exit = layer.cue?.exit ?? 'fade';
  let into = 1, out = 0;
  const delay = layer.cue?.delay ?? 0;
  if (delay > 0) {
    // Waits on the screen, then comes in
    const dur = enter === 'cut' ? 0 : Math.max(0, layer.cue?.enterDur ?? (scroll ? SCROLL_CUE.enter : CUE.rise));
    const from = s.t + delay;
    into = dur > 1e-3 ? clamp((t - from) / dur, 0, 1) : t >= from - 1e-4 ? 1 : 0;
  } else if (prev) {
    const start = prev.t + prev.hold;
    const dur = enter === 'cut' ? 0 : Math.min(Math.max(0, layer.cue?.enterDur ?? (scroll ? SCROLL_CUE.enter : CUE.rise)), s.t - start);
    into = dur > 1e-3 ? clamp((t - (s.t - dur)) / dur, 0, 1) : t >= s.t - 1e-4 ? 1 : 0;
  }
  if (next) {
    const end = e.t + e.hold;
    // A page turn carries it off printed on the leaving sheet, so it goes at once underneath
    const dur = exit === 'cut' || next.travel.mode === 'page' ? 0 : Math.min(scroll ? SCROLL_CUE.exit : CUE.gone, next.t - end);
    out = dur > 1e-3 ? clamp((t - end) / dur, 0, 1) : t > end ? 1 : 0;
  }
  return { c, enter, into, out, scroll };
}

/**
 * How far a scroll that rolls away (cue.rest) is through it at time t, in
 * seconds: 0 still open, up to roll + settle lying at rest at the foot of
 * the frame. t is the rest clock: in Present it keeps running while a
 * screen waits for a tap, so it rolls away even if the screen's hold is
 * short. Tapped open again in Present, it runs back down to 0.
 */
function restElapsed(project: Pick<Project, 'screens'>, layer: Layer, t: number) {
  if (!isScroll(layer) || layer.cue?.rest !== 'roll') return 0;
  const c = cueOf(layer, project.screens);
  if (!c) return 0;
  const s = project.screens[c.first];
  let e = clamp(t - (s.t + (layer.cue.restAfter ?? SCROLL_CUE.restAfter)), 0, SCROLL_CUE.roll + SCROLL_CUE.settle);
  const back = reopened.get(layer.id);
  if (back != null && typeof performance !== 'undefined') e = Math.max(0, e - (performance.now() - back) / 1000);
  return e;
}

/** Whether a scroll that rolls away is lying at rest at the foot of the frame at rest-clock time t (so a tap can unroll it) */
export const atRest = (project: Pick<Project, 'screens'>, layer: Layer, t: number) => restElapsed(project, layer, t) >= SCROLL_CUE.roll + SCROLL_CUE.settle - 1e-3;

/**
 * How open text styled as a scroll is at time t: 0 rolled shut, 1 flat.
 * It unfurls through its entrance (after a beat to fade in rolled up),
 * rolls shut to rest if it rolls away, and rolls back up through its exit
 * (then fades). Null for anything else.
 */
export function unfurlAt(project: Pick<Project, 'screens'>, layer: Layer, t: number, restT = t): number | null {
  if (!isScroll(layer)) return null;
  const p = cueProgress(project, layer, t);
  if (!p) return 1;
  const rest = ease(REFURL, clamp(restElapsed(project, layer, restT) / SCROLL_CUE.roll, 0, 1));
  return ease(UNFURL, span01(p.into, 0.14, 1)) * (1 - ease(REFURL, span01(p.out, 0, 0.82))) * (1 - rest);
}

/**
 * A rolled-shut scroll lying down (u 0 → 1) at the foot of its screen's
 * frame: turned a quarter so the roll lies across, a little smaller, its
 * middle FOOT px above the bottom edge.
 */
function settle(project: Pick<Project, 'focal' | 'frame'>, pose: Pose, cam: CameraPose, u: number): Pose {
  if (u <= 0) return pose;
  const d = Math.max(0, cam.z - pose.z) / project.focal;
  const r = (cam.roll * Math.PI) / 180;
  // Frame px down from the middle, along the screen's own up
  const down = (project.frame.h / 2 - SCROLL_CUE.foot) * d;
  const x = cam.x + Math.sin(r) * down, y = cam.y - Math.cos(r) * down;
  return { ...pose, x: pose.x + (x - pose.x) * u, y: pose.y + (y - pose.y) * u, rotation: pose.rotation + 90 * u, scale: pose.scale * (1 - 0.12 * u) };
}

/**
 * A pose as it's shown, with its screens' entrance and exit (see cueOf),
 * and, past its first screen, held on the frame as the camera moves on
 * (unless it's set to stay in the scene). Kept out of poseAt, like
 * turnPose, so editing values never bakes it into keys.
 */
export function cuePose(project: Pick<Project, 'screens' | 'focal' | 'frame'>, layer: Layer, pose: Pose, t: number, restT = t): Pose {
  const screens = project.screens;
  const p = cueProgress(project, layer, t);
  if (!p) return pose;
  const { c, enter, into } = p;
  const s = screens[c.first];
  // A scroll shows up rolled shut before it unfurls, and is rolled shut before it fades
  const fadeIn = p.scroll ? span01(into, 0, 0.22) : into;
  const fadeOut = p.scroll ? span01(p.out, 0.8, 1) : p.out;
  const opacity = ease(FADE, fadeIn) * (1 - ease(FADE, fadeOut));
  const lift = enter === 'rise' ? 1 - ease(RISE, p.scroll ? span01(into, 0, 0.6) : into) : 0;
  let out = pose;
  // Once its first screen is reached, the camera carries it along
  if (c.last > c.first && !layer.inScene && t > s.t) out = reframe(out, s.camera, cameraAt(project, t));
  // Rolled away, it lies down at the foot of the frame
  const rest = restElapsed(project, layer, restT) - SCROLL_CUE.roll;
  if (rest > 0) out = settle(project, out, s.camera, ease(SETTLE, rest / SCROLL_CUE.settle));
  if (opacity >= 1 && !lift) return out;
  // Frame px to world units at its depth, along the screen's own up
  const d = Math.max(0, s.camera.z - pose.z) / project.focal;
  const r = (s.camera.roll * Math.PI) / 180;
  const by = lift * CUE.lift * d;
  return { ...out, opacity: out.opacity * opacity, x: out.x + Math.sin(r) * by, y: out.y - Math.cos(r) * by };
}

/** The key on a track at this exact moment (time key within a frame, or the screen being rested on). */
export function keyAt<K extends Pick<Timed, 't' | 'screen'>>(keys: K[] | undefined, screens: Screen[], t: number): K | null {
  if (!keys?.length) return null;
  const where = locate(screens, t);
  for (const k of keys) {
    if (k.screen && 'rest' in where && where.rest?.id === k.screen) return k;
    if (k.t != null && Math.abs(k.t - t) < 1 / 60) return k;
  }
  return null;
}

/* ------------------------------------------------------------------ looks -- */

/** What a layer's (or the book's) colour keys give at time t, before anything always-on is added. */
export function keyedLook(keys: LookKey[] | undefined, screens: Screen[], t: number): Adjust {
  const out: Adjust = {};
  if (!keys?.length) return out;
  for (const { id } of ADJUSTMENTS) {
    if (!keys.some((k) => k.v[id])) continue;
    const v = sampleTrack(keyPoints(keys, screens, (k) => k.v[id] ?? 0), t, 0);
    if (v) out[id] = Math.round(v * 100) / 100;
  }
  return out;
}

/** Keyed look plus the always-on adjustments on top, kept inside each slider's range. Undefined when untouched. */
export function lookAt(keys: LookKey[] | undefined, always: Adjust | undefined, screens: Screen[], t: number): Adjust | undefined {
  if (!keys?.length && !always) return undefined;
  const sum: Adjust = keyedLook(keys, screens, t);
  if (always) for (const [k, v] of Object.entries(always) as [AdjustId, number][]) sum[k] = (sum[k] ?? 0) + v;
  return clampAdjust(sum);
}

/** The colour keys either side of the playhead, for stepping between them. */
export function lookNeighbours(keys: LookKey[] | undefined, screens: Screen[], t: number) {
  const times = [...new Set((keys ?? []).map((k) => keyTime(k, screens)))].sort((a, b) => a - b);
  return { prev: [...times].reverse().find((x) => x < t - 1e-3) ?? null, next: times.find((x) => x > t + 1e-3) ?? null };
}

export function fmtTime(t: number) {
  const s = Math.max(0, t);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r.toFixed(2).padStart(5, '0')}`;
}
