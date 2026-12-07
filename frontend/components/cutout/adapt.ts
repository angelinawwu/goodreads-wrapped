import { markSize, toLocal, toParent, type Pt } from './geometry';
import { retext } from './spans';
import { REFLOW, type Mark, type Reflow, type Screen, type Sheet } from './model';

/**
 * Paper reflow: lays a screen out again for another device, the way you'd
 * re-paste a collage onto a differently shaped board rather than shrink a
 * photo of it.
 *
 * 1. Ground and frames stretch. A sheet that covers the artboard, or a shape
 *    mark that covers its sheet, keeps its distance from each edge.
 * 2. Everything else becomes a piece: each loose sheet, and each mark
 *    printed straight onto the ground. A sheet tucked behind solid ground
 *    can't be seen, so it has no say in the layout. Pieces that touch are one cluster,
 *    since overlaps are the collage; lines of type join when the gap between
 *    them is small for their size, so a number keeps its label and caption.
 *    Type joins paper only where it actually lies over it: a big number
 *    set near a stack of cards still moves on its own.
 * 3. Small clusters tucked into a corner stay pinned to that corner. With
 *    the screen's hang setting on, a cluster that hangs off one edge
 *    (bookmarks from the top, a stack running off the bottom) stays hung
 *    from that edge, and the rest of the work is laid out beside it.
 * 4. The rest is arranged two ways, and the one that lets the work grow
 *    largest wins:
 *    - as designed, the clusters keeping their places around the middle;
 *    - turned, for when the device's orientation flips: clusters that were
 *      stacked sit side by side (and vice versa) with their original gaps.
 *      A layered collage (sheets lying over one another) turns too: each
 *      sheet's spot is mirrored across the diagonal, so whatever sat
 *      top-left stays top-left, and plain paper lies on its side. Sheets
 *      that only sit next to each other, like a stack of books, keep their
 *      shape. Type never turns, so it always reads upright.
 *      The screen's turn setting can force every collage to turn, or none.
 * 5. Size comes from presence, not from the artboard: the work covers the
 *    same share of the device's area as it covered of the design's, but
 *    never runs closer to an edge than FILL allows. A frame on the ground
 *    counts as the edge, so type stays clear of its rules. A headline that spanned
 *    a laptop grows on a phone instead of shrinking to the phone's width.
 * 6. If a block of type on the ground is what stops it growing, the type is
 *    broken into balanced lines again (more on a narrow device, fewer on a
 *    short one) and the layout rerun, for as long as that pays off and the
 *    lines still hold a couple of words each.
 * 7. Loose paper apart from the main group (a slip, a card) grows on its own until
 *    its smallest type reads at LEGIBLE CSS px on the device's real screen,
 *    within SIDE_FILL of it, pushing what follows along to keep the gaps.
 *
 * The screen's reflow settings (see REFLOW) can hold the layout as designed,
 * scale the result, or keep the design's own line breaks.
 */

type Box = { x0: number; y0: number; x1: number; y1: number };

/** Covering at least this share of its parent on both axes makes an item ground. */
const COVER = 0.85;
/** Ground sits square; a tilted sheet is a piece of the collage. */
const SQUARE = 2;
/** Gap, as a share of the short side, under which two pieces read as one. */
const TOUCH = 0.04;
/** Lines of type this many of their own size apart still read as one block. */
const LEADING_GAP = 2.5;
/** A cluster smaller than this share of the artboard, close to two edges, is pinned. */
const PIN_AREA = 0.12;
const PIN_EDGE = 0.06;
/**
 * A cluster hung from an edge reaches at most this share of the way across the artboard from it.
 * Hanging is opted into per screen, so this only rules out work that is really the whole page:
 * long bookmark ribbons, most of the way down, still hang.
 */
