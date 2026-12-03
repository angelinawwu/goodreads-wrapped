import type { ShapeDef } from './shapes';

/**
 * Nine-slice for vector frames. A frame's `stretch` bands (viewBox units)
 * are runs where its cross-section never changes: only straight rules pass
 * through. Resizing scales the whole frame uniformly, then lengthens it
 * along those runs, so corners and ornaments keep their proportions.
 */
export type Bands = { x?: [number, number][]; y?: [number, number][] };

type Seg = { c: 'M' | 'L' | 'C' | 'Z'; p: number[] };

const parsed = new Map<string, Seg[]>();

/** Path data as absolute M/L/C/Z segments (the library uses no arcs or quadratics). */
function parse(d: string): Seg[] {
  const hit = parsed.get(d);
  if (hit) return hit;
  const segs: Seg[] = [];
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? [];
  let i = 0;
  let cmd = '';
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let px = 0; // last cubic control point, for S
  let py = 0;
  const num = () => parseFloat(tokens[i++]);
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++];
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    switch (cmd.toUpperCase()) {
      case 'M':
        x = sx = ox + num();
        y = sy = oy + num();
        segs.push({ c: 'M', p: [x, y] });
        cmd = rel ? 'l' : 'L'; // further pairs are implicit lines
        break;
      case 'L':
        x = ox + num();
        y = oy + num();
        segs.push({ c: 'L', p: [x, y] });
        break;
      case 'H':
        x = ox + num();
        segs.push({ c: 'L', p: [x, y] });
        break;
      case 'V':
        y = oy + num();
        segs.push({ c: 'L', p: [x, y] });
        break;
      case 'C': {
        const p = [ox + num(), oy + num(), ox + num(), oy + num(), ox + num(), oy + num()];
        segs.push({ c: 'C', p });
        [px, py, x, y] = p.slice(2);
        break;
      }
      case 'S': {
        const last = segs.at(-1)?.c === 'C';
        const p = [last ? 2 * x - px : x, last ? 2 * y - py : y, ox + num(), oy + num(), ox + num(), oy + num()];
        segs.push({ c: 'C', p });
        [px, py, x, y] = p.slice(2);
        break;
      }
      case 'Z':
        segs.push({ c: 'Z', p: [] });
        x = sx;
        y = sy;
        break;
      default:
        throw new Error(`Unsupported path command ${cmd}`);
    }
  }
  if (parsed.size > 64) parsed.clear();
  parsed.set(d, segs);
  return segs;
}

/** Shifts for one axis: each band gets a share of `extra` at its midpoint. */
function cuts(bands: [number, number][], extra: number) {
  const total = bands.reduce((t, [a, b]) => t + b - a, 0);
  let sum = 0;
  return bands.map(([a, b]) => ({ at: (a + b) / 2, shift: (sum += (extra * (b - a)) / total) }));
}

const shiftAt = (cs: { at: number; shift: number }[], v: number) => {
  let s = 0;
  for (const c of cs) if (v > c.at) s = c.shift;
  return s;
};

/**
 * Moves every segment with the cut region its ends sit in, so ornaments move
 * rigidly. A segment whose ends straddle a cut is one of the straight rules;
 * only those get their points pulled apart.
 */
function remap(segs: Seg[], cx: { at: number; shift: number }[], cy: { at: number; shift: number }[]) {
  let d = '';
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  const f = (v: number) => String(Math.round(v * 100) / 100);
  for (const { c, p } of segs) {
    if (c === 'Z') {
      d += 'Z';
      x = sx;
      y = sy;
      continue;
    }
    const ex = p[p.length - 2];
    const ey = p[p.length - 1];
    const ax = shiftAt(cx, x);
    const ay = shiftAt(cy, y);
    const bx = shiftAt(cx, ex);
    const by = shiftAt(cy, ey);
    d += c;
    for (let i = 0; i < p.length; i += 2) {
      const end = i === p.length - 2;
      // Control points follow their segment; the start's region when it stays put, their own when it spans a cut
      const dx = end ? bx : ax === bx ? ax : shiftAt(cx, p[i]);
      const dy = end ? by : ay === by ? ay : shiftAt(cy, p[i + 1]);
      d += (i ? ' ' : '') + f(p[i] + dx) + ' ' + f(p[i + 1] + dy);
    }
    x = ex;
    y = ey;
    if (c === 'M') {
      sx = x;
      sy = y;
    }
  }
  return d;
}

const sized = new Map<string, ShapeDef>();

/** The shape to draw in a w×h box: stretchable frames are rebuilt so they only lengthen along their rules. */
export function stretchTo(def: ShapeDef, w: number, h: number): ShapeDef {
  const bx = def.stretch?.x ?? [];
  const by = def.stretch?.y ?? [];
  if (!bx.length && !by.length) return def;
  const key = `${def.id}|${Math.round(w)}|${Math.round(h)}`;
  const hit = sized.get(key);
  if (hit) return hit;

  // Uniform scale set by the axis that can't stretch (or the tighter one), the rest taken up by the bands
  const k = !bx.length ? w / def.vw : !by.length ? h / def.vh : Math.min(w / def.vw, h / def.vh);
  const room = (bands: [number, number][]) => bands.reduce((t, [a, b]) => t + b - a, 0) * 0.9;
  // Whatever the bands can't absorb falls back to a plain scale on that axis
  const ex = bx.length ? Math.max(w / k - def.vw, -room(bx)) : 0;
  const ey = by.length ? Math.max(h / k - def.vh, -room(by)) : 0;
  let out = def;
  if (Math.abs(ex) > 0.01 || Math.abs(ey) > 0.01) {
    const d = remap(parse(def.d), bx.length ? cuts(bx, ex) : [], by.length ? cuts(by, ey) : []);
    out = { ...def, d, vw: def.vw + ex, vh: def.vh + ey };
  }
  if (sized.size > 96) sized.clear();
  sized.set(key, out);
  return out;
}
