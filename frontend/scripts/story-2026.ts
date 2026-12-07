#!/usr/bin/env node
/**
 * Adds the Goodreads Wrapped 2026 story to Cutout Studio, as the "2026" take of each slide.
 *
 *   node scripts/story-2026.ts           Add any 2026 screen the Studio doesn't have yet
 *   node scripts/story-2026.ts --force   Rebuild every 2026 screen from this file (loses Studio edits to them)
 *   node scripts/story-2026.ts --only gw26-quiz,gw26-genre
 *                                        Rebuild just those screens; Studio edits to the others are kept
 *
 * Screens come from three places:
 * - Copies of the designer's own Studio screens (Books read, How tall, TBR pile), with
 *   their sheets and marks kept, and the changes made to them later in Figma applied.
 * - Screens drawn in the Figma file "2026 GW brand visualization" (Month, Ratings night
 *   sky, Quiz ribbon bookmarks, 5 star reads), rebuilt as Studio paper per docs/figma-handoff.md.
 * - Slides with no design yet, drawn in the same hand: umber and plum boards, olive and
 *   wine card, vellum notes, Aktura numbers cut through to the sheet below, Newsreader
 *   lines in bone, Plex Mono labels and Playfair italic asides.
 *
 * Every screen shows placeholder numbers so it can be edited in the Studio; the story fills
 * in the reader's own (lib/wrapped/story26). Marks and sheets the story fills in have fixed
 * ids starting "g26-"; keep those when editing.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeShapeMark, makeSheet, makeTextMark, type Mark, type Screen, type Sheet } from '../components/cutout/model.ts';

const FRONTEND = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(FRONTEND, 'designs', 'cutout-studio.json');
const TAKE = '2026';

/** The designer's swatches (Figma "Frame 8") and the named stocks the screens use. */
const C = {
  umber: '#2c1f16',
  umber700: '#201711',
  plum: '#5c3542',
  plum700: '#472732',
  olive: '#7a8146',
  olive700: '#5d6232',
  wine: '#6e2c3a',
  wine400: '#7e3948',
  wine700: '#54222d',
  indigo: '#37374e',
  indigo400: '#4a4961',
  indigo700: '#28273e',
  chartreuse: '#a3a948',
  vellum: '#dfe9ee',
  parchment: '#efe5cf',
  bone: '#f4efe4',
  navy: '#2b3a63',
  denim: '#22304d',
  gilt: '#c2a861',
  brass: '#b9a05b',
  straw: '#e9d9a6',
  tan: '#a98c60',
  sepia: '#2a1d16',
  charcoal: '#1f1d1b',
  forest: '#2b311b',
  brick: '#b5472c',
  oxblood: '#4a2230',
};

/* ------------------------------------------------------------ helpers -- */

const sheet = (id: string, name: string, patch: Partial<Sheet>): Sheet => makeSheet({ id, name, edge: 'clean', ...patch });
const text = (id: string, value: string, patch: Partial<Mark> = {}): Mark => makeTextMark(value, { id, ...patch });
const shape = (id: string, s: string, patch: Partial<Mark> = {}): Mark => makeShapeMark(s, { id, ...patch });

/**
 * The paper every screen is laid on. It arrives with the rest, like the Board on the designer's
 * screens; between two steps of one slide it stays put (STAY) and only what changes moves.
 */
const ground = (id: string, color: string, texture: Sheet['texture'], patch: Partial<Sheet> = {}): Sheet =>
  sheet(id, 'Ground', {
    x: 540,
    y: 960,
    w: 1080,
    h: 1920,
    color,
    texture,
    grain: 0.7,
    thickness: 0,
    locked: true,
    ...patch,
  });

/** The designer's vellum note: translucent parchment that flutters in from the right. */
const STAY: Sheet['motion'] = { enter: 'stay', exit: 'stay' };

const vellum = (id: string, x: number, y: number, w: number, h: number, rotation: number, patch: Partial<Sheet> = {}): Sheet =>
  sheet(id, 'Vellum note', {
    x,
    y,
    w,
    h,
    rotation,
    color: C.vellum,
    texture: 'parchment',
    grain: 0.55,
    thickness: 0.06,
    opacity: 0.56,
    blur: 0.15,
    edge: 'deckle',
    rough: 4,
    motion: { enter: 'right', exit: 'top', delay: 0.4, idle: 'flutter', amount: 0.4, period: 4 },
    ...patch,
  });

// House type, read off the designer's screens
const serif = (patch: Partial<Mark> = {}): Partial<Mark> => ({ mode: 'print', font: 'serif', weight: 400, size: 52, leading: 1.2, ink: C.bone, inkOpacity: 0.9, ...patch });
const aside = (patch: Partial<Mark> = {}): Partial<Mark> => ({ mode: 'print', font: 'display', weight: 400, italic: true, size: 52, leading: 1.15, ink: C.bone, inkOpacity: 0.8, ...patch });
const label = (patch: Partial<Mark> = {}): Partial<Mark> => ({ mode: 'print', font: 'mono', weight: 400, size: 36, tracking: 0.18, leading: 1.2, ink: C.charcoal, inkOpacity: 0.9, ...patch });
const number = (patch: Partial<Mark> = {}): Partial<Mark> => ({ mode: 'cut', font: 'aktura', weight: 400, size: 560, tracking: -0.02, leading: 1, ...patch });

