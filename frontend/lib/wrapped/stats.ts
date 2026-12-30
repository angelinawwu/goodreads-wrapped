import Sentiment from 'sentiment';
import type { BookDetails, LibraryBook, RatingMoment, ReviewMoment, ShelfFacts, WrappedBook, WrappedStats } from './types';
import { withDetails } from './types';

/** Open Library ratings are sparse; below this many we don't trust the average. */
const MIN_COMMUNITY_RATINGS = 5;
const HOT_TAKE_GAP = 0.75;
const SOFT_SPOT_GAP = 0.5;
const DAY_MS = 86_400_000;

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

const maxBy = <T>(items: T[], score: (item: T) => number): T | null =>
  items.reduce<T | null>((best, item) => (best === null || score(item) > score(best) ? item : best), null);

/** A favourites shelf ("favorites", "2026-faves"), but not one for favourite covers or narrators. */
const isFavorite = (book: LibraryBook) => book.shelves.some((s) => /fav/i.test(s) && !/cover|narrat|audio/i.test(s));

/** Days with this many books added (or finished) at once are an import, not reading. */
export const BULK_DAY = 10;

/**
 * Fills in a finish date Goodreads doesn't have: a book on the read shelf with no
 * date read is taken as finished the day it was added, unless it came in with a
 * bulk import (BULK_DAY or more books added that day), which is old reading.
 */
export function withReadDates(library: LibraryBook[]): LibraryBook[] {
  const undatedByDay = new Map<string, number>();
  for (const b of library) {
    if (b.shelf === 'read' && !b.dateRead && b.dateAdded) undatedByDay.set(b.dateAdded, (undatedByDay.get(b.dateAdded) ?? 0) + 1);
  }
  return library.map((b) =>
    b.shelf === 'read' && !b.dateRead && b.dateAdded && (undatedByDay.get(b.dateAdded) ?? 0) < BULK_DAY
      ? { ...b, dateRead: b.dateAdded, dateEstimated: true }
      : b
  );
}

/** Exclusive shelves that mean "gave up on it", whatever the reader named theirs. */
export const isDnfShelf = (shelf: string) => /did.?not.?finish|(^|[^a-z])dnf|abandon|unfinished|gave.?up/i.test(shelf);

let shared: Sentiment | null = null;

/** The sentence of a review that pulls hardest one way (1 warm, -1 harsh), or '' when none pulls at least `min`. */
export function strongestLine(text: string, direction: 1 | -1, min = 1): string {
  shared ??= new Sentiment();
  const best = strongestSentence(shared, text, direction);
  return best.score >= min ? best.excerpt : '';
}

/** Picks the sentence that pulls hardest in one direction, so the quote has some bite. */
function strongestSentence(analyzer: Sentiment, text: string, direction: 1 | -1): { excerpt: string; score: number } {
  const sentences = text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .filter((s) => wordCount(s) >= 4);
  let best = { excerpt: '', score: 0 };
  for (const sentence of sentences) {
    const score = analyzer.analyze(sentence).score * direction;
    if (score > best.score) best = { excerpt: sentence, score };
  }
  if (best.excerpt.length > 220) best.excerpt = `${best.excerpt.slice(0, 217).trimEnd()}…`;
  return best;
}

function reviewMoments(books: WrappedBook[]) {
  const analyzer = new Sentiment();
  const reviewed = books.filter((b) => b.review && wordCount(b.review) >= 8);

  let harshest: (ReviewMoment & { score: number }) | null = null;
  let warmest: (ReviewMoment & { score: number }) | null = null;
  for (const book of reviewed) {
    const neg = strongestSentence(analyzer, book.review!, -1);
    const pos = strongestSentence(analyzer, book.review!, 1);
    if (neg.score > 0 && (!harshest || neg.score > harshest.score)) harshest = { book, ...neg };
    if (pos.score > 0 && (!warmest || pos.score > warmest.score)) warmest = { book, ...pos };
  }

  const strip = (m: typeof harshest): ReviewMoment | null => (m ? { book: m.book, excerpt: m.excerpt } : null);
  return { harshest: strip(harshest), warmest: strip(warmest) };
}

