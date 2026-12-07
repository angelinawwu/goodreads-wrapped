import type { WrappedBook, WrappedStats } from '../types';

/**
 * Everything the 2026 story says, worked out once from the stats: the numbers on
 * each slide, the caption tier that matches them (docs/script.md), the quiz's four
 * choices and the reader's title. Pure, so the copy can be checked without a browser.
 */

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty'];

/** "Nine" up to twenty, digits after, the way the narrator would write it. */
export const spell = (n: number) => WORDS[n] ?? n.toLocaleString('en-US');

/** Pew's typical American adult reads five books a year. */
const MEDIAN_BOOKS = 5;
/** A page is about a tenth of a millimetre thick. */
const CM_PER_PAGE = 0.01;
/** Funny wrong answers for the quiz; one is picked per reader. */
const WILDCARDS = ['Tax law', 'Cookbooks', 'Sports memoirs', 'Victorian poetry', 'Bird guides', 'Car manuals', 'Self-help for dogs', 'Train timetables'];

export type QuizChoice = { label: string; kind: 'top' | 'close' | 'wild' };

export type Facts = ReturnType<typeof factsFor>;

/** A repeatable pick from a list, so a reader sees the same wildcard every time. */
const pickFrom = <T>(list: T[], seed: number) => list[Math.abs(seed) % list.length];

const day = (iso: string) => Date.parse(`${iso}T12:00:00Z`);

/** The most books finished inside any 7-day window, and when. */
function bingeOf(books: WrappedBook[]) {
  const dates = books.map((b) => b.dateRead!).sort();
  let best = { count: 0, from: '', to: '' };
  for (let i = 0, j = 0; j < dates.length; j++) {
    while (day(dates[j]) - day(dates[i]) > 6 * 86_400_000) i++;
    if (j - i + 1 > best.count) best = { count: j - i + 1, from: dates[i], to: dates[j] };
  }
  return best;
}

/** The weekday a reader finishes most on, when it's a real habit (30%+ of 8+ books). */
function weekdayOf(books: WrappedBook[]) {
  if (books.length < 8) return null;
  const counts = Array<number>(7).fill(0);
  books.forEach((b) => counts[new Date(day(b.dateRead!)).getUTCDay()]++);
  const top = counts.indexOf(Math.max(...counts));
  return counts[top] / books.length >= 0.3 ? WEEKDAYS[top] : null;
}

/** Mean distance between the reader's stars and Goodreads' average, over 5+ books. */
function crowdGapOf(books: WrappedBook[]) {
  const both = books.filter((b) => b.rating !== null && b.avgRating);
  if (both.length < 5) return null;
  return both.reduce((s, b) => s + Math.abs(b.rating! - b.avgRating!), 0) / both.length;
}

/** Two or more months in a row with nothing finished, the longest such run. */
function quietOf(months: number[]) {
  let best: [number, number] | null = null;
  for (let i = 0; i < 12; i++) {
    if (months[i]) continue;
    let j = i;
    while (j + 1 < 12 && !months[j + 1]) j++;
    if (j - i >= 1 && (!best || j - i > best[1] - best[0])) best = [i, j];
    i = j;
  }
  return best;
}

const TITLE_GENRE: [RegExp, string][] = [
  [/^Fantasy$/, 'fantasy'],
  [/^Literary Fiction$/, 'literary fiction'],
  [/^Classics$/, 'classics'],
  [/^(Mystery|Thriller|True Crime)$/, 'whodunit'],
  [/^Horror$/, 'horror'],
  [/^(Memoir|Biography)$/, 'memoir'],
  [/^(Science|History|Essays|Philosophy|Politics|Psychology|Nature)$/, 'nonfiction'],
  [/^Science Fiction$/, 'sci-fi'],
  [/^Young Adult$/, 'YA'],
  [/^Graphic Novels$/, 'graphic novel'],
];

function titleGenre(genres: WrappedStats['genres']) {
  const names = genres.slice(0, 3).map((g) => g.name);
  const top = names[0];
  if (!top) return null;
  // Romance and fantasy together read as one genre
  if ((top === 'Romance' && names.includes('Fantasy')) || (top === 'Fantasy' && names[1] === 'Romance')) return 'romantasy';
  return TITLE_GENRE.find(([re]) => re.test(top))?.[1] ?? top.toLowerCase();
}