const screen = (id: string, name: string, slide: string, sheets: Sheet[], patch: Partial<Screen> = {}): Screen => ({
  id,
  name: `${slide} · 2026 · ${name}`,
  width: 1080,
  height: 1920,
  background: C.charcoal,
  sheets,
  transition: { enter: 'bottom', exit: 'top' },
  story: { slide, take: TAKE, picked: true },
  ...patch,
});

/** A designer's screen, copied with "g26-" ids so the story can find its sheets and marks. */
function copyOf(doc: { screens: Screen[] }, from: string, id: string, name: string, slide: string, edit: (s: Screen) => void = () => {}): Screen {
  const source = doc.screens.find((s) => s.id === from);
  if (!source) throw new Error(`Studio screen ${from} is missing`);
  const copy: Screen = structuredClone(source);
  copy.id = id;
  copy.name = `${slide} · 2026 · ${name}`;
  copy.story = { slide, take: TAKE, picked: true };
  delete copy.between;
  for (const s of copy.sheets) {
    s.id = `g26-${s.id}`;
    for (const m of s.marks) m.id = `g26-${m.id}`;
  }
  edit(copy);
  return copy;
}

const findMark = (sc: Screen, id: string) => {
  const m = sc.sheets.flatMap((s) => s.marks).find((x) => x.id === id);
  if (!m) throw new Error(`${sc.id} has no mark ${id}`);
  return m;
};

/* ------------------------------------------------------------ screens -- */

/** 1. Hook. No design yet: the Books read collage, opened up, with the year cut through the card. */
function hook(): Screen {
  return screen('gw26-hook', 'the year cut through', 'Hook', [
    ground('g26-hook-ground', C.umber, 'fiber'),
    sheet('g26-hook-plum', 'Plum laid', {
      x: 560,
      y: 760,
      w: 900,
      h: 1180,
      rotation: -3,
      color: C.plum,
      texture: 'linen',
      grain: 0.74,
      grainScale: 2.5,
      thickness: 0.27,
      edge: 'deckle',
      rough: 13,
      seed: 2,
      motion: { enter: 'bottom', exit: 'top', delay: 0 },
      marks: [shape('g26-hook-fleuron', 'orn-fleuron-37', { mode: 'cut', x: 250, y: -400, w: 460, h: 460, rotation: -1.5, spread: 4 })],
    }),
    sheet('g26-hook-card', 'Year card', {
      x: 520,
      y: 1080,
      w: 860,
      h: 1060,
      rotation: 2,
      color: C.olive,
      texture: 'fiber',
      thickness: 0.47,
      edge: 'deckle',
      rough: 4,
      radius: 8,
      shadow: 1.98,
      lift: 1.35,
      softness: 0.2,
      motion: { enter: 'bottom', exit: 'top', delay: 0.12 },
      marks: [
        shape('g26-hook-lace', 'doily-lace-heart', { mode: 'deboss', x: 380, y: 520, w: 820, h: 820, rotation: -140, inkOpacity: 0, depth: 0.33 }),
        text('g26-hook-year', '2026', number({ y: -150, size: 400, ink: C.charcoal })),
        text('g26-hook-line', 'You read.\nWe noticed.', serif({ y: 200, size: 64, ink: C.charcoal })),
        text('g26-hook-label', 'GOODREADS WRAPPED', label({ y: 400 })),
      ],
    }),
    vellum('g26-hook-note', 300, 290, 460, 230, -6, {
      marks: [text('g26-hook-note-text', "Let's see what you've\nbeen up to.", serif({ size: 44, ink: C.navy }))],
    }),
  ]);
}

/** 2. Books read: the designer's own screen. */
const booksRead = (doc: { screens: Screen[] }) => copyOf(doc, 'pl0j4a36', 'gw26-books', 'count cut through the card', 'Books read');

/** 3. Pages: "How tall", the designer's stack of olive spines. */
const pages = (doc: { screens: Screen[] }) => copyOf(doc, 'pldwi1kr', 'gw26-pages', 'how tall', 'Pages');

/**
 * 4. Months, from the Figma "Month" frame: a ribbon per month hung from the top, as long as
 * the month was busy, over wine bookcloth with the month cut through to chartreuse.
 */
