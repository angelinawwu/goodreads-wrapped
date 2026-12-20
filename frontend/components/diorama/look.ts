'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

/**
 * Tilting the genre windows in 3D. The eye swings round each scene's middle
 * depth (see `look` in renderWindows): that depth holds still while nearer
 * layers move one way and further ones the other, like a diorama turned in
 * your hands.
 *
 * On a phone that reports its tilt without asking, tilting it turns the
 * scenes. Where reading it would put up a permission popup (iOS Safari),
 * where there is no sensor, or with reduced motion on, dragging tilts them
 * instead, and they settle back level when you let go.
 */

export type V = { x: number; y: number };
export type LookMode = 'tilt' | 'drag';

/** The furthest the eye swings each way, as a share of the frame's width */
const REACH = 0.14;
/** How far a drag (frame px) swings the eye: a drag turns the scene, it doesn't slide it */
const DRAG_GAIN = 0.6;
/** Degrees of tilt from where you hold it that reach the furthest look */
const TILT_DEG = 22;
/** How quickly where you hold the phone becomes the new rest, per reading */
const SETTLE = 0.012;
/** A hint sway: one figure-of-eight every this many seconds, then a pause */
const SWAY_S = 2.6;
const SWAY_EVERY_S = 6;

const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));

type OrientationWithPermission = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> };

const REDUCE = '(prefers-reduced-motion: reduce)';
const onReduce = (cb: () => void) => {
  const mq = window.matchMedia(REDUCE);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
};
const nothing = () => () => {};

/** Whether the browser hands over the phone's tilt without a permission popup */
function tiltFree() {
  const DOE = window.DeviceOrientationEvent as OrientationWithPermission | undefined;
  return !!DOE && typeof DOE.requestPermission !== 'function';
}

/**
 * The look itself, outside React: where tilt, a drag or the hint sway put the
 * eye, eased every frame. The Studio's window and archetype stages drive it
 * through useLook; the story's Player and the home book drive the same rig
 * (createLookDrag in useLookDrag.ts), so a drag feels the same everywhere.
 */
export class LookRig {
  tilt: V = { x: 0, y: 0 };
  drag: V = { x: 0, y: 0 };
  dragging = false;
  cur: V = { x: 0, y: 0 };
  last = 0;
  hint = false;
  constructor(public W: number) {}

  /** The eye's offset, in frame px, for a frame drawn at `now` (ms), eased toward where tilt, drag or hint put it */
  sample(now: number): V {
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0;
    this.last = now;
    const L = REACH * this.W;
    let tx = this.tilt.x, ty = this.tilt.y;
    if (this.dragging) {
      // Like turning it by the near edge: what's nearest follows the finger. Tips less the further you pull
      tx -= L * Math.tanh((this.drag.x * DRAG_GAIN) / L);
      ty -= L * Math.tanh((this.drag.y * DRAG_GAIN) / L);
    } else if (this.hint) {
      const t = (now / 1000) % SWAY_EVERY_S;
      if (t < SWAY_S) {
        const p = (t / SWAY_S) * Math.PI * 2;
        const env = Math.sin((t / SWAY_S) * Math.PI);
        tx += Math.sin(p) * env * L * 0.45;
        ty += Math.sin(p * 2) * env * L * 0.12;
      }
    }
    // Follows a finger closely; settles back softer, without overshoot
    const f = 1 - Math.exp(-dt * (this.dragging ? 28 : 9));
    this.cur = { x: this.cur.x + (tx - this.cur.x) * f, y: this.cur.y + (ty - this.cur.y) * f };
    return this.cur;
  }

  /** The furthest the eye swings each way, in frame px */
  get reach() {
    return REACH * this.W;
  }

  setWidth(W: number) {
    this.W = W;
  }

  setHint(on: boolean) {
    this.hint = on;
  }

  /** A drag of d frame px from where it started */
  dragTo(d: V) {
    this.dragging = true;
    this.drag = d;
  }

  release() {
    this.dragging = false;
    this.drag = { x: 0, y: 0 };
  }
}

/**
 * Reads the phone's tilt into a rig, where the browser hands it over without
 * a popup. Calls onSensed(true) at the first reading, or onSensed(false) once
 * a second has passed without one. Returns the cleanup.
 */
export function senseTilt(rig: LookRig, onSensed: (v: boolean) => void) {
  if (typeof window === 'undefined' || !tiltFree() || window.matchMedia(REDUCE).matches) {
    onSensed(false);
    return () => {};
  }
  let rest: { b: number; g: number } | null = null;
  const on = (e: DeviceOrientationEvent) => {
    // Desktops often send one empty reading: no sensor
    if (e.beta == null || e.gamma == null) return;
    if (!rest) {
      rest = { b: e.beta, g: e.gamma };
      clearTimeout(none);
      onSensed(true);
    }
    // However you hold it becomes level after a moment, so only a tilt from there looks around
    rest.b += (e.beta - rest.b) * SETTLE;
    rest.g += (e.gamma - rest.g) * SETTLE;
    const db = clamp(e.beta - rest.b, TILT_DEG), dg = clamp(e.gamma - rest.g, TILT_DEG);
    // Tipping the right edge away turns the screen to face right, so the eye sits off to its left;
    // tipping the top away turns it to face up, so the eye sits below
    const dx = -dg, dy = db;
    // Into screen axes when the phone is turned on its side
    const a = ((screen.orientation?.angle ?? 0) * Math.PI) / 180;
    const sx = dx * Math.cos(a) + dy * Math.sin(a), sy = -dx * Math.sin(a) + dy * Math.cos(a);
    const k = rig.reach / TILT_DEG;
    rig.tilt = { x: sx * k, y: sy * k };
  };
  window.addEventListener('deviceorientation', on);
  // Nothing within a second: there's no sensor to read
  const none = window.setTimeout(() => onSensed(false), 1000);
  return () => {
    window.removeEventListener('deviceorientation', on);
    clearTimeout(none);
    rig.tilt = { x: 0, y: 0 };
  };
}

export function useLook(W: number) {
  // Whether a tilt reading arrived; false once a second has passed without one
  const [sensed, setSensed] = useState<boolean | null>(null);
  const [dragged, setDragged] = useState(false);
  const reduced = useSyncExternalStore(onReduce, () => window.matchMedia(REDUCE).matches, () => false);
  const free = useSyncExternalStore(nothing, tiltFree, () => false);
  // A popup to ask for the sensor isn't worth it: drag instead
  const canTilt = free && !reduced;
  const mode: LookMode | null = !canTilt || sensed === false ? 'drag' : sensed ? 'tilt' : null;
  const [rig] = useState(() => new LookRig(W));
  useEffect(() => {
    rig.setWidth(W);
  }, [rig, W]);

  useEffect(() => {
    if (!canTilt) return;
    return senseTilt(rig, (v) => setSensed((s) => (v ? true : (s ?? false))));
  }, [rig, canTilt]);

  // Only a drag-to-look screen that hasn't been dragged yet hints at it
  const hinting = mode === 'drag' && !dragged;
  useEffect(() => {
    rig.setHint(hinting && !reduced);
  }, [rig, hinting, reduced]);

  const sample = useCallback((now: number): V => rig.sample(now), [rig]);
  const drag = useCallback(
    (d: V) => {
      rig.dragTo(d);
      setDragged(true);
    },
    [rig],
  );
  const release = useCallback(() => rig.release(), [rig]);

  return { mode, hinting, reduced, sample, drag, release };
}