const HANG_REACH = 0.9;
/** Two sheets overlapping by this share of the smaller one are layered, not just neighbours. */
const LAYERED = 0.25;
/** How much bigger the turned layout must make the work to be worth turning it. */
const TURN_GAIN = 1.12;
/** The most of the device's width or height the work may take up. */
const FILL = 0.88;
/** The least of the device's area it should cover, however sparse the design. */
const PRESENCE_MIN = 0.12;
/** The smallest type, in CSS px on the device's own screen, a secondary group should be set in. */
const LEGIBLE = 15;
/** How much of the device a secondary group may take up when it grows to be legible. */
const SIDE_FILL = 0.72;
/** Type is broken again only while its lines average at least this many words (7 words → 4 lines). */
const WORDS_PER_LINE = 1.5;

const covers = (w: number, h: number, rotation: number, pw: number, ph: number) =>
  Math.abs(rotation) <= SQUARE && w >= pw * COVER && h >= ph * COVER;

function rectBox(c: Pt, w: number, h: number, rotation: number): Box {
  const a = (rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(a));
  const sin = Math.abs(Math.sin(a));
  const hw = (w * cos + h * sin) / 2;
  const hh = (w * sin + h * cos) / 2;
  return { x0: c.x - hw, y0: c.y - hh, x1: c.x + hw, y1: c.y + hh };
}

const union = (a: Box, b: Box): Box => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
const shift = (b: Box, d: Pt): Box => ({ x0: b.x0 + d.x, y0: b.y0 + d.y, x1: b.x1 + d.x, y1: b.y1 + d.y });
const center = (b: Box): Pt => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 });
const width = (b: Box) => b.x1 - b.x0;
const height = (b: Box) => b.y1 - b.y0;
const gapBetween = (a: Box, b: Box) => Math.max(b.x0 - a.x1, a.x0 - b.x1, b.y0 - a.y1, a.y0 - b.y1);

/** Keeps a centered span's distance from each edge of its parent, scaled by k, as the parent changes size. */
function stretch(c: number, size: number, from: number, to: number, k: number) {
  const before = c - size / 2 + from / 2;
  const after = from / 2 - (c + size / 2);
  const next = Math.max(1, to - (before + after) * k);
  return { c: -to / 2 + before * k + next / 2, size: next };
}

const scaleMark = (m: Mark, k: number): Mark => ({
  ...m,
  x: m.x * k,
  y: m.y * k,
  w: m.w * k,
  h: m.h * k,
  size: m.size * k,
  spread: m.spread * k,
  border: m.border * k,
});

/* ------------------------------------------------------------------------- */

type Piece = {
  sheet: number;
  /** Set for a mark printed straight onto the ground */
  mark?: number;
  c: Pt;
  w: number;
  h: number;
  rotation: number;
  box: Box;
  /** Type size, for marks that are text */
  type?: number;
  /** Plain paper that can turn on its side when the layout turns */
  turnable: boolean;
  /** The smallest type on it, if any */
  small?: number;
};

type Cluster = { members: number[]; box: Box; sheets: number };

/** Where a piece lands, in arrangement space (design px, centered), and how it turned. */
type Spot = { c: Pt; turned: boolean; s: number };

function pieces(screen: Screen, ground: boolean[], buried: boolean[], wraps: Wraps): Piece[] {
  const out: Piece[] = [];
  screen.sheets.forEach((s, i) => {
    if (s.hidden || buried[i]) return;
    if (!ground[i]) {
      const hasText = s.marks.some((m) => m.type === 'text' && !m.hidden);
      const turnable = !hasText && !s.outline && Math.abs(s.w / s.h - 1) > 0.15;
      const sizes = s.marks.filter((m) => m.type === 'text' && !m.hidden && m.text.trim()).map((m) => m.size);
      out.push({ sheet: i, c: { x: s.x, y: s.y }, w: s.w, h: s.h, rotation: s.rotation, box: rectBox(s, s.w, s.h, s.rotation), turnable, small: sizes.length ? Math.min(...sizes) : undefined });
      return;
    }
    s.marks.forEach((m, j) => {
      if (m.hidden || (m.type === 'shape' && covers(m.w, m.h, m.rotation, s.w, s.h))) return;
      const c = toParent({ x: m.x, y: m.y }, s);
      const { w, h } = markSize(retext(m, wraps.get(keyOf(i, j)) ?? m.text));
      const rotation = s.rotation + m.rotation;
      out.push({ sheet: i, mark: j, c, w, h, rotation, box: rectBox(c, w, h, rotation), type: m.type === 'text' ? m.size : undefined, turnable: false, small: m.type === 'text' ? m.size : undefined });
    });
  });
  return out;
}