function months(): Screen {
  const colors = [C.wine400, C.chartreuse, C.olive700];
  const lengths = [315, 399, 820, 484, 399, 231, 63, 147, 568, 652, 568, 736];
  const ribbons = 'JFMAMJJASOND'.split('').map((letter, i) => {
    const h = lengths[i];
    return sheet(`g26-months-ribbon-${i}`, `Ribbon ${letter}${i}`, {
      x: 79 + i * 84.25,
      y: h / 2 - 8,
      w: 60,
      h,
      color: colors[i % 3],
      texture: 'fine',
      grain: 0.55,
      thickness: 0.15,
      outline: 'gw-bookmark',
      shadow: 0.7,
      motion: { enter: 'top', exit: 'top', delay: 0.15 + i * 0.03, idle: 'sway', amount: 0.25, period: 5 + (i % 4) },
      marks: [text(`g26-months-letter-${i}`, letter, label({ y: h / 2 - 52, size: 20, tracking: 0, ink: C.sepia, inkOpacity: 0.65 }))],
    });
  });
  const knots = [-290, 290].flatMap((x) => [0, 596].map((y) => ({ x, y })));
  return screen('gw26-months', 'ribbons over bookcloth', 'Months', [
    ground('g26-months-ground', C.chartreuse, 'fiber'),
    sheet('g26-months-cloth', 'Cloth', {
      x: 540,
      y: 960,
      w: 1080,
      h: 1920,
      color: C.wine,
      texture: 'linen',
      grain: 0.8,
      grainScale: 1.6,
      thickness: 0.4,
      motion: { enter: 'bottom', exit: 'top' },
      marks: [
        ...[-290, 290].map((x, i) => shape(`g26-months-rule-v${i}`, 'square', { mode: 'deboss', x, y: 0, w: 8, h: 1920, inkOpacity: 0, depth: 0.2 })),
        ...[-594, 2, 596].map((y, i) => shape(`g26-months-rule-h${i}`, 'square', { mode: 'deboss', x: 0, y, w: 1080, h: 8, inkOpacity: 0, depth: 0.2 })),
        ...knots.map((k, i) => shape(`g26-months-knot-${i}`, 'quatrefoil', { mode: 'deboss', x: k.x, y: k.y, w: 150, h: 150, border: 9, inkOpacity: 0, depth: 0.3 })),
        text('g26-months-lead', 'Your busiest month was', serif({ y: 58 })),
        text('g26-months-name', 'March', { mode: 'cut', font: 'blackletter', weight: 400, size: 300, leading: 1, x: 0, y: 260 }),
        text('g26-months-line', 'Nine books. Something happened,\nand we respect it.', serif({ y: 737 })),
      ],
    }),
    ...ribbons,
  ], { reflow: { hang: true } }); // The ribbons stay hung from the top on any phone
}

/**
 * 5. Ratings, from the Figma "Ratings · Nouveau · night sky" frame: a navy sky over brass,
 * a star cut through for every star given on average, the rest only pressed in.
 */
function ratings(): Screen {
  const stars = [
    { x: 206, y: 244, r: -12 },
    { x: 444, y: 360, r: 8 },
    { x: 521, y: 619, r: -4 },
    { x: 759, y: 531, r: 14 },
    { x: 904, y: 754, r: -10 },
  ];
  return screen('gw26-ratings', 'night sky', 'Ratings', [
    ground('g26-ratings-ground', C.brass, 'felt', { grain: 0.55 }),
    sheet('g26-ratings-sky', 'Sky', {
      x: 540,
      y: 960,
      w: 1080,
      h: 1920,
      color: C.denim,
      texture: 'felt',
      grain: 0.6,
      thickness: 0.5,
      motion: { enter: 'bottom', exit: 'top' },
      marks: [
        ...stars.map((s, i) =>
          shape(`g26-ratings-star-${i}`, 'star', { mode: i < 4 ? 'cut' : 'deboss', x: s.x - 540, y: s.y - 960, w: 160, h: 160, rotation: s.r, inkOpacity: 0, depth: 0.5 }),
        ),
        text('g26-ratings-lead', 'On average, you gave', serif({ y: 11 })),
        text('g26-ratings-number', '3.9', number({ y: 259, size: 480 })),
        text('g26-ratings-unit', 'stars.', serif({ y: 507 })),
        text('g26-ratings-line', 'Mostly bangers, a few duds.', aside({ y: 716 })),
      ],
    }),
  ]);
}

/**
 * 6. Authors: the designer's "Average rating" screen as it now reads in Figma: "You read
 * the works of 45 authors. One stood out to us."
 */
const authors = (doc: { screens: Screen[] }) =>
  copyOf(doc, 'p4bv0549', 'gw26-authors', 'framed count', 'Authors', (sc) => {
    Object.assign(findMark(sc, 'g26-mmfiqf4k'), { text: 'You read the works of', y: -40 });
    Object.assign(findMark(sc, 'g26-mtd9bajy'), { text: '45' });
    Object.assign(findMark(sc, 'g26-mkmq9yhn'), { text: 'authors.', font: 'serif', size: 52, tracking: 0, inkOpacity: 0.9 });
    Object.assign(findMark(sc, 'g26-m80j47gm'), { text: 'One stood out to us.', y: 488 });
  });

/** 7. Top author. No design yet: a bookplate on olive, the count cut through to wine. */
function topAuthor(): Screen {
  return screen('gw26-topauthor', 'bookplate', 'Top author', [
    ground('g26-topauthor-ground', C.olive700, 'laid', {
      grain: 0.8,
      grainScale: 1.9,
      marks: [text('g26-topauthor-line', 'At this point they should\nknow your name.', serif({ y: 680 }))],
    }),
    sheet('g26-topauthor-wine', 'Wine card', {
      x: 560,
      y: 880,
      w: 800,
      h: 1180,
      rotation: 3.5,
      color: C.wine,
      texture: 'linen',
      grain: 0.8,
      thickness: 0.3,
      edge: 'deckle',
      rough: 6,
      motion: { enter: 'bottom', exit: 'top' },
    }),
    sheet('g26-topauthor-plate', 'Bookplate', {
      x: 520,
      y: 860,
      w: 760,
      h: 1140,
      rotation: -2,
      color: C.parchment,
      texture: 'fine',
      grain: 0.9,
      thickness: 0.35,
      edge: 'deckle',
      rough: 5,
      radius: 6,
      motion: { enter: 'bottom', exit: 'top', delay: 0.1 },
      marks: [
        shape('g26-topauthor-frame', 'frame-4-08', { mode: 'deboss', w: 680, h: 1060, ink: C.olive700, inkOpacity: 0, depth: 0.28 }),
        text('g26-topauthor-label', 'MOST READ', label({ y: -410, size: 30, inkOpacity: 0.6 })),
        text('g26-topauthor-name', 'Viet Thanh\nNguyen', serif({ y: -270, size: 76, leading: 1.05, italic: true, ink: C.charcoal })),
        text('g26-topauthor-count', '3', number({ y: 30, size: 380 })),
        text('g26-topauthor-unit', 'BOOKS', label({ y: 200, size: 30 })),
        text('g26-topauthor-titles', 'The Sympathizer\nThe Committed\nA Man of Two Faces', serif({ y: 360, size: 34, italic: true, ink: C.wine, leading: 1.3 })),
      ],
    }),
  ]);
}

