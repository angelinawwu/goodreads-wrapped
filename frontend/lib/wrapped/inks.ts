import type { WrappedBook } from './types';

export type Surface = 'paper' | 'pink' | 'yellow' | 'orange' | 'lilac' | 'blue' | 'teal' | 'ink';

const DARK: Surface[] = ['blue', 'teal', 'ink'];

export const inkVar = (ink: Surface) => `var(--${ink})`;

/** Text color that stays legible on a given ink. */
export const inkOn = (ink: Surface) => (DARK.includes(ink) ? 'var(--paper)' : 'var(--ink)');

/**
 * Every genre belongs to an ink family, the same for everyone, so a pink spine always
 * means fantasy and a shelf reads at a glance. Spines are only ever printed on paper.
 */
export const INK_FAMILIES: { ink: Surface; label: string; genres: string[] }[] = [
  { ink: 'pink', label: 'Fantasy and myth', genres: ['Fantasy', 'Mythology', 'Paranormal', 'Academia'] },
  { ink: 'blue', label: 'Science fiction', genres: ['Science Fiction', 'Dystopian'] },
  { ink: 'orange', label: 'Mystery, thriller and horror', genres: ['Mystery', 'Thriller', 'Horror', 'True Crime'] },
  { ink: 'yellow', label: 'Romance and young adult', genres: ['Romance', 'Young Adult', "Children's", 'Graphic Novels'] },
  {
    ink: 'teal',
    label: 'Literary and historical',
    genres: ['Literary Fiction', 'Historical Fiction', 'Classics', 'Short Stories', 'Poetry', 'Coming of Age', 'Humor'],
  },
  { ink: 'lilac', label: 'Nonfiction and everything else', genres: [] },
];

const FALLBACK: Surface = 'lilac';
const familyOf = new Map(INK_FAMILIES.flatMap((f) => f.genres.map((g) => [g, f.ink] as const)));

export const inkForGenre = (genre: string): Surface => familyOf.get(genre) ?? FALLBACK;

/** A book takes the ink of its strongest genre that belongs to a family. */
export const inkForBook = (book: WrappedBook): Surface =>
  familyOf.get(book.genres.find((g) => familyOf.has(g)) ?? '') ?? FALLBACK;

/** Small, stable hash so each book keeps the same height and bands across renders. */
export function hash(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}
