import { findAsset } from './assets';
import { newLayer, uid, type Asset, type CameraPose, type Cutout, type Hole, type HoleShape, type Layer, type Project, type Screen, type ShapeId, type TextSource } from './model';
import { poseAt } from './anim';
import { kitOf } from './windows';
import { BAR_COUNT, BAR_H, BAR_LEFT, BAR_PITCH, BAR_TOP } from './bars';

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
    shadow: 1,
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
    shadow: 1,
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

/* ------------------------------------------------------- made in the studio -- */

/** Where a new piece lands: on the page, on top, under the pointer if it was dropped */
const onPage = (project: Project, cam: CameraPose, screenId: string | null, at?: { x: number; y: number }) => ({
  screen: screenId,
  x: cam.x + (at?.x ?? 0),
  y: cam.y - (at?.y ?? 0),
  z: pageZ(project, cam, screenId),
});

export const TEXT_DEFAULT: Omit<TextSource, 'text'> = {
  kind: 'text',
  font: 'serif',
  size: 30,
  weight: 400,
  italic: false,
  color: '#1d1a16',
  align: 'center',
  width: 300,
  leading: 1.2,
  tracking: 0,
  initial: 'none',
  initialColor: '#7a2e2a',
  finish: 'ink',
};

export function placeText(project: Project, cam: CameraPose, screenId: string | null, text = 'This year you finished {books} books.', at?: { x: number; y: number }): Layer {
  return newLayer({ name: 'Text', source: { ...TEXT_DEFAULT, text }, shadow: 0, ...onPage(project, cam, screenId, at) });
}

/** Each shape's starting card, in frame px */
export const SHAPES: { id: ShapeId; label: string; w: number; h: number }[] = [
  { id: 'rect', label: 'Card', w: 220, h: 300 },
  { id: 'rounded', label: 'Rounded', w: 220, h: 300 },
  { id: 'arch', label: 'Arch', w: 160, h: 240 },
  { id: 'circle', label: 'Circle', w: 200, h: 200 },
  { id: 'star', label: 'Star', w: 90, h: 86 },
  { id: 'wave', label: 'Waves', w: 520, h: 140 },
  { id: 'hill', label: 'Hill', w: 520, h: 220 },
  { id: 'cloud', label: 'Cloud', w: 260, h: 120 },
];

const SHAPE_COLOR: Partial<Record<ShapeId, string>> = { wave: '#33476b', hill: '#5a6b3a', star: '#c99b3b', cloud: '#fffaf0' };

export function placeShape(project: Project, shape: ShapeId, cam: CameraPose, screenId: string | null, at?: { x: number; y: number }): Layer {
  const def = SHAPES.find((x) => x.id === shape) ?? SHAPES[0];
  const name = def.label;
  return newLayer({
    name,
    source: { kind: 'paper', w: def.w, h: def.h, color: SHAPE_COLOR[shape] ?? '#f4ecdc', shape },
    shadow: 1,
    softness: 0.25,
    ...onPage(project, cam, screenId, at),
  });
}

/** A frame-wide wall with a row of arched doorways cut through it, for "take a guess" */
export function placeDoorWall(project: Project, cam: CameraPose, screenId: string | null, doors = 4): Layer {
  const w = Math.round(project.frame.w * 1.1), h = Math.round(project.frame.h * 1.1);
  return newLayer({
    name: 'Wall of doors',
    source: { kind: 'paper', w, h, color: '#e9dcc0', shape: 'rect', holes: doorRow(doors, w, h) },
    shadow: 1,
    softness: 0.25,
    ...onPage(project, cam, screenId),
  });
}

/** Where the nth tear in a card lands, so tearing again doesn't stack them: the middle, then round it */
export const TEAR_SPOTS = [
  [0.5, 0.46],
  [0.3, 0.26],
  [0.7, 0.68],
  [0.7, 0.26],
  [0.3, 0.68],
  [0.5, 0.82],
  [0.5, 0.14],
] as const;