/**
 * 8. Quiz, from the Figma "Quiz · Herbarium · luggage tags" frame (153:3261): four ribbon
 * bookmarks hung from the top edge, each a genre pressed in gilt near its tail, under a vellum
 * question. Tapping one tugs it down; the rest are drawn back up (see beats.ts). A straw slip skips.
 */
const RIBBONS = [
  { x: 161, h: 1274, color: C.plum, label: 'Literary\nfiction' },
  { x: 414, h: 1462, color: C.wine400, label: 'Fantasy' },
  { x: 666, h: 1274, color: C.indigo, label: 'Mystery' },
  { x: 918, h: 1650, color: C.wine700, label: 'Tax law' },
];

/** How far a ribbon runs on above the top edge, so it still hangs from it when it's tugged down. */
const TUCK = 200;

/**
 * A grosgrain bookmark ribbon hanging from the top edge, notched at its tail. `h` is how far
 * it hangs into the page; it carries on TUCK past the top, out of sight.
 */
const ribbon = (id: string, name: string, x: number, w: number, h: number, color: string, patch: Partial<Sheet> = {}): Sheet =>
  sheet(id, name, {
    x,
    y: (h - TUCK) / 2,
    w,
    h: h + TUCK,
    color,
    texture: 'linen',
    grain: 0.8,
    grainScale: 1.4,
    thickness: 0.18,
    outline: 'gw-bookmark',
    ...patch,
  });

const gilt = (id: string, value: string, y: number, size: number): Mark =>
  text(id, value, { mode: 'deboss', font: 'serif', weight: 400, italic: true, size, leading: 1.25, y, ink: C.gilt, inkOpacity: 1, depth: 0.32 });

function quiz(): Screen {
  const ribbons = RIBBONS.map((r, i) =>
    ribbon(`g26-quiz-ribbon-${i}`, `Ribbon ${i + 1}`, r.x, 180, r.h, r.color, {
      motion: { enter: 'top', exit: 'top', delay: 0.06 * i, idle: 'sway', amount: 0.18, period: 7 + i },
      marks: [gilt(`g26-quiz-label-${i}`, r.label, (r.h + TUCK) / 2 - 180, 44)],
    }),
  );
  return screen(
    'gw26-quiz',
    'ribbon bookmarks',
    'Quiz',
    [
      ground('g26-quiz-ground', C.umber, 'fiber'),
      ...ribbons,
      vellum('g26-quiz-note', 534, 420, 820, 400, -5, {
        marks: [
          text('g26-quiz-question', 'Take a guess... what was your\ntop genre this year?', serif({ y: -40, ink: C.navy })),
          shape('g26-quiz-key-a', 'keyhole', { mode: 'cut', x: 10, y: 175, w: 100, h: 110 }),
          shape('g26-quiz-key-b', 'keyhole', { mode: 'cut', x: 265, y: 175, w: 100, h: 110 }),
        ],
      }),
      // Clear of the bottom edge, so it's laid out in the middle rather than hung from the bottom too
      sheet('g26-quiz-skip', 'Skip', {
        x: 540,
        y: 1780,
        w: 440,
        h: 80,
        rotation: 2,
        color: C.straw,
        texture: 'fiber',
        thickness: 0.1,
        edge: 'torn',
        rough: 6,
        fray: 0.6,
        motion: { enter: 'bottom', exit: 'bottom', delay: 0.4 },
        marks: [text('g26-quiz-skip-text', 'I’d rather not know.', label({ size: 26, tracking: 0.04 }))],
      }),
    ],
    // The ribbons stay hung from the top on any phone
    { reflow: { hang: true } },
  );
}

