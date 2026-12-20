'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { LookRig, nothing, onReduce, REDUCE, senseTilt, tiltFree, type LookMode, type V } from './lookRig';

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

export type { LookMode, V } from './lookRig';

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