function cluster(ps: Piece[], short: number): Cluster[] {
  const parent = ps.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let a = 0; a < ps.length; a++) {
    for (let b = a + 1; b < ps.length; b++) {
      const A = ps[a];
      const B = ps[b];
      const reach = A.type && B.type ? LEADING_GAP * Math.min(A.type, B.type) : A.type || B.type ? 0 : TOUCH * short;
      if (gapBetween(A.box, B.box) < reach) parent[find(a)] = find(b);
    }
  }
  const groups = new Map<number, number[]>();
  ps.forEach((_, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), i]));
  return [...groups.values()].map((members) => ({
    members,
    box: members.map((i) => ps[i].box).reduce(union),
    sheets: members.filter((i) => ps[i].mark === undefined).length,
  }));
}

/** Whether some of a cluster's sheets lie over one another, rather than only side by side. */
function layered(ps: Piece[], c: Cluster): boolean {
  const sheets = c.members.filter((i) => ps[i].mark === undefined).map((i) => ps[i].box);
  return sheets.some((a, n) =>
    sheets.slice(n + 1).some((b) => {
      const ow = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const oh = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      return ow > 0 && oh > 0 && ow * oh >= LAYERED * Math.min(width(a) * height(a), width(b) * height(b));
    }),
  );
}

/** Where a cluster is pinned: a corner, or one edge (the other axis null, so it keeps its place along that edge). */
type Pin = { x: number | null; y: number | null };

/** The corner a small cluster is tucked into, or the one edge it hangs from, if any. */
function pinOf(c: Cluster, W: number, H: number, hang: boolean): Pin | null {
  const e = PIN_EDGE * Math.min(W, H);
  const x = c.box.x0 <= e ? 0 : c.box.x1 >= W - e ? W : null;
  const y = c.box.y0 <= e ? 0 : c.box.y1 >= H - e ? H : null;
  if ((width(c.box) * height(c.box)) / (W * H) <= PIN_AREA && x !== null && y !== null) return { x, y };
  if (!hang) return null;
  // Hung from one edge: touches it, keeps well clear of the opposite one
  // Reach is measured from the edge, so paper running on past it (a ribbon tucked over the top) doesn't count
  const hangsY = y !== null && (y ? H - c.box.y0 : c.box.y1) <= HANG_REACH * H && !(c.box.y0 <= e && c.box.y1 >= H - e);
  const hangsX = x !== null && (x ? W - c.box.x0 : c.box.x1) <= HANG_REACH * W && !(c.box.x0 <= e && c.box.x1 >= W - e);
  if (hangsY && !hangsX) return { x: null, y };
  if (hangsX && !hangsY) return { x, y: null };
  return null;
}

/**
 * Arranges the clusters, as designed or turned. Returns each piece's spot
 * relative to the arrangement's center, and the arrangement's size.
 */
