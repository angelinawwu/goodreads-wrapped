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
    { id: 'zero-undated', when: (r) => r.n === 0 && r.undated > 0, say: (r) => `(Goodreads does have ${pl(r.undated, 'read book')} with no date, though. Give them read dates and they'll count.)` },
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
    { id: 'unrated-reviews', when: (r) => r.favouritesBy === 'reviews', say: "You didn't rate a single book. So these are the ones you wrote the most about." },
    { id: 'unrated', when: (r) => r.favouritesBy === 'recent', say: "You didn't rate a single book, so we can't tell what you loved. Here's what you finished last." },
    { id: 'low', when: (r) => (r.favourites[0]?.rating ?? 5) <= 3, say: 'These were your favorites. "Favorites" is doing a lot of work here.' },
    { id: 'cuts', when: (r) => r.fives > 5, say: (r) => `You gave ${fmt(r.fives)} books five stars, so we had to make cuts. These made the final five.` },
    { id: 'shelved', when: (r) => r.favouritesShelved >= 2, say: (r) => `These were some of your favorites. ${r.favouritesShelved === r.favourites.length ? 'All of them' : `${r.favouritesShelved} of them`} made it onto your faves shelf, so you clearly agree.` },
    { id: 'one-author', when: (r) => !!r.favouritesAuthor, say: (r) => `These were some of your favorites. ${r.favouritesAuthor} shows up a suspicious number of times.` },
    { id: 'default', when: always, say: 'These were some of your favorites.' },
  ],

  /* 4 · Height */
  heightLine: [
    { id: 'none', when: (r) => r.n === 0, say: '' },
    { id: 'estimated', when: (r) => r.pagesEstimated, say: (r) => `Stacked up, that would be about ${heightOf(r.heightCm).value} ${heightOf(r.heightCm).unit} tall.` },
    { id: 'default', when: always, say: (r) => `Stacked up, that would be ${heightOf(r.heightCm).value} ${heightOf(r.heightCm).unit} tall.` },
  ],
  heightAside: [
    { id: 'none', when: (r) => r.n === 0, say: '' },
    { id: 'pancakes', when: (r) => r.heightCm < 15, say: 'A short stack. Rapunzel would need a step stool.' },
    { id: 'corgi', when: (r) => r.heightCm < 60, say: 'About as tall as a corgi. A very literary corgi.' },
    { id: 'person', when: (r) => r.heightCm < 190, say: 'Roughly the height of a person. Possibly you.' },
    { id: 'giraffe', when: (r) => r.heightCm < 600, say: 'Taller than a giraffe. Rapunzel could actually use this.' },
    { id: 'building', when: (r) => r.heightCm < 9300, say: "That's a building. You read a building." },
    { id: 'liberty', when: always, say: 'Taller than the Statue of Liberty. Please put some books down.' },
  ],

  /* 6 · Average rating */
  ratingLine: [
    { id: 'none', when: (r) => r.n === 0, say: '' },
    { id: 'unrated', when: (r) => r.rated === 0, say: "On average, you gave these books… nothing. You don't rate. You just read." },
    { id: 'one', when: (r) => r.rated === 1, say: (r) => `You rated exactly one book, ${stars(r.avg)}. A small sample, but we'll allow it.` },
    { id: 'default', when: always, say: (r) => `On average, you gave these books ${avg(r)} stars.` },
  ],
  ratingAside: [
    { id: 'none', when: (r) => r.n === 0, say: '' },
    { id: 'unrated', when: (r) => r.rated === 0, say: 'Mysterious. Unknowable. A little suspicious.' },
    { id: 'all-five', when: (r) => r.allFive, say: "Every single one got five stars. We appreciate the enthusiasm." },
    { id: 'ones', when: (r) => r.ones >= 2, say: (r) => `You also handed out ${pl(r.ones, 'one-star rating')}. We'll come back to those.` },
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
    { id: 'default', when: always, say: (r) => `You read from ${pl(r.authors, 'author')}…` },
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
    { id: 'close', when: (r) => r.genreCloseRace, say: "Take a guess… what was your top genre this year? (Hint: it was a close race.)" },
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
    { id: 'decade', when: (r) => r.pileDoneBy! <= r.year + 10, say: (r) => `At your pace, you'll finish in ${r.pileDoneBy}. Assuming you stop adding to it (you won't).` },
    { id: 'heirs', when: always, say: (r) => `At your pace, you'll finish in ${r.pileDoneBy}. Your descendants will be thrilled.` },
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
    { id: 'villain', when: (r) => r.take.kind === 'villain', say: (r) => villainLine(r, 'Villain behavior.') },
    { id: 'soft', when: (r) => r.take.kind === 'soft', say: (r) => (r.take.kind === 'soft' ? `No villain arc here. You gave ${r.take.moment.book.shortTitle} ${stars(r.take.moment.book.rating!)}, when everyone else gave it ${r.take.moment.community.toFixed(1)}.` : '') },
    { id: 'sheep', when: (r) => r.take.kind === 'sheep', say: 'We looked for a hot take. You agreed with everyone, about everything.' },
    { id: 'unrated', when: (r) => r.take.kind === 'unrated', say: "We looked for your hot takes, but you never rate anything." },
    { id: 'none', when: always, say: '' },
  ],
  hotTakeAside: [
    { id: 'quote', when: (r) => r.take.kind === 'villain' && !!r.take.quote, say: (r) => (r.take.kind === 'villain' ? `In your words: “${clip(r.take.quote, 140)}” Call it your villain origin story.` : '') },
    { id: 'villain', when: (r) => r.take.kind === 'villain', say: "It's okay, call it your villain origin story." },
    { id: 'soft', when: (r) => r.take.kind === 'soft', say: 'Less villain, more henchman with a heart of gold.' },
    { id: 'sheep', when: (r) => r.take.kind === 'sheep', say: 'A lovely, well-read sheep.' },
    { id: 'unrated', when: (r) => r.take.kind === 'unrated', say: 'Smart. No evidence.' },
    { id: 'none', when: always, say: '' },
  ],

  /* 15–16 · Real role, drumroll */
  roleLine: [
    { id: 'no-dark', when: (r) => r.pile === null && !r.dnf && r.take.kind === 'none', say: "So. What's your real role in the story?" },
    { id: 'soft', when: (r) => r.take.kind !== 'villain', say: "Alright, enough darkness. What's your real role in the story?" },
    { id: 'default', when: always, say: "Alright, that's enough villainry. What's your real role in the story?" },
  ],
  drumrollLine: [
    { id: 'zero', when: (r) => r.n === 0, say: 'Based on everything you read this year (so, nothing)…' },
    { id: 'default', when: always, say: 'Based on everything you read this year…' },
  ],

  /* 17 · Archetype subtitle: a callback to something earlier in the story */
  archetypeLine: [
    { id: 'villain-callback', when: (r) => r.archetype.id === 'villain' && r.take.kind === 'villain', say: (r) => (r.take.kind === 'villain' ? `${r.take.moment.book.shortTitle} knows what you did.` : '') },
    { id: 'rebel-callback', when: (r) => r.archetype.id === 'rebel' && (r.take.kind === 'villain' || r.take.kind === 'soft'), say: 'Everyone else read the same books. You read different ones, somehow.' },
    { id: 'sidekick-author', when: (r) => r.archetype.id === 'sidekick' && !!r.topAuthor, say: (r) => `${r.topAuthor!.name} should be paying you.` },
    { id: 'main-backfill', when: (r) => r.archetype.id === 'main-character' && !!r.backfill, say: 'One very productive afternoon will do that.' },
    { id: 'main', when: (r) => r.archetype.id === 'main-character', say: (r) => `${pl(r.n, 'book')}. The plot revolves around you, and frankly, fair.` },
    { id: 'narrator', when: (r) => r.archetype.id === 'narrator', say: (r) => `${pl(r.stats.reviewCount, 'review')}, ${pl(r.stats.reviewWords, 'word')}. You didn't just read the story, you told it.` },
    { id: 'mentor', when: (r) => r.archetype.id === 'mentor', say: 'You read the old stuff so the rest of us can pretend we did.' },
    { id: 'romantic', when: (r) => r.archetype.id === 'hopeless-romantic', say: 'You believe in love. Specifically, in chapter 34.' },
    { id: 'comic', when: (r) => r.archetype.id === 'comic-relief', say: 'Short books, good times. No notes.' },
    { id: 'adventurer', when: (r) => r.archetype.id === 'adventurer', say: (r) => `${pl(r.genres.length, 'genre')}, ${pl(r.authors, 'author')}. You never take the same road twice.` },
    { id: 'villain', when: (r) => r.archetype.id === 'villain', say: (r) => `A ${avg(r)}-star average. Every story needs one.` },
    { id: 'rebel', when: (r) => r.archetype.id === 'rebel', say: 'You and the crowd did not see eye to eye.' },
    { id: 'blank', when: (r) => r.archetype.id === 'blank-page', say: (r) => ((r.pile ?? 0) > 0 ? `${pl(r.pile!, 'book')} waiting, and the story hasn't started. 2027 is your prologue.` : "The story hasn't started yet. 2027 is your prologue.") },
    { id: 'everyman-field', when: (r) => r.archetype.id === 'everyman' && r.n >= 3 && !r.topAuthor, say: 'A little of everything, and nobody twice.' },
    { id: 'default', when: always, say: 'A little of everything, nothing to extremes. Every story needs you.' },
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
  return `You were a bit of a supervillain at times. You gave ${book.shortTitle} ${stars(book.rating!)}, when everyone else gave it ${community.toFixed(1)}. ${tail}`;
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
