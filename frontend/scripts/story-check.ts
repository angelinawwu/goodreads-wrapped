/**
 * Runs the 2026 story backend (lib/wrapped/story) over readers at every edge, and fails
 * if any of them gets a broken story: a token missing, "undefined" or "NaN" in the copy,
 * or a beat that shows with nothing to say.
 *
 *   npm run story:check              check every reader, print each one's story
 *   npm run story:check -- --write   also rewrite lib/wrapped/story/samples.json (Diorama Studio's sample readers)
 *   npm run story:check -- --dump public/dev-readers.json
 *                                    also write every reader's stats there; in dev, /wrapped?reader=<id> plays one
 *                                    (/capture lists only the showcase readers)
 *   npm run story:check -- --csv ~/goodreads_library_export.csv
 *                                    print a real export's story (Open Library, Wikiquote and Wikipedia lookups, nothing saved)
 *   npm run story:check -- --dump public/dev-readers.json --live
 *                                    and look the showcase readers' covers and top authors up live, as the app would
 *   npm run story:check -- --authors "Ursula K. Le Guin" "Becky Chambers"
 *                                    also look real authors' quotes and photos up live
 *
 * It also checks the top author lookup offline, against a fake web (author-check.ts),
 * that every story survives being shared as a link (share-check.ts), and that exports
 * are read right, re-saved ones included (csv-check.ts).
 *
 * The readers are made up, with well-known books; no one's real reading data is in here.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lookupAuthor, type AuthorMedia } from '../lib/wrapped/author';
import { parseLibrary } from '../lib/wrapped/csv';
import { findCover } from '../lib/wrapped/enrich';
import { buildWrapped, withAuthorMedia } from '../lib/wrapped/process';
import { SHELF_CAP } from '../lib/wrapped/piratereads';
import { computeStats } from '../lib/wrapped/stats';
import { storyAndTokens, TOKENS, TOKEN_IDS } from '../lib/wrapped/story';
import type { BookDetails, LibraryBook, ShelfFacts, WrappedStats } from '../lib/wrapped/types';
import { checkAuthors, LE_GUIN, USER_AGENT } from './author-check';
import { checkCsv } from './csv-check';
import { checkShare } from './share-check';

const YEAR = 2026;
const args = process.argv.slice(2);

/* ------------------------------------------------------------- fixtures -- */

const SHELF = [
  ['The Left Hand of Darkness', 'Ursula K. Le Guin', ['Science Fiction'], 304, 1969, 4.1],
  ['Piranesi', 'Susanna Clarke', ['Fantasy'], 272, 2020, 4.2],
  ['The Remains of the Day', 'Kazuo Ishiguro', ['Literary Fiction', 'Historical Fiction'], 258, 1989, 4.1],
  ['Station Eleven', 'Emily St. John Mandel', ['Dystopian', 'Literary Fiction'], 333, 2014, 4.0],
  ['A Wizard of Earthsea', 'Ursula K. Le Guin', ['Fantasy'], 183, 1968, 4.0],
  ['Beach Read', 'Emily Henry', ['Romance'], 361, 2020, 3.9],
  ['Gone Girl', 'Gillian Flynn', ['Thriller', 'Mystery'], 432, 2012, 4.1],
  ['Mexican Gothic', 'Silvia Moreno-Garcia', ['Horror'], 301, 2020, 3.7],
  ['Sapiens', 'Yuval Noah Harari', ['History', 'Science'], 443, 2011, 4.4],
  ['The Midnight Library', 'Matt Haig', ['Fantasy', 'Literary Fiction'], 288, 2020, 4.0],
  ['The Dispossessed', 'Ursula K. Le Guin', ['Science Fiction'], 387, 1974, 4.2],
  ['Pride and Prejudice', 'Jane Austen', ['Classics', 'Romance'], 279, 1813, 4.3],
  ['Educated', 'Tara Westover', ['Memoir'], 334, 2018, 4.5],
  ['The Hobbit', 'J.R.R. Tolkien', ['Fantasy', 'Classics'], 310, 1937, 4.3],
  ['Dune', 'Frank Herbert', ['Science Fiction', 'Classics'], 617, 1965, 4.3],
  ['Circe', 'Madeline Miller', ['Fantasy', 'Mythology'], 393, 2018, 4.3],
  ['Big Little Lies', 'Liane Moriarty', ['Mystery'], 460, 2014, 4.3],
  ['Book Lovers', 'Emily Henry', ['Romance'], 377, 2022, 4.1],
  ['Klara and the Sun', 'Kazuo Ishiguro', ['Science Fiction', 'Literary Fiction'], 303, 2021, 3.9],
  ['The Night Circus', 'Erin Morgenstern', ['Fantasy', 'Romance'], 387, 2011, 4.0],
  ['Never Let Me Go', 'Kazuo Ishiguro', ['Literary Fiction', 'Science Fiction'], 288, 2005, 3.9],
  ['The Song of Achilles', 'Madeline Miller', ['Fantasy', 'Mythology', 'LGBTQ+'], 378, 2011, 4.3],
  ['Rebecca', 'Daphne du Maurier', ['Classics', 'Mystery'], 449, 1938, 4.3],
  ['The Silent Patient', 'Alex Michaelides', ['Thriller'], 336, 2019, 4.1],
  ['Project Hail Mary', 'Andy Weir', ['Science Fiction'], 476, 2021, 4.5],
  ['The House in the Cerulean Sea', 'TJ Klune', ['Fantasy', 'LGBTQ+'], 398, 2020, 4.4],
  ['Jane Eyre', 'Charlotte Brontë', ['Classics', 'Romance'], 532, 1847, 4.2],
  ['The Thursday Murder Club', 'Richard Osman', ['Mystery', 'Humor'], 382, 2020, 4.0],
  ['Braiding Sweetgrass', 'Robin Wall Kimmerer', ['Nature', 'Indigenous'], 391, 2013, 4.5],
  ['The Seven Husbands of Evelyn Hugo', 'Taylor Jenkins Reid', ['Historical Fiction', 'Romance', 'LGBTQ+'], 389, 2017, 4.4],
] as const;

