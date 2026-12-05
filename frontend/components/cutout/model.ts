import type { TextureId } from './textures';
import type { Clipping } from './systems';

/**
 * A screen is a stack of paper sheets. Each sheet carries marks: shapes or
 * words that are cut through it, pressed into it, or printed on it.
 * Sheets are ordered bottom → top; marks are positioned relative to the
 * sheet's center, in the sheet's own (rotated) frame.
 */

export type MarkMode = 'cut' | 'deboss' | 'print';
export type Edge = 'clean' | 'deckle' | 'torn';

/** What a run of characters inside a text mark sets differently from the mark. */
export type SpanStyle = {
  font?: string;
  weight?: number;
  italic?: boolean;
  ink?: string;
  /** Size as a multiple of the mark's, so it follows the mark when it's resized. Lines keep the mark's height. */
  scale?: number;
  /** Baseline shift as a multiple of the mark's size, up is positive. Lines keep their place. */
  rise?: number;
  /** Letter spacing in em of the run's own size, in place of the mark's */
  tracking?: number;
};
/** A styled run of a text mark, over characters [start, end) of its text. */
export type TextSpan = SpanStyle & { start: number; end: number };

export type Mark = {
  id: string;
  name: string;
  type: 'shape' | 'text';
  mode: MarkMode;
  x: number;
  y: number;
  rotation: number;
  hidden: boolean;
  /** shape marks */
  shape: string;
  w: number;
  h: number;
  /** Grows (+) or shrinks (−) the shape's edge, in px */
  spread: number;
  /** 0 = solid; otherwise only a band this wide along the edge is kept, in px */
  border: number;
  /** text marks */
  text: string;
  font: string;
  weight: number;
  italic: boolean;
  size: number;
  tracking: number;
  leading: number;
  /** Words styled apart from the rest; unset when the whole mark is one style */
  spans?: TextSpan[];
  /** print + deboss */
  ink: string;
  inkOpacity: number;
  /** deboss: how hard the plate bites, 0–1 */
  depth: number;
};

export type Sheet = {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  color: string;
  texture: TextureId;
  grain: number;
  grainScale: number;
  /** 0 = tissue, 1 = chipboard. Drives shadow depth and the cut-edge rim. */
  thickness: number;
  /** 1 = opaque stock, lower = vellum / parchment */
  opacity: number;
  /** How much translucent paper frosts what's behind it, 0–1. No effect at full opacity. */
  blur: number;
  edge: Edge;
  /** Corner radius in px, for every edge style */
  radius: number;
  /** Deckle and torn edges: how far the edge bites inward, in px */
  rough: number;
  /** Deckle and torn edges: length of the slow undulations, 1 = default */
  wave: number;
  /** Deckle and torn edges: fine fibrous jitter, 0–1 */
  fray: number;
  /** Deckle and torn edges: picks a different but repeatable edge */
  seed: number;
  /** null = rectangle; otherwise a shape id the sheet itself is cut to */
  outline: string | null;
  hidden: boolean;
  locked: boolean;
  marks: Mark[];
  /** Drop shadow darkness, 0 = none, 1 = what the weight implies. Unset on older files. */
  shadow?: number;
  /** How far the shadow falls, as if the sheet sat higher off the table. 1 = default. */
  lift?: number;
  /** How soft the shadow's edge is. 1 = default. */
  softness?: number;
  /** On an in-between screen: the sheets in the key screens either side this one was blended from. */
  link?: SheetLink;
  /** How the sheet arrives, idles and leaves when the story plays. Unset follows the screen's transition. */
  motion?: Motion;
};

/** A side of the screen a sheet slides in from or out to. */
export type Way = 'left' | 'right' | 'top' | 'bottom';

/** The small loop a sheet keeps up while its screen is showing. */
export type Idle = 'none' | 'sway' | 'float' | 'breathe' | 'drift' | 'flutter' | 'turn';

/**
 * A sheet's part in the story's motion. Sheets travel: they slide in from a
 * side and out to another, never fade. 'stay' carries a sheet over from the
 * screen before (matched by name), gliding from where it was to where it is.
 */
export type Motion = {
  enter?: Way | 'stay';
  exit?: Way | 'stay';
  /** Extra wait before it moves, in seconds, on top of the stack's own stagger */
  delay?: number;
  idle?: Idle;
  /** How far the idle loop goes, 0–1 */
  amount?: number;
  /** Seconds for one loop of the idle */
  period?: number;
};

/**
 * Where an in-between sheet comes from: a sheet in the key screen before
 * and/or after it, and how far along it is. Ids are kept fresh on every
 * blend; if one goes missing the sheet is found again by name.
 */