/** 9. Genre reveal: the right ribbon from the quiz, carried over and hung wide on indigo. */
function genre(): Screen {
  return screen(
    'gw26-genre',
    'the ribbon up close',
    'Genre',
    [
      ground('g26-genre-ground', C.indigo, 'linen', {
        grain: 0.85,
        grainScale: 2.4,
        marks: [
          text('g26-genre-share', 'took up 42% of your year.', serif({ y: 310 })),
          text('g26-genre-line', 'A clear favorite.\nOthers were invited.', aside({ y: 420, size: 44 })),
        ],
      }),
      ribbon('g26-genre-ribbon', 'Ribbon top', 540, 380, 1180, C.wine400, {
        motion: { enter: 'stay', exit: 'top', idle: 'sway', amount: 0.12, period: 9 },
        marks: [gilt('g26-genre-name', 'Fantasy', (1180 + TUCK) / 2 - 300, 96)],
      }),
      // Clear of the bottom edge, so it's laid out with the caption rather than hung under it
      sheet('g26-genre-list', 'Ranking', {
        x: 540,
        y: 1660,
        w: 760,
        h: 320,
        rotation: 1.5,
        color: C.parchment,
        texture: 'fine',
        grain: 0.9,
        thickness: 0.3,
        edge: 'deckle',
        rough: 4,
        motion: { enter: 'bottom', exit: 'bottom', delay: 0.25 },
        marks: [text('g26-genre-rows', '1  FANTASY            18\n2  ROMANCE             9\n3  MYSTERY             6', label({ size: 30, tracking: 0.06, leading: 1.6, ink: C.indigo700 }))],
      }),
    ],
    { reflow: { hang: true } },
  );
}

/** 10–11. Pile math: the designer's TBR pile screens, library card, pocket and all. */
const pileCount = (doc: { screens: Screen[] }) => copyOf(doc, 'pew9k995', 'gw26-pile', 'missing books', 'Pile');
const pileYear = (doc: { screens: Screen[] }) =>
  copyOf(doc, 'pkkveqt9', 'gw26-pileyear', 'due date', 'Pile year', (sc) => {
    // Figma's wording for the second note
    Object.assign(findMark(sc, 'g26-mi845fp0'), { text: "At this speed,\nyou'll finish in the year" });
  });

/** 12. Hot take. No design yet: the book on a ticket, two straw slips to answer with. */
function hotTake(): Screen {
  return screen('gw26-hottake', 'the book on a ticket', 'Hot take', [
    ground('g26-hottake-ground', C.plum700, 'linen', { grain: 0.8, grainScale: 2.2 }),
    sheet('g26-hottake-ticket', 'Ticket', {
      x: 540,
      y: 760,
      w: 840,
      h: 504,
      rotation: -2.5,
      color: C.parchment,
      texture: 'fine',
      grain: 0.9,
      thickness: 0.35,
      outline: 'gw-ticket',
      motion: { enter: 'stay', exit: 'top', delay: 0.1 },
      marks: [
        text('g26-hottake-label', 'ADMIT ONE OPINION', label({ y: -170, size: 26, inkOpacity: 0.55 })),
        text('g26-hottake-title', 'The Big Sleep', serif({ y: -30, size: 72, italic: true, leading: 1.05, ink: C.charcoal })),
        text('g26-hottake-author', 'RAYMOND CHANDLER', label({ y: 110, size: 26, ink: C.wine })),
      ],
    }),
    vellum('g26-hottake-note', 520, 300, 780, 260, 2, {
      marks: [text('g26-hottake-question', 'Did you rate it higher or\nlower than everyone else?', serif({ ink: C.navy }))],
    }),
    ...['Higher', 'Lower'].map((word, i) =>
      sheet(`g26-hottake-choice-${i}`, word, {
        x: i ? 740 : 330,
        y: 1300 + i * 40,
        w: 380,
        h: 170,
        rotation: i ? 3 : -4,
        color: i ? C.tan : C.straw,
        texture: 'fiber',
        thickness: 0.25,
        edge: 'deckle',
        rough: 5,
        motion: { enter: 'bottom', exit: 'bottom', delay: 0.2 + i * 0.06 },
        marks: [text(`g26-hottake-choice-text-${i}`, word, { mode: 'deboss', font: 'serif', weight: 400, italic: true, size: 72, leading: 1, ink: C.plum700, inkOpacity: 1, depth: 0.3 })],
      }),
    ),
  ]);
}

/** 12b. Hot take, answered: the slips fall away and the two ratings come up side by side. */
function hotTakeReveal(): Screen {
  return screen(
    'gw26-hottake-reveal',
    'answered',
    'Hot take reveal',
    [
      ground('g26-hottake-ground', C.plum700, 'linen', { grain: 0.8, grainScale: 2.2, motion: STAY }),
      sheet('g26-hottake-ticket', 'Ticket', {
        x: 540,
        y: 640,
        w: 760,
        h: 456,
        rotation: -2.5,
        color: C.parchment,
        texture: 'fine',
        grain: 0.9,
        thickness: 0.35,
        outline: 'gw-ticket',
        motion: { enter: 'stay', exit: 'top' },
        marks: [
          text('g26-hottake-label', 'ADMIT ONE OPINION', label({ y: -150, size: 24, inkOpacity: 0.55 })),
          text('g26-hottake-title', 'The Big Sleep', serif({ y: -26, size: 64, italic: true, leading: 1.05, ink: C.charcoal })),
          text('g26-hottake-author', 'RAYMOND CHANDLER', label({ y: 100, size: 24, ink: C.wine })),
        ],
      }),
      vellum('g26-hottake-verdict', 540, 240, 760, 200, -2, {
        motion: { enter: 'right', exit: 'top', idle: 'flutter', amount: 0.4, period: 4 },
        marks: [text('g26-hottake-response', 'You know exactly what you did.', serif({ ink: C.navy }))],
      }),
      sheet('g26-hottake-scores', 'Scores', {
        x: 540,
        y: 1330,
        w: 900,
        h: 760,
        rotation: 1.5,
        color: C.wine,
        texture: 'linen',
        grain: 0.8,
        thickness: 0.45,
        edge: 'deckle',
        rough: 6,
        motion: { enter: 'bottom', exit: 'bottom', delay: 0.1 },
        marks: [
          text('g26-hottake-them-label', 'EVERYONE', label({ x: -210, y: -270, size: 28, ink: C.bone, inkOpacity: 0.7 })),
          text('g26-hottake-them', '3.93', number({ x: -210, y: -90, size: 250 })),
          text('g26-hottake-you-label', 'YOU', label({ x: 210, y: -270, size: 28, ink: C.bone, inkOpacity: 0.7 })),
          text('g26-hottake-you', '2', number({ x: 210, y: -90, size: 250 })),
          text('g26-hottake-line', 'Bold. Brave. Possibly unhinged.', aside({ y: 110, size: 46 })),
          text('g26-hottake-quote', '“I can see how this would be\nexciting in the 30’s”', serif({ y: 250, size: 34, italic: true, inkOpacity: 0.75 })),
        ],
      }),
    ],
    { transition: { enter: 'bottom', exit: 'top' } },
  );
}

