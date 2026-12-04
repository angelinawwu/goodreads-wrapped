/**
 * Light and shade drawn from a paper's own colour, so a pressed or bevelled
 * edge reads as that paper in a different light rather than a grey veil.
 * Channels are 0–1 sRGB.
 */

export type Rgb = [number, number, number];

const FALLBACK: Rgb = [0.85, 0.8, 0.7];
/** Low, warm late-afternoon light */
const SUN: Rgb = [1, 0.95, 0.85];
/** Shade picks up a cool dusk from the room */
const DUSK: Rgb = [0.22, 0.17, 0.3];

export function parseColor(c: string): Rgb {
  const hex = c.trim().replace(/^#/, '');
  const full = hex.length === 3 || hex.length === 4 ? [...hex.slice(0, 3)].map((x) => x + x).join('') : hex.slice(0, 6);
  if (!/^[0-9a-f]{6}$/i.test(full)) return FALLBACK;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255) as Rgb;
}

const mix = (a: Rgb, b: Rgb, t: number) => a.map((v, i) => v + (b[i] - v) * t) as Rgb;
const lum = (c: Rgb) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const scale = (c: Rgb, k: number) => c.map((v) => Math.min(1, v * k)) as Rgb;

export const toHex = (c: Rgb) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');

export type PaperTints = {
  /** Multiplied over the paper: its own hue, deepened and cooled */
  shade: Rgb;
  /** Screened over the paper: its own hue, lifted and warmed */
  light: Rgb;
  /** The fibre core showing on a cut wall: paler and less dyed than the face */
  core: string;
  /** Burnished floor of a pressed mark */
  floor: Rgb;
};

const cache = new Map<string, PaperTints>();

export function paperTints(color: string): PaperTints {
  const hit = cache.get(color);
  if (hit) return hit;
  const c = parseColor(color);
  const l = lum(c);
  // Squaring the paper deepens it along its own hue; light stock needs a firmer push to show shade at all
  let shade = mix(c.map((v) => v * v) as Rgb, DUSK, 0.3);
  if (lum(shade) > 0.42) shade = scale(shade, 0.42 / lum(shade));
  // The square root lifts the paper toward a paler tint of itself; dark stock keeps more of its hue so it doesn't go milky
  const light = mix(c.map(Math.sqrt) as Rgb, SUN, l < 0.25 ? 0.35 : 0.55);
  const core = toHex(mix(c.map((v) => Math.pow(v, 0.65)) as Rgb, SUN, 0.38));
  const floor = mix(c, DUSK, 0.25);
  const out = { shade, light, core, floor };
  cache.set(color, out);
  return out;
}