export type SheetLink = {
  before: string | null;
  after: string | null;
  /** 0 = as before, 1 = as after. null follows the screen's own progress. */
  t: number | null;
};

export type Screen = {
  id: string;
  name: string;
  width: number;
  height: number;
  background: string;
  sheets: Sheet[];
  /**
   * Set on an in-between: a sketch of a moment in the motion from the
   * nearest key screen above it in the list to the nearest one below.
   * t is how far along, 0–1.
   */
  between?: { t: number };
  /** How the screen lays out again on other devices. Missing keys fall back to REFLOW. */
  reflow?: Partial<Reflow>;
  /** Where sheets without their own motion come in from and go out to when the story plays. */
  transition?: { enter: Way; exit: Way };
  /**
   * Its place in the story: which slide it is, and which take of that slide.
   * Takes of one slide are alternatives; the player shows the picked one.
   */
  story?: { slide: string; take: string; picked?: boolean };
};

export const TRANSITION: { enter: Way; exit: Way } = { enter: 'bottom', exit: 'top' };

export type Reflow = {
  /**
   * When the device turns the other way from the design: keep the layout as
   * drawn, rearrange its groups side by side (or stacked) keeping each one's
   * shape, or also turn every collage on its side. Auto rearranges and turns
   * only layered collages, leaving stacks and rows of paper as drawn.
   */
  turn: 'auto' | 'keep' | 'arrange' | 'turn';
  /** Multiplies how large the work is set on other devices. */
  size: number;
  /** Let lines of type on the ground break again to fit the device. */
  rewrap: boolean;
  /**
   * Let paper that touches one edge (a ribbon, a bookmark, a tab) stay hung
   * from that edge on every device, instead of joining the group in the middle.
   */
  hang: boolean;
};

export const REFLOW: Reflow = { turn: 'auto', size: 1, rewrap: true, hang: false };

/** An imported SVG: its joined path data plus the viewBox it was drawn in. */
export type CustomShape = { id: string; label: string; d: string; vw: number; vh: number; ox: number; oy: number };

export type Doc = {
  version: 1;
  screens: Screen[];
  active: string;
  customShapes: CustomShape[];
  /** Shape ids starred in the library; a preference, so undo leaves it alone */
  starred: string[];
  /** Pieces clipped from the design systems in the library, waiting to be pasted into a screen. Undo leaves them alone too. */
  clippings?: Clipping[];
  /** When this copy was written; on load the newer of disk and browser wins */
  savedAt?: number;
};

export type Selection = { sheet: string; mark?: string } | null;

/* ------------------------------------------------------------------------- */

export const SWATCHES: { label: string; colors: { name: string; hex: string }[] }[] = [
  {
    label: 'Script',
    colors: [
      { name: 'Plum', hex: '#5c3542' },
      { name: 'Olive', hex: '#757541' },
      { name: 'Ochre', hex: '#8e7a45' },
      { name: 'Rust', hex: '#b4512b' },
    ],
  },
  {
    label: 'Cloth',
    colors: [
      { name: 'Moss', hex: '#5b6330' },
      { name: 'Chartreuse', hex: '#a3a948' },
      { name: 'Bookcloth', hex: '#5e9e7a' },
      { name: 'Celadon', hex: '#8dba72' },
      { name: 'Loden', hex: '#3f4a24' },
      { name: 'Oxblood', hex: '#4a2230' },
    ],
  },
  {
    label: 'Stock',
    colors: [
      { name: 'Parchment', hex: '#efe5cf' },
      { name: 'Bone', hex: '#f4efe4' },
      { name: 'Glassine', hex: '#dfe9ee' },
      { name: 'Kraft', hex: '#b8955f' },
      { name: 'Salmon', hex: '#e59a7c' },
      { name: 'Charcoal', hex: '#1f1d1b' },
    ],
  },
];

export const INKS = ['#1f1d1b', '#f4efe4', '#5c3542', '#3f4a24', '#b4512b', '#2b3a63'];

export const ARTBOARDS = {
  // viewport: how many CSS px wide the real screen is, so type can be checked for legibility
  story: { label: 'Story 9:16', width: 1080, height: 1920, viewport: 390 },
  // A 390 × 844 phone, drawn on the 1080-wide canvas the home page uses for it
  phone: { label: 'Phone 390×844', width: 1080, height: 2337, viewport: 390 },
  portrait: { label: 'Portrait 4:5', width: 1080, height: 1350, viewport: 390 },
  square: { label: 'Square 1:1', width: 1080, height: 1080, viewport: 390 },
  desktop: { label: 'Desktop 16:10', width: 1440, height: 900, viewport: 1440 },
} as const;

