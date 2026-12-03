'use client';

import type { CSSProperties, ReactNode } from 'react';
import Shelf from '@/components/Shelf';
import { inkForGenre, inkVar, type Surface } from '@/lib/wrapped/inks';
import type { WrappedStats } from '@/lib/wrapped/types';
import Recap from './Recap';
import {
  AuthorPhoto,
  BookTitle,
  Cover,
  Counter,
  MONTHS,
  RatingGap,
  Rise,
  displaySize,
  duration,
  monthYear,
  plural,
} from './parts';

export interface SlideDef {
  id: string;
  surface: Surface;
  /** How long the slide stays up before advancing; Infinity waits for the reader */
  ms: number;
  when?: (s: WrappedStats) => boolean;
  Component: (props: { stats: WrappedStats }) => ReactNode;
}

/** Leaves room at the top for the progress bar and controls. */
function Frame({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`absolute inset-0 flex flex-col px-[7cqw] pt-[17cqw] pb-[9cqw] ${className}`}>{children}</div>;
}

const fmt = (n: number) => n.toLocaleString('en-US');
const formatRating = (r: number) => (Number.isInteger(r) ? String(r) : r.toFixed(1));

function daysElapsed(year: number) {
  const now = new Date();
  const start = Date.UTC(year, 0, 1);
  const end = year < now.getFullYear() ? Date.UTC(year + 1, 0, 1) : Date.UTC(year, now.getMonth(), now.getDate() + 1);
  return Math.max(1, Math.round((end - start) / 86_400_000));
}

/** The longest gap of empty months between the first and last active ones. */
function quietStretch(months: number[]): [number, number] | null {
  const first = months.findIndex((m) => m > 0);
  const last = months.length - 1 - [...months].reverse().findIndex((m) => m > 0);
  let best: [number, number] | null = null;
  let start = -1;
  for (let i = first; i <= last; i++) {
    if (months[i] === 0 && start < 0) start = i;
    if (months[i] > 0 && start >= 0) {
      if (!best || i - start > best[1] - best[0] + 1) best = [start, i - 1];
      start = -1;
    }
  }
  return best && best[1] - best[0] >= 1 ? best : null;
}

/* ------------------------------------------------------------------------- */

function Opening({ stats }: { stats: WrappedStats }) {
  return (
    <Frame>
      <Rise i={0} className="t-small font-bold">
        Goodreads Wrapped
      </Rise>
      <Rise i={1} as="h2" className="t-display misregister mt-[5cqw] -ml-[1cqw]" style={displaySize(String(stats.year))}>
        {stats.year}
      </Rise>
      <Rise i={2} as="p" className="t-headline mt-[5cqw]">
        Your year in books.
      </Rise>
      <Shelf books={stats.books} dropWithin={1500} dropDelay={700} className="mt-auto h-[40%]" />
      <Rise i={3} delay={1900} as="p" className="t-small mt-[4cqw] opacity-75">
        Tap to keep going, or hold to pause.
      </Rise>
    </Frame>
  );
}

function BooksRead({ stats }: { stats: WrappedStats }) {
  const perDay = Math.round(stats.pages / daysElapsed(stats.year));
  return (
    <Frame>
      <Rise i={0} as="h2" className="t-headline">
        You finished
      </Rise>
      <div className="mt-auto">
        <Rise i={1} className="t-display misregister -ml-[1.5cqw]" style={displaySize(fmt(stats.books.length))}>
          <Counter value={stats.books.length} />
        </Rise>
        <Rise i={2} as="p" className="t-headline mt-[3cqw]">
          {stats.books.length === 1 ? 'book' : 'books'} in {stats.year}.
        </Rise>
        {stats.pages > 0 && (
          <Rise i={3} as="p" className="t-body mt-[6cqw] max-w-[28ch]">
            That&apos;s {plural(stats.pages, 'page')}
            {perDay >= 1 ? `, or about ${perDay} a day` : ''}.
          </Rise>
        )}
      </div>
    </Frame>
  );
}

