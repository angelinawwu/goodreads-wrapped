import type { Mark, Screen, Sheet } from '@/components/cutout/model';

/**
 * Commonplace: a reader's commonplace book. Each screen is a page of one,
 * with slips, cuttings, tags and lace pasted down in a composition.
 * These helpers keep the screen files readable; everything renders through
 * the Cutout Studio's own paper renderer.
 */

/* Palette ----------------------------------------------------------------- */

export const C = {
  // Grounds: bookcloth and board the page is pasted onto
  oxblood: '#4a2230',
  umber: '#2c1f16',
  loden: '#3a4122',
  moss: '#535a2c',
  // Papers
  plum: '#5c3542',
  olive: '#7a8146',
  ochre: '#9a7a3a',
  kraft: '#b08a55',
  parchment: '#efe5cf',
  bone: '#f4efe4',
  glassine: '#dfe9ee',
  lace: '#ece3cf',
  rust: '#a9502d',
  // Inks
  ink: '#1f1d1b',
  navy: '#2b3a63',
  wine: '#4a2230',
  gilt: '#c9a75e',
} as const;

/* Builders ---------------------------------------------------------------- */

let n = 0;
const id = (p: string) => `${p}${++n}`;

type SheetOpts = Partial<Omit<Sheet, 'marks'>> & Pick<Sheet, 'x' | 'y' | 'w' | 'h'>;

export function paper(name: string, o: SheetOpts, marks: Mark[] = []): Sheet {
  return {
    id: id('s'),
    name,
    rotation: 0,
    color: C.parchment,
    texture: 'fine',
    grain: 0.5,
    grainScale: 1,
    thickness: 0.35,
    opacity: 1,
    blur: 0.5,
    edge: 'clean',
    radius: 0,
    rough: 4,
    wave: 1,
    fray: 0.25,
    seed: 0,
    outline: null,
    hidden: false,
    locked: false,
    shadow: 1,
    ...o,
    marks,
  };
}

/** The ground: a full-bleed board with no shadow. */
export const ground = (color: string, texture: Sheet['texture'] = 'linen', marks: Mark[] = [], grain = 0.5): Sheet =>
  paper('Ground', { x: 540, y: 960, w: 1080, h: 1920, color, texture, grain, thickness: 0, shadow: 0 }, marks);

const MARK: Omit<Mark, 'id' | 'name' | 'type' | 'mode'> = {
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
  font: 'serif',
  weight: 400,
  italic: false,
  size: 48,
  tracking: 0,
  leading: 1.15,
  ink: C.ink,
  inkOpacity: 0.9,
  depth: 0.5,
};

type MarkOpts = Partial<Omit<Mark, 'id' | 'type' | 'mode'>>;

export const words = (mode: Mark['mode'], text: string, o: MarkOpts = {}): Mark => ({
  ...MARK,
  id: id('m'),
  name: text.slice(0, 18),
  type: 'text',
  mode,
  text,
  ...o,
});

export const shape = (mode: Mark['mode'], shapeId: string, o: MarkOpts = {}): Mark => ({
  ...MARK,
  id: id('m'),
  name: shapeId,
  type: 'shape',
  mode,
  shape: shapeId,
  inkOpacity: 0,
  ...o,
});

/* Type system ------------------------------------------------------------- */

/** Small caps label in Plex Mono, widely tracked. */
export const label = (text: string, o: MarkOpts = {}) =>
  words('print', text, { font: 'mono', size: 30, tracking: 0.22, leading: 1.3, weight: 500, ...o });

/** Running text: Newsreader italic. */
export const prose = (text: string, o: MarkOpts = {}) =>
  words('print', text, { font: 'serif', italic: true, size: 46, leading: 1.22, ...o });

/** Headline words in Avestrava, the house's ornamental display face. */
export const display = (text: string, o: MarkOpts = {}) =>
  words('print', text, { font: 'avestrava', size: 120, leading: 1, tracking: 0, ...o });

/** A numeral cut clean through the stock in Aktura. */
export const numeral = (text: string, o: MarkOpts = {}) =>
  words('cut', text, { font: 'aktura', size: 560, tracking: -0.03, leading: 1, ...o });

export const screen = (name: string, background: string, sheets: Sheet[]): Screen => ({
  id: name.toLowerCase().replace(/\W+/g, '-'),
  name,
  width: 1080,
  height: 1920,
  background,
  sheets,
});
