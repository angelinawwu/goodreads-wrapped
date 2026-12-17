import type { Mark, Screen } from '@/components/cutout/model';
import { markSize } from '@/components/cutout/geometry';
import type { WrappedBook, WrappedStats } from '../types';
import { factsFor, hotTakeResponse, quizResponse, type Facts } from './facts';

/**
 * Turns the Studio's 2026 screens (designs/story-2026.json) into this reader's
 * story: each beat is one slide, its screen with the reader's numbers and copy
 * set into the marks the designs name, and, for the four questions, a second
 * screen for once they've answered. Only marks change: sizes, places and paper
 * stay as drawn in the Studio, except where the data is the drawing (ribbon
 * lengths, how many stars are cut, which ribbons are left hanging).
 *
 * Text is measured with the Studio's own fonts (markSize), so call this after
 * the fonts have loaded and setFontRoot has pointed at them.
 */

export type Answers = {
  /** Index of the ribbon picked, or skipped */
  quiz?: number | 'skip';
  hot?: 'higher' | 'lower';
  /** Which of the two bookplates was picked */
  boty?: 0 | 1;
  seal?: boolean;
};

export type Wait = 'quiz' | 'hot' | 'boty' | 'seal';

export type Beat = {
  id: string;
  /** Set on a slide that waits for an answer before the story moves on */
  wait?: Wait;
  /** The screen to show for the answers so far */
  screen: (answers: Answers) => Screen;
  /** How long the slide plays before moving on by itself; 0 waits for a tap */
  seconds: (answers: Answers) => number;
};

/* ---------------------------------------------------------------- marks -- */

const sheetIn = (screen: Screen, id: string) => screen.sheets.find((s) => s.id === id);
const markIn = (screen: Screen, id: string): Mark | undefined => screen.sheets.flatMap((s) => s.marks).find((m) => m.id === id);

/** A deep copy to edit, so the templates are never touched. */
const copy = (screen: Screen, id = screen.id): Screen => ({ ...structuredClone(screen), id });

function setText(screen: Screen, id: string, text: string) {
  const m = markIn(screen, id);
  if (!m) return null;
  m.text = text;
  m.spans = undefined;
  return m;
}

/** Sets one line and shrinks it until it's no wider than maxW. */
function fit(screen: Screen, id: string, text: string, maxW: number) {
  const m = setText(screen, id, text);
  if (!m) return;
  const w = markSize(m).w;
  if (w > maxW) m.size = Math.max(m.size * 0.4, Math.floor((m.size * maxW) / w));
}

/** Breaks text into lines no wider than maxW; if it takes more than `lines`, sets it smaller and tries again. */
function wrap(screen: Screen, id: string, text: string, maxW: number, lines: number) {
  const m = setText(screen, id, text);
  if (!m) return;
  const width = (t: string) => markSize({ ...m, text: t }).w;
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const greedy = (limit: number) => {
    const out: string[] = [];
    for (const word of words) {
      const line = out.length ? `${out[out.length - 1]} ${word}` : word;
      if (out.length && width(line) <= limit) out[out.length - 1] = line;
      else out.push(word);
    }
    return out;
  };
  for (let tries = 0; tries < 8; tries++) {
    const out = greedy(maxW);
    if (out.length <= lines && Math.max(...out.map(width)) <= maxW) {
      // Balance the lines: the narrowest measure that still takes no more lines, so no word is left alone
      let lo = 0;
      let hi = maxW;
      for (let i = 0; i < 12 && out.length > 1; i++) {
        const mid = (lo + hi) / 2;
        if (greedy(mid).length <= out.length) hi = mid;
        else lo = mid;
      }
      m.text = (out.length > 1 ? greedy(hi) : out).join('\n');
      return;
    }
    m.size = Math.floor(m.size * 0.9);
  }
  m.text = words.join(' ');
}