function ratingMoments(books: WrappedBook[]) {
  const comparable = books.filter(
    (b) => b.rating !== null && b.communityRating && (b.communityRatings ?? 0) >= MIN_COMMUNITY_RATINGS
  );
  const moment = (book: WrappedBook, sign: 1 | -1): RatingMoment => ({
    book,
    community: book.communityRating!,
    difference: (book.communityRating! - book.rating!) * sign,
  });

  const hot = maxBy(comparable.map((b) => moment(b, 1)), (m) => m.difference);
  const soft = maxBy(comparable.map((b) => moment(b, -1)), (m) => m.difference);
  return {
    hotTake: hot && hot.difference >= HOT_TAKE_GAP ? hot : null,
    softSpot: soft && soft.difference >= SOFT_SPOT_GAP ? soft : null,
  };
}

/** The shelves around the year, from the library itself; `known` wins for anything fetched apart from it. */
function shelfFactsOf(library: LibraryBook[], year: number, known: Partial<ShelfFacts>): ShelfFacts {
  const prefix = String(year);
  const read = library.filter((b) => b.shelf === 'read');
  const dnfs = library.filter((b) => isDnfShelf(b.shelf));
  const dnfDated = dnfs.some((b) => b.dateAdded);
  return {
    source: 'export',
    lastYear: read.filter((b) => b.dateRead?.startsWith(String(year - 1))).length,
    allTime: read.filter((b) => b.dateRead).length,
    dnf: dnfs.length ? (dnfDated ? dnfs.filter((b) => b.dateAdded?.startsWith(prefix)).length : dnfs.length) : known.source === 'profile' ? null : 0,
    dnfThisYear: dnfDated,
    currentlyReading: library.filter((b) => b.shelf === 'currently-reading').map((b) => b.shortTitle),
    undated: read.filter((b) => !b.dateRead).length,
    estimatedDates: read.filter((b) => b.dateEstimated && b.dateRead?.startsWith(prefix)).length,
    toReadCapped: false,
    ...known,
  };
}

/** A day with BULK_DAY+ finishes that's also a fifth of the year: an import, not a binge. */
function backfillOf(books: WrappedBook[]): WrappedStats['backfill'] {
  const byDay = new Map<string, number>();
  books.forEach((b) => byDay.set(b.dateRead!, (byDay.get(b.dateRead!) ?? 0) + 1));
  const [date, count] = maxBy([...byDay.entries()], ([, c]) => c) ?? ['', 0];
  return count >= BULK_DAY && count >= books.length * 0.2 ? { date, count } : null;
}