type Spec = { title: string; author: string; genres: string[]; pages: number | null; year: number; avg: number; rating: number | null; date: string | null; added?: string | null; review?: string; shelf?: string; shelves?: string[] };

let nextId = 1;
const book = (s: Spec): LibraryBook & { d: BookDetails } => ({
  id: String(nextId++),
  title: s.title,
  shortTitle: s.title,
  author: s.author,
  rating: s.rating,
  avgRating: s.avg,
  pages: s.pages,
  pubYear: s.year,
  dateRead: s.date,
  dateAdded: s.added ?? s.date,
  shelf: s.shelf ?? 'read',
  shelves: s.shelves ?? [],
  review: s.review,
  readCount: 1,
  // No cover: a made-up id would put a stranger's real cover on the Studio's sample books
  d: { genres: s.genres },
});

const at = (i: number, y = YEAR) => `${y}-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}`;
/** n books from the shelf, cycling; `edit` changes any of them */
const readBooks = (n: number, edit: (s: Spec, i: number) => Partial<Spec> = () => ({})) =>
  Array.from({ length: n }, (_, i) => {
    const [title, author, genres, pages, year, avg] = SHELF[i % SHELF.length];
    const base: Spec = { title: i < SHELF.length ? title : `${title} (reread ${Math.floor(i / SHELF.length)})`, author, genres: [...genres], pages, year, avg, rating: [5, 4, 4, 3, 5, 4, 2][i % 7], date: at(i) };
    return book({ ...base, ...edit(base, i) });
  });
const pile = (n: number) => Array.from({ length: n }, (_, i) => book({ title: `Someday ${i}`, author: 'Someone', genres: [], pages: 300, year: 2020, avg: 4, rating: null, date: null, added: at(i, 2025), shelf: 'to-read' }));

/** `media`: what the author lookup found for the top author (unset: not looked up). `showcase`: a whole reader, for /capture, not an edge */
type Fixture = { id: string; label: string; library: (LibraryBook & { d?: BookDetails })[]; known?: Partial<ShelfFacts>; toRead?: number | null; media?: AuthorMedia | null; showcase?: true };

/* -------------------------------------------------------------- showcase -- */

/** title, author, genres, pages, published, Goodreads average, their stars (null: unrated), their review */
type Row = [string, string, string[], number, number, number, number | null, string?];

/**
 * A whole reader's year from their own shelf: finished across the year in order,
 * a few of last year's for comparison, and a to-read pile. Each one leans a different
 * way (archetype, top author, top genre), so /capture shows the story's range.
 */
const reader = (rows: Row[], { lastYear = 6, toRead = 40, faves = 0 }: { lastYear?: number; toRead?: number; faves?: number } = {}) => [
  ...rows.map(([title, author, genres, pages, year, avg, rating, review], i) => {
    const day = Math.floor((i * 358) / rows.length) + 3;
    const date = new Date(Date.UTC(YEAR, 0, day)).toISOString().slice(0, 10);
    return book({ title, author, genres, pages, year, avg, rating, review, date, shelves: i < faves ? ['2026-faves'] : [] });
  }),
  ...rows.slice(0, lastYear).map(([title, author, genres, pages, year, avg]) =>
    book({ title: `${title} (an earlier read)`, author, genres, pages, year, avg, rating: 4, date: at(year, YEAR - 1) })
  ),
  ...pile(toRead),
];

