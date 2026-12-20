import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { scrollRoll, rollRadius, WORN } from './parchment';
import { cameraAt, countAt, cuePose, hash, unfurlAt, lookAt, pageSheetHidden, poseAt, samplePath, turnPose, windowEnterAt, wipedAt, type PageTurn } from './anim';
import { buildPiece, countedText, drawCounted, forgetPieces, pieceKey, sourceSize, type Piece } from './assets';
import { coverBook, fillOf, passes, sampleOf, skippedScreens } from './data';
import { SOFTNESS, type Adjust, type CameraPose, type Layer, type Project } from './model';
import { bookFor, holeFor, kitOf, renderWindows, windowsUse, type SlotView } from './windows';
import { windowTemplates } from './match';
import { holeOutline } from './make';
import { isScene, nameOfArchetype, revealAt, sceneFor, sceneKitOf } from './archetypes';
import { barsScene, barWidths, jostleAt, zoomOutAt } from './bars';
import { blankAt, FINISH_FRAG, FINISH_VERT, finishUniforms, packFinish, plainFinish } from './finish';

/** The reader asked for less motion: decorative movement (the genre bars' jostle) stays still */
const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The world, drawn with one WebGL context into one canvas that spans the
 * editor's centre. Each pane (the screen view, the 3D view) is a scissored
 * viewport of it, so textures are uploaded once however many views are open.
 */

const VERT = /* glsl */ `
uniform float shadow;
// A scroll rolled up from both sides to the middle (see scrollShape): on, then (sheet width, height, thickness ÷ π)
// and (how far out from the middle each roll meets the open sheet, their radius)
uniform float scrollOn;
uniform vec4 scrollA;
uniform vec2 scrollB;
varying vec2 vUv;
varying vec4 vClip;
varying vec3 vNormal;
varying float vOcc;
varying float vCover;
varying float vTurn;

// Winds paper round a roll of outer radius R whose layers tighten inward (an area-true spiral):
// a is how far along the paper is past where it leaves the flat sheet. Gives (along, out of the sheet, turn).
vec3 wind(float a, float R, float k) {
  float rho = sqrt(max(R * R - a * k, 1e-4));
  float th = 2.0 * (R - rho) / max(k, 1e-5);
  return vec3(rho * sin(th), R - rho * cos(th), th);
}

void main() {
  vUv = uv;
  vec3 p = position;
  vec3 n = vec3(0.0, 0.0, 1.0);
  vOcc = 0.0;
  vCover = 0.0;
  vTurn = 0.0;
  if (scrollOn > 0.5 && shadow <= 0.0) {
    float W = scrollA.x, k = scrollA.z;
    float F = scrollB.x, R = scrollB.y;
    // Each half mirrors the other
    float side = position.x < 0.0 ? -1.0 : 1.0;
    float s = abs(position.x);
    if (s > F) {
      // What's still rolled up, lying toward you on the open sheet
      vec3 w = wind(s - F, R, k);
      p.x = side * (F + w.x);
      p.z = w.y;
      n = vec3(-side * sin(w.z), 0.0, cos(w.z));
      vTurn = w.z;
      // Tucked under itself where it meets the sheet
      vOcc = 0.22 * exp(-w.z * 1.6) * step(0.02, w.z);
    } else {
      // The open sheet, a little shaded where it runs under a roll (until it's all open)
      float rolled = step(F, W * 0.5 - 0.5);
      vOcc = 0.16 * exp(-(F - s) / (0.4 * R)) * rolled;
      // Lying under a roll, out of sight
      vCover = step(F - R * 0.98, s) * rolled;
    }
  }
  vNormal = normalize(normalMatrix * n);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  vClip = gl_Position;
}`;

const FRAG = /* glsl */ `
uniform sampler2D map;
uniform float opacity;
uniform vec3 haze;
uniform float hazeAmt;
uniform float shadow;
uniform float ready;
// Colour adjustments, normalised: (brightness, contrast, highlights) (shadows, saturation, warmth) (tint, hue, fade)
uniform vec3 adjA;
uniform vec3 adjB;
uniform vec3 adjC;
uniform vec3 gradeA;
uniform vec3 gradeB;
uniform vec3 gradeC;
// Cut-paper light, as the genre windows draw it: the shadow plane is padded by padUv around the piece,
// and carries a wide soft falloff, under a near-black, nearly hard cast, under a thin rim of light
// up and left. Offsets and blur radii are in the piece's uv; alphas are each tier's strength.
uniform vec2 padUv;
uniform vec2 fallOff;
uniform vec2 fallBlur;
uniform float fallA;
uniform vec2 castOff;
uniform vec2 castBlur;
uniform float castA;
uniform vec2 rimOff;
uniform float rimA;
// How much shows (0–1) and from where: 0 left, 1 right, 2 bottom, 3 top, 4 out from the middle
uniform float reveal;
uniform float revealFrom;
// Light across the frame, as over a genre window: the frame's centre and half size in NDC, its size in px, and whether it's on
uniform vec4 lightFrame;
uniform vec2 lightSize;
uniform float lightOn;
// How far the layer has dimmed for standing toward the back of its scene
uniform float dim;
// Set type (not on a scroll): it stays the colour it's set in, out of the frame's light falloff
uniform float typeset;
// A genre windows page, surfaced as the blank page is: where the page is (the bare page drawn alone),
// whether there is one, its paper, the camera it was drawn from (page px in the middle, scale), and its size
uniform sampler2D pageMap;
uniform float pageOn;
// A scroll: its sheet's back, and for its shadow, how far out from the middle its outline reaches, and how far it's open (uv.x from the middle)
uniform float scrollOn;
uniform sampler2D backMap;
uniform vec4 scrollSil;
uniform vec4 scrollA;
varying vec3 vNormal;
varying float vOcc;
varying float vCover;
varying float vTurn;
uniform vec3 pagePaper;
uniform vec3 pageView;
uniform vec2 pageSize;
varying vec2 vUv;
varying vec4 vClip;

// The windows' light: from the top left of the frame, falling off toward the far corner (multiplied over everything)
vec3 falloff() {
  if (lightOn < 0.5) return vec3(1.0);
  vec2 f = ((vClip.xy / vClip.w) - lightFrame.xy) / lightFrame.zw * 0.5 + 0.5;
  vec2 px = vec2(f.x, 1.0 - f.y) * lightSize;
  float d = length(px - vec2(0.2, 0.0) * lightSize) / length(lightSize);
  vec3 a = vec3(1.0), b = vec3(0.925, 0.910, 0.925), c = vec3(0.502, 0.471, 0.525);
  return d < 0.45 ? mix(a, b, d / 0.45) : mix(b, c, min(1.0, (d - 0.45) / 0.55));
}

// 1 where a point of the piece (uv) has been revealed, with a hairline of softening
float shown(vec2 uv) {
  if (reveal >= 0.999) return 1.0;
  float d;
  if (revealFrom < 0.5) d = uv.x;
  else if (revealFrom < 1.5) d = 1.0 - uv.x;
  else if (revealFrom < 2.5) d = uv.y;
  else if (revealFrom < 3.5) d = 1.0 - uv.y;
  else d = abs(uv.x - 0.5) * 2.0;
  return 1.0 - smoothstep(reveal - 0.002, reveal + 0.002, d);
}

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

vec3 adjust(vec3 c, vec3 a, vec3 b, vec3 d) {
  c *= exp2(a.x * 1.2);
  float l = luma(c);
  c += c * b.x * 0.9 * (1.0 - smoothstep(0.0, 0.55, l));
  c += a.z * 0.45 * smoothstep(0.45, 1.0, l) * (a.z > 0.0 ? (1.0 - c) : c);
  c = (c - 0.5) * (1.0 + a.y * (a.y > 0.0 ? 1.2 : 0.85)) + 0.5;
  // Saturation before warmth and tint, so a black-and-white piece can still be warmed into sepia
  c = mix(vec3(luma(c)), c, 1.0 + b.y);
  c += vec3(b.z * 0.09, b.z * 0.02, -b.z * 0.1);
  c += vec3(d.x * 0.05, -d.x * 0.08, d.x * 0.05);
  if (abs(d.y) > 0.0) {
    const vec3 k = vec3(0.57735);
    float ca = cos(d.y);
    c = c * ca + cross(k, c) * sin(d.y) + k * dot(k, c) * (1.0 - ca);
  }
  c = c * (1.0 - d.z * 0.28) + d.z * 0.16;
  return clamp(c, 0.0, 1.0);
}

// Sampled everywhere and masked after: a texture read behind a branch that neighbouring pixels take
// differently gets no usable derivatives, so along the piece's box it read a far-too-blurry mip and lit a hairline
float alphaAt(vec2 uv, float bias) {
  vec2 inside = step(vec2(0.0), uv) * step(uv, vec2(1.0));
  if (scrollOn > 0.5) {
    // A scroll casts the outline it has now: the open sheet, and its rolls as bands as tall as the sheet's edge there
    float off = abs(uv.x - 0.5);
    float band = step(off * scrollA.x, scrollSil.x);
    // Past the open sheet, a roll's height comes from a column well inside the sheet, clear of its ragged edges
    float x = off <= scrollSil.y ? uv.x : 0.5 + sign(uv.x - 0.5) * min(scrollSil.y, 0.35);
    return texture2D(map, vec2(x, uv.y), bias).a * inside.y * band;
  }
  return texture2D(map, uv, bias).a * inside.x * inside.y * shown(uv);
}

// A golden-angle disc of samples, read from a blurrier mip level the wider it is: soft, even falloff
float wide(vec2 uv, vec2 r) {
  float a = 0.0;
  for (int i = 0; i < 24; i++) {
    float fi = float(i);
    float th = fi * 2.39996;
    a += alphaAt(uv + vec2(cos(th), sin(th)) * sqrt((fi + 0.5) / 24.0) * r, 2.5);
  }
  return a / 24.0;
}
float tight(vec2 uv, vec2 r) {
  float a = 0.0;
  for (int i = 0; i < 10; i++) {
    float fi = float(i);
    float th = fi * 2.39996;
    a += alphaAt(uv + vec2(cos(th), sin(th)) * sqrt((fi + 0.5) / 10.0) * r, 0.0);
  }
  return a / 10.0;
}

/*PAPER*/
float pageBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}
// The page's paper at this point, exactly as the blank page draws it (no light, no grade),
// carrying the bare page's own detail (torn rims, cut edges) as a ratio to its flat colour
vec3 pagePaperAt(vec3 bare) {
  vec2 f = vec2(vUv.x, 1.0 - vUv.y) * pageSize;
  vec2 pp = (f - pageSize * 0.5) / pageView.z + pageView.xy;
  vec2 q = (pp - pageSize * 0.5) * vec2(1.0, -1.0);
  vec3 c = aged(pagePaper * paperTone(q), q, max(0.0, -pageBox(q, pageSize * 0.5)));
  return c * bare / max(pagePaper, vec3(0.001));
}

void main() {
  if (shadow > 0.0) {
    if (ready < 0.5) discard;
    vec2 uv = vUv * (1.0 + 2.0 * padUv) - padUv;
    float f = wide(uv - fallOff, fallBlur) * fallA;
    float c = tight(uv - castOff, castBlur) * castA;
    float r = alphaAt(uv - rimOff, 0.0) * rimA;
    // Each tier over the last, premultiplied, then back out
    vec3 p = vec3(0.024, 0.012, 0.047) * f;
    float a = f;
    p = vec3(0.012, 0.008, 0.031) * c + p * (1.0 - c);
    a = c + a * (1.0 - c);
    p = vec3(1.0, 0.98, 0.933) * r + p * (1.0 - r);
    a = r + a * (1.0 - r);
    gl_FragColor = vec4(p / max(a, 1e-4) * falloff(), a * opacity);
  } else {
    vec4 c = ready > 0.5 ? texture2D(map, vUv) : vec4(0.86, 0.82, 0.74, 0.25);
    // Seen through while it fades, what a roll hides would show: the sheet it lies over, its own far half and its
    // inner turns. Only a roll's near half (turned between a quarter and three quarters) is ever in sight.
    if (scrollOn > 0.5 && opacity < 0.999 && (vCover > 0.5 || (vTurn > 0.0 && (vTurn < 1.5708 || vTurn > 4.7124)))) discard;
    if (scrollOn > 0.5 && ready > 0.5) {
      // Where it's rolled over you see the sheet's back; lit from the top left like the rest of the frame
      vec3 nn = normalize(vNormal);
      if (!gl_FrontFacing) {
        c.rgb = texture2D(backMap, vUv).rgb;
        nn = -nn;
      }
      // Parchment never lies flat: a slow cockle across the sheet, in world units
      vec2 q = vUv * scrollA.xy;
      vec2 g = vec2(
        cos(q.x / 23.0 + sin(q.y / 31.0) * 1.8) / 23.0 + 0.6 * cos((q.x + q.y) / 17.0) / 17.0,
        -sin(q.x / 23.0) * cos(q.y / 31.0) * 1.8 / 31.0 * cos(q.x / 23.0 + sin(q.y / 31.0) * 1.8) + 0.6 * cos((q.x + q.y) / 17.0) / 17.0 + cos(q.y / 13.0 + q.x / 61.0) * 0.5 / 13.0
      );
      nn = normalize(nn + vec3(-g.x, g.y, 0.0) * 0.7);
      const vec3 L = vec3(-0.42, 0.5, 0.76) / 1.0;
      vec3 l = normalize(L);
      float diff = max(dot(nn, l), 0.0) / l.z;
      // Paper takes light softly round its curve, and has a dull, waxy sheen
      float lit = mix(0.66, 1.0, diff) + 0.04 * pow(max(dot(reflect(-l, nn), vec3(0.0, 0.0, 1.0)), 0.0), 10.0);
      c.rgb = c.rgb * lit * (1.0 - vOcc);
    }
    vec3 rgb = adjust(c.rgb, adjA, adjB, adjC);
    // Parchment is like the blank page: worn into its own colour, so the book's grade, the dimming
    // toward the back of a scene and the light across the frame all pass it by
    if (scrollOn < 0.5) {
      rgb = adjust(rgb, gradeA, gradeB, gradeC);
      rgb = mix(rgb, vec3(0.047, 0.031, 0.086), dim) * (typeset > 0.5 ? vec3(1.0) : falloff());
    }
    if (pageOn > 0.5) {
      vec4 pg = texture2D(pageMap, vUv);
      // Canvas textures upload unpremultiplied
      if (pg.a > 0.0) rgb = mix(rgb, pagePaperAt(pg.rgb), pg.a);
    }
    gl_FragColor = vec4(mix(rgb, haze, hazeAmt), c.a * opacity * shown(vUv));
  }
  if (gl_FragColor.a < 0.004) discard;
}`;

