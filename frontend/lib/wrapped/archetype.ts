import type { WrappedBook, WrappedStats } from './types';

/**
 * The reader's archetype: a character role from a story ("The Villain", "The Sidekick"),
 * picked from how they read this year. Each archetype scores 0–1 from its own stats and
 * says why; the highest score at or above WIN takes it, and the Everyman takes the rest.
 * Pure, so the picks can be checked without a browser.
 */

export type ArchetypeId =
  | 'main-character'
  | 'villain'
  | 'rebel'
  | 'mentor'
  | 'hopeless-romantic'
  | 'sidekick'
  | 'comic-relief'
  | 'adventurer'
  | 'narrator'
  | 'everyman'
  | 'blank-page';

export interface Archetype {
  id: ArchetypeId;
  name: string;
  /** The stats that won it, in a short phrase: "a 2.9 average and 6 books at two stars or less" */
  because: string;
}

export interface ScoredArchetype extends Archetype {
  score: number;
}

/** The lowest score that still says something about the reader. */
const WIN = 0.5;
/** Genre is the easiest signal to hit, so a genre archetype only wins when nothing about how they read stands out. */
const GENRE_WEIGHT = 0.85;

export const ARCHETYPE_NAMES: Record<ArchetypeId, string> = {
  'main-character': 'The Main Character',
  villain: 'The Villain',
  rebel: 'The Rebel',
  mentor: 'The Mentor',
  'hopeless-romantic': 'The Hopeless Romantic',
  sidekick: 'The Sidekick',
  'comic-relief': 'The Comic Relief',
  adventurer: 'The Adventurer',
  narrator: 'The Narrator',
  everyman: 'The Everyman',
  'blank-page': 'The Blank Page',
};