/** A book's short title, without the edition notes some Goodreads titles carry ("… Publisher: Vintage"). */
const named = (b: WrappedBook) => b.shortTitle.replace(/\s+Publisher\b.*$/i, '').trim() || b.title;
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const fmt = (n: number) => n.toLocaleString('en-US');
const stamp = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: '2-digit', timeZone: 'UTC' }).toUpperCase();
const stars = (rating: number | null) => '★'.repeat(Math.max(1, Math.round(rating ?? 0)));

/**
 * The screen after an answer: only `keep` stays on the table, carried over where
 * it lay, and everything else leaves the way it was drawn to.
 */
function settle(screen: Screen, id: string, keep: string[]): Screen {
  const next = copy(screen, id);
  next.sheets = next.sheets
    .filter((s) => keep.includes(s.id))
    .map((s) => ({ ...s, motion: { ...s.motion, enter: 'stay' as const } }));
  return next;
}

/* --------------------------------------------------------------- slides -- */

type Ctx = { stats: WrappedStats; facts: Facts; t: (id: string) => Screen };

function hook({ t }: Ctx) {
  return t('gw26-hook');
}

function books({ t, facts }: Ctx) {
  const s = copy(t('gw26-books'));
  fit(s, 'g26-mgjds6ec', fmt(facts.n), 760);
  setText(s, 'g26-mh8qcgwc', facts.n === 1 ? 'BOOK READ IN 2026' : 'BOOKS READ IN 2026');
  setText(s, 'g26-ml99ykkz', facts.booksLine);
  return s;
}

function pages({ t, facts }: Ctx) {
  const s = copy(t('gw26-pages'));
  fit(s, 'g26-matf66nx', facts.height.value, 900);
  setText(s, 'g26-m1xglg57', facts.height.unit);
  return s;
}

function months({ t, facts, stats }: Ctx) {
  const s = copy(t('gw26-months'));
  fit(s, 'g26-months-name', facts.busiestName, 940);
  setText(s, 'g26-months-line', facts.monthsLine);
  // Each ribbon hangs as long as its month was busy; an empty month is just a tab
  const max = Math.max(1, ...stats.months);
  stats.months.forEach((count, i) => {
    const ribbon = sheetIn(s, `g26-months-ribbon-${i}`);
    const letter = markIn(s, `g26-months-letter-${i}`);
    if (!ribbon) return;
    ribbon.h = Math.round(64 + (820 - 64) * (count / max));
    ribbon.y = ribbon.h / 2 - 8;
    if (letter) letter.y = ribbon.h / 2 - 52;
  });
  return s;
}

function ratings({ t, facts }: Ctx) {
  const s = copy(t('gw26-ratings'));
  setText(s, 'g26-ratings-number', facts.avg.toFixed(1));
  setText(s, 'g26-ratings-line', facts.ratingsLine);
  // As many stars cut through the sky as the average rounds to; the rest only pressed in
  const lit = Math.round(facts.avg);
  for (let i = 0; i < 5; i++) {
    const star = markIn(s, `g26-ratings-star-${i}`);
    if (star) star.mode = i < lit ? 'cut' : 'deboss';
  }
  return s;
}

function authors({ t, stats }: Ctx) {
  const s = copy(t('gw26-authors'));
  fit(s, 'g26-mtd9bajy', fmt(stats.authorCount), 860);
  setText(s, 'g26-mkmq9yhn', stats.authorCount === 1 ? 'author.' : 'authors.');
  setText(s, 'g26-m80j47gm', stats.topAuthor ? 'One stood out to us.' : 'Not a single repeat.\nYou play the field.');
  return s;
}

function topAuthor({ t, stats }: Ctx) {
  const s = copy(t('gw26-topauthor'));
  const top = stats.topAuthor!;
  wrap(s, 'g26-topauthor-name', top.name, 580, 2);
  setText(s, 'g26-topauthor-count', String(top.books.length));
  const titles = top.books.slice(0, 4).map((b) => clip(named(b), 30));
  if (top.books.length > 4) titles[3] = `and ${top.books.length - 3} more`;
  setText(s, 'g26-topauthor-titles', titles.join('\n'));
  return s;
}

/** How far a picked ribbon is tugged down, in design px. */
const TUG = 120;