/** Two bookplates for the final round, as drawn on the designer's "5 star reads" board. */
function plate(i: number, x: number, y: number, w: number, h: number, rotation: number, motion: Sheet['motion']): Sheet {
  return sheet(`g26-boty-plate-${i}`, `Plate ${i + 1}`, {
    x,
    y,
    w,
    h,
    rotation,
    color: C.parchment,
    texture: 'fine',
    grain: 0.9,
    thickness: 0.4,
    edge: 'deckle',
    rough: 4,
    radius: 6,
    motion,
    marks: [
      shape(`g26-boty-plate-frame-${i}`, 'frame-2-13', { mode: 'deboss', w: w - 50, h: h - 50, ink: C.forest, inkOpacity: 0, depth: 0.25 }),
      text(`g26-boty-plate-stars-${i}`, '★★★★★', label({ y: -h / 2 + 90, size: 30, tracking: 0.2, ink: C.brass, inkOpacity: 1 })),
      text(`g26-boty-plate-title-${i}`, i ? 'Piranesi' : 'The Wonder', serif({ y: -20, size: 54, italic: true, leading: 1.05, ink: C.charcoal })),
      text(`g26-boty-plate-author-${i}`, i ? 'SUSANNA CLARKE' : 'EMMA DONOGHUE', label({ y: h / 2 - 110, size: 22, ink: C.wine })),
    ],
  });
}

/** The designer's "5 star reads" board: forest green with a brass frame pressed in. */
const forestBoard = (doc: { screens: Screen[] }, id: string, words: Mark[], motion?: Sheet['motion']) => {
  const source = doc.screens.find((s) => s.id === 'p7it3113')?.sheets.find((s) => s.name === 'Board');
  const frame = source?.marks.find((m) => m.shape === 'frame-7-09');
  return ground(id, source?.color ?? C.forest, source?.texture ?? 'fine', {
    grain: source?.grain ?? 1,
    grainScale: source?.grainScale ?? 1.8,
    marks: [...(frame ? [{ ...structuredClone(frame), id: 'g26-boty-frame' }] : []), ...words],
    motion,
  });
};

/** 13. Book of the year: two five-star reads, pick one. */
const bookOfYear = (doc: { screens: Screen[] }) =>
  screen('gw26-boty', 'two bookplates', 'Book of the year', [
    forestBoard(doc, 'g26-boty-ground', [text('g26-boty-question', 'Okay, final round.\nYour book of the year?', serif({ y: -560 }))]),
    plate(0, 320, 1040, 430, 640, -3, { enter: 'bottom', exit: 'bottom', delay: 0.1 }),
    plate(1, 770, 1080, 430, 640, 3.5, { enter: 'bottom', exit: 'bottom', delay: 0.18 }),
  ]);

/** 13b. The winner, carried to the middle and set larger. */
const bookOfYearPicked = (doc: { screens: Screen[] }) =>
  screen('gw26-boty-picked', 'the winner', 'Book of the year picked', [
    forestBoard(doc, 'g26-boty-ground', [
      text('g26-boty-verdict-line', 'The people have spoken.', serif({ y: 580 })),
      text('g26-boty-verdict-aside', '(The people is you.)', aside({ y: 660, size: 44 })),
    ], STAY),
    plate(0, 540, 900, 560, 834, -1.5, { enter: 'stay', exit: 'top' }),
  ]);

/**
 * 14. Title build-up: a pair of doors over the card, from the "Title build-up · closed doors"
 * screen, set in the 2026 stocks. Holding them pulls them ajar (Story26's pose); when the hold
 * is long enough they swing out left and right, and the card behind is read out.
 */
