/**
 * The top author's own words and face, for the top author screen.
 *
 * - Quote: Wikiquote (en.wikiquote.org), the only free source of an author's
 *   quotes with an open, CORS-enabled API. BiblioReads and Goodreads' own quote
 *   pages sit behind bot walls (Vercel and Cloudflare challenges), so they can't
 *   be called from here. Wikiquote has pages for most well-known authors and
 *   none for many newer ones, so a miss is normal: the story falls back to the
 *   reader's own line about the author, then to no quote at all.
 * - Photo: the author's Wikipedia portrait, else their Open Library photo,
 *   else none (the Studio draws an illuminated initial in its place).
 *
 * Runs in the browser, so there's no API route to allow in production: Wikimedia
 * answers `origin=*` requests and Open Library is CORS-open. Only the author's
 * name leaves the browser. Results (hits and real misses, not network failures)
 * are cached in localStorage for a month.
 */

export interface AuthorQuote {
  text: string;
  /** The book or essay it's from, when Wikiquote says */
  work?: string;
  /** The Wikiquote page it came from, for credit */
  url: string;
}

export interface AuthorPhoto {
  url: string;
  source: 'wikipedia' | 'openlibrary';
}

export interface AuthorMedia {
  quote: AuthorQuote | null;
  photo: AuthorPhoto | null;
  /** Wikipedia's one-line description, e.g. "American novelist (1929–2018)" */
  about: string;
}

export interface LookupOptions {
  /** Open Library's key for them (OL…A), from the book lookups */
  olKey?: string;
  /** The reader's books by them: confirms a page is about the right person, and a quote from one of them wins */
  titles?: string[];
  fetch?: typeof fetch;
  /** Per request */
  timeoutMs?: number;
  /** Outside a browser, Wikimedia wants a descriptive User-Agent */
  userAgent?: string;
  /** Read and write the localStorage cache (default true) */
  cache?: boolean;
  /** Told of each request that failed (rate limits, timeouts, offline), which leave a gap rather than a miss */
  onError?: (error: Error) => void;
}

export const NO_MEDIA: AuthorMedia = { quote: null, photo: null, about: '' };

const WIKIQUOTE = 'https://en.wikiquote.org';
const WIKIPEDIA = 'https://en.wikipedia.org';
const OPEN_LIBRARY = 'https://openlibrary.org';
const CACHE_KEY = 'gw-author-v1';
const CACHE_DAYS = 30;

/* ---------------------------------------------------------------- names -- */

/** Letters only, accents dropped: "J.R.R. Tolkien" and "J. R. R. Tolkien" match, as do "Márquez" and "Marquez". */
export const normName = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');

/** A page title is this person: "John Green (author)" is John Green. */
const sameName = (title: string, name: string) => normName(title.replace(/\s*\([^)]*\)\s*$/, '')) === normName(name);

/** Names that aren't a findable person */
export function lookable(name: string | undefined | null): name is string {
  if (!name) return false;
  const n = normName(name);
  return n.length >= 3 && !/^(unknown|anonymous|anon|various|variousauthors|na|none|author|unknownauthor|notapplicable)$/.test(n);
}

const WRITER =
  /\b(writer|novelist|author|poet|essayist|playwright|dramatist|journalist|screenwriter|cartoonist|illustrator|philosopher|historian|critic|criticism|memoirist|columnist|storyteller|lyricist|humorist|theologian|biographer|scholar|songwriter|satirist|diarist|comedian|activist|professor|academic|intellectual|theorist|feminist|sociologist|psychologist|psychiatrist|anthropologist|economist|scientist|physicist|biologist|naturalist|linguist|philologist|translator|editor|educator|thinker|mystic|preacher)s?\b/i;

/* ---------------------------------------------------------------- fetch -- */

class Offline extends Error {}

function getter(o: LookupOptions) {
  const f = o.fetch ?? fetch;
  const timeoutMs = o.timeoutMs ?? 6000;
  const headers: Record<string, string> = o.userAgent ? { 'User-Agent': o.userAgent } : {};
  /** JSON, null for a 404, throws Offline for anything that isn't an answer */
  return async (url: string): Promise<unknown> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await f(url, { signal: controller.signal, headers });
      if (res.status === 404) return null;
      if (!res.ok) throw new Offline(`${res.status} from ${new URL(url).host}`);
      return await res.json();
    } catch (e) {
      throw e instanceof Offline ? e : new Offline(String(e));
    } finally {
      clearTimeout(timer);
    }
  };
}
type Get = ReturnType<typeof getter>;

