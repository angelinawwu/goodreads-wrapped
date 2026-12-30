import type { AuthorMedia } from './author';

/** One row of the Goodreads library export, cleaned up. */
export interface LibraryBook {
  id: string;
  title: string; // Full Goodreads title, including series info
  shortTitle: string; // Title without the "(Series, #2)" suffix or subtitle
  series?: string;
  author: string;
  isbn?: string;
  rating: number | null; // 0.5–5, null when unrated
  avgRating?: number; // Goodreads' community average, when the source has it
  pages: number | null;
  pubYear: number | null; // Original publication year, when known
  dateRead: string | null; // YYYY-MM-DD
  dateAdded: string | null; // YYYY-MM-DD
  shelf: string; // Exclusive shelf: read, to-read, currently-reading, … (a finished book on a custom one is "read")
  shelves: string[]; // Custom shelves / tags
  review?: string; // Plain text, HTML stripped
  readCount: number;
  /** True when dateRead was taken from dateAdded because Goodreads had no read date */
  dateEstimated?: boolean;
  /** Goodreads' own cover, when the source sends one (PirateReads); Open Library's is preferred */
  goodreadsCover?: string;
}

/** What Open Library could tell us about a book. */
export interface BookDetails {
  cover?: string;
  genres: string[];
  communityRating?: number;
  communityRatings?: number;
  authorKey?: string;
  // Fallbacks for libraries without them (a profile fetched through PirateReads)
  pageCount?: number;
  firstPublished?: number;
}

export type WrappedBook = LibraryBook & BookDetails;

/** Stands in for the rating count behind a Goodreads average, which is always far past any threshold. */
const GOODREADS_RATINGS = 10_000;

/** Merges a book with its lookup, letting Open Library fill pages and years the library lacks. */
export const withDetails = (book: LibraryBook, details: BookDetails): WrappedBook => ({
  ...book,
  ...details,
  // Goodreads' own average beats Open Library's sparse one; treat it as well-attested
  ...(book.avgRating && { communityRating: book.avgRating, communityRatings: GOODREADS_RATINGS }),
  pages: book.pages ?? details.pageCount ?? null,
  pubYear: book.pubYear ?? details.firstPublished ?? null,
});

export interface RankedGenre {
  name: string;
  count: number; // Books tagged with this genre
  share: number; // count / books with any genre, 0–1
}

export interface RatingMoment {
  book: WrappedBook;
  community: number;
  difference: number; // Positive: how far apart the two ratings are
}

export interface ReviewMoment {
  book: WrappedBook;
  excerpt: string;
}

/** Where the library came from: the CSV export, or a public profile read through PirateReads */
export type LibrarySource = 'export' | 'profile';

/** Everything around the year's books: the other shelves, and how much the dates can be trusted. */
export interface ShelfFacts {
  source: LibrarySource;
  /** Books finished the year before, for "up from last year" */
  lastYear: number;
  /** Every finished book with a date, any year */
  allTime: number;
  /** Did-not-finish books: shelved this year when the source has dates, else all of them; null when unknown */
  dnf: number | null;
  dnfThisYear: boolean;
  /** Titles on the currently-reading shelf */
  currentlyReading: string[];
  /** Read books with no date at all, so not counted in any year */
  undated: number;
  /** This year's books whose finish date was taken from the day they were added */
  estimatedDates: number;
  /** The want-to-read count hit the counting cap, so it's "at least" */
  toReadCapped: boolean;
}

export interface WrappedStats {
  year: number;
  toRead?: number | null; // Books on the want-to-read shelf, when known
  shelf: ShelfFacts;
  /** Many books marked read on one day: an import or catch-up, not a reading binge */
  backfill: { date: string; count: number } | null;
  books: WrappedBook[]; // Read this year, in reading order

  pages: number;
  averagePages: number;
  longest: WrappedBook | null;
  shortest: WrappedBook | null;

  months: number[]; // Books finished per month, Jan–Dec
  busiestMonth: number | null; // 0–11

  averageRating: number;
  ratedCount: number;
  ratingCounts: number[]; // Index 0 → 1 star … index 4 → 5 stars (halves round down)
  topBooks: WrappedBook[];

  authorCount: number;
  /** `media`: their quote and photo (lib/wrapped/author.ts), looked up after the stats; unset when not looked up, null when the top spot is a tie */
  topAuthor: { name: string; key?: string; books: WrappedBook[]; media?: AuthorMedia | null } | null;

  genreCount: number;
  genres: RankedGenre[];

  oldest: WrappedBook | null;
  newest: WrappedBook | null;

  rereads: WrappedBook[];
  audiobooks: number;

  // How long books waited between being shelved and being finished
  averageWaitDays: number | null;
  longestWait: { book: WrappedBook; days: number } | null;

  // To-read follow-through: of the books you shelved this year, how many you read
  shelvedThisYear: number;
  readFromThisYear: number;
  followThrough: number | null; // 0–1

  hotTake: RatingMoment | null; // You rated it well below everyone else
  softSpot: RatingMoment | null; // You rated it well above everyone else
  lowest: WrappedBook | null; // Fallback when community ratings are too thin

  reviewCount: number;
  reviewWords: number;
  harshestReview: ReviewMoment | null;
  warmestReview: ReviewMoment | null;
}
