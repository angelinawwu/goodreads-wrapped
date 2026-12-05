import type { Mark, Screen } from '@/components/cutout/model';
import { C, display, ground, label, numeral, paper, prose, screen, shape, words } from './kit';

export type Cue = 'lay' | 'slide' | 'press' | 'rise' | 'none';
export type Page = { screen: Screen; cues?: Record<string, Cue>; order?: string[] };

/* Sample year ------------------------------------------------------------- */

const MONTHS: [string, number][] = [
  ['Jan', 3], ['Feb', 4], ['Mar', 9], ['Apr', 5], ['May', 4], ['Jun', 2],
  ['Jul', 0], ['Aug', 1], ['Sep', 6], ['Oct', 7], ['Nov', 6], ['Dec', 8],
];

/** A row of punched holes, one per book, five to a row. */
function punches(count: number, y0: number, r = 20, gap = 56): Mark[] {
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / 5);
    const inRow = Math.min(5, count - row * 5);
    return shape('cut', 'circle', { x: ((i % 5) - (inRow - 1) / 2) * gap, y: y0 + row * gap, w: r * 2, h: r * 2 });
  });
}

/* 01 · Cover --------------------------------------------------------------- */

const cover: Page = {
  screen: screen('Cover', C.oxblood, [
    ground(C.oxblood, 'linen', [
      shape('deboss', 'frame-2-19', { w: 980, h: 1800, ink: C.gilt, inkOpacity: 0.7, depth: 0.35 }),
      shape('deboss', 'orn-centered-52', { y: 700, w: 260, h: 40, ink: C.gilt, inkOpacity: 0.6, depth: 0.3 }),
      label('TAP TO BEGIN', { y: 760, size: 24, ink: C.gilt, inkOpacity: 0.75 }),
    ]),
    paper('Lace', { x: 540, y: 800, w: 780, h: 1010, rotation: -5, color: C.lace, outline: 'doily-medallion-oval-doily', thickness: 0.08, texture: 'fine' }),
    paper('Arch', { x: 540, y: 820, w: 620, h: 860, color: C.olive, outline: 'arch', texture: 'fiber', thickness: 0.45 }, [
      shape('cut', 'orn-fleuron-13', { y: -300, w: 120, h: 120 }),
      label('A COMMONPLACE BOOK', { y: -180, size: 26 }),
      numeral('2026', { y: 20, size: 330, tracking: -0.04 }),
      prose('the year in reading,\npasted down', { y: 250, size: 40 }),
      shape('deboss', 'orn-centered-29', { y: 365, w: 70, h: 70, depth: 0.5 }),
    ]),
    paper('Glassine', { x: 700, y: 1360, w: 500, h: 210, rotation: 4, color: C.glassine, texture: 'parchment', opacity: 0.82, thickness: 0.05, blur: 0.6 }, [
      words('print', 'goodreads\nwrapped', { font: 'serif', size: 56, leading: 1.05, ink: C.navy }),
    ]),
    paper('Tag', { x: 380, y: 1430, w: 250, h: 150, rotation: -7, color: C.kraft, texture: 'fiber', edge: 'deckle' }, [
      shape('cut', 'circle', { x: -88, w: 26, h: 26 }),
      label('KEPT BY\nA. READER', { x: 18, size: 24, tracking: 0.14 }),
    ]),
  ]),
  cues: { Glassine: 'slide', Tag: 'slide' },
};

/* 02 · Books read ---------------------------------------------------------- */

