import type { CustomShape } from './model';
import { stretchTo, type Bands } from './stretch';

/**
 * Cutout shapes. Each path is drawn in its own viewBox (vw × vh from ox, oy)
 * and scaled to the mark's width and height at render time.
 *
 * - Basic shapes live below, in a 100×100 box.
 * - The ornament and frame library lives in public/cutout/library.json,
 *   extracted from two Figma community files (doilies traced from scans
 *   and photos with potrace) and loaded once on open.
 * - "Import SVG" in the editor stores further shapes on the document.
 */
export type ShapeDef = {
  id: string;
  label: string;
  d: string;
  vw: number;
  vh: number;
  ox?: number;
  oy?: number;
  cat?: string;
  /** Frames come from numbered sheets in the source file */
  set?: number;
  evenodd?: boolean;
  /** Frames that lengthen along their straight rules instead of scaling (see stretch.ts) */
  stretch?: Bands;
  /** See-through parts (tulle, sheer linen), drawn under `d` at partial opacity */
  tones?: Tone[];
};

/** A region of a shape that's only partly there, like the mesh at a lace doily's center. */
export type Tone = { d: string; opacity: number };

export const CATEGORIES: { id: string; label: string }[] = [
  { id: 'basic', label: 'Basic' },
  { id: 'frames', label: 'Frames' },
  { id: 'fleuron', label: 'Fleurons' },
  { id: 'centered', label: 'Centered' },
  { id: 'side', label: 'Sides' },
  { id: 'corner', label: 'Corners' },
  { id: 'doily', label: 'Doilies' },
  { id: 'custom', label: 'Imported' },
];

export const CREDITS = 'Ornaments: Streamline (streamlinehq.com) · Frames: Nabeel Ahmed';

const fmt = (n: number) => Math.round(n * 100) / 100;

/** Closed path sampled from a polar radius function r(θ) ∈ [0, 1]. */
function polar(r: (t: number) => number, steps = 180) {
  let d = '';
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * Math.PI * 2 - Math.PI / 2;
    const rr = r(t) * 50;
    d += `${i ? 'L' : 'M'}${fmt(50 + Math.cos(t) * rr)} ${fmt(50 + Math.sin(t) * rr)}`;
  }
  return d + 'Z';
}

function star(points: number, inner: number) {
  let d = '';
  for (let i = 0; i < points * 2; i++) {
    const t = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const r = (i % 2 ? inner : 1) * 50;
    d += `${i ? 'L' : 'M'}${fmt(50 + Math.cos(t) * r)} ${fmt(50 + Math.sin(t) * r)}`;
  }
  return d + 'Z';
}

/** Circle edged with n outward bumps, like a pinking-sheared rosette. */
function scallop(n: number) {
  const R = 44;
  const pts = Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2 - Math.PI / 2;
    return [50 + Math.cos(t) * R, 50 + Math.sin(t) * R];
  });
  const chord = 2 * R * Math.sin(Math.PI / n);
  const r = fmt(chord / 2 + 0.4);
  let d = `M${fmt(pts[0][0])} ${fmt(pts[0][1])}`;
  for (let i = 1; i <= n; i++) {
    const [x, y] = pts[i % n];
    d += `A${r} ${r} 0 0 1 ${fmt(x)} ${fmt(y)}`;
  }
  return d + 'Z';
}

