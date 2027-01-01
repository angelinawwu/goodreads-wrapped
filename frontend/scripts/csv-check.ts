/**
 * Checks how a library export is read: the dates and shelves readers really have,
 * including files a spreadsheet has re-saved. Run by story-check.ts.
 */
import { parseLibrary } from '../lib/wrapped/csv';
import { booksOfYear } from '../lib/wrapped/process';

const HEADER = 'Book Id,Title,Author,Date Read,Date Added,Bookshelves,Exclusive Shelf';
type Row = { read?: string; added?: string; shelf?: string };
const parse = (...rows: Row[]) =>
  parseLibrary([HEADER, ...rows.map((r, i) => `${i},Book ${i},Someone,${r.read ?? ''},${r.added ?? ''},,${r.shelf ?? 'read'}`)].join('\n'));

export function checkCsv(): number {
  let failed = 0;
  const expect = (what: string, got: unknown, want: unknown) => {
    if (JSON.stringify(got) === JSON.stringify(want)) return;
    failed++;
    console.log(`  ✗ CSV: ${what}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
  };
  const dates = (...read: string[]) => parse(...read.map((d) => ({ read: d }))).map((b) => b.dateRead);

  expect('year first', dates('2026/09/15', '2026-9-5'), ['2026-09-15', '2026-09-05']);
  expect('month first', dates('12/27/2026', '3/4/2026'), ['2026-12-27', '2026-03-04']);
  expect('day first', dates('27/12/2026', '3/4/2026'), ['2026-12-27', '2026-04-03']);
  expect('ambiguous dates are month first', dates('3/4/2026'), ['2026-03-04']);
  expect('date added settles the order', parse({ read: '3/4/2026', added: '27/2/2026' })[0].dateRead, '2026-04-03');
  expect('not dates', dates('', 'soon', '2026/13/01', '0/4/2026'), [null, null, null, null]);

  const shelf = (name: string, read = '2026/09/15') => parse({ shelf: name, read })[0].shelf;
  for (const s of ['read', '2026', 'favorites', 'audiobooks']) expect(`finished on "${s}"`, shelf(s), 'read');
  for (const s of ['to-read', 'want-to-read', 'tbr', '2026-tbr', 'currently-reading', 'reading', 'dnf', '2026-dnf', 'did-not-finish', 'abandoned', 'gave-up'])
    expect(`"${s}" with a date`, shelf(s), s);
  expect('custom shelf, no date', shelf('2026', ''), '2026');

  const backfilled = parse({ read: '2026/12/27', added: '2026/12/27' }, { read: '2023/01/01', added: '2026/12/18' }, { added: '2026/12/18' });
  expect('with any read dates, undated books are in no year', booksOfYear(backfilled, 2026).map((b) => b.title), ['Book 0']);
  const undated = parse({ added: '2026/03/01' }, { added: '2025/03/01' }, { added: '2026/04/01', shelf: 'to-read' });
  expect('with no read dates at all, the date added stands in', booksOfYear(undated, 2026).map((b) => b.title), ['Book 0']);
  const imported = parse(...Array.from({ length: 10 }, () => ({ added: '2026/03/01' })));
  expect('an undated import is in no year', booksOfYear(imported, 2026).length, 0);

  return failed;
}