/** Slider units to the shader's normalised (a, b, c) triples. */
function packAdjust(a: Adjust | undefined, out: [THREE.Vector3, THREE.Vector3, THREE.Vector3]) {
  const v = (k: keyof Adjust) => (a?.[k] ?? 0) / 100;
  out[0].set(v('brightness'), v('contrast'), v('highlights'));
  out[1].set(v('shadows'), v('saturation'), v('warmth'));
  out[2].set(v('tint'), ((a?.hue ?? 0) * Math.PI) / 180, v('fade'));
}

/**
 * A page turn, drawn over the screen it reveals. The page is the screen being
 * left, rendered into `page`. It rolls round a cylinder of radius `radius`
 * whose axis lies along the fold line, `fold` in from the bottom right corner
 * along `dir`, and lies flat again, face down, once it has rolled half way
 * round. Everything is in frame px, y up, origin at the frame's centre.
 */
const CURL_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

/** Paper, in GLSL: value noise for grain, fibres, cockling and age spots. Coordinates are frame px. */
const PAPER_GLSL = /* glsl */ `
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * vnoise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 17.1;
    a *= 0.5;
  }
  return v;
}
// Brightness of the paper's surface at q: cloudy unevenness, long fibres, tooth
float paperTone(vec2 q) {
  float mottle = fbm(q * 0.014) - 0.5;
  float fibre = vnoise(mat2(0.8, -0.6, 0.6, 0.8) * q * vec2(0.09, 1.3)) - 0.5;
  float tooth = vnoise(q * 1.7) - 0.5;
  return 1.0 + mottle * 0.13 + fibre * 0.05 + tooth * 0.06;
}
// Old paper: worn to a tan (as the scroll's parchment is), browner towards its edges, with a few foxing spots
vec3 aged(vec3 c, vec2 q, float inside) {
  c *= vec3(${WORN.join(', ')});
  float edge = 1.0 - smoothstep(0.0, 70.0, inside + (fbm(q * 0.03) - 0.5) * 40.0);
  c *= mix(vec3(1.0), vec3(0.86, 0.76, 0.6), edge * 0.55);
  float fox = smoothstep(0.74, 0.8, fbm(q * 0.05 + 31.7)) * (0.5 + 0.5 * vnoise(q * 0.3));
  c *= mix(vec3(1.0), vec3(0.8, 0.66, 0.5), fox * 0.4);
  return c;
}
`;

const CURL_FRAG = /* glsl */ `
uniform sampler2D page;
uniform vec2 paneSize;
uniform vec2 center;
uniform float zoom;
uniform vec2 halfSize;
// Mirrors the frame so the lifting corner is always the bottom right
uniform vec2 flip;
uniform vec2 dir;
uniform float fold;
uniform float radius;
uniform float cone;
uniform float seed;
uniform float appear;
uniform vec3 paper;
// Where the light comes from, in the frame's own (unmirrored) space
uniform vec3 light;
varying vec2 vUv;

const float PI = 3.14159265;
${PAPER_GLSL}

float sdBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

// The sheet's outline: the frame, except where it has lifted, whose edge is torn soft and a little ragged
float sheetSd(vec2 q, float ragged) {
  float d = sdBox(q, halfSize);
  return d + ragged * ((fbm(q * 0.09 + seed) - 0.5) * 2.2 + (vnoise(q * 0.7) - 0.5) * 0.9);
}
float cover(float sd, float aa) { return 1.0 - smoothstep(-aa, aa, sd); }

vec3 printed(vec2 q) { return texture2D(page, (center + q * flip * zoom) / paneSize).rgb; }

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

// The back of the sheet: textured, aged paper with the print bleeding through, blurred and faint
vec3 backOf(vec2 q) {
  vec2 o = vec2(1.8, 1.1) / max(zoom, 0.25);
  float ink = luma(printed(q + o)) + luma(printed(q - o)) + luma(printed(q + vec2(-o.y, o.x))) + luma(printed(q - vec2(-o.y, o.x)));
  ink *= 0.25;
  vec3 c = paper * paperTone(q) * mix(1.0, 0.6 + 0.4 * ink, 0.3);
  return aged(c, q, -sdBox(q, halfSize));
}

// Matte paper lit from \`light\`, relative to a sheet lying flat (which is drawn untouched)
float lit(vec3 n, vec2 q) {
  // Cockling: the sheet is never quite flat
  float h0 = fbm(q * 0.011 + seed);
  vec2 l2 = light.xy * flip;
  float slope = clamp((fbm(q * 0.011 + seed + normalize(l2) * 0.12) - h0) * 0.9, -0.08, 0.08);
  vec3 L = normalize(vec3(l2, light.z));
  float flatLit = 0.42 + 0.58 * L.z;
  return (0.42 + 0.58 * max(dot(n, L), 0.0) + slope) / flatLit;
}

vec4 over(vec4 under, vec3 rgb, float a) { return vec4(rgb * a, a) + under * (1.0 - a); }

void main() {
  // Frame px, mirrored so the turn always starts at the bottom right
  vec2 p = (vUv * paneSize - center) / zoom * flip;
  float aa = 0.75 / zoom;
  vec2 corner = vec2(halfSize.x, -halfSize.y);
  float s = dot(p - corner, dir);
  // Across the fold. A real page rolls as a cone: tight at the corner it's lifted by, looser away from it
  vec2 across = vec2(dir.y, -dir.x);
  if (across.y < 0.0) across = -across;
  float along = dot(p - corner, across);
  float span = length(halfSize) * 2.0;
  float r = max(radius * clamp(0.65 + cone * along / span, 0.45, 2.2), 0.5);
  // And the fold is never ruler-straight
  float L = fold + (fbm(vec2(along * 0.006, seed)) - 0.5) * radius * 0.9;
  // Shadow on paper isn't black: it's the paper's own colour, dimmed
  vec3 ink = vec3(0.2, 0.15, 0.1);
  vec2 l2 = normalize(light.xy * flip);
  vec4 col = vec4(0.0);

  // 1. The screen underneath, in the curl's shade. The roll is lifted, so its shadow is a soft
  //    penumbra that starts under the roll and fades out smoothly: no hard line at the rim
  {
    float rim = (L - r) - s;
    vec2 q = p + (L - r * PI * 0.5 - s) * dir;
    float there = cover(sdBox(q, halfSize), r * 1.5 + 6.0);
    float facing = 0.5 + 0.5 * max(0.0, dot(dir, l2));
    float reach = r * 2.2 + 14.0;
    float k = 1.0 - smoothstep(-r, reach, rim);
    float a = there * facing * k * k * 0.26;
    col = over(col, ink, a * appear);
  }

  // 2. The page still lying flat, shaded where it starts to lift
  {
    float a = cover(sdBox(p, halfSize), aa) * smoothstep(L - aa, L + aa, s);
    float lift = 1.0 - appear * 0.08 * (1.0 - smoothstep(0.0, r * 3.0, s - L));
    col = over(col, printed(p) * lift, a);
  }

  // 3. The turned-over part's shadow, thrown away from the light onto both pages
  {
    // Wide and faint: the sheet is only a little above the page, lit mostly from overhead
    float blur = r * 1.4 + 8.0;
    vec2 pp = p + l2 * (r * 0.6 + 2.0);
    float sp = dot(pp - corner, dir);
    vec2 q = pp + ((2.0 * L - PI * r - sp) - sp) * dir;
    float c = cover(sheetSd(q, 1.0), blur);
    float a = 0.16 * c * c * smoothstep(L - blur, L + blur, sp);
    col = over(col, ink, a * appear);
  }

  // 4. The roll. From above, its far half (the back) hides its near half (the print)
  if (s > L - r - aa && s < L + aa) {
    float k = clamp((L - s) / r, 0.0, 1.0);
    float th = asin(k);
    float edge = smoothstep(L - r - aa, L - r + aa, s);
    // Near half: the printed side, turning away from the light and into its own shadow
    vec2 q1 = p + ((L - r * th) - s) * dir;
    float a1 = cover(sheetSd(q1, 1.0), aa) * edge;
    vec3 n1 = vec3(sin(th) * dir, cos(th));
    vec3 c1 = printed(q1) * paperTone(q1) * lit(n1, q1) * (0.55 + 0.45 * cos(th));
    col = over(col, mix(c1, vec3(luma(c1)), 0.2), a1);
    // Far half: the back, rounding over the top of the roll
    float th2 = PI - th;
    vec2 q2 = p + ((L - r * th2) - s) * dir;
    float sd2 = sheetSd(q2, 1.0);
    float a2 = cover(sd2, aa) * edge;
    vec3 n2 = vec3(-sin(th2) * dir, -cos(th2));
    float shade = lit(n2, q2) * 0.86;
    // Edge-on at the rim, the paper reads darker; and a dull sheen, not a gloss
    shade *= 0.72 + 0.28 * smoothstep(0.0, 0.5, -cos(th2));
    shade += 0.05 * exp(-pow((th2 - 0.74 * PI) * 3.0, 2.0));
    vec3 c2 = backOf(q2) * shade;
    c2 *= 1.0 - 0.35 * (1.0 - smoothstep(-1.6, 0.0, -sd2 - 1.6)) ;
    col = over(col, c2, a2);
  }

  // 5. The turned-over part, face down on top, darker where it bows away from the roll
  {
    float u = s - L + PI * r;
    vec2 q = p + ((L - u) - s) * dir;
    float sd = sheetSd(q, 1.0);
    float a = cover(sd, aa) * smoothstep(L - aa, L + aa, s);
    float bow = smoothstep(0.0, r * 4.0, s - L);
    float shade = lit(vec3(0.0, 0.0, 1.0), q) * mix(0.9, 0.8, bow);
    vec3 c = backOf(q) * shade;
    // The sheet's thickness: a thin dark line along its edge
    c *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 1.6, -sd));
    col = over(col, c, a);
  }

  if (col.a < 0.002) discard;
  gl_FragColor = col;
}`;