const books: Page = {
  screen: screen('Books read', C.umber, [
    ground(C.umber, 'fiber'),
    paper('Plum laid', { x: 570, y: 900, w: 860, h: 1240, rotation: -2.5, color: C.plum, texture: 'linen', edge: 'deckle' }, [
      shape('cut', 'orn-fleuron-37', { x: 250, y: -480, w: 210, h: 210 }),
      shape('cut', 'orn-fleuron-21', { x: 70, y: -520, w: 110, h: 110 }),
    ]),
    paper('Olive card', { x: 520, y: 990, w: 800, h: 1100, rotation: 1.5, color: C.olive, texture: 'fiber', edge: 'deckle' }, [
      shape('deboss', 'orn-corner-11-a', { x: -300, y: -460, w: 140, h: 140, depth: 0.45 }),
      shape('deboss', 'orn-corner-11-a', { x: -300, y: 460, w: 140, h: 140, rotation: 270, depth: 0.45 }),
      label('BOOKS FINISHED IN 2026', { y: -300 }),
      numeral('55', { y: -20, size: 620 }),
      prose('More than one a week,\nand every one entered in ink.', { y: 320, size: 42 }),
    ]),
    paper('Bookmark', { x: 965, y: 1440, w: 200, h: 600, rotation: -5, color: C.parchment, texture: 'laid', edge: 'deckle' }, [
      label('FINISHED', { y: -245, size: 22 }),
      words('print', 'JAN 04\nJAN 19\nFEB 02\nFEB 21\nMAR 09\nMAR 10\nMAR 11\nMAR 15\n···', {
        font: 'mono', size: 28, leading: 1.55, y: 25, tracking: 0.06, ink: C.ink, inkOpacity: 0.75,
      }),
    ]),
    paper('Glassine', { x: 300, y: 300, w: 470, h: 230, rotation: -6, color: C.glassine, texture: 'parchment', opacity: 0.82, thickness: 0.05 }, [
      words('print', 'The median American\nadult read four.', { font: 'serif', italic: true, size: 40, ink: C.navy, leading: 1.2 }),
    ]),
  ]),
  cues: { Glassine: 'slide', Bookmark: 'rise' },
};

/* 03 · Pages --------------------------------------------------------------- */

const SPINES: [string, string, number, number][] = [
  // color, title, width, height (bottom of the stack first)
  [C.rust, 'JONATHAN STRANGE', 780, 132],
  [C.olive, 'THE NAME OF THE WIND', 700, 108],
  [C.parchment, 'A COURT OF THORNS & ROSES', 660, 98],
  [C.plum, 'THE STARLESS SEA', 720, 116],
  [C.kraft, 'THE HOBBIT', 580, 74],
  [C.ochre, 'CIRCE', 640, 88],
  [C.parchment, 'THE LIES OF LOCKE LAMORA', 700, 104],
  [C.plum, 'PIRANESI', 600, 82],
];
const DRIFT = [0, -24, 18, -10, 30, -30, 8, -16];
const TILT = [0, -0.8, 0.6, -0.4, 1.1, -0.9, 0.5, -1.3];

const pages: Page = {
  screen: screen('Pages', C.loden, [
    ground(C.loden, 'linen'),
    paper('Index card', { x: 540, y: 560, w: 900, h: 620, rotation: -2.5, color: C.parchment, texture: 'fine', edge: 'clean' }, [
      shape('deboss', 'frame-1-08', { w: 840, h: 560, depth: 0.3 }),
      label('PAGES TURNED', { y: -190 }),
      numeral('28,800', { y: -10, size: 220, tracking: -0.02 }),
      prose('Stacked flat, the year stands\n288 centimeters tall.', { y: 190, size: 40 }),
    ]),
    ...SPINES.map(([color, title, w, h], i, all) => {
      const y = 1760 - all.slice(0, i).reduce((a, s) => a + s[3] + 6, 0) - h / 2;
      const dark = color === C.plum || color === C.rust || color === C.olive;
      return paper(`Spine ${i + 1}`, { x: 560 + DRIFT[i], y, w, h, rotation: TILT[i], color, texture: i % 2 ? 'linen' : 'fiber', edge: 'deckle', rough: 2, thickness: 0.5 }, [
        label(title, { size: 22, tracking: 0.2, ink: dark ? C.bone : C.ink, inkOpacity: 0.8 }),
      ]);
    }),
    paper('Glassine', { x: 190, y: 1030, w: 330, h: 170, rotation: -6, color: C.glassine, texture: 'parchment', opacity: 0.82, thickness: 0.05 }, [
      words('print', 'Taller than\nthe doorframe.', { font: 'serif', italic: true, size: 38, ink: C.navy }),
    ]),
  ]),
  cues: { Glassine: 'slide' },
  order: ['Index card', ...SPINES.map((_, i) => `Spine ${i + 1}`), 'Glassine'],
};

