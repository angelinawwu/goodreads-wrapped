import { genresFromSubjects } from './genres';
import type { BookDetails, LibraryBook } from './types';

/**
 * Goodreads' export has no covers, genres or community ratings, so we look each book up
 * on Open Library, which is free, CORS-enabled and needs no key. Only titles, authors and
 * ISBNs leave the browser; ratings and reviews never do.
 */

const SEARCH_URL = 'https://openlibrary.org/search.json';
const FIELDS = 'key,subject,cover_i,ratings_average,ratings_count,author_key,number_of_pages_median,first_publish_year';
const CACHE_KEY = 'gw-ol-cache-v2';
const CONCURRENCY = 4;
const TIMEOUT_MS = 10000;

interface SearchDoc {
  subject?: string[];
  cover_i?: number;
  ratings_average?: number;
  ratings_count?: number;
  author_key?: string[];
  number_of_pages_median?: number;
  first_publish_year?: number;
}

export const coverUrl = (id: number, size: 'M' | 'L' = 'L') =>
  `https://covers.openlibrary.org/b/id/${id}-${size}.jpg`;

export const authorPhotoUrl = (key: string) =>
  `https://covers.openlibrary.org/a/olid/${key}-L.jpg?default=false`;

function readCache(): Record<string, BookDetails> {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}');
  } catch {
    return {};
  }
}

function writeCache(cache: Record<string, BookDetails>) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Storage full or blocked: lookups just won't be cached
  }
}

async function search(params: Record<string, string>): Promise<SearchDoc | null> {
  const url = `${SEARCH_URL}?${new URLSearchParams({ ...params, fields: FIELDS, limit: '1' })}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    const data = await response.json();
    return data.docs?.[0] ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function lookup(book: LibraryBook): Promise<BookDetails> {
  const byIsbn = book.isbn ? await search({ isbn: book.isbn }) : null;
  // Some editions have no subjects or cover; the work-level search usually does
  const byTitle =
    !byIsbn || !byIsbn.subject?.length || !byIsbn.cover_i
      ? await search({ title: book.shortTitle, author: book.author })
      : null;

  const subjects = [...(byIsbn?.subject ?? []), ...(byTitle?.subject ?? [])];
  const cover = byIsbn?.cover_i ?? byTitle?.cover_i;
  const rated = [byIsbn, byTitle]
    .filter((doc): doc is SearchDoc => !!doc?.ratings_count)
    .sort((a, b) => (b.ratings_count ?? 0) - (a.ratings_count ?? 0))[0];

  return {
    cover: cover ? coverUrl(cover) : undefined,
    genres: genresFromSubjects(subjects),
    communityRating: rated?.ratings_average,
    communityRatings: rated?.ratings_count,
    authorKey: byIsbn?.author_key?.[0] ?? byTitle?.author_key?.[0],
    pageCount: byIsbn?.number_of_pages_median ?? byTitle?.number_of_pages_median,
    firstPublished: byTitle?.first_publish_year ?? byIsbn?.first_publish_year,
  };
}

const COVER_CACHE_KEY = 'gw-ol-covers-v1';
const covers = new Map<string, Promise<string | undefined>>();

/**
 * A book's Open Library cover, found by title and author alone: for books that
 * aren't in a library export, like the Diorama Studio's sample readers. Found
 * covers are kept in localStorage; misses are retried next session.
 */
export function findCover(title: string, author: string): Promise<string | undefined> {
  const key = `${title}|${author}`.toLowerCase();
  let p = covers.get(key);
  if (!p) {
    p = (async () => {
      let cache: Record<string, string> = {};
      try {
        cache = JSON.parse(localStorage.getItem(COVER_CACHE_KEY) ?? '{}');
      } catch {}
      if (cache[key]) return cache[key];
      const doc = await search(author ? { title, author } : { title });
      if (!doc?.cover_i) return undefined;
      const url = coverUrl(doc.cover_i);
      try {
        localStorage.setItem(COVER_CACHE_KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(COVER_CACHE_KEY) ?? '{}'), [key]: url }));
      } catch {}
      return url;
    })();
    covers.set(key, p);
  }
  return p;
}

/** Looks up every book, a few at a time, reporting progress after each one. */
export async function enrichBooks(
  books: LibraryBook[],
  onProgress?: (done: number, total: number, book: LibraryBook, details: BookDetails) => void
): Promise<Map<string, BookDetails>> {
  const cache = readCache();
  const results = new Map<string, BookDetails>();
  let done = 0;
  let next = 0;

  const worker = async () => {
    while (next < books.length) {
      const book = books[next++];
      const details = cache[book.id] ?? (await lookup(book));
      // Don't cache misses: they're often a timeout, and worth retrying next time
      if (details.cover || details.genres.length || details.authorKey) cache[book.id] = details;
      results.set(book.id, details);
      onProgress?.(++done, books.length, book, details);
    }
  };

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, books.length) }, worker));
  writeCache(cache);
  return results;
}
