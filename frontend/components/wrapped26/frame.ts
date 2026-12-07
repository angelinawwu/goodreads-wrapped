'use client';

import { useLayoutEffect, useState, type RefObject } from 'react';
import { setFontRoot } from '@/components/cutout/geometry';
import { registerShapes, type ShapeDef } from '@/components/cutout/shapes';
import type { CustomShape, Screen } from '@/components/cutout/model';
import story from '@/designs/story-2026.json';

/**
 * What the 2026 pages share: the Studio's 2026 take (designs/story-2026.json, mirrored out
 * of Cutout Studio on save), the faces its type is measured in, and the phone-shaped frame
 * it plays in. The start page (/make) and the story (/wrapped) both use them.
 */

export const TEMPLATES = (story as unknown as { screens: Screen[] }).screens;
export const DOC = { customShapes: ((story as { customShapes?: CustomShape[] }).customShapes ?? []) as CustomShape[] };
registerShapes((story as unknown as { libraryShapes?: ShapeDef[] }).libraryShapes ?? []);

/** A screen of the take, by id. */
export const template = (id: string) => {
  const s = TEMPLATES.find((t) => t.id === id);
  if (!s) throw new Error(`No ${id} screen in designs/story-2026.json`);
  return s;
};

/** Faces the screens set type in, loaded up front: text is measured to fit it. */
const FACES = ['--font-display', '--font-serif', '--font-blackletter', '--font-aktura', '--font-mono-plex'];
/** The design's own shape; a wide window gets a phone of it, centered. */
const ASPECT = 1080 / 1920;

async function loadFaces(root: HTMLElement) {
  const css = getComputedStyle(root);
  const loads = FACES.flatMap((v) => {
    const family = css.getPropertyValue(v).trim();
    if (!family) return [];
    return [`400 40px ${family}`, `italic 400 40px ${family}`].map((f) => document.fonts.load(f).catch(() => []));
  });
  await Promise.all(loads);
  await document.fonts.ready;
}

/** True once the faces under `root` (which carries the font variables) are in, and type can be measured. */
export function useFaces(root: RefObject<HTMLElement | null>) {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    setFontRoot(el);
    loadFaces(el).then(() => {
      // Measure again now the real faces are in
      setFontRoot(el);
      setReady(true);
    });
  }, [root]);
  return ready;
}

/** The frame: the whole window on a phone, a phone of the design's shape anywhere wider. */
export function useFrame() {
  const [size, setSize] = useState<{ w: number; h: number; fill: boolean } | null>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const W = window.innerWidth;
      const H = window.innerHeight;
      if (W / H <= 0.7) return setSize({ w: W, h: H, fill: true });
      const h = Math.min(H - 48, 960);
      setSize({ w: Math.round(h * ASPECT), h: Math.round(h), fill: false });
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  return size;
}