export const SHAPES: ShapeDef[] = [
  { label: 'Circle', d: 'M50 0A50 50 0 1 1 50 100A50 50 0 1 1 50 0Z' },
  { label: 'Square', d: 'M0 0H100V100H0Z' },
  { label: 'Rounded', d: 'M18 0H82A18 18 0 0 1 100 18V82A18 18 0 0 1 82 100H18A18 18 0 0 1 0 82V18A18 18 0 0 1 18 0Z' },
  { label: 'Arch', d: 'M0 100V50A50 50 0 0 1 100 50V100Z' },
  { label: 'Gothic', d: 'M0 100V52A75 75 0 0 1 50 0A75 75 0 0 1 100 52V100Z' },
  { label: 'Frame', d: 'M15 0H85A15 15 0 0 0 100 15V85A15 15 0 0 0 85 100H15A15 15 0 0 0 0 85V15A15 15 0 0 0 15 0Z' },
  { label: 'Half', d: 'M0 100A50 100 0 0 1 100 100Z' },
  { label: 'Diamond', d: 'M50 0L100 50L50 100L0 50Z' },
  { label: 'Triangle', d: 'M50 0L100 100H0Z' },
  { label: 'Leaf', d: 'M50 0A62 62 0 0 1 50 100A62 62 0 0 1 50 0Z' },
  { label: 'Drop', d: 'M50 0C62 22 92 48 92 66A42 34 0 0 1 8 66C8 48 38 22 50 0Z' },
  { label: 'Heart', d: 'M50 96C20 74 0 54 0 30A26 26 0 0 1 50 18A26 26 0 0 1 100 30C100 54 80 74 50 96Z' },
  { label: 'Crescent', d: 'M62 2A49 49 0 1 0 62 98A40 40 0 1 1 62 2Z' },
  { label: 'Keyhole', d: 'M50 4A22 22 0 0 1 63 44L76 96H24L37 44A22 22 0 0 1 50 4Z' },
  { label: 'Sparkle', d: 'M50 0C54 38 62 46 100 50C62 54 54 62 50 100C46 62 38 54 0 50C38 46 46 38 50 0Z' },
  { label: 'Star', d: star(5, 0.45) },
  { label: 'Burst', d: star(16, 0.78) },
  { label: 'Scallop', d: scallop(14) },
  { label: 'Quatrefoil', d: polar((t) => 0.62 + 0.38 * Math.abs(Math.cos(2 * t)) ** 0.7) },
  { label: 'Flower', d: polar((t) => 0.55 + 0.45 * Math.abs(Math.cos(3 * t)) ** 0.8) },
  { label: 'Blob', d: polar((t) => 0.82 + 0.1 * Math.sin(3 * t + 1) + 0.06 * Math.cos(5 * t)) },
].map((s) => ({ ...s, id: s.label.toLowerCase(), vw: 100, vh: 100, cat: 'basic' }));

let library: ShapeDef[] = [];
const libraryById = new Map<string, ShapeDef>();
let loading: Promise<void> | null = null;

/** Fetches the ornament and frame library once; later calls share the same request. */
export function loadLibrary(): Promise<void> {
  loading ??= fetch('/cutout/library.json')
    .then((r) => (r.ok ? r.json() : []))
    .then((list: ShapeDef[]) => {
      library = list;
      list.forEach((s) => libraryById.set(s.id, s));
    })
    .catch(() => {});
  return loading;
}

export const libraryShapes = () => library;

/** Makes a few library shapes drawable without fetching the whole library (the home page carries its own). */
export function registerShapes(list: ShapeDef[]) {
  list.forEach((s) => libraryById.has(s.id) || libraryById.set(s.id, s));
}

export function findShape(id: string, custom: CustomShape[]): ShapeDef {
  return SHAPES.find((s) => s.id === id) ?? libraryById.get(id) ?? custom.find((s) => s.id === id) ?? SHAPES[0];
}

/** The shape as drawn in a w×h box. */
export const shapeAt = (id: string, custom: CustomShape[], w: number, h: number) => stretchTo(findShape(id, custom), w, h);

/**
 * Pulls the paths out of an SVG file and joins them into one cutout. Group
 * transforms are ignored, so flatten the artwork before exporting it.
 */
export function parseSvgShape(source: string, label: string): CustomShape | null {
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
  const svg = doc.querySelector('svg');
  if (!svg) return null;
  const parts: string[] = [];
  svg.querySelectorAll('path').forEach((p) => {
    const d = p.getAttribute('d');
    if (d) parts.push(d);
  });
  svg.querySelectorAll('polygon, polyline').forEach((p) => {
    const n = (p.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(Number);
    let d = '';
    for (let i = 0; i + 1 < n.length; i += 2) d += `${i ? 'L' : 'M'}${n[i]} ${n[i + 1]}`;
    if (d) parts.push(d + 'Z');
  });
  svg.querySelectorAll('circle').forEach((c) => {
    const cx = +(c.getAttribute('cx') ?? 0);
    const cy = +(c.getAttribute('cy') ?? 0);
    const r = +(c.getAttribute('r') ?? 0);
    parts.push(`M${cx - r} ${cy}A${r} ${r} 0 1 0 ${cx + r} ${cy}A${r} ${r} 0 1 0 ${cx - r} ${cy}Z`);
  });
  if (!parts.length) return null;
  const vb = svg.getAttribute('viewBox')?.split(/[\s,]+/).map(Number);
  return {
    id: 'svg-' + Math.random().toString(36).slice(2, 8),
    label,
    d: parts.join(' '),
    vw: vb?.[2] || parseFloat(svg.getAttribute('width') ?? '') || 100,
    vh: vb?.[3] || parseFloat(svg.getAttribute('height') ?? '') || 100,
    ox: vb?.[0] ?? 0,
    oy: vb?.[1] ?? 0,
  };
}
