import type { Layer, Project } from './model';

/**
 * The reader's data, as the story will fill it in. Text layers hold {tokens},
 * cover slots name a book, and layers can show or fill by a value. In the
 * studio every token shows the book's sample reader, so a screen can be
 * designed (and stress-tested) before any real reader exists.
 *
 * Names follow WrappedStats in lib/wrapped/types.ts, flattened.
 */
export type Token = { id: string; label: string; group: string; numeric?: boolean };

export const TOKENS: Token[] = [
  { id: 'year', label: 'Year', group: 'Reading', numeric: true },
  { id: 'books', label: 'Books finished', group: 'Reading', numeric: true },
  { id: 'pages', label: 'Pages', group: 'Reading', numeric: true },
  { id: 'heightCm', label: 'Stack height, cm', group: 'Reading', numeric: true },
  { id: 'busiestMonth', label: 'Busiest month', group: 'Reading' },
  { id: 'busiestMonthBooks', label: 'Books that month', group: 'Reading', numeric: true },
  { id: 'avgRating', label: 'Average rating', group: 'Reading', numeric: true },
  { id: 'authors', label: 'Authors', group: 'Authors', numeric: true },
  { id: 'topAuthor', label: 'Top author', group: 'Authors' },
  { id: 'topAuthorBooks', label: 'Books by them', group: 'Authors', numeric: true },
  { id: 'topQuote', label: 'Their quote', group: 'Authors' },
  ...[1, 2, 3, 4, 5].flatMap((n) => [
    { id: `genre${n}`, label: `Genre ${n}`, group: 'Genres' },
    { id: `genre${n}Pct`, label: `Genre ${n} share, %`, group: 'Genres', numeric: true },
  ]),
  { id: 'genres', label: 'Genres', group: 'Genres', numeric: true },
  { id: 'wantToRead', label: 'Want to read', group: 'The dark side', numeric: true },
  { id: 'hotTake', label: 'Hot take title', group: 'The dark side' },
  { id: 'hotTakeRating', label: 'Your rating of it', group: 'The dark side', numeric: true },
  { id: 'hotTakeAvg', label: 'Everyone else’s', group: 'The dark side', numeric: true },
  { id: 'archetype', label: 'Archetype', group: 'You' },
  { id: 'archetypeLine', label: 'Archetype subtitle', group: 'You' },
  ...[1, 2, 3, 4, 5].flatMap((n) => [
    { id: `top${n}Title`, label: `Favourite ${n}`, group: 'Favourites' },
    { id: `top${n}Author`, label: `Favourite ${n} author`, group: 'Favourites' },
  ]),
  { id: 'hotTakeAuthor', label: 'Hot take author', group: 'The dark side' },
];

export const TOKEN_IDS = new Set(TOKENS.map((t) => t.id));

/** A believable, mid-sized reading year */
const TYPICAL: Record<string, string> = {
  year: '2026',
  books: '47',
  pages: '15,420',
  heightCm: '154',
  busiestMonth: 'August',
  busiestMonthBooks: '9',
  avgRating: '3.8',
  authors: '38',
  topAuthor: 'Ursula K. Le Guin',
  topAuthorBooks: '5',
  topQuote: 'It is good to have an end to journey toward; but it is the journey that matters, in the end.',
  genre1: 'Fantasy',
  genre1Pct: '34',
  genre2: 'Literary fiction',
  genre2Pct: '22',
  genre3: 'Mystery',
  genre3Pct: '17',
  genre4: 'History',
  genre4Pct: '12',
  genre5: 'Poetry',
  genre5Pct: '8',
  genres: '9',
  wantToRead: '212',
  hotTake: 'The Midnight Library',
  hotTakeAuthor: 'Matt Haig',
  hotTakeRating: '1.5',
  hotTakeAvg: '4.0',
  archetype: 'The Wanderer',
  archetypeLine: 'Every shelf is a map, and you never take the same road twice.',
  top1Title: 'The Left Hand of Darkness',
  top1Author: 'Ursula K. Le Guin',
  top2Title: 'Piranesi',
  top2Author: 'Susanna Clarke',
  top3Title: 'The Remains of the Day',
  top3Author: 'Kazuo Ishiguro',
  top4Title: 'Station Eleven',
  top4Author: 'Emily St. John Mandel',
  top5Title: 'A Wizard of Earthsea',
  top5Author: 'Ursula K. Le Guin',
};

