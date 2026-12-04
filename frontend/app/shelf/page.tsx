'use client';

import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react';
import Book from '@/components/bookshelf/Book';
import Bookshelf, { cellFrame, SHELF, type Frame } from '@/components/bookshelf/Bookshelf';
import { hash, inkForBook, type Surface } from '@/lib/wrapped/inks';
import { SAMPLE_BOOKS } from '@/lib/wrapped/sample';

/*
 * Prototype: the Wrapped as a bookshelf. Each stat is a book standing face-out in
 * its own section; the camera travels between sections, and a stat with more to
 * say opens its cover to a page. Placeholder stats from the sample shelf.
 */

const COLS = 3;
const FEATURE = { width: 190, height: 270, depth: 34 };

interface Stat {
  label: string;
  value: string;
  note?: string;
  ink: Surface;
  page?: ReactNode;
}

const totalPages = SAMPLE_BOOKS.reduce((sum, b) => sum + (b.pages ?? 0), 0);
const byLength = [...SAMPLE_BOOKS].sort((a, b) => (b.pages ?? 0) - (a.pages ?? 0));

const STATS: Stat[] = [
  { label: 'Books read', value: String(SAMPLE_BOOKS.length), ink: 'pink' },
  { label: 'Pages turned', value: totalPages.toLocaleString(), ink: 'yellow' },
  {
    label: 'Longest',
    value: byLength[0].shortTitle,
    note: `${byLength[0].pages} pages`,
    ink: 'teal',
    page: (
      <ol className="space-y-1 text-[13px] leading-snug">
        {byLength.slice(0, 5).map((b) => (
          <li key={b.id} className="flex justify-between gap-2">
            <span className="truncate">{b.shortTitle}</span>
            <span className="tabular-nums">{b.pages}</span>
          </li>
        ))}
      </ol>
    ),
  },
  { label: 'Average book', value: `${Math.round(totalPages / SAMPLE_BOOKS.length)}`, note: 'pages', ink: 'blue' },
  {
    label: 'Top genre',
    value: 'Fantasy',
    ink: 'orange',
    page: <p className="font-serif text-[17px] leading-snug">Four of eighteen books, more than any other shelf.</p>,
  },
  { label: 'Shortest', value: byLength.at(-1)!.shortTitle, note: `${byLength.at(-1)!.pages} pages`, ink: 'lilac' },
];

/** Three sample books per section, standing spine-out around the stat. */
function fillers(section: number) {
  return SAMPLE_BOOKS.slice(section * 3, section * 3 + 3).map((book) => (
    <Book
      key={book.id}
      width={140}
      height={Math.round(210 + hash(book.id + 'h') * 90)}
      depth={Math.round(Math.min(44, Math.max(18, (book.pages ?? 300) / 16)))}
      ink={inkForBook(book)}
      facing="spine"
      spine={<span className="max-h-[90%] truncate text-[11px] font-medium [writing-mode:vertical-rl]">{book.shortTitle}</span>}
    />
  ));
}

export default function ShelfPrototype() {
  const [active, setActive] = useState<number | null>(0);
  const [open, setOpen] = useState(false);
  const stat = active === null ? null : STATS[active];

  const go = useCallback((delta: number) => {
    setOpen(false);
    setActive((i) => Math.min(STATS.length - 1, Math.max(0, (i ?? 0) + delta)));
  }, []);

  const press = (i: number) => {
    if (active !== i) {
      setOpen(false);
      setActive(i);
    } else if (STATS[i].page) setOpen((o) => !o);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'Escape') {
        if (open) setOpen(false);
        else setActive((i) => (i === null ? 0 : null));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, open]);

  // Open: frame the spread, the opened cover on the left and the page on the right
  let frame: Frame | null = null;
  if (active !== null) {
    const cell = cellFrame(active, COLS);
    frame = open
      ? {
          x: cell.x + cell.width / 2 - FEATURE.width * 1.5,
          y: cell.y + cell.height - FEATURE.height,
          width: FEATURE.width * 2,
          height: FEATURE.height,
        }
      : cell;
  }

  const sections = STATS.map((s, i) => {
    const [a, b, c] = fillers(i);
    return (
      <Fragment key={i}>
        <div className="flex flex-1 items-end justify-end gap-[3px] [transform-style:preserve-3d]">
          {a}
          {b}
        </div>
        <Book
          {...FEATURE}
          ink={s.ink}
          open={open && active === i}
          onClick={() => press(i)}
          label={`${s.label}: ${s.value}`}
          className="mx-6"
          // Face-out books stand near the front of the shelf
          style={{ transform: `translateZ(${SHELF.depth / 2 - FEATURE.depth / 2 - 10}px)` }}
          cover={
            <div className="flex h-full flex-col justify-between p-4">
              <span className="text-[11px] font-semibold uppercase tracking-[0.08em]">{s.label}</span>
              <span>
                <span
                  className="block font-serif leading-[0.95] text-balance"
                  style={{ fontSize: s.value.length > 9 ? 28 : 40 }}
                >
                  {s.value}
                </span>
                {s.note && <span className="mt-1 block text-[13px]">{s.note}</span>}
              </span>
            </div>
          }
          page={s.page && <div className="h-full p-5 pl-6">{s.page}</div>}
        />
        <div className="flex flex-1 items-end justify-start gap-[3px] [transform-style:preserve-3d]">{c}</div>
      </Fragment>
    );
  });

  return (
    <main className="relative h-dvh bg-paper text-ink">
      <Bookshelf cols={COLS} sections={sections} frame={frame} padding={open ? 0.3 : 0.2} className="h-full" />

      <nav className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 p-4 text-sm">
        <button type="button" className="rounded-full bg-ink px-4 py-2 text-paper" onClick={() => go(-1)}>
          Back
        </button>
        <button
          type="button"
          className="rounded-full bg-ink px-4 py-2 text-paper"
          onClick={() => {
            setOpen(false);
            setActive((i) => (i === null ? 0 : null));
          }}
        >
          {active === null ? 'Read' : 'Whole shelf'}
        </button>
        {stat?.page && (
          <button type="button" className="rounded-full bg-ink px-4 py-2 text-paper" onClick={() => setOpen((o) => !o)}>
            {open ? 'Close book' : 'Open book'}
          </button>
        )}
        <button type="button" className="rounded-full bg-ink px-4 py-2 text-paper" onClick={() => go(1)}>
          Next
        </button>
      </nav>
    </main>
  );
}