function Months({ stats }: { stats: WrappedStats }) {
  const busiest = stats.busiestMonth!;
  const max = Math.max(...stats.months);
  const quiet = quietStretch(stats.months);
  return (
    <Frame>
      <Rise i={0} as="h2" className="t-headline">
        {MONTHS[busiest]} was your busiest month.
      </Rise>
      <Rise i={1} as="p" className="t-body mt-[4cqw] max-w-[30ch]">
        You finished {plural(stats.months[busiest], 'book')} in {MONTHS[busiest]}.
        {quiet &&
          (quiet[0] === quiet[1]
            ? ` ${MONTHS[quiet[0]]} was quiet.`
            : ` Things went quiet from ${MONTHS[quiet[0]]} to ${MONTHS[quiet[1]]}.`)}
      </Rise>

      <div className="mt-auto grid h-[44%] grid-cols-12 gap-[1.8cqw]" role="img" aria-label="Books finished per month">
        {stats.months.map((count, i) => (
          <div key={i} className="relative h-full">
            <div
              className="grow-y absolute inset-x-0 bottom-0 rounded-t-[0.8cqw]"
              style={
                {
                  height: count ? `${(count / max) * 88}%` : '0.6cqw',
                  background: i === busiest ? 'var(--accent)' : 'currentColor',
                  opacity: count ? 1 : 0.3,
                  '--i': i,
                } as CSSProperties
              }
            />
            {count > 0 && (
              <span
                className="rise t-small absolute inset-x-0 text-center font-bold"
                style={{ bottom: `calc(${(count / max) * 88}% + 1cqw)`, '--delay': '900ms', '--i': i / 4 } as CSSProperties}
              >
                {count}
              </span>
            )}
          </div>
        ))}
      </div>
      <div className="t-small mt-[2cqw] grid grid-cols-12 gap-[1.8cqw] text-center opacity-70" aria-hidden>
        {MONTHS.map((m) => (
          <span key={m}>{m[0]}</span>
        ))}
      </div>
    </Frame>
  );
}

function Length({ stats }: { stats: WrappedStats }) {
  const long = stats.longest!;
  const short = stats.shortest!;
  // True to scale, except a 15-page novella would vanish; its label still tells the truth
  const ratio = Math.max(0.22, short.pages! / long.pages!);
  return (
    <Frame>
      <Rise i={0} as="h2" className="t-headline">
        Your longest book ran {long.pages!.toLocaleString('en-US')} pages.
      </Rise>
      <Rise i={1} as="p" className="t-body mt-[4cqw]">
        On average, your books were {stats.averagePages.toLocaleString('en-US')} pages long.
      </Rise>

      <div className="mt-auto flex items-end gap-[6cqw]">
        {[
          { book: long, scale: 1, label: 'Longest' },
          { book: short, scale: ratio, label: 'Shortest' },
        ].map(({ book, scale, label }, i) => (
          <Rise key={label} i={2 + i} className="flex w-[42%] flex-col justify-end">
            <div className="flex items-end" style={{ height: '62cqw' }}>
              <Cover book={book} className="w-auto" style={{ height: `${scale * 100}%` }} />
            </div>
            <p className="t-small mt-[3cqw]">
              <b className="block text-[5.4cqw] font-extrabold tracking-[-0.02em]">{book.pages!.toLocaleString('en-US')} pages</b>
              {label}: <BookTitle book={book} />
            </p>
          </Rise>
        ))}
      </div>
    </Frame>
  );
}

function ratingLine(stats: WrappedStats) {
  const avg = stats.averageRating;
  const ranked = stats.ratingCounts.map((count, i) => ({ stars: i + 1, count })).sort((a, b) => b.count - a.count);
  if (avg >= 4.3) return "Generous. You know how to pick them, or you're very kind.";
  if (avg >= 3.8) return 'Mostly good reads, with the odd miss.';
  if (avg >= 3) {
    const [a, b] = ranked.slice(0, 2).map((r) => r.stars).sort();
    return ranked[1].count > 0 ? `Mostly ${a}s and ${b}s. A tough crowd.` : `Mostly ${ranked[0].stars}s. Hard to impress.`;
  }
  return `A rough year for your books. Here's to a kinder ${stats.year + 1}.`;
}