export type ArtboardId = keyof typeof ARTBOARDS;

/* ------------------------------------------------------------------------- */

export const uid = (prefix = '') => prefix + Math.random().toString(36).slice(2, 9);

const MARK_BASE: Omit<Mark, 'id' | 'name' | 'type'> = {
  mode: 'cut',
  x: 0,
  y: 0,
  rotation: 0,
  hidden: false,
  shape: 'circle',
  w: 200,
  h: 200,
  spread: 0,
  border: 0,
  text: '',
  font: 'display',
  weight: 800,
  italic: false,
  size: 120,
  tracking: 0,
  leading: 1,
  ink: '#1f1d1b',
  inkOpacity: 0.9,
  depth: 0.5,
};

/** What picking Deckle or Torn sets the edge sliders to. */
export const EDGE_PRESETS = {
  deckle: { rough: 4, wave: 1, fray: 0.25, seed: 0 },
  torn: { rough: 10, wave: 1, fray: 0.7, seed: 0 },
} as const;

export function makeSheet(patch: Partial<Sheet> = {}): Sheet {
  return {
    id: uid('s'),
    name: 'Sheet',
    x: 540,
    y: 960,
    w: 760,
    h: 1000,
    rotation: 0,
    color: '#efe5cf',
    texture: 'fine',
    grain: 0.55,
    grainScale: 1,
    thickness: 0.4,
    opacity: 1,
    blur: 0.5,
    edge: 'clean',
    radius: 0,
    ...EDGE_PRESETS.deckle,
    outline: null,
    hidden: false,
    locked: false,
    marks: [],
    ...patch,
  };
}

export function makeShapeMark(shape: string, patch: Partial<Mark> = {}): Mark {
  return { ...MARK_BASE, id: uid('m'), name: shape, type: 'shape', shape, ...patch };
}

export function makeTextMark(text: string, patch: Partial<Mark> = {}): Mark {
  return { ...MARK_BASE, id: uid('m'), name: text.slice(0, 18) || 'Text', type: 'text', text, ...patch };
}

export type TextStyleId = 'number' | 'label' | 'body' | 'title';

type TextStyle = Pick<Mark, 'mode' | 'font' | 'weight' | 'italic' | 'size' | 'tracking' | 'leading'> & Partial<Pick<Mark, 'ink' | 'inkOpacity'>>;

/** House text styles, taken from the Books read screen. New text starts from one of these. */
export const TEXT_STYLES: Record<TextStyleId, { label: string; sample: string; style: TextStyle }> = {
  number: {
    label: 'Number',
    sample: '55',
    style: { mode: 'cut', font: 'blackletter', weight: 400, italic: false, size: 560, tracking: -0.04, leading: 1 },
  },
  label: {
    label: 'Label',
    sample: 'BOOKS READ IN 2026',
    style: { mode: 'print', font: 'mono', weight: 400, italic: false, size: 36, tracking: 0.18, leading: 1.2, ink: '#1f1d1b', inkOpacity: 0.9 },
  },
  body: {
    label: 'Body',
    sample: 'That’s 1201% more than\nthe median American adult.',
    style: { mode: 'print', font: 'serif', weight: 400, italic: true, size: 48, tracking: 0, leading: 1.2, ink: '#1f1d1b', inkOpacity: 0.9 },
  },
  title: {
    label: 'Title',
    sample: 'goodreads\nwrapped 2026',
    style: { mode: 'print', font: 'serif', weight: 400, italic: false, size: 52, tracking: 0, leading: 1.2, ink: '#2b3a63', inkOpacity: 0.9 },
  },
};

export function makeStyledText(id: TextStyleId, patch: Partial<Mark> = {}): Mark {
  const { label, sample, style } = TEXT_STYLES[id];
  return makeTextMark(sample, { name: label, ...style, ...patch });
}

/** Which house style a text mark currently matches, if any. Ink is free to vary. */
export function textStyleOf(m: Mark): TextStyleId | null {
  const keys = ['mode', 'font', 'weight', 'italic', 'size', 'tracking', 'leading'] as const;
  const hit = (Object.keys(TEXT_STYLES) as TextStyleId[]).find((id) => keys.every((k) => TEXT_STYLES[id].style[k] === m[k]));
  return hit ?? null;
}

/** A smaller printed line: the "baby text" that sits around the big cut number. */
export function makeCaption(text: string, patch: Partial<Mark> = {}): Mark {
  return makeTextMark(text, {
    mode: 'print',
    font: 'serif',
    weight: 400,
    size: 40,
    tracking: 0,
    leading: 1.2,
    ...patch,
  });
}

