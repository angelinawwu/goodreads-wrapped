/**
 * The email slip as a loose sheet of paper. It's a rigid body pinned at the
 * point it was picked up: that point follows the pointer exactly, and the
 * rest of the sheet swings around it.
 *
 * - Dangle: friction pulls the paper's middle against its direction of
 *   travel, so it trails behind the hand. A spring (gravity, in effect)
 *   swings it back to rest, under-damped so it overshoots a little.
 * - Glide: let go mid-motion and it keeps sliding, slowing like paper on a
 *   table. Past the screen edge a stiff, critically damped spring brings it
 *   back.
 * - Brush: a cursor sweeping across it nudges it, which is the hint that
 *   it's loose.
 */

export type Vec = { x: number; y: number };
export type Bounds = { minX: number; maxX: number; minY: number; maxY: number };

const rot = (p: Vec, a: number): Vec => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
};

const TUNING = {
  /** Natural frequency of the sway, rad/s. About 1.3 swings a second: unhurried, like card stock. */
  swing: 8,
  /** Damping ratio. Under 1 overshoots; 0.62 settles with one soft swing past rest. */
  sway: 0.62,
  /** How hard moving through the air turns it. At 1000px/s, held by a corner, it tilts about 5°. */
  drag: 1.4,
  /** A cursor brushing past is much gentler than a hand holding it. */
  brush: 0.35,
  maxTilt: 0.18,
  /** Seconds for a thrown slip's speed to fall to a third. */
  glide: 0.14,
  /** Stiffness of the pull back on screen, rad/s. */
  wall: 15,
};