const door = (side: 'L' | 'R'): Sheet => {
  const left = side === 'L';
  const s = left ? 1 : -1;
  return sheet(`g26-title-door-${side}`, `Door ${side}`, {
    x: left ? 272 : 808,
    y: 960,
    w: 548,
    h: 1940,
    color: C.plum,
    texture: 'laid',
    grain: 0.8,
    thickness: 0.55,
    motion: { enter: left ? 'left' : 'right', exit: left ? 'left' : 'right' },
    marks: [
      shape(`g26-title-door-panel-${side}`, 'frame-2-13', { mode: 'deboss', x: 10 * s, y: -40, w: 440, h: 1500, ink: C.gilt, inkOpacity: 0, depth: 0.3 }),
      shape(`g26-title-door-fleuron-${side}`, 'orn-fleuron-21', { mode: 'deboss', x: 10 * s, y: 160, w: 220, h: 220, ink: C.gilt, inkOpacity: 0, depth: 0.28 }),
      shape(`g26-title-door-knob-${side}`, 'circle', { mode: 'print', x: 222 * s, y: 40, w: 46, h: 46, ink: C.brass, inkOpacity: 1 }),
      shape(`g26-title-door-key-${side}`, 'keyhole', { mode: 'cut', x: 222 * s, y: 130, w: 36, h: 56 }),
    ],
  });
};

/** The card the doors open onto; the same sheet on both steps, so it doesn't move when they part. */
const titleCard = (): Sheet =>
  sheet('g26-title-card', 'Card', {
    x: 540,
    y: 900,
    w: 880,
    h: 760,
    rotation: -1.5,
    color: C.parchment,
    texture: 'fine',
    grain: 0.9,
    thickness: 0.4,
    edge: 'deckle',
    rough: 4,
    motion: { enter: 'stay', exit: 'top' },
    marks: [
      shape('g26-title-card-frame', 'frame-2-13', { mode: 'deboss', w: 820, h: 700, ink: C.wine, inkOpacity: 0, depth: 0.22 }),
      text('g26-title-you', 'you are a', serif({ y: -200, size: 48, ink: C.wine })),
      text('g26-title-name', 'sunday-night\nfantasy binger', serif({ y: 10, size: 92, italic: true, leading: 1.02, ink: C.charcoal })),
      text('g26-title-why', '(42% fantasy and a 6-book week in March, mostly.)', serif({ y: 240, size: 38, ink: C.charcoal, inkOpacity: 0.7 })),
    ],
  });

const titleGround = (motion?: Sheet['motion']) =>
  ground('g26-title-ground', C.wine700, 'linen', {
    grain: 0.8,
    grainScale: 2,
    motion,
    marks: [shape('g26-title-frame', 'frame-4-08', { mode: 'deboss', w: 1002, h: 1832, ink: C.olive, inkOpacity: 1, depth: 0.28 })],
  });

function titleSealed(): Screen {
  return screen('gw26-title', 'closed doors', 'Title', [
    titleGround(),
    titleCard(),
    door('L'),
    door('R'),
    vellum('g26-title-note', 540, 280, 760, 260, -2, {
      motion: { enter: 'top', exit: 'top', delay: 0.35, idle: 'flutter', amount: 0.3, period: 4 },
      marks: [text('g26-title-lead', 'Based on everything\nyou read this year…', serif({ ink: C.navy }))],
    }),
    sheet('g26-title-hint', 'Hint', {
      x: 540,
      y: 1700,
      w: 520,
      h: 90,
      rotation: -1.5,
      color: C.straw,
      texture: 'fiber',
      thickness: 0.1,
      edge: 'torn',
      rough: 6,
      fray: 0.6,
      motion: { enter: 'bottom', exit: 'bottom', delay: 0.45 },
      marks: [text('g26-title-hint-text', 'PRESS AND HOLD THE DOORS', label({ size: 26, tracking: 0.14 }))],
    }),
  ]);
}

/** 15. Title reveal: the doors gone, the card read out. */
function titleOpen(): Screen {
  return screen('gw26-title-open', 'card read out', 'Title reveal', [titleGround(STAY), titleCard()]);
}

/**
 * 0. Start: the page that asks for a Goodreads profile (/make). The Books read collage, with
 * a parchment slip the profile form is laid over (Story26's Start).
 */
function start(): Screen {
  return screen('gw26-start', 'profile slip', 'Start', [
    ground('g26-start-ground', C.umber, 'fiber'),
    sheet('g26-start-plum', 'Plum laid', {
      x: 590,
      y: 590,
      w: 900,
      h: 1000,
      rotation: -3,
      color: C.plum,
      texture: 'laid',
      grain: 0.8,
      thickness: 0.35,
      edge: 'deckle',
      rough: 5,
      motion: { enter: 'top', exit: 'top' },
      marks: [shape('g26-start-fleuron', 'orn-fleuron-37', { mode: 'cut', x: 250, y: -330, w: 380, h: 380, rotation: 4, spread: 4 })],
    }),
    sheet('g26-start-card', 'Title card', {
      x: 520,
      y: 770,
      w: 860,
      h: 900,
      rotation: 2,
      color: C.olive,
      texture: 'fine',
      grain: 0.8,
      thickness: 0.4,
      edge: 'deckle',
      rough: 4,
      motion: { enter: 'top', exit: 'top', delay: 0.08 },
      marks: [
        shape('g26-start-lace', 'doily-lace-heart', { mode: 'deboss', x: 380, y: 420, w: 760, h: 760, ink: C.olive700, inkOpacity: 0, depth: 0.25 }),
        text('g26-start-name', 'Goodreads\nWrapped', { mode: 'cut', font: 'blackletter', weight: 400, size: 150, leading: 1, y: -170 }),
        text('g26-start-year', '2026', number({ size: 300, y: 140 })),
        text('g26-start-line', 'Your year in books,\nread off your shelves.', serif({ y: 360, size: 44, ink: C.bone })),
      ],
    }),
    // The profile form is laid over this slip on /make (components/wrapped26/Start26.tsx)
    sheet('g26-start-slip', 'Slip', {
      x: 540,
      y: 1440,
      w: 920,
      h: 440,
      rotation: -1,
      color: C.parchment,
      texture: 'fine',
      grain: 0.9,
      thickness: 0.3,
      edge: 'deckle',
      rough: 4,
      motion: { enter: 'bottom', exit: 'bottom', delay: 0.2 },
      marks: [text('g26-start-label', 'YOUR GOODREADS PROFILE', label({ y: -150, size: 28, tracking: 0.16, inkOpacity: 0.7 }))],
    }),
  ]);
}