export function makeScreen(patch: Partial<Screen> = {}): Screen {
  return {
    id: uid('p'),
    name: 'Screen',
    width: 1080,
    height: 1920,
    background: '#1f1d1b',
    sheets: [makeSheet({ name: 'Board', x: 540, y: 960, w: 1080, h: 1920, color: '#5c3542', texture: 'coarse', thickness: 0, locked: true })],
    ...patch,
  };
}

/** The starting composition: books read, with the number cut through rust into plum and olive. */
export function sampleDoc(): Doc {
  const screen = makeScreen({
    name: 'Books read',
    sheets: [
      makeSheet({ name: 'Board', x: 540, y: 960, w: 1080, h: 1920, color: '#757541', texture: 'coarse', grain: 0.7, thickness: 0, locked: true }),
      makeSheet({
        name: 'Plum laid',
        x: 560,
        y: 900,
        w: 860,
        h: 1240,
        rotation: -2.5,
        color: '#5c3542',
        texture: 'laid',
        grain: 0.6,
        thickness: 0.55,
        edge: 'deckle',
        marks: [
          makeShapeMark('circle', { name: 'Porthole', x: 210, y: -380, w: 200, h: 200 }),
          makeShapeMark('scallop', { name: 'Rosette', mode: 'deboss', x: -250, y: 470, w: 180, h: 180 }),
        ],
      }),
      makeSheet({
        name: 'Rust card',
        x: 520,
        y: 1000,
        w: 840,
        h: 1180,
        rotation: 1.5,
        color: '#b4512b',
        texture: 'fiber',
        grain: 0.55,
        thickness: 0.7,
        marks: [
          makeTextMark('47', { name: 'Big number', x: 0, y: -90, size: 560, weight: 900, tracking: -0.04 }),
          makeCaption('BOOKS READ IN 2026', { x: 0, y: 270, font: 'mono', size: 34, tracking: 0.18, ink: '#f4efe4' }),
          makeCaption('That is one every week or so,\nwith a few long winters.', {
            x: 0,
            y: 400,
            italic: true,
            size: 42,
            ink: '#f4efe4',
          }),
        ],
      }),
      makeSheet({
        name: 'Vellum',
        x: 360,
        y: 360,
        w: 420,
        h: 280,
        rotation: -6,
        color: '#dfe9ee',
        texture: 'parchment',
        grain: 0.5,
        thickness: 0.15,
        opacity: 0.62,
        marks: [makeCaption('your year\nin books', { x: 0, y: 0, font: 'serif', size: 52, ink: '#2b3a63' })],
      }),
    ],
  });
  return { version: 1, screens: [screen], active: screen.id, customShapes: [], starred: [] };
}

/** Deep-copies a sheet with fresh ids, offset so the copy is visible. */
export function cloneSheet(s: Sheet): Sheet {
  return {
    ...s,
    id: uid('s'),
    name: s.name + ' copy',
    x: s.x + 24,
    y: s.y + 24,
    locked: false,
    marks: s.marks.map((m) => ({ ...m, id: uid('m') })),
  };
}

export function cloneMark(m: Mark): Mark {
  return { ...m, id: uid('m'), name: m.name + ' copy', x: m.x + 16, y: m.y + 16 };
}

/** Fills fields added after a document was saved, so older files keep opening. */
export function normalizeDoc(d: Doc): Doc {
  return {
    ...d,
    customShapes: d.customShapes ?? [],
    starred: d.starred ?? [],
    clippings: d.clippings ?? [],
    screens: d.screens.map((sc) => ({
      ...sc,
      sheets: sc.sheets.map((s) => ({
        ...s,
        blur: s.blur ?? 0.5,
        // Before edges had their own sliders, 'rounded' was an edge style and the radius applied to nothing else
        ...(s.rough === undefined && {
          ...EDGE_PRESETS[s.edge === 'torn' ? 'torn' : 'deckle'],
          edge: (s.edge as string) === 'rounded' ? 'clean' : s.edge,
          radius: (s.edge as string) === 'rounded' ? s.radius : 0,
        }),
        marks: s.marks.map((m) => ({ ...m, spread: m.spread ?? 0, border: m.border ?? 0, depth: m.depth ?? 0.5 })),
      })),
    })),
  };
}

export const isDoc = (d: unknown): d is Doc =>
  !!d && typeof d === 'object' && (d as Doc).version === 1 && Array.isArray((d as Doc).screens) && (d as Doc).screens.length > 0;
