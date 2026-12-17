import type { LibraryBook } from './types';

/**
 * A made-up reader's library, for "see a sample story" on /make: enough to show what the
 * story does before anyone goes and exports their own. It runs through the same
 * buildWrapped as a real export, covers and all.
 */
type Row = [title: string, author: string, pages: number, pubYear: number, rating: number | null, dateRead: string | null, shelf?: string];

const ROWS: Row[] = [
  // 2026, finished
  ['Piranesi', 'Susanna Clarke', 272, 2020, 5, '2026-01-06'],
  ['Pachinko', 'Min Jin Lee', 490, 2017, 4, '2026-01-21'],
  ['The Remains of the Day', 'Kazuo Ishiguro', 245, 1989, 5, '2026-02-02'],
  ['Mexican Gothic', 'Silvia Moreno-Garcia', 301, 2020, 3, '2026-02-14'],
  ['Middlemarch', 'George Eliot', 880, 1871, 5, '2026-03-19'],
  ['Kindred', 'Octavia E. Butler', 264, 1979, 4, '2026-03-30'],
  ['Circe', 'Madeline Miller', 393, 2018, 4, '2026-04-11'],
  ['Station Eleven', 'Emily St. John Mandel', 333, 2014, 5, '2026-04-27'],
  ['Normal People', 'Sally Rooney', 266, 2018, 3, '2026-05-09'],
  ['Babel', 'R.F. Kuang', 545, 2022, 4, '2026-05-30'],
  ['Rebecca', 'Daphne du Maurier', 410, 1938, 4, '2026-06-15'],
  ['Tomorrow, and Tomorrow, and Tomorrow', 'Gabrielle Zevin', 401, 2022, 5, '2026-06-29'],
  ['The Secret History', 'Donna Tartt', 559, 1992, 4, '2026-07-18'],
  ['Klara and the Sun', 'Kazuo Ishiguro', 303, 2021, 4, '2026-08-03'],
  ['Song of Solomon', 'Toni Morrison', 337, 1977, 5, '2026-08-24'],
  ['Project Hail Mary', 'Andy Weir', 476, 2021, 4, '2026-09-08'],
  ['Jane Eyre', 'Charlotte Brontë', 532, 1847, 4, '2026-09-29'],
  ['The Left Hand of Darkness', 'Ursula K. Le Guin', 304, 1969, 5, '2026-10-17'],
  ['Demon Copperhead', 'Barbara Kingsolver', 548, 2022, 4, '2026-11-05'],
  ['A Wizard of Earthsea', 'Ursula K. Le Guin', 183, 1968, 4, '2026-11-26'],
  ['Small Things Like These', 'Claire Keegan', 116, 2021, 5, '2026-12-08'],
  // 2025, for "up from last year"
  ['Dune', 'Frank Herbert', 617, 1965, 4, '2025-02-10'],
  ['Beloved', 'Toni Morrison', 324, 1987, 5, '2025-04-02'],
  ['Emma', 'Jane Austen', 474, 1815, 3, '2025-06-21'],
  ['Frankenstein', 'Mary Shelley', 280, 1818, 4, '2025-08-30'],
  ['The Name of the Wind', 'Patrick Rothfuss', 662, 2007, 4, '2025-10-12'],
  // The other shelves
  ['The Goldfinch', 'Donna Tartt', 771, 2013, null, null, 'currently-reading'],
  ['Infinite Jest', 'David Foster Wallace', 1079, 1996, null, null, 'dnf'],
  ['Anna Karenina', 'Leo Tolstoy', 864, 1878, null, null, 'to-read'],
  ['The Overstory', 'Richard Powers', 502, 2018, null, null, 'to-read'],
  ['Wolf Hall', 'Hilary Mantel', 604, 2009, null, null, 'to-read'],
];

export const DEMO_LIBRARY: LibraryBook[] = ROWS.map(([title, author, pages, pubYear, rating, dateRead, shelf = 'read'], i) => ({
  id: `demo-${i}`,
  title,
  shortTitle: title,
  author,
  rating,
  pages,
  pubYear,
  dateRead,
  dateAdded: dateRead ?? '2026-03-01',
  shelf,
  shelves: shelf === 'read' && rating === 5 ? ['favorites'] : [],
  readCount: 1,
}));
