import samples from '@/lib/wrapped/story/samples.json';
import { TOKENS } from '@/lib/wrapped/story/token-list';
import type { Layer, Project } from './model';

/**
 * The reader's data, as the story will fill it in. Text layers hold {tokens},
 * cover slots name a book, and layers can show or fill by a value. In the
 * studio every token shows a sample reader, so a screen can be designed (and
 * stress-tested) before any real reader exists.
 *
 * Both come from the story backend (lib/wrapped/story): the tokens it fills, and
 * sample readers it made from made-up libraries (npm run story:check -- --write),
 * so what the studio shows is exactly what a real reader would get, copy included.
 */
export { TOKENS, TOKEN_IDS, type Token } from '@/lib/wrapped/story/token-list';

/** A believable, mid-sized reading year */
const TYPICAL: Record<string, string> = samples.typical.values;

/** Readers at the edges, to see a screen survive tiny and huge numbers, long names and a year of nothing */
export const SAMPLE_READERS: { id: string; label: string; values: Record<string, string> }[] = [
  { id: 'typical', label: samples.typical.label, values: TYPICAL },
  { id: 'light', label: samples.light.label, values: samples.light.values },
  { id: 'avid', label: samples.avid.label, values: samples.avid.values },
  { id: 'zero', label: samples.zero.label, values: samples.zero.values },
];

/**
 * Your own reader, made from your Goodreads export (mine.ts): kept in this
 * browser only and laid over the book's sample, never saved into the book,
 * so your reading never ends up in designs/diorama or a commit.
 */
const MINE = 'diorama-my-reader';
let mine: { values: Record<string, string>; label: string } | null | undefined;

export function myReader() {
  if (mine === undefined) {
    mine = null;
    try {
      if (typeof window !== 'undefined') mine = JSON.parse(window.localStorage.getItem(MINE) ?? 'null');
    } catch {}
  }
  return mine;
}

export function setMyReader(next: { values: Record<string, string>; label: string } | null) {
  mine = next;
  try {
    if (next) window.localStorage.setItem(MINE, JSON.stringify(next));
    else window.localStorage.removeItem(MINE);
  } catch {}
}

/**
 * The reader a story is being played for (the /wrapped player), over every
 * sample: set while their story plays, so the book draws their data and
 * never the designer's.
 */
let playing: Record<string, string> | null = null;

export function playAs(values: Record<string, string> | null) {
  playing = values;
}

export const playingFor = () => playing;

export const sampleOf = (p: Pick<Project, 'sample'>): Record<string, string> =>
  playing ? { ...TYPICAL, ...p.sample, ...playing } : { ...TYPICAL, ...p.sample, ...myReader()?.values };

/** {tokens} filled from the sample. Unknown tokens stay as typed, so a typo shows. */
export function fillText(text: string, sample: Record<string, string>) {
  return fillLines(text, sample)
    .map((l) => l.text)
    .join('\n');
}

/**
 * Each line as typed, filled, with its index among the typed lines (which
 * per-line type goes by). A line whose every token is empty for this reader
 * is left out, so "top author:" doesn't stand there with no author after it.
 */
