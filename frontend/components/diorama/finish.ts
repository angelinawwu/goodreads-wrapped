import * as THREE from 'three';
import type { Finish, Tone } from './model';

/**
 * The book's finish: one colour grade laid over the whole finished frame, so
 * every screen shares it: cut paper, the blank page, the genre windows, the
 * archetype scenes and page turns alike. It runs last, on what's already been
 * drawn (World.finish copies the screen pane and draws it back through this),
 * like a colourist's grade over an edit.
 *
 * Light: exposure, contrast, fade. Colour: white balance (warmth, tint) and
 * saturation, then a colour for each tonal range (shadows, midtones,
 * highlights: a hue, how much of it, and lighter or darker), split where
 * `balance` says, and `strength` mixing the whole of it over the original.
 */

export const TONES = [
  { id: 'shadows', label: 'Shadows' },
  { id: 'midtones', label: 'Midtones' },
  { id: 'highlights', label: 'Highlights' },
] as const;
export type ToneId = (typeof TONES)[number]['id'];

export const FINISH_SLIDERS = [
  { id: 'exposure', label: 'Exposure', min: -100, max: 100 },
  { id: 'contrast', label: 'Contrast', min: -100, max: 100 },
  { id: 'fade', label: 'Fade', min: 0, max: 100 },
  { id: 'warmth', label: 'Warmth', min: -100, max: 100 },
  { id: 'tint', label: 'Tint', min: -100, max: 100 },
  { id: 'saturation', label: 'Saturation', min: -100, max: 100 },
] as const;

/** Starting points, each a whole finish */
export const FINISH_PRESETS: { id: string; label: string; finish: Finish }[] = [
  {
    id: 'storybook',
    label: 'Storybook',
    finish: { warmth: 10, fade: 10, contrast: -6, shadows: { hue: 222, amount: 22, lum: 0 }, highlights: { hue: 42, amount: 26, lum: 4 } },
  },
  {
    id: 'candle',
    label: 'Candlelit',
    finish: { warmth: 22, saturation: -8, shadows: { hue: 18, amount: 24, lum: -6 }, midtones: { hue: 34, amount: 14, lum: 0 }, highlights: { hue: 46, amount: 30, lum: 0 } },
  },
  {
    id: 'dusk',
    label: 'Teal dusk',
    finish: { contrast: 8, saturation: -10, shadows: { hue: 192, amount: 34, lum: -4 }, highlights: { hue: 32, amount: 28, lum: 0 } },
  },
  {
    id: 'faded',
    label: 'Old print',
    finish: { fade: 26, contrast: -10, saturation: -24, warmth: 14, shadows: { hue: 28, amount: 14, lum: 6 } },
  },
  {
    id: 'moon',
    label: 'Moonlit',
    finish: { exposure: -8, warmth: -16, saturation: -14, shadows: { hue: 228, amount: 32, lum: -4 }, highlights: { hue: 210, amount: 12, lum: 0 } },
  },
];

const v = (f: Finish, k: keyof Omit<Finish, ToneId>) => (f[k] ?? 0) / 100;

/** Nothing set (or no strength): the frame is left as it is */
export function plainFinish(f: Finish | undefined): boolean {
  if (!f || (f.strength ?? 100) <= 0) return true;
  const any = FINISH_SLIDERS.some((s) => f[s.id]) || TONES.some((t) => (f[t.id]?.amount ?? 0) > 0 || (f[t.id]?.lum ?? 0) !== 0);
  return !any;
}

/** Drops what's untouched; undefined when nothing is left */
export function tidyFinish(f: Finish): Finish | undefined {
  const out: Finish = {};
  for (const s of FINISH_SLIDERS) if (f[s.id]) out[s.id] = f[s.id];
  if (f.balance) out.balance = f.balance;
  if (f.strength != null && f.strength !== 100) out.strength = f.strength;
  for (const t of TONES) {
    const tone = f[t.id];
    if (tone && (tone.amount > 0 || tone.lum !== 0)) out[t.id] = tone;
  }
  return Object.keys(out).length ? out : undefined;
}

