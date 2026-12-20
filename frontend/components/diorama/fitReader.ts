import { COVER_SIZE } from './make';
import type { Layer, Project } from './model';

/**
 * The book laid out for one reader, where their data would leave a gap in the design:
 *
 * - Fewer than five favourites: the books there are slide together to the middle, so
 *   four books float centred instead of leaving the fifth one's place empty.
 * - A top author without a photo: the name and its lines move up into the middle,
 *   instead of sitting under an empty space where the photo would be.
 *
 * Pure, and only for playing a story: the Studio edits the book as designed.
 */
export function fitReader(book: Project, tokens: Record<string, string>): Project {
  let layers = book.layers;
  const move = (ids: Set<string>, prop: 'x' | 'y', by: (l: Layer) => number) => {
    layers = layers.map((l) => {
      if (!ids.has(l.id)) return l;
      const d = by(l);
      if (!d) return l;
      const keys = l.tracks[prop];
      return { ...l, [prop]: l[prop] + d, tracks: keys ? { ...l.tracks, [prop]: keys.map((k) => ({ ...k, v: k.v + d })) } : l.tracks };
    });
  };

  // The favourites: centre the ones there are
  const favourites = layers.filter((l) => l.source.kind === 'cover' && /^top[1-5]$/.test(l.source.slot));
  for (const screen of new Set(favourites.map((l) => l.screen))) {
    const row = favourites.filter((l) => l.screen === screen);
    const filled = row.filter((l) => l.source.kind === 'cover' && tokens[`${l.source.slot}Title`]);
    if (!filled.length || filled.length === row.length) continue;
    const mid = (ls: Layer[]) => ls.reduce((s, l) => s + xOn(l, screen), 0) / ls.length;
    const shift = mid(row) - mid(filled);
    move(new Set(filled.map((l) => l.id)), 'x', () => shift);
  }

  // The top author without a photo: their lines take the middle
  const photo = layers.find((l) => l.source.kind === 'cover' && l.source.slot === 'topAuthor');
  if (photo && tokens.hasTopAuthorPhoto === '0') {
    const lines = layers.filter((l) => l.screen === photo.screen && l.source.kind === 'text' && !l.hidden);
    if (lines.length) {
      const photoTop = yOn(photo, photo.screen) + (COVER_SIZE.h * photo.scale) / 2;
      const top = Math.max(...lines.map((l) => yOn(l, photo.screen)));
      // Halfway to where the photo's top was: the lines end up where the photo and lines were centred
      const lift = Math.max(0, (photoTop - top) / 2);
      move(new Set(lines.map((l) => l.id)), 'y', () => lift);
    }
  }

  return layers === book.layers ? book : { ...book, layers };
}

/** A layer's x or y on a screen: its key there, else where it's placed */
const at = (l: Layer, prop: 'x' | 'y', screen: string | null) => l.tracks[prop]?.find((k) => k.screen === screen)?.v ?? l[prop];
const xOn = (l: Layer, screen: string | null) => at(l, 'x', screen);
const yOn = (l: Layer, screen: string | null) => at(l, 'y', screen);
