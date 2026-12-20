import type { WrappedBook } from '../types';
import { fmt, heightOf, LINES, pl, type LineId } from './lines';
import type { Story } from './storyboard';

/**
 * A story as Diorama Studio reads it: one flat map of {token} → text, the same shape as
 * the Studio's sample readers (components/diorama/data.ts). Every token in token-list.ts
 * is always present; a value the reader doesn't have is '' (text) or '0' (numbers), so
 * nothing shows as "{token}", "undefined" or "NaN".
 */

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const num = (n: number | null | undefined, digits = 0) => (n === null || n === undefined || !Number.isFinite(n) ? '0' : digits ? n.toFixed(digits) : fmt(n));
/** The first letter of a name, for an illuminated initial: "bell hooks" → "B", "Gabriel García Márquez" → "G" */
const initialOf = (name?: string) => (name?.normalize('NFD').match(/\p{L}/u)?.[0] ?? '').toUpperCase();
/** A book's cover: Open Library's, else Goodreads' */
const coverOf = (b?: WrappedBook) => b?.cover ?? b?.goodreadsCover ?? '';

export function tokensFor(story: Story): Record<string, string> {
  const r = story.reader;
  const t: Record<string, string> = {};

  t.year = String(r.year);
  t.books = num(r.n);
  t.lastYear = num(r.lastYear);
  t.audiobooks = num(r.audiobooks);
  t.pages = num(r.pages);
  t.heightCm = num(r.heightCm);
  const h = heightOf(r.heightCm);
  t.height = h.value;
  t.heightUnit = h.unit;

  t.avgRating = num(r.avg, 1);
  t.stars = num(r.stars);
  // The average to the nearest half star, counted in halves: 4.3 → 9 (four and a half stars).
  // 0 without an average to show: one rating is a sample, not an average
  t.halfStars = num(r.rated >= 2 ? Math.round(r.avg * 2) : 0);

  t.authors = num(r.authors);
  // The end card's stats, never blank: zero books, or no author read twice
  t.cardAuthor = r.topAuthor?.name ?? (r.n === 0 ? 'Nobody yet' : 'No repeats');
  t.cardGenre = r.genres[0]?.name ?? (r.n === 0 ? 'None yet' : 'A mystery');
  t.topAuthor = r.topAuthor?.name ?? '';
  t.topAuthorBooks = num(r.topAuthor?.books.length ?? 0);
  t.topQuote = r.topAuthorQuote?.text ?? '';
  t.topQuoteFrom = r.topAuthorQuote?.title ?? '';
  t.topAuthorTied = r.topAuthorTies.length > 1 ? '1' : '0';
  t.topAuthorAbout = r.topAuthorAbout;
  t.topAuthorInitial = initialOf(r.topAuthor?.name);
  t.topAuthorPhoto = r.topAuthorPhoto?.url ?? '';
  t.hasTopAuthorPhoto = r.topAuthorPhoto ? '1' : '0';
  t.topAuthorPhotoCredit = r.topAuthorPhoto ? (r.topAuthorPhoto.source === 'wikipedia' ? 'Wikimedia Commons' : 'Open Library') : '';
  t.quote = r.quote.text;
  t.quoteBy = r.quote.by;
  t.quoteFrom = r.quote.from;
  t.quoteKind = r.quote.kind === 'author' ? '2' : r.quote.kind === 'review' ? '1' : '0';
  t.authorQuote = r.quote.kind === 'author' ? r.quote.text : '';
  t.authorQuoteFrom = r.quote.kind === 'author' ? r.quote.from : '';

  for (let i = 0; i < 5; i++) {
    const g = r.genres[i];
    t[`genre${i + 1}`] = g?.name ?? '';
    t[`genre${i + 1}Pct`] = num(g ? g.share * 100 : 0);
  }
  t.genres = num(r.genres.length);
  for (let i = 0; i < 4; i++) t[`guess${i + 1}`] = r.guess?.[i]?.label ?? '';
  t.guessAnswer = num(r.guess ? r.guess.findIndex((c) => c.kind === 'top') + 1 : 0);
  // The genre windows, shuffled by the reader's seed: "1,0,2" puts genre 2 in the top window
  const doors = Math.min(3, r.genres.length);
  const order = Array.from({ length: doors }, (_, i) => i);
  for (let i = doors - 1, k = Math.abs(r.seed); i > 0; i--, k = Math.floor(k / 7) + 13) {
    const j = k % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  t.doorOrder = order.join(',');
  for (let i = 0; i < 3; i++) t[`door${i + 1}`] = r.genres[order[i] ?? -1]?.name ?? '';

  t.wantToRead = r.pile === null ? '0' : `${num(r.pile)}${r.pileCapped ? '+' : ''}`;
  t.wantToReadDoneBy = r.pileDoneBy ? String(r.pileDoneBy) : '0';
  t.dnf = num(r.dnf ?? 0);
  t.currentlyReading = r.currentlyReading[0] ?? '';

  // The hot take slot holds whichever book the beat talks about: the villain's or the soft spot's
  const take = r.take.kind === 'villain' || r.take.kind === 'soft' ? r.take.moment : null;
  t.hotTake = take?.book.shortTitle ?? '';
  t.hotTakeAuthor = take?.book.author ?? '';
  t.hotTakeRating = num(take?.book.rating ?? 0);
  t.hotTakeStars = take?.book.rating ? pl(take.book.rating, 'star') : '';
  t.hotTakeAvg = num(take?.community ?? 0, 1);
  t.isVillain = r.take.kind === 'villain' ? '1' : '0';
  t.hotTakeCover = coverOf(take?.book);

  t.archetype = r.archetype.name;
  t.archetypeId = r.archetype.id;
  t.archetypeWhy = cap(r.archetype.because);

  for (let i = 0; i < 5; i++) {
    const b = r.favourites[i];
    t[`top${i + 1}Title`] = b?.shortTitle ?? '';
    t[`top${i + 1}Author`] = b?.author ?? '';
    t[`top${i + 1}Rating`] = num(b?.rating ?? 0);
    t[`top${i + 1}Cover`] = coverOf(b);
  }

  // Every line, said for this reader, whether or not its beat shows
  for (const beat of story.beats) for (const [id, line] of Object.entries(beat.lines)) t[id] = line!.text;
  for (const id of Object.keys(LINES) as LineId[]) t[id] ??= '';
  // The authors page says its line and aside as one: "…19 authors… but you've got one to thank."
  t.authorsSay = [t.authorsLine, t.authorsAside].filter(Boolean).join(' ').replace(/… …/, '… ');
  // Whether there's an average to show as a number (one rating is a sample, not an average)
  t.hasAverage = t.halfStars === '0' ? '0' : '1';
  // What the genre page asks; the story swaps in its verdict once a window is picked
  t.guessPrompt = t.guessLine || `Take a guess… what was your top genre of ${r.year}?`;
  // Its answer, once a window is locked in (the story fills both as the reader picks)
  t.guessVerdict = '';
  t.guessLocked = '0';

  for (const beat of story.beats) t[`show${beat.id[0].toUpperCase()}${beat.id.slice(1)}`] = beat.show ? '1' : '0';

  return t;
}