function Ratings({ stats }: { stats: WrappedStats }) {
  const max = Math.max(...stats.ratingCounts);
  return (
    <Frame>
      <Rise i={0} as="h2" className="t-headline">
        On average, you gave your books
      </Rise>
      <Rise i={1} className="t-display misregister mt-[6cqw] -ml-[1.5cqw]" style={displaySize(stats.averageRating.toFixed(1))}>
        <Counter value={Math.round(stats.averageRating * 10) / 10} decimals={1} />
      </Rise>
      <Rise i={2} as="p" className="t-headline mt-[3cqw]">
        stars.
      </Rise>

      <div className="mt-auto">
        <Rise i={3} as="p" className="t-body mb-[6cqw] max-w-[30ch]">
          {ratingLine(stats)}
        </Rise>
        <div className="grid gap-[2.2cqw]" role="img" aria-label="How many books got each star rating">
          {[4, 3, 2, 1, 0].map((i) => {
            const count = stats.ratingCounts[i];
            return (
              <div key={i} className="t-small grid grid-cols-[13cqw_1fr_7cqw] items-center gap-[3cqw]">
                <span className="font-semibold">{i + 1} {i === 0 ? 'star' : 'stars'}</span>
                <div className="h-[4.2cqw]">
                  <div
                    className="grow-x h-full rounded-r-[0.8cqw]"
                    style={
                      {
                        width: count ? `${(count / max) * 100}%` : '0.8cqw',
                        background: count === max ? 'var(--accent)' : 'currentColor',
                        opacity: count ? 1 : 0.35,
                        '--i': 4 - i,
                        '--delay': '600ms',
                      } as CSSProperties
                    }
                  />
                </div>
                <span className="text-right font-bold tabular-nums">{count}</span>
              </div>
            );
          })}
        </div>
      </div>
    </Frame>
  );
}

function TopBooks({ stats }: { stats: WrappedStats }) {
  const [first, ...rest] = stats.topBooks;
  return (
    <Frame>
      <Rise i={0} as="h2" className="t-headline">
        Your top {stats.topBooks.length === 5 ? 'five' : stats.topBooks.length === 4 ? 'four' : 'three'}.
      </Rise>

      <Rise i={1} className="mt-[7cqw] flex items-end gap-[5cqw]">
        <Cover book={first} className="w-[46%] shrink-0" />
        <div className="min-w-0 pb-[1cqw]">
          <span className="t-display-sm misregister block">1</span>
          <BookTitle book={first} className="mt-[3cqw] block text-[6.6cqw] leading-[1.08]" />
          <p className="t-small mt-[2cqw]">
            {first.author}. You gave it {formatRating(first.rating!)} {first.rating === 1 ? 'star' : 'stars'}.
          </p>
        </div>
      </Rise>

      <div className="mt-auto grid grid-cols-4 gap-[3.5cqw]">
        {rest.map((book, i) => (
          <Rise key={book.id} i={2 + i * 0.6} className="min-w-0">
            <Cover book={book} className="w-full" />
            <p className="t-small mt-[2cqw]">
              <b className="mr-[1.2cqw] font-extrabold">{i + 2}</b>
              <BookTitle book={book} className="[overflow-wrap:anywhere]" />
            </p>
          </Rise>
        ))}
      </div>
    </Frame>
  );
}

function Authors({ stats }: { stats: WrappedStats }) {
  const top = stats.topAuthor;
  return (
    <Frame>
      <Rise i={0} as="h2" className="t-headline">
        You read
      </Rise>
      <Rise i={1} className="t-display misregister mt-[5cqw] -ml-[1.5cqw]" style={displaySize(fmt(stats.authorCount))}>
        <Counter value={stats.authorCount} />
      </Rise>
      <Rise i={2} as="p" className="t-headline mt-[3cqw]">
        {stats.authorCount === 1 ? 'author.' : 'different authors.'}
      </Rise>

      <div className="mt-auto">
        {top ? (
          <Rise i={3} className="flex items-end gap-[5cqw]">
            <div className="w-[34%] shrink-0 overflow-hidden rounded-[1.5cqw] bg-pink">
              <AuthorPhoto name={top.name} authorKey={top.key} className="aspect-[4/5] w-full" />
            </div>
            <div className="min-w-0">
              <p className="t-body">
                <b className="font-bold">{top.name}</b> was your most-read author, with {plural(top.books.length, 'book')}:
              </p>
              <ul className="t-small mt-[2.5cqw] grid gap-[1cqw]">
                {top.books.slice(0, 4).map((b) => (
                  <li key={b.id}>
                    <BookTitle book={b} />
                  </li>
                ))}
                {top.books.length > 4 && <li>and {plural(top.books.length - 4, 'more', 'more')}</li>}
              </ul>
            </div>
          </Rise>
        ) : (
          <Rise i={3} as="p" className="t-body max-w-[28ch]">
            No repeats: every book was by someone new.
          </Rise>
        )}
      </div>
    </Frame>
  );
}