const SHOWCASE: Fixture[] = [
  {
    id: 'romance',
    label: 'Romance devotee · Emily Henry',
    library: reader(
      [
        ['Beach Read', 'Emily Henry', ['Romance'], 361, 2020, 3.9, 5],
        ['The Love Hypothesis', 'Ali Hazelwood', ['Romance'], 384, 2021, 4.0, 4],
        ['Get a Life, Chloe Brown', 'Talia Hibbert', ['Romance'], 373, 2019, 3.8, 5],
        ['People We Meet on Vacation', 'Emily Henry', ['Romance'], 364, 2021, 4.0, 5],
        ['Red, White & Royal Blue', 'Casey McQuiston', ['Romance', 'LGBTQ+'], 421, 2019, 4.1, 5],
        ['The Kiss Quotient', 'Helen Hoang', ['Romance'], 323, 2018, 3.9, 4],
        ['Book Lovers', 'Emily Henry', ['Romance'], 377, 2022, 4.1, 5],
        ['The Unhoneymooners', 'Christina Lauren', ['Romance', 'Humor'], 432, 2019, 3.9, 4],
        ['The Hating Game', 'Sally Thorne', ['Romance'], 365, 2016, 4.0, 4],
        ['Happy Place', 'Emily Henry', ['Romance'], 400, 2023, 4.0, 4],
        ['Just for the Summer', 'Abby Jimenez', ['Romance'], 416, 2024, 4.3, 5],
        ['The Wedding Date', 'Jasmine Guillory', ['Romance'], 320, 2018, 3.6, 3],
        ['Pride and Prejudice', 'Jane Austen', ['Classics', 'Romance'], 279, 1813, 4.3, 5],
        ['Funny Story', 'Emily Henry', ['Romance'], 400, 2024, 4.1, 5],
        ['Part of Your World', 'Abby Jimenez', ['Romance'], 432, 2022, 4.2, 4],
      ],
      { faves: 4 }
    ),
    showcase: true,
  },
  {
    id: 'scifi',
    label: 'Sci-fi regular · Becky Chambers',
    library: reader([
      ['The Long Way to a Small, Angry Planet', 'Becky Chambers', ['Science Fiction', 'LGBTQ+'], 441, 2014, 4.1, 4],
      ['Project Hail Mary', 'Andy Weir', ['Science Fiction'], 476, 2021, 4.5, 5],
      ['Children of Time', 'Adrian Tchaikovsky', ['Science Fiction'], 600, 2015, 4.3, 5],
      ['A Memory Called Empire', 'Arkady Martine', ['Science Fiction'], 462, 2019, 4.1, 4],
      ['A Psalm for the Wild-Built', 'Becky Chambers', ['Science Fiction'], 160, 2021, 4.2, 4],
      ['The Murderbot Diaries: All Systems Red', 'Martha Wells', ['Science Fiction'], 144, 2017, 4.1, 4],
      ['Ancillary Justice', 'Ann Leckie', ['Science Fiction'], 386, 2013, 4.0, 3],
      ['Klara and the Sun', 'Kazuo Ishiguro', ['Science Fiction', 'Literary Fiction'], 303, 2021, 3.9, 4],
      ['Record of a Spaceborn Few', 'Becky Chambers', ['Science Fiction'], 359, 2018, 4.1, 4],
      ['The Three-Body Problem', 'Liu Cixin', ['Science Fiction'], 400, 2008, 4.1, 3],
      ['Dune', 'Frank Herbert', ['Science Fiction', 'Classics'], 617, 1965, 4.3, 4],
      ['Sea of Tranquility', 'Emily St. John Mandel', ['Science Fiction', 'Literary Fiction'], 255, 2022, 4.0, 4],
      ['Station Eleven', 'Emily St. John Mandel', ['Dystopian', 'Literary Fiction'], 333, 2014, 4.0, 3],
      ['The Left Hand of Darkness', 'Ursula K. Le Guin', ['Science Fiction', 'Classics'], 304, 1969, 4.1, 4],
    ]),
    showcase: true,
  },
  {
    id: 'thriller',
    label: 'Thriller contrarian · Freida McFadden',
    library: reader([
      ['The Housemaid', 'Freida McFadden', ['Thriller'], 336, 2022, 4.3, 5],
      ['Gone Girl', 'Gillian Flynn', ['Thriller', 'Mystery'], 432, 2012, 4.1, 2],
      ['The Silent Patient', 'Alex Michaelides', ['Thriller'], 336, 2019, 4.1, 1],
      ['The Housemaid’s Secret', 'Freida McFadden', ['Thriller'], 320, 2023, 4.3, 5],
      ['Rock Paper Scissors', 'Alice Feeney', ['Thriller'], 304, 2021, 4.0, 4],
      ['The Guest List', 'Lucy Foley', ['Thriller', 'Mystery'], 330, 2020, 3.9, 2],
      ['Verity', 'Colleen Hoover', ['Thriller', 'Romance'], 336, 2018, 4.4, 1],
      ['The Inmate', 'Freida McFadden', ['Thriller'], 352, 2022, 4.1, 5],
      ['The Woman in the Window', 'A.J. Finn', ['Thriller', 'Mystery'], 427, 2018, 3.9, 5],
      ['Behind Closed Doors', 'B.A. Paris', ['Thriller'], 293, 2016, 3.9, 4],
      ['The Girl on the Train', 'Paula Hawkins', ['Thriller', 'Mystery'], 336, 2015, 3.9, 5],
      ['Never Lie', 'Freida McFadden', ['Thriller'], 304, 2022, 4.0, 4],
    ]),
    showcase: true,
  },
  {
    id: 'horror',
    label: 'Horror loyalist · Stephen King',
    library: reader([
      ['The Shining', 'Stephen King', ['Horror', 'Classics'], 497, 1977, 4.3, 5],
      ['Mexican Gothic', 'Silvia Moreno-Garcia', ['Horror'], 301, 2020, 3.7, 4],
      ['It', 'Stephen King', ['Horror'], 1138, 1986, 4.3, 5],
      ['The Haunting of Hill House', 'Shirley Jackson', ['Horror', 'Classics'], 246, 1959, 3.9, 4],
      ['Pet Sematary', 'Stephen King', ['Horror'], 374, 1983, 4.0, 4],
      ['The Only Good Indians', 'Stephen Graham Jones', ['Horror', 'Indigenous'], 305, 2020, 3.8, 4],
      ['Misery', 'Stephen King', ['Horror', 'Thriller'], 370, 1987, 4.2, 5],
      ['Bird Box', 'Josh Malerman', ['Horror', 'Dystopian'], 262, 2014, 4.0, 3],
      ['Salem’s Lot', 'Stephen King', ['Horror', 'Paranormal'], 483, 1975, 4.1, 4],
      ['Carrie', 'Stephen King', ['Horror'], 199, 1974, 4.0, 4],
      ['The Exorcist', 'William Peter Blatty', ['Horror', 'Classics'], 385, 1971, 4.2, 5],
      ['Dracula', 'Bram Stoker', ['Horror', 'Classics'], 418, 1897, 4.0, 4],
    ]),
    showcase: true,
  },
  {
    id: 'classics',
    label: 'Classics mentor · Jane Austen',
    library: reader([
      ['Emma', 'Jane Austen', ['Classics', 'Romance'], 474, 1815, 4.0, 4],
      ['Middlemarch', 'George Eliot', ['Classics'], 880, 1871, 4.0, 5],
      ['Persuasion', 'Jane Austen', ['Classics', 'Romance'], 249, 1817, 4.1, 5],
      ['Anna Karenina', 'Leo Tolstoy', ['Classics'], 864, 1878, 4.1, 5],
      ['Jane Eyre', 'Charlotte Brontë', ['Classics', 'Romance'], 532, 1847, 4.2, 4],
      ['Wuthering Heights', 'Emily Brontë', ['Classics'], 400, 1847, 3.9, 3],
      ['Sense and Sensibility', 'Jane Austen', ['Classics', 'Romance'], 409, 1811, 4.1, 4],
      ['Great Expectations', 'Charles Dickens', ['Classics'], 505, 1861, 3.8, 4],
      ['The Age of Innocence', 'Edith Wharton', ['Classics'], 368, 1920, 4.0, 4],
      ['Mrs Dalloway', 'Virginia Woolf', ['Classics', 'Literary Fiction'], 194, 1925, 3.8, 5],
      ['Frankenstein', 'Mary Shelley', ['Classics', 'Horror'], 280, 1818, 3.9, 4],
      ['Northanger Abbey', 'Jane Austen', ['Classics', 'Romance'], 251, 1817, 3.9, 4],
      ['Meditations', 'Marcus Aurelius', ['Philosophy', 'Classics'], 254, 180, 4.3, 5],
    ]),
    showcase: true,
  },
  {
    id: 'literary',
    label: 'Literary reviewer · Sally Rooney',
    library: reader(
      (
        [
          ['Normal People', 'Sally Rooney', ['Literary Fiction'], 266, 2018, 3.8, 5],
          ['A Little Life', 'Hanya Yanagihara', ['Literary Fiction', 'LGBTQ+'], 720, 2015, 4.3, 5],
          ['Conversations with Friends', 'Sally Rooney', ['Literary Fiction'], 321, 2017, 3.6, 4],
          ['The Remains of the Day', 'Kazuo Ishiguro', ['Literary Fiction', 'Historical Fiction'], 258, 1989, 4.1, 5],
          ['Tomorrow, and Tomorrow, and Tomorrow', 'Gabrielle Zevin', ['Literary Fiction'], 416, 2022, 4.2, 4],
          ['Beautiful World, Where Are You', 'Sally Rooney', ['Literary Fiction'], 356, 2021, 3.6, 3],
          ['Pachinko', 'Min Jin Lee', ['Historical Fiction', 'Literary Fiction'], 490, 2017, 4.3, 5],
          ['Demon Copperhead', 'Barbara Kingsolver', ['Literary Fiction'], 548, 2022, 4.5, 5],
          ['The Secret History', 'Donna Tartt', ['Literary Fiction', 'Academia'], 559, 1992, 4.2, 4],
          ['Intermezzo', 'Sally Rooney', ['Literary Fiction'], 448, 2024, 4.1, 4],
          ['Hamnet', 'Maggie O’Farrell', ['Historical Fiction', 'Literary Fiction'], 305, 2020, 4.2, 5],
        ] as Row[]
      ).map((r, i): Row => {
        const [title] = r;
        const takes = [
          `${title} stayed with me for weeks. The sentences are plain on the surface and devastating underneath, and I kept rereading pages just to watch how the quiet scenes carried so much weight.`,
          `I went into ${title} expecting to admire it and came out loving it. The characters argue, misunderstand each other and try again, and every chapter felt closer to real life than most memoirs I have read.`,
          `What a strange, patient book ${title} is. Not everything landed for me, but the last third built to something I did not see coming and I finished it sitting on the kitchen floor at two in the morning.`,
        ];
        const [, author, genres, pages, year, avg, rating] = r;
        return [title, author, genres, pages, year, avg, rating, takes[i % 3]];
      })
    ),
    showcase: true,
  },
  {
    id: 'fantasy',
    label: 'Epic fantasy · Robin Hobb',
    library: reader([
      ['The Way of Kings', 'Brandon Sanderson', ['Fantasy'], 1007, 2010, 4.7, 5],
      ['Assassin’s Apprentice', 'Robin Hobb', ['Fantasy'], 435, 1995, 4.2, 4],
      ['The Name of the Wind', 'Patrick Rothfuss', ['Fantasy'], 662, 2007, 4.5, 5],
      ['Royal Assassin', 'Robin Hobb', ['Fantasy'], 675, 1996, 4.3, 5],
      ['The Fifth Season', 'N.K. Jemisin', ['Fantasy', 'Science Fiction'], 498, 2015, 4.3, 5],
      ['The Eye of the World', 'Robert Jordan', ['Fantasy'], 782, 1990, 4.2, 4],
      ['Assassin’s Quest', 'Robin Hobb', ['Fantasy'], 757, 1997, 4.2, 5],
      ['The Priory of the Orange Tree', 'Samantha Shannon', ['Fantasy', 'LGBTQ+'], 848, 2019, 4.1, 4],
      ['Jonathan Strange & Mr Norrell', 'Susanna Clarke', ['Fantasy', 'Historical Fiction'], 846, 2004, 3.8, 4],
      ['The Lies of Locke Lamora', 'Scott Lynch', ['Fantasy'], 752, 2006, 4.3, 5],
      ['The Fellowship of the Ring', 'J.R.R. Tolkien', ['Fantasy', 'Classics'], 432, 1954, 4.4, 5],
    ]),
    showcase: true,
  },
  {
    id: 'comic-relief',
    label: 'Short and funny · Terry Pratchett',
    library: reader([
      ['Guards! Guards!', 'Terry Pratchett', ['Fantasy', 'Humor'], 288, 1989, 4.3, 5],
      ['Hyperbole and a Half', 'Allie Brosh', ['Humor', 'Graphic Novels', 'Memoir'], 369, 2013, 4.2, 5],
      ['Good Omens', 'Terry Pratchett', ['Fantasy', 'Humor'], 412, 1990, 4.2, 5],
      ['Heartstopper: Volume One', 'Alice Oseman', ['Graphic Novels', 'Romance', 'LGBTQ+'], 263, 2019, 4.4, 4],
      ['Mort', 'Terry Pratchett', ['Fantasy', 'Humor'], 243, 1987, 4.2, 4],
      ['Nimona', 'ND Stevenson', ['Graphic Novels', 'Fantasy'], 266, 2015, 4.2, 5],
      ['The Hitchhiker’s Guide to the Galaxy', 'Douglas Adams', ['Science Fiction', 'Humor'], 193, 1979, 4.2, 5],
      ['Small Gods', 'Terry Pratchett', ['Fantasy', 'Humor'], 284, 1992, 4.3, 4],
      ['Persepolis', 'Marjane Satrapi', ['Graphic Novels', 'Memoir'], 153, 2000, 4.3, 4],
      ['Bossypants', 'Tina Fey', ['Humor', 'Memoir'], 277, 2011, 3.9, 3],
      ['Wyrd Sisters', 'Terry Pratchett', ['Fantasy', 'Humor'], 265, 1988, 4.1, 4],
      ['Maus', 'Art Spiegelman', ['Graphic Novels', 'History'], 296, 1986, 4.5, 5],
      ['Lumberjanes, Vol. 1', 'Noelle Stevenson', ['Graphic Novels', 'Humor'], 128, 2015, 4.0, 4],
      ['The Thursday Murder Club', 'Richard Osman', ['Mystery', 'Humor'], 382, 2020, 4.0, 4],
    ]),
    showcase: true,
  },
  {
    id: 'skeptic',
    label: 'Nonfiction skeptic · Malcolm Gladwell',
    library: reader([
      ['Outliers', 'Malcolm Gladwell', ['Psychology', 'Business'], 309, 2008, 4.2, 2],
      ['Sapiens', 'Yuval Noah Harari', ['History', 'Science'], 443, 2011, 4.4, 2],
      ['Atomic Habits', 'James Clear', ['Psychology'], 320, 2018, 4.4, 1],
      ['Talking to Strangers', 'Malcolm Gladwell', ['Psychology'], 386, 2019, 4.0, 2],
      ['Thinking, Fast and Slow', 'Daniel Kahneman', ['Psychology', 'Science'], 499, 2011, 4.2, 3],
      ['Educated', 'Tara Westover', ['Memoir'], 334, 2018, 4.5, 3],
      ['The Tipping Point', 'Malcolm Gladwell', ['Psychology', 'Business'], 301, 2000, 4.0, 1],
      ['Freakonomics', 'Steven D. Levitt', ['Business', 'Science'], 268, 2005, 4.0, 2],
      ['Quiet', 'Susan Cain', ['Psychology'], 333, 2012, 4.1, 2],
      ['The Body Keeps the Score', 'Bessel van der Kolk', ['Psychology', 'Science'], 464, 2014, 4.4, 3],
      ['Guns, Germs, and Steel', 'Jared Diamond', ['History', 'Science'], 480, 1997, 4.0, 2],
      ['Braiding Sweetgrass', 'Robin Wall Kimmerer', ['Nature', 'Indigenous'], 391, 2013, 4.5, 4],
    ]),
    showcase: true,
  },
  {
    id: 'adventurer',
    label: 'Reads everything · Octavia E. Butler',
    library: reader(
      [
        ['Kindred', 'Octavia E. Butler', ['Science Fiction', 'Historical Fiction'], 287, 1979, 4.3, 5],
        ['Beloved', 'Toni Morrison', ['Literary Fiction', 'Historical Fiction'], 324, 1987, 3.9, 4],
        ['Circe', 'Madeline Miller', ['Fantasy', 'Mythology'], 393, 2018, 4.3, 4],
        ['Know My Name', 'Chanel Miller', ['Memoir', 'Feminism'], 357, 2019, 4.7, 5],
        ['The Thursday Murder Club', 'Richard Osman', ['Mystery', 'Humor'], 382, 2020, 4.0, 3],
        ['Parable of the Sower', 'Octavia E. Butler', ['Science Fiction', 'Dystopian'], 345, 1993, 4.2, 5],
        ['Salt Fat Acid Heat', 'Samin Nosrat', ['Food'], 480, 2017, 4.4, 4],
        ['Milk and Honey', 'Rupi Kaur', ['Poetry'], 204, 2014, 3.8, 2],
        ['In Cold Blood', 'Truman Capote', ['True Crime'], 343, 1966, 4.1, 4],
        ['The Song of Achilles', 'Madeline Miller', ['Fantasy', 'Mythology', 'LGBTQ+'], 378, 2011, 4.3, 5],
        ['A Short History of Nearly Everything', 'Bill Bryson', ['Science', 'Humor'], 544, 2003, 4.2, 4],
        ['The Hate U Give', 'Angie Thomas', ['Young Adult', 'Coming of Age'], 444, 2017, 4.5, 4],
        ['Wild', 'Cheryl Strayed', ['Memoir', 'Travel'], 315, 2012, 4.0, 3],
        ['Dune', 'Frank Herbert', ['Science Fiction'], 617, 1965, 4.3, 4],
        ['The Glass Castle', 'Jeannette Walls', ['Memoir'], 288, 2005, 4.3, 4],
        ['Just Kids', 'Patti Smith', ['Memoir', 'Music', 'Art'], 278, 2010, 4.1, 5],
      ],
      { faves: 3 }
    ),
    showcase: true,
  },
];

