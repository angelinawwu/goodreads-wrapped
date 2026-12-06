import { reviewToText, splitTitle } from './csv';
import type { LibraryBook } from './types';

/**
 * Reads a public Goodreads profile through PirateReads (https://www.piratereads.com),
 * a community API that turns Goodreads shelf pages into JSON. It's CORS-open and keyless,
 * but it only knows numeric user IDs, and its books carry no read or added dates, page
 * counts or publication years. The review date stands in for the date read (Goodreads
 * sorts the read shelf by it too); Open Library fills in pages and years later.
 */

const API = 'https://api.piratereads.com';
const PER_PAGE = 30; // The API's maximum
const MAX_PAGES = 40; // 1,200 books per shelf is plenty for a year in review
// PirateReads scrapes Goodreads live and queues requests: a page usually takes 2–4s,
// but under load some take close to a minute. Wait long, retry, and don't pile on.
const TIMEOUT_MS = 60000;
const ATTEMPTS = 3;
const PARALLEL_PAGES = 2;

interface PirateBook {
  book_title: string;
  book_author: string;
  book_link: string;
  isbn: string;
  rating: number;
  avg_rating: number;
  review_text: string;
  review_published_on: string;
  book_cover_large: string;
}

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

async function fetchPageOnce(userId: string, page: number): Promise<PirateBook[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${API}/${userId}/read?per_page=${PER_PAGE}&page=${page}`, {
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

async function fetchPage(userId: string, page: number): Promise<PirateBook[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetchPageOnce(userId, page);
    } catch (error) {
      if (!(error instanceof RetryableError)) throw error;
      if (attempt >= ATTEMPTS) {
        // PirateReads answers a private or unknown profile with a 500 too, so name both
        throw new ProfileError(
          page === 1
            ? "PirateReads couldn't read that profile. Check that it's public, or give it a minute and try again."
            : "PirateReads stopped answering partway through your shelf. Give it a minute and try again."
        );
      }
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
}

const bookId = (link: string, fallback: string) => link.match(/\/book\/show\/(\d+)/)?.[1] ?? fallback;
const cleanIsbn = (value: string) => value.replace(/[^0-9X]/gi, '') || undefined;
const cleanDate = (value: string) => (/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null);

function toLibraryBook(book: PirateBook): LibraryBook {
  const title = book.book_title.trim();
  const review = reviewToText(book.review_text ?? '');
  return {
    id: bookId(book.book_link, `${title}|${book.book_author}`),
    title,
    ...splitTitle(title),
    author: book.book_author?.trim() || 'Unknown author',
    isbn: cleanIsbn(book.isbn ?? ''),
    rating: book.rating > 0 ? book.rating : null,
    pages: null,
    pubYear: null,
    dateRead: cleanDate(book.review_published_on),
    dateAdded: null,
    shelf: 'read',
    shelves: [],
    review: review || undefined,
    readCount: 1,
  };
}

/**
 * Pages through the read shelf, a few pages at a time, until a page comes back short.
 * Other shelves are skipped: without "date added" they feed none of the stats.
 * `onProgress` reports how many books have come in so far.
 */
export async function fetchLibrary(userId: string, onProgress?: (count: number) => void): Promise<LibraryBook[]> {
  const library: LibraryBook[] = [];
  const seen = new Set<string>();

  for (let first = 1; first <= MAX_PAGES; first += PARALLEL_PAGES) {
    const pages = Array.from({ length: Math.min(PARALLEL_PAGES, MAX_PAGES - first + 1) }, (_, i) => first + i);
    const results = await Promise.all(pages.map((page) => fetchPage(userId, page)));
    let done = false;
    for (const books of results) {
      for (const raw of books) {
        const book = toLibraryBook(raw);
        if (seen.has(book.id)) continue;
        seen.add(book.id);
        library.push(book);
      }
      if (books.length < PER_PAGE) {
        done = true;
        break;
      }
    }
    onProgress?.(library.length);
    if (done) break;
  }

  return library;
}
