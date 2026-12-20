/**
 * Runs the 2026 story backend (lib/wrapped/story) over readers at every edge, and fails
 * if any of them gets a broken story: a token missing, "undefined" or "NaN" in the copy,
 * or a beat that shows with nothing to say.
 *
 *   npm run story:check              check every reader, print each one's story
 *   npm run story:check -- --write   also rewrite lib/wrapped/story/samples.json (Diorama Studio's sample readers)
 *   npm run story:check -- --dump public/dev-readers.json
 *                                    also write every reader's stats there; in dev, /wrapped?reader=<id> plays one
 *   npm run story:check -- --csv ~/goodreads_library_export.csv
 *                                    print a real export's story (Open Library, Wikiquote and Wikipedia lookups, nothing saved)
 *   npm run story:check -- --authors "Ursula K. Le Guin" "Becky Chambers"
 *                                    also look real authors' quotes and photos up live
 *
 * It also checks the top author lookup offline, against a fake web (author-check.ts).
 *
 * The readers are made up, with well-known books; no one's real reading data is in here.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lookupAuthor, type AuthorMedia } from '../lib/wrapped/author';
import { parseLibrary } from '../lib/wrapped/csv';
import { buildWrapped } from '../lib/wrapped/process';
import { SHELF_CAP } from '../lib/wrapped/piratereads';
import { computeStats } from '../lib/wrapped/stats';
import { storyAndTokens, TOKENS, TOKEN_IDS } from '../lib/wrapped/story';
import type { BookDetails, LibraryBook, ShelfFacts, WrappedStats } from '../lib/wrapped/types';
import { checkAuthors, LE_GUIN, USER_AGENT } from './author-check';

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

/** `media`: what the author lookup found for the top author (unset: not looked up) */
type Fixture = { id: string; label: string; library: (LibraryBook & { d?: BookDetails })[]; known?: Partial<ShelfFacts>; toRead?: number | null; media?: AuthorMedia | null };

const FIXTURES: Fixture[] = [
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
  const everyone: Record<string, { label: string; stats: WrappedStats }> = {};
  for (const f of FIXTURES) {
    const stats = statsOf(f);
    const { problems, tokens } = check(f.label, stats);
    failed += problems;
    everyone[f.id] = { label: f.label, stats };
    if (['typical', 'light', 'avid', 'zero', 'one', 'all-five'].includes(f.id)) samples[f.id] = { label: f.label, values: tokens };
  }
  const dump = args.indexOf('--dump');
  if (dump >= 0 && args[dump + 1]) writeFileSync(args[dump + 1], `${JSON.stringify(everyone)}\n`);

  failed += await checkAuthors(args);

  if (args.includes('--write')) {
    const out = join(__dirname, '../lib/wrapped/story/samples.json');
    writeFileSync(out, `${JSON.stringify(samples, null, 2)}\n`);
    console.log(`\nWrote ${out}`);
  }
  console.log(failed ? `\n✗ ${failed} problems across ${FIXTURES.length} readers and the author lookup` : `\n✓ ${FIXTURES.length} readers, every story whole; the author lookup holds at every edge`);
  process.exit(failed ? 1 : 0);
}

main();