/** Readers at the edges, to see a screen survive tiny and huge numbers and long names */
export const SAMPLE_READERS: { id: string; label: string; values: Record<string, string> }[] = [
  { id: 'typical', label: 'Typical', values: TYPICAL },
  {
    id: 'light',
    label: 'Light',
    values: {
      books: '4',
      pages: '1,180',
      heightCm: '12',
      busiestMonth: 'May',
      busiestMonthBooks: '2',
      avgRating: '4.6',
      authors: '4',
      topAuthor: 'Sally Rooney',
      topAuthorBooks: '2',
      genres: '2',
      genre1: 'Romance',
      genre1Pct: '75',
      genre2: 'Memoir',
      genre2Pct: '25',
      genre3: '',
      genre3Pct: '0',
      genre4: '',
      genre4Pct: '0',
      genre5: '',
      genre5Pct: '0',
      wantToRead: '9',
      top3Title: '',
      top4Title: '',
      top5Title: '',
    },
  },
  {
    id: 'avid',
    label: 'Avid',
    values: {
      books: '163',
      pages: '58,904',
      heightCm: '589',
      busiestMonth: 'December',
      busiestMonthBooks: '24',
      avgRating: '2.9',
      authors: '121',
      topAuthor: 'Gabriel García Márquez',
      topAuthorBooks: '11',
      wantToRead: '1,486',
      hotTake: 'The Seven Husbands of Evelyn Hugo',
      archetype: 'The Insatiable Cartographer',
      top1Title: 'One Hundred Years of Solitude: Fiftieth Anniversary Edition',
    },
  },
];

export const sampleOf = (p: Pick<Project, 'sample'>): Record<string, string> => ({ ...TYPICAL, ...p.sample });

/** {tokens} filled from the sample. Unknown tokens stay as typed, so a typo shows. */
export function fillText(text: string, sample: Record<string, string>) {
  return text.replace(/\{(\w+)\}/g, (m, id: string) => (id in sample ? sample[id] : m));
}

export const numberOf = (v: string | undefined) => {
  const n = Number(String(v ?? '').replace(/[^\d.\-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

/** Whether a layer's "show when" passes for the sample. */
export function passes(layer: Pick<Layer, 'when'>, sample: Record<string, string>) {
  const w = layer.when;
  if (!w) return true;
  const v = numberOf(sample[w.token]);
  return w.op === '>=' ? v >= w.value : v < w.value;
}

/** How much a layer's data lets it fill, 0–1 (1 without a binding). */
export function fillOf(layer: Pick<Layer, 'fill'>, sample: Record<string, string>) {
  const f = layer.fill;
  if (!f || !(f.max > 0)) return 1;
  return Math.min(1, Math.max(0, numberOf(sample[f.token]) / f.max));
}

/** Cover slots the story fills */
export const COVER_SLOTS = [
  { id: 'top1', label: 'Favourite 1' },
  { id: 'top2', label: 'Favourite 2' },
  { id: 'top3', label: 'Favourite 3' },
  { id: 'top4', label: 'Favourite 4' },
  { id: 'top5', label: 'Favourite 5' },
  { id: 'hotTake', label: 'Hot take' },
];

/** A slot's sample book */
export function coverBook(slot: string, sample: Record<string, string>) {
  return { title: sample[`${slot}Title`] ?? sample[slot] ?? '', author: sample[`${slot}Author`] ?? '' };
}
