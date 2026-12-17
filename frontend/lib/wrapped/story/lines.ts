import { LEGENDARY_GAP, MONTHS, type Reader } from './reader';

/**
 * The story's copy, as branch tables: each line is a list of rules, and the first rule
 * whose `when` holds for the reader says the line. Every table ends in a rule that always
 * holds, so every reader gets every line, even the ones whose beat is skipped.
 *
 * A rule can say a list of lines; the reader's seed picks one, so the same reader always
 * sees the same one. Copy is lowercase, in the storyboard's voice (docs/storyboard.md).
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
const month = (i: number | null) => (i === null ? '' : MONTHS[i]);
const avg = (r: Reader) => r.avg.toFixed(1);
const lower = (s: string) => s.toLowerCase();

/** Height in the unit that reads best: "38 cm", "4.2 m" */
export function heightOf(cm: number) {
  return cm >= 1000 ? { value: (cm / 100).toFixed(1).replace(/\.0$/, ''), unit: 'meters' } : { value: fmt(cm), unit: 'centimeters' };
}

/* --------------------------------------------------------------- tables -- */

export const LINES = {
  /* 1 · Intro */
  introLine: [
    { id: 'zero', when: (r) => r.n === 0, say: "you didn't finish a single book this year. bold. let's open up your 2026 wrapped anyway." },
    { id: 'backfill', when: (r) => !!r.backfill, say: (r) => `goodreads says you finished ${fmt(r.backfill!.count)} books on ${dateOf(r.backfill!.date)}. we've decided to believe you. let's open up your 2026 wrapped.` },
    { id: 'huge', when: (r) => r.n >= 100, say: "okay. we need to talk about how much you read this year. let's open up your 2026 wrapped." },
    { id: 'lots', when: (r) => r.n >= 20, say: "you read a lot this year. let's open up your 2026 wrapped." },
    { id: 'some', when: (r) => r.n >= 5, say: "you read some books this year. let's see what they say about you." },
    { id: 'few', when: always, say: "you read a small, carefully curated handful this year. let's make it count." },
  ],

  /* 2 · Number of books */
  booksLine: [
    { id: 'zero', when: (r) => r.n === 0, say: 'this year you finished… zero books.' },
    { id: 'one', when: (r) => r.n === 1, say: 'this year you finished one book. one. singular.' },
    { id: 'default', when: always, say: (r) => `this year you finished ${pl(r.n, 'book')}.` },
  ],
  booksAside: [
    { id: 'zero-undated', when: (r) => r.n === 0 && r.undated > 0, say: (r) => `(goodreads does have ${pl(r.undated, 'read book')} with no date, though. give them read dates and they'll count.)` },
    { id: 'zero-reading', when: (r) => r.n === 0 && r.currentlyReading.length > 0, say: (r) => `but you're in the middle of ${r.currentlyReading[0]}, so it counts emotionally.` },
    { id: 'zero-last-year', when: (r) => r.n === 0 && r.lastYear > 0, say: (r) => `last year it was ${fmt(r.lastYear)}. we're not mad. just disappointed.` },
    { id: 'zero', when: (r) => r.n === 0, say: 'a clean slate. very zen.' },
    { id: 'one', when: (r) => r.n === 1, say: 'we hope it was good.' },
    { id: 'daily', when: (r) => r.n >= 365, say: 'more than one a day. we have questions.' },
    { id: 'weekly', when: (r) => r.n >= 52, say: "that's more than one a week. do you sleep?" },
    { id: 'up', when: (r) => r.lastYear > 0 && r.n >= r.lastYear * 1.5, say: (r) => `up from ${fmt(r.lastYear)} last year. who hurt you? (in a good way.)` },
    { id: 'down', when: (r) => r.lastYear > 0 && r.n < r.lastYear * 0.75, say: (r) => `down from ${fmt(r.lastYear)} last year, but we're not counting. (we are.)` },
    { id: 'same', when: (r) => r.lastYear > 0 && Math.abs(r.n - r.lastYear) <= 1, say: (r) => `last year: ${fmt(r.lastYear)}. you are nothing if not consistent.` },
    { id: 'audio', when: (r) => r.audiobooks >= Math.max(3, r.n / 3), say: (r) => `${fmt(r.audiobooks)} of them were audiobooks. reading with your ears counts.` },
    { id: 'median', when: (r) => r.n > 5, say: (r) => `that's ${fmt(((r.n - 5) / 5) * 100)}% more than the typical american adult.` },
    { id: 'few', when: always, say: 'small but mighty, like a good novella.' },
  ],

  /* 3 · Favourites */
  favouritesLine: [
    { id: 'none', when: (r) => r.n === 0, say: '' },
    { id: 'one', when: (r) => r.n === 1, say: (r) => `your favorite book was ${r.favourites[0].shortTitle}. it beat a field of zero.` },
    { id: 'unrated-reviews', when: (r) => r.favouritesBy === 'reviews', say: "you didn't rate a single book. no paper trail. so these are the ones you wrote the most about." },
    { id: 'unrated', when: (r) => r.favouritesBy === 'recent', say: "you didn't rate a single book, so we can't tell what you loved. here's what you finished last." },
    { id: 'low', when: (r) => (r.favourites[0]?.rating ?? 5) <= 3, say: 'these were your favorites. "favorites" is doing a lot of work here.' },
    { id: 'cuts', when: (r) => r.fives > 5, say: (r) => `you gave ${fmt(r.fives)} books five stars, so we had to make cuts. these made the final five.` },
    { id: 'shelved', when: (r) => r.favouritesShelved >= 2, say: (r) => `these were some of your favorites. ${r.favouritesShelved === r.favourites.length ? 'all of them' : `${r.favouritesShelved} of them`} made it onto your faves shelf, so you clearly agree.` },
    { id: 'one-author', when: (r) => !!r.favouritesAuthor, say: (r) => `these were some of your favorites. ${r.favouritesAuthor} shows up a suspicious number of times.` },
    { id: 'default', when: always, say: 'these were some of your favorites.' },
  ],

  /* 4 · Height */
  heightLine: [
    { id: 'none', when: (r) => r.n === 0, say: '' },
    { id: 'estimated', when: (r) => r.pagesEstimated, say: (r) => `stacked up, that would be about ${heightOf(r.heightCm).value} ${heightOf(r.heightCm).unit} tall.` },
    { id: 'default', when: always, say: (r) => `stacked up, that would be ${heightOf(r.heightCm).value} ${heightOf(r.heightCm).unit} tall.` },
  ],
  heightAside: [
    { id: 'none', when: (r) => r.n === 0, say: '' },
    { id: 'pancakes', when: (r) => r.heightCm < 15, say: 'a short stack. rapunzel would need a step stool.' },
    { id: 'corgi', when: (r) => r.heightCm < 60, say: 'about as tall as a corgi. a very literary corgi.' },
    { id: 'person', when: (r) => r.heightCm < 190, say: 'roughly the height of a person. possibly you.' },
    { id: 'giraffe', when: (r) => r.heightCm < 600, say: 'taller than a giraffe. rapunzel could actually use this.' },
    { id: 'building', when: (r) => r.heightCm < 9300, say: "that's a building. you read a building." },
    { id: 'liberty', when: always, say: 'taller than the statue of liberty. please put some books down.' },
  ],

  /* 5 · Top month */
  monthLine: [
    { id: 'none', when: (r) => r.n === 0, say: '' },
    { id: 'robot', when: (r) => r.everyMonthSame, say: (r) => `exactly ${pl(r.busiestCount, 'book')} a month, every single month.` },
    { id: 'slow', when: (r) => r.busiestCount === 1, say: 'no month ever got more than one book out of you.' },
    { id: 'many-way-tie', when: (r) => r.busiestTies.length >= 4, say: (r) => `${[8, 11].includes(r.busiestTies.length) ? 'an' : 'a'} ${r.busiestTies.length}-way tie for your busiest month, at ${pl(r.busiestCount, 'book')} each.` },
    { id: 'tie', when: (r) => r.busiestTies.length > 1, say: (r) => `${list(r.busiestTies.map((i) => MONTHS[i]))} tied for your busiest month.` },
    { id: 'default', when: always, say: (r) => `your busiest month was ${month(r.busiest)}.` },
  ],
  monthAside: [
    { id: 'none', when: (r) => r.n === 0, say: '' },
    { id: 'backfill', when: (r) => !!r.backfill, say: (r) => `${fmt(r.backfill!.count)} of those on one day, which is either an import or a miracle.` },
    { id: 'robot', when: (r) => r.everyMonthSame, say: 'are you a robot? blink twice.' },
    { id: 'slow', when: (r) => r.busiestCount === 1, say: 'slow and steady. very tortoise.' },
    { id: 'one-month', when: (r) => r.activeMonths === 1, say: (r) => `every book this year was a ${month(r.busiest)} book. a seasonal reader.` },
    { id: 'december', when: (r) => r.busiest === 11 && r.busiestTies.length === 0, say: 'cramming for the reading challenge like it’s finals week.' },
    { id: 'resolution', when: (r) => r.busiest === 0 && !!r.quiet, say: (r) => `new year, new you. by ${month(r.quiet![0])}, old you was back.` },
    { id: 'binge', when: (r) => r.n >= 5 && r.busiestCount >= r.n * 0.4, say: (r) => `${pl(r.busiestCount, 'book')}. what happened? (we don't need to know.)` },
    { id: 'drought', when: (r) => !!r.quiet, say: (r) => `then ${month(r.quiet![0])} to ${month(r.quiet![1])}: nothing. we've all been there.` },
    { id: 'steady', when: (r) => r.activeMonths === 12, say: 'and not a single empty month. freakishly consistent.' },
    { id: 'default', when: always, say: (r) => `${pl(r.busiestCount, 'book')}. something happened, and we respect it.` },
  ],

  /* 6 · Average rating */
  ratingLine: [
    { id: 'none', when: (r) => r.n === 0, say: '' },
    { id: 'unrated', when: (r) => r.rated === 0, say: "on average, you gave these books… nothing. you don't rate. you just read." },
    { id: 'one', when: (r) => r.rated === 1, say: (r) => `you rated exactly one book, ${stars(r.avg)}. a small sample, but we'll allow it.` },
    { id: 'default', when: always, say: (r) => `on average, you gave these books ${avg(r)} stars.` },
  ],
  ratingAside: [
    { id: 'none', when: (r) => r.n === 0, say: '' },
    { id: 'unrated', when: (r) => r.rated === 0, say: 'mysterious. unknowable. a little suspicious.' },
    { id: 'all-five', when: (r) => r.allFive, say: "every single one got five stars. you're not a critic, you're a fan club." },
    { id: 'ones', when: (r) => r.ones >= 2, say: (r) => `you also handed out ${pl(r.ones, 'one-star rating')}. we'll come back to those.` },
    { id: 'generous', when: (r) => r.avg >= 4.3, say: 'great at picking books, or a total pushover.' },
    { id: 'good', when: (r) => r.avg >= 3.8, say: 'mostly bangers, a few duds.' },
    { id: 'picky', when: (r) => r.avg >= 3, say: 'discerning. some would say picky.' },
    { id: 'harsh', when: always, say: 'your books would like to apologize.' },
  ],

  /* 7 · Authors */
  authorsLine: [
    { id: 'zero', when: (r) => r.n === 0, say: 'you read from zero authors. they miss you.' },
    { id: 'one-book', when: (r) => r.n === 1, say: 'one book, one author. monogamous.' },
    { id: 'one-author', when: (r) => r.authors === 1, say: (r) => `${pl(r.n, 'book')}, and only one author.` },
    { id: 'default', when: always, say: (r) => `you read from ${pl(r.authors, 'author')}…` },
  ],
  authorsAside: [
    { id: 'one-author', when: (r) => r.n > 1 && r.authors === 1, say: "we know exactly who you're thanking." },
    { id: 'no-repeats', when: (r) => r.n > 1 && !r.topAuthor, say: 'and not a single repeat. commitment issues?' },
    { id: 'tie', when: (r) => r.topAuthorTies.length > 1, say: (r) => `…but ${r.topAuthorTies.length === 2 ? 'two' : 'a few'} of them were fighting for first place.` },
    { id: 'default', when: (r) => !!r.topAuthor, say: "…but you've got one to thank." },
    { id: 'none', when: always, say: '' },
  ],

  /* 8 · Top author */
  topAuthorLine: [
    { id: 'tie', when: (r) => r.topAuthorTies.length > 1, say: (r) => `${list(r.topAuthorTies)} tied at ${pl(r.topAuthor?.books.length ?? 0, 'book')} each. we refuse to choose.` },
    { id: 'default', when: (r) => !!r.topAuthor, say: (r) => `${r.topAuthor!.name} was your top author. you read ${pl(r.topAuthor!.books.length, 'book')} from them.` },
    { id: 'none', when: always, say: '' },
  ],
  topAuthorAside: [
    { id: 'tie', when: (r) => r.topAuthorTies.length > 1, say: '' },
    { id: 'parasocial', when: (r) => r.n >= 4 && r.topAuthorShare >= 0.5, say: "that's not a favorite author, that's a parasocial relationship." },
    { id: 'hate-read', when: (r) => r.topAuthorAvg > 0 && r.topAuthorAvg <= 3, say: (r) => `averaging ${r.topAuthorAvg.toFixed(1)} stars. so why do you keep going back?` },
    { id: 'two', when: (r) => r.topAuthor?.books.length === 2, say: 'a whopping two books. low bar, but they cleared it.' },
    { id: 'default', when: (r) => !!r.topAuthor, say: 'superfan much?' },
    { id: 'none', when: always, say: '' },
  ],

  /* 9 · Take a guess */
  guessLine: [
    { id: 'close', when: (r) => r.genreCloseRace, say: "take a guess… what was your top genre this year? (it's close, even for us.)" },
    { id: 'default', when: always, say: 'take a guess… what was your top genre this year?' },
  ],
  guessRight: [{ id: 'default', when: always, say: ['correct. obviously.', 'correct. you know yourself.', 'nailed it. no notes.'] }],
  guessClose: [{ id: 'default', when: always, say: 'close. but your heart says otherwise.' }],
  guessWrong: [{ id: 'default', when: always, say: (r) => (r.guess?.some((c) => c.kind === 'wild' && /dog/i.test(c.label)) ? 'wrong. and frankly, the dogs are fine.' : 'wrong, which is honestly concerning.') }],
  guessSkip: [{ id: 'default', when: always, say: 'coward. fine.' }],

  /* 10 · Top genre */
  genreLine: [
    { id: 'default', when: (r) => !!r.topGenre, say: (r) => `your top genre was ${lower(r.topGenre!)}. it showed up in ${r.topGenreShare}% of your books.` },
    { id: 'none', when: always, say: '' },
  ],
  genreAside: [
    { id: 'phase', when: (r) => r.topGenreShare >= 50 && r.n >= 4, say: "we're not saying it's a phase, but…" },
    { id: 'romance', when: (r) => r.topGenre === 'Romance', say: "who's your book boyfriend? don't answer." },
    { id: 'fantasy', when: (r) => r.topGenre === 'Fantasy', say: 'you spent more time in other worlds than in this one.' },
    { id: 'mystery', when: (r) => r.topGenre === 'Mystery' || r.topGenre === 'Thriller' || r.topGenre === 'True Crime', say: 'you solved more murders this year than most detectives.' },
    { id: 'horror', when: (r) => r.topGenre === 'Horror' || r.topGenre === 'Paranormal', say: 'do you sleep with the lights on?' },
    { id: 'scifi', when: (r) => r.topGenre === 'Science Fiction' || r.topGenre === 'Dystopian', say: 'you left the planet more than astronauts did.' },
    { id: 'literary', when: (r) => r.topGenre === 'Literary Fiction', say: 'you like books where nothing happens, beautifully.' },
    { id: 'classics', when: (r) => r.topGenre === 'Classics', say: 'dead authors are your favorite authors.' },
    { id: 'ya', when: (r) => r.topGenre === 'Young Adult' || r.topGenre === 'Coming of Age', say: 'the teens are alright.' },
    { id: 'self-help', when: (r) => r.topGenre === 'Psychology', say: 'are you okay? you seem to be working on yourself.' },
    { id: 'facts', when: (r) => ['History', 'Biography', 'Memoir', 'Science', 'Philosophy', 'Politics', 'Essays', 'Business'].includes(r.topGenre ?? ''), say: 'you read for fun. fun facts, specifically.' },
    { id: 'graphic', when: (r) => r.topGenre === 'Graphic Novels', say: 'pictures count. we checked.' },
    { id: 'poetry', when: (r) => r.topGenre === 'Poetry', say: 'short lines, big feelings.' },
    { id: 'default', when: (r) => !!r.topGenre, say: 'a clear favorite. others were invited.' },
    { id: 'none', when: always, say: '' },
  ],

  /* 11 · All genres */
  genresLine: [
    { id: 'none', when: (r) => r.n === 0, say: '' },
    { id: 'many', when: (r) => r.genres.length >= 8, say: (r) => `here's how the rest stacked up. all ${fmt(r.genres.length)} of them. you contain multitudes.` },
    { id: 'default', when: (r) => r.genres.length >= 2, say: "here's how the rest stacked up." },
    { id: 'one', when: always, say: 'there was no rest. just that.' },
  ],

  /* 12 · Darker turn */
  darkerLine: [
    { id: 'zero', when: (r) => r.n === 0, say: "now let's look at the parts of your reading year that were a bit… darker. (all of it, really.)" },
    { id: 'default', when: always, say: "that was fun. now let's look into some of the parts of your reading year that were a bit… darker." },
  ],

  /* 13 · Want to read */
  pileLine: [
    { id: 'empty', when: (r) => r.pile === 0, say: 'here lies your want-to-read pile. it is empty.' },
    { id: 'capped', when: (r) => r.pileCapped, say: (r) => `here lies your want-to-read pile: ${fmt(r.pile!)}+ books. we stopped counting.` },
    { id: 'default', when: always, say: (r) => `here lies your want-to-read pile: ${pl(r.pile ?? 0, 'book')}.` },
  ],
  pileAside: [
    { id: 'empty', when: (r) => r.pile === 0, say: "either you have discipline, or you haven't found booktok yet." },
    { id: 'capped', when: (r) => r.pileCapped, say: 'so should you.' },
    { id: 'tiny', when: (r) => (r.pile ?? 0) < 10, say: 'a tidy little grave. well kept.' },
    { id: 'no-pace', when: (r) => r.pileDoneBy === null, say: "at your current pace, you'll finish it… never. bold strategy." },
    { id: 'doable', when: (r) => r.pileDoneBy! <= r.year + 2, say: (r) => `at your pace, you'll clear it by ${r.pileDoneBy}. honestly? doable.` },
    { id: 'decade', when: (r) => r.pileDoneBy! <= r.year + 10, say: (r) => `at your pace, you'll finish in ${r.pileDoneBy}. assuming you stop adding to it. you won't.` },
    { id: 'heirs', when: always, say: (r) => `at your pace, you'll finish in ${r.pileDoneBy}. your descendants will be thrilled.` },
  ],

  /* 13b · Did not finish (the graveyard; not on the storyboard yet) */
  dnfLine: [
    { id: 'one', when: (r) => r.dnf === 1, say: (r) => `you abandoned one book${r.dnfThisYear ? ' this year' : ''}. it knows what it did.` },
    { id: 'default', when: (r) => (r.dnf ?? 0) > 1, say: (r) => `you abandoned ${pl(r.dnf!, 'book')}${r.dnfThisYear ? ' this year' : ', all time'}.` },
    { id: 'none', when: always, say: '' },
  ],
  dnfAside: [
    { id: 'many', when: (r) => (r.dnf ?? 0) >= 10, say: 'life is short. you know it.' },
    { id: 'default', when: (r) => (r.dnf ?? 0) > 0, say: 'rest in pieces.' },
    { id: 'none', when: always, say: '' },
  ],

  /* 14 · Hot take */
  hotTakeLine: [
    { id: 'legend', when: (r) => r.take.kind === 'villain' && r.take.moment.difference >= LEGENDARY_GAP, say: (r) => villainLine(r, 'this is the stuff of legends.') },
    { id: 'villain', when: (r) => r.take.kind === 'villain', say: (r) => villainLine(r, 'villain behavior.') },
    { id: 'soft', when: (r) => r.take.kind === 'soft', say: (r) => (r.take.kind === 'soft' ? `no villain arc here. you gave ${r.take.moment.book.shortTitle} ${stars(r.take.moment.book.rating!)}, when everyone else gave it ${r.take.moment.community.toFixed(1)}.` : '') },
    { id: 'sheep', when: (r) => r.take.kind === 'sheep', say: 'we looked for a hot take. you agreed with everyone, about everything.' },
    { id: 'unrated', when: (r) => r.take.kind === 'unrated', say: "we looked for your hot takes, but you never rate anything." },
    { id: 'none', when: always, say: '' },
  ],
  hotTakeAside: [
    { id: 'quote', when: (r) => r.take.kind === 'villain' && !!r.take.quote, say: (r) => (r.take.kind === 'villain' ? `in your words: “${clip(r.take.quote, 140)}” call it your villain origin story.` : '') },
    { id: 'villain', when: (r) => r.take.kind === 'villain', say: "it's okay, call it your villain origin story." },
    { id: 'soft', when: (r) => r.take.kind === 'soft', say: 'less villain, more henchman with a heart of gold.' },
    { id: 'sheep', when: (r) => r.take.kind === 'sheep', say: 'a lovely, well-read sheep.' },
    { id: 'unrated', when: (r) => r.take.kind === 'unrated', say: 'smart. no evidence.' },
    { id: 'none', when: always, say: '' },
  ],

  /* 15–16 · Real role, drumroll */
  roleLine: [
    { id: 'no-dark', when: (r) => r.pile === null && !r.dnf && r.take.kind === 'none', say: "so. what's your real role in the story?" },
    { id: 'soft', when: (r) => r.take.kind !== 'villain', say: "alright, enough darkness. what's your real role in the story?" },
    { id: 'default', when: always, say: "alright, that's enough villainry. what's your real role in the story?" },
  ],
  drumrollLine: [
    { id: 'zero', when: (r) => r.n === 0, say: 'based on everything you read this year (so, nothing)…' },
    { id: 'default', when: always, say: 'based on everything you read this year…' },
  ],

  /* 17 · Archetype subtitle: a callback to something earlier in the story */
  archetypeLine: [
    { id: 'villain-callback', when: (r) => r.archetype.id === 'villain' && r.take.kind === 'villain', say: (r) => (r.take.kind === 'villain' ? `${r.take.moment.book.shortTitle} knows what you did.` : '') },
    { id: 'rebel-callback', when: (r) => r.archetype.id === 'rebel' && (r.take.kind === 'villain' || r.take.kind === 'soft'), say: 'everyone else read the same books. you read different ones, somehow.' },
    { id: 'sidekick-author', when: (r) => r.archetype.id === 'sidekick' && !!r.topAuthor, say: (r) => `${r.topAuthor!.name} should be paying you.` },
    { id: 'main-backfill', when: (r) => r.archetype.id === 'main-character' && !!r.backfill, say: 'one very productive afternoon will do that.' },
    { id: 'main', when: (r) => r.archetype.id === 'main-character', say: (r) => `${pl(r.n, 'book')}. the plot revolves around you, and frankly, fair.` },
    { id: 'narrator', when: (r) => r.archetype.id === 'narrator', say: (r) => `${pl(r.stats.reviewCount, 'review')}, ${pl(r.stats.reviewWords, 'word')}. you didn't just read the story, you told it.` },
    { id: 'mentor', when: (r) => r.archetype.id === 'mentor', say: 'you read the old stuff so the rest of us can pretend we did.' },
    { id: 'romantic', when: (r) => r.archetype.id === 'hopeless-romantic', say: 'you believe in love. specifically, in chapter 34.' },
    { id: 'comic', when: (r) => r.archetype.id === 'comic-relief', say: 'short books, good times. no notes.' },
    { id: 'adventurer', when: (r) => r.archetype.id === 'adventurer', say: (r) => `${pl(r.genres.length, 'genre')}, ${pl(r.authors, 'author')}. you never take the same road twice.` },
    { id: 'villain', when: (r) => r.archetype.id === 'villain', say: (r) => `a ${avg(r)}-star average. every story needs one.` },
    { id: 'rebel', when: (r) => r.archetype.id === 'rebel', say: 'you and the crowd did not see eye to eye.' },
    { id: 'blank', when: (r) => r.archetype.id === 'blank-page', say: (r) => ((r.pile ?? 0) > 0 ? `${pl(r.pile!, 'book')} waiting, and the story hasn't started. 2027 is your prologue.` : "the story hasn't started yet. 2027 is your prologue.") },
    { id: 'everyman-field', when: (r) => r.archetype.id === 'everyman' && r.n >= 3 && !r.topAuthor, say: 'a little of everything, and nobody twice.' },
    { id: 'default', when: always, say: 'a little of everything, nothing to extremes. every story needs you.' },
  ],

  /* 18 · Summary */
  summaryLine: [
    { id: 'zero', when: (r) => r.n === 0, say: "that's your year. next year's page is blank, and it's all yours." },
    { id: 'pile', when: (r) => (r.pile ?? 0) > 0, say: "that's your year. go add three more books to a pile you won't read." },
    { id: 'default', when: always, say: "that's your year. go find the next one." },
  ],
} satisfies Record<string, Rule[]>;

export type LineId = keyof typeof LINES;

function villainLine(r: Reader, tail: string) {
  if (r.take.kind !== 'villain') return '';
  const { book, community } = r.take.moment;
  return `you were a bit of a supervillain at times. you gave ${book.shortTitle} ${stars(book.rating!)}, when everyone else gave it ${community.toFixed(1)}. ${tail}`;
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const dateOf = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' }).toLowerCase();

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