/**
 * A torn hole for a w × h card: a roughly round gap, a little lopsided, about
 * `size` of the card's shorter side across, centred at (x, y).
 */
export function tornHole(w: number, h: number, x = 0.5, y = 0.5, size = 0.34, shape: HoleShape = 'circle'): Hole {
  const side = Math.min(w, h) * size;
  const squash = 0.82 + Math.random() * 0.3;
  return { id: uid('h_'), shape, edge: 'torn', x, y, w: (side * squash) / w, h: side / squash / h };
}

/**
 * The genre windows page on a screen: placed just like its page sheet,
 * filling the frame, with the window kit torn through it.
 */
export function placeWindows(project: Project, screen: Screen, paper?: string): Layer {
  const { w, h } = project.frame;
  return { ...placePageSheet(project, screen, ''), name: 'Genre windows', source: { kind: 'windows', w, h, paper } };
}

/** How far below its window a genre's name sits, frame px to the middle of its line */
const LABEL_GAP = 20;

/**
 * Each genre's name under its window on a windows screen: plain text layers
 * reading {genre1}, {genre2}, {genre3}, so they take any type styling.
 */
export function placeWindowLabels(project: Project, screen: Screen): Layer[] {
  const { w: W, h: H } = project.frame;
  const cam = screen.camera;
  return kitOf(project).slots.map((slot, i) =>
    newLayer({
      name: `Genre ${i + 1} name`,
      source: { ...TEXT_DEFAULT, text: `{genre${i + 1}}`, size: 22, italic: true, width: 0 },
      shadow: 0,
      screen: screen.id,
      x: cam.x + (slot.x - 0.5) * W,
      y: cam.y - ((slot.y + slot.h / 2) * H + LABEL_GAP - H / 2),
      z: cam.z - project.focal * (1 - 0.0015 * (i + 1)),
      rotation: cam.roll,
    }),
  );
}

/**
 * The reader's archetype scene on a screen: placed like its page sheet,
 * filling the frame, showing whichever archetype scene the reader gets.
 */
export function placeArchetypeScene(project: Project, screen: Screen): Layer {
  const { w, h } = project.frame;
  return { ...placePageSheet(project, screen, ''), name: 'Archetype scene', source: { kind: 'windows', w, h, scene: 'archetype' }, shadow: 0 };
}

/**
 * The genre bars page on a screen: placed like its page sheet, filling the
 * frame, but a hair nearer than one. Zooming out of the top genre, its
 * screen keeps the top genre's framing, so it lands just in front of the
 * genre windows page and covers it as it appears.
 */
export function placeBars(project: Project, screen: Screen, paper?: string): Layer {
  const { w, h } = project.frame;
  const k = 1.001;
  const cam = screen.camera;
  return { ...placePageSheet(project, screen, ''), name: 'Genre bars', source: { kind: 'windows', w, h, paper, scene: 'bars' }, z: cam.z - project.focal * k, scale: k };
}

/** How far above its bar a genre's name sits, frame px to the middle of its line */
const BAR_LABEL_GAP = 18;

/**
 * The genre bars' type: the line over the chart, and each genre's name and
 * share just above its bar's left end, shown only for readers with that many
 * genres. Plain text layers, so they take any type styling, and rise in as
 * the camera settles on the page.
 */
export function placeBarLabels(project: Project, screen: Screen, ink = TEXT_DEFAULT.color): Layer[] {
  const { w: W, h: H } = project.frame;
  const cam = screen.camera;
  const at = (x: number, y: number, i: number) => ({ screen: screen.id, x: cam.x + x, y: cam.y - y, z: cam.z - project.focal * (1 - 0.0015 * (i + 1)), rotation: cam.roll, shadow: 0 });
  const width = 300;
  return [
    newLayer({ name: 'Genres line', source: { ...TEXT_DEFAULT, color: ink, text: '{genresLine}', size: 26, width: 320 }, ...at(0, -0.36 * H, 0) }),
    ...Array.from({ length: BAR_COUNT }, (_, i) =>
      newLayer({
        name: `Genre ${i + 1} bar label`,
        source: { ...TEXT_DEFAULT, color: ink, text: `{genre${i + 1}} · {genre${i + 1}Pct}%`, size: 20, italic: true, align: 'left', width },
        when: { token: 'genres', op: '>=', value: i + 1 },
        ...at(BAR_LEFT * W + width / 2 - W / 2, (BAR_TOP + i * BAR_PITCH - BAR_H / 2) * H - BAR_LABEL_GAP - H / 2, i + 1),
      }),
    ),
  ];
}