function arrange(ps: Piece[], clusters: Cluster[], designed: Box[], turn: false | Exclude<Reflow['turn'], 'keep'>, short: number, boost: number[] = []) {
  const whole = clusters.map((c) => c.box).reduce(union);
  const mid = center(whole);
  const spots = new Map<number, Spot>();
  const placed: { offset: Pt; local: Box; members: { i: number; o: Pt; turned: boolean; s: number }[] }[] = [];

  for (const [ci, c] of clusters.entries()) {
    const b = boost[ci] ?? 1;
    const cc = center(c.box);
    // A collage turns as a whole; a lone sheet, a block of type or a plain row of paper just moves
    const mirror = c.sheets >= 2 && (turn === 'turn' || (turn === 'auto' && layered(ps, c)));
    let local: Box | null = null;
    const members = c.members.map((i) => {
      const p = ps[i];
      const d = { x: (p.c.x - cc.x) * b, y: (p.c.y - cc.y) * b };
      const o = mirror ? { x: d.y, y: d.x } : d;
      const turned = mirror && p.turnable;
      const box = p.mark === undefined
        ? rectBox(o, (turned ? p.h : p.w) * b, (turned ? p.w : p.h) * b, mirror ? -p.rotation : p.rotation)
        : { x0: o.x + (p.box.x0 - p.c.x) * b, y0: o.y + (p.box.y0 - p.c.y) * b, x1: o.x + (p.box.x1 - p.c.x) * b, y1: o.y + (p.box.y1 - p.c.y) * b };
      local = local ? union(local, box) : box;
      return { i, o, turned: mirror, s: b };
    });
    placed.push({ offset: { x: cc.x - mid.x, y: cc.y - mid.y }, local: local!, members });
  }

  const lo = (b: Box, k: 'x' | 'y') => (k === 'x' ? b.x0 : b.y0);
  const hi = (b: Box, k: 'x' | 'y') => (k === 'x' ? b.x1 : b.y1);
  const centers = placed.map((p) => p.offset);
  const spread = (k: 'x' | 'y') => Math.max(...centers.map((c) => c[k])) - Math.min(...centers.map((c) => c[k]));
  const was: 'x' | 'y' = spread('y') >= spread('x') ? 'y' : 'x';
  const order = placed.map((p, i) => ({ p, box: designed[i] })).sort((a, b) => a.p.offset[was] - b.p.offset[was]);
  /** The space the design left between two clusters along an axis */
  const gapOf = (a: Box, b: Box, k: 'x' | 'y') => Math.max(TOUCH * short, lo(b, k) - hi(a, k));

  if (!turn) {
    // Type that was broken again may have grown: push what follows along, keeping the design's gaps
    order.forEach(({ p, box }, n) => {
      const cross: 'x' | 'y' = was === 'y' ? 'x' : 'y';
      for (const prev of order.slice(0, n)) {
        const A = shift(prev.p.local, prev.p.offset);
        const B = shift(p.local, p.offset);
        if (lo(A, cross) >= hi(B, cross) || lo(B, cross) >= hi(A, cross)) continue;
        const need = hi(A, was) + gapOf(prev.box, box, was) - lo(B, was);
        if (need > 0) p.offset = { ...p.offset, [was]: p.offset[was] + need };
      }
    });
  } else if (placed.length > 1) {
    // Clusters that ran down the page now run across it, or the other way round
    const now: 'x' | 'y' = was === 'y' ? 'x' : 'y';
    let cursor = 0;
    order.forEach(({ p, box }, n) => {
      const gap = n === 0 ? 0 : gapOf(order[n - 1].box, box, was);
      const along = cursor + gap - lo(p.local, now);
      cursor = along + hi(p.local, now);
      // What was off to the side along the old cross axis stays off to the side
      p.offset = now === 'x' ? { x: along, y: p.offset.x } : { x: p.offset.y, y: along };
    });
  }

  const box = placed.map((p) => shift(p.local, p.offset)).reduce(union);
  const c = center(box);
  for (const p of placed) {
    for (const m of p.members) spots.set(m.i, { c: { x: p.offset.x + m.o.x - c.x, y: p.offset.y + m.o.y - c.y }, turned: m.turned, s: m.s });
  }
  // Where the work sat on the design artboard, so a layout kept as designed can keep its lean
  return { spots, w: width(box), h: height(box), drift: { x: mid.x + c.x, y: mid.y + c.y } };
}

