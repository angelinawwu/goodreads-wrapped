import type { CSSProperties } from 'react';
import { hash, inkForBook, inkOn, inkVar } from '@/lib/wrapped/inks';
import type { WrappedBook } from '@/lib/wrapped/types';

const DEFAULT_PAGES = 300;
const GAP_PX = 1.5;

interface ShelfProps {
  books: WrappedBook[];
  rows?: number;
  /** Only these books are on the shelf yet; the rest keep their place, invisible */
  shown?: Set<string>;
  /** Drop spines onto the shelf one by one, finishing within this many ms */
  dropWithin?: number;
  dropDelay?: number;
  className?: string;
  style?: CSSProperties;
}

/** Splits books into rows of roughly equal page counts, keeping reading order. */
function splitRows(books: WrappedBook[], rows: number) {
  const pagesOf = (b: WrappedBook) => b.pages ?? DEFAULT_PAGES;
  const total = books.reduce((sum, b) => sum + pagesOf(b), 0);
  const target = total / rows;
  const result: WrappedBook[][] = [[]];
  let running = 0;
  for (const book of books) {
    if (running >= target * result.length && result.length < rows) result.push([]);
    result[result.length - 1].push(book);
    running += pagesOf(book);
  }
  return { result, capacity: Math.max(...result.map((r) => r.reduce((s, b) => s + pagesOf(b), 0))) };
}

export default function Shelf({ books, rows, shown, dropWithin, dropDelay = 0, className = '', style }: ShelfProps) {
  const rowCount = rows ?? Math.min(6, Math.max(1, Math.ceil(books.length / 22)));
  const { result, capacity } = splitRows(books, rowCount);
  const step = dropWithin && books.length > 1 ? Math.min(70, dropWithin / books.length) : 0;
  let index = 0;

  return (
    <div className={`flex flex-col gap-[6%] ${className}`} style={style} aria-hidden>
      {result.map((row, r) => {
        const rowPages = row.reduce((s, b) => s + (b.pages ?? DEFAULT_PAGES), 0);
        const hasRoom = rowPages < capacity * 0.9;
        return (
          <div key={r} className="shelf-row flex-1">
            {row.map((book, i) => {
              const ink = inkForBook(book);
              const visible = !shown || shown.has(book.id);
              const h = hash(book.id);
              const pages = book.pages ?? DEFAULT_PAGES;
              const width = `calc(${(pages / capacity) * 100}% - ${GAP_PX}px)`;
              const lean = hasRoom && r === result.length - 1 && i === row.length - 1 && row.length > 2;
              const order = index++;
              return (
                <div
                  key={book.id}
                  className={`spine ${lean ? 'spine-lean' : ''}`}
                  data-drop={dropWithin !== undefined && visible ? '' : undefined}
                  data-bands={Math.floor(h * 3)}
                  style={
                    {
                      width,
                      visibility: visible ? undefined : 'hidden',
                      height: `${76 + Math.floor(hash(book.id + 'h') * 24)}%`,
                      '--spine': inkVar(ink),
                      '--spine-ink': inkOn(ink),
                      '--drop-delay': `${dropDelay + order * step}ms`,
                    } as CSSProperties
                  }
                >
                  <span className="spine-title">{book.shortTitle}</span>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