/** 16. Summary: everything on one bookplate, ready to save. */
function summary(): Screen {
  const row = (i: number, name: string, value: string) => [
    // Key over value, both centered, so a long book title has the plate's whole width
    text(`g26-summary-key-${i}`, name, label({ y: -130 + i * 128, size: 22, inkOpacity: 0.55, tracking: 0.14 })),
    text(`g26-summary-value-${i}`, value, serif({ y: -84 + i * 128, size: 44, ink: C.charcoal })),
  ];
  return screen('gw26-summary', 'bookplate', 'Summary', [
    ground('g26-summary-ground', C.umber, 'fiber', {
      marks: [text('g26-summary-close', "That's your year. Go add three more books\nto a pile you won't read.", serif({ y: 740, size: 40, inkOpacity: 0.75 }))],
    }),
    sheet('g26-summary-plum', 'Plum laid', {
      x: 590,
      y: 860,
      w: 900,
      h: 1420,
      rotation: 2.5,
      color: C.plum,
      texture: 'linen',
      grain: 0.74,
      grainScale: 2.5,
      thickness: 0.27,
      edge: 'deckle',
      rough: 13,
      motion: { enter: 'bottom', exit: 'top' },
      marks: [shape('g26-summary-fleuron', 'orn-fleuron-37', { mode: 'cut', x: 300, y: -560, w: 300, h: 300, rotation: 4, spread: 4 })],
    }),
    sheet('g26-summary-card', 'Bookplate', {
      x: 530,
      y: 880,
      w: 880,
      h: 1360,
      rotation: -1.5,
      color: C.parchment,
      texture: 'fine',
      grain: 0.9,
      thickness: 0.4,
      edge: 'deckle',
      rough: 4,
      radius: 6,
      motion: { enter: 'bottom', exit: 'top', delay: 0.1 },
      marks: [
        shape('g26-summary-frame', 'frame-4-08', { mode: 'deboss', w: 800, h: 1280, ink: C.wine, inkOpacity: 0, depth: 0.25 }),
        text('g26-summary-label', 'GOODREADS WRAPPED 2026', label({ y: -540, size: 26, inkOpacity: 0.6 })),
        text('g26-summary-title', 'sunday-night\nfantasy binger', serif({ y: -380, size: 80, italic: true, leading: 1.02, ink: C.wine })),
        shape('g26-summary-rule', 'square', { mode: 'print', y: -200, w: 520, h: 2, ink: C.wine, inkOpacity: 0.4 }),
        ...row(0, 'BOOKS', '43'),
        ...row(1, 'PAGES', '13,898'),
        ...row(2, 'TOP GENRE', 'Fantasy'),
        ...row(3, 'BOOK OF THE YEAR', 'Piranesi'),
        ...row(4, 'QUIRK', '6 books in one week'),
      ],
    }),
  ]);
}

/* -------------------------------------------------------------- write -- */

const doc = JSON.parse(readFileSync(FILE, 'utf8')) as { screens: Screen[]; savedAt?: number };
const force = process.argv.includes('--force');
// --only gw26-quiz,gw26-genre rebuilds just those screens, leaving Studio edits to the rest alone
const onlyArg = process.argv.find((a) => a.startsWith('--only'));
const only = onlyArg ? new Set((onlyArg.includes('=') ? onlyArg.split('=')[1] : process.argv[process.argv.indexOf(onlyArg) + 1]).split(',')) : null;
const built: Screen[] = [
  start(),
  hook(),
  booksRead(doc),
  pages(doc),
  months(),
  ratings(),
  authors(doc),
  topAuthor(),
  quiz(),
  genre(),
  pileCount(doc),
  pileYear(doc),
  hotTake(),
  hotTakeReveal(),
  bookOfYear(doc),
  bookOfYearPicked(doc),
  titleSealed(),
  titleOpen(),
  summary(),
];

let added = 0;
for (const sc of built) {
  const at = doc.screens.findIndex((s) => s.id === sc.id);
  if (only && !only.has(sc.id)) continue;
  if (at >= 0 && !force && !only) continue;
  if (at >= 0) doc.screens[at] = sc;
  else doc.screens.push(sc);
  added++;
}
if (added) {
  // Newer than any copy a browser holds, so the Studio loads this one
  doc.savedAt = Date.now();
  writeFileSync(FILE, JSON.stringify(doc, null, 2) + '\n');
}
console.log(`[story-2026] ${added ? `wrote ${added} screen${added === 1 ? '' : 's'}` : 'nothing to add'} (${built.length} in the 2026 take)`);
