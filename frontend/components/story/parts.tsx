'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { animate, useReducedMotion } from 'framer-motion';
import { authorPhotoUrl } from '@/lib/wrapped/enrich';
import type { WrappedBook } from '@/lib/wrapped/types';

/** The standard entrance. `i` orders elements by importance; `delay` shifts the whole group. */
export function Rise({
  i = 0,
  delay,
  as: Tag = 'div',
  className = '',
  style,
  children,
}: {
  i?: number;
  delay?: number;
  as?: 'div' | 'p' | 'h2' | 'span' | 'li';
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <Tag
      className={`rise ${className}`}
      style={{ '--i': i, ...(delay !== undefined && { '--delay': `${delay}ms` }), ...style } as CSSProperties}
    >
      {children}
    </Tag>
  );
}

/** Counts up to a number. Writes straight to the DOM so React doesn't re-render each frame. */
export function Counter({
  value,
  decimals = 0,
  delay = 0.35,
  duration = 1.4,
}: {
  value: number;
  decimals?: number;
  delay?: number;
  duration?: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();
  const format = (n: number) =>
    n.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

  useEffect(() => {
    if (reduce || !ref.current) return;
    const controls = animate(0, value, {
      delay,
      duration,
      ease: [0.19, 1, 0.22, 1],
      onUpdate: (n) => {
        if (ref.current) ref.current.textContent = format(n);
      },
    });
    return () => controls.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, reduce]);

  // Server and reduced-motion render show the final value, so nothing ever reads "0"
  return <span ref={ref}>{format(value)}</span>;
}

export function BookTitle({ book, className = '' }: { book: WrappedBook; className?: string }) {
  return <cite className={`book-title ${className}`}>{book.shortTitle}</cite>;
}

/** A cover, or a typeset stand-in when Open Library has none (or it fails to load). */
export function Cover({ book, className = '', style }: { book: WrappedBook; className?: string; style?: CSSProperties }) {
  const [failed, setFailed] = useState(false);

  if (!book.cover || failed) {
    return (
      <div
        className={`flex flex-col justify-between overflow-hidden rounded-[2px] bg-lilac p-[8%] text-ink ${className}`}
        style={{ aspectRatio: '2 / 3', containerType: 'inline-size', ...style }}
        role="img"
        aria-label={`${book.shortTitle} by ${book.author}`}
      >
        <span className="book-title text-[13cqi] leading-[1.05]">{book.shortTitle}</span>
        <span className="text-[8cqi] font-semibold leading-tight">{book.author}</span>
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={book.cover}
      alt={`${book.shortTitle} by ${book.author}`}
      crossOrigin="anonymous"
      onError={() => setFailed(true)}
      className={`rounded-[2px] bg-[color-mix(in_srgb,currentColor_12%,transparent)] object-cover ${className}`}
      style={{ aspectRatio: '2 / 3', ...style }}
    />
  );
}

export function AuthorPhoto({ name, authorKey, className = '' }: { name: string; authorKey?: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  const initials = name
    .split(/\s+/)
    .map((part) => part[0])
    .filter((c) => c && /[A-Z]/i.test(c))
    .slice(0, 2)
    .join('');

  if (!authorKey || failed) {
    return (
      <div className={`grid place-items-center bg-pink text-ink ${className}`} style={{ containerType: 'inline-size' }} aria-hidden>
        <span className="text-[38cqi] font-extrabold tracking-[-0.04em]">{initials}</span>
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={authorPhotoUrl(authorKey)}
      alt={name}
      crossOrigin="anonymous"
      onError={() => setFailed(true)}
      className={`object-cover grayscale mix-blend-multiply ${className}`}
    />
  );
}

/** Your rating against everyone else's on one 1–5 scale. The gap is the story. */
export function RatingGap({ yours, theirs }: { yours: number; theirs: number }) {
  const at = (r: number) => `${((r - 1) / 4) * 100}%`;
  const [lo, hi] = yours < theirs ? [yours, theirs] : [theirs, yours];

  return (
    <div className="relative mt-[14cqw] mb-[16cqw]" role="img" aria-label={`You: ${yours} stars. Everyone else: ${theirs.toFixed(1)} stars.`}>
      <div className="relative h-[1.2cqw] rounded-full bg-[color-mix(in_srgb,currentColor_22%,transparent)]">
        <div
          className="grow-x absolute inset-y-0 rounded-full bg-current"
          style={{ left: at(lo), width: `calc(${at(hi)} - ${at(lo)})`, '--delay': '700ms' } as CSSProperties}
        />
        {[
          { r: theirs, label: 'Everyone', above: true },
          { r: yours, label: 'You', above: false },
        ].map(({ r, label, above }) => (
          <div key={label} className="absolute top-1/2" style={{ left: at(r) }}>
            <div className="absolute top-0 left-0 size-[5cqw] -translate-x-1/2 -translate-y-1/2 rounded-full border-[0.9cqw] border-current bg-[var(--bg)]" />
            <div
              className={`t-small absolute left-1/2 flex -translate-x-1/2 items-center whitespace-nowrap text-center ${above ? 'bottom-[4cqw] flex-col-reverse' : 'top-[4cqw] flex-col'}`}
            >
              <b className="text-[5.4cqw] leading-none font-extrabold tracking-[-0.02em]">{r.toFixed(1)}</b>
              <span className="mt-[0.8cqw] mb-[0.8cqw]">{label}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Sizes a big number to fill the card's width: "13" gets enormous, "1,062" stays on one
 * line. Widths are Bricolage's heavy figures in ems, after its tight display tracking.
 */
export function displaySize(text: string, maxCqw = 64, fillCqw = 84): CSSProperties {
  const ems = [...text].reduce((sum, c) => sum + (/\d/.test(c) ? 0.56 : c === '%' ? 0.78 : 0.26), 0);
  return { fontSize: `${Math.min(maxCqw, fillCqw / ems).toFixed(2)}cqw` };
}

export const plural =(n: number, word: string, many = `${word}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? word : many}`;

export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** "2026-07-14" → "July 2026" */
export const monthYear = (date: string) => `${MONTHS[parseInt(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;

/** 1062 → "2 years, 11 months" */
export function duration(days: number) {
  const years = Math.floor(days / 365);
  const months = Math.floor((days % 365) / 30.4);
  if (years === 0 && months === 0) return plural(days, 'day');
  if (years === 0) return plural(months, 'month');
  return months ? `${plural(years, 'year')}, ${plural(months, 'month')}` : plural(years, 'year');
}
