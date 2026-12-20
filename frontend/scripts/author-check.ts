/**
 * Checks the top author lookup (lib/wrapped/author.ts) at every edge, offline:
 * the Wikiquote parser on made-up pages, and the whole lookup against a fake
 * Wikiquote, Wikipedia and Open Library that miss, mislead, rate-limit and hang.
 * story-check.ts runs these with the stories.
 *
 *   npm run story:check -- --authors "Ursula K. Le Guin" "Becky Chambers"
 *       looks real authors up live (needs en.wikiquote.org, en.wikipedia.org and openlibrary.org)
 */
import { lookable, lookupAuthor, NO_MEDIA, pickQuote, plainText, printable, quotesFrom, type AuthorMedia } from '../lib/wrapped/author';
import { withAuthorMedia } from '../lib/wrapped/process';
import type { WrappedStats } from '../lib/wrapped/types';

export const USER_AGENT = 'GoodreadsWrapped/1.0 (https://github.com/angelinawwu/goodreads-wrapped)';

/**
 * Ursula K. Le Guin as the live lookup finds her (December 2026), for the
 * Studio's sample readers: a real line from her Wikiquote page and her
 * Wikipedia portrait, never made-up words in a real author's mouth.
 */
export const LE_GUIN: AuthorMedia = {
  quote: {
    text: 'I talk about the gods; I am an atheist. But I am an artist too, and therefore a liar. Distrust everything I say. I am telling the truth.',
    work: 'The Left Hand of Darkness',
    url: 'https://en.wikiquote.org/wiki/Ursula_K._Le_Guin',
  },
  photo: {
    url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/2e/Ursula_Le_Guin_%283551195631%29_-_Restoration.jpg/500px-Ursula_Le_Guin_%283551195631%29_-_Restoration.jpg',
    source: 'wikipedia',
  },
  about: 'American author (1929–2018)',
};

/* ------------------------------------------------------------- the pages -- */

const PAGE = `[[File:Someone.jpg|thumb|A caption that is long enough to look like a quote but must never be picked.]]
'''[[w:Ada Quill|Ada Quill]]''' (born 1950) is an American novelist and essayist.
{{Wikipedia}}

== Quotes ==
* A short one.
* Q: Is this an interview transcript? A: Yes, and it should never be picked for a card.
* Чужой язык is not something a card can print, whatever it says here.
* This sentence is long enough, but it has a [http://example.com link] in it that we keep.
* A long passage that goes on and on before it reaches the line everyone remembers. '''The library is the only room in the house that gets bigger the longer you sit in it.''' And then it keeps going for a while longer, well past the point of being a card.<ref>Interview, 1999.</ref>
** ''The Long Room'' (1999)
* Everything you need to know about a person is on their shelves, and they know it too.
** As quoted in ''Somebody Else's Book'' (2004)

=== ''[[w:The Glass Orchard|The Glass Orchard]]'' (1981) ===
* We plant the trees we will never sit under, and call it {{w|hope}} because it sounds better than stubbornness.
* Damn it all, this one swears a little and is otherwise perfectly fine for a card.

== Quotes about Ada Quill ==
* Ada Quill is the finest writer of her generation and this is someone else talking.

== External links ==
* [http://example.com Official site]
`;

const DISAMBIGUATION = `'''John Smith''' may refer to:\n* [[John Smith (explorer)]]\n* [[John Smith (author)]]\n{{disambig}}`;
const FOOTBALLER = `'''[[w:Ada Quill|Ada Quill]]''' (born 1990) is an English footballer.\n\n== Quotes ==\n* We gave it everything out there on the pitch today and that is all you can ask for.`;
const ONLY_BAD = `'''Ada Quill''' is a poet.\n\n== Quotes ==\n* Short.\n* Shit happens, and this one swears far too much to be printed on a card at all.`;

/* ---------------------------------------------------------- a fake web -- */

type Route = (url: URL) => { status: number; body?: unknown } | 'hang';

/** A fetch that answers from `route`, honours aborts, and logs every request */
function fakeFetch(route: Route, log: string[] = []): typeof fetch {
  return ((input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    log.push(`${url.host}${url.pathname}${url.searchParams.get('page') ? `?page=${url.searchParams.get('page')}` : ''}${url.searchParams.get('list') ? '?search' : ''}`);
    const r = route(url);
    return new Promise((resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      if (r === 'hang') return;
      resolve(new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body ?? {}), { status: r.status }));
    });
  }) as typeof fetch;
}

