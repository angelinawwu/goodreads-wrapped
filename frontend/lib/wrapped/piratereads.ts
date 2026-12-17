import { reviewToText, splitTitle } from './csv';
import type { LibraryBook } from './types';

/**
 * Reads a public Goodreads profile through PirateReads (https://www.piratereads.com),
 * a community API that turns Goodreads shelf pages into JSON. It's CORS-open and keyless,
 * but it only knows numeric user IDs, and its books carry no read or added dates, page
 * counts or publication years. The review's date stands in for the date read; Open
 * Library fills in pages and years later.
 *
 * Since November 2026 it scrapes Goodreads with a cookie on its own server, sorted by
 * last update, and looks up each review's date one request at a time. When that cookie
 * lapses every profile fails with a 500, private or not, so the errors point at the
 * library export, which always works.
 */

const API = 'https://api.piratereads.com';
const PER_PAGE = 30; // The API's maximum
const MAX_PAGES = 40; // 1,200 books per shelf is plenty for a year in review
// PirateReads scrapes Goodreads live and queues requests: a page usually takes 2–4s,
// but under load some take close to a minute. Wait long, retry, and don't pile on.
const TIMEOUT_MS = 60000;
const ATTEMPTS = 3;
const PARALLEL_PAGES = 2;
/** Read pages in a row with nothing from the year or the one before it, after which paging stops. */
const STALE_PAGES = 2;
/** Shelves are counted up to this many books; past it, the count reads "at least". */
export const SHELF_CAP = 256 * PER_PAGE;

interface PirateBook {
  book_title: string;
  book_author: string;
  book_link: string;
  isbn: string;
  // Left out for shelves other than read, and the date when its lookup failed
  rating?: number;
  avg_rating: number;
  review_text?: string;
  review_published_on?: string;
  book_cover_large: string;
}

const EXPORT_HINT = 'Or drop in your Goodreads library export instead: it always works.';

export class ProfileError extends Error {}

export type ProfileInput = { userId: string } | { username: string };

/**
 * Accepts a profile URL (goodreads.com/user/show/12345-name or goodreads.com/name),
 * a numeric ID, or a bare username.
 */
export function parseProfileInput(raw: string): ProfileInput | null {
  const input = raw.trim();
  if (!input) return null;

  const byId = input.match(/goodreads\.com\/(?:user\/show|review\/list)\/(\d+)/i) ?? input.match(/^(\d+)(?:-[\w-]*)?$/);
  if (byId) return { userId: byId[1] };

  const vanity = input.match(/goodreads\.com\/([\w.-]+)\/?(?:[?#].*)?$/i);
  const username = (vanity ? vanity[1] : input).replace(/^@/, '');
  if (/^[\w.-]{2,}$/.test(username) && !/^(user|book|review|author)$/i.test(username)) return { username };
  return null;
}

/** Goodreads usernames redirect to /user/show/<id>; the browser can't follow that cross-origin, so our API does. */
export async function resolveUserId(input: ProfileInput): Promise<string> {
  if ('userId' in input) return input.userId;
  const response = await fetch(`/api/goodreads-user?username=${encodeURIComponent(input.username)}`);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.userId) {
    throw new ProfileError(
      response.status === 404
        ? `We couldn't find a Goodreads profile called "${input.username}". Try pasting your profile link instead.`
        : "Goodreads didn't answer just now. Try pasting your profile link instead."
    );
  }
  return data.userId;
}

class RetryableError extends Error {}

async function fetchPageOnce(userId: string, page: number, shelf: string): Promise<PirateBook[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${API}/${userId}/${shelf}?per_page=${PER_PAGE}&page=${page}`, {
      signal: controller.signal,
    });
    if (response.status === 404 || response.status === 400) {
      throw new ProfileError("That Goodreads profile wasn't found, or it's private. Check the link and that your profile is public.");
    }
    if (!response.ok) throw new RetryableError(`HTTP ${response.status}`);
    const data = await response.json();
    return Array.isArray(data?.books) ? data.books : [];
  } catch (error) {
    if (error instanceof ProfileError) throw error;
    throw new RetryableError(String(error));
  } finally {
    clearTimeout(timer);
  }
}

async function fetchPage(userId: string, page: number, shelf = 'read'): Promise<PirateBook[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetchPageOnce(userId, page, shelf);
    } catch (error) {
      if (!(error instanceof RetryableError)) throw error;
      if (attempt >= ATTEMPTS) {
        // PirateReads answers a private or unknown profile with a 500 too, so name both
        // PirateReads answers a private profile and its own outage with the same 500
        throw new ProfileError(
          page === 1
            ? `PirateReads couldn't read that profile. Either it's private, or PirateReads can't reach Goodreads right now. ${EXPORT_HINT}`
            : `PirateReads stopped answering partway through your shelf. Give it a minute and try again. ${EXPORT_HINT}`
        );
      }
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
}