const FIXTURES: Fixture[] = [
  ...SHOWCASE,
  {
    id: 'typical',
    label: 'Typical',
    library: [
      // One Ishiguro read last year, so Le Guin is the top author outright (not a tie) and the sample shows her quote and photo
      ...readBooks(30, (s, i) => ({
        review: i % 4 === 0 ? `${s.title} was wonderful, I loved every single page of it. Truly brilliant.` : undefined,
        ...(s.title === 'Never Let Me Go' && { date: at(i, YEAR - 1) }),
      })),
      ...readBooks(30, (_, i) => ({ date: at(i, YEAR - 1) })),
      ...pile(140),
      book({ title: 'Middlemarch', author: 'George Eliot', genres: ['Classics'], pages: 880, year: 1871, avg: 4, rating: null, date: null, added: at(3), shelf: 'currently-reading' }),
    ],
    media: LE_GUIN,
  },
  { id: 'light', label: 'Light', library: [...readBooks(4, (_, i) => ({ date: at(i * 3) })), ...readBooks(9, (_, i) => ({ date: at(i, YEAR - 1) })), ...pile(9)] },
  {
    id: 'avid',
    label: 'Avid',
    library: [...readBooks(163, (_, i) => ({ rating: [1, 2, 3, 3, 4, 2][i % 6], date: at(i % 40 === 0 ? 11 : i) })), ...pile(1486)],
    // Her words but no photo: the Studio's portrait slot draws her initial
    media: { ...LE_GUIN, photo: null },
  },
  { id: 'zero', label: 'Zero', library: [...readBooks(30, (_, i) => ({ date: at(i, YEAR - 1) })), ...pile(212), book({ title: 'Middlemarch', author: 'George Eliot', genres: ['Classics'], pages: 880, year: 1871, avg: 4, rating: null, date: null, added: at(3, 2025), shelf: 'currently-reading' })] },
  { id: 'empty', label: 'Brand-new account', library: [] },
  { id: 'one', label: 'One book', library: readBooks(1, () => ({ rating: 5 })) },
  { id: 'two-same-author', label: 'Two books, one author', library: readBooks(2, () => ({ author: 'Emily Henry' })) },
  { id: 'unrated', label: 'Never rates', library: readBooks(20, () => ({ rating: null })) },
  { id: 'unrated-reviews', label: 'Never rates, writes reviews', library: readBooks(8, (s, i) => ({ rating: null, review: i % 2 ? `Some thoughts on ${s.title}: I thought it was really good and moving.` : undefined })) },
  { id: 'all-five', label: 'Five stars for everything', library: readBooks(25, () => ({ rating: 5 })) },
  { id: 'author-unknown-online', label: 'Top author nobody online knows', library: readBooks(8, (s, i) => ({ author: i < 3 ? 'Ada Quill' : s.author })), media: { quote: null, photo: null, about: '' } },
  { id: 'author-photo-only', label: 'Top author with a photo, no quotes', library: readBooks(8, (s, i) => ({ author: i < 3 ? 'Ada Quill' : s.author, review: 'I loved it, truly a wonderful and moving book.' })), media: { quote: null, photo: { url: 'https://covers.openlibrary.org/a/id/7-L.jpg', source: 'openlibrary' }, about: '' } },
  { id: 'author-ties-media', label: 'Tied top authors (no lookup)', library: readBooks(6, (s, i) => ({ author: i % 2 ? 'Ada Quill' : 'Bo Pen' })), media: null },
  { id: 'hater', label: 'The hater', library: readBooks(20, (_, i) => ({ rating: [1, 2, 1, 2, 3][i % 5], review: 'Honestly this was boring, awful and a total waste of my time.' })) },
  { id: 'one-author', label: 'One author all year', library: readBooks(12, (_, i) => ({ author: 'Brandon Sanderson', date: at(i), rating: 5 })) },
  { id: 'no-repeats', label: 'Every author different', library: readBooks(10, (_, i) => ({ author: `Author ${i}`, rating: 4, avg: 4 })) },
  { id: 'ties', label: 'Ties everywhere', library: [...readBooks(3, (_, i) => ({ author: 'A. Author', date: `${YEAR}-03-0${i + 1}` })), ...readBooks(3, (_, i) => ({ author: 'B. Author', date: `${YEAR}-10-0${i + 1}` }))] },
  { id: 'december', label: 'All in December', library: readBooks(9, (_, i) => ({ date: `${YEAR}-12-${String(i + 1).padStart(2, '0')}` })) },
  { id: 'robot', label: 'Exactly two a month', library: readBooks(24, (_, i) => ({ date: at(i % 12) })) },
  { id: 'backfill', label: 'Backfilled 250 books in one day', library: [...readBooks(250, () => ({ date: `${YEAR}-02-03` })), ...readBooks(8, (_, i) => ({ date: at(i + 3) }))] },
  { id: 'no-dates', label: 'Never sets read dates', library: readBooks(15, (_, i) => ({ date: null, added: at(i) })) },
  { id: 'imported-undated', label: 'Imported 40 undated books this year', library: readBooks(40, () => ({ date: null, added: `${YEAR}-01-05` })) },
  { id: 'unknown-books', label: 'Open Library knows nothing', library: readBooks(14, () => ({ genres: [], pages: null })) },
  { id: 'dnf', label: 'Abandons books', library: [...readBooks(12), ...readBooks(11, (_, i) => ({ shelf: 'did-not-finish', date: null, added: at(i) }))] },
  { id: 'profile', label: 'Profile via PirateReads, capped pile', library: readBooks(16, (_, i) => ({ pages: null, date: i % 5 === 0 ? null : at(i) })), known: { source: 'profile', dnf: 3, dnfThisYear: false, currentlyReading: ['Dune'] }, toRead: SHELF_CAP },
  { id: 'profile-down-shelves', label: 'Profile, other shelves failed', library: readBooks(6), known: { source: 'profile', dnf: null, currentlyReading: [] }, toRead: null },
];