const wq = (title: string, wikitext: string) => ({ status: 200, body: { parse: { title, wikitext } } });
const missing = { status: 200, body: { error: { code: 'missingtitle' } } };
const search = (...titles: string[]) => ({ status: 200, body: { query: { search: titles.map((title) => ({ title })) } } });
const notFound = { status: 404 };
const summary = (title: string, description: string, image = true, type = 'standard') => ({
  status: 200,
  body: {
    type,
    title,
    description,
    extract: `${title} is a ${description}.`,
    ...(image && {
      thumbnail: { source: `https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/${title}.jpg/330px-${title}.jpg?utm_source=x`, width: 330, height: 400 },
      originalimage: { source: `https://upload.wikimedia.org/wikipedia/commons/a/ab/${title}.jpg`, width: 1200, height: 1500 },
    }),
  },
});
const olSearch = (...docs: { key: string; name: string; work_count: number }[]) => ({ status: 200, body: { docs } });

/** Sites by path, in a table each case overrides */
function web(over: Partial<Record<'wqParse' | 'wqSearch' | 'wpSummary' | 'olSearch' | 'olAuthor', (u: URL) => ReturnType<Route>>>): Route {
  return (u) => {
    if (u.host === 'en.wikiquote.org') return u.searchParams.get('list') ? (over.wqSearch?.(u) ?? search()) : (over.wqParse?.(u) ?? missing);
    if (u.host === 'en.wikipedia.org') return over.wpSummary?.(u) ?? notFound;
    if (u.pathname.startsWith('/search/authors')) return over.olSearch?.(u) ?? olSearch();
    if (u.pathname.startsWith('/authors/')) return over.olAuthor?.(u) ?? { status: 200, body: {} };
    return notFound;
  };
}
const page = (u: URL) => decodeURIComponent(u.searchParams.get('page') ?? u.pathname.split('/').pop() ?? '').replace(/_/g, ' ');

/* --------------------------------------------------------------- checks -- */

let failures = 0;
function expect(label: string, ok: boolean, got?: unknown) {
  if (!ok) failures++;
  console.log(`  ${ok ? '✓' : '✗'} ${label}${ok ? '' : `\n      got ${JSON.stringify(got)}`}`);
}

function parserChecks() {
  console.log('\n── Wikiquote parser');
  expect('links, templates, refs and bold come out', plainText("'''[[w:Le Guin|Ursula]]''' wrote{{fact}} this.<ref>x</ref>") === 'Ursula wrote this.', plainText("'''[[w:Le Guin|Ursula]]''' wrote{{fact}} this.<ref>x</ref>"));
  expect('nested templates come out', plainText('a {{outer|{{inner}}}} b') === 'a b', plainText('a {{outer|{{inner}}}} b'));
  const all = quotesFrom(PAGE);
  expect('file captions are never quotes', !all.some((q) => /caption/.test(q.text)));
  expect('"Quotes about" and "External links" are skipped', !all.some((q) => /someone else talking|Official site/.test(q.text)));
  expect('the bolded line in a long passage is its own quote', all.some((q) => q.bold && q.text.startsWith('The library is')));
  expect('the work comes from the source line under a quote', all.find((q) => q.bold)?.work === 'The Long Room', all.find((q) => q.bold));
  expect('"As quoted in" isn\'t the work', !all.some((q) => q.work === "Somebody Else's Book"));
  expect('the work comes from the heading over a quote', all.find((q) => q.text.startsWith('We plant'))?.work === 'The Glass Orchard');
  expect('too short, dialogue and other scripts are left out', !['A short one.', 'Q: Is', 'Чужой'].some((x) => printable(all.find((q) => q.text.includes(x))?.text ?? x)));
  expect('swearing is left out, "damn" is fine', !printable(quotesFrom(ONLY_BAD)[1]?.text ?? '') && printable(all.find((q) => q.text.startsWith('Damn'))?.text ?? ''));
  expect('an external link keeps its words', all.some((q) => q.text === 'This sentence is long enough, but it has a link in it that we keep.'));
  expect('{{w|…}} links keep their words', all.some((q) => q.text.includes('call it hope because')), all.find((q) => q.text.startsWith('We plant')));
  expect('{{w|…}} in a heading still names the work', quotesFrom("== Quotes ==\n=== ''{{w|The Dispossessed}}'' (1974) ===\n* A line long enough to count as a quote on any card at all.")[0]?.work === 'The Dispossessed');
  expect('"Dickens" and "cockroach" aren\'t swearing', printable('Reading Dickens by candlelight with a cockroach for company is my idea of a good night.'));
  expect('with nothing read, the bolded line wins', pickQuote(PAGE)?.text.startsWith('The library is') === true, pickQuote(PAGE));
  expect('a quote from a book the reader read wins', pickQuote(PAGE, ['The Glass Orchard'])?.work === 'The Glass Orchard', pickQuote(PAGE, ['The Glass Orchard']));
  expect('a page with nothing printable gives no quote', pickQuote(ONLY_BAD) === null, pickQuote(ONLY_BAD));
  expect('an empty page gives no quote', pickQuote('') === null);
  expect('"Unknown Author", "Anonymous" and blanks are never looked up', !lookable('Unknown Author') && !lookable('Anonymous') && !lookable('  ') && !lookable(undefined) && lookable('bell hooks'));
}

