'use client';

import { LookRig, senseTilt, type V } from './lookRig';

/**
 * Drag-to-look for the story and the home book, outside React (stepped every
 * frame in rAF). It is the Studio's own look (LookRig in look.ts, the one the
 * Windows and Archetypes editors tilt their stages with), so a drag turns the
 * diorama the same way everywhere: what's nearest follows the finger, it tips
 * less the further you pull, and it settles back level when you let go. On a
 * phone that hands over its tilt without asking, tilting it looks around too.
 *
 * A press that stays within DRAG_THRESHOLD is a tap; past it, it's a look.
 *
 * Two readings come out of each step: `x, y`, the eye's swing in frame px, for
 * the 2D window and archetype scenes (renderWindows' `look`), and `yaw, pitch`,
 * the same swing as angles, for the 3D camera to orbit the focal plane by.
 */

export const DRAG_THRESHOLD = 8;
/** The camera's orbit at the furthest swing each way (radians) */
const MAX_YAW = 0.24;
const MAX_PITCH = 0.16;

export type LookStep = { yaw: number; pitch: number; x: number; y: number };

export type LookState = {
  down: (pointerId: number, x: number, y: number) => void;
  move: (pointerId: number, x: number, y: number) => boolean;
  up: (pointerId: number) => boolean;
  cancel: () => void;
  /** True while the active pointer has moved past DRAG_THRESHOLD */
  isDragging: () => boolean;
  /** Frame px per client px, so a drag is measured in the frame's own px, as the Studio's is */
  setScale: (framePerClient: number) => void;
  /** The frame's width in its own px (how far the eye can swing scales with it) */
  setWidth: (W: number) => void;
  /** Sway on its own, as the Studio's stages do, to show it can be turned */
  setHint: (on: boolean) => void;
  /** Steps the rig and returns the current swing */
  step: (dt: number) => LookStep;
  /** Stops reading the phone's tilt */
  dispose: () => void;
};

export function createLookDrag(onDragStart?: () => void, W = 390): LookState {
  const rig = new LookRig(W);
  let pointerId: number | null = null;
  let x0 = 0;
  let y0 = 0;
  let dragging = false;
  let scale = 1;
  let now = 0;
  const stopTilt = senseTilt(rig, () => {});

  const toAngles = (v: V): LookStep => {
    const L = Math.max(1, rig.reach);
    return { x: v.x, y: v.y, yaw: (v.x / L) * MAX_YAW, pitch: (-v.y / L) * MAX_PITCH };
  };

  return {
    down(id, x, y) {
      pointerId = id;
      x0 = x;
      y0 = y;
      dragging = false;
    },
    move(id, x, y) {
      if (pointerId !== id) return false;
      const dx = x - x0;
      const dy = y - y0;
      if (!dragging) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return false;
        dragging = true;
        onDragStart?.();
      }
      rig.dragTo({ x: dx * scale, y: dy * scale });
      return true;
    },
    up(id) {
      if (pointerId !== id) return false;
      const wasDragging = dragging;
      pointerId = null;
      dragging = false;
      rig.release();
      return wasDragging;
    },
    cancel() {
      pointerId = null;
      dragging = false;
      rig.release();
    },
    isDragging() {
      return dragging;
    },
    setScale(k) {
      scale = k;
    },
    setWidth(w) {
      rig.W = w;
    },
    setHint(on) {
      rig.hint = on && !(typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
    },
    step(dt) {
      now += Math.max(0, dt) * 1000;
      return toAngles(rig.sample(now));
    },
    dispose() {
      stopTilt();
    },
  };
}