/** Blank paper, for the page a wipe leaves behind: the same paper as the sheets, drawn behind everything. */
const BLANK_FRAG = /* glsl */ `
uniform vec2 paneSize;
uniform vec2 center;
uniform float zoom;
uniform vec2 halfSize;
uniform vec3 paper;
varying vec2 vUv;
${PAPER_GLSL}
float sdBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}
void main() {
  vec2 p = (vUv * paneSize - center) / zoom;
  vec3 c = aged(paper * paperTone(p), p, max(0.0, -sdBox(p, halfSize)));
  gl_FragColor = vec4(c, 1.0);
}`;

/** Where a page turn starts its fold, and how the fold turns as it goes */
const CURL_ANGLE = { start: 34, end: 10 };
/** The light the paper is lit by: from the top left, mostly overhead */
const LIGHT = new THREE.Vector3(-0.42, 0.5, 0.76);
/** Raw sRGB, like the paper layers' textures */
const rawColor = (hex: string) => new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace);
const FLIP = { br: [1, 1], bl: [-1, 1], tr: [1, -1], tl: [-1, -1] } as const;

/**
 * How far a layer's shadow falls, in world units (frame px at the frame), as
 * the genre windows light theirs: further the more it stands off the layer
 * behind, up to a cap, and a layer with nothing close behind falls as one over
 * a window's backdrop.
 */
const CAST = { base: 14, perGap: 0.06, max: 40, openGap: 160 };
/**
 * The windows' casts are frame px at the window; a scene filling the frame is
 * a window stepped into, which has grown about this much, shadows with it
 */
const INSIDE = 2;
/** Width of the rim of light along a piece's top-left cut edges, frame px (the windows' 0.9, grown inside, capped at 2) */
const RIM = 1.8;
/** Light across the frame, shared by every material: set when the story camera is aimed, off in the 3D view */
const FRAME_LIGHT = { lightFrame: { value: new THREE.Vector4(0, 0, 1, 1) }, lightSize: { value: new THREE.Vector2(390, 844) }, lightOn: { value: 0 } };
/** Just behind its piece: layers on one page sit 1.5 apart, so the shadow must land in front of the next one back */
const SHADOW_Z = -0.25;

/**
 * A layer that hangs (Layer.hang): a pale thread let down from above the top of the
 * frame to its centre, behind it. Lengths are frame px at the layer's depth.
 * Its bend is one damped spring, driven by how the layer moves: it trails a sideways
 * move, and goes slack and bows out while the layer rises back up (the bounce after a
 * drop). Stiff and well damped, so it settles in a wobble or two.
 */
const STRING = {
  color: '#e4d9c0',
  opacity: 0.7,
  /** Thickness */
  width: 1.3,
  /** Points along it */
  segments: 24,
  /** How far above the frame's top edge it starts, a share of the frame's height */
  above: 0.35,
  /** Just behind its piece and that piece's shadow */
  z: -0.6,
  /** Spring: stiffness (1/s²) and damping (1/s) */
  k: 90,
  c: 11,
  /** Bend per px/s of sideways move, and of rise */
  sway: 0.045,
  slack: 0.1,
  /** Most it bends: a share of its length, and px */
  most: 0.12,
  cap: 30,
};

/** A hanging layer's string and the spring its bend rides on */
type Hang = {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  /** The layer's last centre, in world units, and the idle clock then */
  last: { x: number; y: number; t: number } | null;
  /** Bend, frame px off the straight line at its middle, and how fast it's bending */
  bend: number;
  vel: number;
  /** Which way slack falls */
  side: number;
};

const inks = new WeakMap<Piece['alpha'], { x0: number; y0: number; x1: number; y1: number } | null>();

/** The box around everything drawn in a piece's alpha, padded a little so it's easy to land on. Cached per piece. */
function inkBounds(alpha: Piece['alpha']) {
  if (inks.has(alpha)) return inks.get(alpha)!;
  const { data, w, h } = alpha;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (data[y * w + x] > 24) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  // A single thin line gets a margin of a quarter of its height, so it isn't a sliver to aim at
  const pad = Math.round(Math.max(Math.max(w, h) * 0.02, (y1 - y0) * 0.25));
  const b = x1 < 0 ? null : { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };
  inks.set(alpha, b);
  return b;
}

type LayerNode = {
  id: string;
  root: THREE.Group; // position + roll + scale
  hinge: THREE.Group; // pivot point, tilts
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  outline: THREE.LineLoop;
  key: string;
  size: { w: number; h: number };
  piece: Piece | null;
  pivot: Layer['pivot'];
  /** Text is picked anywhere in its block of words, not just on the strokes of its letters */
  text: boolean;
  /** Text styled as a scroll: a finely divided sheet the vertex shader rolls in from both sides */
  scroll: boolean;
  /** Its piece's texture, as built */
  tex: THREE.CanvasTexture | null;
  /** Text whose numbers are counting up: drawn as they read now, shown in place of its piece until they land */
  count: { shown: string; tex: THREE.CanvasTexture } | null;
  /** The genre windows, drawn into this canvas every frame they're in view */
  live: {
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
    tex: THREE.CanvasTexture;
    /** The page alone, so the shader can surface it with the blank page's paper */
    page: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture };
    drawn: string;
  } | null;
  /** Its string, while it hangs from the top of the frame */
  hang: Hang | null;
};

/** Canvas px per frame px for a live windows page */
const WINDOWS_PX = 2;

/** One window per top genre, as the reader's data gives them */
function windowSlots(project: Project, sample: Record<string, string>): (SlotView | null)[] {
  const kit = kitOf(project);
  const genres = kit.slots.map((_, i) => sample[`genre${i + 1}`] ?? '');
  const templates = windowTemplates(kit, genres);
  const byGenre = genres.map((genre, i) => (genre.trim() ? { template: templates[i], genre, book: bookFor(project, genre, sample[`genre${i + 1}Pct`] ?? '') } : null));
  // Shuffled behind their doors, so guessing the top one is a guess
  return doorOrder(sample, byGenre.length).map((k) => byGenre[k] ?? null);
}

/**
 * Which genre stands behind each window, top to bottom: `{doorOrder}` is a
 * shuffle of the top genres' indexes ("1,0,2": the top window shows genre 2).
 * Without one (or a bad one), genre 1 is on top.
 */
export function doorOrder(sample: Record<string, string>, n = 3): number[] {
  const order = (sample.doorOrder ?? '').split(',').map((v) => Number(v.trim()));
  const ok = order.length === n && order.every((v) => Number.isInteger(v) && v >= 0 && v < n) && new Set(order).size === n;
  return ok ? order : Array.from({ length: n }, (_, i) => i);
}

/** How far a door's outline stands out from its window, about the window's middle: just outside its white torn edge */
const DOOR_OUT = 1.03;

/**
 * The windows' outlines on the genre page, top to bottom, in page px: where a
 * guess can land. Each stands just outside its window's torn edge already, so
 * the page never grows it with a CSS transform: Safari places a transform on an
 * SVG path inside a stretched SVG from the wrong origin, and the outline slid
 * off its window as soon as it was picked.
 */
export function doorOutlines(project: Project, sample: Record<string, string>, w: number, h: number): ({ x: number; y: number }[] | null)[] {
  const kit = kitOf(project);
  return windowSlots(project, sample).map((slot, i) => {
    const at = kit.slots[i];
    if (!slot || !at) return null;
    const shape = slot.template?.shape ?? 'pane';
    const pts = holeOutline(holeFor(shape, at, i), w, h);
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    return pts.map(([x, y]) => ({ x: cx + (x - cx) * DOOR_OUT, y: cy + (y - cy) * DOOR_OUT }));
  });
}

export type PaneKind = 'screen' | 'orbit';
export type Rect = { x: number; y: number; w: number; h: number };
export type Board = { zoom: number; x: number; y: number };

const ACCENT = new THREE.Color('#e07b4f');
const SELECT = new THREE.Color('#6aa7ff');

