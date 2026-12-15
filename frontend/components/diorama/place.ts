import { findAsset } from './assets';
import { newLayer, type Asset, type CameraPose, type Cutout, type Layer, type Project } from './model';
import { poseAt } from './anim';

/**
 * Where new things land. Everything is placed on the "page plane" one focal
 * distance in front of the camera you're looking through, where world units
 * equal frame px, so what you drop is the size you dropped it at.
 */

/** Scale at which a whole plate just covers the frame. */
export function coverScale(project: Pick<Project, 'frame'>, asset: { w: number; h: number }) {
  return Math.max(project.frame.w / asset.w, project.frame.h / asset.h) * 1.04;
}

/** A hair closer than everything already on this screen's page, so the newest piece lands on top. */
function pageZ(project: Project, cam: CameraPose, screenId: string | null) {
  const n = project.layers.filter((l) => l.screen === screenId).length;
  return cam.z - project.focal * (1 - 0.0015 * (n + 1));
}

/** `at`: frame px from the frame's centre where it was dropped. Omit to put it back where it sat in its plate. */
export function placeCutout(project: Project, cutout: Cutout, cam: CameraPose, screenId: string | null, at?: { x: number; y: number }): Layer {
  const asset = findAsset(project, cutout.assetId);
  const aw = asset?.w ?? cutout.bbox.w, ah = asset?.h ?? cutout.bbox.h;
  const scale = coverScale(project, { w: aw, h: ah });
  const cx = cutout.bbox.x + cutout.bbox.w / 2 - aw / 2;
  const cy = cutout.bbox.y + cutout.bbox.h / 2 - ah / 2;
  const x = at ? cam.x + at.x : cam.x + cx * scale;
  const y = at ? cam.y - at.y : cam.y - cy * scale;
  return newLayer({ name: cutout.name, source: { kind: 'cutout', id: cutout.id }, screen: screenId, x, y, z: pageZ(project, cam, screenId), scale });
}

export function placeAsset(project: Project, asset: Asset, cam: CameraPose, screenId: string | null, at?: { x: number; y: number }): Layer {
  // A whole plate sits a quarter-page behind the page, as a backdrop, grown so it still covers the frame
  const z = pageZ(project, cam, screenId) - project.focal * 0.25;
  const k = (cam.z - z) / project.focal;
  return newLayer({
    name: asset.name,
    source: { kind: 'asset', id: asset.id },
    screen: screenId,
    x: cam.x + (at?.x ?? 0) * k,
    y: cam.y - (at?.y ?? 0) * k,
    z,
    scale: coverScale(project, asset) * k,
    shadow: 0.2,
  });
}

export function placePaper(project: Project, color: string, cam: CameraPose, screenId: string | null): Layer {
  return newLayer({
    name: 'Paper',
    source: { kind: 'paper', w: Math.round(project.frame.w * 1.1), h: Math.round(project.frame.h * 1.1), color },
    screen: screenId,
    x: cam.x,
    y: cam.y,
    z: pageZ(project, cam, screenId) - project.focal * 0.5,
    scale: 1.5,
    shadow: 0.25,
  });
}

/**
 * Moves a layer to a new distance from the camera. With `keepSize` it grows
 * and slides so it looks exactly the same from here: only its parallax changes.
 */
export function atDistance(layer: Layer, project: Project, cam: CameraPose, t: number, dist: number, keepSize: boolean) {
  const p = poseAt(layer, project.screens, t, false);
  const d0 = cam.z - p.z;
  const d1 = Math.max(project.focal * 0.05, dist);
  if (!keepSize || d0 <= 1) return { z: cam.z - d1 };
  const k = d1 / d0;
  return { z: cam.z - d1, x: cam.x + (p.x - cam.x) * k, y: cam.y + (p.y - cam.y) * k, scale: p.scale * k };
}

/** The other layers on a layer's screen (or the loose ones), nearest first: the order the Layers panel lists them in. */
export function stackAround(layer: Layer, project: Project, t: number) {
  const known = new Set(project.screens.map((x) => x.id));
  const group = (l: Layer) => (l.screen && known.has(l.screen) ? l.screen : '_');
  const depth = (l: Layer) => poseAt(l, project.screens, t, false).z;
  return project.layers.filter((l) => l.id !== layer.id && group(l) === group(layer)).sort((a, b) => depth(b) - depth(a));
}

/** The distance from the camera that slots a layer in at `index` of a stack, halfway between its new neighbours. */
export function slotDistance(others: Layer[], index: number, project: Project, cam: CameraPose, t: number) {
  const d = (l?: Layer) => (l ? cam.z - poseAt(l, project.screens, t, false).z : null);
  const da = d(others[index - 1]), db = d(others[index]);
  const F = project.focal;
  return da != null && db != null ? (da + db) / 2 : da != null ? da * 1.15 + F * 0.02 : db != null ? Math.max(F * 0.08, db * 0.87) : F;
}

/** The frame-px point under a client position in the screen pane. */
export function framePoint(clientX: number, clientY: number, pane: DOMRect, board: { zoom: number; x: number; y: number }) {
  return {
    x: (clientX - pane.left - pane.width / 2 - board.x) / board.zoom,
    y: (clientY - pane.top - pane.height / 2 - board.y) / board.zoom,
  };
}

export { findAsset };