export function fillLines(text: string, sample: Record<string, string>) {
  return text
    .split('\n')
    .map((line, i) => ({ line: i, typed: line }))
    .filter(({ typed }) => {
      const ids = [...typed.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
      return !ids.length || ids.some((id) => !(id in sample) || sample[id].trim());
    })
    .map(({ line, typed }) => ({ line, text: typed.replace(/\{(\w+)\}/g, (m, id: string) => (id in sample ? sample[id] : m)) }));
}

/* --------------------------------------------------------------- counting -- */

/** A number of the reader's as written in their copy: what it counts up to, and how it's written */
export type Count = { to: number; decimals: number; grouped: boolean };

/** Every number as written: 11,041 · 3.9 · 27 */
const NUM = /\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g;

/** Tokens holding a year: a year is a date, not a count */
const YEARS = new Set(['year', 'wantToReadDoneBy']);

/** Prose tokens that aren't in the Lines group, but are copy with the reader's numbers in it */
const PROSE = new Set(['height', 'hotTakeStars', 'archetypeWhy', 'archetypeLine']);

/** Tokens that name something (a book, an author, a genre, a door): a number in "Fahrenheit 451" isn't one to count */
const NAMES = TOKENS.filter((t) => !t.numeric && t.group !== 'Lines' && !PROSE.has(t.id)).map((t) => t.id);

/**
 * The reader's numbers in a text layer, by how they're written, so they can
 * count up from 0 as the text comes in. Only numbers the story fills in
 * count: not the designer's own type, not years, and not the numbers in a
 * book's title or an author's name, even inside a line of copy.
 */
export function countables(text: string, sample: Record<string, string>): Map<string, Count> {
  const out = new Map<string, Count>();
  const names = NAMES.map((id) => sample[id] ?? '').filter((v) => v.trim().length > 1);
  for (const id of new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))) {
    const v = sample[id];
    if (!v || YEARS.has(id) || NAMES.includes(id)) continue;
    // Spans of the value that are a name, written into the copy
    const named: [number, number][] = [];
    for (const name of names) for (let i = v.indexOf(name); i >= 0; i = v.indexOf(name, i + 1)) named.push([i, i + name.length]);
    for (const m of v.matchAll(NUM)) {
      const s = m[0], at = m.index!;
      if (named.some(([a, b]) => at < b && at + s.length > a)) continue;
      // A year in a line of copy, or a number that's part of a word (3rd)
      if (/^(19|20|21)\d\d$/.test(s) || /[a-z]/i.test(v[at + s.length] ?? '')) continue;
      const decimals = s.split('.')[1]?.length ?? 0;
      out.set(s, { to: Number(s.replace(/,/g, '')), decimals, grouped: s.includes(',') });
    }
  }
  return out;
}

/** A number `k` (0 → 1) of the way up to where it counts, written as it is there */
export function countedTo(c: Count, k: number) {
  const f = 10 ** c.decimals;
  // Rounded, not down: rounding down holds the last step through most of the ease's long tail
  const v = Math.round(c.to * Math.min(1, Math.max(0, k)) * f) / f;
  return c.grouped ? v.toLocaleString('en-US', { minimumFractionDigits: c.decimals, maximumFractionDigits: c.decimals }) : v.toFixed(c.decimals);
}

/** A line as typed and filled, with each of the reader's numbers `k` of the way up */
export function countLine(line: string, counts: Map<string, Count>, k: number) {
  return line.replace(NUM, (s, at: number) => {
    const c = counts.get(s);
    return c && !/[a-z]/i.test(line[at + s.length] ?? '') ? countedTo(c, k) : s;
  });
}

export const numberOf = (v: string | undefined) => {
  const n = Number(String(v ?? '').replace(/[^\d.\-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

/** Whether a layer's "show when" (or a screen's "plays when") passes for the sample. */
export function passes(layer: Pick<Layer, 'when'>, sample: Record<string, string>) {
  const w = layer.when;
  if (!w) return true;
  const v = numberOf(sample[w.token]);
  return w.op === '>=' ? v >= w.value : w.op === '=' ? v === w.value : v < w.value;
}

/** The screens this reader skips: each one whose "plays when" doesn't pass */
export function skippedScreens(p: Pick<Project, 'screens'>, sample: Record<string, string>) {
  return new Set(p.screens.filter((sc) => sc.when && !passes(sc, sample)).map((sc) => sc.id));
}

/** How much a layer's data lets it fill, 0–1 (1 without a binding). */
export function fillOf(layer: Pick<Layer, 'fill'>, sample: Record<string, string>) {
  const f = layer.fill;
  if (!f || !(f.max > 0)) return 1;
  return Math.min(1, Math.max(0, numberOf(sample[f.token]) / f.max));
}

/** Cover slots the story fills */
export const COVER_SLOTS = [
  { id: 'top1', label: 'Favourite 1' },
  { id: 'top2', label: 'Favourite 2' },
  { id: 'top3', label: 'Favourite 3' },
  { id: 'top4', label: 'Favourite 4' },
  { id: 'top5', label: 'Favourite 5' },
  { id: 'hotTake', label: 'Hot take' },
  // Drawn as a cabinet card with their portrait, or their initial (portrait.ts)
  { id: 'topAuthor', label: 'Top author photo' },
];

/** A slot's sample book (for the top author's portrait, the author; none on a tie, so it hides) */
export function coverBook(slot: string, sample: Record<string, string>) {
  if (slot === 'topAuthor') return { title: sample.topAuthorTied === '1' ? '' : (sample.topAuthor ?? ''), author: '' };
  return { title: sample[`${slot}Title`] ?? sample[slot] ?? '', author: sample[`${slot}Author`] ?? '' };
}