function makeMaterial(shadow: number) {
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    // The paper functions are declared after FRAG, so they're spliced in here
    fragmentShader: FRAG.replace('/*PAPER*/', PAPER_GLSL),
    uniforms: {
      map: { value: null },
      opacity: { value: 1 },
      haze: { value: new THREE.Color('#1b1915') },
      hazeAmt: { value: 0 },
      shadow: { value: shadow },
      ready: { value: 0 },
      adjA: { value: new THREE.Vector3() },
      adjB: { value: new THREE.Vector3() },
      adjC: { value: new THREE.Vector3() },
      gradeA: { value: new THREE.Vector3() },
      gradeB: { value: new THREE.Vector3() },
      gradeC: { value: new THREE.Vector3() },
      padUv: { value: new THREE.Vector2() },
      fallOff: { value: new THREE.Vector2() },
      fallBlur: { value: new THREE.Vector2() },
      fallA: { value: 0 },
      castOff: { value: new THREE.Vector2() },
      castBlur: { value: new THREE.Vector2() },
      castA: { value: 0 },
      rimOff: { value: new THREE.Vector2() },
      rimA: { value: 0 },
      reveal: { value: 1 },
      revealFrom: { value: 4 },
      dim: { value: 0 },
      typeset: { value: 0 },
      pageMap: { value: null },
      pageOn: { value: 0 },
      pagePaper: { value: new THREE.Color() },
      pageView: { value: new THREE.Vector3(0, 0, 1) },
      pageSize: { value: new THREE.Vector2(1, 1) },
      scrollOn: { value: 0 },
      scrollA: { value: new THREE.Vector4(1, 0, 1, 0) },
      scrollB: { value: new THREE.Vector2(1, 1) },
      scrollSil: { value: new THREE.Vector4(0, 1, 1, 0) },
      backMap: { value: null },
      ...FRAME_LIGHT,
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function label(text: string, color = '#ece6da') {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  const font = '600 44px ui-sans-serif, system-ui, sans-serif';
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + 40;
  c.width = w;
  c.height = 72;
  ctx.font = font;
  ctx.fillStyle = 'rgba(20,19,18,0.82)';
  ctx.beginPath();
  ctx.roundRect(0, 0, w, 72, 16);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 20, 38);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sprite.scale.set(w * 1.6, 72 * 1.6, 1);
  sprite.renderOrder = 10;
  return sprite;
}

export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly screenCam = new THREE.PerspectiveCamera(45, 1, 1, 2e6);
  readonly orbitCam = new THREE.PerspectiveCamera(42, 1, 10, 4e6);
  orbit: OrbitControls | null = null;
  gizmo: TransformControls | null = null;
  private layers = new Map<string, LayerNode>();
  private helpers = new THREE.Group(); // orbit-only scenery: path, frustums, grid
  private pathKey = '';
  private frustums = new Map<string, THREE.Group>();
  private live = new THREE.Group(); // the camera you're looking through, shown in 3D
  private proxy = new THREE.Object3D(); // what the gizmo moves
  private project: Project | null = null;
  /** Held while comparing: draws every layer without its colour adjustments or the book's grade */
  compare = false;
  /**
   * The reader's numbers count up as their text comes in (countAt). Off
   * while the studio sits still, so a screen being designed shows its
   * numbers as they land rather than part-way up.
   */
  counting = true;
  /** Set while posing a moment other than now (a page turn's leaving page), so counts aren't redrawn for it */
  private countsHeld = false;
  private orbitDom: HTMLElement | null = null;
  /** Page turns: the leaving page is drawn here, then curled over the screen below */
  private pageTarget: THREE.WebGLRenderTarget | null = null;
  private curlCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private curl = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      vertexShader: CURL_VERT,
      fragmentShader: CURL_FRAG,
      uniforms: {
        page: { value: null },
        paneSize: { value: new THREE.Vector2() },
        center: { value: new THREE.Vector2() },
        zoom: { value: 1 },
        halfSize: { value: new THREE.Vector2() },
        flip: { value: new THREE.Vector2(1, 1) },
        dir: { value: new THREE.Vector2() },
        fold: { value: 0 },
        radius: { value: 0 },
        cone: { value: 0.9 },
        seed: { value: 0 },
        appear: { value: 0 },
        paper: { value: new THREE.Color() },
        light: { value: LIGHT },
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      // The shader composites its layers itself, premultiplied
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    }),
  );
  private blank = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      vertexShader: CURL_VERT,
      fragmentShader: BLANK_FRAG,
      uniforms: {
        paneSize: { value: new THREE.Vector2() },
        center: { value: new THREE.Vector2() },
        zoom: { value: 1 },
        halfSize: { value: new THREE.Vector2() },
        paper: { value: new THREE.Color() },
      },
      depthTest: false,
      depthWrite: false,
    }),
  );
  /** What the page wipes have cleared at the time last posed */
  private wiped: { layers: Set<string>; paper: string | null } = { layers: new Set(), paper: null };
  /** The board the screen camera was last aimed with, so the blank page lines up with the frame */
  private board: Board = { zoom: 1, x: 0, y: 0 };
  /** Subtle distant lightning flash behind dark silhouettes (0..1) */
  private backdropFlash = 0;
  /** Optional 3D drag look offset (yaw/pitch angles in radians) for inspecting the diorama */
  private lookOffset = { yaw: 0, pitch: 0 };
  private orbitAimed = false;
  onPieceReady: (() => void) | null = null;

  setBackdropFlash(amount: number) {
    this.backdropFlash = Math.max(0, Math.min(1, amount));
  }

  setLookOffset(yaw: number, pitch: number) {
    this.lookOffset.yaw = yaw;
    this.lookOffset.pitch = pitch;
  }

  /**
   * The look's swing in frame px, for the window and archetype scenes: they are
   * drawn flat on one canvas, so they turn inside it (renderWindows' `look`, the
   * Studio editors' own parallax) instead of the camera orbiting a flat card.
   * With `flat` on, the camera holds straight and only the scenes turn.
   */
  setLook(x: number, y: number, flat: boolean) {
    this.lookPx.x = x;
    this.lookPx.y = y;
    this.lookFlat = flat;
  }
  private lookPx = { x: 0, y: 0 };
  /** Layers lifted off their place, in frame px (a book raised under the pointer) */
  private nudges = new Map<string, number>();
  /** Lifts a layer by px of the frame (0 puts it back) */
  setNudge(layerId: string, px: number) {
    if (Math.abs(px) < 0.01) this.nudges.delete(layerId);
    else this.nudges.set(layerId, px);
  }
  /** Layers the player fades on its own (a line giving way to the next), 0–1 over their own opacity */
  private fades = new Map<string, number>();
  /** Fades a layer by k, 0–1 (1 leaves it as the book has it) */
  setFade(layerId: string, k: number) {
    if (k >= 0.999) this.fades.delete(layerId);
    else this.fades.set(layerId, Math.max(0, k));
  }
  private lookFlat = false;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setScissorTest(true);
    this.renderer.autoClear = false;
    this.scene.add(this.helpers);
    this.scene.add(this.live);
    this.scene.add(this.proxy);
    const grid = new THREE.GridHelper(40000, 80, 0x3a352e, 0x26231f);
    grid.position.y = -1400;
    grid.name = 'grid';
    this.helpers.add(grid);
    this.orbitCam.position.set(5200, 2200, 3200);
    this.orbitCam.lookAt(0, 0, -2000);
  }

  /** Wires the orbit camera's controls to the element the 3D pane listens on. */
  attachOrbit(dom: HTMLElement, onGizmo: (obj: THREE.Object3D, dragging: boolean) => void): boolean {
    if (this.orbitDom === dom) return false;
    this.orbit?.dispose();
    if (this.gizmo) {
      // Take the old arrows out of the scene too, or they linger as a ghost after switching views
      this.gizmo.detach();
      this.scene.remove(this.gizmo.getHelper());
      this.gizmo.dispose();
    }
    this.orbitDom = dom;
    this.orbit = new OrbitControls(this.orbitCam, dom);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.12;
    this.orbit.screenSpacePanning = true;
    this.orbit.zoomSpeed = 1.2;
    this.orbit.target.set(0, 0, -2000);
    this.gizmo = new TransformControls(this.orbitCam, dom);
    this.gizmo.setSize(0.8);
    this.gizmo.addEventListener('dragging-changed', (e) => {
      if (this.orbit) this.orbit.enabled = !e.value;
      onGizmo(this.proxy, Boolean(e.value));
    });
    this.gizmo.addEventListener('objectChange', () => onGizmo(this.proxy, true));
    this.scene.add(this.gizmo.getHelper());
    return true;
  }

  setSize(w: number, h: number, dpr: number) {
    this.renderer.setPixelRatio(Math.min(2, dpr));
    this.renderer.setSize(w, h, false);
  }

  /* ---------------------------------------------------------------- sync -- */

  sync(project: Project) {
    this.project = project;
    const seen = new Set<string>();
    for (const layer of project.layers) {
      seen.add(layer.id);
      let node = this.layers.get(layer.id);
      const key = pieceKey(layer, project);
      const size = sourceSize(layer, project);
      if (!node) {
        node = this.makeNode(layer.id);
        this.layers.set(layer.id, node);
      }
      node.text = layer.source.kind === 'text';
      const scroll = layer.source.kind === 'text' && layer.source.style === 'scroll';
      if (node.scroll !== scroll) {
        node.scroll = scroll;
        node.size = { w: 0, h: 0 };
        // Its rolls overlap themselves, so it keeps its depth to hide the inner turns
        node.mesh.material.depthWrite = scroll;
        for (const m of [node.mesh.material, node.shadow.material]) m.uniforms.scrollOn.value = scroll ? 1 : 0;
      }
      if (layer.source.kind === 'windows') {
        if (node.key !== key) {
          node.key = key;
          this.makeLive(node, layer.source.w, layer.source.h, layer.source.paper);
        }
      } else if (node.live) {
        node.live.page.tex.dispose();
        node.mesh.material.uniforms.pageMap.value = null;
        node.mesh.material.uniforms.pageOn.value = 0;
        node.live = null;
        node.key = '';
      }
      if (node.size.w !== size.w || node.size.h !== size.h || node.pivot !== layer.pivot) {
        node.size = size;
        node.pivot = layer.pivot;
        this.resize(node);
      }
      if (node.key !== key && layer.source.kind !== 'windows') {
        node.key = key;
        const want = key;
        buildPiece(layer, project)
          .then((piece) => {
            if (node!.key !== want || node!.live) return;
            node!.piece = piece;
            // Text is measured again once its faces have loaded: fit the plane to what was drawn
            if (Math.abs(piece.size.w - node!.size.w) > 0.5 || Math.abs(piece.size.h - node!.size.h) > 0.5) {
              node!.size = { ...piece.size };
              this.resize(node!);
            }
            const old = node!.tex;
            this.endCount(node!);
            const tex = new THREE.CanvasTexture(piece.canvas);
            node!.tex = tex;
            tex.colorSpace = THREE.NoColorSpace;
            tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
            tex.generateMipmaps = true;
            tex.minFilter = THREE.LinearMipmapLinearFilter;
            for (const m of [node!.mesh.material, node!.shadow.material]) {
              m.uniforms.map.value = tex;
              m.uniforms.ready.value = 1;
            }
            old?.dispose();
            const oldBack = node!.mesh.material.uniforms.backMap.value as THREE.Texture | null;
            let back: THREE.CanvasTexture | null = null;
            if (piece.back) {
              back = new THREE.CanvasTexture(piece.back);
              back.colorSpace = THREE.NoColorSpace;
              back.anisotropy = tex.anisotropy;
              back.minFilter = THREE.LinearMipmapLinearFilter;
            }
            node!.mesh.material.uniforms.backMap.value = back;
            oldBack?.dispose();
            this.onPieceReady?.();
          })
          .catch(() => {});
      }
    }
    for (const [id, node] of this.layers) {
      if (seen.has(id)) continue;
      this.scene.remove(node.root);
      node.mesh.geometry.dispose();
      node.shadow.geometry.dispose();
      // While it counts, its map is the count's, so its piece's goes too
      node.count?.tex.dispose();
      node.tex?.dispose();
      (node.mesh.material.uniforms.map.value as THREE.Texture | null)?.dispose();
      (node.mesh.material.uniforms.backMap.value as THREE.Texture | null)?.dispose();
      node.mesh.material.dispose();
      node.shadow.material.dispose();
      this.unhang(node);
      this.layers.delete(id);
    }
    this.syncPath(project);
  }

  /**
   * Frees the canvas behind every piece that's on the GPU: once uploaded, its
   * texture is all that's drawn, and a phone can't hold both. Pieces the genre
   * windows draw from are kept. A piece needed again is built again; a lost
   * WebGL context builds them all again (rebuild).
   */
  releaseCanvases() {
    const done: Piece[] = [];
    // Every texture up first: two layers can share one piece's canvas
    for (const node of this.layers.values()) {
      const piece = node.piece;
      if (!piece || !node.tex || node.tex.image !== piece.canvas || piece.canvas.width <= 1 || windowsUse(piece.key)) continue;
      this.renderer.initTexture(node.tex);
      const back = node.mesh.material.uniforms.backMap.value as THREE.Texture | null;
      if (back) this.renderer.initTexture(back);
      done.push(piece);
    }
    for (const piece of done) {
      for (const c of [piece.canvas, piece.back]) {
        if (!c) continue;
        c.width = 1;
        c.height = 1;
      }
    }
    forgetPieces();
  }

  /** Builds every piece again (after a lost WebGL context, whose textures went with it) */
  rebuild() {
    if (!this.project) return;
    for (const node of this.layers.values()) if (!node.live) node.key = '';
    this.sync(this.project);
  }

  /** Gives a windows layer its own canvas, drawn each frame in pose() */
  private makeLive(node: LayerNode, w: number, h: number, paper?: string) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * WINDOWS_PX);
    canvas.height = Math.round(h * WINDOWS_PX);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = paper ?? kitOf(this.project ?? {}).paper;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const texOf = (c: HTMLCanvasElement) => {
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.NoColorSpace;
      // Redrawn every frame: no mipmaps to rebuild each time
      t.generateMipmaps = false;
      t.minFilter = THREE.LinearFilter;
      return t;
    };
    const tex = texOf(canvas);
    const pageCanvas = document.createElement('canvas');
    pageCanvas.width = canvas.width;
    pageCanvas.height = canvas.height;
    const page = { canvas: pageCanvas, ctx: pageCanvas.getContext('2d')!, tex: texOf(pageCanvas) };
    const old = node.mesh.material.uniforms.map.value as THREE.Texture | null;
    for (const m of [node.mesh.material, node.shadow.material]) {
      m.uniforms.map.value = tex;
      m.uniforms.ready.value = 1;
    }
    old?.dispose();
    node.live?.page.tex.dispose();
    node.mesh.material.uniforms.pageMap.value = page.tex;
    node.mesh.material.uniforms.pageOn.value = 0;
    node.piece = null;
    node.live = { canvas, ctx, tex, page, drawn: '' };
  }

  /**
   * Draws a windows layer as it stands at time t (idle loops at idleT), once
   * per moment however many panes pose it. Stepping through the top genre's
   * window plays across a window travel to the next screen.
   */
  private drawLive(node: LayerNode, layer: Layer, project: Project, sample: Record<string, string>, t: number, idleT: number) {
    const live = node.live;
    if (!live || layer.source.kind !== 'windows') return;
    // A scene with no page over it has no paper for the shader to surface
    if (layer.source.scene === 'archetype') {
      node.mesh.material.uniforms.pageOn.value = 0;
      return this.drawScene(live, layer, project, sample, t, idleT);
    }
    if (layer.source.scene === 'bars') return this.drawBars(node, live, layer, project, sample, t, idleT);
    const u = windowEnterAt(project, layer, t);
    const { w, h } = layer.source;
    const kit = kitOf(project);
    const paper = this.pagePaper(layer);
    const look = { ...this.lookPx };
    const key = `${paper}|${idleT}|${u}|${look.x}|${look.y}`;
    if (live.drawn === key) return;
    live.drawn = key;
    renderWindows(live.ctx, {
      W: w,
      H: h,
      kit: { ...kit, paper },
      // A sheet widened for a wide frame keeps its windows where they were
      inner: layer.source.content ? layer.source.content / w : undefined,
      ...this.pageOut(node, paper, w, h),
      slots: windowSlots(project, sample),
      // Stepping in goes through the top genre's window, wherever it stands
      active: u > 0 ? Math.max(0, doorOrder(sample).indexOf(0)) : null,
      u,
      time: idleT,
      px: live.canvas.width / w,
      look,
      // The world's frame light falls over this canvas, so it draws none of its own
      light: false,
      onReady: () => (live.drawn = ''),
    });
    live.tex.needsUpdate = true;
  }

  /**
   * The paper a windows page is made of: the blank page's, the one the last
   * wipe left, so the page reads as that same sheet with holes torn in it.
   */
  private pagePaper(layer: Layer) {
    const own = layer.source.kind === 'windows' ? layer.source.paper : undefined;
    return this.wiped.paper ?? own ?? kitOf(this.project ?? {}).paper;
  }

  /**
   * renderWindows options that draw a windows page bare and once more alone,
   * and set the shader to surface it as the blank page is: same paper, same
   * grain and browned edges, no frame light and no grade.
   */
  private pageOut(node: LayerNode, paper: string, w: number, h: number) {
    const live = node.live!;
    const u = node.mesh.material.uniforms;
    u.pageOn.value = 1;
    u.pagePaper.value.copy(rawColor(paper));
    u.pageSize.value.set(w, h);
    return {
      pageTo: live.page.ctx,
      onView: (v: { cx: number; cy: number; kp: number }) => {
        u.pageView.value.set(v.cx, v.cy, v.kp);
        live.page.tex.needsUpdate = true;
      },
    };
  }

  /** The reader's archetype scene, full frame with no page over it, pushing in as its screen arrives */
  private drawScene(live: NonNullable<LayerNode['live']>, layer: Layer, project: Project, sample: Record<string, string>, t: number, idleT: number) {
    if (layer.source.kind !== 'windows') return;
    const kit = sceneKitOf(project);
    const template = sceneFor(kit, sample.archetypeId ?? '');
    const u = revealAt(project, layer, template, t);
    const look = { ...this.lookPx };
    const key = `scene|${template?.id ?? ''}|${idleT}|${u}|${look.x}|${look.y}`;
    if (live.drawn === key) return;
    live.drawn = key;
    const { w, h } = layer.source;
    renderWindows(live.ctx, {
      W: w,
      H: h,
      kit: { ...kit, paper: template?.backdrop ?? kit.paper },
      inner: layer.source.content ? layer.source.content / w : undefined,
      slots: [{ template, genre: nameOfArchetype(sample.archetypeId ?? ''), book: project }],
      active: 0,
      u,
      time: idleT,
      px: live.canvas.width / w,
      page: false,
      noun: 'scene',
      look,
      // The world's frame light falls over this canvas, so it draws none of its own
      light: false,
      onReady: () => (live.drawn = ''),
    });
    live.tex.needsUpdate = true;
  }

  /** The top genres as bars torn through the page, zooming out of the top genre's scene across a window travel to its screen */
  private drawBars(node: LayerNode, live: NonNullable<LayerNode['live']>, layer: Layer, project: Project, sample: Record<string, string>, t: number, idleT: number) {
    if (layer.source.kind !== 'windows') return;
    const u = zoomOutAt(project, layer, t);
    const stretch = reducedMotion() ? null : jostleAt(project, layer, t, barWidths(sample));
    const data = [1, 2, 3, 4, 5].map((n) => `${sample[`genre${n}`] ?? ''}:${sample[`genre${n}Pct`] ?? ''}`).join('|');
    const paper = this.pagePaper(layer);
    const look = { ...this.lookPx };
    const key = `bars|${paper}|${data}|${idleT}|${u}|${stretch?.join(',') ?? ''}|${look.x}|${look.y}`;
    if (live.drawn === key) return;
    live.drawn = key;
    const { w, h } = layer.source;
    const inner = layer.source.content ? layer.source.content / w : 1;
    const { kit, slots, insideKp } = barsScene(project, sample, w, h, inner);
    renderWindows(live.ctx, {
      W: w,
      H: h,
      kit: { ...kit, paper },
      ...this.pageOut(node, paper, w, h),
      slots,
      active: u > 0 ? 0 : null,
      u,
      time: idleT,
      px: live.canvas.width / w,
      shape: 'pane',
      inner,
      ...(stretch ? { stretch } : {}),
      insideKp,
      look,
      // The world's frame light falls over this canvas, so it draws none of its own
      light: false,
      onReady: () => (live.drawn = ''),
    });
    live.tex.needsUpdate = true;
  }

  private makeNode(id: string): LayerNode {
    const root = new THREE.Group();
    const hinge = new THREE.Group();
    const geo = new THREE.PlaneGeometry(1, 1);
    const mesh = new THREE.Mesh(geo, makeMaterial(0));
    const shadow = new THREE.Mesh(geo.clone(), makeMaterial(0.35));
    mesh.userData.layerId = id;
    const outline = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-0.5, -0.5, 0), new THREE.Vector3(0.5, -0.5, 0), new THREE.Vector3(0.5, 0.5, 0), new THREE.Vector3(-0.5, 0.5, 0)]),
      new THREE.LineBasicMaterial({ color: SELECT, depthTest: false, transparent: true }),
    );
    outline.renderOrder = 9;
    outline.visible = false;
    hinge.add(shadow, mesh, outline);
    root.add(hinge);
    this.scene.add(root);
    return { id, root, hinge, mesh, shadow, outline, key: '', size: { w: 0, h: 0 }, piece: null, pivot: 'center', text: false, scroll: false, tex: null, count: null, live: null, hang: null };
  }

  private resize(node: LayerNode) {
    const { w, h } = node.size;
    node.mesh.geometry.dispose();
    // A scroll's sheet bends along its length, so it needs rows fine enough to wind round a tight roll
    node.mesh.geometry = node.scroll ? new THREE.PlaneGeometry(w, h, Math.min(900, Math.max(64, Math.ceil(w / 1.2))) * 2, 1) : new THREE.PlaneGeometry(w, h);
    node.outline.scale.set(w, h, 1);
    // Hinge sits at the pivot; the paper hangs off it
    const off = { center: [0, 0], bottom: [0, -h / 2], top: [0, h / 2], left: [-w / 2, 0], right: [w / 2, 0] }[node.pivot];
    node.hinge.position.set(off[0], off[1], 0);
    for (const o of [node.mesh, node.outline]) o.position.set(-off[0], -off[1], 0);
    node.shadow.position.set(-off[0], -off[1], SHADOW_Z);
  }

  private syncPath(project: Project) {
    const key = JSON.stringify([project.screens, project.focal, project.frame]);
    if (key === this.pathKey) return;
    this.pathKey = key;
    for (const child of [...this.helpers.children]) {
      if (child.name === 'grid') continue;
      this.helpers.remove(child);
      child.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose?.();
        (m.material as THREE.Material | undefined)?.dispose?.();
      });
    }
    this.frustums.clear();
    for (const child of [...this.live.children]) {
      this.live.remove(child);
      child.traverse((o) => (o as THREE.Mesh).geometry?.dispose?.());
    }
    this.live.add(this.frustum(project, { x: 0, y: 0, z: 0, roll: 0 }, '#e07b4f', 1));
    // The flight path, with a bead every tenth of a second: bunched beads = slow, spread = fast
    const samples = samplePath(project, 1 / 30);
    if (samples.length > 1) {
      const pts = samples.map((s) => new THREE.Vector3(s.pose.x, s.pose.y, s.pose.z));
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.85 }));
      line.name = 'path';
      this.helpers.add(line);
      const beads = samples.filter((_, i) => i % 3 === 0).map((s) => new THREE.Vector3(s.pose.x, s.pose.y, s.pose.z));
      const dots = new THREE.Points(
        new THREE.BufferGeometry().setFromPoints(beads),
        new THREE.PointsMaterial({ color: ACCENT, size: 5, sizeAttenuation: false, transparent: true, opacity: 0.9 }),
      );
      dots.name = 'beads';
      this.helpers.add(dots);
    }
    project.screens.forEach((s, i) => {
      const g = this.frustum(project, s.camera, '#ece6da', 0.55);
      g.userData.screenId = s.id;
      const tag = label(`${i + 1}  ${s.name}`);
      tag.position.set(s.camera.x, s.camera.y + (project.frame.h / 2) * 1.2 + 140, s.camera.z - project.focal);
      g.add(tag);
      this.helpers.add(g);
      this.frustums.set(s.id, g);
    });
  }

  /** A camera drawn as a pyramid to its frame, which sits at focal distance. */
  private frustum(project: Project, cam: CameraPose, color: string, opacity: number) {
    const { w, h } = project.frame;
    const F = project.focal;
    const g = new THREE.Group();
    const o = new THREE.Vector3(0, 0, 0);
    const c = [
      new THREE.Vector3(-w / 2, -h / 2, -F),
      new THREE.Vector3(w / 2, -h / 2, -F),
      new THREE.Vector3(w / 2, h / 2, -F),
      new THREE.Vector3(-w / 2, h / 2, -F),
    ];
    const seg = [o, c[0], o, c[1], o, c[2], o, c[3], c[0], c[1], c[1], c[2], c[2], c[3], c[3], c[0]];
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: true });
    const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(seg), mat);
    lines.userData.isFrustum = true;
    // An invisible card across the frame, so clicking the frame selects the screen
    const hit = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide }));
    hit.position.z = -F;
    hit.userData.frustumHit = true;
    g.add(lines, hit);
    g.position.set(cam.x, cam.y, cam.z);
    g.rotation.z = (cam.roll * Math.PI) / 180;
    return g;
  }

  /* -------------------------------------------------------------- render -- */

  /** Poses every layer for time t, seen from `eye` (for haze and fly-through fades). Idle loops run on `idleT`, t unless told otherwise. */
  pose(t: number, eye: CameraPose, selected: string[], fadeNear: boolean, idleT = t, restT = t) {
    const project = this.project;
    if (!project) return;
    const F = project.focal;
    // With reduced motion a scroll stays open where it was set, rather than rolling away and lying down
    if (reducedMotion()) restT = Number.NEGATIVE_INFINITY;
    this.wiped = wipedAt(project, t);
    this.posedAt = t;
    // Far layers fade into the blank page once a wipe has left one
    const bg = this.wiped.paper ? rawColor(this.wiped.paper) : new THREE.Color(project.background);
    const grade = this.compare ? undefined : lookAt(project.gradeKeys, project.grade, project.screens, t);
    const sample = sampleOf(project);
    // A screen this reader skips is flown straight past: its scenery stays, its words and books don't
    const skipped = skippedScreens(project, sample);
    const lit: { node: LayerNode; layer: Layer; z: number; rot: number; scale: number }[] = [];
    for (const layer of project.layers) {
      const node = this.layers.get(layer.id);
      if (!node) continue;
      const p = cuePose(project, layer, turnPose(project, layer, poseAt(layer, project.screens, t, true, idleT), t), t, restT);
      // A page wipe clears what came before it from view, but keeps it in the book
      // So does the reader's data: a layer that doesn't pass its "show when", or a cover slot with no book
      const noBook = layer.source.kind === 'cover' && !coverBook(layer.source.slot, sample).title;
      const skippedData = !!layer.screen && skipped.has(layer.screen) && (layer.source.kind === 'text' || layer.source.kind === 'cover');
      node.root.visible = !layer.hidden && !this.wiped.layers.has(layer.id) && passes(layer, sample) && !noBook && !skippedData && !pageSheetHidden(project, layer, t);
      if (node.live && node.root.visible) this.drawLive(node, layer, project, sample, t, idleT);
      node.root.position.set(p.x, p.y + (this.nudges.get(layer.id) ?? 0) * ((eye.z - p.z) / project.focal), p.z);
      node.root.rotation.set(0, 0, (p.rotation * Math.PI) / 180);
      node.root.scale.set(p.scale, p.scale, 1);
      node.hinge.rotation.set((-p.tiltX * Math.PI) / 180, (p.tiltY * Math.PI) / 180, 0, 'XYZ');
      const d = eye.z - p.z;
      // Paper you fly through dissolves instead of filling the screen with blur
      let fade = this.fades.get(layer.id) ?? 1;
      // Only what's about to touch the lens fades, so close-ups of small pieces stay solid
      if (fadeNear) fade *= d <= F * 0.015 ? 0 : d < F * 0.08 ? (d - F * 0.015) / (F * 0.065) : 1;
      const hazeAmt = Math.min(0.85, Math.max(0, (d / F - 1.2) / 5) * project.haze);
      const reveal = Math.min(1, Math.max(0, p.reveal)) * fillOf(layer, sample);
      const from = { left: 0, right: 1, bottom: 2, top: 3, center: 4 }[layer.pivot];
      for (const m of [node.mesh.material, node.shadow.material]) {
        m.uniforms.opacity.value = p.opacity * fade;
        m.uniforms.reveal.value = reveal;
        m.uniforms.revealFrom.value = from;
        m.uniforms.haze.value = bg;
        m.uniforms.hazeAmt.value = hazeAmt;
      }
      if (node.scroll) this.scrollShape(node, reducedMotion() ? 1 : (unfurlAt(project, layer, t, restT) ?? 1));
      if (node.text && !this.countsHeld) this.count(node, layer, project, t);
      node.shadow.material.uniforms.shadow.value = layer.shadow;
      node.shadow.visible = layer.shadow > 0.01;
      if (node.root.visible) lit.push({ node, layer, z: p.z, rot: (p.rotation * Math.PI) / 180, scale: p.scale });
      this.hangFrom(node, layer, p, eye, p.opacity * fade, idleT);
      const mm = node.mesh.material.uniforms;
      packAdjust(this.compare ? undefined : lookAt(layer.looks, layer.adjust, project.screens, t), [mm.adjA.value, mm.adjB.value, mm.adjC.value]);
      // An archetype scene is graded in its own editor, so the book's grade doesn't darken it a second time
      packAdjust(isScene(layer) ? undefined : grade, [mm.gradeA.value, mm.gradeB.value, mm.gradeC.value]);
      node.outline.visible = selected.includes(layer.id);
    }
    this.light(lit, project, eye);
  }

  /**
   * Hangs a layer on its string: from above the top of the frame (as the story camera
   * sees it, at the layer's depth) straight down to the layer's centre, bending as the
   * layer moves. The spring steps on the idle clock, so a second pose in one frame (a
   * page turn's) or a scrub back leaves it be.
   */
  private hangFrom(node: LayerNode, layer: Layer, p: { x: number; y: number; z: number }, eye: CameraPose, opacity: number, idleT: number) {
    const project = this.project!;
    if (!layer.hang) return this.unhang(node);
    let h = node.hang;
    if (!h) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(STRING.segments * 2 * 3), 3));
      const idx: number[] = [];
      for (let i = 0; i < STRING.segments - 1; i++) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
      geo.setIndex(idx);
      const mat = new THREE.MeshBasicMaterial({ color: rawColor(STRING.color), transparent: true, depthWrite: false, side: THREE.DoubleSide });
      h = node.hang = { mesh: new THREE.Mesh(geo, mat), last: null, bend: 0, vel: 0, side: hash(layer.id) < 0.5 ? -1 : 1 };
      h.mesh.frustumCulled = false;
      this.scene.add(h.mesh);
    }
    const F = project.focal;
    const d = eye.z - p.z;
    const px = d / F;
    const roll = (eye.roll * Math.PI) / 180, cos = Math.cos(roll), sin = Math.sin(roll);
    const cy = -(p.x - eye.x) * sin + (p.y - eye.y) * cos;
    const topY = (project.frame.h / 2) * px * (1 + STRING.above * 2);
    const len = (topY - cy) / px;
    h.mesh.visible = node.root.visible && d > 0 && len > 1 && opacity > 0.01;

    const dt = h.last ? idleT - h.last.t : 0;
    if (dt > 1e-4) {
      if (dt < 0.25) {
        const vx = (p.x - h.last!.x) / px / dt, vy = (p.y - h.last!.y) / px / dt;
        const fast = Math.hypot(vx, vy) > 2500;
        const most = Math.min(STRING.cap, Math.max(0, len) * STRING.most);
        const want = fast ? 0 : Math.max(-most, Math.min(most, -vx * STRING.sway + h.side * Math.max(0, vy) * STRING.slack));
        for (let left = dt; left > 1e-6; left -= 1 / 120) {
          const step = Math.min(left, 1 / 120);
          h.vel += (STRING.k * (want - h.bend) - STRING.c * h.vel) * step;
          h.bend += h.vel * step;
        }
        h.bend = Math.max(-most * 1.5, Math.min(most * 1.5, h.bend));
      }
      h.last = { x: p.x, y: p.y, t: idleT };
    } else if (!h.last || dt < -1e-4) h.last = { x: p.x, y: p.y, t: idleT };
    if (!h.mesh.visible) return;

    h.mesh.material.opacity = STRING.opacity * opacity;
    h.mesh.position.set(p.x, p.y, p.z + STRING.z);
    const top = { x: 0, y: topY - cy };
    const ctrl = { x: 2 * h.bend * px, y: top.y / 2 };
    const half = (STRING.width / 2) * px;
    const pos = h.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const n = STRING.segments;
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1), a = (1 - u) * (1 - u), b = 2 * u * (1 - u);
      const x = b * ctrl.x, y = a * top.y + b * ctrl.y;
      let tx = 2 * (1 - u) * ctrl.x - 2 * u * ctrl.x, ty = 2 * (1 - u) * (ctrl.y - top.y) - 2 * u * ctrl.y;
      const tl = Math.hypot(tx, ty) || 1;
      tx /= tl;
      ty /= tl;
      for (const [k, sgn] of [[0, -1], [1, 1]] as const) {
        const lx = x - ty * half * sgn, ly = y + tx * half * sgn;
        pos.setXYZ(2 * i + k, lx * cos - ly * sin, lx * sin + ly * cos, 0);
      }
    }
    pos.needsUpdate = true;
  }

  private unhang(node: LayerNode) {
    const h = node.hang;
    if (!h) return;
    this.scene.remove(h.mesh);
    h.mesh.geometry.dispose();
    h.mesh.material.dispose();
    node.hang = null;
  }

  /** Draws text's numbers as far as they've counted at t, or puts its finished piece back once they've landed */
  private count(node: LayerNode, layer: Layer, project: Project, t: number) {
    const k = this.counting && node.root.visible && !reducedMotion() && node.piece?.key === node.key ? countAt(project, layer, t) : null;
    const c = k != null && k < 1 ? countedText(layer, project, k) : null;
    if (!c) return this.endCount(node);
    if (node.count?.shown === c.shown) return;
    const canvas = drawCounted(layer, c.L);
    if (node.count && node.count.tex.image.width === canvas.width && node.count.tex.image.height === canvas.height) {
      node.count.tex.image = canvas;
      node.count.tex.needsUpdate = true;
    } else {
      node.count?.tex.dispose();
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.NoColorSpace;
      tex.minFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      node.count = { shown: c.shown, tex };
    }
    node.count.shown = c.shown;
    for (const m of [node.mesh.material, node.shadow.material]) m.uniforms.map.value = node.count.tex;
  }

  private endCount(node: LayerNode) {
    if (!node.count) return;
    node.count.tex.dispose();
    node.count = null;
    for (const m of [node.mesh.material, node.shadow.material]) m.uniforms.map.value = node.tex;
  }

  /**
   * Rolls a scroll's sheet `open` of the way open (0 shut, 1 flat): it's
   * rolled in from both sides to the middle, and the two rolls part,
   * thinning as they let paper out, until the last of each edge lays down.
   * They lie toward you, showing the sheet's back.
   */
  private scrollShape(node: LayerNode, open: number) {
    const { w, h } = node.size;
    if (!w || !h) return;
    const r = scrollRoll(w);
    const k = r.thick / Math.PI;
    const half = w / 2;
    // Shut, the two rolls meet in the middle, holding nearly all the sheet
    const F0 = rollRadius(r, half - rollRadius(r, half));
    const F = F0 + (half - F0) * Math.min(1, Math.max(0, open));
    const R = rollRadius(r, half - F);
    const mu = node.mesh.material.uniforms, su = node.shadow.material.uniforms;
    mu.scrollA.value.set(w, h, k, 0);
    mu.scrollB.value.set(F, R);
    su.scrollA.value.set(w, h, k, 0);
    su.scrollSil.value.set(F + Math.min(R, half - F), F / w, 0, 0);
  }

  /**
   * Lights each layer as the genre windows do (lightLayer in windows.ts): a
   * wide dark falloff under a long, near-black, nearly hard cast down and
   * right, as far as the layer stands off the one behind, a thin rim of light
   * up and left, and a dimming the further back in its scene it stands.
   *
   * The windows draw all of this in frame px, so it's sized here as frame px
   * seen from the layer's own screen camera (world units per frame px grow
   * with distance), and still grows as the camera flies in. The light is
   * fixed in the world, so the offsets undo the piece's own turn and scale.
   */
  private light(lit: { node: LayerNode; layer: Layer; z: number; rot: number; scale: number }[], project: Project, eye: CameraPose) {
    const F = project.focal;
    const zs = lit.map((l) => l.z).sort((a, b) => a - b);
    // Each screen's scene runs from its front layer to its back one
    const span = new Map<string | null, { front: number; back: number }>();
    for (const { layer, z } of lit) {
      const sp = span.get(layer.screen) ?? { front: -Infinity, back: Infinity };
      span.set(layer.screen, { front: Math.max(sp.front, z), back: Math.min(sp.back, z) });
    }
    for (const { node, layer, z, rot, scale } of lit) {
      const { w, h } = node.size;
      if (!w) continue;
      const sp = span.get(layer.screen)!;
      // A windows layer has already dimmed its own scenery toward their back. Set type never dims, nor falls
      // into the frame's shade: words read in the colour they're set in, wherever they stand (a scroll is paper, and does)
      const type = layer.source.kind === 'text' && layer.source.style !== 'scroll';
      const dims = !node.live && !type && layer.screen != null && sp.front > sp.back;
      node.mesh.material.uniforms.dim.value = dims ? (0.2 * (sp.front - z)) / (sp.front - sp.back) : 0;
      node.mesh.material.uniforms.typeset.value = type ? 1 : 0;
      const amt = layer.shadow;
      if (amt <= 0.01) continue;
      // World units per frame px, from the camera the layer was placed for (or the one in front of it, or the eye)
      const own = project.screens.find((sc) => sc.id === layer.screen)?.camera;
      const cam = own ?? project.screens.map((sc) => sc.camera).filter((c) => c.z > z).sort((a, b) => a.z - b.z)[0] ?? eye;
      const unit = Math.max(0.05, (cam.z - z) / F);
      // The nearest layer behind (zs is ascending, so the last one below z)
      let behind = -Infinity;
      for (const b of zs) if (b < z - 0.01) behind = b;
      const gap = Math.min(CAST.openGap, z - behind);
      const on = Math.min(1, amt * 2);
      const off = Math.min(CAST.max, CAST.base + gap * CAST.perGap) * (0.3 + amt * 0.7) * INSIDE * unit;
      // Softness only loosens the cast; at the default it's the windows' nearly hard edge
      // A scroll lies close on whatever's behind it, so its shadow is gentler than cut paper's
      const soft = node.scroll ? Math.max(0.5, layer.softness ?? SOFTNESS) : (layer.softness ?? SOFTNESS);
      const castBlur = Math.max(0.6 * unit, off * (0.07 + 0.73 * soft * soft));
      const fallBlur = off * 1.2;
      const rim = RIM * unit;
      // World offsets (x right, y up) to the piece's uv
      const c = Math.cos(-rot), s = Math.sin(-rot);
      const uvOf = (out: THREE.Vector2, dx: number, dy: number) => out.set((dx * c - dy * s) / scale / w, (dx * s + dy * c) / scale / h);
      const u = node.shadow.material.uniforms;
      uvOf(u.fallOff.value, off * 0.45, -off * 0.8);
      uvOf(u.castOff.value, off * 0.55, -off);
      uvOf(u.rimOff.value, -rim * 0.7, rim);
      u.fallBlur.value.set(fallBlur / scale / w, fallBlur / scale / h);
      u.castBlur.value.set(castBlur / scale / w, castBlur / scale / h);
      u.fallA.value = 0.65 * on * (node.scroll ? 0.5 : 1);
      u.castA.value = Math.min(0.97, 0.5 + amt * 0.47) * (node.scroll ? 0.45 : 1);
      // Parchment has no cut edge to catch the light
      u.rimA.value = node.scroll ? 0 : 0.5 * on;
      u.dim.value = 0;
      // The plane reaches past the piece far enough for the furthest tier to land and fall off
      const pad = (off + fallBlur + rim) / scale + 2;
      u.padUv.value.set(pad / w, pad / h);
      const pv = { center: [0, 0], bottom: [0, -h / 2], top: [0, h / 2], left: [-w / 2, 0], right: [w / 2, 0] }[node.pivot];
      node.shadow.scale.set(w + pad * 2, h + pad * 2, 1);
      node.shadow.position.set(-pv[0], -pv[1], SHADOW_Z);
    }
  }

  /** Sets the story camera: looking down −z from `cam`, with the board's pan and zoom as an off-axis frustum. */
  aimScreen(cam: CameraPose, pane: Rect, board: Board) {
    const project = this.project;
    if (!project) return;
    const F = project.focal;
    const k = board.zoom;
    const n = 2;
    this.board = board;
    const c = this.screenCam;
    const { yaw, pitch } = this.lookFlat ? { yaw: 0, pitch: 0 } : this.lookOffset;
    if (Math.abs(yaw) > 1e-4 || Math.abs(pitch) > 1e-4) {
      // Orbit gently around the screen's focal plane so foreground/midground/background separate in 3D
      const rollRad = (cam.roll * Math.PI) / 180;
      const sx = Math.sin(yaw) * F * 0.42;
      const sy = Math.sin(pitch) * F * 0.34;
      const ox = sx * Math.cos(rollRad) - sy * Math.sin(rollRad);
      const oy = sx * Math.sin(rollRad) + sy * Math.cos(rollRad);
      const oz = (Math.cos(yaw) * Math.cos(pitch) - 1) * F * 0.42;
      c.position.set(cam.x + ox, cam.y + oy, cam.z + oz);
      c.up.set(-Math.sin(rollRad), Math.cos(rollRad), 0);
      c.lookAt(cam.x, cam.y, cam.z - F);
    } else {
      c.position.set(cam.x, cam.y, cam.z);
      c.up.set(0, 1, 0);
      c.rotation.set(0, 0, (cam.roll * Math.PI) / 180);
    }
    c.near = n;
    c.far = 2e6;
    c.updateMatrixWorld();
    const left = (-(pane.w / 2 + board.x) / k) * (n / F);
    const right = ((pane.w / 2 - board.x) / k) * (n / F);
    const top = ((pane.h / 2 + board.y) / k) * (n / F);
    const bottom = (-(pane.h / 2 - board.y) / k) * (n / F);
    c.projectionMatrix.makePerspective(left, right, top, bottom, n, c.far);
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    // Where the frame lands, in NDC, for the light that falls across it
    const fw = (project.frame.w / 2) * (n / F), fh = (project.frame.h / 2) * (n / F);
    FRAME_LIGHT.lightFrame.value.set(-(left + right) / (right - left), -(top + bottom) / (top - bottom), (2 * fw) / (right - left), (2 * fh) / (top - bottom));
    FRAME_LIGHT.lightSize.value.set(project.frame.w, project.frame.h);
    FRAME_LIGHT.lightOn.value = 1;
  }

  render(kind: PaneKind, pane: Rect, canvasH: number, opts: { showHelpers: boolean; eye: CameraPose; gizmoOn: boolean }) {
    const r = this.renderer;
    const y = canvasH - pane.y - pane.h;
    r.setViewport(pane.x, y, pane.w, pane.h);
    r.setScissor(pane.x, y, pane.w, pane.h);
    const bg = this.project?.background ?? '#1b1915';
    r.setClearColor(kind === 'screen' ? new THREE.Color(bg) : new THREE.Color('#121110'));
    r.clear();
    if (kind === 'screen') this.drawBlank(pane);
    this.helpers.visible = kind === 'orbit' && opts.showHelpers;
    this.live.visible = kind === 'orbit';
    if (this.gizmo) this.gizmo.getHelper().visible = kind === 'orbit' && opts.gizmoOn;
    if (kind === 'orbit' && this.project) {
      // The camera you're looking through right now, drawn bright
      this.live.position.set(opts.eye.x, opts.eye.y, opts.eye.z);
      this.live.rotation.set(0, 0, (opts.eye.roll * Math.PI) / 180);
      this.orbitCam.aspect = pane.w / pane.h;
      this.orbitCam.updateProjectionMatrix();
      this.orbit?.update();
      FRAME_LIGHT.lightOn.value = 0;
      r.render(this.scene, this.orbitCam);
    } else {
      FRAME_LIGHT.lightOn.value = 1;
      r.render(this.scene, this.screenCam);
    }
  }

  /** The finish pass: what's been drawn, copied off the canvas, and the full-screen quad that draws it back graded */
  private finishTex: THREE.FramebufferTexture | null = null;
  private finishU = finishUniforms();
  /** The time the frame was last posed at, for the finish's blank-page texture */
  private posedAt = 0;
  private finishScene = (() => {
    const scene = new THREE.Scene();
    const quad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({ vertexShader: FINISH_VERT, fragmentShader: FINISH_FRAG, uniforms: this.finishU, depthTest: false, depthWrite: false, toneMapped: false }),
    );
    quad.frustumCulled = false;
    scene.add(quad);
    return scene;
  })();
  private finishCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  /**
   * Lays the book's finish (Project.finish) over the screen pane, once it holds
   * the whole frame (after render and any page turn): every screen graded alike.
   * Held off while comparing, like every other colour.
   */
  finish(pane: Rect, canvasH: number) {
    const f = this.project?.finish;
    if (this.compare || plainFinish(f)) return;
    const r = this.renderer;
    const dpr = r.getPixelRatio();
    const y = canvasH - pane.y - pane.h;
    const bw = Math.max(1, Math.round(pane.w * dpr)), bh = Math.max(1, Math.round(pane.h * dpr));
    if (!this.finishTex || this.finishTex.image.width !== bw || this.finishTex.image.height !== bh) {
      this.finishTex?.dispose();
      this.finishTex = new THREE.FramebufferTexture(bw, bh);
    }
    r.copyFramebufferToTexture(this.finishTex, new THREE.Vector2(Math.round(pane.x * dpr), Math.round(y * dpr)));
    this.finishU.src.value = this.finishTex;
    packFinish(f!, this.finishU, f!.paper === 'blank' ? blankAt(this.project!, this.posedAt) : 0);
    this.finishU.paneSize.value.set(pane.w, pane.h);
    r.setViewport(pane.x, y, pane.w, pane.h);
    r.setScissor(pane.x, y, pane.w, pane.h);
    r.render(this.finishScene, this.finishCam);
  }

  /** After a page wipe, lays the blank page down behind everything in the screen view. Needs the viewport set to the pane. */
  private drawBlank(pane: { w: number; h: number }) {
    const project = this.project;
    if (!project || !this.wiped.paper) return;
    const u = this.blank.material.uniforms;
    u.paneSize.value.set(pane.w, pane.h);
    u.center.value.set(pane.w / 2 + this.board.x, pane.h / 2 - this.board.y);
    u.zoom.value = this.board.zoom;
    u.halfSize.value.set(project.frame.w / 2, project.frame.h / 2);
    u.paper.value.copy(rawColor(this.wiped.paper));
    if (this.backdropFlash > 0.001) {
      // Subtle parchment-slate lightning flash behind the dark graveyard silhouettes
      u.paper.value.lerp(new THREE.Color(0x525763), this.backdropFlash * 0.65);
    }
    this.renderer.render(this.blank, this.curlCam);
  }

  /**
   * Draws a page turn over the screen pane, which must already show the
   * screen it turns to. The screen it leaves is drawn as it was when the turn
   * began, into a texture, then curled off from the turn's corner.
   * Leaves the layers posed (and the camera aimed) for `t` and `eye` again.
   */
  renderPageTurn(turn: PageTurn, pane: Rect, canvasH: number, board: Board, t: number, eye: CameraPose, selected: string[], idleT = t) {
    const project = this.project;
    if (!project || turn.e >= 1) return;
    const r = this.renderer;
    const dpr = r.getPixelRatio();
    const pw = Math.max(1, Math.round(pane.w * dpr)), ph = Math.max(1, Math.round(pane.h * dpr));
    if (!this.pageTarget) this.pageTarget = new THREE.WebGLRenderTarget(pw, ph, { samples: 4 });
    else if (this.pageTarget.width !== pw || this.pageTarget.height !== ph) this.pageTarget.setSize(pw, ph);

    // The leaving page: its keys hold where they were when it started to turn, but its idle loops (sway, float…) keep going
    this.countsHeld = true;
    this.pose(turn.start, turn.from.camera, [], true, idleT);
    this.countsHeld = false;
    this.aimScreen(turn.from.camera, pane, board);
    this.helpers.visible = false;
    this.live.visible = false;
    const gizmo = this.gizmo?.getHelper();
    const gizmoWas = gizmo?.visible ?? false;
    if (gizmo) gizmo.visible = false;
    r.setRenderTarget(this.pageTarget);
    r.setClearColor(this.wiped.paper ? rawColor(this.wiped.paper) : new THREE.Color(project.background));
    r.clear();
    this.drawBlank(pane);
    r.render(this.scene, this.screenCam);
    r.setRenderTarget(null);
    if (gizmo) gizmo.visible = gizmoWas;

    // The curl, over the pane
    const { w, h } = project.frame;
    const e = turn.e;
    const curl = turn.curl;
    // Each turn wavers a little in its own way, like a hand turning it
    let seed = 0;
    for (const ch of turn.to.id) seed = (seed * 31 + ch.charCodeAt(0)) % 997;
    const waver = 3.5 * Math.sin(e * 7.3 + seed) * Math.sin(Math.PI * e);
    const a = ((CURL_ANGLE.start + (CURL_ANGLE.end - CURL_ANGLE.start) * e + waver) * Math.PI) / 180;
    const dir = { x: -Math.cos(a), y: Math.sin(a) };
    // The roll is tight as the corner lifts, loosest mid-turn
    const radius = Math.min(w, h) * (0.035 + 0.075 * Math.sin(Math.PI * Math.min(1, e * 1.15))) * Math.max(0.2, curl.roll);
    // Far enough that the far corner has rolled over (at the roll's loosest, see the cone) and its shadow has cleared the frame
    const far = w * Math.cos(a) + h * Math.sin(a);
    const big = radius * 1.6;
    const fold = e * (far + (Math.PI * big) / 2 + big * 2 + radius * 0.5 + 30);
    const u = this.curl.material.uniforms;
    const flip = FLIP[curl.corner] ?? FLIP.br;
    u.flip.value.set(flip[0], flip[1]);
    u.seed.value = seed;
    // Ease the lift's shading in, so the page doesn't darken the instant the turn starts
    u.appear.value = Math.min(1, e / 0.04);
    u.paper.value.copy(rawColor(curl.paper));
    u.page.value = this.pageTarget.texture;
    u.paneSize.value.set(pane.w, pane.h);
    // The frame's centre in pane px from the bottom, as aimScreen places it
    u.center.value.set(pane.w / 2 + board.x, pane.h / 2 - board.y);
    u.zoom.value = board.zoom;
    u.halfSize.value.set(w / 2, h / 2);
    u.dir.value.set(dir.x, dir.y);
    u.fold.value = fold;
    u.radius.value = radius;
    const y = canvasH - pane.y - pane.h;
    r.setViewport(pane.x, y, pane.w, pane.h);
    r.setScissor(pane.x, y, pane.w, pane.h);
    r.render(this.curl, this.curlCam);

    this.pose(t, eye, selected, true, idleT);
    this.aimScreen(eye, pane, board);
  }

  /** Frames the whole book in the 3D view. */
  aimOrbit(project: Project, force = false) {
    if (this.orbitAimed && !force) return;
    this.orbitAimed = true;
    const box = new THREE.Box3();
    for (const s of project.screens) box.expandByPoint(new THREE.Vector3(s.camera.x, s.camera.y, s.camera.z - project.focal));
    for (const l of project.layers) box.expandByPoint(new THREE.Vector3(l.x, l.y, l.z));
    if (box.isEmpty()) box.set(new THREE.Vector3(-500, -500, -1500), new THREE.Vector3(500, 500, 0));
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3()).length() + 2000;
    this.orbitCam.position.set(center.x + size * 0.8, center.y + size * 0.35, center.z + size * 0.55);
    this.orbit?.target.copy(center);
    this.orbitCam.lookAt(center);
  }

  /* ------------------------------------------------------------- picking -- */

  private raycaster = new THREE.Raycaster();

  /** The topmost layer whose paper (not its transparent margin) is under the pointer. */
  pickLayer(kind: PaneKind, ndc: { x: number; y: number }, exclude: Set<string> = new Set()): string | null {
    const cam = kind === 'screen' ? this.screenCam : this.orbitCam;
    this.raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), cam);
    const meshes = [...this.layers.values()].filter((n) => n.root.visible && !exclude.has(n.id)).map((n) => n.mesh);
    const hits = this.raycaster.intersectObjects(meshes, false);
    // Text in front whose box (not its letters) is under the pointer: picked unless other text's letters are
    let near: string | null = null;
    for (const h of hits) {
      const id = h.object.userData.layerId as string;
      const node = this.layers.get(id);
      if (!node || node.mesh.material.uniforms.opacity.value < 0.05) continue;
      const piece = node.piece;
      if (!piece || !h.uv) return near ?? id;
      const { data, w, h: ah } = piece.alpha;
      const ax = Math.min(w - 1, Math.max(0, Math.floor(h.uv.x * w)));
      const ay = Math.min(ah - 1, Math.max(0, Math.floor((1 - h.uv.y) * ah)));
      if (node.text) {
        // On its letters (give or take a pixel of the small alpha, which thins fine strokes)
        for (let y = Math.max(0, ay - 1); y <= Math.min(ah - 1, ay + 1); y++)
          for (let x = Math.max(0, ax - 1); x <= Math.min(w - 1, ax + 1); x++) if (data[y * w + x] > 24) return id;
        const b = inkBounds(piece.alpha);
        if (!near && b && ax >= b.x0 && ax <= b.x1 && ay >= b.y0 && ay <= b.y1) near = id;
        continue;
      }
      // Paper behind text: the text in front wins, even between its letters
      if (data[ay * w + ax] > 24) return near ?? id;
    }
    return near;
  }

  pickScreen(ndc: { x: number; y: number }): string | null {
    this.raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), this.orbitCam);
    const hits = this.raycaster.intersectObjects([...this.frustums.values()], true);
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o && !o.userData.screenId) o = o.parent;
      if (o) return o.userData.screenId as string;
    }
    return null;
  }

  /** Whether a layer is drawn right now: not hidden, and not cleared by a page wipe. */
  shown(layerId: string) {
    return this.layers.get(layerId)?.root.visible ?? false;
  }

  /** Screen-pane px of a layer's four corners (for handles), or null if it's behind the camera. */
  corners(layerId: string, pane: Rect): { x: number; y: number }[] | null {
    const node = this.layers.get(layerId);
    if (!node) return null;
    node.root.updateMatrixWorld(true);
    const { w, h } = node.size;
    const local = [
      [-w / 2, h / 2],
      [w / 2, h / 2],
      [w / 2, -h / 2],
      [-w / 2, -h / 2],
    ];
    const out: { x: number; y: number }[] = [];
    for (const [x, y] of local) {
      const v = new THREE.Vector3(x, y, 0).applyMatrix4(node.mesh.matrixWorld);
      const viewZ = v.clone().applyMatrix4(this.screenCam.matrixWorldInverse).z;
      if (viewZ > -this.screenCam.near) return null;
      v.project(this.screenCam);
      out.push({ x: ((v.x + 1) / 2) * pane.w, y: ((1 - v.y) / 2) * pane.h });
    }
    return out;
  }

  /** Projects a world point into the screen pane. */
  project3(p: { x: number; y: number; z: number }, pane: Rect) {
    const v = new THREE.Vector3(p.x, p.y, p.z);
    const viewZ = v.clone().applyMatrix4(this.screenCam.matrixWorldInverse).z;
    v.project(this.screenCam);
    return { x: ((v.x + 1) / 2) * pane.w, y: ((1 - v.y) / 2) * pane.h, behind: viewZ > -this.screenCam.near };
  }

  /* -------------------------------------------------------------- gizmo -- */

  attachGizmo(target: { kind: 'layer'; id: string } | { kind: 'screen'; id: string } | null, t: number) {
    const g = this.gizmo;
    const project = this.project;
    if (!g || !project) return;
    if (!target) {
      g.detach();
      return;
    }
    if (target.kind === 'layer') {
      const l = project.layers.find((x) => x.id === target.id);
      if (!l) return g.detach();
      const p = poseAt(l, project.screens, t, false);
      this.proxy.position.set(p.x, p.y, p.z);
    } else {
      const s = project.screens.find((x) => x.id === target.id);
      if (!s) return g.detach();
      this.proxy.position.set(s.camera.x, s.camera.y, s.camera.z);
    }
    this.proxy.userData = target;
    if (g.object !== this.proxy) g.attach(this.proxy);
  }

  focusOrbit(p: { x: number; y: number; z: number }) {
    if (!this.orbit) return;
    const delta = new THREE.Vector3(p.x, p.y, p.z).sub(this.orbit.target);
    this.orbit.target.add(delta);
    this.orbitCam.position.add(delta);
  }

  /** A still of the story camera's view, for thumbnails and posters. */
  snapshot(project: Project, t: number, width = 240) {
    const { w, h } = project.frame;
    const height = Math.round((width * h) / w);
    const rt = new THREE.WebGLRenderTarget(width, height);
    const cam = cameraAt(project, t);
    // A still shows the numbers as they land
    const counting = this.counting;
    this.counting = false;
    this.pose(t, cam, [], true);
    this.counting = counting;
    this.aimScreen(cam, { x: 0, y: 0, w: width, h: height }, { zoom: width / w, x: 0, y: 0 });
    this.helpers.visible = false;
    this.live.visible = false;
    this.renderer.setRenderTarget(rt);
    this.renderer.setViewport(0, 0, width, height);
    this.renderer.setScissor(0, 0, width, height);
    this.renderer.setClearColor(new THREE.Color(project.background));
    this.renderer.clear();
    this.drawBlank({ w: width, h: height });
    this.renderer.render(this.scene, this.screenCam);
    const px = new Uint8Array(width * height * 4);
    this.renderer.readRenderTargetPixels(rt, 0, 0, width, height, px);
    this.renderer.setRenderTarget(null);
    rt.dispose();
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(width, height);
    for (let y = 0; y < height; y++) img.data.set(px.subarray((height - 1 - y) * width * 4, (height - y) * width * 4), y * width * 4);
    ctx.putImageData(img, 0, 0);
    return c;
  }

  dispose() {
    this.orbit?.dispose();
    this.gizmo?.dispose();
    for (const node of this.layers.values()) {
      node.count?.tex.dispose();
      node.tex?.dispose();
      (node.mesh.material.uniforms.map.value as THREE.Texture | null)?.dispose();
      node.mesh.geometry.dispose();
      node.shadow.geometry.dispose();
      this.unhang(node);
    }
    this.pageTarget?.dispose();
    this.finishTex?.dispose();
    this.curl.geometry.dispose();
    this.curl.material.dispose();
    this.blank.geometry.dispose();
    this.blank.material.dispose();
    this.renderer.dispose();
  }
}

export { THREE };