/* ------------------------------------------------------------------------- */

/** Line breaks chosen for type on the ground, by "sheet:mark". */
type Wraps = Map<string, string>;
const keyOf = (sheet: number, mark: number) => `${sheet}:${mark}`;

/** Breaks a text mark's words into n lines, as evenly wide as they can be. */
function balance(m: Mark, n: number): string {
  const words = m.text.split(/\s+/).filter(Boolean);
  const skip = (a: number) => words.slice(0, a).join('').length;
  const wide = (a: number, b: number) => markSize(retext(m, words.slice(a, b).join(' '), skip(a))).w;
  // cost[j][i]: the widest line when the first i words make j lines
  const cost = Array.from({ length: n + 1 }, () => new Array<number>(words.length + 1).fill(Infinity));
  const cut = Array.from({ length: n + 1 }, () => new Array<number>(words.length + 1).fill(0));
  cost[0][0] = 0;
  for (let j = 1; j <= n; j++) {
    for (let i = j; i <= words.length; i++) {
      for (let a = j - 1; a < i; a++) {
        const c = Math.max(cost[j - 1][a], wide(a, i));
        if (c < cost[j][i]) {
          cost[j][i] = c;
          cut[j][i] = a;
        }
      }
    }
  }
  const lines: string[] = [];
  for (let j = n, i = words.length; j > 0; i = cut[j][i], j--) lines.unshift(words.slice(cut[j][i], i).join(' '));
  return lines.join('\n');
}

/**
 * The screen as it would lay out on a W × H device whose real screen is
 * `viewport` CSS px wide. The design size returns it unchanged.
 */
