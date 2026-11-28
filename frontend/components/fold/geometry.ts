import * as THREE from 'three';

export type Fold = 'soft' | 'hard';

/** A point the strip passes through. The strip bends at every node except the two ends. */
export interface FoldNode {
  id: string;
  position: [number, number, number];
  fold: Fold;
  radius: number; // Bend radius of a soft fold, in world units
  twist: number; // Degrees the strip rolls about itself at this node, on top of where paper wants to lie
}

interface Sample {
  p: THREE.Vector3;
  t: THREE.Vector3; // Unit tangent
  s: number; // Arc length from the start of the strip
  segment: number; // Index of the node this sample follows, for inserting nodes
  crease?: boolean; // Second row of a hard fold: same point, outgoing tangent
}

export interface Ribbon {
  geometry: THREE.BufferGeometry;
  length: number;
  /** Per quad row: where a hit on the strip should insert a node. */
  rows: { p: THREE.Vector3; segment: number }[];
}

const STEP = 0.06; // Sample spacing along flat runs, so twist reads smoothly
const ARC_STEP = Math.PI / 40;
const STRAIGHT = 1e-3; // Turn angles below this count as no bend

const UP = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);

const smoothstep = (x: number) => x * x * (3 - 2 * x);

/**
 * Builds the centerline as flat runs joined by circular fillets (soft folds) or creases
 * (hard folds), then lays the strip along it.
 *
 * Paper only bends across its width, so at every fold the strip turns to put its width
 * along the bend axis, and twists between folds to get there. That's what makes it read
 * as paper rather than a ribbon of cloth. A node's twist rolls it away from that.
 */