function statsOf(f: Fixture): WrappedStats {
  const details = new Map(f.library.map((b) => [b.id, b.d ?? { genres: [] }]));
  const computed = computeStats(f.library, details, YEAR, f.known);
  const stats = f.media !== undefined && computed.topAuthor ? { ...computed, topAuthor: { ...computed.topAuthor, media: f.media } } : computed;
  const toRead = f.toRead !== undefined ? f.toRead : f.library.length ? f.library.filter((b) => b.shelf === 'to-read').length : null;
  return { ...stats, toRead, shelf: { ...stats.shelf, toReadCapped: toRead !== null && toRead >= SHELF_CAP } };
}

/** A showcase reader with real covers and their top author's real quote and photo, looked up as the app would */
async function liveStats(f: Fixture): Promise<WrappedStats> {
  for (const b of f.library) if (b.d && b.shelf === 'read') b.d.cover ??= await findCover(b.title.replace(/ \(an earlier read\)$/, ''), b.author);
  const lookup = (name: string, o: Parameters<typeof lookupAuthor>[1]) => lookupAuthor(name, { ...o, userAgent: USER_AGENT, cache: false });
  return withAuthorMedia(statsOf(f), { lookup, waitMs: 30000 });
}

/* ----------------------------------------------------------------- check -- */