async function lookupChecks() {
  console.log('\n── Author lookup, against a fake web');
  const run = (name: string, route: Route, extra: Parameters<typeof lookupAuthor>[1] = {}) => {
    const log: string[] = [];
    return lookupAuthor(name, { fetch: fakeFetch(route, log), cache: false, timeoutMs: 200, ...extra }).then((m) => ({ m, log }));
  };

  {
    const { m } = await run(
      'Ada Quill',
      web({ wqParse: () => wq('Ada Quill', PAGE), wpSummary: (u) => (page(u) === 'Ada Quill' ? summary('Ada Quill', 'American novelist (born 1950)') : notFound) })
    );
    expect('found: their quote, their Wikipedia photo at 500px, who they are', !!m.quote && m.photo?.source === 'wikipedia' && /\/500px-/.test(m.photo.url) && !/utm_/.test(m.photo.url) && m.about === 'American novelist (born 1950)', m);
    expect('the quote links back to its Wikiquote page', m.quote?.url === 'https://en.wikiquote.org/wiki/Ada_Quill', m.quote);
  }
  {
    const { m } = await run(
      'J.R.R. Quill',
      web({
        wqParse: (u) => (page(u) === 'J. R. R. Quill' ? wq('J. R. R. Quill', PAGE) : missing),
        wqSearch: () => search('Quill (surname)', 'J. R. R. Quill'),
        wpSummary: (u) => (page(u) === 'Ada Quill' ? summary('Ada Quill', 'American novelist') : notFound),
      })
    );
    expect('no page under the name as typed: a search finds "J. R. R. Quill", and its link finds the photo', !!m.quote && !!m.photo, m);
  }
  {
    const { m } = await run('Ada Quill', web({ wqParse: () => wq('Ada Quill', FOOTBALLER), wpSummary: () => summary('Ada Quill', 'English footballer') }));
    expect("a footballer with the same name gets no quote and no photo", m.quote === null && m.photo === null, m);
  }
  {
    const { m, log } = await run(
      'John Smith',
      web({
        wqParse: (u) => (page(u) === 'John Smith' ? wq('John Smith', DISAMBIGUATION) : page(u) === 'John Smith (author)' ? wq('John Smith (author)', PAGE.replace(/Ada Quill/g, 'John Smith')) : missing),
        wqSearch: () => search('John Smith', 'John Smith (explorer)', 'John Smith (author)'),
        wpSummary: (u) => (page(u) === 'John Smith' ? summary('John Smith', 'Topics referred to by the same term', false, 'disambiguation') : page(u) === 'John Smith (author)' ? summary('John Smith (author)', 'British author') : notFound),
      })
    );
    expect('a disambiguation page leads on to "John Smith (author)" on both sites', !!m.quote && m.photo?.source === 'wikipedia' && m.about === 'British author', { m, log });
  }
  {
    const { m } = await run(
      'Becky Chambers',
      web({
        wqSearch: () => search('A Simple Plan'),
        olSearch: () => olSearch({ key: '/authors/OL1A', name: 'Becky Chambers BS.MEd.', work_count: 30 }, { key: '/authors/OL2A', name: 'Becky Chambers', work_count: 2 }, { key: '/authors/OL3A', name: 'Becky Chambers', work_count: 41 }),
        olAuthor: (u) => (u.pathname === '/authors/OL3A.json' ? { status: 200, body: { photos: [-1, 7] } } : { status: 200, body: { photos: [99] } }),
      })
    );
    expect('no Wikiquote or Wikipedia page: no quote, the Open Library photo of the namesake with the most works', m.quote === null && m.photo?.url === 'https://covers.openlibrary.org/a/id/7-L.jpg', m);
  }
  {
    const { m, log } = await run('Becky Chambers', web({ olAuthor: () => ({ status: 200, body: { photos: [5] } }) }), { olKey: 'OL9A' });
    expect("the book lookups' Open Library key is used as is, without a search", m.photo?.url === 'https://covers.openlibrary.org/a/id/5-L.jpg' && !log.some((l) => l.includes('search/authors')), log);
  }
  {
    const { m } = await run('Becky Chambers', web({ olAuthor: () => ({ status: 200, body: { photos: [-1] } }) }), { olKey: 'OL9A' });
    expect('a removed Open Library photo (-1) is no photo', m.photo === null, m);
  }
  {
    const { m } = await run('Ada Quill', web({ wqParse: () => wq('Ada Quill', ONLY_BAD), wpSummary: () => summary('Ada Quill', 'American poet') }));
    expect('a page with nothing printable: no quote, still a photo', m.quote === null && !!m.photo, m);
  }
  {
    const { m } = await run('Ada Quill', web({ wqParse: () => wq('Ada Quill', PAGE), wpSummary: () => ({ status: 200, body: { type: 'standard', title: 'Ada Quill', description: 'American poet', thumbnail: { source: 'https://upload.wikimedia.org/x/Signature.svg/330px-Signature.svg.png', width: 330, height: 100 } } }) }));
    expect('a signature (an SVG) is not a photo', m.photo === null, m);
  }
  {
    const { m } = await run('Ada Quill', () => ({ status: 429, body: 'Too many requests' }));
    expect('rate-limited everywhere: nothing, and no error', m.quote === null && m.photo === null && m.about === '', m);
  }
  {
    const t = Date.now();
    const { m } = await run('Ada Quill', () => 'hang');
    expect('every request hangs: each times out, nothing, no error', m.quote === null && m.photo === null && Date.now() - t < 2000, { m, ms: Date.now() - t });
  }
  {
    const { m } = await run('Ada Quill', () => ({ status: 200, body: 'not json at all' }));
    expect('garbage answers: nothing, no error', m.quote === null && m.photo === null, m);
  }
  {
    const { m, log } = await run('Unknown Author', () => ({ status: 500 }));
    expect('"Unknown Author" makes no requests', m === NO_MEDIA && log.length === 0, log);
  }

  // Wired into the stats: ties, slow lookups and a lookup that throws
  const statsWith = (authors: string[]): WrappedStats =>
    ({
      books: authors.map((author, i) => ({ author, shortTitle: `Book ${i}` })),
      topAuthor: { name: authors[0], books: authors.filter((a) => a === authors[0]).map((author, i) => ({ author, shortTitle: `Book ${i}` })) },
    }) as unknown as WrappedStats;
  let called = 0;
  const counting = async () => {
    called++;
    return NO_MEDIA;
  };
  const tie = await withAuthorMedia(statsWith(['A', 'A', 'B', 'B']), { lookup: counting });
  expect('a tie for top author is never looked up, and carries no media', tie.topAuthor?.media === null && called === 0, tie.topAuthor);
  const slow = await withAuthorMedia(statsWith(['A', 'A', 'B']), { lookup: () => new Promise(() => {}), waitMs: 50 });
  expect('a lookup slower than the wait gives up with nothing', slow.topAuthor?.media === NO_MEDIA, slow.topAuthor);
  const thrown = await withAuthorMedia(statsWith(['A', 'A', 'B']), { lookup: () => Promise.reject(new Error('boom')), waitMs: 50 });
  expect('a lookup that throws gives nothing', thrown.topAuthor?.media === NO_MEDIA, thrown.topAuthor);
  const off = await withAuthorMedia(statsWith(['A', 'A', 'B']), { lookup: false });
  expect('the lookup can be turned off', off.topAuthor?.media === undefined, off.topAuthor);
}

/** Real authors, looked up live, a few seconds apart (Wikimedia rate-limits shared IPs) */
async function liveChecks(names: string[]) {
  console.log('\n── Live lookups');
  for (const name of names) {
    const errors: string[] = [];
    const m = await lookupAuthor(name, { userAgent: USER_AGENT, cache: false, timeoutMs: 10000, onError: (e) => errors.push(e.message) });
    console.log(`  ${name}${errors.length ? `  (couldn't reach: ${errors.join('; ')})` : ''}\n    quote: ${m.quote ? `“${m.quote.text}”${m.quote.work ? ` (${m.quote.work})` : ''}` : '—'}\n    photo: ${m.photo ? `${m.photo.source} ${m.photo.url}` : '—'}\n    about: ${m.about || '—'}`);
    await new Promise((r) => setTimeout(r, 3000));
  }
}

/** Runs the offline checks (and live ones with --authors); returns the number that failed */
export async function checkAuthors(args: string[]): Promise<number> {
  failures = 0;
  parserChecks();
  await lookupChecks();
  const i = args.indexOf('--authors');
  if (i >= 0) await liveChecks(args.slice(i + 1).filter((a) => !a.startsWith('--')));
  return failures;
}