export function buildRibbon(nodes: FoldNode[], width: number): Ribbon | null {
  // Coincident nodes have no direction between them
  const kept: { p: THREE.Vector3; node: FoldNode; index: number }[] = [];
  nodes.forEach((node, index) => {
    const p = new THREE.Vector3(...node.position);
    if (!kept.length || p.distanceTo(kept[kept.length - 1].p) > 1e-4) kept.push({ p, node, index });
  });
  if (kept.length < 2) return null;

  const n = kept.length;
  const dirs: THREE.Vector3[] = [];
  const lens: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const d = kept[i + 1].p.clone().sub(kept[i].p);
    lens.push(d.length());
    dirs.push(d.normalize());
  }

  const samples: Sample[] = [];
  // Where each node's fold starts and ends, and the axis paper bends around there
  const keys: { start: number; end: number; axis: THREE.Vector3 | null; twist: number }[] = [];
  let s = 0;
  let cursor = kept[0].p.clone();

  const push = (p: THREE.Vector3, t: THREE.Vector3, segment: number, crease = false) => {
    const prev = samples[samples.length - 1];
    if (prev) s += prev.p.distanceTo(p);
    samples.push({ p: p.clone(), t: t.clone(), s, segment, crease });
  };

  const run = (to: THREE.Vector3, t: THREE.Vector3, segment: number) => {
    const span = cursor.distanceTo(to);
    const steps = Math.max(1, Math.ceil(span / STEP));
    for (let k = 1; k <= steps; k++) push(cursor.clone().lerp(to, k / steps), t, segment);
    cursor = to.clone();
  };

  push(cursor, dirs[0], 0);
  keys.push({ start: 0, end: 0, axis: null, twist: kept[0].node.twist });

  for (let i = 1; i < n; i++) {
    const a = dirs[i - 1];
    const node = kept[i].node;
    const segment = kept[i - 1].index;

    if (i === n - 1) {
      run(kept[i].p, a, segment);
      keys.push({ start: samples.length - 1, end: samples.length - 1, axis: null, twist: node.twist });
      break;
    }

    const b = dirs[i];
    const theta = Math.min(a.angleTo(b), Math.PI - 1e-3);
    if (theta < STRAIGHT) {
      run(kept[i].p, a, segment);
      keys.push({ start: samples.length - 1, end: samples.length - 1, axis: null, twist: node.twist });
      continue;
    }

    const axis = a.clone().cross(b);
    if (axis.lengthSq() < 1e-10) axis.copy(Math.abs(a.y) < 0.9 ? UP : X).cross(a);
    axis.normalize();

    // A neighbor's fillet may claim the other half of each run
    const limit = 0.5 * Math.min(lens[i - 1], lens[i]) - 1e-4;
    const d = node.fold === 'hard' ? 0 : Math.min(node.radius * Math.tan(theta / 2), limit);

    if (d < 1e-4) {
      run(kept[i].p, a, segment);
      const start = samples.length - 1;
      push(kept[i].p, b, kept[i].index, true);
      keys.push({ start, end: samples.length - 1, axis, twist: node.twist });
      continue;
    }

    const A = kept[i].p.clone().addScaledVector(a, -d);
    run(A, a, segment);
    const start = samples.length - 1;

    const r = d / Math.tan(theta / 2);
    const inward = axis.clone().cross(a).normalize();
    const center = A.clone().addScaledVector(inward, r);
    const spoke = A.clone().sub(center);
    const steps = Math.max(2, Math.ceil(theta / ARC_STEP));
    const q = new THREE.Quaternion();
    for (let k = 1; k <= steps; k++) {
      const phi = (theta * k) / steps;
      q.setFromAxisAngle(axis, phi);
      const p = spoke.clone().applyQuaternion(q).add(center);
      const t = a.clone().applyQuaternion(q);
      push(p, t, k <= steps / 2 ? segment : kept[i].index);
    }
    cursor = samples[samples.length - 1].p.clone();
    keys.push({ start, end: samples.length - 1, axis, twist: node.twist });
  }

  // Carry a reference across the strip with as little rotation as possible
  const refs: THREE.Vector3[] = [];
  const t0 = samples[0].t;
  const ref0 = t0.clone().cross(UP);
  if (ref0.lengthSq() < 1e-6) ref0.copy(t0).cross(X);
  refs.push(ref0.normalize());
  const q = new THREE.Quaternion();
  for (let i = 1; i < samples.length; i++) {
    q.setFromUnitVectors(samples[i - 1].t, samples[i].t);
    const r = refs[i - 1].clone().applyQuaternion(q);
    // Re-orthogonalize so drift never accumulates
    r.addScaledVector(samples[i].t, -r.dot(samples[i].t)).normalize();
    refs.push(r);
  }

  // The angle from the reference to the bend axis, at each fold. Paper has no preferred
  // face, so of the two ways to align, take whichever twists less from the last fold.
  const base: (number | null)[] = keys.map(({ start, axis }) => {
    if (!axis) return null;
    const r = refs[start];
    const t = samples[start].t;
    return Math.atan2(r.clone().cross(axis).dot(t), r.dot(axis));
  });
  let prev = base.find((b) => b !== null) ?? 0;
  prev = ((prev % Math.PI) + Math.PI * 1.5) % Math.PI - Math.PI / 2; // Start near flat
  const angles = base.map((b) => {
    if (b === null) return prev;
    let angle = b;
    while (angle - prev > Math.PI / 2) angle -= Math.PI;
    while (angle - prev < -Math.PI / 2) angle += Math.PI;
    prev = angle;
    return angle;
  });
  // Ends have no fold of their own; they lie like their neighbor
  angles[0] = angles[1] ?? angles[0];
  angles[angles.length - 1] = angles[angles.length - 2] ?? angles[angles.length - 1];

  const frames: { s: number; angle: number }[] = [];
  keys.forEach((key, i) => {
    const angle = angles[i] + THREE.MathUtils.degToRad(key.twist);
    frames.push({ s: samples[key.start].s, angle }, { s: samples[key.end].s, angle });
  });

  const angleAt = (s: number) => {
    if (s <= frames[0].s) return frames[0].angle;
    for (let i = 1; i < frames.length; i++) {
      const f0 = frames[i - 1];
      const f1 = frames[i];
      if (s <= f1.s) {
        const span = f1.s - f0.s;
        return span < 1e-9 ? f1.angle : f0.angle + (f1.angle - f0.angle) * smoothstep((s - f0.s) / span);
      }
    }
    return frames[frames.length - 1].angle;
  };

  const half = width / 2;
  const count = samples.length;
  const positions = new Float32Array(count * 2 * 3);
  const normals = new Float32Array(count * 2 * 3);
  const uvs = new Float32Array(count * 2 * 2);
  const across = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const rows: Ribbon['rows'] = [];

  samples.forEach((sample, i) => {
    // A crease shares its edge with the row before it, so the paper stays in one piece
    if (!sample.crease) {
      q.setFromAxisAngle(sample.t, angleAt(sample.s));
      across.copy(refs[i]).applyQuaternion(q);
    }
    normal.copy(sample.t).cross(across).normalize();
    const { p } = sample;
    positions.set([p.x + across.x * half, p.y + across.y * half, p.z + across.z * half], i * 6);
    positions.set([p.x - across.x * half, p.y - across.y * half, p.z - across.z * half], i * 6 + 3);
    normals.set([normal.x, normal.y, normal.z, normal.x, normal.y, normal.z], i * 6);
    uvs.set([sample.s, 1, sample.s, 0], i * 4);
    rows.push({ p: sample.p, segment: sample.segment });
  });

  const indices: number[] = [];
  for (let i = 0; i < count - 1; i++) {
    const l0 = i * 2;
    const r0 = l0 + 1;
    const l1 = l0 + 2;
    const r1 = l0 + 3;
    indices.push(l0, r0, l1, r0, r1, l1);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();

  return { geometry, length: s, rows };
}