export function factsFor(stats: WrappedStats) {
  const { books, year } = stats;
  const n = books.length;
  const seed = books.reduce((s, b) => s + b.title.length, n);

  // Books read
  const booksLine =
    n > MEDIAN_BOOKS
      ? `That's ${Math.round(((n - MEDIAN_BOOKS) / MEDIAN_BOOKS) * 100).toLocaleString('en-US')}% more than\nthe median American adult.`
      : n < 6
        ? 'Small but mighty,\nlike a good novella.'
        : 'Very civilized.';

  // Pages, stacked
  const cm = stats.pages * CM_PER_PAGE;
  const height = cm >= 1000 ? { value: (cm / 100).toFixed(1).replace(/\.0$/, ''), unit: 'meters tall.' } : { value: String(Math.max(1, Math.round(cm))), unit: 'centimeters tall.' };

  // Months
  const busiest = stats.busiestMonth;
  const busiestCount = busiest === null ? 0 : stats.months[busiest];
  const quiet = quietOf(stats.months);
  const monthsLine =
    busiest === null
      ? ''
      : stats.months.every(Boolean)
        ? `${spell(busiestCount)} ${busiestCount === 1 ? 'book' : 'books'}, and not a single\nempty month. Freakishly consistent.`
        : `${spell(busiestCount)} ${busiestCount === 1 ? 'book' : 'books'}. Something happened,\nand we respect it.`;

  // Ratings
  const avg = stats.averageRating;
  const half5 = stats.ratedCount >= 2 && stats.ratingCounts[4] / stats.ratedCount >= 0.5;
  const ratingsLine = half5
    ? 'Half got five stars.\nThe bar is on the floor.'
    : avg >= 4.3
      ? 'Great at picking books,\nor a total pushover.'
      : avg >= 3.8
        ? 'Mostly bangers, a few duds.'
        : avg >= 3
          ? 'Discerning. Some would say picky.'
          : 'Rough year. Your books\nwould like to apologize.';

  // Genres
  const top = stats.genres[0] ?? null;
  const share = top ? Math.round(top.share * 100) : 0;
  const genreLine = !top ? '' : share >= 50 ? "We're not saying it's a phase, but…" : share >= 30 ? 'A clear favorite.\nOthers were invited.' : `Spread across ${stats.genreCount} genres.\nYou contain multitudes.`;

  // The quiz: the real answer, the next two, and one wildcard nobody reads, in a shuffled order
  const strong = stats.genres.filter((g) => g.count >= 2);
  const quiz: QuizChoice[] | null =
    strong.length >= 2
      ? (() => {
          const taken = new Set(stats.genres.map((g) => g.name.toLowerCase()));
          const wild = WILDCARDS.filter((w) => !taken.has(w.toLowerCase()));
          const choices: QuizChoice[] = [
            { label: stats.genres[0].name, kind: 'top' },
            { label: stats.genres[1].name, kind: 'close' },
            stats.genres[2] ? { label: stats.genres[2].name, kind: 'close' } : { label: pickFrom(wild, seed + 3), kind: 'wild' },
            { label: pickFrom(wild, seed), kind: 'wild' },
          ];
          // Rotate so the right answer isn't always on the first tag
          const turn = seed % 4;
          return [...choices.slice(turn), ...choices.slice(0, turn)];
        })()
      : null;

  // The pile
  const pile = stats.toRead ?? 0;
  const finishYear = n && pile ? year + Math.ceil(pile / n) : null;
  const pileLine = finishYear === null ? '' : finishYear <= year + 2 ? 'Honestly? Doable.' : finishYear <= year + 10 ? 'Assuming you stop adding\nto it. You won’t.' : 'Your descendants\nwill be thrilled.';

  // Quirks
  const binge = bingeOf(books);
  const weekday = weekdayOf(books);
  const gap = crowdGapOf(books);
  const busiestShare = n >= 5 && busiest !== null ? busiestCount / n : 0;

  // The title: [attitude] [genre] [habit], each from a real stat
  const attitude =
    gap !== null && gap >= 0.8
      ? 'contrarian'
      : stats.ratedCount >= 2 && avg >= 4.3
        ? 'easily delighted'
        : stats.ratedCount >= 2 && avg < 3.3
          ? 'picky little'
          : busiestShare >= 0.4
            ? 'seasonal'
            : weekday
              ? `${weekday.toLowerCase()}-night`
              : 'chronically online';
  const genre = titleGenre(stats.genres);
  const habit =
    binge.count >= 6
      ? 'binger'
      : stats.averagePages >= 450
        ? 'doorstop enjoyer'
        : stats.averagePages > 0 && stats.averagePages < 220
          ? 'novella sprinter'
          : finishYear !== null && pile >= 20 && finishYear > year + 10
            ? 'hoarder'
            : stats.rereads.length >= 2
              ? 'comfort re-reader'
              : top?.name === 'Classics'
                ? 'goblin'
                : 'era';
  const title = [attitude, genre, habit].filter(Boolean).join(' ');

  // The one quirk worth repeating, on the title card and the summary
  const bingeMonth = binge.from ? MONTHS[Number(binge.from.slice(5, 7)) - 1] : '';
  const quirk =
    binge.count >= 4
      ? { short: `${binge.count} books in one week`, why: `a ${binge.count}-book week in ${bingeMonth}` }
      : weekday
        ? { short: `Finishes on ${weekday}s`, why: `a soft spot for ${weekday}s` }
        : finishYear !== null && pile >= 20
          ? { short: `Pile done by ${finishYear}`, why: `a pile due back in ${finishYear}` }
          : stats.averagePages
            ? { short: `${stats.averagePages} pages a book`, why: `${stats.averagePages} pages a book` }
            : { short: `${n} books`, why: `${n} books` };
  const why = top ? `(${share}% ${top.name.toLowerCase()} and ${quirk.why}, mostly.)` : `(${quirk.why}, mostly.)`;

  return {
    year,
    n,
    booksLine,
    pages: stats.pages,
    height,
    busiest,
    busiestName: busiest === null ? '' : MONTHS[busiest],
    monthsLine,
    quiet,
    avg,
    ratingsLine,
    top,
    share,
    genreLine,
    quiz,
    pile,
    finishYear,
    pileLine,
    binge,
    weekday,
    gap,
    title,
    why,
    quirk,
  };
}

export const quizResponse = (kind: QuizChoice['kind'] | 'skip') =>
  ({
    top: 'Correct. Obviously.',
    close: 'Close. But your heart\nsays otherwise.',
    wild: 'Wrong, which is\nhonestly concerning.',
    skip: 'Coward. Fine.',
  })[kind];

export const hotTakeResponse = (lower: boolean) => (lower ? 'You know exactly what you did.' : 'Lower. Much lower.\nDid you forget?');