/**
 * The quiz's ribbons. Once answered, the picked one is tugged down and the right one stays;
 * the rest are drawn back up. The right one is renamed so it carries into the genre slide.
 */
function quiz({ t, facts }: Ctx) {
  const base = copy(t('gw26-quiz'));
  const choices = facts.quiz!;
  // A ribbon is 180 wide; its label sits inside the notch-free part
  choices.forEach((c, i) => wrap(base, `g26-quiz-label-${i}`, c.label, 150, 3));
  const right = choices.findIndex((c) => c.kind === 'top');
  return {
    base,
    right,
    answered(answer: number | 'skip') {
      const keep = ['g26-quiz-ground', 'g26-quiz-note', `g26-quiz-ribbon-${right}`];
      if (answer !== 'skip') keep.push(`g26-quiz-ribbon-${answer}`);
      const s = settle(base, 'gw26-quiz-answered', keep);
      setText(s, 'g26-quiz-question', quizResponse(answer === 'skip' ? 'skip' : choices[answer].kind));
      if (answer !== 'skip') sheetIn(s, `g26-quiz-ribbon-${answer}`)!.y += TUG;
      // The answer's ribbon carries on to the next slide, where it's hung up close
      sheetIn(s, `g26-quiz-ribbon-${right}`)!.name = 'Ribbon top';
      return s;
    },
  };
}

function genre({ t, facts, stats }: Ctx, fromQuiz: { color: string } | null) {
  const s = copy(t('gw26-genre'));
  const top = facts.top!;
  wrap(s, 'g26-genre-name', top.name, 300, 3);
  setText(s, 'g26-genre-share', `took up ${facts.share}% of your year.`);
  setText(s, 'g26-genre-line', facts.genreLine);
  setText(s, 'g26-genre-rows', genreRows(stats));
  const ribbon = sheetIn(s, 'g26-genre-ribbon')!;
  // Same paper as the ribbon that was the answer, carried in from the quiz;
  // with nothing to carry it's let down from the top instead of appearing in place
  if (fromQuiz) ribbon.color = fromQuiz.color;
  else ribbon.motion = { ...ribbon.motion, enter: 'top' };
  return s;
}

function genreRows(stats: WrappedStats) {
  const rows = stats.genres.slice(0, 3).map((g, i) => `${i + 1}  ${clip(g.name.toUpperCase(), 16).padEnd(17)} ${String(g.count).padStart(3)}`);
  return rows.join('\n');
}

/** The first finish dates of the year, stamped down the card's date column. */
function stampDates(s: Screen, ids: string[], books: WrappedBook[]) {
  ids.forEach((id, i) => setText(s, id, books[i] ? stamp(books[i].dateRead!) : ''));
}

const PILE_DATES = ['g26-mgd1j60g', 'g26-m4llezoy', 'g26-mfqsinb9', 'g26-mr0yrv4u', 'g26-m1y97cwc', 'g26-m2in42il', 'g26-mu6nzq81', 'g26-mwdyw9a5', 'g26-mrskfs7g', 'g26-mrm03alw', 'g26-mdxf6fvc'];
const PILEYEAR_DATES = ['g26-mn185kqd', 'g26-mobxun9s', 'g26-me7yvqqp', 'g26-m5a17syz', 'g26-msnf27fk', 'g26-mv14bcvw', 'g26-m0xosn8h', 'g26-mxxrrg07', 'g26-mxa8d7fv', 'g26-m7tyzvby', 'g26-mnda6ahf'];
const DUE_DATES = ['g26-mb3lxgta', 'g26-msawfue8', 'g26-mxhpq3f3', 'g26-m2xz77h3', 'g26-mqq69erf', 'g26-m55vh8r6', 'g26-mj6vkl3i', 'g26-mlma02ng', 'g26-mhuz295b', 'g26-motdsrp9', 'g26-m6tkngl3'];

function pile({ t, facts, stats }: Ctx) {
  const s = copy(t('gw26-pile'));
  fit(s, 'g26-mla9zvu5', fmt(facts.pile), 340);
  stampDates(s, PILE_DATES, stats.books);
  return s;
}