export function adaptScreen(screen: Screen, W: number, H: number, viewport = W): Screen {
  const { width: W0, height: H0 } = screen;
  if (W === W0 && H === H0) return screen;
  const opts: Reflow = { ...REFLOW, ...screen.reflow };
  const short0 = Math.min(W0, H0);
  const fit = Math.min(W / W0, H / H0);
  const ground = screen.sheets.map((s) => covers(s.w, s.h, s.rotation, W0, H0));
  // Sheets are listed back to front: anything loose behind solid ground is out of sight
  const buried = screen.sheets.map((_, i) => !ground[i] && screen.sheets.some((g, j) => j > i && ground[j] && !g.hidden && g.opacity >= 1));
  const flips = W0 !== H0 && W !== H && W0 > H0 !== W > H;
  // A frame pressed or cut into the ground marks the room the work lives in. Frames keep their
  // distance from each edge (scaled by fit), so the room on the device is the device less that margin.
  const margin = { x: 0, y: 0 };
  screen.sheets.forEach((s, i) => {
    if (!ground[i] || s.hidden) return;
    for (const m of s.marks) {
      if (m.hidden || m.type !== 'shape' || !covers(m.w, m.h, m.rotation, s.w, s.h)) continue;
      const c = toParent({ x: m.x, y: m.y }, s);
      margin.x = Math.max(margin.x, Math.min(c.x - m.w / 2, W0 - c.x - m.w / 2));
      margin.y = Math.max(margin.y, Math.min(c.y - m.h / 2, H0 - c.y - m.h / 2));
    }
  });
  const roomW0 = W - 2 * margin.x * fit;
  const roomH0 = H - 2 * margin.y * fit;

  /** One full layout pass for a given set of line breaks. */
  const plan = (wraps: Wraps) => {
    const ps = pieces(screen, ground, buried, wraps);
    // Same pieces, same order, with the design's own line breaks
    const base = wraps.size ? pieces(screen, ground, buried, new Map()) : ps;
    // Who belongs with whom is read from the design, never from type that was broken again
    const all = cluster(base, short0).map((c) => ({ ...c, box: c.members.map((i) => ps[i].box).reduce(union) }));
    const pins = new Map<Cluster, Pin>();
    for (const c of all) {
      const pin = pinOf(c, W0, H0, opts.hang);
      if (pin) pins.set(c, pin);
    }
    // Something has to stay in the middle, unless the work simply hangs (ribbons and nothing else)
    if (pins.size === all.length && ![...pins.values()].some((p) => (p.x === null) !== (p.y === null))) pins.clear();
    const flow = all.filter((c) => !pins.has(c));
    // How far in from each edge what hangs from it reaches, in design px; on the device it's that times the scale
    const hung0 = { t: 0, b: 0, l: 0, r: 0 };
    for (const [c, pin] of pins) {
      if (pin.x !== null && pin.y !== null) continue;
      if (pin.y === 0) hung0.t = Math.max(hung0.t, c.box.y1);
      if (pin.y === H0) hung0.b = Math.max(hung0.b, H0 - c.box.y0);
      if (pin.x === 0) hung0.l = Math.max(hung0.l, c.box.x1);
      if (pin.x === W0) hung0.r = Math.max(hung0.r, W0 - c.box.x0);
    }
    const hangs = Object.values(hung0).some((v) => v > 0);
    // What hangs from the top or bottom still fits across the device with the margins it was drawn
    // with (and what hangs from a side, down it): the largest scale each hung cluster allows
    let acrossK = Infinity;
    for (const [c, pin] of pins) {
      if (pin.x === null && pin.y !== null) acrossK = Math.min(acrossK, (W - 2 * Math.max(0, Math.min(c.box.x0, W0 - c.box.x1))) / width(c.box));
      if (pin.y === null && pin.x !== null) acrossK = Math.min(acrossK, (H - 2 * Math.max(0, Math.min(c.box.y0, H0 - c.box.y1))) / height(c.box));
    }
    // Set once the scale is known
    let hung = { t: 0, b: 0, l: 0, r: 0 };
    let roomW = roomW0;
    let roomH = roomH0;
    let mid = { x: W / 2, y: H / 2 };

    // Where each piece goes on the device, and at what scale
    const at = new Map<number, Spot>();
    let k = fit;
    /** Which side of the device stops the work growing */
    let limit: 'w' | 'h' | null = null;

    if (flow.length) {
      // Presence is read from the design as drawn, never from type that was broken again
      const designed = flow.map((c) => c.members.map((i) => base[i].box).reduce(union));
      // What hangs from an edge counts toward how much of the screen the work covers
      const whole = [...designed, ...(hangs ? [...pins.keys()].map((c) => c.box) : [])].reduce(union);
      const clipped = { x0: Math.max(0, whole.x0), y0: Math.max(0, whole.y0), x1: Math.min(W0, whole.x1), y1: Math.min(H0, whole.y1) };
      const share = Math.max(PRESENCE_MIN, (width(clipped) * height(clipped)) / (W0 * H0));
      const grow = Math.max(W / W0, H / H0);
      // What hangs from an edge grows with the work, so the room it leaves shrinks as the work grows
      const fits = (a: { w: number; h: number }) => ({
        w: (FILL * roomW0) / (a.w + FILL * (hung0.l + hung0.r)),
        h: (FILL * roomH0) / (a.h + FILL * (hung0.t + hung0.b)),
        area: Math.min(grow, Math.sqrt((share * W * H) / (a.w * a.h))),
      });
      const scaleFor = (a: { w: number; h: number }) => {
        const f = fits(a);
        return Math.min(f.w, f.h, f.area, acrossK);
      };

      const asDesigned = arrange(ps, flow, designed, false, short0);
      const turned = flips && opts.turn !== 'keep' ? arrange(ps, flow, designed, opts.turn, short0) : null;
      const useTurn = !!turned && scaleFor(turned) > scaleFor(asDesigned) * TURN_GAIN;
      let pick = useTurn ? turned! : asDesigned;
      const f = fits(pick);
      limit = f.w < Math.min(f.h, f.area) * 0.9 ? 'w' : f.h < Math.min(f.w, f.area) * 0.9 ? 'h' : null;
      k = scaleFor(pick) * opts.size;
      hung = { t: hung0.t * k, b: hung0.b * k, l: hung0.l * k, r: hung0.r * k };
      roomW = roomW0 - hung.l - hung.r;
      roomH = roomH0 - hung.t - hung.b;
      mid = { x: (W + hung.l - hung.r) / 2, y: (H + hung.t - hung.b) / 2 };

      // The main group sets the scale; any other group too small to read grows on its own
      const legible = (LEGIBLE * W) / viewport;
      const main = flow.reduce((a, c) => (width(c.box) * height(c.box) > width(a.box) * height(a.box) ? c : a));
      const boost = flow.map((c) => {
        const small = Math.min(...c.members.map((i) => ps[i].small ?? Infinity));
        // Only loose paper, like a slip or a card; type on the ground keeps its place in the design's scale
        if (c === main || c.sheets < c.members.length || !Number.isFinite(small)) return 1;
        const room = Math.min((SIDE_FILL * roomW) / (width(c.box) * k), (SIDE_FILL * roomH) / (height(c.box) * k));
        return Math.max(1, Math.min(legible / (small * k), room));
      });
      if (boost.some((b) => b > 1)) {
        const grown = arrange(ps, flow, designed, useTurn && opts.turn !== 'keep' ? opts.turn : false, short0, boost);
        // Only while there's room: the main group never shrinks to make way
        if (Math.min((FILL * roomW) / grown.w, (FILL * roomH) / grown.h) >= k) pick = grown;
      }

      // As designed, keep the work's lean off-center, as far as the device allows
      const room = { x: Math.max(0, (W - hung.l - hung.r - pick.w * k) / 2), y: Math.max(0, (H - hung.t - hung.b - pick.h * k) / 2) };
      const lean = {
        x: Math.max(-room.x, Math.min(room.x, (pick.drift.x - W0 / 2) * k)),
        y: Math.max(-room.y, Math.min(room.y, (pick.drift.y - H0 / 2) * k)),
      };
      if (useTurn) lean.x = lean.y = 0;
      pick.spots.forEach((s, i) => at.set(i, { c: { x: mid.x + lean.x + s.c.x * k, y: mid.y + lean.y + s.c.y * k }, turned: s.turned, s: s.s }));
    }

    for (const [c, pin] of pins) {
      // The same corner, or the same edge, on the device; along a hung edge it keeps its place about the middle
      const place = (v: number, at: number | null, size0: number, size: number) => (at === null ? size / 2 + (v - size0 / 2) * k : (at ? size : 0) + (v - at) * k);
      for (const i of c.members) {
        const p = ps[i];
        at.set(i, { c: { x: place(p.c.x, pin.x, W0, W), y: place(p.c.y, pin.y, H0, H) }, turned: false, s: 1 });
      }
    }
    const pinned = new Set([...pins.keys()].flatMap((c) => c.members));
    return { ps, at, k, limit, pinned };
  };

  /**
   * When a block of type on the ground is what stops the work growing, break
   * it again: more lines when the device is narrow, fewer when it is short.
   * Kept only while each new break lets the work grow noticeably.
   */
  const rewrap = (p: ReturnType<typeof plan>, wraps: Wraps): Wraps | null => {
    if (!p.limit) return null;
    const type = p.ps
      .map((q, i) => ({ q, i }))
      .filter(({ q, i }) => q.mark !== undefined && q.type && !p.pinned.has(i))
      .map(({ q }) => {
        const m = screen.sheets[q.sheet].marks[q.mark!];
        const text = wraps.get(keyOf(q.sheet, q.mark!)) ?? m.text;
        return { q, m, lines: text.split('\n').length, words: m.text.split(/\s+/).filter(Boolean).length };
      });
    const narrow = p.limit === 'w';
    const pickable = type.filter((t) => (narrow ? (t.lines + 1) * WORDS_PER_LINE <= t.words : t.lines > 1));
    if (!pickable.length) return null;
    const t = pickable.reduce((a, b) => ((narrow ? b.q.w > a.q.w : b.q.h > a.q.h) ? b : a));
    return new Map(wraps).set(keyOf(t.q.sheet, t.q.mark!), balance(t.m, t.lines + (narrow ? 1 : -1)));
  };

  let wraps: Wraps = new Map();
  let best = plan(wraps);
  for (let n = 0; opts.rewrap && n < 4; n++) {
    const next = rewrap(best, wraps);
    if (!next) break;
    const tried = plan(next);
    if (tried.k < best.k * 1.05) break;
    wraps = next;
    best = tried;
  }
  const { ps, at, k } = best;

  // Anything left out (hidden things) keeps its place relative to the middle
  const fallback = (p: Pt): Pt => ({ x: W / 2 + (p.x - W0 / 2) * fit, y: H / 2 + (p.y - H0 / 2) * fit });
  const spotOf = (sheet: number, mark?: number) => {
    const i = ps.findIndex((p) => p.sheet === sheet && p.mark === mark);
    return i < 0 ? undefined : at.get(i);
  };

  const sheets = screen.sheets.map((s, i): Sheet => {
    if (!ground[i]) {
      const spot = spotOf(i);
      const c = spot?.c ?? fallback(s);
      const kk = spot ? k * spot.s : fit;
      const turn = !!spot?.turned && ps.find((p) => p.sheet === i && p.mark === undefined)!.turnable;
      return {
        ...s,
        x: c.x,
        y: c.y,
        w: (turn ? s.h : s.w) * kk,
        h: (turn ? s.w : s.h) * kk,
        rotation: spot?.turned ? -s.rotation : s.rotation,
        radius: s.radius * kk,
        rough: s.rough * kk,
        marks: s.marks.map((m) => {
          const scaled = scaleMark(m, kk);
          if (!turn) return scaled;
          // The paper turned: its cutouts follow, but each keeps its own shape and keeps type upright
          const frame = m.type === 'shape' && covers(m.w, m.h, m.rotation, s.w, s.h);
          return { ...scaled, x: m.y * kk, y: m.x * kk, rotation: m.type === 'text' ? m.rotation : -m.rotation, ...(frame && { w: m.h * kk, h: m.w * kk }) };
        }),
      };
    }

    // Ground: stretch to the new edges, then set each loose mark where the layout put it
    const sx = stretch(s.x - W0 / 2, s.w, W0, W, fit);
    const sy = stretch(s.y - H0 / 2, s.h, H0, H, fit);
    const frame = { x: W / 2 + sx.c, y: H / 2 + sy.c, rotation: s.rotation };
    return {
      ...s,
      ...frame,
      w: sx.size,
      h: sy.size,
      radius: s.radius * fit,
      rough: s.rough * fit,
      marks: s.marks.map((m, j) => {
        if (m.type === 'shape' && covers(m.w, m.h, m.rotation, s.w, s.h)) {
          const mx = stretch(m.x, m.w, s.w, sx.size, fit);
          const my = stretch(m.y, m.h, s.h, sy.size, fit);
          return { ...scaleMark(m, fit), x: mx.c, y: my.c, w: mx.size, h: my.size };
        }
        const spot = spotOf(i, j);
        const p = toLocal(spot?.c ?? fallback(toParent({ x: m.x, y: m.y }, s)), frame);
        return { ...retext(scaleMark(m, spot ? k * spot.s : fit), wraps.get(keyOf(i, j)) ?? m.text), x: p.x, y: p.y };
      }),
    };
  });

  return { ...screen, width: W, height: H, sheets };
}