/** The archetype's name and subtitle over its scene, low on the screen */
export function placeArchetypeLabels(project: Project, screen: Screen): Layer[] {
  const { h: H } = project.frame;
  const cam = screen.camera;
  const at = (y: number, i: number) => ({ screen: screen.id, x: cam.x, y: cam.y - y, z: cam.z - project.focal * (1 - 0.0015 * (i + 1)), rotation: cam.roll, shadow: 0 });
  return [
    // A soft dark band, so cream type reads over a light scene too
    newLayer({ name: 'Label band', source: { kind: 'paper', w: project.frame.w * 1.3, h: H * 0.3, color: '#1d1a16', shape: 'rect', edge: 'deckle' }, opacity: 0.6, feather: 40, ...at(H * 0.28, -0.5) }),
    newLayer({ name: 'You are the', source: { ...TEXT_DEFAULT, text: 'you are', size: 22, italic: true, color: '#f4ecdc', width: 0 }, ...at(H * 0.2, 0) }),
    newLayer({ name: 'Archetype', source: { ...TEXT_DEFAULT, text: '{archetype}', font: 'display', size: 44, weight: 700, color: '#f4ecdc', width: 330, leading: 1.05 }, ...at(H * 0.27, 1) }),
    newLayer({ name: 'Archetype subtitle', source: { ...TEXT_DEFAULT, text: '{archetypeLine}', size: 18, color: '#f4ecdc', width: 300 }, ...at(H * 0.36, 2) }),
  ];
}

/**
 * The page a screen sits on, as a sheet you can tear holes in. It fills the
 * frame exactly, in the page turn's paper, a hair behind everything already
 * on the screen's page plane, so at rest it looks just like the blank page. Anything
 * pushed deeper (⌥-scroll) shows through its holes, and a hole's door button
 * dives through it.
 */
export function placePageSheet(project: Project, screen: Screen, paper: string): Layer {
  const { w, h } = project.frame;
  const k = 1.002;
  const cam = screen.camera;
  return newLayer({
    name: 'Page',
    source: { kind: 'paper', w, h, color: paper, shape: 'rect', page: true, holes: [tornHole(w, h, ...TEAR_SPOTS[0])] },
    screen: screen.id,
    x: cam.x,
    y: cam.y,
    z: cam.z - project.focal * k,
    scale: k,
    rotation: cam.roll,
    shadow: 1,
    softness: 0.2,
  });
}

/** n arched doors in two rows if they won't fit one, as fractions of a w × h card */
export function doorRow(n: number, w: number, h: number): Hole[] {
  const rows = n > 3 ? 2 : 1;
  const per = Math.ceil(n / rows);
  const dw = Math.min(0.8 / per, ((0.34 / rows) * h) / w / 1.5);
  const out: Hole[] = [];
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / per), c = i % per;
    const inRow = Math.min(per, n - r * per);
    out.push({ id: uid('h_'), shape: 'arch', x: 0.5 + (c - (inRow - 1) / 2) * (dw * 1.35), y: rows === 1 ? 0.55 : 0.42 + r * 0.26, w: dw, h: (dw * w * 1.5) / h });
  }
  return out;
}

export function placeCover(project: Project, slot: string, cam: CameraPose, screenId: string | null, at?: { x: number; y: number }): Layer {
  return newLayer({ name: `Cover · ${slot}`, source: { kind: 'cover', slot }, shadow: 1, softness: 0.3, scale: 0.8, ...onPage(project, cam, screenId, at) });
}
