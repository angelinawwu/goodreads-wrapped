import type { FoldNode } from './geometry';

export type Shape = 'spill' | 'accordion' | 'curl' | 'drift';
export const SHAPES: Shape[] = ['spill', 'accordion', 'curl', 'drift'];

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let nextId = 0;
export const newId = () => `n${Date.now().toString(36)}${(nextId++).toString(36)}`;

const node = (x: number, y: number, z: number, fold: FoldNode['fold'] = 'soft', radius = 0.3, twist = 0): FoldNode => ({
  id: newId(),
  position: [round(x), round(y), round(z)],
  fold,
  radius: round(radius),
  twist,
});

const round = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Starting points to push around, not finished compositions.
 * `count` is approximate where a shape builds in units of more than one node.
 */
export function generate(shape: Shape, count: number, seed: number): FoldNode[] {
  const r = rng(seed);
  const range = (lo: number, hi: number) => lo + r() * (hi - lo);

  switch (shape) {
    // The reference photo: a strip falling from above and spilling across the floor in
    // arches. It changes heading only at the top of an arch, so it lies flat on the floor.
    case 'spill': {
      const nodes = [node(0, 4.6, -1.6), node(0, 0, -1.6, 'soft', 0.45), node(0, 0, -0.9)];
      let x = 0;
      let z = -0.9;
      let heading = range(-0.3, 0.3);
      const loops = Math.max(1, Math.round((count - 3) / 3));
      for (let i = 0; i < loops; i++) {
        const rise = range(0.5, 1.1);
        const ax = x + Math.sin(heading) * rise;
        const az = z + Math.cos(heading) * rise;
        nodes.push(node(ax, range(0.35, 1), az, 'soft', range(0.2, 0.5)));
        heading += range(-1.9, 1.9);
        const fall = range(0.5, 1.1);
        x = ax + Math.sin(heading) * fall;
        z = az + Math.cos(heading) * fall;
        nodes.push(node(x, 0, z, 'soft', range(0.15, 0.4)));
        const run = range(0.3, 1.3);
        x += Math.sin(heading) * run;
        z += Math.cos(heading) * run;
        nodes.push(node(x, 0, z, r() < 0.2 ? 'hard' : 'soft', range(0.15, 0.4)));
      }
      return nodes;
    }

    // A concertina standing on the floor, creased hard at every panel
    case 'accordion': {
      const panels = Math.max(2, count - 1);
      const rise = 0.5;
      const depth = 0.34;
      return Array.from({ length: panels + 1 }, (_, k) =>
        node(range(-0.03, 0.03), (panels - k) * rise, (k % 2) * depth - depth / 2, 'hard', 0.05),
      );
    }

    // A loose roll lying on the floor with its tail running out
    case 'curl': {
      const nodes = [node(0, 0, -2.4), node(0, 0, 0, 'soft', 0.3)];
      const perTurn = 7;
      const turns = Math.max(3, count - 2);
      for (let k = 1; k <= turns; k++) {
        const radius = 0.62 * (1 - (0.4 * k) / turns);
        const angle = (k / perTurn) * Math.PI * 2;
        nodes.push(node(0.05 * k, radius - Math.cos(angle) * radius, Math.sin(angle) * radius, 'soft', 1.2));
      }
      return nodes;
    }

    // Floating in a void, for flat poster compositions
    case 'drift': {
      const nodes: FoldNode[] = [];
      let p: [number, number, number] = [range(-2, -1), range(1, 3), range(-1, 1)];
      for (let k = 0; k < count; k++) {
        nodes.push(node(...p, r() < 0.25 ? 'hard' : 'soft', range(0.25, 0.9)));
        let q: [number, number, number];
        do q = [range(-2.4, 2.4), range(0.4, 3.4), range(-1.6, 1.6)];
        while (Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 1.2);
        p = q;
      }
      return nodes;
    }
  }
}
