import type { WindowKit, WindowTemplate } from './model';

/**
 * Which scene a window shows: matching the reader's genres to window
 * templates. Pure, so it runs (and is checked) anywhere.
 */

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** The genres a template stands for; one with none listed stands for its own name */
const namesOf = (t: WindowTemplate) => (t.genres.length ? t.genres : [t.name]).map(norm).filter(Boolean);

/** A template that names this genre itself: exactly, else as part of it or holding it ("Historical fiction" finds "historical") */
function ownTemplate(kit: WindowKit, g: string): WindowTemplate | null {
  const mine = kit.templates.filter((t) => t.id !== kit.fallback);
  return mine.find((t) => namesOf(t).includes(g)) ?? mine.find((t) => namesOf(t).some((x) => g.includes(x) || x.includes(g))) ?? null;
}

/**
 * Where a genre with no window of its own looks next, nearest first (the
 * genres are lib/wrapped/genres.ts's). Dark fiction finds the thriller's
 * scene, old and quiet fiction the literary one, and so on.
 */
const KIN: Record<string, string[]> = {
  dystopian: ['science fiction', 'thriller'],
  horror: ['thriller', 'paranormal', 'mystery'],
  paranormal: ['fantasy', 'horror'],
  'true crime': ['mystery', 'thriller'],
  mystery: ['thriller'],
  thriller: ['mystery'],
  mythology: ['fantasy'],
  "children s": ['fantasy'],
  'young adult': ['fantasy', 'romance', 'coming of age'],
  'graphic novels': ['fantasy', 'science fiction'],
  'historical fiction': ['literary fiction', 'history', 'classics'],
  classics: ['literary fiction', 'historical fiction'],
  'coming of age': ['literary fiction', 'young adult'],
  academia: ['literary fiction', 'mystery'],
  'short stories': ['literary fiction'],
  poetry: ['literary fiction'],
  humor: ['literary fiction', 'romance'],
  'lgbtq': ['romance', 'literary fiction'],
  feminism: ['literary fiction'],
  indigenous: ['literary fiction'],
  science: ['science fiction', 'nonfiction'],
  memoir: ['biography', 'nonfiction'],
  biography: ['memoir', 'history', 'nonfiction'],
  history: ['historical fiction', 'nonfiction'],
  ...Object.fromEntries(['philosophy', 'psychology', 'essays', 'politics', 'nature', 'food', 'travel', 'religion', 'art', 'music', 'business'].map((g) => [g, ['nonfiction']])),
};

/**
 * The template for a genre: one that names it, else one a kindred genre
 * finds (a horror reader gets the thriller's scene before the catch-all),
 * else the fallback.
 */
export function matchTemplate(kit: WindowKit, genre: string): WindowTemplate | null {
  const g = norm(genre);
  if (!g) return null;
  const own = ownTemplate(kit, g);
  if (own) return own;
  for (const kin of KIN[g] ?? []) {
    const t = ownTemplate(kit, kin);
    if (t) return t;
  }
  return kit.templates.find((t) => t.id === kit.fallback) ?? null;
}

/** How many of the windows have to show a scene made for a genre, not the catch-all */
const OWN_WINDOWS = 2;

/**
 * The scenes for the reader's top genres, one per window, in order. Each
 * genre keeps its own window (its name is printed under it), but at least
 * two windows show a scene made for a genre rather than the "any other
 * genre" one (one, when there are only two): if too few find their own, the lower windows borrow a scene
 * nothing else on the page is showing, picked by the genre so it's always
 * the same one.
 */
export function windowTemplates(kit: WindowKit, genres: string[]): (WindowTemplate | null)[] {
  const out = genres.map((g) => (g.trim() ? matchTemplate(kit, g) : null));
  const isOwn = (t: WindowTemplate | null) => !!t && t.id !== kit.fallback;
  const shown = genres.filter((g) => g.trim()).length;
  const mine = kit.templates.filter((t) => t.id !== kit.fallback);
  // Two of three; with fewer windows, just never all of them the catch-all
  let need = Math.min(OWN_WINDOWS, Math.max(1, shown - 1), shown, mine.length) - out.filter(isOwn).length;
  // The bottom window first: the top one is the genre the page steps into
  for (let i = out.length - 1; i >= 0 && need > 0; i--) {
    if (!genres[i]?.trim() || isOwn(out[i])) continue;
    const free = mine.filter((t) => !out.includes(t));
    const pool = free.length ? free : mine;
    out[i] = pool[hashOf(norm(genres[i])) % pool.length];
    need--;
  }
  return out;
}

function hashOf(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}
