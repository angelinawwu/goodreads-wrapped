import { isDnfShelf } from './stats';
import type { LibraryBook } from './types';

/**
 * RFC 4180 CSV parser. Handles quoted fields, escaped quotes ("") and
 * newlines inside quotes, which Goodreads reviews contain plenty of.
 */
export function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; // Skip BOM

  for (; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }

  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.length > 1 || r[0] !== '');
}

export class ExportFormatError extends Error {}

const REQUIRED_COLUMNS = ['Book Id', 'Title', 'Author', 'Exclusive Shelf', 'Date Read', 'Date Added'];

/** Goodreads wraps ISBNs as ="0307588378" so spreadsheets keep leading zeros. */
const cleanIsbn = (value: string) => value.replace(/[^0-9X]/gi, '') || undefined;

const YEAR_FIRST = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/;
const YEAR_LAST = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/;

/**
 * Goodreads writes 2026/09/15, but a spreadsheet that re-saves the file rewrites it in
 * its own locale: 9/15/2026 or 15/9/2026. Month first, unless the file has dates that
 * can only be day first and none that can only be month first.
 */
function isDayFirst(dates: string[]): boolean {
  let dayFirst = false;
  for (const date of dates) {
    const match = date.trim().match(YEAR_LAST);
    if (!match) continue;
    if (Number(match[2]) > 12) return false;
    if (Number(match[1]) > 12) dayFirst = true;
  }
  return dayFirst;
}

/** 2026/09/15, 9/15/2026 or (day first) 15/9/2026 → 2026-09-15 */
function cleanDate(value: string, dayFirst: boolean): string | null {
  const text = value.trim();
  const iso = (year: string, month: string, day: string) =>
    Number(month) >= 1 && Number(month) <= 12 && Number(day) >= 1 && Number(day) <= 31
      ? `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
      : null;
  const yearFirst = text.match(YEAR_FIRST);
  if (yearFirst) return iso(yearFirst[1], yearFirst[2], yearFirst[3]);
  const yearLast = text.match(YEAR_LAST);
  if (!yearLast) return null;
  const [, first, second, year] = yearLast;
  return dayFirst ? iso(year, second, first) : iso(year, first, second);
}

const toNumber = (value: string): number | null => {
  const n = parseFloat(value);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Reviews are stored as HTML: <br/> line breaks, <i>, <b>, spoiler tags, entities. */
export function reviewToText(html: string): string {
  return html
    // Spoilers stay hidden, as they would on Goodreads
    .replace(/\(view spoiler\)\[[\s\S]*?\(hide spoiler\)\]/gi, '')
    .replace(/\[spoiler\][\s\S]*?\[\/spoiler\]/gi, '')
    // Goodreads link markup: [b:Title|id|Full title|…] and [a:Author|id|…]
    .replace(/\[[ab]:([^|\]]+)[^\]]*\]/g, '$1')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    // Only real tags: plain-text reviews (PirateReads) keep "<3" and "A -> B"
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** "The Last Graduate (The Scholomance, #2)" → title + series */
export function splitTitle(title: string): { shortTitle: string; series?: string } {
  const seriesMatch = title.match(/^(.*?)\s*\(([^()]*#[\d.]+[^()]*)\)\s*$/);
  const base = seriesMatch ? seriesMatch[1] : title;
  const series = seriesMatch ? seriesMatch[2].replace(/,?\s*#[\d.]+.*$/, '').trim() : undefined;
  // Drop long subtitles but keep short ones ("Dune: Messiah" reads fine)
  const colon = base.indexOf(':');
  const shortTitle = colon > 0 && base.length > 32 ? base.slice(0, colon) : base;
  return { shortTitle: shortTitle.trim(), series };
}

/** Exclusive shelves for books not finished yet, whatever the reader named theirs. */
const isUnreadShelf = (shelf: string) => /to.?(be.?)?read|(^|[^a-z])tbr|currently|^reading$/i.test(shelf);

/**
 * Readers can make their own exclusive shelves ("2026"), which take a book off "read".
 * One with a finish date was still read, unless the shelf says otherwise.
 */
function exclusiveShelf(shelf: string, dateRead: string | null): string {
  if (!shelf) return 'read';
  return dateRead && !isDnfShelf(shelf) && !isUnreadShelf(shelf) ? 'read' : shelf;
}

export function parseLibrary(text: string): LibraryBook[] {
  const rows = parseCSV(text);
  if (rows.length === 0) {
    throw new ExportFormatError('That file is empty.');
  }

  const header = rows[0].map((h) => h.trim());
  const missing = REQUIRED_COLUMNS.filter((col) => !header.includes(col));
  if (missing.length > 0) {
    throw new ExportFormatError(
      "That isn't a Goodreads library export. Look for goodreads_library_export.csv in your Downloads."
    );
  }

  const col = (name: string) => header.indexOf(name);
  const idx = {
    id: col('Book Id'),
    title: col('Title'),
    author: col('Author'),
    isbn: col('ISBN'),
    isbn13: col('ISBN13'),
    rating: col('My Rating'),
    avgRating: col('Average Rating'),
    pages: col('Number of Pages'),
    year: col('Year Published'),
    originalYear: col('Original Publication Year'),
    dateRead: col('Date Read'),
    dateAdded: col('Date Added'),
    shelves: col('Bookshelves'),
    shelf: col('Exclusive Shelf'),
    review: col('My Review'),
    readCount: col('Read Count'),
  };
  const get = (row: string[], i: number) => (i >= 0 ? (row[i] ?? '').trim() : '');

  const books = rows.slice(1);
  const dayFirst = isDayFirst(books.flatMap((row) => [get(row, idx.dateRead), get(row, idx.dateAdded)]));

  return books.map((row) => {
    const title = get(row, idx.title);
    const review = reviewToText(get(row, idx.review));
    const dateRead = cleanDate(get(row, idx.dateRead), dayFirst);
    return {
      id: get(row, idx.id),
      title,
      ...splitTitle(title),
      author: get(row, idx.author) || 'Unknown author',
      isbn: cleanIsbn(get(row, idx.isbn13)) ?? cleanIsbn(get(row, idx.isbn)),
      rating: toNumber(get(row, idx.rating)),
      avgRating: toNumber(get(row, idx.avgRating)) ?? undefined,
      pages: toNumber(get(row, idx.pages)),
      pubYear: toNumber(get(row, idx.originalYear)) ?? toNumber(get(row, idx.year)),
      dateRead,
      dateAdded: cleanDate(get(row, idx.dateAdded), dayFirst),
      shelf: exclusiveShelf(get(row, idx.shelf), dateRead),
      shelves: get(row, idx.shelves)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      review: review || undefined,
      readCount: parseInt(get(row, idx.readCount)) || 0,
    };
  });
}

/** Years that have at least one finished book, newest first, with counts. */
export function readingYears(library: LibraryBook[]): { year: number; count: number }[] {
  const counts = new Map<number, number>();
  for (const book of library) {
    if (book.shelf !== 'read' || !book.dateRead) continue;
    const year = parseInt(book.dateRead.slice(0, 4));
    counts.set(year, (counts.get(year) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([year, count]) => ({ year, count }))
    .sort((a, b) => b.year - a.year);
}