const qs = (params: Record<string, string>) => new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...params });

/* ------------------------------------------------------------- wikitext -- */

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', mdash: '—', ndash: '–', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' };

/** Wikitext to plain text: links to their words, templates, refs, comments and bold/italics gone. */
export function plainText(raw: string): string {
  let s = raw
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<ref[^>]*\/>/gi, '')
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '');
  // Templates nest, so innermost first. The ones that wrap words keep them: {{w|Hope}} and {{w|The Dispossessed|it}} are links,
  // {{lang|fr|…}}, {{nowrap|…}} and {{small|…}} just dress their text; the rest ({{fact}}, {{ISBN|…}}) go
  for (let i = 0; i < 5 && /\{\{[^{}]*\}\}/.test(s); i++) {
    s = s.replace(/\{\{([^{}]*)\}\}/g, (_, inner: string) => {
      const [name, ...args] = inner.split('|').map((x) => x.trim());
      const plain = args.filter((a) => !a.includes('='));
      if (/^(w|wikipedia|wp|lw)$/i.test(name)) return plain[1] ?? plain[0] ?? '';
      if (/^lang$/i.test(name)) return plain[1] ?? '';
      if (/^(nowrap|small|smaller|smallcaps|sc|nobr|em|i|b|nobold|noitalic)$/i.test(name)) return plain[0] ?? '';
      return '';
    });
  }
  for (let i = 0; i < 3 && /\[\[[^[\]]*\]\]/.test(s); i++) {
    s = s.replace(/\[\[(?:File|Image|Category):[^[\]]*\]\]/gi, '').replace(/\[\[(?:[^|[\]]*\|)?([^|[\]]*)\]\]/g, '$1');
  }
  return s
    .replace(/\[https?:\/\/\S+\s+([^\]]+)\]/g, '$1')
    .replace(/\[https?:\/\/[^\]]*\]/g, '')
    .replace(/'{2,}/g, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, e) => ENTITIES[e.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:!?])/g, '$1')
    .trim();
}

/** Sections that aren't the author's own, checked words */
const SKIP_SECTION = /^(quotes? |sayings? )?(about|on)\s+(him|her|them)\b|^(quotes? |sayings? )?about\b|^(misattribut|disputed|attributed|external links|see also|references|sources|notes|bibliography|criticism|quotes by others|unsourced|further reading)/i;
/** Headings that don't name a work */
const GENERIC = /^(quotes?|sourced|undated|general|miscellaneous|misc|other|others|various|selected|essays|novels|short stories|stories|poems|poetry|non-?fiction|fiction|books|works|speeches|interviews?|letters|articles|journalism|plays|tweets|social media)$|^(chapter|part|book|act|scene|section|volume|vol\.?|ch\.?)\b|^\d/i;

const workName = (heading: string) => plainText(heading).replace(/\s*\((?:\d{4}|c\. ?\d{4})[^)]*\)\s*$/, '').replace(/[.,:;]+$/, '').trim();

/** Profanity and worse: a quote for a shareable card shouldn't need a content warning */
const UNPRINTABLE = /\b(fuck\w*|shit\w*|cunts?|nigg\w*|fags?|faggots?|bitch\w*|pussy|whores?|sluts?|rap(e|ed|es|ing|ist)|retard\w*)\b/i;

export interface QuoteCandidate {
  text: string;
  work?: string;
  /** Order on the page: earlier is usually better known */
  index: number;
  /** The line the page bolds inside a longer passage */
  bold?: boolean;
}

/**
 * Every quote under the page's own sections, cleaned, with the work it's from
 * (the deepest heading over it that names one: Le Guin's page files novels
 * four levels down, under "Hainish Cycle"). Wikiquote bolds the famous line
 * inside a long passage; each bolded line is a candidate of its own.
 */
