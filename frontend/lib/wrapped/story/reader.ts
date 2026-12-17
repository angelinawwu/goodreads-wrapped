import { archetypeFor, type Archetype } from '../archetype';
import { strongestLine } from '../stats';
import type { RatingMoment, WrappedBook, WrappedStats } from '../types';

/**
 * Everything the story's copy branches on, worked out once from the stats. Every field
 * is defined for every reader, a year of nothing included: no NaN, no undefined, empty
 * lists and nulls where there's nothing to say. Pure, so it runs anywhere.
 */

export const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** A page is about 0.06 mm thick, and each book adds about 3 mm of cover. */
const CM_PER_PAGE = 0.006;
const CM_PER_COVER = 0.3;
/** Pages assumed for a book nobody knows the length of. */
const TYPICAL_PAGES = 300;
/** How far below everyone else a rating has to be to become legend. */
export const LEGENDARY_GAP = 3;

/** A quiz choice: the real top genre, a near miss, or a joke nobody reads. */
export type GuessChoice = { label: string; kind: 'top' | 'close' | 'wild' };
const WILDCARDS = ['Tax law', 'Cookbooks', 'Sports memoirs', 'Victorian poetry', 'Bird guides', 'Car manuals', 'Self-help for dogs', 'Train timetables'];

export type Take =
  | { kind: 'villain'; moment: RatingMoment; quote: string }
  | { kind: 'soft'; moment: RatingMoment }
  | { kind: 'sheep' }
  | { kind: 'unrated' }
  | { kind: 'none' };

export interface Reader {
  stats: WrappedStats;
  year: number;
  /** A stable number per reader, so a reader sees the same variant every time */
  seed: number;

  n: number;
  lastYear: number;
  allTime: number;
  audiobooks: number;
  backfill: WrappedStats['backfill'];
  /** This year's books whose dates were guessed from the day they were added */
  estimatedDates: number;
  /** Read books with no date at all, so in no year */
  undated: number;

  // Favourites: by rating, else by how much they wrote, else the latest
  favourites: WrappedBook[];
  favouritesBy: 'rating' | 'reviews' | 'recent' | 'none';
  /** The author behind 3+ of the favourites, if one is */
  favouritesAuthor: string | null;
  /** How many of the favourites sit on a favourites shelf the reader made ("2026-faves") */
  favouritesShelved: number;

  // Pages and the stack
  pages: number;
  /** More than a quarter of the books had no page count, so pages are partly estimated */
  pagesEstimated: boolean;
  heightCm: number;

  // Months
  months: number[];
  busiest: number | null;
  busiestCount: number;
  /** Months tied for busiest, when more than one */
  busiestTies: number[];
  everyMonthSame: boolean;
  activeMonths: number;
  /** The longest run of two or more empty months between the first and last book */
  quiet: [number, number] | null;

  // Ratings
  rated: number;
  avg: number;
  stars: number;
  fives: number;
  ones: number;
  allFive: boolean;

  // Authors
  authors: number;
  topAuthor: WrappedStats['topAuthor'];
  /** Everyone tied for top author, when more than one */
  topAuthorTies: string[];
  topAuthorShare: number;
  /** Their books' average from this reader, 0 when unrated */
  topAuthorAvg: number;
  /** The reader's own strongest line about one of their books */
  topAuthorQuote: { text: string; title: string } | null;

  // Genres
  genres: WrappedStats['genres'];
  topGenre: string | null;
  /** Share of books (with any genre) in the top genre, 0–100 */
  topGenreShare: number;
  /** The top two genres are within a book of each other */
  genreCloseRace: boolean;
  guess: GuessChoice[] | null;

  // The darker chapter
  pile: number | null;
  pileCapped: boolean;
  /** At this year's pace (last year's when nothing was read this year), when the pile is done */
  pileDoneBy: number | null;
  dnf: number | null;
  dnfThisYear: boolean;
  currentlyReading: string[];
  take: Take;

  archetype: Archetype;
}

const day = (b: WrappedBook) => b.dateRead ?? '';
const pickFrom = <T,>(list: T[], seed: number) => list[Math.abs(seed) % list.length];

function quietOf(months: number[]): [number, number] | null {
  const first = months.findIndex(Boolean);
  const last = 11 - [...months].reverse().findIndex(Boolean);
  if (first < 0) return null;
  let best: [number, number] | null = null;
  for (let i = first; i <= last; i++) {
    if (months[i]) continue;
    let j = i;
    while (j + 1 <= last && !months[j + 1]) j++;
    if (j - i >= 1 && (!best || j - i > best[1] - best[0])) best = [i, j];
    i = j;
  }
  return best;
}

function favouritesOf(books: WrappedBook[], stats: WrappedStats) {
  if (stats.topBooks.length) return { favourites: stats.topBooks, favouritesBy: 'rating' as const };
  const reviewed = books.filter((b) => b.review).sort((a, b) => (b.review?.length ?? 0) - (a.review?.length ?? 0));
  if (reviewed.length) return { favourites: reviewed.slice(0, 5), favouritesBy: 'reviews' as const };
  if (books.length) return { favourites: [...books].sort((a, b) => day(b).localeCompare(day(a))).slice(0, 5), favouritesBy: 'recent' as const };
  return { favourites: [], favouritesBy: 'none' as const };
}