function pileYear({ t, facts, stats }: Ctx) {
  const s = copy(t('gw26-pileyear'));
  fit(s, 'g26-med4pllk', fmt(facts.pile), 320);
  fit(s, 'g26-m9eacsfh', String(facts.finishYear), 330);
  // The due-date card counts years, not books
  setText(s, 'g26-maimhbzk', '');
  stampDates(s, PILEYEAR_DATES, stats.books);
  stampDates(s, DUE_DATES, stats.books);
  setText(s, 'g26-mkrs4u4h', facts.pileLine);
  return s;
}

function hotTake({ t, stats }: Ctx) {
  const take = stats.hotTake!;
  const ticket = (s: Screen, width: number) => {
    wrap(s, 'g26-hottake-title', named(take.book), width, 2);
    fit(s, 'g26-hottake-author', take.book.author.toUpperCase(), width);
  };
  const base = copy(t('gw26-hottake'));
  ticket(base, 640);
  return {
    base,
    answered(answer: 'higher' | 'lower') {
      const s = copy(t('gw26-hottake-reveal'));
      ticket(s, 580);
      setText(s, 'g26-hottake-response', hotTakeResponse(answer === 'lower'));
      setText(s, 'g26-hottake-them', take.community.toFixed(2));
      setText(s, 'g26-hottake-you', String(take.book.rating));
      // In their own words, when the review is about this book
      const review = stats.harshestReview?.book.id === take.book.id ? stats.harshestReview.excerpt : '';
      if (review) wrap(s, 'g26-hottake-quote', `“${clip(review, 120)}”`, 760, 3);
      else setText(s, 'g26-hottake-quote', '');
      return s;
    },
  };
}

function plate(s: Screen, i: number, book: WrappedBook, width: number) {
  setText(s, `g26-boty-plate-stars-${i}`, stars(book.rating));
  wrap(s, `g26-boty-plate-title-${i}`, clip(named(book), 60), width, 4);
  // Mono caps run wide; keep them clear of the plate's frame
  wrap(s, `g26-boty-plate-author-${i}`, book.author.toUpperCase(), width * 0.86, 2);
}

function bookOfTheYear({ t, stats }: Ctx) {
  const [a, b] = stats.topBooks;
  const base = copy(t('gw26-boty'));
  plate(base, 0, a, 330);
  if (b) plate(base, 1, b, 330);
  return {
    base,
    single: !b,
    answered(pick: 0 | 1) {
      const s = copy(t('gw26-boty-picked'));
      const winner = pick === 1 && b ? b : a;
      plate(s, 0, winner, 440);
      // The plate picked is the one carried to the middle
      sheetIn(s, 'g26-boty-plate-0')!.name = `Plate ${pick + 1}`;
      if (!b) {
        setText(s, 'g26-boty-verdict-line', 'No contest.');
        setText(s, 'g26-boty-verdict-aside', '');
        // Alone, it rises in instead of being carried
        sheetIn(s, 'g26-boty-plate-0')!.motion = { enter: 'bottom', exit: 'top' };
        const ground = sheetIn(s, 'g26-boty-ground')!;
        ground.motion = {};
      }
      return s;
    },
  };
}

function titleCard({ t, facts }: Ctx) {
  // The card is on both steps, closed doors over it first, so it's filled in on both
  const fill = (s: Screen) => {
    // Archetypes carry their own article: "you are The Villain"
    setText(s, 'g26-title-you', 'you are');
    wrap(s, 'g26-title-name', facts.title, 700, 3);
    wrap(s, 'g26-title-why', facts.why, 700, 2);
    return s;
  };
  return { base: fill(copy(t('gw26-title'))), open: fill(copy(t('gw26-title-open'))) };
}

