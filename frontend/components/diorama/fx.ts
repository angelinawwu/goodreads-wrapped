'use client';

import { hash } from './anim';

/**
 * Handcrafted atmospheric diorama effects drawn in sync with the story's rAF loop:
 * - Hot-take book impact: dust/smoke puffs + flying soil clods + brief camera thud recoil
 * - Graveyard / darker-turn sky: occasional subtle pale double-flash lightning behind silhouettes
 */

type Puff = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  grow: number;
  life: number;
  age: number;
  tint: string;
  alpha: number;
};

type Clod = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vrot: number;
  life: number;
  age: number;
  color: string;
};

const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const DUST_TINTS = ['rgba(204, 186, 152, 0.58)', 'rgba(173, 152, 122, 0.52)', 'rgba(136, 118, 94, 0.45)'];
const DIRT_COLORS = ['#3b2f24', '#4e3d2d', '#2b221a', '#614d3a'];

export class DioramaFx {
  private puffs: Puff[] = [];
  private clods: Clod[] = [];
  private shakeAge = 99;
  private puffTex: HTMLCanvasElement | null = null;

  private ensurePuffTex() {
    if (this.puffTex || typeof document === 'undefined') return this.puffTex;
    const s = 96;
    const c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(s / 2, s / 2, 4, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(210, 192, 158, 0.85)');
    g.addColorStop(0.45, 'rgba(168, 148, 118, 0.45)');
    g.addColorStop(0.8, 'rgba(120, 102, 80, 0.14)');
    g.addColorStop(1, 'rgba(120, 102, 80, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
    return (this.puffTex = c);
  }

  /** Fires a heavy dust/smoke huff and flying soil specks around the landed book (normalized 0..1 frame coords) */
  burstThud(fx = 0.5, fy = 0.64) {
    if (reduced()) return;
    this.shakeAge = 0;

    // Billowing horizontal dust plumes along the bottom edge of the book
    for (let i = 0; i < 20; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const spread = 0.04 + Math.random() * 0.18;
      const speed = 65 + Math.random() * 140;
      this.puffs.push({
        x: fx + side * spread * 0.5,
        y: fy + (Math.random() - 0.3) * 0.03,
        vx: side * speed * (0.75 + Math.random() * 0.65),
        vy: -14 - Math.random() * 44,
        r: 22 + Math.random() * 28,
        grow: 38 + Math.random() * 44,
        life: 0.65 + Math.random() * 0.55,
        age: 0,
        tint: DUST_TINTS[i % DUST_TINTS.length],
        alpha: 0.42 + Math.random() * 0.25,
      });
    }

    // Small dark dirt clods arcing outward and falling back with gravity
    for (let i = 0; i < 26; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.clods.push({
        x: fx + side * (0.02 + Math.random() * 0.14),
        y: fy + (Math.random() - 0.4) * 0.02,
        vx: side * (55 + Math.random() * 185),
        vy: -(110 + Math.random() * 220),
        size: 2.2 + Math.random() * 4.5,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 9,
        life: 0.5 + Math.random() * 0.42,
        age: 0,
        color: DIRT_COLORS[i % DIRT_COLORS.length],
      });
    }
  }

  /** Vertical camera recoil offset in world/frame px for the brief heavy thud */
  tickAndShake(dt: number): number {
    const h = Math.min(0.05, Math.max(0, dt));
    this.shakeAge += h;
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.age += h;
      if (p.age >= p.life) {
        this.puffs.splice(i, 1);
        continue;
      }
      // Strong air drag: starts fast on impact, billows slowly to a halt
      const drag = Math.exp(-h * 3.1);
      p.vx *= drag;
      p.vy = p.vy * Math.exp(-h * 2.0) - 8 * h;
      p.x += (p.vx * h) / 390;
      p.y += (p.vy * h) / 844;
      p.r += p.grow * h * (1 - (p.age / p.life) * 0.65);
    }
    for (let i = this.clods.length - 1; i >= 0; i--) {
      const c = this.clods[i];
      c.age += h;
      if (c.age >= c.life) {
        this.clods.splice(i, 1);
        continue;
      }
      c.vy += 680 * h; // gravity
      c.rot += c.vrot * h;
    }
    if (reduced() || this.shakeAge > 0.34) return 0;
    // Firm downward drop + rapid damped settle (feels like mass hitting earth)
    return Math.sin(this.shakeAge * 46) * Math.exp(-this.shakeAge * 14) * 9;
  }

  /** Draws active dust plumes and flying soil particles onto the overlay canvas */
  draw(canvas: HTMLCanvasElement, w: number, h: number, dt: number) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const bw = Math.max(1, Math.round(w * dpr));
    const bh = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!this.puffs.length && !this.clods.length) return;

    const tex = this.ensurePuffTex();
    const scale = w / 390;

    // Puffs (draw with soft painterly radial texture)
    if (tex) {
      for (const p of this.puffs) {
        const u = p.age / p.life;
        // Fast pop in, long natural exponential fade out
        const env = u < 0.12 ? u / 0.12 : Math.pow(1 - (u - 0.12) / 0.88, 1.85);
        const px = p.x * w;
        const py = p.y * h;
        const rad = p.r * scale;
        ctx.globalAlpha = Math.max(0, p.alpha * env);
        ctx.drawImage(tex, px - rad, py - rad, rad * 2, rad * 2);
      }
    }

    // Soil clods (angular dark flecks)
    for (const c of this.clods) {
      const u = c.age / c.life;
      const alpha = u < 0.72 ? 1 : 1 - (u - 0.72) / 0.28;
      // Integrate position using analytical drag/gravity approximation via step
      c.x += (c.vx * scale * dt) / Math.max(1, w);
      c.y += (c.vy * scale * dt) / Math.max(1, h);
      const sz = c.size * scale;
      ctx.save();
      ctx.translate(c.x * w, c.y * h);
      ctx.rotate(c.rot);
      ctx.globalAlpha = Math.max(0, alpha * 0.92);
      ctx.fillStyle = c.color;
      ctx.fillRect(-sz * 0.65, -sz * 0.45, sz * 1.3, sz * 0.9);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  reset() {
    this.puffs.length = 0;
    this.clods.length = 0;
    this.shakeAge = 99;
  }
}

/**
 * Occasional subtle distant lightning flash for the graveyard / darker-turn screens.
 * Uses a deterministic hashed double-flash rhythm on the idle clock so it feels
 * atmospheric and organic rather than like a mechanical strobe.
 */
export function graveyardLightningAt(idleT: number, active: boolean): number {
  if (!active || reduced()) return 0;
  const period = 5.4;
  const slot = Math.floor(idleT / period);
  const u = (idleT / period) - slot;
  // Only about 45% of intervals get a distant flash
  if (hash(`bolt:${slot}`) < 0.55) return 0;
  const lead = Math.exp(-u * 26);
  const echo = u > 0.08 ? 0.72 * Math.exp(-(u - 0.08) * 22) : 0;
  return Math.min(1, Math.max(lead, echo));
}