function Genres({ stats }: { stats: WrappedStats }) {
  const top = stats.genres.slice(0, 5);
  const lead = top[0];
  return (
    <Frame>
      <Rise i={0} as="h2" className="t-headline">
        {lead.count > 1
          ? `${lead.name} made up ${lead.count} of your ${stats.books.length} books.`
          : `You read across ${plural(stats.genreCount, 'genre')}.`}
      </Rise>
      <Rise i={1} as="p" className="t-body mt-[4cqw]">
        {plural(stats.genreCount, 'genre')} in all. Each bar is the same color as its spines on your shelf.
      </Rise>

      <ol className="mt-auto grid gap-[5.5cqw]">
        {top.map((genre, i) => (
          <li key={genre.name}>
            <Rise i={2 + i * 0.5} className="t-body flex items-baseline justify-between font-semibold">
              <span>{genre.name}</span>
              <span className="tabular-nums">{genre.count}</span>
            </Rise>
            <div
              className="grow-x mt-[2cqw] h-[8cqw] rounded-r-[1.2cqw]"
              style={
                {
                  width: `${(genre.count / lead.count) * 100}%`,
                  background: inkVar(inkForGenre(genre.name)),
                  '--i': i,
                  '--delay': '500ms',
                } as CSSProperties
              }
            />
          </li>
        ))}
      </ol>
    </Frame>
  );
}

function TimeSpan({ stats }: { stats: WrappedStats }) {
  const oldest = stats.oldest!;
  const newest = stats.newest!;
  const span = newest.pubYear! - oldest.pubYear!;
  return (
    <Frame>
      <Rise i={0} as="h2" className="t-headline">
        Your books were written across {plural(span, 'year')}.
      </Rise>

      <div className="mt-auto grid gap-[9cqw]">
        <Rise i={1}>
          <span className="t-display-sm misregister block -ml-[0.6cqw]">{oldest.pubYear}</span>
          <p className="t-body mt-[3cqw] max-w-[30ch]">
            The oldest was <BookTitle book={oldest} />, by {oldest.author}.
          </p>
        </Rise>
        <Rise i={2}>
          <span className="t-display-sm misregister block -ml-[0.6cqw]">{newest.pubYear}</span>
          <p className="t-body mt-[3cqw] max-w-[30ch]">
            The newest, <BookTitle book={newest} />,{' '}
            {newest.pubYear === stats.year ? 'came out this year.' : `came out in ${newest.pubYear}.`}
          </p>
        </Rise>
      </div>
    </Frame>
  );
}

function Waiting({ stats }: { stats: WrappedStats }) {
  const { book, days } = stats.longestWait!;
  return (
    <Frame>
      <Rise i={0} as="h2" className="t-headline">
        <BookTitle book={book} /> waited
      </Rise>
      <Rise i={1} className="t-display misregister mt-[5cqw] -ml-[1.5cqw]" style={displaySize(fmt(days))}>
        <Counter value={days} />
      </Rise>
      <Rise i={2} as="p" className="t-headline mt-[3cqw]">
        days on your shelf.
      </Rise>

      <Rise i={3} className="mt-auto flex items-end gap-[5cqw]">
        <Cover book={book} className="w-[30%] shrink-0" />
        <p className="t-body">
          You shelved it in {monthYear(book.dateAdded!)} and read it in {monthYear(book.dateRead!)}.
          {stats.averageWaitDays !== null && ` A typical book waited ${duration(stats.averageWaitDays)}.`}
        </p>
      </Rise>
    </Frame>
  );
}