function summary({ t, facts, stats }: Ctx, winner: WrappedBook | null, forImage = false) {
  const s = copy(t('gw26-summary'), forImage ? 'gw26-summary-image' : 'gw26-summary');
  wrap(s, 'g26-summary-title', facts.title, 720, 2);
  const values = [
    fmt(facts.n),
    stats.pages ? fmt(stats.pages) : '—',
    facts.top?.name ?? '—',
    winner ? clip(named(winner), 40) : '—',
    facts.quirk.short,
  ];
  values.forEach((v, i) => fit(s, `g26-summary-value-${i}`, v, 700));
  // The closing line is for the screen, not the saved image
  setText(s, 'g26-summary-close', forImage ? '' : stats.toRead ? "That's your year. Go add three more books\nto a pile you won't read." : "That's your year.\nGo find the next one.");
  return s;
}

/* ---------------------------------------------------------------- beats -- */

const SECONDS = 7;

export function beatsFor(stats: WrappedStats, templates: Screen[]) {
  const byId = new Map(templates.map((s) => [s.id, s]));
  const t = (id: string) => {
    const s = byId.get(id);
    if (!s) throw new Error(`The 2026 take has no screen ${id}`);
    return s;
  };
  const facts = factsFor(stats);
  const ctx: Ctx = { stats, facts, t };
  const beats: Beat[] = [];
  const still = (id: string, screen: Screen, seconds = SECONDS) => beats.push({ id, screen: () => screen, seconds: () => seconds });

  still('hook', hook(ctx), 5);
  still('books', books(ctx), 6);
  if (stats.pages > 0) still('pages', pages(ctx), 6);
  if (facts.n >= 3 && facts.busiest !== null) still('months', months(ctx));
  if (stats.ratedCount >= 2) still('ratings', ratings(ctx));
  if (facts.n >= 1) still('authors', authors(ctx), 6);
  if (stats.topAuthor) still('topauthor', topAuthor(ctx));

  let carried: { color: string } | null = null;
  if (facts.quiz && facts.top) {
    const q = quiz(ctx);
    const answered = new Map<number | 'skip', Screen>();
    const after = (a: number | 'skip') => answered.get(a) ?? answered.set(a, q.answered(a)).get(a)!;
    carried = { color: sheetIn(q.base, `g26-quiz-ribbon-${q.right}`)!.color };
    beats.push({
      id: 'quiz',
      wait: 'quiz',
      screen: (a) => (a.quiz === undefined ? q.base : after(a.quiz)),
      seconds: (a) => (a.quiz === undefined ? 0 : 2.4),
    });
  }
  if (facts.top) still('genre', genre(ctx, carried), 8);

  if (facts.pile >= 20 && facts.finishYear) {
    still('pile', pile(ctx), 6);
    still('pileyear', pileYear(ctx));
  }

  if (stats.hotTake) {
    const h = hotTake(ctx);
    const answered = { higher: h.answered('higher'), lower: h.answered('lower') };
    beats.push({
      id: 'hottake',
      wait: 'hot',
      screen: (a) => (a.hot ? answered[a.hot] : h.base),
      seconds: (a) => (a.hot ? 8 : 0),
    });
  }

  let winner = (a: Answers): WrappedBook | null => stats.topBooks[a.boty ?? 0] ?? null;
  if (stats.topBooks.length) {
    const b = bookOfTheYear(ctx);
    const picked = [b.answered(0), b.answered(1)];
    if (b.single) {
      still('boty', picked[0], 6);
      winner = () => stats.topBooks[0];
    } else {
      beats.push({
        id: 'boty',
        wait: 'boty',
        screen: (a) => (a.boty === undefined ? b.base : picked[a.boty]),
        seconds: (a) => (a.boty === undefined ? 0 : 4),
      });
    }
  }

  const title = titleCard(ctx);
  beats.push({
    id: 'title',
    wait: 'seal',
    screen: (a) => (a.seal ? title.open : title.base),
    seconds: (a) => (a.seal ? 7 : 0),
  });

  const summaries = new Map<number, Screen>();
  const summaryFor = (a: Answers) => {
    const key = a.boty ?? 0;
    return summaries.get(key) ?? summaries.set(key, summary(ctx, winner(a))).get(key)!;
  };
  beats.push({ id: 'summary', screen: summaryFor, seconds: () => 0 });

  return { beats, facts, imageFor: (a: Answers) => summary(ctx, winner(a), true) };
}