/* 04 · Months -------------------------------------------------------------- */

/** Paper carries the data: kraft and parchment for ordinary months, olive for six or more, glassine for none, ochre for the peak. */
const monthPaper = (count: number, i: number, peak: boolean) =>
  peak ? C.ochre : count === 0 ? C.glassine : count >= 6 ? C.olive : i % 2 ? C.kraft : C.parchment;

const months: Page = {
  screen: screen('Months', C.oxblood, [
    ground(C.oxblood, 'linen'),
    paper('Header', { x: 540, y: 330, w: 900, h: 380, rotation: -1, color: C.parchment, texture: 'fine', edge: 'deckle' }, [
      label('YOUR BUSIEST MONTH WAS', { y: -120 }),
      display('March', { y: 10, size: 170, ink: C.wine }),
      prose('Nine books in thirty-one days. The ink ran low.', { y: 128, size: 34 }),
    ]),
    ...MONTHS.map(([name, count], i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const busy = name === 'Mar';
      const color = monthPaper(count, i, busy);
      const darkPaper = color === C.olive;
      const ink = darkPaper ? C.bone : C.ink;
      const w = busy ? 380 : 280;
      const h = busy ? 340 : 250;
      return paper(
        name,
        {
          x: 200 + col * 340 + (busy ? -20 : 0),
          y: 740 + row * 275 + (busy ? 15 : 0),
          w,
          h,
          rotation: busy ? 4 : [-2, 1.5, -1, 2, -1.5, 1][i % 6],
          color,
          texture: i % 2 ? 'fiber' : 'fine',
          edge: 'deckle',
          thickness: busy ? 0.6 : 0.35,
          lift: busy ? 2 : 1,
          opacity: color === C.glassine ? 0.85 : 1,
        },
        [
          ...(busy ? [shape('deboss', 'frame-7-09', { w: w - 36, h: h - 36, ink: C.gilt, inkOpacity: 0.6, depth: 0.35 })] : []),
          display(name, { y: -h / 2 + (busy ? 92 : 66), size: busy ? 88 : 68, ink: color === C.glassine ? C.navy : ink }),
          ...(busy ? punches(count, 0, 17, 48) : punches(count, -h / 2 + 132)),
          label(count === 1 ? '1 BOOK' : `${count} BOOKS`, { y: h / 2 - (busy ? 78 : 32), size: 20, ink: color === C.glassine ? C.navy : ink }),
        ],
      );
    }),
  ]),
  cues: { Mar: 'press' },
};

/* 05 · Genre --------------------------------------------------------------- */

