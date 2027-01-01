import { lookupAuthor, NO_MEDIA, within, type AuthorMedia, type LookupOptions } from './author';
import { enrichBooks } from './enrich';
import { SHELF_CAP } from './piratereads';
import { computeStats, withReadDates } from './stats';
import type { LibraryBook, LibrarySource, ShelfFacts, WrappedBook, WrappedStats } from './types';
import { withDetails } from './types';

/** Shelves fetched apart from the library (a profile's), each settling to null when unknown. */
export interface OtherShelves {
  source?: LibrarySource;
  toRead?: Promise<number | null>;
  dnf?: Promise<number | null>;
  currentlyReading?: Promise<string[] | null>;
}

/** How the top author's quote and photo are found: off, or another lookup (the story check runs it offline) */
export interface AuthorLookup {
  lookup?: false | ((name: string, o: LookupOptions) => Promise<AuthorMedia>);
  /** Longest to hold up the story for it; a slower lookup still lands in the cache for next time */
  waitMs?: number;
}

/**
 * The top author's quote and photo, unless the top spot is a tie (the story
 * names everyone tied, so one face would be wrong) or the name isn't a person.
 */
export async function withAuthorMedia(stats: WrappedStats, { lookup = lookupAuthor, waitMs = 8000 }: AuthorLookup = {}): Promise<WrappedStats> {
  const top = stats.topAuthor;
  if (!top || !lookup) return stats;
  const counts = new Map<string, number>();
  stats.books.forEach((b) => counts.set(b.author, (counts.get(b.author) ?? 0) + 1));
  const tied = [...counts.values()].filter((c) => c === top.books.length).length > 1;
  const media = tied ? null : await within(lookup(top.name, { olKey: top.key, titles: top.books.map((b) => b.shortTitle) }), waitMs, NO_MEDIA);
  return { ...stats, topAuthor: { ...top, media } };
}

/** The year's finished books, by date read, or by date added for a reader who never sets one. */
export const booksOfYear = (library: LibraryBook[], year: number) =>
  withReadDates(library).filter((b) => b.shelf === 'read' && b.dateRead?.startsWith(String(year)));

/**
 * Looks up the year's books and computes the story. `onBook` fires as each lookup lands,
 * with the book and what Open Library knew about it, so the UI can shelve it right away.
 * Works for any library, even one with nothing finished this year.
 */
export async function buildWrapped(
  library: LibraryBook[],
  year: number,
  onBook?: (book: WrappedBook, done: number, total: number) => void,
  shelves: OtherShelves = {},
  author: AuthorLookup = {}
): Promise<WrappedStats> {
  const yearBooks = booksOfYear(library, year);

  const details = await enrichBooks(yearBooks, (done, total, book, found) => {
    onBook?.(withDetails(book, found), done, total);
  });

  // A shelf that fails to load just leaves its slide out
  const settle = async <T,>(p?: Promise<T | null>) => (p ? p.catch(() => null) : undefined);
  const [toReadFetched, dnf, reading] = await Promise.all([settle(shelves.toRead), settle(shelves.dnf), settle(shelves.currentlyReading)]);

  const known: Partial<ShelfFacts> = { source: shelves.source ?? 'export' };
  if (shelves.dnf) known.dnf = dnf ?? null;
  if (shelves.dnf) known.dnfThisYear = false; // A profile's DNF shelf has no dates
  if (reading) known.currentlyReading = reading;

  const stats = await withAuthorMedia(computeStats(library, details, year, known), author);
  const onShelf = library.filter((b) => b.shelf === 'to-read').length;
  const toRead = shelves.toRead ? (toReadFetched ?? null) : library.length ? onShelf : null;
  return { ...stats, toRead, shelf: { ...stats.shelf, toReadCapped: toRead !== null && toRead >= SHELF_CAP } };
}