function guessOf(stats: WrappedStats, seed: number): GuessChoice[] | null {
  const strong = stats.genres.filter((g) => g.count >= 2);
  if (strong.length < 2) return null;
  const taken = new Set(stats.genres.map((g) => g.name.toLowerCase()));
  const wild = WILDCARDS.filter((w) => !taken.has(w.toLowerCase()));
  const joke = pickFrom(wild, seed);
  const choices: GuessChoice[] = [
    { label: stats.genres[0].name, kind: 'top' },
    { label: stats.genres[1].name, kind: 'close' },
    stats.genres[2] ? { label: stats.genres[2].name, kind: 'close' } : { label: pickFrom(wild.filter((w) => w !== joke), seed + 3), kind: 'wild' },
    { label: joke, kind: 'wild' },
  ];
  // Rotate so the right answer isn't always the first door
  const turn = seed % 4;
  return [...choices.slice(turn), ...choices.slice(0, turn)];
}

function takeOf(stats: WrappedStats): Take {
  if (stats.hotTake) {
    const review = stats.books.find((b) => b.id === stats.hotTake!.book.id)?.review;
    // Only a clearly harsh sentence: a mixed review's "a little bit wrong" isn't a villain's words
    return { kind: 'villain', moment: stats.hotTake, quote: review ? strongestLine(review, -1, 3) : '' };
  }
  if (stats.softSpot) return { kind: 'soft', moment: stats.softSpot };
  if (stats.ratedCount >= 5) return { kind: 'sheep' };
  if (stats.books.length >= 3 && stats.ratedCount === 0) return { kind: 'unrated' };
  return { kind: 'none' };
}

export function readerOf(stats: WrappedStats): Reader {
  const { books, year } = stats;
  const n = books.length;
  const shelf = stats.shelf;
  const seed = books.reduce((s, b) => s + b.title.length, n + year);

  // Pages: what's known, plus a typical length for the books nobody knows
  const known = books.filter((b) => b.pages);
  const perBook = known.length ? stats.pages / known.length : TYPICAL_PAGES;
  const pages = Math.round(stats.pages + (n - known.length) * perBook);
  const heightCm = n ? Math.max(1, Math.round(pages * CM_PER_PAGE + n * CM_PER_COVER)) : 0;

  // Months
  const months = stats.months;
  const max = Math.max(0, ...months);
  const busiestTies = max ? months.flatMap((c, i) => (c === max ? [i] : [])) : [];
  const active = months.filter(Boolean);

  // Ratings
  const rated = stats.ratedCount;
  const fives = books.filter((b) => b.rating === 5).length;

  // Authors
  const byAuthor = new Map<string, WrappedBook[]>();
  books.forEach((b) => byAuthor.set(b.author, [...(byAuthor.get(b.author) ?? []), b]));
  const top = stats.topAuthor;
  const topAuthorTies = top ? [...byAuthor.entries()].filter(([, l]) => l.length === top.books.length).map(([name]) => name) : [];
  const topRated = top?.books.filter((b) => b.rating) ?? [];
  const quoteBook = top?.books
    .filter((b) => b.review)
    .map((b) => ({ b, text: strongestLine(b.review!, 1) || strongestLine(b.review!, -1) }))
    .find((q) => q.text);

  const fav = favouritesOf(books, stats);
  const favAuthors = new Map<string, number>();
  fav.favourites.forEach((b) => favAuthors.set(b.author, (favAuthors.get(b.author) ?? 0) + 1));
  const favouritesAuthor = [...favAuthors.entries()].find(([, c]) => c >= 3)?.[0] ?? null;

  // Genres
  const [g1, g2] = stats.genres;

  // The pile: at this year's pace, or last year's when there's no pace this year
  const pace = n || shelf.lastYear;
  const pile = stats.toRead ?? null;
  const pileDoneBy = pile && pace ? year + Math.ceil(pile / pace) : null;

  return {
    stats,
    year,
    seed,
    n,
    lastYear: shelf.lastYear,
    allTime: shelf.allTime,
    audiobooks: stats.audiobooks,
    backfill: stats.backfill,
    estimatedDates: shelf.estimatedDates,
    undated: shelf.undated,
    ...fav,
    favouritesAuthor,
    favouritesShelved: fav.favourites.filter((b) => b.shelves.some((sh) => /fav/i.test(sh) && !/cover|narrat|audio/i.test(sh))).length,
    pages,
    pagesEstimated: n > 0 && (n - known.length) / n > 0.25,
    heightCm,
    months,
    busiest: stats.busiestMonth,
    busiestCount: max,
    busiestTies: busiestTies.length > 1 ? busiestTies : [],
    everyMonthSame: active.length === 12 && active.every((c) => c === max),
    activeMonths: active.length,
    quiet: quietOf(months),
    rated,
    avg: stats.averageRating,
    stars: Math.round(stats.averageRating),
    fives,
    ones: books.filter((b) => b.rating !== null && b.rating < 2).length,
    allFive: rated >= 2 && fives === rated,
    authors: stats.authorCount,
    topAuthor: top,
    topAuthorTies: topAuthorTies.length > 1 ? topAuthorTies : [],
    topAuthorShare: top && n ? top.books.length / n : 0,
    topAuthorAvg: topRated.length ? topRated.reduce((s, b) => s + b.rating!, 0) / topRated.length : 0,
    topAuthorQuote: quoteBook ? { text: quoteBook.text, title: quoteBook.b.shortTitle } : null,
    genres: stats.genres,
    topGenre: g1?.name ?? null,
    topGenreShare: g1 ? Math.round(g1.share * 100) : 0,
    genreCloseRace: !!g1 && !!g2 && g1.count - g2.count <= 1,
    guess: guessOf(stats, seed),
    pile,
    pileCapped: shelf.toReadCapped,
    pileDoneBy,
    dnf: shelf.dnf,
    dnfThisYear: shelf.dnfThisYear,
    currentlyReading: shelf.currentlyReading,
    take: takeOf(stats),
    archetype: archetypeFor(stats),
  };
}
