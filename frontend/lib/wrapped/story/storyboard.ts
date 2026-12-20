import type { WrappedStats } from '../types';
import { say, type LineId } from './lines';
import { readerOf, type Reader } from './reader';

/**
 * The 2026 story in storyboard order (docs/storyboard.md). Each beat says when it shows
 * and which lines it speaks; a beat with nothing to say for this reader is skipped, and
 * the story still reads straight through. The order and gates are the one place to
 * change the story's shape; the copy lives in lines.ts.
 */

export type BeatId =
  | 'intro'
  | 'books'
  | 'favourites'
  | 'height'
  | 'rating'
  | 'authors'
  | 'topAuthor'
  | 'guess'
  | 'genre'
  | 'genres'
  | 'darker'
  | 'pile'
  | 'dnf'
  | 'hotTake'
  | 'role'
  | 'drumroll'
  | 'archetype'
  | 'summary';

type BeatDef = {
  id: BeatId;
  /** Its row in docs/storyboard.md; extras off the storyboard have none */
  storyboard: number | null;
  /** Waits for the reader: a choice (the doors) or a press and hold (the double doors) */
  interaction?: 'choose' | 'hold';
  show: (r: Reader) => boolean;
  lines: LineId[];
};

const pileShows = (r: Reader) => r.pile !== null;
const dnfShows = (r: Reader) => (r.dnf ?? 0) > 0;
const takeShows = (r: Reader) => r.take.kind !== 'none';

export const STORYBOARD: BeatDef[] = [
  { id: 'intro', storyboard: 1, show: () => true, lines: ['introLine'] },
  { id: 'books', storyboard: 2, show: () => true, lines: ['booksLine', 'booksAside'] },
  { id: 'favourites', storyboard: 3, show: (r) => r.favourites.length > 0, lines: ['favouritesLine'] },
  // Zero books still stack up (to nothing) and still get rated (nothing)
  { id: 'height', storyboard: 4, show: () => true, lines: ['heightLine', 'heightAside'] },
  // One rating is a sample, not an average; nothing rated still gets its say past a few books
  { id: 'rating', storyboard: 6, show: (r) => r.rated >= 2 || (r.rated === 0 && (r.n >= 3 || r.n === 0)), lines: ['ratingLine', 'ratingAside'] },
  { id: 'authors', storyboard: 7, show: (r) => r.n > 0, lines: ['authorsLine', 'authorsAside'] },
  { id: 'topAuthor', storyboard: 8, show: (r) => !!r.topAuthor, lines: ['topAuthorLine', 'topAuthorWas', 'topAuthorAside', 'quoteIntro'] },
  { id: 'guess', storyboard: 9, interaction: 'choose', show: (r) => !!r.guess, lines: ['guessLine', 'guessRight', 'guessClose', 'guessWrong', 'guessSkip'] },
  { id: 'genre', storyboard: 10, show: (r) => !!r.topGenre, lines: ['genreLine', 'genreAside'] },
  { id: 'genres', storyboard: 11, show: (r) => r.genres.length >= 2, lines: ['genresLine'] },
  // Only turn dark if something dark follows
  { id: 'darker', storyboard: 12, show: (r) => pileShows(r) || dnfShows(r) || takeShows(r), lines: ['darkerLine'] },
  { id: 'pile', storyboard: 13, show: pileShows, lines: ['pileLine', 'pileAside', 'pileQuip'] },
  { id: 'dnf', storyboard: null, show: dnfShows, lines: ['dnfLine', 'dnfAside'] },
  { id: 'hotTake', storyboard: 14, show: takeShows, lines: ['hotTakeLine', 'hotTakeAside'] },
  { id: 'role', storyboard: 15, show: () => true, lines: ['roleLine'] },
  { id: 'drumroll', storyboard: 16, interaction: 'hold', show: () => true, lines: ['drumrollLine'] },
  { id: 'archetype', storyboard: 17, show: () => true, lines: ['archetypeLine'] },
  { id: 'summary', storyboard: 18, show: () => true, lines: ['summaryLine'] },
];

export type StoryLine = { text: string; /** Which branch said it, for debugging and analytics */ rule: string };

export type StoryBeat = {
  id: BeatId;
  storyboard: number | null;
  interaction?: 'choose' | 'hold';
  show: boolean;
  lines: Partial<Record<LineId, StoryLine>>;
};

export type Story = {
  reader: Reader;
  /** Every beat, in order, shown or not */
  beats: StoryBeat[];
  /** Just the beats this reader sees */
  shown: StoryBeat[];
};

/** The whole story for one reader's stats. Pure: runs in the browser, on a server or in a script. */
export function storyFor(stats: WrappedStats): Story {
  const reader = readerOf(stats);
  const beats = STORYBOARD.map((def) => ({
    id: def.id,
    storyboard: def.storyboard,
    interaction: def.interaction,
    show: def.show(reader),
    lines: Object.fromEntries(def.lines.map((id) => [id, say(id, reader)])),
  }));
  return { reader, beats, shown: beats.filter((b) => b.show) };
}
