import type { WrappedBook } from './types';

/** Decorative shelf for the landing page, before anyone's library is loaded. */
const SAMPLE: [title: string, pages: number, genre: string][] = [
  ['Piranesi', 272, 'Fantasy'],
  ['Beloved', 324, 'Literary Fiction'],
  ['Middlemarch', 880, 'Classics'],
  ['Circe', 393, 'Fantasy'],
  ['Pachinko', 490, 'Historical Fiction'],
  ['Dune', 617, 'Science Fiction'],
  ['Rebecca', 410, 'Mystery'],
  ['Normal People', 266, 'Literary Fiction'],
  ['Frankenstein', 280, 'Classics'],
  ['Babel', 545, 'Fantasy'],
  ['Kindred', 264, 'Science Fiction'],
  ['The Secret History', 559, 'Mystery'],
  ['Emma', 474, 'Classics'],
  ['Station Eleven', 333, 'Science Fiction'],
  ['Song of Solomon', 337, 'Literary Fiction'],
  ['Jane Eyre', 532, 'Classics'],
  ['The Remains of the Day', 245, 'Literary Fiction'],
  ['Mexican Gothic', 301, 'Fantasy'],
];

export const SAMPLE_BOOKS: WrappedBook[] = SAMPLE.map(([title, pages, genre], i) => ({
  id: `sample-${i}`,
  title,
  shortTitle: title,
  author: '',
  rating: null,
  pages,
  pubYear: null,
  dateRead: null,
  dateAdded: null,
  shelf: 'read',
  shelves: [],
  readCount: 1,
  genres: [genre],
}));

export const SAMPLE_GENRES = ['Fantasy', 'Literary Fiction', 'Classics', 'Science Fiction', 'Mystery', 'Historical Fiction'].map(
  (name) => ({ name, count: 1, share: 0 })
);
