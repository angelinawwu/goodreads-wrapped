import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { buildRibbon, type FoldNode, type Ribbon } from './geometry';
import { drawPrint, fontFor, type PrintOptions } from './print';

export type Floor = 'surface' | 'shadow' | 'none';

export interface Look {
  background: string;
  floor: Floor;
  floorColor: string;
  light: { x: number; y: number }; // Azimuth −1…1, elevation 0…1
  key: number;
  ambient: number;
  softness: number;
  shadow: number; // Shadow opacity when the floor is shadow only
  lens: number; // Vertical field of view, degrees
}

interface Callbacks {
  onSelect: (id: string | null) => void;
  /** A drag ended; the nodes have moved. */
  onCommit: (nodes: FoldNode[]) => void;
  /** The strip was double-clicked: add a node after `index` at `position`. */
  onInsert: (index: number, position: [number, number, number]) => void;
}

const HANDLE = 0.055;
const SELECTED = new THREE.Color('#ff6fb5');
const IDLE = new THREE.Color('#ffffff');

export class FoldScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(35, 1, 0.1, 3000);
  private orbit: OrbitControls;
  private gizmo: TransformControls;
  private proxy = new THREE.Object3D();
  private sun = new THREE.DirectionalLight('#ffffff', 2);
  private sky = new THREE.HemisphereLight('#ffffff', '#a8a8a8', 1);
  private floorSurface = new THREE.MeshStandardMaterial({ roughness: 1 });
  private floorShadow = new THREE.ShadowMaterial({ opacity: 0.4 });
  private floor = new THREE.Mesh<THREE.PlaneGeometry, THREE.Material>(new THREE.PlaneGeometry(6000, 6000), this.floorSurface);
  private front = new THREE.MeshStandardMaterial({ roughness: 0.88, side: THREE.FrontSide, shadowSide: THREE.DoubleSide });
  private back = new THREE.MeshStandardMaterial({ roughness: 0.88, side: THREE.BackSide });
  private strip = new THREE.Group();
  private handles = new THREE.Group();
  private guide = new THREE.Line(
    new THREE.BufferGeometry(),
    new THREE.LineDashedMaterial({ color: '#ffffff', dashSize: 0.06, gapSize: 0.05, transparent: true, opacity: 0.5, depthTest: false }),
  );
  private ribbon: Ribbon | null = null;

  private nodes: FoldNode[] = [];
  private selected: string | null = null;
  private width = 0.42;
  private look: Look | null = null;
  private aspect = 8; // Print repeat length, in strip widths
  private feed = 0;
  private guides = true;
  private printToken = 0;
  private frame = 0;
  private timer = new THREE.Timer();
  private observer: ResizeObserver;

  constructor(
    private container: HTMLElement,
    private callbacks: Callbacks,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';

    this.camera.position.set(5.5, 3.6, 6.5);
    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.target.set(0, 0.8, 0);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.12;
    this.orbit.update();

    this.gizmo = new TransformControls(this.camera, this.renderer.domElement);
    this.gizmo.size = 0.75;
    this.gizmo.attach(this.proxy);
    this.gizmo.enabled = false;
    this.gizmo.getHelper().visible = false;
    this.gizmo.addEventListener('dragging-changed', (e) => {
      this.orbit.enabled = !e.value;
      if (!e.value) this.callbacks.onCommit(this.nodes);
    });
    this.gizmo.addEventListener('objectChange', () => this.dragSelected());
    this.scene.add(this.proxy, this.gizmo.getHelper());

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target, this.sky);

    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.y = -0.004; // Paper lying flat sits just above it
    this.floor.receiveShadow = true;
    this.scene.add(this.floor);

    this.guide.renderOrder = 9;
    this.handles.renderOrder = 10;
    this.scene.add(this.strip, this.guide, this.handles);

    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown);
    this.renderer.domElement.addEventListener('pointerup', this.onPointerUp);
    this.renderer.domElement.addEventListener('dblclick', this.onDoubleClick);

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.resize();
    this.loop();
  }

  // -------------------------------------------------------------------------
  // Inputs from the panels
  // -------------------------------------------------------------------------

  setNodes(nodes: FoldNode[]) {
    if (this.gizmo.dragging) return; // The drag owns the nodes until it commits
    this.nodes = nodes.map((n) => ({ ...n, position: [...n.position] }));
    this.rebuild();
    this.placeGizmo();
  }

  setSelected(id: string | null) {
    this.selected = id;
    this.placeGizmo();
    this.paintHandles();
  }

  setWidth(width: number) {
    this.width = width;
    this.rebuild();
  }

  setGuides(visible: boolean) {
    this.guides = visible;
    this.guide.visible = visible;
    this.handles.visible = visible;
    this.placeGizmo();
  }

  setFeed(speed: number) {
    this.feed = speed;
  }

  /** Fonts load lazily, so wait for the ones this print uses before drawing it. */
  setPrint(options: PrintOptions) {
    const token = ++this.printToken;
    const fonts = [fontFor(options, 40), fontFor(options, 40, 700), '700 40px "Courier New"'];
    Promise.all(fonts.map((f) => document.fonts.load(f).catch(() => []))).then(() => {
      if (token !== this.printToken) return;
      const max = Math.min(this.renderer.capabilities.maxTextureSize, 8192);
      const print = drawPrint(options, max);
      this.aspect = print.aspect;
      for (const [material, canvas] of [
        [this.front, print.front],
        [this.back, print.back],
      ] as const) {
        const offset = material.map?.offset.x ?? 0;
        material.map?.dispose();
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.wrapS = THREE.RepeatWrapping;
        texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
        texture.repeat.x = 1 / this.tile;
        texture.offset.x = offset;
        material.map = texture;
        material.needsUpdate = true;
      }
    });
  }

  setLook(look: Look) {
    this.look = look;
    this.scene.background = new THREE.Color(look.background);
    this.floor.visible = look.floor !== 'none';
    this.floor.material = look.floor === 'surface' ? this.floorSurface : this.floorShadow;
    this.floorSurface.color.set(look.floorColor);
    this.floorShadow.opacity = look.shadow;
    this.sun.intensity = look.key;
    this.sky.intensity = look.ambient;
    this.sun.shadow.radius = look.softness;
    this.sun.shadow.blurSamples = 16;
    if (this.camera.fov !== look.lens) this.zoomTo(look.lens);
    this.aimLight();
  }

  /** Point the camera at the whole strip. */
  fit() {
    const box = new THREE.Box3().setFromPoints(this.nodes.map((n) => new THREE.Vector3(...n.position)));
    if (box.isEmpty()) return;
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const radius = Math.max(sphere.radius + this.width, 0.5);
    const distance = radius / Math.sin(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const dir = this.camera.position.clone().sub(this.orbit.target).normalize();
    this.orbit.target.copy(sphere.center);
    this.camera.position.copy(sphere.center).addScaledVector(dir, distance * 1.05);
    this.orbit.update();
  }

  /** A PNG of the view at twice screen resolution, without any editing chrome. */
  capture(transparent: boolean): string {
    const ratio = this.renderer.getPixelRatio();
    const background = this.scene.background;
    const floor = this.floor.material;
    const helper = this.gizmo.getHelper().visible;
    this.guide.visible = this.handles.visible = this.gizmo.getHelper().visible = false;
    if (transparent) {
      this.scene.background = null;
      this.floor.material = this.floorShadow;
    }
    this.renderer.setPixelRatio(Math.max(2, ratio));
    this.renderer.render(this.scene, this.camera);
    const url = this.renderer.domElement.toDataURL('image/png');

    this.renderer.setPixelRatio(ratio);
    this.scene.background = background;
    this.floor.material = floor;
    this.guide.visible = this.handles.visible = this.guides;
    this.gizmo.getHelper().visible = helper;
    return url;
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.onPointerUp);
    this.renderer.domElement.removeEventListener('dblclick', this.onDoubleClick);
    this.gizmo.dispose();
    this.orbit.dispose();
    this.ribbon?.geometry.dispose();
    this.front.map?.dispose();
    this.back.map?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // -------------------------------------------------------------------------
  // Building
  // -------------------------------------------------------------------------

  /** World length of one repeat of the print */
  private get tile() {
    return this.width * this.aspect;
  }

  private rebuild() {
    this.ribbon?.geometry.dispose();
    this.strip.clear();
    this.ribbon = buildRibbon(this.nodes, this.width);
    if (this.ribbon) {
      const front = new THREE.Mesh(this.ribbon.geometry, this.front);
      front.castShadow = front.receiveShadow = true;
      const back = new THREE.Mesh(this.ribbon.geometry, this.back);
      back.receiveShadow = true;
      this.strip.add(front, back);
    }
    for (const m of [this.front, this.back]) if (m.map) m.map.repeat.x = 1 / this.tile;

    this.guide.geometry.dispose();
    this.guide.geometry = new THREE.BufferGeometry().setFromPoints(this.nodes.map((n) => new THREE.Vector3(...n.position)));
    this.guide.computeLineDistances();

    for (const h of this.handles.children) (h as THREE.Mesh).geometry.dispose();
    this.handles.clear();
    for (const n of this.nodes) {
      const geometry = n.fold === 'hard' ? new THREE.BoxGeometry(1.6, 1.6, 1.6) : new THREE.SphereGeometry(1, 16, 12);
      const handle = new THREE.Mesh(
        geometry,
        new THREE.MeshBasicMaterial({ color: IDLE, depthTest: false, transparent: true, opacity: 0.9 }),
      );
      handle.position.set(...n.position);
      handle.scale.setScalar(HANDLE);
      handle.userData.id = n.id;
      handle.renderOrder = 10;
      this.handles.add(handle);
    }
    this.paintHandles();
    this.aimLight();
  }

  private paintHandles() {
    for (const h of this.handles.children as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[]) {
      const on = h.userData.id === this.selected;
      h.material.color.copy(on ? SELECTED : IDLE);
      h.scale.setScalar(on ? HANDLE * 1.5 : HANDLE);
    }
  }

  /** Keep the shadow camera wrapped tightly around the strip, so shadows stay crisp. */
  private aimLight() {
    if (!this.look) return;
    const box = new THREE.Box3().setFromPoints(this.nodes.map((n) => new THREE.Vector3(...n.position)));
    const sphere = box.isEmpty() ? new THREE.Sphere(new THREE.Vector3(), 3) : box.getBoundingSphere(new THREE.Sphere());
    const radius = sphere.radius + this.width + 1;
    const azimuth = this.look.light.x * Math.PI;
    const elevation = THREE.MathUtils.degToRad(8 + this.look.light.y * 80);
    const dir = new THREE.Vector3(
      Math.cos(elevation) * Math.sin(azimuth),
      Math.sin(elevation),
      Math.cos(elevation) * Math.cos(azimuth),
    );
    this.sun.target.position.copy(sphere.center);
    this.sun.position.copy(sphere.center).addScaledVector(dir, radius + 10);
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -radius;
    cam.right = cam.top = radius;
    cam.near = 1;
    cam.far = radius * 2 + 20;
    cam.updateProjectionMatrix();
  }

  /** Change the lens but keep the strip the same size in frame, like a dolly zoom. */
  private zoomTo(fov: number) {
    const before = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const after = Math.tan(THREE.MathUtils.degToRad(fov) / 2);
    const offset = this.camera.position.clone().sub(this.orbit.target);
    this.camera.position.copy(this.orbit.target).addScaledVector(offset, before / after);
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  // -------------------------------------------------------------------------
  // Interaction
  // -------------------------------------------------------------------------

  private placeGizmo() {
    const node = this.nodes.find((n) => n.id === this.selected);
    const on = !!node && this.guides;
    this.gizmo.enabled = on;
    this.gizmo.getHelper().visible = on;
    if (node && !this.gizmo.dragging) this.proxy.position.set(...node.position);
  }

  private dragSelected() {
    const node = this.nodes.find((n) => n.id === this.selected);
    if (!node) return;
    // Paper can't go through the floor
    if (this.look?.floor !== 'none') this.proxy.position.y = Math.max(0, this.proxy.position.y);
    const round = (v: number) => Math.round(v * 1000) / 1000;
    node.position = [round(this.proxy.position.x), round(this.proxy.position.y), round(this.proxy.position.z)];
    this.rebuild();
  }

  private down = { x: 0, y: 0, gizmo: false };
  private raycaster = new THREE.Raycaster();

  private pointer(e: MouseEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
  }

  private onPointerDown = (e: PointerEvent) => {
    this.down = { x: e.clientX, y: e.clientY, gizmo: this.gizmo.enabled && this.gizmo.axis !== null };
  };

  /** A click (not an orbit drag) picks a handle, or clears the selection. */
  private onPointerUp = (e: PointerEvent) => {
    if (this.down.gizmo || Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 4) return;
    if (!this.handles.visible) return;
    this.raycaster.setFromCamera(this.pointer(e), this.camera);
    const hit = this.raycaster.intersectObjects(this.handles.children)[0];
    this.callbacks.onSelect(hit ? (hit.object.userData.id as string) : null);
  };

  private onDoubleClick = (e: MouseEvent) => {
    if (!this.ribbon) return;
    this.raycaster.setFromCamera(this.pointer(e), this.camera);
    const hit = this.raycaster.intersectObjects(this.strip.children)[0];
    if (hit?.faceIndex == null) return;
    const row = this.ribbon.rows[Math.floor(hit.faceIndex / 2)];
    if (!row) return;
    const round = (v: number) => Math.round(v * 1000) / 1000;
    this.callbacks.onInsert(row.segment, [round(row.p.x), round(row.p.y), round(row.p.z)]);
  };

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private loop = (time?: number) => {
    this.frame = requestAnimationFrame(this.loop);
    this.timer.update(time);
    const dt = this.timer.getDelta();
    if (this.feed && this.front.map && this.back.map) {
      const shift = (this.feed * dt) / this.tile;
      this.front.map.offset.x -= shift;
      this.back.map.offset.x -= shift;
    }
    this.orbit.update();
    this.renderer.render(this.scene, this.camera);
  };
}