const genre: Page = {
  screen: screen('Genre', C.loden, [
    ground(C.loden, 'linen'),
    paper('Lace', { x: 720, y: 520, w: 640, h: 640, rotation: 10, color: C.lace, outline: 'doily-lotus-doily', thickness: 0.08 }),
    paper('Endpaper', { x: 530, y: 760, w: 600, h: 860, rotation: -1, color: C.parchment, texture: 'laid', thickness: 0.15 }),
    paper('Cover', { x: 520, y: 760, w: 640, h: 900, rotation: -3, color: C.plum, texture: 'linen', edge: 'clean', radius: 6 }, [
      shape('deboss', 'frame-7-09', { w: 580, h: 840, ink: C.gilt, inkOpacity: 0.85, depth: 0.4 }),
      label('SPECIMEN NO. 01', { y: -330, ink: C.bone, size: 24 }),
      display('Fantasy', { y: -200, size: 140, ink: C.bone }),
      numeral('38%', { y: 60, size: 260 }),
      prose('of everything you read.', { y: 270, size: 38, ink: C.bone }),
    ]),
    paper('Pressed leaf', { x: 820, y: 1180, w: 330, h: 330, rotation: 28, color: C.olive, outline: 'orn-fleuron-22', texture: 'fiber', thickness: 0.2 }),
    paper('Label', { x: 740, y: 1320, w: 540, h: 250, rotation: 2.5, color: C.kraft, texture: 'fiber', edge: 'clean' }, [
      shape('deboss', 'frame-1-08', { w: 500, h: 210, depth: 0.35 }),
      prose('Pressed here: 21 books of\ndragons, courts and doors.', { size: 34 }),
    ]),
    paper('Also found', { x: 330, y: 1440, w: 420, h: 380, rotation: -4, color: C.parchment, texture: 'laid', edge: 'deckle' }, [
      label('ALSO FOUND', { y: -130, size: 22 }),
      words('print', 'Literary    12\nMystery      8\nRomance      7\nMemoir       4', { font: 'mono', size: 30, leading: 1.5, y: 30, inkOpacity: 0.8 }),
    ]),
  ]),
  cues: { Label: 'slide', 'Also found': 'slide' },
};

/* 06 · Rating -------------------------------------------------------------- */

const STAR_X = (v: number) => -380 + (v - 1) * 190;

const rating: Page = {
  screen: screen('Rating', C.umber, [
    ground(C.umber, 'fiber'),
    paper('Olive card', { x: 540, y: 620, w: 880, h: 720, rotation: 1, color: C.olive, texture: 'fiber', edge: 'deckle' }, [
      label('ON AVERAGE, YOU GAVE', { y: -265 }),
      numeral('3.4', { y: -40, size: 420 }),
      label('STARS', { y: 165, size: 26 }),
      prose('The crowd gave the same books 4.0.', { y: 245, size: 40 }),
    ]),
    paper('Ruler', { x: 540, y: 1230, w: 960, h: 200, color: C.parchment, texture: 'laid', edge: 'deckle' }, [
      ...[1, 2, 3, 4, 5].flatMap((v) => [
        shape('print', 'square', { x: STAR_X(v), y: -30, w: 4, h: 44, ink: C.ink, inkOpacity: 0.7 }),
        words('print', `${v}★`, { font: 'mono', size: 30, x: STAR_X(v), y: 34, inkOpacity: 0.8 }),
      ]),
      ...[1.5, 2.5, 3.5, 4.5].map((v) => shape('print', 'square', { x: STAR_X(v), y: -38, w: 3, h: 24, ink: C.ink, inkOpacity: 0.45 })),
      shape('deboss', 'diamond', { x: -450, w: 22, h: 22, depth: 0.6 }),
      shape('deboss', 'diamond', { x: 450, w: 22, h: 22, depth: 0.6 }),
      shape('print', 'triangle', { x: STAR_X(3.4), y: -84, w: 34, h: 30, rotation: 180, ink: C.rust, inkOpacity: 0.95 }),
      shape('print', 'triangle', { x: STAR_X(4.0), y: 84, w: 34, h: 30, ink: C.ink, inkOpacity: 0.85 }),
    ]),
    paper('You', { x: 540 + STAR_X(3.4), y: 1070, w: 170, h: 90, rotation: -3, color: C.rust, texture: 'linen' }, [label('YOU 3.4', { ink: C.bone, size: 24, tracking: 0.14 })]),
    paper('Crowd', { x: 540 + STAR_X(4.0), y: 1392, w: 220, h: 90, rotation: 2.5, color: C.kraft, texture: 'fiber' }, [label('CROWD 4.0', { size: 24, tracking: 0.14 })]),
    paper('Glassine', { x: 560, y: 1610, w: 640, h: 220, rotation: -2.5, color: C.glassine, texture: 'parchment', opacity: 0.82, thickness: 0.05 }, [
      words('print', 'Independent thinker.\nWithin reason.', { font: 'serif', italic: true, size: 48, ink: C.navy }),
    ]),
  ]),
  cues: { You: 'press', Crowd: 'press', Glassine: 'slide' },
};

