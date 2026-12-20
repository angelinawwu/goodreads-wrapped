import * as THREE from 'three';
import type { Finish, Project, Tone } from './model';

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

const v = (f: Finish, k: keyof Omit<Finish, ToneId | 'paper'>) => (f[k] ?? 0) / 100;

/** Nothing set (or no strength): the frame is left as it is */
export function plainFinish(f: Finish | undefined): boolean {
  if (f?.paper && (f.paperAmount ?? 100) > 0) return false;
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
  if (f.paper) out.paper = f.paper;
  if (f.paper && f.paperAmount != null && f.paperAmount !== 100) out.paperAmount = f.paperAmount;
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
// The paper texture: its grain for light paper and for dark, how much shows, the frame in px
uniform sampler2D grainLight;
uniform sampler2D grainDark;
uniform float grainK;
uniform vec2 paneSize;
varying vec2 vUv;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
vec3 softLight(vec3 b, float s) {
  vec3 d = mix(((16.0 * b - 12.0) * b + 4.0) * b, sqrt(b), step(0.25, b));
  return s <= 0.5 ? b - (1.0 - 2.0 * s) * b * (1.0 - b) : b + (2.0 * s - 1.0) * (d - b);
}
// As the paper end cards are drawn (drawPaperFinish in ends.ts): light paper takes its grain
// multiplied, dark paper soft-lit, each fine and three times as coarse, then a vignette
vec3 paper(vec3 o) {
  vec2 px = vUv * paneSize;
  vec2 gu = px / 256.0;
  float gl = texture2D(grainLight, gu).r, gl3 = texture2D(grainLight, gu / 3.0).r;
  float gd = texture2D(grainDark, gu).r, gd3 = texture2D(grainDark, gu / 3.0).r;
  vec3 light = mix(o, o * gl, 0.4);
  light = mix(light, light * gl3, 0.18);
  vec3 dark = mix(o, softLight(o, gd), 0.5);
  dark = mix(dark, softLight(dark, gd3), 0.3);
  float r0 = 0.18 * min(paneSize.x, paneSize.y), r1 = 0.72 * max(paneSize.x, paneSize.y);
  float v = clamp((length(px - vec2(0.45, 0.62) * paneSize) - r0) / (r1 - r0), 0.0, 1.0);
  light = mix(light, vec3(54.0, 38.0, 20.0) / 255.0, 0.16 * v);
  dark = mix(dark, vec3(0.0), 0.34 * v);
  return mix(dark, light, smoothstep(0.25, 0.5, dot(o, LUMA)));
}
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
  vec3 o = mix(c0, c, fB.w);
  if (grainK > 0.0) o = mix(o, paper(o), grainK);
  gl_FragColor = vec4(o, 1.0);
}`;

export function finishUniforms() {
  return {
    src: { value: null as THREE.Texture | null },
    fA: { value: new THREE.Vector4() },
    fB: { value: new THREE.Vector4() },
    toneS: { value: new THREE.Vector4() },
    toneM: { value: new THREE.Vector4() },
    toneH: { value: new THREE.Vector4() },
    grainLight: { value: null as THREE.Texture | null },
    grainDark: { value: null as THREE.Texture | null },
    grainK: { value: 0 },
    paneSize: { value: new THREE.Vector2(1, 1) },
  };
}

/**
 * The paper texture's grain, light and dark, as the end cards make it (ends.ts),
 * tiled across the frame
 */
let grains: { light: THREE.CanvasTexture; dark: THREE.CanvasTexture } | null = null;
export function paperGrains() {
  if (grains || typeof document === 'undefined') return grains;
  const make = (seed: number, value: (rnd: () => number) => number) => {
    const n = 256;
    const c = document.createElement('canvas');
    c.width = c.height = n;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(n, n);
    const rnd = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < n * n; i++) {
      const v = value(rnd);
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.NoColorSpace;
    return { t, ctx };
  };
  const light = make(1337, (rnd) => 228 + Math.round((rnd() - 0.5) * 34));
  // Laid fibres across the light paper
  light.ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  for (let y = 0; y < 256; y += 6) {
    light.ctx.beginPath();
    light.ctx.moveTo(0, y + 0.5);
    light.ctx.lineTo(256, y + 0.5);
    light.ctx.stroke();
  }
  light.t.needsUpdate = true;
  const dark = make(7331, (rnd) => 128 + Math.round((rnd() + rnd() - 1) * 70));
  return (grains = { light: light.t, dark: dark.t });
}

/**
 * How much of the frame at time t is a blank page, 0–1: a screen a page turn
 * lands on, and the turns that stay on its paper, eased across each travel.
 */
export function blankAt(project: Pick<Project, 'screens' | 'layers'>, t: number): number {
  const { screens } = project;
  if (!screens.length) return 0;
  const blank: boolean[] = [];
  screens.forEach((s, i) => {
    const own = project.layers.some((l) => l.screen === s.id && !l.hidden && (l.source.kind === 'cutout' || l.source.kind === 'asset'));
    blank[i] = s.travel?.mode === 'page' || (s.travel?.mode === 'turn' && i > 0 && blank[i - 1] && !own);
  });
  for (let i = 1; i < screens.length; i++) {
    const from = screens[i - 1], to = screens[i];
    const leave = from.t + from.hold;
    if (t <= leave) return blank[i - 1] ? 1 : 0;
    if (t < to.t) {
      const u = (t - leave) / Math.max(1e-3, to.t - leave);
      return (blank[i - 1] ? 1 : 0) + ((blank[i] ? 1 : 0) - (blank[i - 1] ? 1 : 0)) * u * u * (3 - 2 * u);
    }
  }
  return blank[screens.length - 1] ? 1 : 0;
}

/** Sets a finish's uniforms; `blank` is how much of the frame is a blank page now (blankAt) */
export function packFinish(f: Finish, u: ReturnType<typeof finishUniforms>, blank = 0) {
  const g = f.paper ? paperGrains() : null;
  u.grainK.value = g ? ((f.paperAmount ?? 100) / 100) * (f.paper === 'all' ? 1 : blank) : 0;
  if (g) {
    u.grainLight.value = g.light;
    u.grainDark.value = g.dark;
  }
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