function followThroughLine(ratio: number, year: number) {
  if (ratio < 0.25) return 'The to-read pile wins again. It always does.';
  if (ratio < 0.5) return `Not bad. The rest can wait for ${year + 1}.`;
  if (ratio < 0.75) return 'More than half. Very dependable.';
  return 'You read nearly everything you shelved. Impressive.';
}

function FollowThrough({ stats }: { stats: WrappedStats }) {
  const total = stats.shelvedThisYear;
  const dots = Math.min(total, 200);
  const filled = Math.round((stats.readFromThisYear / total) * dots);
  const percent = Math.round(stats.followThrough! * 100);
  // A near-square grid that grows to fill the width, whatever the count
  const columns = Math.min(16, Math.max(6, Math.ceil(Math.sqrt(dots * 1.3))));
  return (
    <Frame>
      <Rise i={0} as="h2" className="t-headline">
        You added {plural(total, 'book')} to your shelves this year.
      </Rise>

      <div
        className="mt-[8cqw] grid gap-[1.8cqw]"
        style={{ gridTemplateColumns: `repeat(${columns}, 1fr)` }}
        role="img"
        aria-label={`${stats.readFromThisYear} of ${total} read`}
      >
        {Array.from({ length: dots }, (_, i) => (
          <span
            key={i}
            className="dot aspect-square rounded-full"
            style={
              {
                background: i < filled ? 'var(--accent)' : 'transparent',
                boxShadow: i < filled ? undefined : 'inset 0 0 0 0.6cqw currentColor',
                '--i': i,
              } as CSSProperties
            }
          />
        ))}
      </div>

      <div className="mt-auto">
        <Rise i={2} delay={400} className="t-display misregister -ml-[1.5cqw]" style={displaySize(`${percent}%`)}>
          <Counter value={percent} delay={0.8} />%
        </Rise>
        <Rise i={3} delay={400} as="p" className="t-body mt-[5cqw] max-w-[30ch]">
          {stats.readFromThisYear} of them are already read. {followThroughLine(stats.followThrough!, stats.year)}
        </Rise>
      </div>
    </Frame>
  );
}

function HotTake({ stats }: { stats: WrappedStats }) {
  const take = stats.hotTake;
  if (!take) {
    const book = stats.lowest!;
    const quote = stats.harshestReview?.book.id === book.id ? stats.harshestReview.excerpt : null;
    return (
      <Frame>
        <Rise i={0} as="h2" className="t-headline">
          Not every book was a hit.
        </Rise>
        <Rise i={1} className="mt-[7cqw] flex items-end gap-[5cqw]">
          <Cover book={book} className="w-[36%] shrink-0" />
          <p className="t-body">
            <BookTitle book={book} /> got your lowest rating: {formatRating(book.rating!)}{' '}
            {book.rating === 1 ? 'star' : 'stars'}.
          </p>
        </Rise>
        {quote && (
          <Rise i={2} className="mt-auto">
            <blockquote className="t-quote">&ldquo;{quote}&rdquo;</blockquote>
            <p className="t-small mt-[3cqw]">From your review</p>
          </Rise>
        )}
      </Frame>
    );
  }

  return (
    <Frame>
      <Rise i={0} as="h2" className="t-headline">
        Hot take: you weren&apos;t a fan of <BookTitle book={take.book} />.
      </Rise>
      <Rise i={1} className="mt-[7cqw] flex items-end gap-[5cqw]">
        <Cover book={take.book} className="w-[42%] shrink-0" />
        <p className="t-body">
          Open Library readers gave it {take.community.toFixed(1)} stars. You gave it {formatRating(take.book.rating!)}.
        </p>
      </Rise>
      <Rise i={2} className="mt-auto">
        <RatingGap yours={take.book.rating!} theirs={take.community} />
        <p className="t-body">
          That&apos;s {take.difference.toFixed(1)} stars under everyone else. We all have our hater moments.
        </p>
      </Rise>
    </Frame>
  );
}

