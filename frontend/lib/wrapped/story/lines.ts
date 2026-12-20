import { normName } from '../author';
import { LEGENDARY_GAP, type Reader } from './reader';

/**
 * The story's copy, as branch tables: each line is a list of rules, and the first rule
 * whose `when` holds for the reader says the line. Every table ends in a rule that always
 * holds, so every reader gets every line, even the ones whose beat is skipped.
 *
 * A rule can say a list of lines; the reader's seed picks one, so the same reader always
 * sees the same one. Copy is sentence case, in the storyboard's voice (docs/storyboard.md).
 * Line ids are also the Diorama Studio tokens they fill: {booksLine}, {booksAside}, …
 */

type Said = string | string[];
/** `say` is the line itself, or a function of the reader for lines with their numbers in */
export type Rule = { id: string; when: (r: Reader) => boolean; say: Said | ((r: Reader) => Said) };

const always = () => true;

/* -------------------------------------------------------------- helpers -- */

export const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
/** "1 book", "12 books" */
export const pl = (n: number, one: string, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;
/** "a", "a and b", "a, b and c" */
export const list = (items: string[]) => (items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);
const stars = (n: number) => (Number.isInteger(n) ? pl(n, 'star') : `${n.toFixed(1)} stars`);
const avg = (r: Reader) => r.avg.toFixed(1);
/** "Left Hand of Darkness" is "The Left Hand of Darkness" */
const sameTitle = (a: string, b: string) => normName(a).replace(/^(the|a|an)/, '') === normName(b).replace(/^(the|a|an)/, '');

/** Height in the unit that reads best: "38 cm", "4.2 m" */
export function heightOf(cm: number) {
  return cm >= 1000 ? { value: (cm / 100).toFixed(1).replace(/\.0$/, ''), unit: 'meters' } : { value: fmt(cm), unit: 'centimeters' };
}

/* --------------------------------------------------------------- tables -- */

export const LINES = {
  /* 1 · Intro */
  introLine: [
    { id: 'zero', when: (r) => r.n === 0, say: "You didn't finish a single book this year. …Okay. Let's open up your 2026 Wrapped anyway." },
    { id: 'backfill', when: (r) => !!r.backfill, say: (r) => `Goodreads says you finished ${fmt(r.backfill!.count)} books on ${dateOf(r.backfill!.date)}. We've decided to believe you. Let's open up your 2026 Wrapped.` },
    { id: 'huge', when: (r) => r.n >= 100, say: "Okay. We need to talk about how much you read this year. Let's open up your 2026 Wrapped." },
    { id: 'lots', when: (r) => r.n >= 20, say: "You read a lot this year. Let's open up your 2026 Wrapped." },
    { id: 'some', when: (r) => r.n >= 5, say: "You read some books this year. Let's see what they say about you." },
    { id: 'few', when: always, say: "You read a small, carefully curated handful this year. Let's make it count." },
  ],

  /* 2 · Number of books */
  booksLine: [
    { id: 'zero', when: (r) => r.n === 0, say: 'This year you finished… zero books.' },
    { id: 'one', when: (r) => r.n === 1, say: 'This year you finished one book. One. Singular.' },
    { id: 'default', when: always, say: (r) => `This year you finished ${pl(r.n, 'book')}.` },
  ],
  booksAside: [
    { id: 'zero-undated', when: (r) => r.n === 0 && r.undated > 0, say: (r) => `Goodreads has ${pl(r.undated, 'read book')} with no date, though. Date them and they count.` },
    { id: 'zero-reading', when: (r) => r.n === 0 && r.currentlyReading.length > 0, say: (r) => `But you're in the middle of ${r.currentlyReading[0]}, so it counts emotionally.` },
    { id: 'zero-last-year', when: (r) => r.n === 0 && r.lastYear > 0, say: (r) => `Last year it was ${fmt(r.lastYear)}. We're not mad. Just disappointed.` },
    { id: 'zero', when: (r) => r.n === 0, say: 'A clean slate. Very zen.' },
    { id: 'one', when: (r) => r.n === 1, say: 'We hope it was good.' },
    { id: 'daily', when: (r) => r.n >= 365, say: 'More than one a day. We have questions.' },
    { id: 'weekly', when: (r) => r.n >= 52, say: "That's more than one a week. Do you sleep?" },
    { id: 'up', when: (r) => r.lastYear > 0 && r.n >= r.lastYear * 1.5, say: (r) => `Up from ${fmt(r.lastYear)} last year. Who hurt you? (In a good way.)` },
    { id: 'down', when: (r) => r.lastYear > 0 && r.n < r.lastYear * 0.75, say: (r) => `Down from ${fmt(r.lastYear)} last year, but we're not counting. (JK, we totally are.)` },
    { id: 'same', when: (r) => r.lastYear > 0 && Math.abs(r.n - r.lastYear) <= 1, say: (r) => `Last year: ${fmt(r.lastYear)}. You are nothing if not consistent.` },
    { id: 'audio', when: (r) => r.audiobooks >= Math.max(3, r.n / 3), say: (r) => `${fmt(r.audiobooks)} of them were audiobooks. Reading with your ears counts.` },
    { id: 'median', when: (r) => r.n > 5, say: (r) => `That's ${fmt(((r.n - 5) / 5) * 100)}% more than the typical American adult.` },
    { id: 'few', when: always, say: 'Small but mighty!' },
  ],

  /* 3 · Favourites */
  favouritesLine: [
    { id: 'none', when: (r) => r.n === 0, say: '' },
    { id: 'one', when: (r) => r.n === 1, say: (r) => `Your favorite book was ${r.favourites[0].shortTitle}. It beat a field of zero.` },
    { id: 'unrated-reviews', when: (r) => r.favouritesBy === 'reviews', say: 'No ratings, so here are the ones you wrote the most about.' },
    { id: 'unrated', when: (r) => r.favouritesBy === 'recent', say: "You didn't rate anything, so here's what you finished last." },
    { id: 'low', when: (r) => (r.favourites[0]?.rating ?? 5) <= 3, say: 'These were your favorites. "Favorites" is doing a lot of work here.' },
    { id: 'cuts', when: (r) => r.fives > 5, say: (r) => `You gave ${fmt(r.fives)} books five stars, so we made cuts. These made it.` },
    { id: 'shelved', when: (r) => r.favouritesShelved >= 2, say: (r) => `Some of your favorites. ${r.favouritesShelved === r.favourites.length ? 'All of them' : `${r.favouritesShelved} of them`} are on your faves shelf, too.` },
    { id: 'one-author', when: (r) => !!r.favouritesAuthor, say: (r) => `Some of your favorites. ${r.favouritesAuthor} shows up suspiciously often.` },
    { id: 'default', when: always, say: 'These were some of your favorites.' },
  ],

  /* 4 · Height */
  heightLine: [
    { id: 'zero', when: (r) => r.n === 0, say: 'Stacked up, that would be 0 centimeters tall.' },
    { id: 'estimated', when: (r) => r.pagesEstimated, say: (r) => `Stacked up, that would be about ${heightOf(r.heightCm).value} ${heightOf(r.heightCm).unit} tall.` },
    { id: 'default', when: always, say: (r) => `Stacked up, that would be ${heightOf(r.heightCm).value} ${heightOf(r.heightCm).unit} tall.` },
  ],
  heightAside: [
    { id: 'zero', when: (r) => r.n === 0, say: 'Not even a bookmark.' },
    { id: 'pancakes', when: (r) => r.heightCm < 15, say: 'A short stack.' },
    { id: 'corgi', when: (r) => r.heightCm < 60, say: 'About as tall as a corgi.' },
    { id: 'person', when: (r) => r.heightCm < 190, say: 'Roughly as tall as you.' },
    { id: 'giraffe', when: (r) => r.heightCm < 600, say: 'Taller than a giraffe.' },
    { id: 'building', when: (r) => r.heightCm < 9300, say: 'You read a building.' },
    { id: 'liberty', when: always, say: 'Taller than the Statue of Liberty.' },
  ],

  /* 6 · Average rating */
  ratingLine: [
    { id: 'zero', when: (r) => r.n === 0, say: 'On average, you rated these books… nothing. There were no books.' },
    { id: 'unrated', when: (r) => r.rated === 0, say: "On average, you gave these books… nothing. You don't rate. You just read." },
    { id: 'one', when: (r) => r.rated === 1, say: (r) => `You rated exactly one book, ${stars(r.avg)}. A small sample, but we'll allow it.` },
    { id: 'default', when: always, say: (r) => `On average, you gave these books ${avg(r)} stars.` },
  ],
  ratingAside: [
    { id: 'zero', when: (r) => r.n === 0, say: "Hard to rate books you didn't read." },
    { id: 'unrated', when: (r) => r.rated === 0, say: "You don't rate. You just read." },
    { id: 'all-five', when: (r) => r.allFive, say: 'Every single one got five. We love the enthusiasm.' },
    { id: 'ones', when: (r) => r.ones >= 2, say: (r) => `Plus ${pl(r.ones, 'one-star rating')}. We'll come back to those.` },
    { id: 'generous', when: (r) => r.avg >= 4.3, say: 'Great at picking books, or a total pushover.' },
    { id: 'good', when: (r) => r.avg >= 3.8, say: 'There were a few gems in there.' },
    { id: 'picky', when: (r) => r.avg >= 3, say: 'Very discerning. Some would say picky.' },
    { id: 'harsh', when: always, say: 'Your books would like to apologize.' },
  ],

  /* 7 · Authors */
  authorsLine: [
    { id: 'zero', when: (r) => r.n === 0, say: 'You read from zero authors. They miss you.' },
    { id: 'one-book', when: (r) => r.n === 1, say: "One book and one author. You're very committed." },
    { id: 'one-author', when: (r) => r.authors === 1, say: (r) => `${pl(r.n, 'book')}, and only one author.` },
    { id: 'default', when: always, say: (r) => `This year, you read from ${pl(r.authors, 'author')}…` },
  ],
  authorsAside: [
    { id: 'one-author', when: (r) => r.n > 1 && r.authors === 1, say: "We know exactly who you're thanking." },
    { id: 'no-repeats', when: (r) => r.n > 1 && !r.topAuthor, say: 'And not a single repeat. Commitment issues?' },
    { id: 'tie', when: (r) => r.topAuthorTies.length > 1, say: (r) => `…but ${r.topAuthorTies.length === 2 ? 'two' : 'a few'} of them were fighting for first place.` },
    { id: 'default', when: (r) => !!r.topAuthor, say: "…but you've got one to thank." },
    { id: 'none', when: always, say: '' },
  ],

  /* 8 · Top author */
  topAuthorLine: [
    { id: 'tie', when: (r) => r.topAuthorTies.length > 1, say: (r) => `${list(r.topAuthorTies)} tied at ${pl(r.topAuthor?.books.length ?? 0, 'book')} each. We refuse to choose.` },
    { id: 'default', when: (r) => !!r.topAuthor, say: (r) => `${r.topAuthor!.name} was your top author. You read ${pl(r.topAuthor!.books.length, 'book')} from them.` },
    { id: 'none', when: always, say: '' },
  ],
  /** Under the top author's name */
  topAuthorWas: [
    { id: 'tie', when: (r) => r.topAuthorTies.length > 1, say: 'tied for your top author this year.' },
    { id: 'default', when: always, say: 'was your top author this year.' },
  ],
  topAuthorAside: [
    { id: 'tie', when: (r) => r.topAuthorTies.length > 1, say: '' },
    { id: 'parasocial', when: (r) => r.n >= 4 && r.topAuthorShare >= 0.5, say: 'Parasocial much?' },
    { id: 'hate-read', when: (r) => r.topAuthorAvg > 0 && r.topAuthorAvg <= 3, say: (r) => `Averaging ${r.topAuthorAvg.toFixed(1)} stars. So why do you keep going back?` },
    { id: 'two', when: (r) => r.topAuthor?.books.length === 2, say: 'A whopping two books. Low bar, but they cleared it.' },
    { id: 'default', when: (r) => !!r.topAuthor, say: 'Superfan much?' },
    { id: 'none', when: always, say: '' },
  ],
  /** Sits over {quote}: whose words they are */
  quoteIntro: [
    { id: 'tie', when: (r) => r.topAuthorTies.length > 1, say: '' },
    {
      id: 'from-read',
      when: (r) => r.quote.kind === 'author' && !!r.quote.from && !!r.topAuthor?.books.some((b) => sameTitle(b.shortTitle, r.quote.from)),
      say: (r) => [`From ${r.quote.from}, in case it's been a while:`, `A line from ${r.quote.from}. You'll remember it:`],
    },
    { id: 'author', when: (r) => r.quote.kind === 'author', say: ['In their own words:', 'They put it better than we could:', 'A word from the author:'] },
    { id: 'review', when: (r) => r.quote.kind === 'review', say: ['You said it best:', 'In your own words:', 'Your review, not ours:'] },
    { id: 'none', when: always, say: '' },
  ],

  /* 9 · Take a guess */
  guessLine: [
    { id: 'default', when: always, say: 'Take a guess… what was your top genre this year?' },
  ],
  guessRight: [{ id: 'default', when: always, say: ['Correct. Obviously.', 'Correct. You know yourself.', 'Nailed it. No notes.'] }],
  guessClose: [{ id: 'default', when: always, say: 'Close. But your heart says otherwise.' }],
  guessWrong: [{ id: 'default', when: always, say: (r) => (r.guess?.some((c) => c.kind === 'wild' && /dog/i.test(c.label)) ? 'Wrong. And frankly, the dogs are fine.' : 'Wrong, which is honestly concerning.') }],
  guessSkip: [{ id: 'default', when: always, say: 'Coward. Fine.' }],

  /* 10 · Top genre */
  genreLine: [
    { id: 'default', when: (r) => !!r.topGenre, say: (r) => `Your top genre was ${r.topGenre}. It showed up in ${r.topGenreShare}% of your books.` },
    { id: 'none', when: always, say: '' },
  ],
  genreAside: [
    { id: 'phase', when: (r) => r.topGenreShare >= 50 && r.n >= 4, say: "We're not saying it's a phase, but…" },
    { id: 'romance', when: (r) => r.topGenre === 'Romance', say: "We love a little bit of yearning." },
    { id: 'fantasy', when: (r) => r.topGenre === 'Fantasy', say: 'You spent more time in other worlds than in this one.' },
    { id: 'mystery', when: (r) => r.topGenre === 'Mystery' || r.topGenre === 'Thriller' || r.topGenre === 'True Crime', say: 'You solved more murders this year than most detectives.' },
    { id: 'horror', when: (r) => r.topGenre === 'Horror' || r.topGenre === 'Paranormal', say: 'Do you sleep with the lights on?' },
    { id: 'scifi', when: (r) => r.topGenre === 'Science Fiction' || r.topGenre === 'Dystopian', say: 'You left the planet more than astronauts did.' },
    { id: 'literary', when: (r) => r.topGenre === 'Literary Fiction', say: 'You like books where nothing happens, beautifully.' },
    { id: 'classics', when: (r) => r.topGenre === 'Classics', say: 'Dead authors are your favorite authors.' },
    { id: 'ya', when: (r) => r.topGenre === 'Young Adult' || r.topGenre === 'Coming of Age', say: 'The teens are alright.' },
    { id: 'self-help', when: (r) => r.topGenre === 'Psychology', say: 'Are you okay? You seem to be working on yourself.' },
    { id: 'facts', when: (r) => ['History', 'Biography', 'Memoir', 'Science', 'Philosophy', 'Politics', 'Essays', 'Business'].includes(r.topGenre ?? ''), say: 'You read for fun. Fun facts, specifically.' },
    { id: 'graphic', when: (r) => r.topGenre === 'Graphic Novels', say: 'Pictures count. We checked.' },
    { id: 'poetry', when: (r) => r.topGenre === 'Poetry', say: 'Short lines, big feelings.' },
    { id: 'default', when: (r) => !!r.topGenre, say: 'A clear favorite.' },
    { id: 'none', when: always, say: '' },
  ],

  /* 11 · All genres */
  genresLine: [
    { id: 'none', when: (r) => r.n === 0, say: '' },
    { id: 'many', when: (r) => r.genres.length >= 8, say: (r) => `Here's how the rest stacked up. All ${fmt(r.genres.length)} of them. You contain multitudes.` },
    { id: 'default', when: (r) => r.genres.length >= 2, say: "Here's how the rest stacked up." },
    { id: 'one', when: always, say: 'There was no rest. Just that.' },
  ],

  /* 12 · Darker turn */
  darkerLine: [
    { id: 'zero', when: (r) => r.n === 0, say: "Now let's look at the parts of your reading year that were a bit… darker. (All of it, really.)" },
    { id: 'default', when: always, say: "That was fun. Now let's look into some of the parts of your reading year that were a bit… darker." },
  ],

  /* 13 · Want to read */
  pileLine: [
    { id: 'empty', when: (r) => r.pile === 0, say: 'Here lies your want-to-read pile. It is empty.' },
    { id: 'capped', when: (r) => r.pileCapped, say: (r) => `Here lies your want-to-read pile: ${fmt(r.pile!)}+ books. We stopped counting.` },
    { id: 'default', when: always, say: (r) => `Here lies your want-to-read pile: ${pl(r.pile ?? 0, 'book')}.` },
  ],
  pileAside: [
    { id: 'empty', when: (r) => r.pile === 0, say: "Either you have discipline, or you have no goals." },
    { id: 'capped', when: (r) => r.pileCapped, say: 'So should you.' },
    { id: 'tiny', when: (r) => (r.pile ?? 0) < 10, say: 'A tidy little grave. Well kept.' },
    { id: 'no-pace', when: (r) => r.pileDoneBy === null, say: "At your current pace, you'll finish it… never. Bold strategy." },
    { id: 'doable', when: (r) => r.pileDoneBy! <= r.year + 2, say: (r) => `At your pace, you'll clear it by ${r.pileDoneBy}. Honestly? Doable.` },
    { id: 'decade', when: (r) => r.pileDoneBy! <= r.year + 10, say: (r) => `At your pace, you'll finish in ${r.pileDoneBy}. Good luck.` },
    { id: 'heirs', when: always, say: (r) => `At your pace, you'll finish in ${r.pileDoneBy}. Your descendants will be thrilled.` },
  ],

  /** A few words after "you'll finish in {year}": short, and only when there's a year */
  pileQuip: [
    { id: 'none', when: (r) => !r.pile || r.pileDoneBy === null, say: '' },
    { id: 'soon', when: (r) => r.pileDoneBy! <= r.year + 1, say: "That's not too bad." },
    { id: 'doable', when: (r) => r.pileDoneBy! <= r.year + 3, say: 'Honestly? Doable.' },
    { id: 'decade', when: (r) => r.pileDoneBy! <= r.year + 10, say: 'Good luck.' },
    { id: 'heirs', when: always, say: 'Your descendants will be thrilled.' },
  ],

  /* 13b · Did not finish (the graveyard; not on the storyboard yet) */
  dnfLine: [
    { id: 'one', when: (r) => r.dnf === 1, say: (r) => `You abandoned one book${r.dnfThisYear ? ' this year' : ''}. It knows what it did.` },
    { id: 'default', when: (r) => (r.dnf ?? 0) > 1, say: (r) => `You abandoned ${pl(r.dnf!, 'book')}${r.dnfThisYear ? ' this year' : ', all time'}.` },
    { id: 'none', when: always, say: '' },
  ],
  dnfAside: [
    { id: 'many', when: (r) => (r.dnf ?? 0) >= 10, say: 'Life is short. You know it.' },
    { id: 'default', when: (r) => (r.dnf ?? 0) > 0, say: 'Rest in pieces.' },
    { id: 'none', when: always, say: '' },
  ],

  /* 14 · Hot take */
  hotTakeLine: [
    { id: 'legend', when: (r) => r.take.kind === 'villain' && r.take.moment.difference >= LEGENDARY_GAP, say: (r) => villainLine(r, 'This is the stuff of legends.') },
    { id: 'villain', when: (r) => r.take.kind === 'villain', say: (r) => villainLine(r, 'Bold.') },
    { id: 'soft', when: (r) => r.take.kind === 'soft', say: (r) => (r.take.kind === 'soft' ? `Now and then, you were kinder than the crowd. You gave ${r.take.moment.book.shortTitle} ${stars(r.take.moment.book.rating!)}, when everyone else gave it ${r.take.moment.community.toFixed(1)}.` : '') },
    { id: 'sheep', when: (r) => r.take.kind === 'sheep', say: 'We looked for a hot take. You agreed with everyone, about everything.' },
    { id: 'unrated', when: (r) => r.take.kind === 'unrated', say: "We looked for your hot takes, but you never rate anything." },
    { id: 'none', when: always, say: '' },
  ],
  hotTakeAside: [
    { id: 'quote', when: (r) => r.take.kind === 'villain' && !!r.take.quote, say: (r) => (r.take.kind === 'villain' ? `In your words: “${clip(r.take.quote, 140)}”` : '') },
    { id: 'villain', when: (r) => r.take.kind === 'villain', say: 'Somebody had to say it.' },
    { id: 'soft', when: (r) => r.take.kind === 'soft', say: 'A soft spot never hurt anyone.' },
    { id: 'sheep', when: (r) => r.take.kind === 'sheep', say: 'A lovely, well-read sheep.' },
    { id: 'unrated', when: (r) => r.take.kind === 'unrated', say: 'Smart. No evidence.' },
    { id: 'none', when: always, say: '' },
  ],

  /* 15–16 · Real role, drumroll */
  roleLine: [
    { id: 'no-dark', when: (r) => r.pile === null && !r.dnf && r.take.kind === 'none', say: "So. What's your real role in the story?" },
    { id: 'soft', when: (r) => r.take.kind !== 'villain', say: "Alright, enough darkness. What's your real role in the story?" },
    { id: 'default', when: always, say: "Alright, enough hot takes. What's your real role in the story?" },
  ],
  drumrollLine: [
    { id: 'zero', when: (r) => r.n === 0, say: 'Based on everything you read this year (so, nothing)…' },
    { id: 'default', when: always, say: 'Based on everything you read this year…' },
  ],

  /* 17 · Archetype subtitle: short and plain, no counts */
  archetypeLine: [
    { id: 'villain-callback', when: (r) => r.archetype.id === 'villain' && r.take.kind === 'villain', say: (r) => (r.take.kind === 'villain' ? `Still thinking about ${r.take.moment.book.shortTitle}.` : '') },
    { id: 'rebel-callback', when: (r) => r.archetype.id === 'rebel' && (r.take.kind === 'villain' || r.take.kind === 'soft'), say: 'Rarely agrees with the crowd.' },
    { id: 'sidekick-author', when: (r) => r.archetype.id === 'sidekick' && !!r.topAuthor, say: (r) => `Loyal to ${r.topAuthor!.name}.` },
    { id: 'main-backfill', when: (r) => r.archetype.id === 'main-character' && !!r.backfill, say: 'A big year for reading.' },
    { id: 'main', when: (r) => r.archetype.id === 'main-character', say: 'The plot revolves around you.' },
    { id: 'narrator', when: (r) => r.archetype.id === 'narrator', say: 'You always have something to say about what you read.' },
    { id: 'mentor', when: (r) => r.archetype.id === 'mentor', say: 'You actually read the classics.' },
    { id: 'romantic', when: (r) => r.archetype.id === 'hopeless-romantic', say: 'Here for the slow burn.' },
    { id: 'comic', when: (r) => r.archetype.id === 'comic-relief', say: 'Here for a good time.' },
    { id: 'adventurer', when: (r) => r.archetype.id === 'adventurer', say: 'You never read the same thing twice.' },
    { id: 'villain', when: (r) => r.archetype.id === 'villain', say: 'Hard to impress.' },
    { id: 'rebel', when: (r) => r.archetype.id === 'rebel', say: 'Rarely agrees with the crowd.' },
    { id: 'blank-zero', when: (r) => r.archetype.id === 'blank-page' && r.n === 0, say: 'Wait… why are you even here?' },
    { id: 'blank', when: (r) => r.archetype.id === 'blank-page', say: 'A fresh shelf for next year.' },
    { id: 'everyman-field', when: (r) => r.archetype.id === 'everyman' && r.n >= 3 && !r.topAuthor, say: 'A little of everything.' },
    { id: 'default', when: always, say: 'A little of everything.' },
  ],

  /* 18 · Summary */
  summaryLine: [
    { id: 'zero', when: (r) => r.n === 0, say: "That's your year. Next year's page is blank, and it's all yours." },
    { id: 'pile', when: (r) => (r.pile ?? 0) > 0, say: "That's your year. Go add three more books to a pile you won't read." },
    { id: 'default', when: always, say: "That's your year. Go find the next one." },
  ],
} satisfies Record<string, Rule[]>;

export type LineId = keyof typeof LINES;

function villainLine(r: Reader, tail: string) {
  if (r.take.kind !== 'villain') return '';
  const { book, community } = r.take.moment;
  return `There were times you diverged from the crowd. You gave ${book.shortTitle} ${stars(book.rating!)}, when everyone else gave it ${community.toFixed(1)}. ${tail}`;
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const dateOf = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });

/** One line for a reader: the first rule that holds, with its variant picked by the reader's seed. */
export function say(id: LineId, r: Reader): { text: string; rule: string } {
  const rules: Rule[] = LINES[id];
  for (const rule of rules) {
    if (!rule.when(r)) continue;
    const out = typeof rule.say === 'function' ? rule.say(r) : rule.say;
    const text = Array.isArray(out) ? out[Math.abs(r.seed) % out.length] : out;
    return { text, rule: rule.id };
  }
  return { text: '', rule: 'none' };
}
