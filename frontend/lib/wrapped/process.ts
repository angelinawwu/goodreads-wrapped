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

/** The year's finished books, with finish dates filled in where Goodreads left them out. */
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
  shelves: OtherShelves = {}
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

  const stats = computeStats(library, details, year, known);
  const onShelf = library.filter((b) => b.shelf === 'to-read').length;
  const toRead = shelves.toRead ? (toReadFetched ?? null) : library.length ? onShelf : null;
  return { ...stats, toRead, shelf: { ...stats.shelf, toReadCapped: toRead !== null && toRead >= SHELF_CAP } };
}