function SoftSpot({ stats }: { stats: WrappedStats }) {
  const spot = stats.softSpot!;
  return (
    <Frame>
      <Rise i={0} as="h2" className="t-headline">
        You loved <BookTitle book={spot.book} /> more than most.
      </Rise>
      <Rise i={1} className="mt-[7cqw] flex items-end gap-[5cqw]">
        <Cover book={spot.book} className="w-[42%] shrink-0" />
        <p className="t-body">
          Open Library readers gave it {spot.community.toFixed(1)} stars. You gave it {formatRating(spot.book.rating!)}.
        </p>
      </Rise>
      <Rise i={2} className="mt-auto">
        <RatingGap yours={spot.book.rating!} theirs={spot.community} />
        <p className="t-body">That&apos;s {spot.difference.toFixed(1)} stars over everyone else. You saw something they missed.</p>
      </Rise>
    </Frame>
  );
}

function Reviews({ stats }: { stats: WrappedStats }) {
  const harsh = stats.harshestReview;
  const quote = harsh && (harsh.book.rating ?? 5) <= 3 ? harsh : (stats.warmestReview ?? harsh);
  return (
    <Frame>
      <Rise i={0} as="h2" className="t-headline">
        You wrote
      </Rise>
      <Rise i={1} className="t-display misregister mt-[5cqw] -ml-[1.5cqw]" style={displaySize(fmt(stats.reviewWords))}>
        <Counter value={stats.reviewWords} />
      </Rise>
      <Rise i={2} as="p" className="t-headline mt-[3cqw]">
        words of reviews.
      </Rise>

      {quote && (
        <Rise i={3} className="mt-auto">
          <blockquote className="t-quote">&ldquo;{quote.excerpt}&rdquo;</blockquote>
          <p className="t-small mt-[3cqw]">
            You, on <BookTitle book={quote.book} />
          </p>
        </Rise>
      )}
    </Frame>
  );
}

/* ------------------------------------------------------------------------- */

const SLIDES: SlideDef[] = [
  { id: 'opening', surface: 'paper', ms: 5500, Component: Opening },
  { id: 'books', surface: 'pink', ms: 6500, Component: BooksRead },
  { id: 'months', surface: 'paper', ms: 7000, when: (s) => s.books.length >= 3, Component: Months },
  {
    id: 'length',
    surface: 'yellow',
    ms: 7000,
    when: (s) => !!s.longest && !!s.shortest && s.longest.id !== s.shortest.id,
    Component: Length,
  },
  { id: 'ratings', surface: 'blue', ms: 7000, when: (s) => s.ratedCount >= 2, Component: Ratings },
  { id: 'top', surface: 'paper', ms: 8000, when: (s) => s.topBooks.length >= 3, Component: TopBooks },
  { id: 'authors', surface: 'teal', ms: 7000, Component: Authors },
  { id: 'genres', surface: 'paper', ms: 7500, when: (s) => s.genres.length > 0, Component: Genres },
  {
    id: 'time',
    surface: 'lilac',
    ms: 7000,
    when: (s) => !!s.oldest && !!s.newest && s.newest.pubYear! - s.oldest.pubYear! >= 5,
    Component: TimeSpan,
  },
  { id: 'waiting', surface: 'yellow', ms: 7500, when: (s) => (s.longestWait?.days ?? 0) >= 30, Component: Waiting },
  { id: 'follow', surface: 'paper', ms: 7500, when: (s) => s.shelvedThisYear >= 5, Component: FollowThrough },
  {
    id: 'hot-take',
    surface: 'orange',
    ms: 8500,
    when: (s) => !!s.hotTake || (!!s.lowest && s.lowest.rating! <= 3 && s.ratedCount >= 3),
    Component: HotTake,
  },
  { id: 'reviews', surface: 'ink', ms: 8500, when: (s) => s.reviewWords >= 20, Component: Reviews },
  { id: 'soft-spot', surface: 'pink', ms: 8000, when: (s) => !!s.softSpot, Component: SoftSpot },
  { id: 'recap', surface: 'paper', ms: Infinity, Component: Recap },
];

export const slidesFor = (stats: WrappedStats) => SLIDES.filter((s) => s.when?.(stats) ?? true);