const bookId = (link: string | undefined, fallback: string) => (link ?? '').match(/\/book\/show\/(\d+)/)?.[1] ?? fallback;
const cleanIsbn = (value: string) => value.replace(/[^0-9X]/gi, '') || undefined;
const cleanDate = (value?: string) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null);
/** Goodreads' own cover, unless it's the grey "no photo" placeholder */
const cleanCover = (url?: string) => (url && /^https:/.test(url) && !/nophoto/i.test(url) ? url : undefined);

function toLibraryBook(book: PirateBook): LibraryBook {
  const title = (book.book_title ?? '').trim() || 'Untitled';
  const review = reviewToText(book.review_text ?? '');
  return {
    id: bookId(book.book_link, `${title}|${book.book_author}`),
    title,
    ...splitTitle(title),
    author: book.book_author?.trim() || 'Unknown author',
    isbn: cleanIsbn(book.isbn ?? ''),
    rating: typeof book.rating === 'number' && book.rating > 0 ? Math.min(5, book.rating) : null,
    avgRating: book.avg_rating > 0 && book.avg_rating <= 5 ? book.avg_rating : undefined,
    pages: null,
    pubYear: null,
    dateRead: cleanDate(book.review_published_on),
    dateAdded: null,
    shelf: 'read',
    shelves: [],
    review: review || undefined,
    readCount: 1,
    goodreadsCover: cleanCover(book.book_cover_large),
  };
}

/**
 * Pages through the read shelf, a few pages at a time, until a page comes back short.
 * Other shelves are counted apart (countShelf, currentlyReading). `onProgress` reports how
 * many books have come in so far.
 *
 * With `year`, paging stops once STALE_PAGES pages in a row hold nothing from that year or
 * the one before (kept for "up from last year"). The shelf comes sorted by last update and
 * finishing a book updates it, so this year's books come first; every page skipped also
 * spares PirateReads thirty Goodreads lookups.
 */
export async function fetchLibrary(userId: string, onProgress?: (count: number) => void, year?: number): Promise<LibraryBook[]> {
  const library: LibraryBook[] = [];
  const seen = new Set<string>();
  const recent = (b: LibraryBook) => year !== undefined && !!b.dateRead && b.dateRead >= `${year - 1}`;
  let stale = 0;

  for (let first = 1; first <= MAX_PAGES; first += PARALLEL_PAGES) {
    const pages = Array.from({ length: Math.min(PARALLEL_PAGES, MAX_PAGES - first + 1) }, (_, i) => first + i);
    const results = await Promise.all(pages.map((page) => fetchPage(userId, page)));
    let done = false;
    for (const books of results) {
      let fresh = false;
      for (const raw of books) {
        const book = toLibraryBook(raw);
        if (recent(book)) fresh = true;
        if (seen.has(book.id)) continue;
        seen.add(book.id);
        library.push(book);
      }
      stale = fresh ? 0 : stale + 1;
      if (books.length < PER_PAGE || (year !== undefined && stale >= STALE_PAGES)) {
        done = true;
        break;
      }
    }
    onProgress?.(library.length);
    if (done) break;
  }

  return library;
}

/**
 * How many books are on a shelf, without reading all of it: pages double until one comes
 * back short or empty, then a binary search finds the last full page. About a dozen
 * requests for a shelf of a thousand; SHELF_CAP or more reads as SHELF_CAP. Null when
 * PirateReads won't say.
 */
export async function countShelf(userId: string, shelf: 'want-to-read' | 'dnf' | 'currently-reading'): Promise<number | null> {
  const sizes = new Map<number, number>();
  const size = async (page: number) => {
    if (!sizes.has(page)) sizes.set(page, (await fetchPage(userId, page, shelf)).length);
    return sizes.get(page)!;
  };
  try {
    let hi = 1;
    while ((await size(hi)) === PER_PAGE) {
      if (hi * PER_PAGE >= SHELF_CAP) return SHELF_CAP; // A pile this tall reads the same at any count
      hi *= 2;
    }
    // Page `hi` is short; the last full page lies somewhere in [hi/2, hi)
    let lo = Math.floor(hi / 2);
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if ((await size(mid)) === PER_PAGE) lo = mid;
      else hi = mid;
    }
    const tail = await size(hi);
    // An empty page past the end means the last full page was the end
    return lo * PER_PAGE + tail;
  } catch {
    return null;
  }
}

export const countToRead = (userId: string) => countShelf(userId, 'want-to-read');

/** Titles on the currently-reading shelf (one page is plenty), or null when unknown. */
export async function currentlyReading(userId: string): Promise<string[] | null> {
  try {
    return (await fetchPage(userId, 1, 'currently-reading')).map((b) => toLibraryBook(b).shortTitle);
  } catch {
    return null;
  }
}