/** A hue as a colour with no lightness of its own: only which way it pushes */
function hueDir(hue: number): [number, number, number] {
  const h = ((((hue % 360) + 360) % 360) / 60);
  const x = 1 - Math.abs((h % 2) - 1);
  const [r, g, b] = h < 1 ? [1, x, 0] : h < 2 ? [x, 1, 0] : h < 3 ? [0, 1, x] : h < 4 ? [0, x, 1] : h < 5 ? [x, 0, 1] : [1, 0, x];
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [r - l, g - l, b - l];
}

/** A tone as the shader takes it: its push (rgb) and lift (a) */
function toneVec(t: Tone | undefined, out: THREE.Vector4) {
  if (!t) return out.set(0, 0, 0, 0);
  const [r, g, b] = hueDir(t.hue);
  const k = (Math.max(0, Math.min(100, t.amount)) / 100) * 0.24;
  return out.set(r * k, g * k, b * k, (t.lum / 100) * 0.16);
}

export const FINISH_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

export const FINISH_FRAG = /* glsl */ `
uniform sampler2D src;
// (exposure, contrast, saturation, fade) (warmth, tint, balance, strength)
uniform vec4 fA;
uniform vec4 fB;
// Each tonal range: its push (rgb) and lift (a)
uniform vec4 toneS;
uniform vec4 toneM;
uniform vec4 toneH;
varying vec2 vUv;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
void main() {
  vec3 c0 = texture2D(src, vUv).rgb;
  vec3 c = c0 * exp2(fA.x);
  // White balance: warmth trades blue for red, tint trades green for magenta
  c *= vec3(1.0 + 0.1 * fB.x + 0.035 * fB.y, 1.0 - 0.07 * fB.y, 1.0 - 0.1 * fB.x + 0.035 * fB.y);
  c = (c - 0.45) * (1.0 + fA.y * (fA.y > 0.0 ? 0.9 : 0.6)) + 0.45;
  float l = dot(max(c, 0.0), LUMA);
  // Shadows give way to highlights at the balance point; midtones peak there
  float p = clamp(0.5 + fB.z * 0.3, 0.1, 0.9);
  float ws = 1.0 - smoothstep(0.0, p, l);
  float wh = smoothstep(p, 1.0, l);
  float wm = max(0.0, 1.0 - ws - wh);
  c += toneS.rgb * ws + toneM.rgb * wm + toneH.rgb * wh;
  c += vec3(toneS.a * ws + toneM.a * wm + toneH.a * wh);
  float l2 = dot(c, LUMA);
  c = mix(vec3(l2), c, 1.0 + fA.z);
  // Fade lifts the blacks and softens the whites, like ink on old paper
  c = mix(c, c * 0.84 + 0.085, fA.w);
  c = clamp(c, 0.0, 1.0);
  gl_FragColor = vec4(mix(c0, c, fB.w), 1.0);
}`;

export function finishUniforms() {
  return {
    src: { value: null as THREE.Texture | null },
    fA: { value: new THREE.Vector4() },
    fB: { value: new THREE.Vector4() },
    toneS: { value: new THREE.Vector4() },
    toneM: { value: new THREE.Vector4() },
    toneH: { value: new THREE.Vector4() },
  };
}

/** Sets a finish's uniforms */
export function packFinish(f: Finish, u: ReturnType<typeof finishUniforms>) {
  u.fA.value.set(v(f, 'exposure'), v(f, 'contrast'), v(f, 'saturation'), v(f, 'fade'));
  u.fB.value.set(v(f, 'warmth'), v(f, 'tint'), v(f, 'balance'), (f.strength ?? 100) / 100);
  toneVec(f.shadows, u.toneS.value);
  toneVec(f.midtones, u.toneM.value);
  toneVec(f.highlights, u.toneH.value);
}

/** A tone's colour for its swatch in the editor */
export function toneSwatch(t: Tone | undefined): string {
  if (!t || t.amount <= 0) return 'transparent';
  return `hsl(${t.hue} ${Math.round(40 + t.amount * 0.5)}% 55%)`;
}