/* 07 · Book of the year ---------------------------------------------------- */

const favorite: Page = {
  screen: screen('Book of the year', C.oxblood, [
    ground(C.oxblood, 'linen'),
    paper('Lace', { x: 540, y: 920, w: 760, h: 1000, rotation: 3, color: C.lace, outline: 'doily-linen-oval-doily', thickness: 0.08 }),
    paper('Arch', { x: 540, y: 960, w: 620, h: 900, color: C.parchment, outline: 'gothic', texture: 'fine', thickness: 0.45 }, [
      shape('deboss', 'orn-centered-27', { y: -240, w: 200, h: 80, depth: 0.45 }),
      label('BOOK OF THE YEAR', { y: -150, size: 26 }),
      display('Piranesi', { y: 0, size: 150, ink: C.wine }),
      prose('Susanna Clarke', { y: 120, size: 42 }),
      ...[-2, -1, 0, 1, 2].map((k) => shape('cut', 'star', { x: k * 62, y: 215, w: 44, h: 44 })),
      label('READ IN FOUR SITTINGS', { y: 305, size: 20, inkOpacity: 0.7 }),
    ]),
    paper('Ribbon L', { x: 830, y: 1490, w: 70, h: 240, rotation: 14, color: C.rust, texture: 'linen', thickness: 0.15 }),
    paper('Ribbon R', { x: 900, y: 1480, w: 70, h: 240, rotation: -10, color: C.rust, texture: 'linen', thickness: 0.15 }),
    paper('Rosette', { x: 860, y: 1340, w: 230, h: 230, color: C.rust, outline: 'scallop', texture: 'linen', thickness: 0.55 }, [
      shape('deboss', 'orn-fleuron-25', { w: 140, h: 140, depth: 0.6 }),
    ]),
    paper('Glassine', { x: 360, y: 1510, w: 600, h: 210, rotation: -3, color: C.glassine, texture: 'parchment', opacity: 0.82, thickness: 0.05 }, [
      words('print', '“The Beauty of the House\nis immeasurable.”', { font: 'serif', italic: true, size: 42, ink: C.navy }),
    ]),
  ]),
  cues: { Rosette: 'press', Glassine: 'slide' },
};

/* 08 · Persona ------------------------------------------------------------- */

const persona: Page = {
  screen: screen('Persona', C.loden, [
    ground(C.loden, 'linen'),
    paper('Plum laid', { x: 490, y: 720, w: 800, h: 1060, rotation: -6, color: C.plum, texture: 'linen', edge: 'deckle' }, [
      shape('cut', 'orn-fleuron-37', { x: -300, y: -440, w: 150, h: 150 }),
      shape('cut', 'orn-fleuron-21', { x: -150, y: -480, w: 80, h: 80 }),
    ]),
    paper('Card', { x: 520, y: 860, w: 780, h: 1000, rotation: -1.5, color: C.parchment, texture: 'fine', edge: 'deckle' }, [
      shape('deboss', 'frame-4-08', { w: 720, h: 940, depth: 0.3 }),
      label('YOU READ LIKE A', { y: -300 }),
      display('sunday-night\nfantasy binger', { y: -20, size: 128, leading: 1.02, ink: C.wine }),
      prose('38% fantasy, and a six-book\nweek in March, mostly.', { y: 300, size: 38 }),
    ]),
    paper('Tag', { x: 880, y: 1300, w: 300, h: 170, rotation: 8, color: C.kraft, texture: 'fiber' }, [
      shape('cut', 'circle', { x: -110, w: 28, h: 28 }),
      label('MOST READ\nSUNDAYS', { x: 20, size: 24 }),
    ]),
    paper('Glassine', { x: 430, y: 1400, w: 560, h: 200, rotation: -3, color: C.glassine, texture: 'parchment', opacity: 0.82, thickness: 0.05 }, [
      words('print', 'The want-to-read pile\nsays hi.', { font: 'serif', italic: true, size: 44, ink: C.navy }),
    ]),
  ]),
  cues: { Tag: 'slide', Glassine: 'slide' },
};