export function computeStats(
  rawLibrary: LibraryBook[],
  details: Map<string, BookDetails>,
  year: number,
  /** Shelf facts known apart from the library (a profile's other shelves, fetched separately) */
  known: Partial<ShelfFacts> = {}
): WrappedStats {
  const library = withReadDates(rawLibrary);
  const prefix = String(year);
  const books: WrappedBook[] = library
    .filter((b) => b.shelf === 'read' && b.dateRead?.startsWith(prefix))
    .map((b) => withDetails(b, details.get(b.id) ?? { genres: [] }))
    .sort((a, b) => a.dateRead!.localeCompare(b.dateRead!));

  // Pages
  const withPages = books.filter((b) => b.pages);
  const pages = withPages.reduce((sum, b) => sum + b.pages!, 0);

  // Months
  const months = Array<number>(12).fill(0);
  books.forEach((b) => months[parseInt(b.dateRead!.slice(5, 7)) - 1]++);
  const busiestMonth = books.length ? months.indexOf(Math.max(...months)) : null;

  // Ratings
  const rated = books.filter((b) => b.rating !== null);
  const ratingCounts = Array<number>(5).fill(0);
  rated.forEach((b) => ratingCounts[Math.min(4, Math.max(0, Math.floor(b.rating!) - 1))]++);
  const topBooks = [...rated]
    .sort(
      (a, b) =>
        b.rating! - a.rating! ||
        Number(isFavorite(b)) - Number(isFavorite(a)) ||
        (b.review?.length ?? 0) - (a.review?.length ?? 0) ||
        b.dateRead!.localeCompare(a.dateRead!)
    )
    .slice(0, 5);

  // Authors
  const byAuthor = new Map<string, WrappedBook[]>();
  books.forEach((b) => byAuthor.set(b.author, [...(byAuthor.get(b.author) ?? []), b]));
  const [topName, topAuthorBooks] = maxBy([...byAuthor.entries()], ([, list]) => list.length) ?? [];
  const topAuthor =
    topName && topAuthorBooks && topAuthorBooks.length > 1
      ? { name: topName, key: topAuthorBooks.find((b) => b.authorKey)?.authorKey, books: topAuthorBooks }
      : null;

  // Genres
  const genreCounts = new Map<string, number>();
  books.forEach((b) => b.genres.forEach((g) => genreCounts.set(g, (genreCounts.get(g) ?? 0) + 1)));
  const withGenres = books.filter((b) => b.genres.length).length;
  const genres = [...genreCounts.entries()]
    .map(([name, count]) => ({ name, count, share: withGenres ? count / withGenres : 0 }))
    .sort((a, b) => b.count - a.count);

  // Publication span
  const withYear = books.filter((b) => b.pubYear);

  // Shelf time
  const waits = books
    .filter((b) => b.dateAdded && b.dateAdded <= b.dateRead!)
    .map((book) => ({ book, days: daysBetween(book.dateAdded!, book.dateRead!) }));
  const longestWait = maxBy(waits, (w) => w.days);

  // Follow-through on books shelved this year
  const shelved = library.filter((b) => b.dateAdded?.startsWith(prefix));
  const readFromThisYear = shelved.filter((b) => b.shelf === 'read').length;

  // Reviews
  const reviews = books.filter((b) => b.review);
  const { harshest, warmest } = reviewMoments(books);

  return {
    year,
    shelf: shelfFactsOf(library, year, known),
    backfill: backfillOf(books),
    books,

    pages,
    averagePages: withPages.length ? Math.round(pages / withPages.length) : 0,
    longest: maxBy(withPages, (b) => b.pages!),
    shortest: maxBy(withPages, (b) => -b.pages!),

    months,
    busiestMonth,

    averageRating: rated.length ? rated.reduce((s, b) => s + b.rating!, 0) / rated.length : 0,
    ratedCount: rated.length,
    ratingCounts,
    topBooks,

    authorCount: byAuthor.size,
    topAuthor,

    genreCount: genreCounts.size,
    genres,

    oldest: maxBy(withYear, (b) => -b.pubYear!),
    newest: maxBy(withYear, (b) => b.pubYear!),

    rereads: books.filter((b) => b.readCount > 1),
    audiobooks: books.filter((b) => b.shelves.some((s) => /audio/i.test(s))).length,

    averageWaitDays: waits.length ? Math.round(waits.reduce((s, w) => s + w.days, 0) / waits.length) : null,
    longestWait: longestWait && longestWait.days > 0 ? longestWait : null,

    shelvedThisYear: shelved.length,
    readFromThisYear,
    followThrough: shelved.length ? readFromThisYear / shelved.length : null,

    ...ratingMoments(books),
    lowest: maxBy(rated, (b) => -b.rating! * 10000 + (b.review?.length ?? 0)),

    reviewCount: reviews.length,
    reviewWords: reviews.reduce((sum, b) => sum + wordCount(b.review!), 0),
    harshestReview: harshest,
    warmestReview: warmest,
  };
}
