import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { cameraAt, lookAt, poseAt, samplePath, turnPose, type PageTurn } from './anim';
import { buildPiece, pieceKey, sourceSize, type Piece } from './assets';
import { SOFTNESS, type Adjust, type CameraPose, type Layer, type Project } from './model';

/**
 * The world, drawn with one WebGL context into one canvas that spans the
 * editor's centre. Each pane (the screen view, the 3D view) is a scissored
 * viewport of it, so textures are uploaded once however many views are open.
 */

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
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
// Soft shadow: the shadow plane is padded by padUv around the piece and blurred by blurUv
uniform vec2 padUv;
uniform vec2 blurUv;
uniform float blurBias;
varying vec2 vUv;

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

float alphaAt(vec2 uv) {
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 0.0;
  return texture2D(map, uv, blurBias).a;
}

void main() {
  if (shadow > 0.0) {
    vec2 uv = vUv * (1.0 + 2.0 * padUv) - padUv;
    float a = 0.0;
    if (ready < 0.5) a = 0.0;
    else if (blurUv.x <= 0.0) a = alphaAt(uv);
    else {
      // A golden-angle disc of samples from a blurrier mip level: soft, even falloff
      for (int i = 0; i < 28; i++) {
        float fi = float(i);
        float r = sqrt((fi + 0.5) / 28.0);
        float th = fi * 2.39996;
        a += alphaAt(uv + vec2(cos(th), sin(th)) * r * blurUv);
      }
      a /= 28.0;
    }
    gl_FragColor = vec4(0.07, 0.045, 0.03, a * shadow * opacity);
  } else {
    vec4 c = ready > 0.5 ? texture2D(map, vUv) : vec4(0.86, 0.82, 0.74, 0.25);
    vec3 rgb = adjust(c.rgb, adjA, adjB, adjC);
    rgb = adjust(rgb, gradeA, gradeB, gradeC);
    gl_FragColor = vec4(mix(rgb, haze, hazeAmt), c.a * opacity);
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

const CURL_FRAG = /* glsl */ `
uniform sampler2D page;
uniform vec2 paneSize;
uniform vec2 center;
uniform float zoom;
uniform vec2 halfSize;
uniform vec2 dir;
uniform float fold;
uniform float radius;
uniform vec3 paper;
varying vec2 vUv;

const float PI = 3.14159265;

float sdBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

// How much of a frame px is on the page, anti-aliased to a screen px
float onPage(vec2 q, float aa) { return 1.0 - smoothstep(-aa, aa, sdBox(q, halfSize)); }

vec3 printed(vec2 q) { return texture2D(page, (center + q * zoom) / paneSize).rgb; }

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

// The back of the sheet: paper, with the print showing faintly through
vec3 backOf(vec2 q) { return paper * mix(1.0, 0.72 + 0.28 * luma(printed(q)), 0.35); }

// Premultiplied "over"
vec4 over(vec4 under, vec3 rgb, float a) { return vec4(rgb * a, a) + under * (1.0 - a); }

void main() {
  vec2 p = (vUv * paneSize - center) / zoom;
  float aa = 0.75 / zoom;
  vec2 corner = vec2(halfSize.x, -halfSize.y);
  // Distance in from the corner, across the fold
  float s = dot(p - corner, dir);
  float r = max(radius, 0.5);
  float L = fold;
  vec4 col = vec4(0.0);

  // 1. The curl's shadow on the screen underneath, deepest right under its rim
  {
    float rim = (L - r) - s;
    vec2 q = p + (L - r * PI * 0.5 - s) * dir;
    float there = onPage(q, r * 0.6 + aa);
    float a = 0.42 * there * (1.0 - smoothstep(0.0, r * 1.8 + 6.0, rim)) * smoothstep(-r, 0.0, rim);
    col = over(col, vec3(0.0), a);
  }

  // 2. The page still lying flat, dimming a little as it starts to lift
  {
    float a = onPage(p, aa) * smoothstep(L - aa, L + aa, s);
    float lift = 1.0 - 0.14 * (1.0 - smoothstep(0.0, r * 2.5, s - L));
    col = over(col, printed(p) * lift, a);
  }

  // 3. The turned-over part's shadow, falling down and right onto both pages
  {
    vec2 off = vec2(0.35, -0.55) * r + vec2(1.5, -2.0);
    float blur = r * 0.7 + 3.0;
    vec2 pp = p - off;
    float sp = dot(pp - corner, dir);
    vec2 q = pp + ((2.0 * L - PI * r - sp) - sp) * dir;
    float a = 0.32 * onPage(q, blur) * smoothstep(L - blur, L + blur * 0.5, sp);
    col = over(col, vec3(0.0), a);
  }

  // 4. The roll. Seen from above, its far half (the back of the sheet) hides its near half (the print)
  if (s > L - r - aa && s < L + aa) {
    float k = clamp((L - s) / r, 0.0, 1.0);
    float th = asin(k);
    float edge = smoothstep(L - r - aa, L - r + aa, s);
    // Near half: the printed side, curving away from the light
    vec2 q1 = p + ((L - r * th) - s) * dir;
    float a1 = onPage(q1, aa) * edge;
    col = over(col, printed(q1) * (0.5 + 0.45 * cos(th)), a1);
    // Far half: the back, brightest where it faces up, with a soft sheen along the roll
    float th2 = PI - th;
    vec2 q2 = p + ((L - r * th2) - s) * dir;
    float a2 = onPage(q2, aa) * edge;
    float nz = -cos(th2);
    float shade = 0.62 + 0.36 * nz + 0.14 * exp(-pow((th2 - 0.72 * PI) * 3.2, 2.0));
    col = over(col, backOf(q2) * shade, a2);
  }

  // 5. The turned-over part, lying face down on top
  {
    float u = s - L + PI * r;
    vec2 q = p + ((L - u) - s) * dir;
    float a = onPage(q, aa) * smoothstep(L - aa, L + aa, s);
    float shade = 0.9 + 0.08 * smoothstep(0.0, r * 3.0, s - L);
    col = over(col, backOf(q) * shade, a);
  }

  if (col.a < 0.002) discard;
  gl_FragColor = col;
}`;

/** Where a page turn starts its fold, and how the fold turns as it goes */
const CURL_ANGLE = { start: 34, end: 10 };

const SHADOW_PAD = 0.1;
/** Just behind its piece: layers on one page sit 1.5 apart, so the shadow must land in front of the next one back */
const SHADOW_Z = -0.25;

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
};

export type PaneKind = 'screen' | 'orbit';
export type Rect = { x: number; y: number; w: number; h: number };
export type Board = { zoom: number; x: number; y: number };

const ACCENT = new THREE.Color('#e07b4f');
const SELECT = new THREE.Color('#6aa7ff');

function makeMaterial(shadow: number) {
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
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
      blurUv: { value: new THREE.Vector2() },
      blurBias: { value: 0 },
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
        dir: { value: new THREE.Vector2() },
        fold: { value: 0 },
        radius: { value: 0 },
        // Raw sRGB, like the paper layers' textures, so the back of a page matches them
        paper: { value: new THREE.Color().setStyle('#f4ecdc', THREE.LinearSRGBColorSpace) },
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
  private orbitAimed = false;
  onPieceReady: (() => void) | null = null;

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
      if (node.size.w !== size.w || node.size.h !== size.h || node.pivot !== layer.pivot) {
        node.size = size;
        node.pivot = layer.pivot;
        this.resize(node);
      }
      if (node.key !== key) {
        node.key = key;
        const want = key;
        buildPiece(layer, project)
          .then((piece) => {
            if (node!.key !== want) return;
            node!.piece = piece;
            const old = node!.mesh.material.uniforms.map.value as THREE.Texture | null;
            const tex = new THREE.CanvasTexture(piece.canvas);
            tex.colorSpace = THREE.NoColorSpace;
            tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
            tex.generateMipmaps = true;
            tex.minFilter = THREE.LinearMipmapLinearFilter;
            for (const m of [node!.mesh.material, node!.shadow.material]) {
              m.uniforms.map.value = tex;
              m.uniforms.ready.value = 1;
            }
            old?.dispose();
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
      (node.mesh.material.uniforms.map.value as THREE.Texture | null)?.dispose();
      node.mesh.material.dispose();
      node.shadow.material.dispose();
      this.layers.delete(id);
    }
    this.syncPath(project);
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
    return { id, root, hinge, mesh, shadow, outline, key: '', size: { w: 0, h: 0 }, piece: null, pivot: 'center' };
  }

  private resize(node: LayerNode) {
    const { w, h } = node.size;
    // The shadow plane is bigger than the piece, so its blur has room to fall off
    const pad = Math.max(w, h) * SHADOW_PAD;
    node.mesh.geometry.dispose();
    node.mesh.geometry = new THREE.PlaneGeometry(w, h);
    node.shadow.geometry.dispose();
    node.shadow.geometry = new THREE.PlaneGeometry(w + pad * 2, h + pad * 2);
    node.shadow.material.uniforms.padUv.value.set(pad / w, pad / h);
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

  /** Poses every layer for time t, seen from `eye` (for haze and fly-through fades). */
  pose(t: number, eye: CameraPose, selected: string[], fadeNear: boolean) {
    const project = this.project;
    if (!project) return;
    const F = project.focal;
    const bg = new THREE.Color(project.background);
    const grade = this.compare ? undefined : lookAt(project.gradeKeys, project.grade, project.screens, t);
    for (const layer of project.layers) {
      const node = this.layers.get(layer.id);
      if (!node) continue;
      const p = turnPose(project, layer, poseAt(layer, project.screens, t), t);
      node.root.visible = !layer.hidden;
      node.root.position.set(p.x, p.y, p.z);
      node.root.rotation.set(0, 0, (p.rotation * Math.PI) / 180);
      node.root.scale.set(p.scale, p.scale, 1);
      node.hinge.rotation.set((-p.tiltX * Math.PI) / 180, (p.tiltY * Math.PI) / 180, 0, 'XYZ');
      const d = eye.z - p.z;
      // Paper you fly through dissolves instead of filling the screen with blur
      let fade = 1;
      // Only what's about to touch the lens fades, so close-ups of small pieces stay solid
      if (fadeNear) fade = d <= F * 0.015 ? 0 : d < F * 0.08 ? (d - F * 0.015) / (F * 0.065) : 1;
      const hazeAmt = Math.min(0.85, Math.max(0, (d / F - 1.2) / 5) * project.haze);
      for (const m of [node.mesh.material, node.shadow.material]) {
        m.uniforms.opacity.value = p.opacity * fade;
        m.uniforms.haze.value = bg;
        m.uniforms.hazeAmt.value = hazeAmt;
      }
      const sm = node.shadow.material.uniforms;
      sm.shadow.value = layer.shadow;
      node.shadow.visible = layer.shadow > 0.01;
      if (node.size.w) {
        // Softer shadows fall further: the paper is lifted higher off the page
        const soft = layer.softness ?? SOFTNESS;
        const m = Math.max(node.size.w, node.size.h);
        const r = m * 0.075 * soft;
        sm.blurUv.value.set(r / node.size.w, r / node.size.h);
        sm.blurBias.value = soft * 2.5;
        const off = { center: [0, 0], bottom: [0, -node.size.h / 2], top: [0, node.size.h / 2], left: [-node.size.w / 2, 0], right: [node.size.w / 2, 0] }[node.pivot];
        node.shadow.position.set(-off[0] + m * (0.01 + 0.012 * soft), -off[1] - m * (0.014 + 0.02 * soft), SHADOW_Z);
      }
      const mm = node.mesh.material.uniforms;
      packAdjust(this.compare ? undefined : lookAt(layer.looks, layer.adjust, project.screens, t), [mm.adjA.value, mm.adjB.value, mm.adjC.value]);
      packAdjust(grade, [mm.gradeA.value, mm.gradeB.value, mm.gradeC.value]);
      node.outline.visible = selected.includes(layer.id);
    }
  }

  /** Sets the story camera: looking down −z from `cam`, with the board's pan and zoom as an off-axis frustum. */
  aimScreen(cam: CameraPose, pane: Rect, board: Board) {
    const project = this.project;
    if (!project) return;
    const F = project.focal;
    const k = board.zoom;
    const n = 2;
    const c = this.screenCam;
    c.position.set(cam.x, cam.y, cam.z);
    c.rotation.set(0, 0, (cam.roll * Math.PI) / 180);
    c.near = n;
    c.far = 2e6;
    c.updateMatrixWorld();
    const left = (-(pane.w / 2 + board.x) / k) * (n / F);
    const right = ((pane.w / 2 - board.x) / k) * (n / F);
    const top = ((pane.h / 2 + board.y) / k) * (n / F);
    const bottom = (-(pane.h / 2 - board.y) / k) * (n / F);
    c.projectionMatrix.makePerspective(left, right, top, bottom, n, c.far);
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
  }

  render(kind: PaneKind, pane: Rect, canvasH: number, opts: { showHelpers: boolean; eye: CameraPose; gizmoOn: boolean }) {
    const r = this.renderer;
    const y = canvasH - pane.y - pane.h;
    r.setViewport(pane.x, y, pane.w, pane.h);
    r.setScissor(pane.x, y, pane.w, pane.h);
    const bg = this.project?.background ?? '#1b1915';
    r.setClearColor(kind === 'screen' ? new THREE.Color(bg) : new THREE.Color('#121110'));
    r.clear();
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
      r.render(this.scene, this.orbitCam);
    } else {
      r.render(this.scene, this.screenCam);
    }
  }

  /**
   * Draws a page turn over the screen pane, which must already show the
   * screen it turns to. The screen it leaves is drawn as it was when the turn
   * began, into a texture, then curled off from the bottom right corner.
   * Leaves the layers posed (and the camera aimed) for `t` and `eye` again.
   */
  renderPageTurn(turn: PageTurn, pane: Rect, canvasH: number, board: Board, t: number, eye: CameraPose, selected: string[]) {
    const project = this.project;
    if (!project || turn.e >= 1) return;
    const r = this.renderer;
    const dpr = r.getPixelRatio();
    const pw = Math.max(1, Math.round(pane.w * dpr)), ph = Math.max(1, Math.round(pane.h * dpr));
    if (!this.pageTarget) this.pageTarget = new THREE.WebGLRenderTarget(pw, ph, { samples: 4 });
    else if (this.pageTarget.width !== pw || this.pageTarget.height !== ph) this.pageTarget.setSize(pw, ph);

    // The leaving page, frozen at the moment it started to turn
    this.pose(turn.start, turn.from.camera, [], true);
    this.aimScreen(turn.from.camera, pane, board);
    this.helpers.visible = false;
    this.live.visible = false;
    const gizmo = this.gizmo?.getHelper();
    const gizmoWas = gizmo?.visible ?? false;
    if (gizmo) gizmo.visible = false;
    r.setRenderTarget(this.pageTarget);
    r.setClearColor(new THREE.Color(project.background));
    r.clear();
    r.render(this.scene, this.screenCam);
    r.setRenderTarget(null);
    if (gizmo) gizmo.visible = gizmoWas;

    // The curl, over the pane
    const { w, h } = project.frame;
    const e = turn.e;
    const a = ((CURL_ANGLE.start + (CURL_ANGLE.end - CURL_ANGLE.start) * e) * Math.PI) / 180;
    const dir = { x: -Math.cos(a), y: Math.sin(a) };
    // The roll is tight as the corner lifts, loosest mid-turn
    const radius = Math.min(w, h) * (0.035 + 0.075 * Math.sin(Math.PI * Math.min(1, e * 1.15)));
    // Far enough that the far corner has rolled over and its shadow has cleared the frame
    const far = w * Math.cos(a) + h * Math.sin(a);
    const fold = e * (far + (Math.PI * radius) / 2 + radius * 2 + 24);
    const u = this.curl.material.uniforms;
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

    this.pose(t, eye, selected, true);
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
    for (const h of hits) {
      const id = h.object.userData.layerId as string;
      const node = this.layers.get(id);
      if (!node || node.mesh.material.uniforms.opacity.value < 0.05) continue;
      const piece = node.piece;
      if (!piece || !h.uv) return id;
      const ax = Math.min(piece.alpha.w - 1, Math.max(0, Math.floor(h.uv.x * piece.alpha.w)));
      const ay = Math.min(piece.alpha.h - 1, Math.max(0, Math.floor((1 - h.uv.y) * piece.alpha.h)));
      if (piece.alpha.data[ay * piece.alpha.w + ax] > 24) return id;
    }
    return null;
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
    this.pose(t, cam, [], true);
    this.aimScreen(cam, { x: 0, y: 0, w: width, h: height }, { zoom: width / w, x: 0, y: 0 });
    this.helpers.visible = false;
    this.live.visible = false;
    this.renderer.setRenderTarget(rt);
    this.renderer.setViewport(0, 0, width, height);
    this.renderer.setScissor(0, 0, width, height);
    this.renderer.setClearColor(new THREE.Color(project.background));
    this.renderer.clear();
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
      (node.mesh.material.uniforms.map.value as THREE.Texture | null)?.dispose();
      node.mesh.geometry.dispose();
      node.shadow.geometry.dispose();
    }
    this.pageTarget?.dispose();
    this.curl.geometry.dispose();
    this.curl.material.dispose();
    this.renderer.dispose();
  }
}

export { THREE };