/* 09 · Summary ------------------------------------------------------------- */

const summary: Page = {
  screen: screen('Summary', C.umber, [
    ground(C.umber, 'fiber'),
    paper('Title', { x: 540, y: 400, w: 900, h: 500, rotation: -1, color: C.parchment, texture: 'fine', edge: 'deckle' }, [
      label('GOODREADS WRAPPED 2026', { y: -170, size: 26 }),
      display('sunday-night\nfantasy binger', { y: 5, size: 112, leading: 1.02, ink: C.wine }),
      prose('kept by A. Reader', { y: 170, size: 36 }),
    ]),
    paper('Lace', { x: 280, y: 900, w: 520, h: 520, rotation: 12, color: C.lace, outline: 'doily-rose-doily', thickness: 0.08 }),
    paper('Books', { x: 300, y: 860, w: 400, h: 400, rotation: -3, color: C.olive, texture: 'fiber', edge: 'deckle' }, [
      numeral('55', { y: -20, size: 260 }),
      label('BOOKS', { y: 145, size: 24 }),
    ]),
    paper('Pages', { x: 780, y: 760, w: 400, h: 130, rotation: 3, color: C.ochre, texture: 'linen', edge: 'deckle' }, [
      label('28,800 PAGES', { size: 28 }),
    ]),
    paper('Genre', { x: 750, y: 1010, w: 380, h: 320, rotation: 2, color: C.plum, texture: 'linen' }, [
      shape('deboss', 'frame-7-09', { w: 340, h: 280, ink: C.gilt, inkOpacity: 0.85, depth: 0.35 }),
      label('TOP GENRE', { y: -75, size: 20, ink: C.bone }),
      display('Fantasy', { y: 20, size: 84, ink: C.bone }),
    ]),
    paper('Favorite', { x: 360, y: 1240, w: 460, h: 270, rotation: 1.5, color: C.parchment, texture: 'laid', edge: 'deckle' }, [
      label('BOOK OF THE YEAR', { y: -70, size: 20 }),
      display('Piranesi', { y: 25, size: 84, ink: C.wine }),
    ]),
    paper('Rosette', { x: 150, y: 1370, w: 140, h: 140, color: C.rust, outline: 'scallop', texture: 'linen', thickness: 0.55 }, [
      shape('deboss', 'orn-fleuron-25', { w: 86, h: 86, depth: 0.6 }),
    ]),
    paper('Quirk', { x: 740, y: 1350, w: 470, h: 170, rotation: -3, color: C.glassine, texture: 'parchment', opacity: 0.84, thickness: 0.05 }, [
      words('print', 'Quirk: four titles\nwith “Court” in them.', { font: 'serif', italic: true, size: 36, ink: C.navy }),
    ]),
    paper('Save', { x: 330, y: 1650, w: 400, h: 120, rotation: -1.5, color: C.parchment, texture: 'fine', radius: 60 }, [label('SAVE IMAGE', { size: 28 })]),
    paper('Again', { x: 760, y: 1660, w: 400, h: 120, rotation: 1.5, color: C.plum, texture: 'linen', radius: 60 }, [
      label('START OVER', { size: 28, ink: C.bone }),
    ]),
  ]),
  cues: { Quirk: 'slide', Rosette: 'press', Save: 'rise', Again: 'rise' },
};

export const PAGES: Page[] = [cover, books, pages, months, genre, rating, favorite, persona, summary];