export function quotesFrom(wikitext: string): QuoteCandidate[] {
  const out: QuoteCandidate[] = [];
  /** Headings over the current line, by level (2–6) */
  const heads: string[] = [];
  let started = false;
  let last: { work?: string; at: number } | null = null;
  const skipping = () => heads.some((x) => x && SKIP_SECTION.test(x));
  for (const line of wikitext.split('\n')) {
    const h = /^(={2,6})\s*(.*?)\s*\1\s*$/.exec(line.trim());
    if (h) {
      const level = h[1].length;
      heads.length = level + 1;
      heads[level] = plainText(h[2]);
      started = true;
      last = null;
      continue;
    }
    if (!started || skipping()) continue;
    if (/^\*(?![*:#])/.test(line)) {
      const raw = line.replace(/^\*\s*/, '');
      if (/^\[\[(File|Image):/i.test(raw)) continue;
      const work = [...heads].reverse().map((x) => (x ? workName(x) : '')).find((x) => x && !GENERIC.test(x)) || undefined;
      last = { work, at: out.length };
      out.push({ text: plainText(raw), work, index: out.length });
      // '''bold''' runs, not '''''bold italic''''' titles inside them
      for (const m of raw.matchAll(/(?<!')'''(?!')([\s\S]+?)(?<!')'''(?!')/g)) {
        const text = plainText(m[1]);
        if (text.length >= 40 && text !== out[last.at].text) out.push({ text, work, index: out.length, bold: true });
      }
    } else if (/^\*\*/.test(line) && last && !last.work) {
      // The source line under it, when it opens with the work: "** ''The Wave in the Mind'' (2004)", not "** As quoted in ''…''"
      const italic = /^\*\*\s*''([^']{2,80})''/.exec(line);
      const work = italic && workName(italic[1]);
      if (work && !GENERIC.test(work)) for (let i = last.at; i < out.length; i++) out[i].work = work;
    }
  }
  return out;
}

/** Straight quotes round the whole quote come off: the card sets its own */
const unwrap = (s: string) => {
  const m = /^["“”']([\s\S]+)["“”']$/.exec(s);
  return m && !/["“”]/.test(m[1]) ? m[1].trim() : s;
};

/** Whether a cleaned quote will read well on a card */
export function printable(text: string): boolean {
  if (text.length < 40 || text.length > 240) return false;
  // Leftover markup, links or table syntax
  if (/[{}[\]<>|=]|https?:|www\./i.test(text)) return false;
  // Dialogue: "Sheep Man: ..." or "Q: ..."
  if (/^[A-Z][\w .'-]{0,30}:\s/.test(text)) return false;
  // Not in English, or not mostly (a Fjerdan line with its translation below)
  const foreign = [...text].filter((c) => /[^\u0000-\u024F\u2000-\u206F\u2190-\u21FF]/.test(c)).length;
  if (foreign > 0) return false;
  if (UNPRINTABLE.test(text)) return false;
  // A fragment of a list or a lone title
  if (text.split(/\s+/).length < 7) return false;
  return true;
}

/**
 * The best quote on a Wikiquote page: one from a book the reader read wins,
 * then one that's a comfortable length and a whole sentence, then the earliest.
 */
export function pickQuote(wikitext: string, titles: string[] = []): { text: string; work?: string } | null {
  const read = titles.map(normName).filter((t) => t.length >= 4);
  let best: { q: QuoteCandidate; score: number } | null = null;
  for (const q of quotesFrom(wikitext)) {
    const text = unwrap(q.text);
    if (!printable(text)) continue;
    let score = 0;
    const work = q.work ? normName(q.work) : '';
    if (work && read.some((t) => work === t || (work.length >= 6 && (t.startsWith(work) || work.startsWith(t))))) score += 4;
    if (text.length >= 60 && text.length <= 170) score += 2;
    if (/[.!?…"”’)]$/.test(text)) score += 1;
    if (/^[A-Z"“‘']/.test(text)) score += 1;
    if (q.work) score += 0.5;
    if (q.bold) score += 1;
    if (!best || score > best.score) best = { q: { ...q, text }, score };
  }
  return best ? { text: best.q.text, work: best.q.work } : null;
}

const isDisambiguation = (wikitext: string) =>
  /\{\{\s*(disambig|disambiguation|dab|hndis|surname|given name|set index)/i.test(wikitext) || /\bmay (also )?refer to\b/i.test(wikitext.slice(0, 2000));

/** The page is about a writer, or names one of the reader's books by them */
function aboutAWriter(wikitext: string, titles: string[]) {
  const intro = plainText(wikitext.split(/^==/m)[0] ?? '').slice(0, 1500);
  if (WRITER.test(intro)) return true;
  const page = normName(wikitext);
  return titles.map(normName).some((t) => t.length >= 6 && page.includes(t));
}

/** The Wikipedia article a Wikiquote page links to in its intro ('''[[w:Ursula K. Le Guin|…]]''') */
function wikipediaTitleIn(wikitext: string): string | undefined {
  const intro = wikitext.split(/^==/m)[0] ?? '';
  const m = /\[\[w:([^|\]#]+)/i.exec(intro) ?? /\{\{\s*wikipedia\s*\|\s*([^|}]+)/i.exec(intro);
  return m?.[1].trim() || undefined;
}

/* ------------------------------------------------------------ wikiquote -- */

interface WikiquotePage {
  title: string;
  wikitext: string;
}

async function wikiquotePage(get: Get, title: string): Promise<WikiquotePage | null> {
  const data = (await get(`${WIKIQUOTE}/w/api.php?${qs({ action: 'parse', page: title, prop: 'wikitext', redirects: '1' })}`)) as {
    parse?: { title: string; wikitext: string };
    error?: { code: string };
  } | null;
  if (!data) return null;
  if (data.error) {
    if (/missingtitle|invalidtitle|pagecannotexist/.test(data.error.code)) return null;
    throw new Offline(data.error.code);
  }
  return data.parse ? { title: data.parse.title, wikitext: data.parse.wikitext } : null;
}

/** Their Wikiquote page: the name as given, else a search result with the same name. Null when there's none, or it's someone else. */
export async function findWikiquote(get: Get, name: string, titles: string[]): Promise<WikiquotePage | null> {
  const ok = (p: WikiquotePage | null) => !!p && !isDisambiguation(p.wikitext) && aboutAWriter(p.wikitext, titles);
  const tried = new Set<string>();
  const direct = await wikiquotePage(get, name);
  if (direct) tried.add(direct.title);
  if (ok(direct)) return direct;

  const data = (await get(`${WIKIQUOTE}/w/api.php?${qs({ action: 'query', list: 'search', srsearch: name, srlimit: '6', srnamespace: '0' })}`)) as {
    query?: { search?: { title: string }[] };
  } | null;
  const candidates = (data?.query?.search ?? []).map((r) => r.title).filter((t) => sameName(t, name) && !tried.has(t));
  for (const title of candidates.slice(0, 2)) {
    const page = await wikiquotePage(get, title);
    if (ok(page)) return page;
  }
  return null;
}

/* -------------------------------------------------------------- photos -- */

interface Summary {
  type?: string;
  title?: string;
  description?: string;
  extract?: string;
  thumbnail?: { source: string; width: number; height: number };
  originalimage?: { source: string; width: number; height: number };
}

const summaryOf = (get: Get, title: string) =>
  get(`${WIKIPEDIA}/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`) as Promise<Summary | null>;

const describedAsWriter = (s: Summary) => WRITER.test(`${s.description ?? ''} ${(s.extract ?? '').slice(0, 300)}`);

/** A Wikipedia summary that's this writer: same name, not a disambiguation page, described as a writer */
const isTheWriter = (s: Summary | null, name: string): s is Summary =>
  !!s && s.type !== 'disambiguation' && !!s.title && sameName(s.title, name) && describedAsWriter(s);

/**
 * Their Wikipedia summary: the article their Wikiquote page links to (already
 * checked to be them), else the name itself, else, when the name is someone
 * else or a disambiguation page, "Name (author)", "(writer)" or "(novelist)".
 */
async function wikipediaSummary(get: Get, name: string, linked?: string): Promise<Summary | null> {
  if (linked) {
    const s = await summaryOf(get, linked);
    if (s && s.type !== 'disambiguation' && describedAsWriter(s)) return s;
  }
  const plain = await summaryOf(get, name);
  if (isTheWriter(plain, name)) return plain;
  // No article at all: a qualified one would have the plain name redirecting to it
  if (!plain) return null;
  for (const q of ['author', 'writer', 'novelist']) {
    const s = await summaryOf(get, `${name} (${q})`);
    if (isTheWriter(s, name)) return s;
  }
  return null;
}

/** A thumbnail width Wikimedia serves (it only renders standard sizes); enough for a 200-unit slot drawn at 3× */
const PHOTO_WIDTH = 500;

export function wikipediaPhoto(s: Summary): AuthorPhoto | null {
  const o = s.originalimage, t = s.thumbnail;
  const src = t?.source ?? o?.source;
  // A signature or a logo, not a face
  if (!src || /\.svg($|[?/])/i.test(src)) return null;
  // The summary's thumbnail is 320–330px: a 500px one from the same path, when the original is at least that wide
  const url = t && o && o.width >= PHOTO_WIDTH && /\/\d+px-/.test(t.source) ? t.source.replace(/\/\d+px-/, `/${PHOTO_WIDTH}px-`) : src;
  return { url: url.replace(/[?&]utm_[^&]*/g, '').replace(/\?$/, ''), source: 'wikipedia' };
}

/** Open Library's key for the author: the exact name with the most works (its search puts namesakes first) */
async function openLibraryKey(get: Get, name: string): Promise<string | null> {
  const data = (await get(`${OPEN_LIBRARY}/search/authors.json?${new URLSearchParams({ q: name, fields: 'key,name,alternate_names,work_count', limit: '10' })}`)) as {
    docs?: { key: string; name?: string; alternate_names?: string[]; work_count?: number }[];
  } | null;
  const same = (data?.docs ?? []).filter((d) => [d.name, ...(d.alternate_names ?? [])].some((n) => n && normName(n) === normName(name)));
  same.sort((a, b) => (b.work_count ?? 0) - (a.work_count ?? 0));
  return same[0]?.key?.replace('/authors/', '') ?? null;
}

async function openLibraryPhoto(get: Get, name: string, key?: string): Promise<AuthorPhoto | null> {
  const k = key ?? (await openLibraryKey(get, name));
  if (!k || !/^OL\d+A$/.test(k)) return null;
  const data = (await get(`${OPEN_LIBRARY}/authors/${k}.json`)) as { photos?: number[] } | null;
  // Removed photos are listed as -1
  const id = data?.photos?.find((p) => p > 0);
  return id ? { url: `https://covers.openlibrary.org/a/id/${id}-L.jpg`, source: 'openlibrary' } : null;
}

/* --------------------------------------------------------------- cache -- */

type Cache = Record<string, { at: number; media: AuthorMedia }>;

function readCache(): Cache {
  try {
    return typeof localStorage === 'undefined' ? {} : JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}');
  } catch {
    return {};
  }
}

function writeCache(key: string, media: AuthorMedia) {
  try {
    if (typeof localStorage === 'undefined') return;
    const cache = readCache();
    const cutoff = Date.now() - CACHE_DAYS * 864e5;
    for (const k of Object.keys(cache)) if (cache[k].at < cutoff) delete cache[k];
    cache[key] = { at: Date.now(), media };
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Storage full or blocked: it just isn't cached
  }
}

/* -------------------------------------------------------------- lookup -- */

const pending = new Map<string, Promise<AuthorMedia>>();

/**
 * The author's quote, photo and one-line description. Never throws: whatever
 * can't be found (or can't be reached) is null, and a lookup that hit a network
 * failure isn't cached, so it's tried again next time.
 */
export function lookupAuthor(name: string, o: LookupOptions = {}): Promise<AuthorMedia> {
  if (!lookable(name)) return Promise.resolve(NO_MEDIA);
  const key = `${normName(name)}|${o.olKey ?? ''}`;
  const useCache = o.cache !== false;
  if (useCache) {
    const hit = readCache()[key];
    if (hit && hit.at > Date.now() - CACHE_DAYS * 864e5) return Promise.resolve(hit.media);
  }
  let p = pending.get(key);
  if (!p) {
    p = lookupFresh(name.trim(), o).then(({ media, complete }) => {
      if (useCache && complete) writeCache(key, media);
      return media;
    });
    pending.set(key, p);
    p.finally(() => pending.delete(key));
  }
  return p;
}

async function lookupFresh(name: string, o: LookupOptions): Promise<{ media: AuthorMedia; complete: boolean }> {
  const get = getter(o);
  const titles = o.titles ?? [];
  let complete = true;
  const soft = <T,>(p: Promise<T>): Promise<T | null> =>
    p.catch((e: Error) => {
      complete = false;
      o.onError?.(e);
      return null;
    });

  // Open Library runs alongside, as the photo fallback
  const olPhoto = soft(openLibraryPhoto(get, name, o.olKey));

  const page = await soft(findWikiquote(get, name, titles));
  const picked = page ? pickQuote(page.wikitext, titles) : null;
  const quote: AuthorQuote | null = picked && page ? { ...picked, url: `${WIKIQUOTE}/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}` } : null;

  const summary = await soft(wikipediaSummary(get, name, page ? wikipediaTitleIn(page.wikitext) : undefined));
  const photo = (summary && wikipediaPhoto(summary)) || (await olPhoto);
  const about = summary?.description?.trim() ?? '';
  return { media: { quote, photo, about }, complete };
}

/** Waits at most `ms` for a lookup, then settles with nothing (the lookup carries on and caches for next time). */
export function within<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      }
    );
  });
}
