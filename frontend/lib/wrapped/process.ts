import { enrichBooks } from './enrich';
import { computeStats } from './stats';
import type { LibraryBook, WrappedBook, WrappedStats } from './types';
import { withDetails } from './types';

/**
 * Looks up the year's books and computes the story. `onBook` fires as each lookup lands,
 * with the book and what Open Library knew about it, so the UI can shelve it right away.
 */
export async function buildWrapped(
  library: LibraryBook[],
  year: number,
  onBook?: (book: WrappedBook, done: number, total: number) => void,
  /** Resolves to the want-to-read count, when it has to be fetched apart from the library */
  toRead?: Promise<number | null>
): Promise<WrappedStats> {
  const prefix = String(year);
  const yearBooks = library.filter((b) => b.shelf === 'read' && b.dateRead?.startsWith(prefix));

  const details = await enrichBooks(yearBooks, (done, total, book, found) => {
    onBook?.(withDetails(book, found), done, total);
  });

  const stats = computeStats(library, details, year);
  const pile = toRead ? await toRead : library.some((b) => b.shelf === 'to-read') ? library.filter((b) => b.shelf === 'to-read').length : null;
  return { ...stats, toRead: pile };
}