/** 0 at lo, 1 at hi, straight in between. */
const ramp = (x: number, lo: number, hi: number) => Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
const fmt = (n: number) => n.toLocaleString('en-US');
const plural = (n: number, one: string, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;
const pagesOf = (b: WrappedBook) => b.pages ?? b.pageCount ?? null;
const yearOf = (b: WrappedBook) => b.pubYear ?? b.firstPublished ?? null;
/** Share of books carrying any of these genres. */
const genreShare = (books: WrappedBook[], names: string[]) => {
  const tagged = books.filter((b) => b.genres.length);
  return tagged.length ? tagged.filter((b) => b.genres.some((g) => names.includes(g))).length / tagged.length : 0;
};
const stars = (r: number) => (Number.isInteger(r) ? String(r) : r.toFixed(1));

const WISE = ['Classics', 'Philosophy', 'History', 'Science', 'Essays', 'Biography', 'Memoir', 'Psychology', 'Politics', 'Religion'];
const LIGHT = ['Humor', 'Graphic Novels'];

type Candidate = { id: ArchetypeId; score: number; because: string };

function mainCharacter(stats: WrappedStats): Candidate {
  // A day's import is old reading caught up on, not a big year
  const n = stats.books.length - (stats.backfill?.count ?? 0);
  // Goodreads users read a lot, so only a truly big year counts
  const volume = ramp(n, 35, 80);
  const size = n >= 4 ? ramp(stats.averagePages, 380, 480) : 0;
  const longest = stats.longest && pagesOf(stats.longest);
  const because =
    volume >= size
      ? `${plural(n, 'book')} and ${fmt(stats.pages)} pages`
      : longest && longest >= 600
        ? `${fmt(stats.averagePages)} pages a book, topped by ${stats.longest!.shortTitle} at ${fmt(longest)}`
        : `${fmt(stats.averagePages)} pages a book`;
  return { id: 'main-character', score: Math.max(volume, size), because };
}

/** How the reader's stars sit against Goodreads' average, over 5+ books: signed (negative is harsher) and absolute. */
function crowdOf(stats: WrappedStats) {
  const both = stats.books.filter((b) => b.rating !== null && b.avgRating);
  if (both.length < 5) return null;
  const diffs = both.map((b) => b.rating! - b.avgRating!);
  return {
    signed: diffs.reduce((s, d) => s + d, 0) / diffs.length,
    absolute: diffs.reduce((s, d) => s + Math.abs(d), 0) / diffs.length,
  };
}

function villain(stats: WrappedStats): Candidate {
  if (stats.ratedCount < 5) return { id: 'villain', score: 0, because: '' };
  const crowd = crowdOf(stats);
  const low = stats.ratingCounts[0] + stats.ratingCounts[1];
  const own = ramp(3.7 - stats.averageRating, 0, 0.6);
  // With the crowd to compare against, harsh means below it; low stars alone could be a Rebel's
  const score = crowd ? Math.max(own, ramp(-crowd.signed, 0.15, 0.6)) : Math.max(own, ramp(low / stats.ratedCount, 0.1, 0.3));
  const because =
    crowd && crowd.signed <= -0.5 && own < 0.5
      ? `${Math.abs(crowd.signed).toFixed(1)} stars harsher than everyone else, on average`
      : low
        ? `a ${stats.averageRating.toFixed(1)}-star average and ${plural(low, 'book')} at two stars or less`
        : `a ${stats.averageRating.toFixed(1)}-star average`;
  return { id: 'villain', score, because };
}

function rebel(stats: WrappedStats): Candidate {
  const crowd = crowdOf(stats);
  if (!crowd) return { id: 'rebel', score: 0, because: '' };
  // Disagreement that isn't just being harsh (or generous) across the board
  const twoSided = crowd.absolute - Math.abs(crowd.signed);
  const take = [stats.hotTake, stats.softSpot].filter((m) => m !== null).sort((a, b) => b.difference - a.difference)[0];
  const score = Math.max(ramp(twoSided, 0.3, 0.8), take ? ramp(take.difference, 1.5, 2.5) * 0.8 : 0);
  const because =
    take && take.difference >= 1.5
      ? `${stars(take.book.rating!)} stars for ${take.book.shortTitle}, when everyone else gave it ${take.community.toFixed(1)}`
      : `${crowd.absolute.toFixed(1)} stars away from everyone else, on average`;
  return { id: 'rebel', score, because };
}

function mentor(stats: WrappedStats): Candidate {
  const { books } = stats;
  const dated = books.map(yearOf).filter((y): y is number => y !== null);
  const old = dated.filter((y) => y < 1950);
  const oldScore = dated.length >= 4 ? ramp(old.length / dated.length, 0.2, 0.5) : 0;
  const wise = genreShare(books, WISE);
  const wiseScore = ramp(wise, 0.35, 0.65) * GENRE_WEIGHT;
  const because =
    oldScore >= wiseScore
      ? `${plural(old.length, 'book')} written before 1950, the oldest from ${formatYear(Math.min(...old))}`
      : `${Math.round(wise * 100)}% classics and nonfiction`;
  return { id: 'mentor', score: Math.max(oldScore, wiseScore), because };
}

const formatYear = (y: number) => (y < 0 ? `${-y} BC` : String(y));

function hopelessRomantic(stats: WrappedStats): Candidate {
  const share = genreShare(stats.books, ['Romance']);
  const warm = stats.ratedCount >= 3 && stats.averageRating >= 3.8 ? 1 : 0.85;
  return { id: 'hopeless-romantic', score: ramp(share, 0.2, 0.5) * warm * GENRE_WEIGHT, because: `${Math.round(share * 100)}% romance` };
}

function sidekick(stats: WrappedStats): Candidate {
  const n = stats.books.length;
  const top = stats.topAuthor;
  const loyal = top && top.books.length >= 3 ? ramp(top.books.length / n, 0.25, 0.5) : 0;
  const rereads = ramp(stats.rereads.length, 1, 5);
  // No author read twice leaves `top` null, so fall back to rereads even when both score 0
  const because = top && loyal >= rereads ? `${plural(top.books.length, 'book')} by ${top.name}` : `${plural(stats.rereads.length, 'reread')}`;
  return { id: 'sidekick', score: Math.max(loyal, rereads), because };
}

function comicRelief(stats: WrappedStats): Candidate {
  if (stats.books.length < 5) return { id: 'comic-relief', score: 0, because: '' };
  const short = stats.averagePages ? ramp(320 - stats.averagePages, 0, 80) : 0;
  const light = genreShare(stats.books, LIGHT);
  const lightScore = ramp(light, 0.15, 0.35) * GENRE_WEIGHT;
  const because = short >= lightScore ? `${fmt(stats.averagePages)} pages a book` : `${Math.round(light * 100)}% humor and graphic novels`;
  return { id: 'comic-relief', score: Math.max(short, lightScore), because };
}

function adventurer(stats: WrappedStats): Candidate {
  const n = stats.books.length;
  if (n < 8) return { id: 'adventurer', score: 0, because: '' };
  const spread = ramp(stats.genreCount, 8, 16) * ramp(stats.authorCount / n, 0.6, 0.9);
  // A runaway favorite genre isn't exploring
  const score = (stats.genres[0]?.share ?? 0) >= 0.5 ? spread * 0.6 : spread;
  return { id: 'adventurer', score, because: `${stats.genreCount} genres and ${fmt(stats.authorCount)} different authors` };
}

function narrator(stats: WrappedStats): Candidate {
  const n = stats.books.length;
  if (stats.reviewCount < 3) return { id: 'narrator', score: 0, because: '' };
  const score = Math.max(ramp(stats.reviewCount / n, 0.2, 0.5), ramp(stats.reviewWords, 500, 3000));
  return { id: 'narrator', score, because: `${plural(stats.reviewCount, 'review')} and ${fmt(stats.reviewWords)} words` };
}

/** Every archetype's score, highest first. Ties go to the earlier one in this list, most specific first. */
export function scoreArchetypes(stats: WrappedStats): ScoredArchetype[] {
  const scored = [villain, rebel, sidekick, narrator, mentor, comicRelief, adventurer, hopelessRomantic, mainCharacter].map((f) => f(stats));
  return scored
    .map((c, i) => ({ ...c, i, score: Number.isFinite(c.score) ? c.score : 0 }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map(({ id, score, because }) => ({ id, name: ARCHETYPE_NAMES[id], score, because }));
}

export function archetypeFor(stats: WrappedStats): Archetype {
  if (!stats.books.length) {
    return { id: 'blank-page', name: ARCHETYPE_NAMES['blank-page'], because: 'no books finished yet, so the whole story is still unwritten' };
  }
  const best = stats.books.length >= 3 ? scoreArchetypes(stats)[0] : null;
  if (best && best.score >= WIN) return { id: best.id, name: best.name, because: best.because };
  const n = stats.books.length;
  return {
    id: 'everyman',
    name: ARCHETYPE_NAMES.everyman,
    because: stats.averagePages ? `${plural(n, 'book')}, ${fmt(stats.averagePages)} pages a book, nothing to extremes` : `${plural(n, 'book')}, nothing to extremes`,
  };
}