/** Past the edge it still follows the hand, but each pixel further moves it less. */
const band = (v: number, lo: number, hi: number) => (v < lo ? lo - Math.sqrt(lo - v) * 5 : v > hi ? hi + Math.sqrt(v - hi) * 5 : v);
const clampTo = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export class SlipBody {
  /** Center, in page px */
  c: Vec;
  theta = 0;
  omega = 0;
  /** Velocity of the pivot */
  v: Vec = { x: 0, y: 0 };
  /** Pivot, relative to the center, in the paper's own (untilted) frame */
  g: Vec = { x: 0, y: 0 };
  mode: 'rest' | 'held' | 'glide' = 'rest';
  reduced = false;
  bounds: Bounds;
  private D2: number;
  private hand: Vec = { x: 0, y: 0 };
  private lastMove = 0;

  constructor(c: Vec, w: number, h: number, bounds: Bounds) {
    this.c = c;
    this.D2 = (w * w + h * h) / 4;
    this.bounds = bounds;
  }

  resize(w: number, h: number, bounds: Bounds) {
    this.D2 = (w * w + h * h) / 4;
    this.bounds = bounds;
    if (this.mode !== 'held') this.c = { x: clampTo(this.c.x, bounds.minX, bounds.maxX), y: clampTo(this.c.y, bounds.minY, bounds.maxY) };
  }

  private pivot(): Vec {
    const r = rot(this.g, this.theta);
    return { x: this.c.x + r.x, y: this.c.y + r.y };
  }

  grab(p: Vec, t: number) {
    this.g = rot({ x: p.x - this.c.x, y: p.y - this.c.y }, -this.theta);
    this.hand = p;
    this.v = { x: 0, y: 0 };
    this.lastMove = t;
    this.mode = 'held';
  }

  move(p: Vec, t: number) {
    const dt = Math.max(1, t - this.lastMove) / 1000;
    // Smooth the hand's speed over ~30ms so one jittery event doesn't kick the paper
    const k = 1 - Math.exp(-dt / 0.03);
    this.v = {
      x: this.v.x + ((p.x - this.hand.x) / dt - this.v.x) * k,
      y: this.v.y + ((p.y - this.hand.y) / dt - this.v.y) * k,
    };
    this.hand = p;
    this.lastMove = t;
  }

  release(t: number) {
    // A hand that stopped before letting go throws nothing
    if (t - this.lastMove > 60) this.v = { x: 0, y: 0 };
    if (this.reduced) {
      this.mode = 'rest';
      this.v = { x: 0, y: 0 };
      const b = this.bounds;
      this.c = { x: clampTo(this.c.x, b.minX, b.maxX), y: clampTo(this.c.y, b.minY, b.maxY) };
      return;
    }
    this.mode = 'glide';
  }

  /** A cursor passing over at p with velocity vel. */
  brush(p: Vec, vel: Vec, dt: number) {
    if (this.mode !== 'rest' || this.reduced) return;
    // Spin about the middle: nothing is holding it
    if (this.g.x || this.g.y) {
      this.g = { x: 0, y: 0 };
    }
    const r = { x: p.x - this.c.x, y: p.y - this.c.y };
    this.omega += ((TUNING.brush * (r.x * vel.y - r.y * vel.x)) / this.D2) * dt;
  }

  /** A small push, for the sway after the page loads. */
  nudge(omega: number) {
    if (!this.reduced && this.mode === 'rest') this.omega += omega;
  }

  /** Advances the simulation; returns whether anything is still moving. */
  step(dt: number, now: number): boolean {
    const T = TUNING;
    const b = this.bounds;
    let p: Vec;

    if (this.mode === 'held') {
      // The hand paused: the paper stops being dragged through the air
      if (now - this.lastMove > 40) {
        const k = Math.exp(-dt / 0.04);
        this.v = { x: this.v.x * k, y: this.v.y * k };
      }
      p = this.hand;
    } else if (this.mode === 'glide') {
      const f = Math.exp(-dt / T.glide);
      const ex = this.c.x - clampTo(this.c.x, b.minX, b.maxX);
      const ey = this.c.y - clampTo(this.c.y, b.minY, b.maxY);
      // Out of bounds: a critically damped spring on that axis, so it comes back without bouncing off the edge
      const ax = ex ? -T.wall * T.wall * ex - 2 * T.wall * this.v.x : 0;
      const ay = ey ? -T.wall * T.wall * ey - 2 * T.wall * this.v.y : 0;
      this.v = { x: (this.v.x + ax * dt) * (ex ? 1 : f), y: (this.v.y + ay * dt) * (ey ? 1 : f) };
      const q = this.pivot();
      p = { x: q.x + this.v.x * dt, y: q.y + this.v.y * dt };
    } else {
      this.v = { x: 0, y: 0 };
      p = this.pivot();
    }

    if (this.reduced) {
      this.theta = 0;
      this.omega = 0;
    } else {
      const r = rot(this.g, this.theta);
      // Center relative to pivot is -r; friction at the center pushes against the pivot's motion
      const torque = (T.drag * (-r.x * -this.v.y - -r.y * -this.v.x)) / this.D2;
      const alpha = torque - T.swing * T.swing * this.theta - 2 * T.sway * T.swing * this.omega;
      this.omega += alpha * dt;
      this.theta += this.omega * dt;
      if (Math.abs(this.theta) > T.maxTilt) {
        this.theta = Math.sign(this.theta) * T.maxTilt;
        this.omega = 0;
      }
    }

    const r = rot(this.g, this.theta);
    const c = { x: p.x - r.x, y: p.y - r.y };
    this.c = this.mode === 'held' ? { x: band(c.x, b.minX, b.maxX), y: band(c.y, b.minY, b.maxY) } : c;

    if (this.mode === 'held') return true;
    const out = Math.abs(this.c.x - clampTo(this.c.x, b.minX, b.maxX)) > 0.3 || Math.abs(this.c.y - clampTo(this.c.y, b.minY, b.maxY)) > 0.3;
    const sliding = Math.hypot(this.v.x, this.v.y) > 4 || out;
    const swaying = Math.abs(this.omega) > 0.004 || Math.abs(this.theta) > 0.0006;
    if (this.mode === 'glide' && !sliding) {
      this.mode = 'rest';
      this.v = { x: 0, y: 0 };
    }
    if (!swaying && !sliding) {
      this.theta = 0;
      this.omega = 0;
      return false;
    }
    return true;
  }

  /** The rig's transform: its box is w×h with the origin at its center. */
  css(w: number, h: number) {
    return `translate(${(this.c.x - w / 2).toFixed(2)}px, ${(this.c.y - h / 2).toFixed(2)}px) rotate(${this.theta.toFixed(5)}rad)`;
  }
}