const NUMERIC = TOKENS.filter((t) => t.numeric).map((t) => t.id);
const BROKEN = /undefined|NaN|null|\[object|\{|\}|\s\s|\s[.,]|\.\.(?!\.)|Infinity/;

function check(label: string, stats: WrappedStats) {
  const { story, tokens } = storyAndTokens(stats);
  const problems: string[] = [];
  for (const t of TOKENS) if (!(t.id in tokens)) problems.push(`missing token {${t.id}}`);
  for (const id of Object.keys(tokens)) if (!TOKEN_IDS.has(id)) problems.push(`{${id}} isn't in token-list.ts`);
  for (const [id, v] of Object.entries(tokens)) if (BROKEN.test(v)) problems.push(`{${id}} = "${v}"`);
  for (const id of NUMERIC) if (!/^-?[\d,]+(\.\d+)?\+?$/.test(tokens[id] ?? '')) problems.push(`{${id}} isn't a number: "${tokens[id]}"`);
  for (const beat of story.shown) {
    const [main] = Object.entries(beat.lines);
    if (main && !main[1]!.text) problems.push(`${beat.id} shows with an empty ${main[0]}`);
  }

  console.log(`\n── ${label} · ${story.reader.n} books · ${story.reader.archetype.name}`);
  for (const beat of story.shown) {
    const said = Object.entries(beat.lines)
      .filter(([id, l]) => l!.text && !/^guess(Right|Close|Wrong|Skip)$/.test(id))
      .map(([, l]) => `${l!.text} [${l!.rule}]`);
    console.log(`  ${String(beat.storyboard ?? '·').padStart(2)} ${beat.id.padEnd(10)} ${said.join('  ')}`);
  }
  for (const p of problems) console.log(`  ✗ ${p}`);
  return { problems: problems.length, tokens };
}

async function main() {
  const csv = args[args.indexOf('--csv') + 1];
  if (args.includes('--csv') && csv) {
    // A real export: looked up on Open Library, printed, never written anywhere
    const lookup = (name: string, o: Parameters<typeof lookupAuthor>[1]) => lookupAuthor(name, { ...o, userAgent: USER_AGENT, cache: false });
    const stats = await buildWrapped(parseLibrary(readFileSync(csv, 'utf8')), YEAR, undefined, {}, { lookup, waitMs: 30000 });
    const m = stats.topAuthor?.media;
    console.log(`Top author: ${stats.topAuthor?.name ?? '—'} · quote: ${m?.quote ? `“${m.quote.text}”` : '—'} · photo: ${m?.photo?.url ?? '—'}`);
    process.exit(check('Your export', stats).problems ? 1 : 0);
  }

  let failed = 0;
  const samples: Record<string, { label: string; values: Record<string, string> }> = {};
  const everyone: Record<string, { label: string; stats: WrappedStats; showcase?: true }> = {};
  const told: { label: string; tokens: Record<string, string> }[] = [];
  const live = args.includes('--live');
  for (const f of FIXTURES) {
    const stats = live && f.showcase ? await liveStats(f) : statsOf(f);
    const { problems, tokens } = check(f.label, stats);
    failed += problems;
    told.push({ label: f.label, tokens });
    everyone[f.id] = { label: f.label, stats, ...(f.showcase && { showcase: true as const }) };
    if (['typical', 'light', 'avid', 'zero', 'one', 'all-five'].includes(f.id)) samples[f.id] = { label: f.label, values: tokens };
  }
  const dump = args.indexOf('--dump');
  if (dump >= 0 && args[dump + 1]) writeFileSync(args[dump + 1], `${JSON.stringify(everyone)}\n`);

  failed += await checkAuthors(args);
  failed += checkShare(told);
  failed += checkCsv();

  if (args.includes('--write')) {
    const out = join(__dirname, '../lib/wrapped/story/samples.json');
    writeFileSync(out, `${JSON.stringify(samples, null, 2)}\n`);
    console.log(`\nWrote ${out}`);
  }
  console.log(failed ? `\n✗ ${failed} problems across ${FIXTURES.length} readers and the author lookup` : `\n✓ ${FIXTURES.length} readers, every story whole; the author lookup holds at every edge`);
  process.exit(failed ? 1 : 0);
}

main();
